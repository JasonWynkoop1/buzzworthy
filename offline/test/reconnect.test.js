const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

function setup() {
  const streams = [];
  const pending = new Map();
  let nextTimer = 0;
  class EventSource {
    static CLOSED = 2;
    constructor(url) { this.url = url; streams.push(this); }
    close() { this.readyState = EventSource.CLOSED; }
    fail() { this.close(); this.onerror(); }
  }
  const context = vm.createContext({
    EventSource, URLSearchParams, window: {},
    setTimeout(fn) { pending.set(++nextTimer, fn); return nextTimer; },
    clearTimeout(id) { pending.delete(id); },
  });
  vm.runInContext(fs.readFileSync(join(__dirname, '../public/common.js'), 'utf8'), context);
  return { bw: vm.runInContext('BW', context), streams, pending };
}

test('disposal cancels a pending retry and ignores old-stream events', () => {
  const { bw, streams, pending } = setup();
  const states = [];
  const disconnect = bw.connect({ room: 'TEST' }, s => states.push(s));
  streams[0].fail();
  assert.equal(pending.size, 1);
  const retry = pending.values().next().value;
  disconnect();
  assert.equal(pending.size, 0);
  retry(); // a timer callback that was already queued must also be harmless
  streams[0].onmessage({ data: '{"now":0}' });
  assert.equal(streams.length, 1);
  assert.deepEqual(states, []);
});

test('a terminal connection failure schedules one retry and delivers new state', () => {
  const { bw, streams, pending } = setup();
  const states = [];
  const disconnect = bw.connect({ room: 'TEST' }, s => states.push(s.room));
  streams[0].fail();
  streams[0].fail();
  assert.equal(pending.size, 1);
  const [id, retry] = pending.entries().next().value;
  pending.delete(id);
  retry();
  assert.equal(streams.length, 2);
  streams[0].onmessage({ data: '{"room":"old","now":0}' });
  streams[1].onmessage({ data: '{"room":"new","now":0}' });
  assert.deepEqual(states, ['new']);
  disconnect();
});
