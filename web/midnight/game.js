const main = document.querySelector('main');
const statusLine = document.querySelector('#status');
const params = new URLSearchParams(location.search);
const isPhone = params.has('join');
const practice = !isPhone && params.has('solo');
const saveKey = practice ? 'blitzSolo' : 'blitzGame';
const escapeText = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), n=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[n%24]).join('');
const shuffle = values => {
  const out = [...values];
  for (let i = out.length-1; i>0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [out[i],out[j]] = [out[j],out[i]];
  }
  return out;
};
const ball = '<img class="ball" src="/midnight/BlitzCrystal.png" alt="">';
const logo = '<h1 class="title" aria-label="Ball Drop Blitz">BALL DR'+ball+'P<strong>BLITZ</strong></h1>';
const btn = (action,label,cls='light',attrs='') => '<button class="'+cls+'" data-do="'+action+'" '+attrs+'>'+label+'</button>';
const nameForm = label => '<form><input aria-label="'+label+'" placeholder="'+label+'" maxlength="18" required autocomplete="off"><button type="submit">'+(isPhone?'Join':'Add')+'</button></form>';
let game = !isPhone && JSON.parse(sessionStorage.getItem(saveKey)) || {
  room:randomCode(),phase:'lobby',teams:false,local:false,players:[],round:0,deck:[],bags:{}
};
const room = isPhone ? params.get('join').toUpperCase() : game.room;
const key = 'blitz-'+room;
const id = practice ? 'solo' : localStorage.getItem(key) || crypto.randomUUID();
if(isPhone) localStorage.setItem(key,id);
let channel, connected=false, lastSeen=0, lastView='', pending=null, bank, qr='', sound;
const points = () => game.round>=9 ? 200 : 100;
const ranking = () => [...game.players].sort((a,b)=>b.score-a.score);
let armedTurn = null;
const player = () => game.players.find(p=>p.id===id);
const send = (event,payload) => {
  if(connected) channel.send({type:'broadcast',event,payload}).catch(()=>{});
};
function broadcast(){
  if(game.local) return;
  const {room,teams,phase,players,round,until,turn} = game;
  const card = game.deck[round];
  send('view',{stars:true,room,teams,phase,round,turn,players,until,now:Date.now(),
    deck:card ? {[round]:{q:card.q,category:card.category,choices:card.choices,
      correct:phase==='ask'?null:card.correct}} : {}});
}
function update(){
  sessionStorage.setItem(saveKey,JSON.stringify(game));
  render();
  broadcast();
}
function addPlayer(pid,name){
  name = name.trim().slice(0,18);
  if(!name || game.players.some(p=>p.id===pid)) return;
  if(game.players.some(p=>p.name.toLowerCase()===name.toLowerCase()))return 'That name is taken. Try another.';
  if(game.players.length>=24)return 'Room full. Up to 24 entries can play.';
  game.players.push({id:pid,name,score:0,pick:null});
  update();
}
function receive({payload:m}){
  if(game.local || !m || typeof m.id!=='string' || !/^[a-f0-9-]{36}$/.test(m.id))return;
  if(m.join && typeof m.name==='string' && game.phase==='lobby'){
    const error=addPlayer(m.id,m.name);
    if(error)send('notice',{id:m.id,error});
  }
  if(game.phase!=='ask'||m.turn!==game.turn||Date.now()>=game.until||![0,1,2,3].includes(m.pick))return;
  const p=game.players.find(p=>p.id===m.id);
  if(!p||p.pick!==null)return;
  if(m.star===true && p.starRound===-1)p.starRound=game.round;
  p.pick=m.pick;
  if(game.players.every(p=>p.pick!==null)) reveal();
  else update();
}
let receivedAt=0;
function phoneView({payload:v}){
  if(!v || v.room!==room || !Array.isArray(v.players) || v.now<lastSeen)return;
  if (!Number.isFinite(v.now) || !Number.isInteger(v.round) || !v.players.every(p=>Number.isInteger(p.score)))return;
  receivedAt=Date.now();
  if(statusLine.textContent.startsWith('Waiting for the TV'))statusLine.textContent='';
  lastSeen=v.now;
  // A teammate locking in should never replace another phone's buttons mid-tap.
  const visiblePlayers=v.phase==='ask'?v.players.filter(p=>p.id===id):v.players;
  const snapshot=JSON.stringify({...v,players:visiblePlayers,now:0});
  if(snapshot===lastView)return;
  const input=main.querySelector('input');
  const draft=input?.value;
  lastView=snapshot;
  game=v;
  game.until=Date.now()+v.until-v.now;
  if(game.phase!=='lobby' && pending?.join)pending=null;
  if(player() && (pending?.join || player().pick!==null || game.phase!=='ask'))pending=null;
  render();
  if(draft && main.querySelector('input')){const field=main.querySelector('input');field.value=draft;field.focus();}
}
function connect(){
  if(!window.supabase){statusLine.textContent='Phones unavailable. Reload to retry.';return;}
  const client=supabase.createClient(BW_CONFIG.supabaseUrl,BW_CONFIG.supabaseKey,{
    auth:{persistSession:false,autoRefreshToken:false},realtime:{params:{eventsPerSecond:40}}
  });
  channel=client.channel('ball-drop:'+room);
  if(isPhone){
    channel.on('broadcast',{event:'view'},phoneView);
    channel.on('broadcast',{event:'notice'},({payload})=>{
      if(payload.id===id){pending=null;statusLine.textContent=payload.error;}
    });
  }else channel.on('broadcast',{event:'play'},receive);
  channel.subscribe(state=>{
    connected=state==='SUBSCRIBED';
    statusLine.textContent=connected?'':'Connecting to the party…';
    if(connected&&!isPhone)broadcast();
  });
  setInterval(()=>{
    if(isPhone && receivedAt && Date.now()-receivedAt>7000)statusLine.textContent='Waiting for the TV to reconnect…';
    if(!isPhone)broadcast();
    else if(pending)send('play',pending);
  },1200);
}
function deal(){
  const topics=[...new Set(bank.map(c=>c.category))];
  game.deck=shuffle(topics).map(topic=>{
    if(!game.bags[topic]?.length)game.bags[topic]=shuffle(bank.filter(c=>c.category===topic));
    const card=game.bags[topic].pop(), choices=shuffle(card.choices);
    return {...card,choices,correct:choices.indexOf(card.choices[0])};
  });
  game.players.forEach(p=>{p.score=0;p.starRound=-1;});
  game.round=0;
  ask();
}
function ask(){
  game.players.forEach(p=>p.pick=null);
  game.turn=crypto.randomUUID();
  game.phase='ask';
  game.until=Date.now()+20000;
  update();
}
function reveal(){
  if(game.phase!=='ask')return;
  game.phase='reveal';
  for(const p of game.players)if(p.pick===game.deck[game.round].correct)p.score+=points()*(p.starRound===game.round?2:1);
  update();
}
function names(){
  return '<div class="names">'+ranking().map(p=>{
    const label=(game.phase==='reveal'&&p.starRound===game.round?'★ ':'')+escapeText(p.name);
    const lobby=game.phase==='lobby';
    const correct=game.phase==='reveal'&&p.pick===game.deck[game.round].correct;
    const score=lobby?'':'<b>'+p.score+'</b>';
    if(!isPhone&&lobby)return btn('remove',label+' ×','','data-id="'+p.id+'"');
    if(!isPhone&&game.local&&game.phase==='reveal')return btn('award',(correct?'✓ ':'')+label+score,correct?'won':'','data-id="'+p.id+'"');
    return '<span class="'+(correct?'won':'')+'">'+label+score+'</span>';
  }).join('')+'</div>';
}
function lobby(){
  if(practice){
    main.innerHTML='<section class="stack"><div class="kicker">✦ SOLO PLAY ✦</div>'+logo+
      '<h3>How well do you remember 2026?</h3><p>Pick an answer in 20 seconds. Use your star once to double a correct answer. The last three questions are worth 200 points each.</p>'+
      btn('start','Start solo game','primary')+'<a href="/blitz">Play with friends</a></section>';
    return;
  }
  const who=game.teams?'Team name':'Your name';
  if(isPhone){
    main.innerHTML='<div class="stack">'+logo+'<h3>'+(game.teams?'Teams':'Individuals')+' · '+room+'</h3>'+
      (player()?'<h2>'+escapeText(player().name)+', you’re in!</h2><p>Watch the TV for the first question.</p>':nameForm(who))+
      '<p>'+(game.teams?'One phone per team.':'Everyone plays on their own phone.')+'</p></div>';
    return;
  }
  const link=location.origin+'/blitz?join='+room;
  if(!qr && window.qrcode){
    const code=qrcode(0,'M');code.addData(link);code.make();qr=code.createSvgTag(5,4);
  }
  const ticket=game.local?'<h3>Add '+(game.teams?'teams':'players')+'</h3>'+nameForm(who)+
    '<p>Write down your guesses. After each reveal, tap everyone who got it right.</p>':
    '<h3>Scan to join</h3>'+qr+'<small>Or open <b>'+location.host+'/blitz?join</b></small><div class="stub">Room code<div class="room">'+room+'</div></div>';
  main.innerHTML='<div class="lobby"><section class="poster"><div class="kicker">✦ 2026 NEW YEAR’S EVE ✦</div>'+logo+
    '<p>12 questions about 2026. Double points for the final three.</p>'+
    '<div class="switch">'+btn('solo','Individuals','','aria-pressed="'+!game.teams+'"')+btn('teams','Teams','','aria-pressed="'+game.teams+'"')+'</div>'+
    (game.players.length?names():'<p>'+(game.local?'Add a name to start.':game.teams?'Share one phone per team.':'Everyone plays on their own phone.')+'</p>')+
    btn('start',game.players.length?'Start game  ›':'Waiting for '+(game.teams?'teams':'players'),'primary',game.players.length?'':'disabled')+
    '</section><section class="ticket">'+ticket+btn('local',game.local?'Use phones instead':'Play without phones','link')+'<a href="/blitz?solo">Try solo</a>'+'</section></div>';
}
function render(){
  const {phase,round,players,teams,local}=game;
  if(phase==='lobby')return lobby();
  if(isPhone&&!player()){
    main.innerHTML='<h2>Match in progress</h2><p>Join when the next game opens.</p>';return;
  }
  if(phase==='count'){
    main.innerHTML='<div class="kicker">THE BALL DROP</div><div class="drop"><div class="falling">'+ball+'</div></div><div class="count" id="seconds"></div><h2>Get ready to cheer!</h2>';
    tick();return;
  }
  if(phase==='finish'){
    const top=ranking()[0].score;
    const winners=players.filter(p=>p.score===top).map(p=>escapeText(p.name));
    main.innerHTML='<section class="stack"><div class="kicker">✦ HAPPY 2027 ✦</div><h1 class="finish">'+(practice?'You scored '+top+'!':winners.join(' & '))+'</h1><h3>'+
      (practice?'Solo game':winners.length>1?'Tie for first':'Winner')+' · '+top+' points</h3>'+names()+
      (isPhone?'':btn('again','Play again','primary')+btn('lobby','Back to lobby'))+'</section>';
    return;
  }
  const card=game.deck[round], open=phase==='ask', pick=player()?.pick;
  const choices=card.choices.map((a,i)=>{
    const cls='choice '+(open?(pick===i?'selected':''):(i===card.correct?'right':'faded'));
    const votes=!open&&!local ? players.filter(p=>p.pick===i).length : 0;
    const tally=votes?'<small class="votes">'+votes+(votes===1?' vote':' votes')+'</small>':'';
    const label='<b>'+('ABCD'[i])+'</b>'+escapeText(a)+(!open&&i===card.correct?' ✓':'')+tally;
    return (isPhone||practice)&&open ? btn('pick',label,cls,'data-i="'+i+'" '+(pick!==null||pending?'disabled':'')):
      '<div class="'+cls+'">'+label+'</div>';
  }).join('');
  let footer='';
  if(isPhone||practice){
    const starred=player().starRound===round;
    const armed=armedTurn===game.turn;
    const available=open && game.stars && pick===null && !pending && player().starRound===-1;
    const starButton=available?btn('star',armed?'★ Playing for '+(points()*2)+' pts · Tap to cancel':'☆ Double this answer · Once per game','star','aria-pressed="'+armed+'"'):'';
    const place=players.filter(p=>p.score>player().score).length+1;
    const tied=players.some(p=>p.id!==id && p.score===player().score);
    const rank=!open && players.length>1?'<strong class="rank">'+(tied?'Tied for ':'')+'#'+place+'</strong>':'';
    footer=starButton+'<h3 role="status">'+(open?(pick!==null?(starred?'★ 2× locked · ':'Locked in · ')+ 'ABCD'[pick]:pending?'Sending…':'Tap your answer'):
      pick===card.correct?'Correct! +'+points()*(starred?2:1):pick===null?'Time’s up':'Answer · '+ 'ABCD'[card.correct])+'</h3>'+
      '<p>'+rank+escapeText(player().name)+' · '+player().score+' points</p>';
    if(practice&&!open)footer+=btn('next',round===11?'Start the ball drop':'Next question  ›','primary');
  }else if(open){
    footer='<div class="row">'+(local?'Write down A, B, C or D':players.filter(p=>p.pick!==null).length+' of '+players.length+' locked in')+btn('reveal','Reveal answer')+'</div>';
  }else{
    footer=(local?'<p>Tap each correct '+(teams?'team':'player')+' to award '+points()+' points.</p>':'')+names()+
      btn('next',round===11?'Start the ball drop':round===8?'Start double points':'Next question  ›','primary');
  }
  main.innerHTML='<section class="play"><header class="bar"><div class="brand">Ball Drop Blitz</div><b>'+(round+1)+' / 12</b><div class="clock" id="seconds">'+(open?'20':(local?'Score':'Results'))+'</div></header>'+
    (open?'<div class="track"><i></i></div>':'')+'<div class="kicker">'+escapeText(card.category)+' · '+points()+' pts</div><h2>'+escapeText(card.q)+'</h2><div class="choices">'+choices+'</div>'+footer+'</section>';
  if(open)tick();
}
let previousSecond;
function tick(){
  if(!['ask','count'].includes(game.phase))return;
  const seconds=Math.max(0,(game.until-Date.now())/1000);
  const n=Math.ceil(seconds);
  const clock=document.querySelector('#seconds');
  if(clock)clock.textContent=n;
  const falling=document.querySelector('.falling');
  if(falling)falling.style.top=(10-seconds)*8+'%';
  const rail=document.querySelector('.track i');
  if(rail)rail.style.width=Math.min(100,seconds*100/(game.duration||20))+'%';
  if(isPhone)return;
  if(game.phase==='count'&&previousSecond!==n){
    previousSecond=n;
    if(sound){
      const osc=sound.createOscillator(),gain=sound.createGain();
      osc.frequency.value=n?440:880;
      gain.gain.setValueAtTime(.08,sound.currentTime);
      gain.gain.exponentialRampToValueAtTime(.0001,sound.currentTime+(n?.24:1));
      osc.connect(gain).connect(sound.destination);osc.start();osc.stop(sound.currentTime+1);
    }
  }
  if(n===0){
    if(game.phase==='ask')reveal();
    else{game.phase='finish';update();}
  }
}
main.addEventListener('submit',e=>{
  e.preventDefault();
  const name=e.target.querySelector('input').value.trim();
  if(!name)return;
  statusLine.textContent='';
  if(isPhone){
    pending={id,join:true,name};send('play',pending);
  }else{
    statusLine.textContent=addPlayer(crypto.randomUUID(),name)||'';
    main.querySelector('input')?.focus();
  }
});
main.addEventListener('click',e=>{
  const button=e.target.closest('[data-do]');
  if(!button)return;
  const {do:action,id:pid,i}=button.dataset;
  if(practice && game.phase==='ask' && action==='pick'){
    if(Date.now()<game.until && player().pick===null){
      player().pick=Number(i);
      if(armedTurn===game.turn && player().starRound===-1)player().starRound=game.round;
    }
    return reveal();
  }
  if(isPhone || (practice && action==='star')){
    if(action==='star'&&!pending){armedTurn=armedTurn===game.turn?null:game.turn;render();return;}
    if(action==='pick'&&!pending&&player()?.pick===null){
      pending={id,turn:game.turn,pick:Number(i),star:armedTurn===game.turn};send('play',pending);render();
    }
    return;
  }
  statusLine.textContent='';
  switch(action){
    case 'teams': case 'solo':game.teams=action==='teams';break;
    case 'local':
      if(game.players.length&&!confirm('Clear the roster and switch how everyone joins?'))return;
      game.players=[];game.local=!game.local;break;
    case 'remove':game.players=game.players.filter(p=>p.id!==pid);break;
    case 'start': case 'again':return deal();
    case 'reveal':return reveal();
    case 'award':{
      const p=game.players.find(p=>p.id===pid);
      p.pick=p.pick===null?game.deck[game.round].correct:null;
      p.score+=p.pick===null?-points():points();break;
    }
    case 'next':
      if(game.round<11){game.round++;return ask();}
      if(window.AudioContext)sound ||= new AudioContext();
      game.phase='count';game.until=Date.now()+10000;break;
    case 'lobby':game.phase='lobby';game.deck=[];game.players.forEach(p=>{p.pick=null;p.score=0;});break;
  }
  update();
});
async function init(){
  if(isPhone&&!/^[A-Z]{5}$/.test(room)){
    main.innerHTML='<section class="stack">'+logo+'<form><input aria-label="Room code" placeholder="Room code" maxlength="5" required><button>Continue</button></form></section>';
    main.querySelector('form').onsubmit=e=>{
      e.preventDefault();e.stopPropagation();
      location.search='?join='+encodeURIComponent(e.target.querySelector('input').value.trim().toUpperCase());
    };
    return;
  }
  if(isPhone){
    main.innerHTML='<section class="stack">'+logo+'<h3>Joining '+room+'…</h3><a href="?join">Change room code</a></section>';
  }else{
    bank=await (await fetch('/midnight/questions.json')).json();
    if(practice){
      game.local=true;
      game.stars=true;
      if(!game.players.length)game.players.push({id,name:'You',score:0,pick:null});
    }
    update();
  }
  if(!practice)connect();
  setInterval(tick,150);
}
init().catch(()=>statusLine.textContent='Could not load the game. Refresh to retry.');
