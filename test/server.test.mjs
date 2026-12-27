import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SHORTCUTS } from '../src/assets.js';
import { edgePath } from '../src/edge.js';
import { commands, configure, evaluate } from '../src/firewall.js';
import { selectAddresses } from '../src/network.js';
import { svg } from '../src/qr.js';
import { createServer } from '../src/server.js';
import { load } from '../src/settings.js';
import { Sim } from '../src/sim.js';
import { newer, VERSION } from '../src/version.js';
import { fakeMsfs, until } from './fake-msfs.mjs';

const root = path.resolve(import.meta.dirname, '..');
const token = 'test_only_token_123456789012345';
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const client = (port) => async (route, { post = false, headers = post ? { 'X-Remote': '1' } : {}, body } = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}/${token}/${route}`, { method: post ? 'POST' : 'GET', headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(5000) });
  const bytes = Buffer.from(await r.arrayBuffer());
  return { status: r.status, headers: r.headers, bytes, text: bytes.toString(), get json() { return JSON.parse(this.text); } };
};

async function serve(t, options = {}) {
  const cfg = { port: 8765, mode: 'demo', ack_event: 'ATC_MENU_1', pause_event: 'PAUSE_ON', resume_event: 'PAUSE_OFF', ...options.cfg };
  const sim = options.sim ?? new Sim({ cfg, log: () => {} });
  const app = { cfg, token, sim, log: () => {}, addresses: ['192.168.1.50'], dataDir: 'x', exe: null, active: true, setActive(a) { app.active = a; }, setMode: (m) => { cfg.mode = m; }, openFolder() {}, stop() {}, ...options.app };
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { call: client(server.address().port), port: server.address().port, app };
}

test('pages, QR and shortcuts', async (t) => {
  const { call } = await serve(t);
  for (const name of ['', 'setup', 'manage']) {
    const r = await call(name);
    assert.equal(r.status, 200); assert.ok(r.text.includes(VERSION), name); assert.ok(!r.text.includes('__'), name);
  }
  assert.ok((await call('setup')).text.includes(`http://192.168.1.50:8765/${token}/`));
  assert.ok((await call('qr/192.168.1.50')).text.startsWith('<svg'));
  assert.equal((await call('qr/10.0.0.1')).status, 404);
  const sums = fs.readFileSync(path.join(root, 'assets/shortcuts/SHA256SUMS.txt'), 'utf8');
  for (const [key, name] of Object.entries(SHORTCUTS)) {
    const r = await call(`shortcut/${key}`);
    assert.ok(sums.includes(`${crypto.createHash('sha256').update(r.bytes).digest('hex')}  ${name}`), name);
    assert.equal(r.headers.get('content-disposition'), `attachment; filename="${name}"`);
  }
  assert.equal((await call('shortcut/constructor')).status, 404);
});

test('demo commands and access rules', async (t) => {
  const { call, port } = await serve(t);
  assert.deepEqual((await call('status')).json, { connected: true, mode: 'demo', version: VERSION, active: true, sim_connected: false, sim_error: null });
  for (const key of ['ack', 'pause', 'resume']) assert.equal((await call(key, { post: true })).json.message, `Demo: ${key}`);
  assert.equal((await call('flight-status', { post: true })).json.message,
    'DEMO — sample data\nAltitude: 35000 ft\nGround speed: 482 kt\nMagnetic heading: 274°\nSim rate: 1.0×\nFuel: 62%\nAutopilot: ON');
  assert.equal((await call('pause', { post: true, headers: {} })).status, 403);
  assert.equal((await call('pause', { post: true, headers: { 'X-Remote': '1', Origin: 'http://evil.example' } })).status, 403);
  assert.equal((await call('format', { post: true })).status, 403);
  assert.equal((await call('pause')).status, 404);
  assert.equal((await fetch(`http://127.0.0.1:${port}/wrong/status`)).status, 404);
});

test('real commands, and an open connection does not block them', async (t) => {
  const msfs = await fakeMsfs(); t.after(msfs.close);
  const cfg = { ack_event: 'ATC_MENU_1', pause_event: 'PAUSE_ON', resume_event: 'PAUSE_OFF' };
  const sim = new Sim({ cfg, log: () => {}, address: { host: '127.0.0.1', port: msfs.port }, pollMs: 50 });
  const { call, port } = await serve(t, { cfg: { mode: 'simconnect' }, sim });
  const early = await call('pause', { post: true });
  assert.equal(early.status, 503); assert.match(early.json.message, /NOT sent/); assert.equal(early.json.message, early.json.error);
  sim.start(); t.after(() => sim.stop());
  await until(() => sim.values.size === 6);
  const idle = net.connect(port, '127.0.0.1'); idle.write('POST /'); t.after(() => idle.destroy());
  assert.equal((await call('pause', { post: true })).json.message, 'Command sent: pause');
  assert.match((await call('flight-status', { post: true })).json.message, /^Flight status\nAltitude: 1020 ft/);
  assert.equal((await call('status')).json.sim_connected, true);
  await until(() => msfs.fired.length === 1);
  assert.deepEqual(msfs.fired, ['PAUSE_ON']);
});

test('setup page actions', async (t) => {
  const calls = [];
  const autostart = { simRunning: async () => running, candidates: () => [{ edition: 'Steam', file: 'C:\\a\\exe.xml' }],
    status: () => ({ enabled: false, path: null }), update: (...a) => { calls.push(a); return 'backup'; } };
  let running = false;
  const { call, app } = await serve(t, { app: { exe: 'C:\\W\\WristLink.exe', autostart, checkMs: 20 } });
  const turnOn = (file) => call('manage/autostart', { post: true, body: { file, enable: true } });
  assert.equal((await call('manage/state')).json.autostart[0].edition, 'Steam');
  assert.equal((await turnOn('C:\\other.xml')).status, 400);
  assert.equal((await turnOn('C:\\a\\exe.xml')).status, 200);
  assert.deepEqual(calls, [['C:\\a\\exe.xml', 'C:\\W\\WristLink.exe']]);

  // While MSFS runs: changed at once, checked when MSFS has closed and made again if MSFS undid it.
  running = true;
  assert.match((await turnOn('C:\\a\\exe.xml')).json.message, /next time MSFS starts/);
  assert.equal(calls.length, 2);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls.length, 2, 'not touched again while MSFS runs');
  running = false;
  await until(() => calls.length === 3);
  assert.deepEqual(calls[2], calls[0]);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls.length, 3, 'checked once');
  assert.equal((await call('manage/mode', { post: true, body: { mode: 'simconnect' } })).status, 200);
  assert.equal(app.cfg.mode, 'simconnect');
  assert.equal((await call('manage/mode', { post: true, body: { mode: 'x' } })).status, 400);
  assert.equal((await call('manage/folder', { post: true, headers: {} })).status, 403);
});

test('the setup page is closed to other devices', async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
  if (!lan) return t.skip('no network address');
  const cfg = { port: 1, mode: 'demo' }; let stopped = false;
  const server = createServer({ cfg, token, sim: null, log() {}, addresses: [], stop() { stopped = true; } });
  await new Promise((resolve) => server.listen(0, '0.0.0.0', resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://${lan}:${server.address().port}/${token}/`;
  assert.equal((await fetch(`${base}status`)).status, 200);
  assert.equal((await fetch(`${base}manage/firewall`, { method: 'POST', headers: { 'X-Remote': '1' } })).status, 403);
  assert.equal((await fetch(`${base}manage`)).status, 403);
  assert.equal((await fetch(`${base}shutdown`, { method: 'POST', headers: { 'X-Remote': '1' } })).status, 403);
  assert.equal(stopped, false);
});

test('Stop refuses commands and Start allows them again', async (t) => {
  const { call } = await serve(t);
  const active = (value) => call('manage/active', { post: true, body: { active: value } });
  assert.equal((await active(false)).status, 200);
  for (const key of ['pause', 'flight-status']) {
    const r = await call(key, { post: true });
    assert.equal(r.status, 503); assert.match(r.json.message, /stopped on the PC; command was NOT sent/);
  }
  assert.deepEqual([(await call('status')).json.active, (await call('status')).json.sim_connected, (await call('manage')).status], [false, false, 200]);
  assert.equal((await active('yes')).status, 400);
  await active(true);
  assert.equal((await call('pause', { post: true })).status, 200);
});

test('firewall: what the rules mean', () => {
  const rule = (action, profiles, protocol = 6, ports = '*') => ({ action, profiles, protocol, ports });
  const state = (profiles, rules, on = true) => evaluate({ on, profiles, rules }, 8765);
  assert.equal(state(2, []), 'closed');
  assert.equal(state(2, [], false), 'open');
  assert.equal(state(2, [rule(1, 6)]), 'open');
  assert.equal(state(2, [rule(1, 2), rule(0, 6)]), 'blocked');   // Cancel in the Windows question
  assert.equal(state(2, [rule(1, 6, 17)]), 'closed');   // UDP only
  assert.equal(state(2, [rule(1, 3, 6, '8765')]), 'open');
  assert.equal(state(2, [rule(1, 3, 6, '80,9000-9100')]), 'closed');
  assert.equal(state(4, [rule(1, 3)]), 'public');
  assert.equal(state(4, [rule(1, 6)]), 'open');
  const [remove, add] = commands('D:\\My folder\\WristLink.exe', 8765);
  assert.deepEqual(remove.slice(2), ['delete', 'rule', 'name=WristLink', 'dir=in']);   // only our own rule
  assert.ok(add.includes('localport=8765') && add.includes('profile=private,domain') && add.includes('remoteip=localsubnet'));
});

test('firewall button', async (t) => {
  let state = 'public', after = 'open', failure = null; const asked = [];
  const firewall = { status: async () => state, configure: async (exe, port, unblock) => { asked.push(unblock); if (failure) throw new Error(failure); state = after; } };
  const { call } = await serve(t, { app: { exe: 'C:\\W\\WristLink.exe', firewall } });
  const press = (unblock = false) => call('manage/firewall', { post: true, body: { unblock } });
  assert.match((await press()).json.error, /public/);
  state = 'blocked';   // needs the user's yes
  let r = await press();
  assert.deepEqual([r.status, r.json.blocked, asked.length], [409, true, 0]);
  assert.equal((await press(true)).status, 200);
  assert.deepEqual(asked, [true]);
  assert.equal((await call('manage/firewall')).json.state, 'open');
  state = 'closed'; failure = 'the reason';
  assert.equal((await press()).json.error, 'the reason');
  failure = null;
  for (const [result, text] of [['unknown', /could not check/], ['closed', /still blocks/], ['blocked', /still blocks/]]) {
    state = 'closed'; after = result;
    r = await press();
    assert.equal(r.status, 400); assert.match(r.json.error, text);
  }
});

test('firewall: why it failed', async () => {
  const fail = (error) => configure('x', 8765, false, async () => { throw Object.assign(new Error(), error); });
  await assert.rejects(fail({ code: 1 }), /permission/);
  await assert.rejects(fail({ code: 12 }), /did not accept/);
  await assert.rejects(fail({ code: 13 }), /could not be turned off/);
  await assert.rejects(fail({ killed: true }), /in time/);
  const sent = [];
  for (const unblock of [true, false]) await configure('x', 8765, unblock, async (script, env) => sent.push(env.WRISTLINK_FIREWALL));
  assert.deepEqual(sent, ['8765,unblock', '8765']);
});

test('Edge is found for the window, or not', () => {
  const env = { 'ProgramFiles(x86)': 'x86', ProgramFiles: 'pf' };
  const file = path.join('pf', 'Microsoft', 'Edge', 'Application', 'msedge.exe');
  assert.equal(edgePath(env, (f) => f === file), file);
  assert.equal(edgePath(env, () => false), null);
});

test('settings from the Python version are kept', (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'config.json'), '\uFEFF{"port": 9000, "mode": "simconnect", "simconnect_dll": "", "pause_event": "PAUSE_TOGGLE", "lan_ip": "192.168.1.9"}');
  fs.writeFileSync(path.join(dir, 'pairing-token.txt'), `${token}\n`);
  const { cfg, token: kept } = load(dir);
  assert.equal(kept, token);
  assert.deepEqual([cfg.port, cfg.mode, cfg.pause_event, cfg.resume_event, cfg.lan_ip], [9000, 'simconnect', 'PAUSE_ON', 'PAUSE_OFF', '192.168.1.9']);
  const fresh = path.join(dir, 'new');
  assert.equal(load(fresh).token, load(fresh).token);
  fs.writeFileSync(path.join(fresh, 'pairing-token.txt'), 'short');
  assert.throws(() => load(fresh), /Invalid pairing token/);
});

test('network addresses: chosen one first, VPN last', () => {
  const v4 = (address, internal = false) => [{ family: 'IPv4', address, internal }];
  const nics = { 'NordLynx': v4('10.5.0.2'), 'Loopback': v4('127.0.0.1', true), 'Ethernet': v4('192.168.1.100'), 'Unused': v4('169.254.3.4') };
  assert.deepEqual(selectAddresses('', '192.168.1.100', nics), ['192.168.1.100', '10.5.0.2']);
  assert.deepEqual(selectAddresses('', '10.5.0.2', nics), ['192.168.1.100', '10.5.0.2']);
  assert.deepEqual(selectAddresses('192.168.1.7', null, nics), ['192.168.1.7', '192.168.1.100', '10.5.0.2']);
  assert.deepEqual(selectAddresses('nonsense', null, {}), ['127.0.0.1']);
});

test('QR code is unchanged from the Python version', () => {
  const hash = crypto.createHash('sha256').update(svg('http://192.168.1.50:8765/test_only_token_123456789012345/setup')).digest('hex');
  assert.equal(hash, 'ea2eb1af8cbd631e5c0154d9e123bfb548c8b83709a9f35cef96661ca80b51d8');
  assert.throws(() => svg('x'.repeat(107)), /too long/);
});

test('program: starts, a second start leaves it alone, stops', async (t) => {
  const dir = temp(t), port = await freePort();
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port, mode: 'demo' }));
  fs.writeFileSync(path.join(dir, 'pairing-token.txt'), token);
  // WRISTLINK_EXE runs the same test against the built program.
  const [command, args] = process.env.WRISTLINK_EXE ? [process.env.WRISTLINK_EXE, []] : [process.execPath, [path.join(root, 'src/main.js')]];
  const options = { env: { ...process.env, WRISTLINK_DATA_DIR: dir }, windowsHide: true };
  const first = spawn(command, [...args, '--no-browser'], { ...options, stdio: 'ignore' });
  const exit = new Promise((resolve) => first.on('exit', resolve));
  t.after(() => first.kill());
  const call = client(port);
  await until(() => call('status').then((r) => r.status === 200, () => false), 10_000);
  execFileSync(command, [...args, '--background'], { ...options, timeout: 10_000 });
  assert.equal((await call('status')).json.version, VERSION);
  assert.equal((await call('shortcut/pause')).status, 200);
  assert.ok((await call('manage')).text.includes('WristLink is running'));
  assert.equal((await call('shutdown', { post: true })).status, 200);
  assert.equal(await exit, 0);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'receiver.log'), 'utf8'), /ERROR/);
  assert.match(fs.readFileSync(path.join(dir, 'receiver.log'), 'utf8'), /already running/);
});

test('a newer version that is running is kept', async (t) => {
  assert.deepEqual([newer('0.10.0', '0.9.9'), newer('0.7.0', '0.7.0'), newer('0.4.3', '0.7.0'), newer('unknown', '0.7.0')], [true, false, false, false]);
  // Stands in for a later version: same address, higher number.
  const later = http.createServer((req, res) => { assert.equal(req.method, 'GET'); res.end(JSON.stringify({ connected: true, version: '99.0.0' })); });
  await new Promise((r) => later.listen(0, '0.0.0.0', r)); t.after(() => { later.closeAllConnections(); later.close(); });
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port: later.address().port, mode: 'demo' }));
  const child = spawn(process.execPath, [path.join(root, 'src/main.js'), '--no-browser'], { env: { ...process.env, WRISTLINK_DATA_DIR: dir }, stdio: 'ignore' });
  assert.equal(await new Promise((r) => child.on('exit', r)), 0);
  assert.match(fs.readFileSync(path.join(dir, 'receiver.log'), 'utf8'), /99\.0\.0 is already running; it is newer and is kept/);
});

for (let round = 1; round <= 5; round++) test(`first starts at the same time get the same token, ${round}`, async (t) => {
  const dir = path.join(temp(t), 'data');
  const code = `import { load } from ${JSON.stringify(pathToFileURL(path.join(root, 'src/settings.js')).href)}; process.stdout.write(load(${JSON.stringify(dir)}).token)`;
  const tokens = await Promise.all(Array.from({ length: 8 }, () => new Promise((resolve, reject) => {
    execFile(process.execPath, ['--input-type=module', '-e', code], (e, out) => (e ? reject(e) : resolve(out)));
  })));
  assert.equal(new Set(tokens).size, 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['config.json', 'pairing-token.txt']);
});
