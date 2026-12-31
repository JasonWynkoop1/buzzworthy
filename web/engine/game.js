(function () {
// Core game logic for Buzzworthy. One Game instance per room.
// Runs on the Node server (local mode) or inside the TV's browser (online mode).
const { judge } = typeof module !== 'undefined' && module.exports ? require('./judge') : window.BWJudge;

const COLORS = ['#ff5d8f', '#4cc9f0', '#ffd166', '#06d6a0', '#c77dff', '#ff9f1c', '#90e0ef', '#f15bb5'];
const MAX_PLAYERS = 8;
const SPEED = (typeof process !== 'undefined' && Number(process.env.BW_SPEED)) || 1; // test hook: speeds up all timers

const T = {
  buzzWindow: 7000,     // time to buzz after the clue unlocks
  rebuzzWindow: 6000,   // time to buzz after someone misses
  answer: 15000,        // time to type an answer after buzzing
  ddAnswer: 20000,      // daily double answer time (after reading)
  reveal: 4500,         // how long the correct answer stays up
  earlyPenalty: 400,    // lockout for buzzing before the clue unlocks
  finalAnswer: 35000,
  finalStep: 6500,
  hostRead: 30000,      // host mode: fallback if the host forgets to open buzzers
  hostAnswer: 30000,    // host mode: daily double fallback for the host to judge a spoken answer
  hostGrace: 3000,      // host mode: after the answer clock hits zero, the host still has this long to rule
};

// Answer clock choices (seconds) for spoken answers in host mode. 0 means no clock.
const ANSWER_TIMES = [5, 10, 15, 20, 30, 0];
const MAX_ADJUST = 1000000;
// Which stretch of the real-show archive to pull a season from (archive.js has the season ranges).
const ERAS = ['any', 'classic', '2000s', 'recent'];
// Emoji reactions players can send from their phones to float up on the TV.
const REACTIONS = ['👏', '😂', '😱', '🔥', '🤯', '🎉'];
const REACT_GAP = 1200;    // ms between reactions from one player
const REACT_LIFE = 4000;   // ms a reaction stays in the view
const STREAK_HOT = 3;      // correct answers in a row to be "on fire"

function readingTime(text) {
  return Math.max(2500, Math.min(7000, 1200 + text.length * 45));
}

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  constructor(code, packs, onChange) {
    this.code = code;
    this.packs = packs;
    this.selectedPacks = new Set(packs.filter((pk) => pk.selected).map((pk) => pk.id));
    if (!this.selectedPacks.size) this.selectedPacks.add(packs[0].id);
    this.onChange = onChange;
    this.players = new Map();
    this.order = [];
    this.captainId = null;
    this.hostId = null;       // optional host: reads clues and judges spoken answers
    this.hostName = '';
    this.hostConnections = 0;
    this.phase = 'lobby';
    this.round = 0;
    this.rounds = [];
    this.controllerId = null;
    this.clue = null;
    this.timer = null;
    this.deadline = null;
    this.lastResult = null;
    this.final = null;
    this.lastActive = Date.now();
    this.events = 0;
    this.answerTime = 10;     // host mode: seconds a player has to start answering after buzzing in
    this.easyPrev = null;     // pack selection to restore when easy mode is switched off
    // Real-show archive (see archive.js). The page or app that runs the room
    // watches archiveRequest, downloads a season from that era, and hands the
    // packs back with setArchivePacks.
    this.era = 'any';
    this.archiveSeason = null;
    this.archiveRequest = null;  // { id, era } while a new season is wanted
    this.archiveReqId = 0;
    this.archiveLoading = false;
    this.archiveError = false;
    // Board builder: the 12 categories picked ahead of time ([round1, round2]),
    // so the host or captain can look them over and swap any before starting.
    this.draft = null;
    // Category names already played in this room, so Play again deals a fresh board.
    this.played = new Set();
    this.openedAt = 0;        // when buzzers last opened, to time the buzz-in
    this.reactions = [];      // recent emoji reactions [{ id, pid, e, at }]
    this.reactSeq = 0;
    this.onReact = null;      // set by the page or app to show reactions without a full update
  }

  // Categories that have not been played in this room yet (all of them if that leaves too few).
  fresh(categories, need) {
    const unplayed = categories.filter((c) => !this.played.has(c.name.toLowerCase()));
    return unplayed.length >= need ? unplayed : categories;
  }

  // ---------- setup ----------
  // Categories and finals from the chosen packs, without duplicate category names.
  bank() {
    const chosen = this.packs.filter((pk) => this.selectedPacks.has(pk.id));
    const seen = new Set();
    const categories = [];
    for (const pk of chosen) for (const c of pk.categories) {
      const k = c.name.toLowerCase();
      if (!seen.has(k)) { seen.add(k); categories.push(c); }
    }
    let finals = chosen.flatMap((pk) => pk.finals);
    if (!finals.length) finals = this.packs.flatMap((pk) => pk.finals);
    return { categories, finals };
  }

  togglePack(id) {
    const pack = this.packs.find((pk) => pk.id === id);
    if (this.phase !== 'lobby' || !pack) return;
    // A full themed game replaces the current mix. Tap again to restore it.
    if (pack.standalone && !this.selectedPacks.has(id)) {
      this.previousMix = this.selectedPacks;
      this.selectedPacks = new Set([id]);
    } else if (this.selectedPacks.has(id)) {
      this.selectedPacks.delete(id);
      if (pack.standalone && !this.selectedPacks.size && this.previousMix) {
        this.selectedPacks = new Set(this.packs.filter((p) => this.previousMix.has(p.id)).map((p) => p.id));
      }
    } else {
      this.selectedPacks.add(id);
    }
    this.refreshDraft();
    this.touch();
  }

  // Easy mode: only the packs marked easy (casual questions).
  easyPacks() {
    return this.packs.filter((pk) => pk.easy).map((pk) => pk.id);
  }

  easyOn() {
    return this.selectedPacks.size > 0 && [...this.selectedPacks].every((id) => this.packs.some((pk) => pk.id === id && pk.easy));
  }

  toggleEasy() {
    if (this.phase !== 'lobby') return;
    const easy = this.easyPacks();
    if (!easy.length) return;
    if (this.easyOn()) {
      const prev = this.easyPrev && [...this.easyPrev].filter((id) => !easy.includes(id));
      this.selectedPacks = new Set(prev && prev.length ? prev : this.packs.filter((pk) => pk.selected && !pk.easy).map((pk) => pk.id));
      if (!this.selectedPacks.size) {
        const first = this.packs.find((pk) => !pk.easy);
        this.selectedPacks.add(first ? first.id : easy[0]);
      }
      this.easyPrev = null;
    } else {
      this.easyPrev = new Set(this.selectedPacks);
      this.selectedPacks = new Set(easy);
    }
    this.refreshDraft();
    this.touch();
  }

  // ---------- archive era ----------
  hasArchive() {
    return this.packs.some((pk) => pk.id.startsWith('archive-'));
  }

  setEra(era) {
    if (this.phase !== 'lobby' || !ERAS.includes(era) || !this.hasArchive()) return;
    this.era = era;
    this.archiveReqId += 1;
    this.archiveRequest = { id: this.archiveReqId, era };
    this.archiveLoading = true;
    this.archiveError = false;
    this.touch();
  }

  // New archive topic packs arrived (for request id). Keeps the same topics switched on.
  setArchivePacks(packs, season, id) {
    if (id !== this.archiveReqId || this.phase !== 'lobby') return;
    this.archiveLoading = false;
    packs = (packs || []).filter((pk) => pk && pk.categories && pk.categories.length);
    if (!packs.length) { this.archiveError = true; this.touch(); return; }
    const wasOn = new Set([...this.selectedPacks].filter((pid) => pid.startsWith('archive-')));
    const hadArchiveOn = wasOn.size > 0;
    this.packs = packs.concat(this.packs.filter((pk) => !pk.id.startsWith('archive-')));
    for (const pid of [...this.selectedPacks]) if (pid.startsWith('archive-')) this.selectedPacks.delete(pid);
    // An archive refresh may finish after a themed game was selected.
    const themed = this.packs.some((pk) => pk.standalone && this.selectedPacks.has(pk.id));
    for (const pk of packs) if (hadArchiveOn ? wasOn.has(pk.id) : !themed && pk.selected) this.selectedPacks.add(pk.id);
    if (!this.selectedPacks.size) this.selectedPacks.add(packs[0].id);
    this.archiveSeason = season || null;
    this.refreshDraft();
    this.touch();
  }

  archiveFailed(id) {
    if (id !== this.archiveReqId) return;
    this.archiveLoading = false;
    this.archiveError = true;
    this.touch();
  }

  // ---------- board builder ----------
  previewBoard() {
    if (this.phase !== 'lobby') return;
    const all = this.bank().categories.filter((c) => c.clues.length >= 5);
    if (all.length < 12) return { error: 'Pick packs with at least 12 categories in total.' };
    const cats = shuffle(this.fresh(all, 12));
    this.draft = [cats.slice(0, 6), cats.slice(6, 12)];
    this.touch();
  }

  // Swap one previewed category (round r = 1 or 2, column ci) for another one from the chosen packs.
  swapCategory(r, ci) {
    if (this.phase !== 'lobby' || !this.draft) return;
    const row = this.draft[r - 1];
    if (!row || !row[ci]) return;
    const inUse = new Set(this.draft.flat().map((c) => c.name.toLowerCase()));
    const spareAll = this.bank().categories.filter((c) => c.clues.length >= 5 && !inUse.has(c.name.toLowerCase()));
    if (!spareAll.length) return { error: 'No other categories left. Switch on more topics.' };
    const spare = this.fresh(spareAll, 1);
    row[ci] = spare[Math.floor(Math.random() * spare.length)];
    this.touch();
  }

  clearPreview() {
    if (this.phase !== 'lobby') return;
    this.draft = null;
    this.touch();
  }

  // After the packs change, an open preview is rebuilt from the new packs.
  refreshDraft() {
    if (!this.draft) return;
    this.draft = null;
    this.previewBoard();
  }

  setAnswerTime(sec) {
    sec = Number(sec);
    if (!ANSWER_TIMES.includes(sec)) return;
    this.answerTime = sec;
    this.touch();
  }

  // Host or captain fixes a score by hand.
  adjustScore(pid, delta) {
    const p = this.players.get(pid);
    delta = Math.round(Number(delta));
    if (!p || !Number.isFinite(delta) || delta === 0 || Math.abs(delta) > MAX_ADJUST) return;
    p.score = Math.max(-MAX_ADJUST, Math.min(MAX_ADJUST, p.score + delta));
    this.touch();
  }

  buildRounds() {
    const bank = this.bank();
    // Unplayed categories first, then the rest, so a replay only repeats when it has to.
    const cats = shuffle(bank.categories.filter((c) => !this.played.has(c.name.toLowerCase())))
      .concat(shuffle(bank.categories.filter((c) => this.played.has(c.name.toLowerCase()))));
    const used = new Set();
    const pick = () => {
      const out = [];
      for (const c of cats) {
        if (out.length === 6) break;
        if (used.has(c.name) || c.clues.length < 5) continue;
        used.add(c.name);
        out.push(c);
      }
      return out;
    };
    const mk = (r, cs, ddCount) => {
      const board = cs.map((c) => ({
        name: c.name,
        clues: c.clues.slice(0, 5).map((cl, i) => ({
          value: (i + 1) * 200 * r,
          q: cl.q,
          a: cl.a,
          alt: cl.alt || [],
          used: false,
          dd: false,
        })),
      }));
      // Daily doubles prefer the harder rows.
      const slots = [];
      board.forEach((c, ci) => c.clues.forEach((cl, ri) => {
        const w = [0, 1, 3, 4, 3][ri];
        for (let k = 0; k < w; k++) slots.push([ci, ri]);
      }));
      const usedCols = new Set();
      let tries = 0;
      while (ddCount > 0 && tries++ < 200) {
        const [ci, ri] = slots[Math.floor(Math.random() * slots.length)];
        if (usedCols.has(ci)) continue;
        usedCols.add(ci);
        board[ci].clues[ri].dd = true;
        ddCount--;
      }
      return board;
    };
    const chosen = this.draft && this.draft.every((row) => row.length === 6) ? this.draft : null;
    this.rounds = chosen ? [mk(1, chosen[0], 1), mk(2, chosen[1], 2)] : [mk(1, pick(), 1), mk(2, pick(), 2)];
    this.draft = null;
    for (const row of this.rounds) for (const c of row) this.played.add(c.name.toLowerCase());
    const freshFinals = bank.finals.filter((fin) => !this.played.has('final:' + fin.q));
    const f = shuffle(freshFinals.length ? freshFinals : bank.finals)[0];
    if (f) this.played.add('final:' + f.q);
    this.finalClue = f ? { category: f.category, q: f.q, a: f.a, alt: f.alt || [] } : null;
  }

  // ---------- players ----------
  join(pid, name) {
    name = String(name || '').trim().slice(0, 16) || 'Player';
    let p = this.players.get(pid);
    if (pid === this.hostId) return { error: 'You are already hosting this game.' };
    if (p) {
      p.name = name;
    } else {
      if (this.players.size >= MAX_PLAYERS) return { error: 'Room is full (8 players max).' };
      const usedColors = new Set([...this.players.values()].map((x) => x.color));
      p = {
        id: pid,
        name,
        score: 0,
        color: COLORS.find((c) => !usedColors.has(c)) || COLORS[0],
        connections: 0,
        lockUntil: 0,
        lastReact: 0,
      };
      this.resetStats(p);
      this.players.set(pid, p);
      this.order.push(pid);
      if (!this.captainId) this.captainId = pid;
    }
    this.touch();
    return { ok: true };
  }

  // Per-game stats for the streak flames and the end-of-game awards.
  resetStats(p) {
    p.streak = 0;     // correct answers in a row right now
    p.best = 0;       // longest streak this game
    p.right = 0;
    p.wrong = 0;
    p.fastest = null; // quickest buzz-in, in ms
    p.bigWin = 0;     // biggest wager won (Daily Double or final)
  }

  // Count a ruling for the streaks and awards. undo flips an earlier one.
  tally(p, correct, wager, undo) {
    if (!p) return;
    if (undo) {
      // A flipped ruling: move the count across. Streaks are only adjusted forward.
      if (correct) { p.wrong = Math.max(0, p.wrong - 1); p.right++; p.streak++; p.best = Math.max(p.best, p.streak); if (wager) p.bigWin = Math.max(p.bigWin, wager); }
      else { p.right = Math.max(0, p.right - 1); p.wrong++; p.streak = 0; }
      return;
    }
    if (correct) {
      p.right++;
      p.streak++;
      p.best = Math.max(p.best, p.streak);
      if (wager) p.bigWin = Math.max(p.bigWin, wager);
    } else {
      p.wrong++;
      p.streak = 0;
    }
  }

  // A player taps an emoji on their phone; it floats up on the TV.
  react(pid, idx) {
    const p = this.players.get(pid);
    const e = REACTIONS[Number(idx)];
    const now = Date.now();
    if (!p || !e || now - (p.lastReact || 0) < REACT_GAP) return;
    p.lastReact = now;
    this.reactions = this.reactions.filter((r) => now - r.at < REACT_LIFE);
    this.reactions.push({ id: ++this.reactSeq, pid, e, at: now });
    if (this.reactions.length > 12) this.reactions.shift();
    // Only the TV needs to see reactions, so skip the update to every phone when the page allows it.
    if (this.onReact) this.onReact();
    else this.touch();
  }

  // End-of-game awards, worked out from the stats. Each goes to one player.
  awards() {
    const ps = this.order.map((id) => this.players.get(id)).filter(Boolean);
    const out = [];
    const best = (score, ok) => {
      let top = null;
      for (const p of ps) if (ok(p) && (!top || score(p) > score(top))) top = p;
      return top;
    };
    const fast = best((p) => -p.fastest, (p) => p.fastest != null);
    if (fast) out.push({ id: 'fast', title: 'Fastest Finger', pid: fast.id, detail: (fast.fastest / 1000).toFixed(2) + 's buzz' });
    const brain = best((p) => p.right, (p) => p.right > 0);
    if (brain) out.push({ id: 'brain', title: 'Big Brain', pid: brain.id, detail: brain.right + ' right' });
    const hot = best((p) => p.best, (p) => p.best >= STREAK_HOT);
    if (hot) out.push({ id: 'hot', title: 'On Fire', pid: hot.id, detail: hot.best + ' in a row' });
    const roller = best((p) => p.bigWin, (p) => p.bigWin > 0);
    if (roller) out.push({ id: 'roller', title: 'High Roller', pid: roller.id, detail: 'won a $' + roller.bigWin.toLocaleString() + ' bet' });
    const brave = best((p) => p.wrong, (p) => p.wrong >= 3);
    if (brave) out.push({ id: 'brave', title: 'Fearless', pid: brave.id, detail: brave.wrong + ' brave guesses' });
    return out;
  }

  get hostMode() {
    return !!this.hostId;
  }

  // Who gets the captain controls: the host if there is one.
  captain() {
    return this.hostId || this.captainId;
  }

  joinHost(pid, name) {
    if (this.hostId && this.hostId !== pid) return { error: 'This room already has a host.' };
    if (this.players.has(pid)) {
      if (this.phase !== 'lobby') return { error: 'You are already playing in this game.' };
      this.kick(pid);
    }
    this.hostId = pid;
    this.hostName = String(name || '').trim().slice(0, 16) || 'Host';
    this.touch();
    return { ok: true };
  }

  leaveHost(pid) {
    if (this.hostId !== pid) return;
    this.hostId = null;
    this.hostName = '';
    this.hostConnections = 0;
    if (this.phase === 'answering') {
      const pid = this.clue.buzzedId;
      this.setTimer(T.answer, () => this.submitAnswer(pid, '', true));
    }
    this.touch();
  }

  kick(pid) {
    if (this.phase !== 'lobby' || !this.players.has(pid)) return;
    this.players.delete(pid);
    this.order = this.order.filter((x) => x !== pid);
    if (this.captainId === pid) this.captainId = this.order[0] || null;
    if (this.controllerId === pid) this.controllerId = this.order[0] || null;
    this.touch();
  }

  setConnected(pid, delta) {
    if (pid && pid === this.hostId) {
      this.hostConnections = Math.max(0, this.hostConnections + delta);
      this.touch();
      return;
    }
    const p = this.players.get(pid);
    if (!p) return;
    p.connections = Math.max(0, p.connections + delta);
    // Hand the captain role to someone online if the captain drops for good.
    if (this.captainId === pid && p.connections === 0) {
      setTimeout(() => {
        const cap = this.players.get(this.captainId);
        if (cap && cap.connections === 0) {
          const next = this.order.find((id) => this.players.get(id).connections > 0);
          if (next) { this.captainId = next; this.touch(); }
        }
      }, 15000);
    }
    this.touch();
  }

  isConnected(pid) {
    const p = this.players.get(pid);
    return !!p && p.connections > 0;
  }

  // ---------- flow ----------
  setTimer(ms, fn) {
    ms = ms / SPEED;
    clearTimeout(this.timer);
    this.deadline = Date.now() + ms;
    this.duration = ms;
    this.timer = setTimeout(() => { this.timer = null; fn(); }, ms);
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  touch() {
    this.lastActive = Date.now();
    this.events++;
    this.onChange && this.onChange();
  }

  board() {
    return this.round >= 1 && this.round <= 2 ? this.rounds[this.round - 1] : null;
  }

  start() {
    if (this.phase !== 'lobby') return;
    const connected = this.order.filter((id) => this.isConnected(id));
    if (!connected.length) return { error: 'Wait for at least one player to connect.' };
    if (this.archiveLoading) return { error: 'Still loading clues from that era. Try again in a moment.' };
    if (!this.draft && this.bank().categories.length < 12) return { error: 'Pick packs with at least 12 categories in total.' };
    this.buildRounds();
    this.round = 1;
    this.controllerId = connected[Math.floor(Math.random() * connected.length)];
    this.phase = 'board';
    this.touch();
  }

  pick(ci, ri) {
    if (this.phase !== 'board') return;
    const b = this.board();
    const cl = b && b[ci] && b[ci].clues[ri];
    if (!cl || cl.used) return;
    cl.used = true;
    this.lastResult = null;
    this.clue = { ci, ri, cat: b[ci].name, value: cl.value, q: cl.q, a: cl.a, alt: cl.alt, dd: cl.dd, tried: [], buzzedId: null, wager: null, buzzes: [] };
    if (cl.dd) {
      this.phase = 'dd-wager';
      this.clearTimer();
    } else {
      this.phase = 'reading';
      // With a host, buzzers open when the host finishes reading aloud.
      this.setTimer(this.hostMode ? T.hostRead : readingTime(cl.q), () => this.openBuzzers(T.buzzWindow));
    }
    this.touch();
  }

  openNow() {
    if (this.phase === 'reading') this.openBuzzers(T.buzzWindow);
  }

  openBuzzers(window) {
    this.phase = 'open';
    this.clue.buzzedId = null;
    this.openedAt = Date.now();
    this.setTimer(window, () => this.endClue());
    this.touch();
  }

  buzz(pid) {
    const p = this.players.get(pid);
    if (!p || !this.clue) return { result: 'ignored' };
    const now = Date.now();
    if (this.phase === 'reading') {
      p.lockUntil = now + T.earlyPenalty;
      return { result: 'early' };
    }
    // Someone beat them to it: still time it, so everyone sees the buzz order.
    if (this.phase === 'answering' && this.openedAt) {
      if (this.clue.tried.includes(pid) || this.clue.buzzedId === pid || this.clue.buzzes.some((b) => b.pid === pid)) return { result: 'ignored' };
      const late = Math.max(0, now - this.openedAt);
      this.clue.buzzes.push({ pid, ms: late });
      if (p.fastest == null || late < p.fastest) p.fastest = late;
      this.touch();
      return { result: 'late', ms: late };
    }
    if (this.phase !== 'open') return { result: 'ignored' };
    if (this.clue.tried.includes(pid)) return { result: 'tried' };
    if (now < p.lockUntil) return { result: 'early' };
    this.clue.buzzedId = pid;
    // How quickly they buzzed after the buzzers opened (shown on the TV, and for the awards).
    const ms = Math.max(0, now - this.openedAt);
    this.clue.buzzMs = ms;
    if (p.fastest == null || ms < p.fastest) p.fastest = ms;
    // One time per player per clue (a second chance after a miss counts as a new buzz).
    this.clue.buzzes = this.clue.buzzes.filter((b) => b.pid !== pid);
    this.clue.buzzes.push({ pid, ms, won: true });
    this.phase = 'answering';
    if (this.hostMode) this.startAnswerClock(pid);
    else this.setTimer(T.answer, () => this.submitAnswer(pid, '', true));
    this.touch();
    return { result: 'won', ms };
  }

  // Host mode: the visible answer clock. When it hits zero the TV shows "Time's up"
  // and the host gets a short grace period to rule before it counts as a miss.
  startAnswerClock(pid) {
    if (!this.answerTime) { this.clearTimer(); return; }
    const ms = this.answerTime * 1000;
    this.setTimer(ms + T.hostGrace, () => this.submitAnswer(pid, '', true));
    this.deadline = Date.now() + ms / SPEED;
    this.duration = ms / SPEED;
  }

  // The host's ruling on a spoken answer.
  hostJudge(correct) {
    if (this.phase === 'answering') this.submitAnswer(this.clue.buzzedId, null, false, !!correct);
    else if (this.phase === 'dd-answer') this.submitAnswer(this.controllerId, null, false, !!correct);
  }

  submitAnswer(pid, text, timedOut, verdict) {
    const spoken = text === null;
    text = spoken ? null : String(text || '').slice(0, 80);
    const decide = () => (verdict !== undefined ? verdict : !timedOut && judge(text, [this.clue.a, ...this.clue.alt]));
    const shown = () => (spoken ? null : text || '(no answer)');
    if (this.phase === 'answering' && this.clue.buzzedId === pid) {
      const correct = decide();
      const p = this.players.get(pid);
      const v = this.clue.value;
      if (p) p.score += correct ? v : -v;
      this.tally(p, correct, 0);
      this.clue.tried.push(pid);
      this.lastResult = { pid, answer: shown(), correct, delta: v, overridden: false, streak: p ? p.streak : 0 };
      if (correct) {
        this.controllerId = pid;
        this.revealClue();
      } else {
        const remaining = this.order.filter((id) => this.isConnected(id) && !this.clue.tried.includes(id));
        if (remaining.length === 0) this.revealClue();
        else this.openBuzzers(T.rebuzzWindow);
      }
      this.touch();
      return;
    }
    if (this.phase === 'dd-answer' && this.controllerId === pid) {
      const correct = decide();
      const p = this.players.get(pid);
      const v = this.clue.wager;
      if (p) p.score += correct ? v : -v;
      this.tally(p, correct, v);
      this.lastResult = { pid, answer: shown(), correct, delta: v, overridden: false, dd: true, streak: p ? p.streak : 0 };
      this.revealClue();
      this.touch();
    }
  }

  ddWager(pid, amount) {
    if (this.phase !== 'dd-wager' || pid !== this.controllerId) return;
    const max = this.maxDDWager(pid);
    let w = Math.round(Number(amount));
    if (!Number.isFinite(w)) return;
    w = Math.max(5, Math.min(max, w));
    this.clue.wager = w;
    this.phase = 'dd-answer';
    this.setTimer(readingTime(this.clue.q) + (this.hostMode ? T.hostAnswer : T.ddAnswer), () => this.submitAnswer(pid, '', true));
    this.touch();
  }

  maxDDWager(pid) {
    const p = this.players.get(pid);
    return Math.max(p ? p.score : 0, 1000 * this.round);
  }

  endClue() {
    if (!this.clue) return;
    if (this.phase === 'answering') {
      this.submitAnswer(this.clue.buzzedId, '', true);
      return;
    }
    this.revealClue();
  }

  revealClue() {
    this.phase = 'reveal';
    this.setTimer(T.reveal, () => this.afterReveal());
    this.touch();
  }

  afterReveal() {
    this.clue = null;
    const b = this.board();
    const left = b.some((c) => c.clues.some((cl) => !cl.used));
    if (!left) {
      this.phase = 'round-end';
      this.clearTimer();
    } else {
      this.phase = 'board';
      this.clearTimer();
      // If whoever is in control left, give control to someone who is here.
      if (!this.isConnected(this.controllerId)) {
        const here = this.order.filter((id) => this.isConnected(id));
        if (here.length) this.controllerId = here[0];
      }
    }
    this.touch();
  }

  // Captain or TV moves things along.
  advance() {
    if (this.phase === 'round-end') {
      if (this.round === 1) {
        this.round = 2;
        // Lowest score picks first in round two.
        const connected = this.order.filter((id) => this.isConnected(id));
        const sorted = (connected.length ? connected : this.order.slice()).sort((a, b) => this.players.get(a).score - this.players.get(b).score);
        this.controllerId = sorted[0];
        this.phase = 'board';
        this.touch();
      } else {
        this.startFinal();
      }
    } else if (this.phase === 'reveal') {
      this.clearTimer();
      this.afterReveal();
    } else if (this.phase === 'final-wager') {
      this.beginFinalClue();
    } else if (this.phase === 'final-answer') {
      this.clearTimer();
      this.beginFinalReveal();
    } else if (this.phase === 'final-reveal') {
      this.finalStep();
    }
  }

  skipClue() {
    if (['reading', 'open', 'answering'].includes(this.phase)) {
      if (this.phase === 'answering') {
        // Treat as no answer for the buzzed player.
        this.submitAnswer(this.clue.buzzedId, '', true);
        if (this.phase !== 'reveal') this.revealClue();
      } else {
        this.revealClue();
      }
    } else if (this.phase === 'dd-wager' || this.phase === 'dd-answer') {
      if (this.phase === 'dd-wager') this.clue.wager = 0;
      this.revealClue();
    }
  }

  // Skip to the end of the current round (handy for short games).
  endRound() {
    const b = this.board();
    if (!b || !['board'].includes(this.phase)) return;
    b.forEach((c) => c.clues.forEach((cl) => { cl.used = true; }));
    this.phase = 'round-end';
    this.clearTimer();
    this.touch();
  }

  // Flip the last automatic judgment (typo or a generous call).
  override() {
    const r = this.lastResult;
    if (!r || this.phase.startsWith('final')) return;
    const p = this.players.get(r.pid);
    if (!p) return;
    const sign = r.correct ? -1 : 1;
    p.score += sign * 2 * r.delta;
    r.correct = !r.correct;
    r.overridden = !r.overridden;
    this.tally(p, r.correct, r.dd ? r.delta : 0, true);
    r.streak = p.streak;
    if (r.correct) {
      this.controllerId = r.pid;
      if (['open', 'reading', 'answering'].includes(this.phase)) this.revealClue();
    }
    this.touch();
  }

  // ---------- final round ----------
  startFinal() {
    this.round = 3;
    const eligible = this.order.filter((id) => this.players.get(id).score > 0);
    if (!this.finalClue || eligible.length === 0) {
      this.phase = 'gameover';
      this.clearTimer();
      this.touch();
      return;
    }
    this.final = {
      category: this.finalClue.category,
      q: this.finalClue.q,
      a: this.finalClue.a,
      alt: this.finalClue.alt,
      eligible,
      wagers: {},
      answers: {},
      results: {},
      revealOrder: [],
      revealIndex: -1,
    };
    this.phase = 'final-wager';
    this.clearTimer();
    this.touch();
  }

  finalWager(pid, amount) {
    if (this.phase !== 'final-wager' || !this.final.eligible.includes(pid) || pid in this.final.wagers) return;
    const p = this.players.get(pid);
    let w = Math.round(Number(amount));
    if (!Number.isFinite(w)) return;
    w = Math.max(0, Math.min(p.score, w));
    this.final.wagers[pid] = w;
    this.touch();
    const waiting = this.final.eligible.filter((id) => this.isConnected(id) && !(id in this.final.wagers));
    if (waiting.length === 0) this.beginFinalClue();
  }

  beginFinalClue() {
    if (this.phase !== 'final-wager') return;
    for (const id of this.final.eligible) if (!(id in this.final.wagers)) this.final.wagers[id] = 0;
    this.phase = 'final-answer';
    this.setTimer(T.finalAnswer, () => this.beginFinalReveal());
    this.touch();
  }

  finalAnswer(pid, text) {
    if (this.phase !== 'final-answer' || !this.final.eligible.includes(pid)) return;
    if (pid in this.final.answers) return; // locked in already
    this.final.answers[pid] = String(text || '').slice(0, 80);
    this.touch();
    const waiting = this.final.eligible.filter((id) => this.isConnected(id) && !(id in this.final.answers));
    if (waiting.length === 0) {
      // Short pause so the last player sees "locked in" before the reveal.
      this.setTimer(1500, () => this.beginFinalReveal());
    }
  }

  beginFinalReveal() {
    if (this.phase !== 'final-answer') return;
    const f = this.final;
    for (const id of f.eligible) {
      const ans = f.answers[id] || '';
      f.results[id] = { answer: ans || '(no answer)', correct: judge(ans, [f.a, ...f.alt]), shown: false, applied: false };
    }
    f.revealOrder = f.eligible.slice().sort((a, b) => this.players.get(a).score - this.players.get(b).score);
    f.revealIndex = -1;
    this.phase = 'final-reveal';
    this.finalStep();
  }

  finalStep() {
    const f = this.final;
    f.revealIndex++;
    if (f.revealIndex >= f.revealOrder.length) {
      this.phase = 'gameover';
      this.clearTimer();
      this.touch();
      return;
    }
    const id = f.revealOrder[f.revealIndex];
    const r = f.results[id];
    const p = this.players.get(id);
    r.shown = true;
    if (p && !r.applied) {
      p.score += r.correct ? f.wagers[id] : -f.wagers[id];
      this.tally(p, r.correct, f.wagers[id]);
      r.applied = true;
    }
    this.setTimer(T.finalStep, () => this.finalStep());
    this.touch();
  }

  // Flip a final-round judgment for one player.
  finalOverride(pid) {
    if (!this.final || !['final-reveal', 'gameover'].includes(this.phase)) return;
    const r = this.final.results[pid];
    const p = this.players.get(pid);
    if (!r || !r.applied || !p) return;
    const w = this.final.wagers[pid];
    p.score += r.correct ? -2 * w : 2 * w;
    r.correct = !r.correct;
    r.overridden = !r.overridden;
    this.tally(p, r.correct, w, true);
    this.touch();
  }

  playAgain() {
    if (this.phase !== 'gameover') return;
    for (const p of this.players.values()) { p.score = 0; this.resetStats(p); }
    this.phase = 'lobby';
    this.round = 0;
    this.draft = null;
    this.clue = null;
    this.final = null;
    this.lastResult = null;
    this.clearTimer();
    this.touch();
  }

  // ---------- views ----------
  view(role, pid) {
    const showAnswer = this.phase === 'reveal';
    const v0now = Date.now();
    const b = this.board();
    const v = {
      code: this.code,
      phase: this.phase,
      round: this.round,
      now: Date.now(),
      deadline: this.deadline,
      duration: this.duration,
      captainId: this.captain(),
      hostMode: this.hostMode,
      hostName: this.hostName,
      hostConnected: this.hostConnections > 0,
      controllerId: this.controllerId,
      players: this.order.map((id) => {
        const p = this.players.get(id);
        return { id, name: p.name, score: p.score, color: p.color, connected: p.connections > 0, streak: p.streak };
      }),
      board: b && b.map((c) => ({ name: c.name, clues: c.clues.map((cl) => ({ value: cl.value, used: cl.used })) })),
      clue: this.clue && {
        ci: this.clue.ci,
        ri: this.clue.ri,
        cat: this.clue.cat,
        value: this.clue.value,
        dd: this.clue.dd,
        wager: this.clue.wager,
        q: this.phase === 'dd-wager' ? null : this.clue.q,
        answer: showAnswer ? this.clue.a : null,
        buzzedId: this.clue.buzzedId,
        buzzMs: this.clue.buzzMs == null ? null : this.clue.buzzMs,
        // Everyone who buzzed on this clue, fastest first, with their time in ms.
        buzzes: this.clue.buzzes.slice().sort((a, b) => a.ms - b.ms).map((b) => ({ pid: b.pid, ms: b.ms, won: !!b.won })),
        tried: this.clue.tried,
      },
      lastResult: this.lastResult,
      answerTime: this.answerTime,
      hotStreak: STREAK_HOT,
      reactions: this.reactions.filter((r) => v0now - r.at < REACT_LIFE).map((r) => ({ id: r.id, pid: r.pid, e: r.e })),
    };
    if (this.phase === 'gameover') v.awards = this.awards();
    if (this.phase === 'lobby') {
      v.packs = this.packs.map((pk) => ({ id: pk.id, title: pk.title, description: pk.description, count: pk.categories.length, selected: this.selectedPacks.has(pk.id), easy: !!pk.easy }));
      v.categoryCount = this.bank().categories.length;
      v.easyAvailable = this.easyPacks().length > 0;
      v.easyMode = this.easyOn();
      v.hasArchive = this.hasArchive();
      v.era = this.era;
      v.eras = ERAS;
      v.archiveSeason = this.archiveSeason;
      v.archiveLoading = this.archiveLoading;
      v.archiveError = this.archiveError;
      v.draft = this.draft && this.draft.map((row) => row.map((c) => c.name));
    }
    if (this.final) {
      const f = this.final;
      const showQ = ['final-answer', 'final-reveal', 'gameover'].includes(this.phase);
      const done = ['final-reveal', 'gameover'].includes(this.phase);
      v.final = {
        category: f.category,
        q: showQ ? f.q : null,
        answer: done && (this.phase === 'gameover' || f.revealIndex >= 0) ? f.a : null,
        eligible: f.eligible,
        wagered: Object.keys(f.wagers),
        answered: Object.keys(f.answers),
        revealIndex: f.revealIndex,
        reveals: done
          ? f.revealOrder.slice(0, f.revealIndex + 1).map((id) => ({ id, ...f.results[id], wager: f.wagers[id] }))
          : [],
      };
    }
    if (role === 'player' && pid) {
      const p = this.players.get(pid);
      v.me = p ? {
        id: pid,
        score: p.score,
        isCaptain: this.captain() === pid,
        maxDD: this.phase === 'dd-wager' ? this.maxDDWager(pid) : null,
        finalWager: this.final ? this.final.wagers[pid] : undefined,
        finalAnswer: this.final ? this.final.answers[pid] : undefined,
      } : null;
    }
    if (role === 'host' && pid === this.hostId) {
      v.me = { id: pid, isHost: true, isCaptain: true, name: this.hostName };
      // Only the host's phone ever gets the answers ahead of time.
      v.secret = {
        q: this.clue ? this.clue.q : null,
        answer: this.clue ? this.clue.a : null,
        alt: this.clue ? this.clue.alt : [],
        finalAnswer: this.final ? this.final.a : null,
        finalAnswers: this.final && this.phase === 'final-answer' ? this.final.answers : null,
        // Where the daily doubles hide on the current board (host only).
        dd: b ? b.map((c) => c.clues.map((cl) => cl.dd)) : null,
      };
    }
    return v;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = { Game, T, REACTIONS };
else window.BWGame = { Game, T, REACTIONS };
})();
