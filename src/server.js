// The web server: the same addresses as the Python versions, so existing shortcuts keep working,
// plus the page in WristLink's window on this PC (manage).
import http from 'node:http';
import { asset, page, SHORTCUTS } from './assets.js';
import * as autostart from './autostart.js';
import * as firewall from './firewall.js';
import { flightStatus } from './flight-status.js';
import { svg } from './qr.js';
import { COMMANDS } from './sim.js';
import { VERSION } from './version.js';

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const HTML = 'text/html; charset=utf-8';

function body(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { text += d; if (text.length > 4096) reject(new Error('Request too large')); });
    req.on('end', () => { try { resolve(JSON.parse(text)); } catch { reject(new Error('Invalid request')); } });
    req.on('error', reject);
  });
}

/**
 * app: { cfg, token, sim, log, addresses, dataDir, exe (path of WristLink.exe, or null in development),
 *        active, setActive(active), setMode(mode), openFolder(), stop(), autostart and firewall (for tests) }
 */
export function createServer(app) {
  const { cfg, token, sim, log } = app;
  const launch = { ...autostart, ...app.autostart };
  const wall = { ...firewall, ...app.firewall };
  const root = `/${token}/`;
  const url = (ip) => `http://${ip}:${cfg.port}${root}`;
  const demo = () => cfg.mode === 'demo';
  const STOPPED = 'WristLink is stopped on the PC';
  let stopping = false;
  let phoneSeen = null;   // when another device last reached us

  // MSFS may write exe.xml when it closes. A change made while it runs is checked afterwards and made again if it was lost.
  const unchecked = new Map();   // file -> the exe that should start, or null
  let checking = null;
  async function checkAutostart() {
    if (await launch.simRunning()) return;
    for (const [file, exe] of unchecked) {
      unchecked.delete(file);
      const now = launch.status(file);
      if (now.error || (exe ? now.enabled && now.path === exe : now.path === null)) continue;
      try { launch.update(file, exe); log(`Automatic launch: MSFS had changed ${file}; the setting was made again`); }
      catch (e) { log(`ERROR: Automatic launch could not be set again in ${file}: ${e.message}`); }
    }
    if (!unchecked.size) { clearInterval(checking); checking = null; }
  }

  const simState = () => {
    const problem = !app.active ? STOPPED : demo() ? null : sim.problem();
    return { connected: true, mode: cfg.mode, version: VERSION, active: app.active, sim_connected: !demo() && problem === null, sim_error: problem };
  };

  async function get(route, send) {
    if (route === '') return send(200, page('index.html'), HTML);
    if (route === 'status') return send(200, simState());
    if (route === 'setup') {
      const data = { addresses: app.addresses.map((ip) => ({ ip, base: url(ip) })), mode: cfg.mode,
        files: Object.fromEntries(Object.entries(SHORTCUTS).map(([key, name]) => [key, asset(`shortcuts/${name}`) !== null])) };
      return send(200, page('setup.html').replace('__SETUP_DATA__', () => JSON.stringify(data)), HTML);
    }
    const [kind, key] = route.split('/');
    if (kind === 'qr' && app.addresses.includes(key)) return send(200, svg(`${url(key)}setup`), 'image/svg+xml');
    if (kind === 'shortcut' && Object.hasOwn(SHORTCUTS, key)) {
      const file = asset(`shortcuts/${SHORTCUTS[key]}`);
      if (file) return send(200, file, 'application/octet-stream', { 'Content-Disposition': `attachment; filename="${SHORTCUTS[key]}"` });
    }
    return send(404, { error: 'Not found' });
  }

  async function post(route, req, send) {
    if (stopping) return send(503, { error: 'Receiver stopping; command was NOT sent', message: 'Receiver stopping; command was NOT sent' });
    if (!app.active) return send(503, { error: `${STOPPED}; command was NOT sent`, message: `${STOPPED}; command was NOT sent` });
    try {
      let result;
      if (route === 'flight-status') {
        result = flightStatus(sim, demo());
        log(`STATUS: ${result.message.replaceAll('\n', ' | ')}`);
      } else if (demo()) {
        log(`DEMO: ${route}`);
        result = { message: `Demo: ${route}` };
      } else {
        let sent = route;
        if (route === 'pause') sent = sim.togglePause(); else sim.send(route);
        log(`SENT (not verified): ${sent} ${cfg[`${sent}_event`]}`);
        result = { message: `Command sent: ${sent}` };
      }
      return send(200, result);
    } catch (e) {
      log(`ERROR: ${e.message}`);
      return send(503, { error: e.message, message: e.message });
    }
  }

  // Only for the browser on this PC.
  const manage = {
    'GET manage': async (req, send) => send(200, page('manage.html'), HTML),
    'GET manage/state': async (req, send) => send(200, { ...simState(), exe: app.exe, data_dir: app.dataDir, phone_seen: phoneSeen,
      autostart: launch.candidates().map((c) => ({ ...c, ...launch.status(c.file) })) }),
    'POST manage/autostart': async (req, send) => {
      const { file, enable } = await body(req);
      if (!launch.candidates().some((c) => c.file === file)) throw new Error('Unknown simulator');
      if (enable && !app.exe) throw new Error('Automatic launch needs WristLink.exe');
      const running = await launch.simRunning(), exe = enable ? app.exe : null;
      const backup = launch.update(file, exe);
      if (running) {
        unchecked.set(file, exe);
        checking ??= setInterval(checkAutostart, app.checkMs ?? 10_000).unref();
      }
      log(`Automatic launch ${enable ? 'enabled' : 'disabled'} in ${file}${backup ? ` (backup ${backup})` : ''}`);
      send(200, { message: `Automatic launch ${enable ? 'is on' : 'is off'}.${running ? ' It applies the next time MSFS starts.' : ''}` });
    },
    'POST manage/active': async (req, send) => {
      const { active } = await body(req);
      if (typeof active !== 'boolean') throw new Error('Invalid request');
      if (active !== app.active) app.setActive(active);
      send(200, { message: '' });
    },
    'GET manage/firewall': async (req, send) => send(200, { state: await wall.status(app.exe, cfg.port) }),
    'POST manage/firewall': async (req, send) => {
      if (!app.exe) throw new Error('Windows Firewall can only be configured from WristLink.exe');
      // Our rule is for home networks only, so on a public one it would not help and could remove a rule that does.
      const { unblock } = await body(req), before = await wall.status(app.exe, cfg.port);
      if (before === 'public') throw new Error('Windows treats this network as public. If this is your home, choose Private network in Windows network settings, then try again. Nothing was changed.');
      if (before === 'blocked' && unblock !== true) return send(409, { error: 'A Windows Firewall rule blocks WristLink. Nothing was changed.', blocked: true });
      try { await wall.configure(app.exe, cfg.port, unblock === true); } catch (e) { log(`ERROR: Windows Firewall: ${e.message}`); throw e; }
      const state = await wall.status(app.exe, cfg.port);
      log(`Windows Firewall configured: ${state}`);
      if (state === 'unknown') throw new Error('The rule was added, but WristLink could not check the result. Test STATUS on your phone.');
      if (state !== 'open') throw new Error('Windows Firewall still blocks WristLink. Another security program or your organization may control it.');
      send(200, { message: 'Windows Firewall now lets your phone in on your home network.' });
    },
    'POST manage/mode': async (req, send) => {
      const { mode } = await body(req);
      if (!['demo', 'simconnect'].includes(mode)) throw new Error('Unknown mode');
      app.setMode(mode);
      send(200, { message: mode === 'demo' ? 'Demo mode is on. No commands reach MSFS.' : 'Connected mode is on.' });
    },
    'POST manage/folder': async (req, send) => { app.openFolder(); send(200, { message: 'Folder opened.' }); },
    'POST shutdown': async (req, send) => {
      stopping = true;
      send(200, { message: 'Receiver stopping' });
      app.stop();
    },
  };

  const server = http.createServer({ headersTimeout: 8000, requestTimeout: 8000, connectionsCheckingInterval: 2000 }, async (req, res) => {
    const send = (status, data, type = 'application/json', extra) => {
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data));
      res.writeHead(status, { ...HEADERS, 'Content-Type': type, 'Content-Length': bytes.length, ...extra });
      res.end(bytes);
    };
    try {
      const path = req.url.split(/[?#]/)[0];
      const route = path.startsWith(root) ? path.slice(root.length) : null;
      const isPost = req.method === 'POST';
      const from = req.socket.remoteAddress;
      if (route !== null && from !== '127.0.0.1' && !app.addresses.includes(from)) phoneSeen = Date.now();
      if (isPost) {
        const origin = req.headers.origin;
        if (route === null || req.headers['x-remote'] !== '1') return send(403, { error: 'Forbidden' });
        if (origin && origin !== `http://${req.headers.host}`) return send(403, { error: 'Origin rejected' });
      } else if (req.method !== 'GET' || route === null) return send(404, { error: 'Not found' });
      const local = manage[`${req.method} ${route}`];
      if (local) {
        if (from !== '127.0.0.1') return send(403, { error: 'Only available on the PC that runs WristLink' });
        return await local(req, send).catch((e) => send(400, { error: e.message }));
      }
      if (!isPost) return await get(route, send);
      if (route !== 'flight-status' && !COMMANDS.includes(route)) return send(403, { error: 'Forbidden' });
      req.resume();
      return await post(route, req, send);
    } catch (e) {
      log(`ERROR: ${e.stack ?? e}`);
      if (!res.headersSent) send(500, { error: 'Internal error; see receiver.log' });
    }
  });
  return server;
}
