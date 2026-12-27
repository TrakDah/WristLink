/* global __WRISTLINK_VERSION__ */
// The build puts package.json's version here; in development it is read from the file.
import fs from 'node:fs';
import path from 'node:path';

export const VERSION = typeof __WRISTLINK_VERSION__ === 'string' ? __WRISTLINK_VERSION__
  : JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8')).version;

/** True when version a is newer than b. Unknown versions count as old. */
export function newer(a, b) {
  const parts = (v) => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : [0, 0, 0]);
  const x = parts(a), y = parts(b), i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}
