import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sim, VARS } from '../src/sim.js';
import { fakeMsfs, until } from './fake-msfs.mjs';

const cfg = { ack_event: 'ATC_MENU_1', pause_event: 'PAUSE_ON', resume_event: 'PAUSE_OFF' };
function start(t, port, options = {}) {
  const lines = [];
  const sim = new Sim({ cfg, log: (l) => lines.push(l), address: { host: '127.0.0.1', port }, reconnectMs: 50, pollMs: 50, maxAgeMs: 300, ...options });
  sim.lines = lines;
  sim.start();
  t.after(() => sim.stop());
  return sim;
}

test('commands and flight data', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const sim = start(t, msfs.port);
  await until(() => sim.values.size === VARS.length);
  assert.equal(msfs.app, 'WristLink');
  assert.deepEqual([...msfs.variables.values()], VARS.map(([, name, unit]) => [name, unit]));
  assert.equal(sim.telemetry().altitude_ft, 1020);
  assert.equal(sim.problem(), null);
  for (const key of ['pause', 'resume', 'ack']) sim.send(key);
  await until(() => msfs.fired.length === 3);
  assert.deepEqual(msfs.fired, ['PAUSE_ON', 'PAUSE_OFF', 'ATC_MENU_1']);
});

test('refuses commands without MSFS, logs once and never sends them later', async (t) => {
  const probe = await fakeMsfs(); const { port } = probe; await probe.close();
  const sim = start(t, port);
  await until(() => sim.lines.length > 0);
  assert.throws(() => sim.send('pause'), /NOT sent: Simulator not connected/);
  assert.throws(() => sim.telemetry(), /not connected/);
  await new Promise((r) => setTimeout(r, 300));   // several retries
  assert.deepEqual(sim.lines, ['SimConnect: Simulator not connected; start MSFS and retry']);
  const msfs = await fakeMsfs({ port }); t.after(msfs.close);
  await until(() => sim.connected);
  sim.send('resume');
  await until(() => msfs.fired.length > 0);
  assert.deepEqual(msfs.fired, ['PAUSE_OFF']);
});

for (const how of ['quit', 'crash']) test(`reconnects after ${how}`, async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const sim = start(t, msfs.port);
  await until(() => sim.connected);
  msfs[how]();
  await until(() => !sim.connected);
  await until(() => sim.connected);
  assert.equal(msfs.connections, 2);
  sim.send('pause');
  await until(() => msfs.fired.length === 1);
});

test('old flight data is not shown', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const sim = start(t, msfs.port);
  await until(() => sim.values.size === VARS.length);
  msfs.answer = false;
  await new Promise((r) => setTimeout(r, 400));
  assert.throws(() => sim.telemetry(), /No fresh flight data/);
  assert.equal(sim.connected, true);   // RESUME must still work while a paused sim sends nothing
  sim.send('resume');
  await until(() => msfs.fired.length === 1);
});

test('a simulator that never answers, and stopping', async (t) => {
  const msfs = await fakeMsfs({ silent: true }); t.after(msfs.close);
  const sim = start(t, msfs.port, { openMs: 100 });
  await until(() => /did not answer/.test(sim.problem()));
  await until(() => msfs.connections > 1);
  sim.stop();
  const { connections } = msfs;
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(msfs.connections, connections);
  assert.throws(() => sim.send('pause'), /NOT sent: Receiver stopping/);
});

test('a rejected event is named in the log', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const sim = start(t, msfs.port, { cfg: { ...cfg, ack_event: 'BAD_EVENT' } });
  await until(() => sim.lines.some((l) => /exception: .*event BAD_EVENT/.test(l)));
});

for (const reported of [true, false]) test(`PAUSE pauses and resumes, MSFS reports it: ${reported}`, async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  msfs.reportPause = reported;
  const sim = start(t, msfs.port);
  const press = () => { sim.toggled.at = -Infinity; return sim.togglePause(); };   // as if enough time has passed
  await until(() => sim.values.size === VARS.length);
  assert.equal(press(), 'pause');
  assert.equal(sim.togglePause(), 'pause', 'the same tap twice does not resume');
  await until(() => msfs.fired.length === 2);
  assert.equal(press(), 'resume');
  assert.equal(press(), 'pause');
  await until(() => msfs.fired.length === 4);
  assert.deepEqual(msfs.fired, ['PAUSE_ON', 'PAUSE_ON', 'PAUSE_OFF', 'PAUSE_ON']);
});

test('PAUSE follows a pause made in MSFS, also from before the connection', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  msfs.pause = 1;
  const sim = start(t, msfs.port);
  await until(() => sim.paused);
  msfs.setPause(0);
  await until(() => !sim.paused);
  msfs.setPause(4);   // Active Pause is something else
  await until(() => sim.lines.includes('Simulator pause state: 4'));
  assert.equal(sim.togglePause(), 'pause');
  sim.stop();
  assert.throws(() => sim.togglePause(), /NOT sent/);
});

test('a connection that cannot be set up is closed', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const sim = start(t, msfs.port, { cfg: { ...cfg, get ack_event() { throw new Error('bad setting'); } }, reconnectMs: 30 });
  await until(() => msfs.connections >= 3);
  assert.match(sim.problem(), /bad setting/);
  sim.stop();
  await until(() => msfs.sockets.size === 0);
});
