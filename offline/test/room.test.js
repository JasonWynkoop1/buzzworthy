const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createServer } = require('node:net');
const { join } = require('node:path');
const test = require('node:test');

test('offline launch serves both screens and resumes a player in a hosted game', { timeout: 15000 }, async (t) => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise(resolve => probe.close(resolve));

  const server = spawn(process.execPath, [join(__dirname, '../server.js')], {
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ctrl = new AbortController();
  t.after(() => { ctrl.abort(); server.kill(); });
  await new Promise((resolve, reject) => {
    let out = '';
    server.stdout.on('data', chunk => { out += chunk; if (out.includes('BUZZWORTHY is running')) resolve(); });
    server.once('error', reject);
    server.once('exit', code => reject(new Error(`offline server exited: ${code}`)));
  });

  const base = `http://127.0.0.1:${port}`;
  const get = (path, signal = ctrl.signal) => fetch(base + path, { signal });
  const post = async (path, body) => {
    const r = await fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: ctrl.signal,
    });
    assert.equal(r.status, 200, path);
    const data = await r.json();
    assert.equal(data.error, undefined, JSON.stringify(data));
    return data;
  };
  for (const path of ['/', '/play', '/config.js']) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(await r.text(), path === '/config.js' ? /mode: 'local'/ : /<title>Buzzworthy/);
  }
  const { code: room, tvKey } = await post('/api/create', {});
  const host = await post('/api/join', { room, name: 'QA Host', host: true });
  const player = await post('/api/join', { room, name: 'QA Player' });
  const act = (type, body) => post('/api/act', { room, type, ...body });
  async function snapshot(params, ready = () => true) {
    const stream = new AbortController();
    const cancel = () => stream.abort();
    ctrl.signal.addEventListener('abort', cancel, { once: true });
    try {
      const r = await get('/events?' + new URLSearchParams({ room, ...params }), stream.signal);
      assert.match(r.headers.get('content-type'), /text\/event-stream/);
      const reader = r.body.getReader();
      const decoder = new TextDecoder();
      let pending = '';
      for (;;) {
        const { done, value } = await reader.read();
        assert.equal(done, false, 'stream ended before expected state');
        pending += decoder.decode(value, { stream: true });
        const events = pending.split('\n\n');
        pending = events.pop();
        for (const event of events) if (event.startsWith('data: ')) {
          const state = JSON.parse(event.slice(6));
          if (ready(state)) return state;
        }
      }
    } finally {
      stream.abort();
      ctrl.signal.removeEventListener('abort', cancel);
    }
  }

  assert.equal((await snapshot({ tvKey })).phase, 'lobby');
  // Keep the player connected, as the real phone does, while the host starts.
  const connected = await get('/events?' + new URLSearchParams({ room, pid: player.pid }));
  assert.equal(connected.status, 200);
  t.after(() => connected.body.cancel().catch(() => {}));
  await act('start', { pid: host.pid });
  const board = await snapshot({ pid: host.pid });
  assert.equal(board.phase, 'board');
  assert.equal(board.board.length, 6);
  const ri = board.secret.dd[0].findIndex(dd => !dd);
  assert.ok(ri >= 0);
  await act('pick', { pid: host.pid, ci: 0, ri });
  const clue = await snapshot({ pid: player.pid });
  assert.equal(clue.clue.answer, null);
  assert.equal(clue.secret, undefined);
  assert.ok((await snapshot({ pid: host.pid })).secret.answer);
  await act('openNow', { pid: host.pid });
  assert.equal((await act('buzz', { pid: player.pid })).result, 'won');
  await act('judge', { pid: host.pid, correct: true });
  const scored = await snapshot({ pid: player.pid });
  assert.equal(scored.me.score, clue.clue.value);
  const rejoined = await post('/api/join', { room, pid: player.pid, name: 'QA Player' });
  assert.equal(rejoined.pid, player.pid);
  assert.equal((await snapshot({ pid: rejoined.pid })).me.score, clue.clue.value);
});
