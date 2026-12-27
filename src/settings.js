// Settings and pairing token in %LOCALAPPDATA%\WristLink. Same files as the Python versions, so an upgrade keeps the pairing.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULTS = { port: 8765, mode: 'simconnect', ack_event: 'ATC_MENU_1', pause_event: 'PAUSE_ON', resume_event: 'PAUSE_OFF', lan_ip: '' };
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

export function dataDirectory(env = process.env) {
  if (env.WRISTLINK_DATA_DIR) return env.WRISTLINK_DATA_DIR;
  if (env.LOCALAPPDATA) return path.join(env.LOCALAPPDATA, 'WristLink');
  return path.join(os.homedir(), '.local', 'share', 'WristLink');
}

const read = (file) => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

function write(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** Two first starts at the same time must end up with the same files: only one of them can create each file, and it is complete at once. */
function create(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  try { fs.linkSync(tmp, file); } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { fs.rmSync(tmp, { force: true }); }
}

const text = (cfg) => JSON.stringify(cfg, null, 2) + '\n';
export const save = (dir, cfg) => write(path.join(dir, 'config.json'), text(cfg));

export function load(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(dir, 'config.json'), tokenFile = path.join(dir, 'pairing-token.txt');
  if (!fs.existsSync(configFile)) create(configFile, text(DEFAULTS));
  let stored;
  try { stored = JSON.parse(read(configFile)); } catch (e) { throw new Error(`${configFile} cannot be read: ${e.message}`); }
  const cfg = { ...DEFAULTS, ...stored };
  if (cfg.pause_event === 'PAUSE_TOGGLE') { cfg.pause_event = 'PAUSE_ON'; save(dir, cfg); }
  cfg.port = Number(cfg.port);
  if (!Number.isInteger(cfg.port) || cfg.port < 1 || cfg.port > 65535) throw new Error(`Invalid port in ${configFile}`);
  if (!['demo', 'simconnect'].includes(cfg.mode)) throw new Error(`Invalid mode in ${configFile}: use demo or simconnect`);
  if (!fs.existsSync(tokenFile)) create(tokenFile, crypto.randomBytes(24).toString('base64url'));
  const token = read(tokenFile).trim();
  if (!TOKEN.test(token)) throw new Error(`Invalid pairing token in ${tokenFile}`);
  return { cfg, token };
}
