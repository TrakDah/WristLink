// WristLink's own entry in MSFS 2024's exe.xml. The rest of the file is kept byte for byte.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const NAME = 'WristLink';
const ALL_OFF = 'Automatic launch is turned off for all add-ons in exe.xml';
const NEW_FILE = '<?xml version="1.0" encoding="Windows-1252"?>\r\n<SimBase.Document Type="Launch" version="1,0">\r\n  <Descr>Launch</Descr>\r\n  <Filename>EXE.xml</Filename>\r\n  <Disabled>False</Disabled>\r\n  <Launch.ManualLoad>False</Launch.ManualLoad>\r\n</SimBase.Document>\r\n';

/** The simulators installed for this Windows user. */
export function candidates(env = process.env) {
  const all = [];
  if (env.APPDATA) all.push({ edition: 'Steam', file: path.join(env.APPDATA, 'Microsoft Flight Simulator 2024', 'exe.xml') });
  if (env.LOCALAPPDATA) all.push({ edition: 'Microsoft Store / Xbox', file: path.join(env.LOCALAPPDATA, 'Packages', 'Microsoft.Limitless_8wekyb3d8bbwe', 'LocalCache', 'exe.xml') });
  return all.filter((c) => fs.existsSync(path.dirname(c.file)));
}

// Everything outside ASCII becomes a character reference, so it is right whatever encoding the file has.
const escape = (s) => s.replace(/[&<>]|[^\x20-\x7e]/gu, (c) => `&#${c.codePointAt(0)};`);
const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
const unescape = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (_, dec, hex, name) => (name ? ENTITIES[name] : String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16))));
const bad = (what) => new Error(`exe.xml has an unexpected ${what}; no changes made.`);

// The file is handled as latin1, which keeps every byte. Values are decoded as the file declares; without a declaration as UTF-8 if valid, otherwise Windows-1252.
function decoder(xml) {
  const declared = /^<\?xml\s[^>]*?\bencoding\s*=\s*["']([\w.-]+)["']/.exec(xml)?.[1];
  const using = (label, fatal) => { const d = new TextDecoder(label, { fatal }); return (s) => d.decode(Buffer.from(s, 'latin1')); };
  if (declared && !/^utf-?8$/i.test(declared)) { try { return using(declared, false); } catch { throw bad('text encoding'); } }
  try { using('utf-8', true)(xml); return using('utf-8', true); } catch { return using('windows-1252', false); }
}

const NAMED = String.raw`[A-Za-z_:\x80-\xff][\w:.\-\x80-\xff]*`;
const TOKEN = new RegExp([
  String.raw`(?<skip><!--(?:(?!--)[^])*-->|<\?(?!xml[\s?])[^]*?\?>)`,
  String.raw`<!\[CDATA\[(?<cdata>[^]*?)\]\]>`,
  String.raw`</(?<close>${NAMED})\s*>`,
  String.raw`<(?<open>${NAMED})(?<attributes>(?:\s+${NAMED}\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(?<empty>/?)>`,
  String.raw`(?<text>[^<]+)`,
].join('|'), 'y');
const badText = (s) => /\]\]>|&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|lt|gt|amp|quot|apos);)/i.test(s);

/** Reads the whole document, so that anything that is not well-formed XML is refused. Positions refer to xml. */
function parse(xml) {
  if (/\0|^\xff\xfe|^\xfe\xff/.test(xml)) throw bad('text encoding');
  const start = /^(?:\xef\xbb\xbf)?/.exec(xml)[0].length, head = /^<\?xml\s[^>]*\?>/.exec(xml.slice(start))?.[0] ?? '';
  const decode = decoder(xml.slice(start));
  const top = { children: [], value: '' }, stack = [top];
  TOKEN.lastIndex = start + head.length;
  while (TOKEN.lastIndex < xml.length) {
    const from = TOKEN.lastIndex, token = TOKEN.exec(xml), node = stack.at(-1);
    if (!token) throw bad('format');
    const { cdata, close, open, attributes, empty, text } = token.groups;
    if (open) {
      if (badText(attributes)) throw bad('format');
      const child = { name: open, from, to: TOKEN.lastIndex, end: null, children: [], value: '' };
      node.children.push(child);
      if (!empty) stack.push(child);
    } else if (close) {
      if (node.name !== close) throw bad('format');
      node.end = from; node.to = TOKEN.lastIndex;
      stack.pop();
    } else if (cdata !== undefined || text !== undefined) {
      if (text !== undefined && badText(text) || node === top && (cdata !== undefined || text.trim())) throw bad('format');
      node.value += cdata === undefined ? unescape(decode(text)) : decode(cdata);
    }
  }
  const [root] = top.children;
  if (stack.length !== 1 || top.children.length !== 1 || root.name !== 'SimBase.Document' || root.end === null) throw bad('format');
  const get = (node, name) => node.children.find((c) => c.name === name)?.value.trim() ?? '';
  const entries = root.children.filter((c) => c.name === 'Launch.Addon').map((c) => ({ from: c.from, to: c.to, name: get(c, 'Name'), path: get(c, 'Path'), disabled: /^true$/i.test(get(c, 'Disabled')) }));
  return { end: root.end, entries, disabled: /^true$/i.test(get(root, 'Disabled')) };
}

/** xml with WristLink starting exe, or without WristLink when exe is null. */
export function edit(xml, exe) {
  const before = parse(xml);
  if (exe && before.disabled) throw new Error(`${ALL_OFF}; WristLink does not change that.`);
  let out = xml, { end } = before;
  for (const e of before.entries.filter((x) => x.name === NAME).reverse()) {
    const from = e.from - /(?:\r?\n)?[ \t]*$/.exec(out.slice(0, e.from))[0].length;
    out = out.slice(0, from) + out.slice(e.to);
    end -= e.to - from;
  }
  if (exe) {
    const nl = xml.includes('\r\n') ? '\r\n' : '\n';
    const fields = [['Disabled', 'False'], ['ManualLoad', 'False'], ['Name', NAME], ['Path', exe], ['CommandLine', '--background'], ['NewConsole', 'False']];
    const entry = ['  <Launch.Addon>', ...fields.map(([k, v]) => `    <${k}>${escape(v)}</${k}>`), '  </Launch.Addon>', ''].join(nl);
    const head = out.slice(0, end);
    out = head + (/\n[ \t]*$/.test(head) ? '' : nl) + entry + out.slice(end);
  }
  // Check the result before it is used: one entry of ours or none, and every other entry still there.
  const after = parse(out), others = (p, text) => p.entries.filter((e) => e.name !== NAME).map((e) => text.slice(e.from, e.to)).join('\n');
  if (after.entries.filter((e) => e.name === NAME).length !== (exe ? 1 : 0) || others(after, out) !== others(before, xml)) throw new Error('exe.xml could not be changed safely; no changes made.');
  return out;
}

const readFile = (file) => { try { return fs.readFileSync(file); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

/** What starts automatically: { enabled, path } or { error }. */
export function status(file) {
  try {
    const bytes = readFile(file);
    const parsed = bytes && parse(bytes.toString('latin1'));
    const entry = parsed?.entries.find((e) => e.name === NAME);
    if (parsed?.disabled) return { enabled: false, path: entry?.path ?? null, error: ALL_OFF };
    return { enabled: !!entry && !entry.disabled, path: entry?.path ?? null };
  } catch (e) { return { enabled: false, path: null, error: e.message }; }
}

/** Returns the backup's path, or null if none was needed. */
export function update(file, exe) {
  const old = readFile(file);
  if (!old && !exe) return null;
  const result = Buffer.from(edit(old ? old.toString('latin1') : NEW_FILE, exe), 'latin1');
  if (old?.equals(result)) return null;
  let stamp = Date.now();
  while (fs.existsSync(`${file}.wristlink-${stamp}.bak`)) stamp++;
  const backup = old ? `${file}.wristlink-${stamp}.bak` : null;
  if (backup) fs.writeFileSync(backup, old, { flag: 'wx' });
  const tmp = `${file}.wristlink-tmp`;
  fs.writeFileSync(tmp, result);
  const now = readFile(file);
  if (!(old ? now?.equals(old) : now === null)) { fs.rmSync(tmp); throw new Error('exe.xml changed at the same time; try again.'); }
  try { fs.renameSync(tmp, file); } catch (e) {
    fs.rmSync(tmp, { force: true });
    if (['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw new Error('exe.xml is in use or write-protected; nothing was changed. Try again in a moment.');
    throw e;
  }
  return backup;
}

/** MSFS reads exe.xml when it starts, so a change applies from the next start. */
export async function simRunning() {
  if (process.platform !== 'win32') return false;
  try {
    const { stdout } = await promisify(execFile)('tasklist', ['/FI', 'IMAGENAME eq FlightSimulator2024.exe', '/NH'], { windowsHide: true, timeout: 5000 });
    return /FlightSimulator2024/i.test(stdout);
  } catch { return false; }
}
