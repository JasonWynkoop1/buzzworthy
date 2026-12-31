const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Game } = require('../web/engine/game');
const { normalizePack, act } = require('../web/engine/rules');
const { judge } = require('../web/engine/judge');
const pack = (id) => normalizePack(id, require('../web/questions/' + id + '.json'));
const house = require('../web/questions/index.json').map(pack);
const run = (t, hosted = false) => {
  const g = new Game('TEST', house);
  t.after(() => g.clearTimer());
  for (const id of ['p1', 'p2']) { g.join(id, id); g.setConnected(id, 1); }
  if (hosted) { g.joinHost('host','Host'); g.setConnected('host', 1); }
  return g;
};
const action = (g, type, data = {}, role = 'tv', pid = null) => act(g, role, pid, { type, ...data });

test('typed judging accepts equivalent numbers and minor spelling errors without awarding incorrect digits', () => {
  for (const [given, answer, expected] of [
    ['12.1', '1.21', false], ['-5', '5', false], ['What is 1.210?', '1.21', true],
    ['1,000', '1000', true], ['eight', '8', true], ['eight', '9', false],
    ['Apollo 12', 'Apollo 13', false], ['What is Shakespear?', 'Shakespeare', true],
    ['cafe', 'café', true], ['George Washington', 'Washington', true],
  ]) assert.equal(judge(given, [answer]), expected, given + ' vs. ' + answer);
});

test('shared engine stays identical in web, offline and Apple TV builds', () => {
  for (const f of ['game.js', 'rules.js', 'judge.js']) {
    const read = (dir) => fs.readFileSync(path.resolve(__dirname, '..', dir, f), 'utf8');
    assert.equal(read('web/engine'), read('offline/public/engine'));
    assert.equal(read('web/engine'), read('tvos/BuzzworthyTV/Engine'));
  }
});

test('auto-judged game: preview, incorrect buzz, rebound, Daily Double, Final and replay', (t) => {
  const g = run(t);
  assert.equal(g.previewBoard(), undefined);
  assert.equal(new Set(g.draft.flat().map(c => c.name)).size, 12);
  g.start();
  assert.deepEqual(g.rounds.map(r => r.length), [6,6]);
  const ctrl = g.controllerId;
  const other = g.order.find(id => id !== ctrl);
  assert.equal(action(g, 'pick', { ci: 0, ri: 0 }, 'player', other).error, 'not your pick');
  action(g, 'pick', { ci: 0, ri: 0 }, 'player', ctrl);
  assert.equal(g.view('player', ctrl).clue.answer, null);
  assert.equal(g.buzz(ctrl).result, 'early');
  g.openNow();
  assert.equal(g.buzz(other).result, 'won');
  assert.equal(g.buzz(ctrl).result, 'late');
  g.submitAnswer(other, 'incorrect');
  assert.equal(g.phase, 'open');
  assert.equal(g.buzz(other).result, 'tried');
  // A brief early lockout ends before the next legitimate buzz.
  g.players.get(ctrl).lockUntil = 0;
  assert.equal(g.buzz(ctrl).result, 'won');
  g.submitAnswer(ctrl, g.clue.a);
  assert.equal(g.players.get(ctrl).score, 200);
  assert.equal(g.players.get(other).score, -200);
  g.advance();
  const ci = g.board().findIndex(c => c.clues.some(x => x.dd));
  g.pick(ci, g.board()[ci].clues.findIndex(x => x.dd));
  assert.equal(g.view('tv').clue.q, null);
  g.ddWager(ctrl, 500);
  g.submitAnswer(ctrl, g.clue.a);
  assert.equal(g.players.get(ctrl).score, 700);
  g.advance(); g.endRound(); g.advance();
  assert.equal(g.round, 2);
  assert.equal(g.controllerId, other);
  g.adjustScore(other, 600);
  g.endRound(); g.advance();
  assert.equal(g.phase, 'final-wager');
  g.finalWager(ctrl, 300);
  g.finalWager(ctrl, 600);
  assert.equal(g.view('player',ctrl).me.finalWager, 300);
  assert.equal(action(g, 'kick', { targetPid: other }).error, 'You can only remove players before the game starts.');
  g.finalWager(other, 50);
  assert.equal(g.phase, 'final-answer');
  assert.equal(g.view('player', other).final.answer, null);
  g.finalAnswer(ctrl, g.final.a); g.finalAnswer(other, 'incorrect'); g.advance();
  assert.equal(g.phase, 'final-reveal');
  g.advance(); g.advance();
  assert.equal(g.phase, 'gameover');
  assert.equal(g.players.get(ctrl).score, 1000);
  assert.equal(g.players.get(other).score, 350);
  g.playAgain();
  assert.equal(g.phase, 'lobby');
  assert.deepEqual([...g.players.values()].map(p => p.score), [0, 0]);
  g.start();
  assert.equal(g.phase, 'board');
});

test('hosted game: only host picks, spoken judging, host departure recovers an untimed clue', (t) => {
  const g = run(t, true);
  assert.match(g.join('host', 'Host').error, /hosting/);
  g.start();
  const ctrl = g.controllerId;
  assert.match(action(g, 'pick', { ci:0, ri:0 }, 'player', ctrl).error, /Tell the host/);
  action(g, 'pick', { ci:0, ri:0 }, 'player', 'host');
  assert.equal(g.view('host', 'host').secret.answer, g.clue.a);
  assert.equal(g.view('player', ctrl).secret, undefined);
  g.openNow(); g.buzz(ctrl);
  assert.match(action(g, 'answer', { text:g.clue.a }, 'player',ctrl).error, /host judges/);
  action(g, 'judge', { correct: true }, 'player', 'host');
  assert.equal(g.players.get(ctrl).score, 200);
  g.advance(); g.setAnswerTime(0); g.pick(1,0); g.openNow(); g.buzz(ctrl);
  assert.equal(g.deadline, null);
  action(g, 'leaveHost', {}, 'player', 'host');
  assert.equal(g.hostMode, false);
  assert.ok(g.deadline > Date.now());
  action(g, 'answer', { text:g.clue.a }, 'player', ctrl);
  assert.equal(g.phase, 'reveal');
});

test('offline players do not get first control in either round', (t) => {
  const g = run(t);
  // A disconnected first-round player stays on the scoreboard but cannot get control.
  g.players.get('p2').connections = 0;
  g.start(); assert.equal(g.controllerId, 'p1');
  g.adjustScore('p1', 200);
  g.endRound(); g.advance(); assert.equal(g.controllerId, 'p1');
});

test('easy mode and archive era keep a playable two-round board', (t) => {
  const g = run(t);
  g.toggleEasy(); assert.equal(g.easyOn(), true);
  g.previewBoard(); assert.equal(g.draft.flat().length, 12);
  g.toggleEasy(); assert.equal(g.easyOn(), false);
  const initial = { ...house[0], id:'archive-topic' };
  g.packs = [initial, ...g.packs];
  g.setEra('classic'); const old = g.archiveReqId;
  g.setEra('recent'); const next = g.archiveReqId;
  g.setArchivePacks([{ ...initial, title:'Stale' }], 8, old);
  assert.equal(g.archiveLoading, true);
  assert.match(g.start().error, /loading/);
  g.setArchivePacks([{ ...initial, title:'New' }], 28, next);
  assert.equal(g.archiveSeason, 28);
  assert.equal(g.archiveLoading, false);
  g.start(); assert.equal(g.board().length, 6);
});

test('Apple TV bridge sends removal and reconnect snapshots for the correct phone', () => {
  const vm = require('node:vm');
  const events = [], tv = [], timers = new Map();
  const ctx = vm.createContext({ __native: {
    send: (channel,event,payload) => events.push({channel,event,payload:JSON.parse(payload)}),
    state: (payload) => tv.push(JSON.parse(payload)), log: () => {},
    schedule: (id,ms,repeat) => timers.set(id,{ms,repeat}), cancel: (id) => timers.delete(id),
  } });
  const dir = path.resolve(__dirname,'../tvos/BuzzworthyTV/Engine');
  for (const f of ['shim','judge','game','rules','archive','hub']) vm.runInContext(fs.readFileSync(path.join(dir,f+'.js'),'utf8'),ctx);
  const packs = JSON.stringify(house.map(p => ({id:p.id,data:p})));
  const code = ctx.Hub.create(packs);
  const p1 = '1234567890abcdef', p2 = 'abcd1234567890ef';
  const phone = (event,pid,body) => ctx.Hub.onMessage(event, JSON.stringify({pid,name:pid,body}));
  const flush = () => {
    for (const [id,t] of [...timers]) if (!t.repeat && t.ms === 25) {
      timers.delete(id); ctx.__fire(id,false);
    }
  };
  phone('join', p1); phone('join', p2); flush();
  assert.equal(tv.at(-1).players.length, 2);
  ctx.Hub.act(JSON.stringify({type:'kick',targetPid:p2})); flush();
  assert.equal(tv.at(-1).players.length, 1);
  const stateFor = pid => events.filter(e => e.channel === 'bw:'+code+':'+pid && e.event === 'state').at(-1).payload;
  assert.equal(stateFor(p2).me, null);
  phone('hello', p2); assert.equal(stateFor(p2).gone, true);
  phone('act', p1, {type:'start'}); flush();
  assert.equal(stateFor(p1).phase,'board');
  ctx.Hub.resendAll();
  assert.equal(stateFor(p1).me.id,p1);
  assert.equal(stateFor(p2).gone,true);
});

test('2026 Rewind selects a complete themed game even during an archive refresh', (t) => {
  const g = run(t);
  const archive = { ...house[0], id: 'archive-topic', selected: true };
  g.packs.unshift(archive);
  g.selectedPacks = new Set([archive.id]);
  const toggle = () => action(g, 'togglePack', { pack: 'rewind2026' });
  toggle();
  assert.deepEqual([...g.selectedPacks], ['rewind2026']);
  toggle();
  assert.deepEqual([...g.selectedPacks], [archive.id]);
  g.setEra('recent');
  toggle();
  g.setArchivePacks([archive], 42, g.archiveReqId);
  assert.deepEqual([...g.selectedPacks], ['rewind2026']);
  g.previewBoard();
  g.start();
  const rewind = pack('rewind2026');
  assert.deepEqual(g.rounds.flat().map(c => c.name).sort(), rewind.categories.map(c => c.name).sort());
  assert(rewind.finals.some(f => f.q === g.finalClue.q));
  for (const clue of [...rewind.categories.flatMap(c => c.clues), ...rewind.finals]) {
    const answers = [clue.a, ...(clue.alt || [])];
    for (const answer of answers) assert(judge(answer, answers), answer);
  }
});
