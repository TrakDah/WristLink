// WristLink.exe on real Windows. Adds and removes firewall rules for the exe, so it only runs when asked to, as in the GitHub build:
// WRISTLINK_EXE=<path> WRISTLINK_TEST_WINDOWS=1, as administrator.
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { edgePath } from '../src/edge.js';
import { evaluate, READ, status } from '../src/firewall.js';
import { VERSION } from '../src/version.js';
import { fakeMsfs, until } from './fake-msfs.mjs';

const exe = process.env.WRISTLINK_EXE;
const skip = process.platform !== 'win32' || !exe || process.env.WRISTLINK_TEST_WINDOWS !== '1';
const powershell = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, WRISTLINK_EXE_PATH: exe }, encoding: 'utf8' }).trim();
const netsh = (...args) => execFileSync('netsh.exe', ['advfirewall', 'firewall', ...args], { stdio: 'ignore' });

test('name and version of the exe, and Edge', { skip }, () => {
  assert.equal(powershell('$v = (Get-Item $env:WRISTLINK_EXE_PATH).VersionInfo; "$($v.FileDescription) $($v.ProductVersion)"'), `WristLink ${VERSION}`);
  assert.ok(edgePath());
});

test('firewall', { skip }, async (t) => {
  const own = ['WristLink', 'WristLink test block', 'WristLink test allow'];
  t.after(() => { for (const name of own) try { netsh('delete', 'rule', `name=${name}`); } catch { /* not there */ } });
  const apply = (argument) => spawnSync(exe, [`--firewall=${argument}`], { timeout: 60_000 }).status;
  const enabled = (name) => powershell(`(Get-NetFirewallRule -DisplayName '${name}').Enabled`);
  // As if the computer were on a private network; the build machine may call its network public.
  const atHome = () => evaluate({ ...JSON.parse(powershell(READ)), on: true, profiles: 2 }, 8765);

  assert.equal(atHome(), 'closed');
  netsh('add', 'rule', 'name=WristLink test allow', 'dir=in', 'action=allow', `program=${exe}`, 'protocol=UDP', 'profile=any');
  netsh('add', 'rule', 'name=WristLink test block', 'dir=in', 'action=block', `program=${exe.toLowerCase()}`, 'protocol=TCP', 'profile=any');
  assert.equal(atHome(), 'blocked');

  assert.equal(apply('8765'), 0);
  assert.equal(enabled('WristLink test block'), 'True');
  assert.equal(atHome(), 'blocked');

  assert.equal(apply('8765,unblock'), 0);
  assert.equal(enabled('WristLink test block'), 'False');
  assert.equal(enabled('WristLink test allow'), 'True');
  assert.equal(enabled('WristLink'), 'True');   // one rule, not two
  assert.equal(atHome(), 'open');
  assert.notEqual(await status(exe, 8765), 'unknown');

  assert.notEqual(apply('99999'), 0);
  assert.notEqual(apply('8765;x'), 0);
});

test('connects to MSFS through the Windows pipe', { skip }, async (t) => {
  const msfs = await fakeMsfs({ pipe: '\\\\.\\pipe\\Microsoft Flight Simulator\\SimConnect' }); t.after(msfs.close);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')), token = 'test_only_token_123456789012345', port = 8791;
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ port }));
  fs.writeFileSync(path.join(dir, 'pairing-token.txt'), token);
  const child = spawn(exe, ['--no-browser'], { env: { ...process.env, WRISTLINK_DATA_DIR: dir }, stdio: 'ignore' });
  const exit = new Promise((resolve) => child.on('exit', resolve));
  t.after(async () => { child.kill(); await exit; fs.rmSync(dir, { recursive: true, force: true }); });
  const call = async (route, method = 'GET') => (await fetch(`http://127.0.0.1:${port}/${token}/${route}`, { method, headers: { 'X-Remote': '1' } })).json();
  await until(() => call('status').then((s) => s.sim_connected, () => false), 20_000);
  for (const expected of ['pause', 'resume']) {
    assert.equal((await call('pause', 'POST')).message, `Command sent: ${expected}`);
    await new Promise((r) => setTimeout(r, 1600));
  }
  assert.deepEqual(msfs.fired, ['PAUSE_ON', 'PAUSE_OFF']);
  await call('shutdown', 'POST');
  assert.equal(await exit, 0);
});
