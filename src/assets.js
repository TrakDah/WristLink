// Web pages and Apple shortcuts: inside WristLink.exe, or from assets/ in development.
import fs from 'node:fs';
import path from 'node:path';
import sea from 'node:sea';
import { VERSION } from './version.js';

export const isExe = sea.isSea();

/** The file's bytes, or null if it does not exist. */
export function asset(name) {
  try {
    return isExe ? Buffer.from(sea.getRawAsset(name)) : fs.readFileSync(path.join(import.meta.dirname, '..', 'assets', name));
  } catch { return null; }
}

export const page = (name) => asset(name).toString('utf8').replaceAll('__VERSION__', VERSION);

export const SHORTCUTS = {
  connection: 'WristLink Connection.shortcut',
  ack: 'WristLink ACK.shortcut',
  pause: 'WristLink PAUSE.shortcut',
  resume: 'WristLink RESUME.shortcut',
  status: 'WristLink STATUS.shortcut',
};
