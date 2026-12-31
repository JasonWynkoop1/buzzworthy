const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const bank = require('../web/midnight/questions.json');

test('Ball Drop Blitz has five complete games with four distinct choices per question', () => {
  assert.equal(new Set(bank.map(c=>c.q)).size,60);
  const categories = new Set(bank.map(c=>c.category));
  assert.equal(categories.size,12);
  for(const topic of categories)assert.equal(bank.filter(c=>c.category===topic).length,5);
  for(const c of bank){
    assert(c.q.trim());
    assert.equal(c.choices.length,4);
    assert.equal(new Set(c.choices.map(a=>a.trim().toLowerCase())).size,4);
  }
});

test('five matches use all questions once and score each entry once per turn', () => {
  const ctx = vm.createContext({
    location:{search:''},URLSearchParams,crypto:require('node:crypto').webcrypto,
    document:{querySelector:()=>({addEventListener(){}})},
    localStorage:new Map(),sessionStorage:new Map(),questions:bank,
  });
  ctx.localStorage.getItem=ctx.sessionStorage.getItem=()=>null;
  const src=fs.readFileSync(require.resolve('../web/midnight/game.js'),'utf8');
  const run=code=>vm.runInContext(code,ctx);
  run(src.slice(0,src.indexOf('init().catch')));
  run(`update=()=>{};bank=questions;
       addPlayer(id,'One');addPlayer(crypto.randomUUID(),'Two');`);
  const seen=new Set();
  for(let match=0;match<5;match++){
    run('deal()');
    for(let n=0;n<12;n++){
      if(n)run('game.round++;ask()');
      const card=run('game.deck[game.round]');
      assert(!seen.has(card.q));
      seen.add(card.q);
      assert.equal(card.choices[card.correct],bank.find(c=>c.q===card.q).choices[0]);
      run(`receive({payload:{id,turn:'old',pick:0}})`);
      assert.equal(run('player().pick'),null);
      run(`receive({payload:{id,turn:game.turn,star:${match%2===1},pick:game.deck[game.round].correct}});
           receive({payload:{id,turn:game.turn,pick:(game.deck[game.round].correct+1)%4}});
           reveal();reveal();`);
    }
    assert.equal(run('player().score'),match%2===1 ? 1600 : 1500);
    assert.equal(run('game.players[1].score'),0);
  }
  assert.equal(seen.size,60);
});

test('Apple TV bundles the same Ball Drop Blitz games as the web', () => {
  assert.deepEqual(require('../tvos/BuzzworthyTV/blitz.json'), bank);
});
