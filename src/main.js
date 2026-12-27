// WristLink.exe               starts the receiver and opens its window on this PC
// WristLink.exe --background  starts only the receiver (from the simulator's exe.xml)
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isExe } from './assets.js';
import { edgePath } from './edge.js';
import { applyAsAdministrator } from './firewall.js';
import { lanAddresses } from './network.js';
import { createServer } from './server.js';
import { dataDirectory, load, save } from './settings.js';
import { Sim } from './sim.js';
import { newer, VERSION } from './version.js';

// Started by ourselves as administrator, only to set the firewall rule.
const firewall = process.argv.find((a) => a.startsWith('--firewall='));
if (firewall) process.exit(isExe ? applyAsAdministrator(firewall.slice(11)) : 1);

const background = process.argv.includes('--background');
const dataDir = dataDirectory();
fs.mkdirSync(dataDir, { recursive: true });
const logFile = path.join(dataDir, 'receiver.log');
try { if (fs.statSync(logFile).size > 2_000_000) fs.renameSync(logFile, path.join(dataDir, 'receiver.previous.log')); } catch { /* no log yet, or in use */ }

function log(text) {
  const line = `${new Date().toISOString()} ${text}`;
  try { fs.appendFileSync(logFile, `${line}\n`); } catch { /* keep running without a log */ }
  if (!isExe) console.log(line);
}

function openInWindows(target) {
  if (process.argv.includes('--no-browser') || process.platform !== 'win32') return;
  spawn('rundll32.exe', ['url.dll,FileProtocolHandler', target], { detached: true, stdio: 'ignore' }).on('error', (e) => log(`Could not open the browser: ${e.message}`)).unref();
}

/** Our page in a window of its own, without tabs and address bar. Edge is part of Windows; without it the default browser is used. */
function openWindow() {
  if (process.argv.includes('--no-browser') || process.platform !== 'win32') return;
  const url = `${local}manage`;
  const edge = edgePath();
  if (!edge) return openInWindows(url);
  spawn(edge, [`--app=${url}`], { detached: true, stdio: 'ignore' }).on('error', (e) => { log(`Could not open Edge: ${e.message}`); openInWindows(url); }).unref();
}

/** WristLink.exe has no window, so a problem at startup is shown as a page. */
function fail(message) {
  log(`ERROR: ${message}`);
  if (!background) {
    const text = message.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
    const file = path.join(dataDir, 'startup-problem.html');
    fs.writeFileSync(file, `<!doctype html><meta charset="utf-8"><title>WristLink</title><body style="font:16px system-ui;max-width:640px;margin:60px auto"><h1>WristLink could not start</h1><p>${text}</p><p>Log: ${logFile}</p>`);
    openInWindows(file);
  }
  process.exit(1);
}

process.on('uncaughtException', (e) => fail(e?.stack ?? String(e)));
// node-simconnect can reject outside our reach (a broken SimConnect.cfg); the connection attempt then times out by itself.
process.on('unhandledRejection', (e) => log(`ERROR: ${e?.message ?? e}`));

log(`WristLink ${VERSION} starting${background ? ' in the background' : ''}`);
let settings;
try { settings = load(dataDir); } catch (e) { fail(e.message); }
const { cfg, token } = settings;
const local = `http://127.0.0.1:${cfg.port}/${token}/`;

/** The WristLink that already has the port, or null if it is some other program. */
async function runningVersion() {
  try {
    const state = await (await fetch(`${local}status`, { signal: AbortSignal.timeout(2000) })).json();
    return state.connected === true ? String(state.version ?? 'unknown') : null;
  } catch { return null; }
}

const listen = (server) => new Promise((resolve, reject) => {
  const failed = (e) => reject(e);
  server.once('error', failed);
  server.listen(cfg.port, '0.0.0.0', () => { server.off('error', failed); resolve(); });
});

// A function, because the exe is built as CommonJS, which has no top-level await.
async function main() {
  const sim = new Sim({ cfg, log });
  const app = {
    cfg, token, sim, log, dataDir, addresses: await lanAddresses(cfg.lan_ip), exe: isExe ? process.execPath : null,
    active: true,
    setMode(mode) {
      save(dataDir, { ...cfg, mode });
      cfg.mode = mode;
      log(`Mode: ${mode}`);
      if (mode === 'demo') sim.stop(); else if (app.active) sim.start();
    },
    // Stop and Start in the window. The program itself keeps running, so that the window can start it again.
    setActive(active) {
      app.active = active;
      log(active ? 'Started from the window' : 'Stopped from the window');
      if (active && cfg.mode === 'simconnect') sim.start(); else sim.stop();
    },
    openFolder() { if (process.platform === 'win32') execFile('explorer.exe', [dataDir], () => {}); },
    stop() {
      log('Quitting');
      sim.stop();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1000).unref();
    },
  };
  const server = createServer(app);

  let replaced = null;
  for (let attempt = 0; ; attempt++) {
    try { await listen(server); break; } catch (e) {
      if (e.code !== 'EADDRINUSE') fail(`Port ${cfg.port} cannot be used: ${e.message}`);
      const version = await runningVersion();
      if (version && (version === VERSION || background || newer(version, VERSION))) {
        log(`WristLink ${version} is already running${newer(version, VERSION) ? '; it is newer and is kept' : ''}`);
        if (!background) openWindow();
        process.exit(0);
      }
      if (version) {   // an older version: replace it
        if (!replaced) log(`Stopping WristLink ${version}`);
        replaced = version;
        await fetch(`${local}shutdown`, { method: 'POST', headers: { 'X-Remote': '1' }, signal: AbortSignal.timeout(2000) }).catch(() => {});
      }
      if (attempt >= (replaced ? 20 : 3)) {
        fail(replaced ? `WristLink ${replaced} was asked to stop, but port ${cfg.port} is still in use. Wait a minute and open WristLink again.`
          : `Port ${cfg.port} is used by another program. Close it, or change port in config.json.`);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  log(`Listening on port ${cfg.port}, mode ${cfg.mode}, addresses ${app.addresses.join(', ')}`);
  if (cfg.mode === 'simconnect') sim.start();
  if (!background) openWindow();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(signal, () => app.stop());
}

main().catch((e) => fail(e?.stack ?? String(e)));
