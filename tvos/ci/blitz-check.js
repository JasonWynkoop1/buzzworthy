// Two simulated team phones talk to the actual tvOS game over the production protocol.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {createClient} = require('@supabase/supabase-js');
const cfg = fs.readFileSync('../BuzzworthyTV/Config.swift','utf8');
const client = createClient(cfg.match(/supabaseURL = "([^"]+)"/)[1],cfg.match(/supabaseKey = "([^"]+)"/)[1]);
const room = process.argv[2];
assert.match(room,/^[A-Z]{5}$/);
let state;
const channel = client.channel('ball-drop:'+room).on('broadcast',{event:'view'},m=>state=m.payload);
const send = payload=>channel.send({type:'broadcast',event:'play',payload});
const shot = name=>execFileSync('xcrun',['simctl','io','booted','screenshot','../shots/blitz-'+name+'.png']);
const delay = ms=>new Promise(r=>setTimeout(r,ms));
const waitFor = async check=>{
  for(let i=0;i<80;i++){
    if(state && check())return;
    await delay(250);
  }
  throw Error('Timed out in '+state?.phase);
};
(async()=>{
  channel.subscribe();
  await waitFor(()=>state.phase==='lobby');
  const ids=[crypto.randomUUID(),crypto.randomUUID()];
  await send({id:ids[0],name:'Midnight Owls',join:true});
  await send({id:ids[1],name:'Party Crashers',join:true});
  await waitFor(()=>state.players.length===2);
  assert(state.players.every(p=>p.pick===null));
  await delay(600);
  shot('teams');
  await waitFor(()=>state.phase==='ask');
  const card=state.deck[0];
  assert.equal(card.correct,undefined);
  const answer=require('../BuzzworthyTV/blitz.json').find(c=>c.q===card.q).choices[0];
  const pick=card.choices.indexOf(answer);
  assert(pick>=0);
  assert.equal(state.stars,true);
  await send({id:ids[0],turn:state.turn,pick,star:true});
  await delay(700);
  shot('question');
  await send({id:ids[1],turn:state.turn,pick:(pick+1)%4});
  await waitFor(()=>state.phase==='reveal');
  assert.equal(state.players.find(p=>p.id===ids[0]).score,200);
  assert.equal(state.players.find(p=>p.id===ids[1]).score,0);
  await delay(600);
  shot('reveal');
  for(let n=1;n<12;n++){
    await waitFor(()=>state.phase==='ask' && state.round===n);
    const c = state.deck[n];
    const answer = require('../BuzzworthyTV/blitz.json').find(item=>item.q===c.q).choices[0];
    const correct = c.choices.indexOf(answer);
    // Request another star every round. Only the first one should count.
    await send({id:ids[0],turn:state.turn,pick:correct,star:true});
    await send({id:ids[1],turn:state.turn,pick:correct,star:n===11});
  }
  await waitFor(()=>state.phase==='count');
  await delay(3800);
  shot('countdown');
  await waitFor(()=>state.phase==='finish');
  assert.equal(state.players.find(p=>p.id===ids[0]).score,1600);
  assert.equal(state.players.find(p=>p.id===ids[1]).score,1600);
  await delay(700);
  shot('podium');
  console.log('Blitz team check passed');
  process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
