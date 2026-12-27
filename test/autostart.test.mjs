import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { candidates, edit, status, update } from '../src/autostart.js';

const EXE = 'D:\\Flygsims\\Rymd & Måne\\WristLink.exe';
const OTHERS = `<?xml version="1.0" encoding="Windows-1252"?>\r
<SimBase.Document Type="Launch" version="1,0">\r
  <Disabled>False</Disabled>\r
  <!-- <Launch.Addon><Name>WristLink</Name></Launch.Addon> -->\r
  <Launch.Addon>\r
    <Disabled>True</Disabled>\r
    <Name>MSFS-CDU</Name>\r
    <Path>C:\\Users\\J\xf6rgen\\iCDU\\MSFS-CDU.exe</Path>\r
  </Launch.Addon>\r
</SimBase.Document>\r
`;

test('adds, replaces and removes only the WristLink entry', () => {
  const on = edit(OTHERS, EXE);
  assert.ok(on.includes('<Path>D:\\Flygsims\\Rymd &#38; M&#229;ne\\WristLink.exe</Path>'));
  assert.ok(on.includes('<CommandLine>--background</CommandLine>'));
  assert.equal(edit(on, EXE), on);
  assert.equal(edit(on, null), OTHERS);
  const moved = edit(on, 'C:\\New\\WristLink.exe');
  assert.equal(moved.match(/<Name>WristLink<\/Name>/g).length, 2);   // the comment and the entry
  assert.equal(edit(moved, null), OTHERS);
});

test('the entry of the Python version is replaced', () => {
  const python = '<SimBase.Document Type="SimConnect"><Launch.Addon><Name>Other</Name></Launch.Addon><Launch.Addon><Name>WristLink</Name><Path>pythonw.exe</Path><CommandLine>remote.py --background</CommandLine></Launch.Addon></SimBase.Document>';
  const on = edit(python, EXE);
  assert.ok(!on.includes('pythonw') && on.includes('<Name>Other</Name>'));
});

test('refuses files it does not understand', () => {
  for (const bad of ['', '<other/>', '<!DOCTYPE x><SimBase.Document></SimBase.Document>', '\xff\xfe<\0']) assert.throws(() => edit(bad, EXE), /no changes made/);
  assert.throws(() => edit(OTHERS.replace('<Disabled>False', '<Disabled>True'), EXE), /turned off for all/);
});

test('files: new, backup, status', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')); t.after(() => fs.rmSync(dir, { recursive: true }));
  const sim = path.join(dir, 'Microsoft Flight Simulator 2024'), file = path.join(sim, 'exe.xml');
  assert.deepEqual(candidates({ APPDATA: dir }), []);
  fs.mkdirSync(sim);
  assert.deepEqual(candidates({ APPDATA: dir, LOCALAPPDATA: dir }), [{ edition: 'Steam', file }]);
  assert.deepEqual(status(file), { enabled: false, path: null });
  assert.equal(update(file, EXE), null);
  assert.deepEqual(status(file), { enabled: true, path: EXE });
  fs.writeFileSync(file, OTHERS, 'latin1');
  const backup = update(file, EXE);
  assert.equal(fs.readFileSync(backup, 'latin1'), OTHERS);
  update(file, null);
  assert.equal(fs.readFileSync(file, 'latin1'), OTHERS);
  assert.equal(update(file, null), null);
  assert.deepEqual(fs.readdirSync(sim).filter((f) => f.includes('tmp')), []);
});

test('automatic launch turned off for all add-ons is not reported as on', (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')), 'exe.xml'); t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  fs.writeFileSync(file, edit(OTHERS, EXE).replace('<Disabled>False', '<Disabled>True'), 'latin1');
  const s = status(file);
  assert.equal(s.enabled, false); assert.equal(s.path, EXE); assert.match(s.error, /turned off for all/);
});

test('a path is read right in UTF-8 and in Windows-1252', (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')), 'exe.xml'); t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  const xml = '<SimBase.Document><Launch.Addon><Name>WristLink</Name><Path>C:\\Användare\\Zoë\\WristLink.exe</Path></Launch.Addon></SimBase.Document>';
  for (const encoding of ['utf8', 'latin1']) {
    fs.writeFileSync(file, xml, encoding);
    assert.equal(status(file).path, 'C:\\Användare\\Zoë\\WristLink.exe', encoding);
  }
});

test('CDATA is left alone', () => {
  const data = '<![CDATA[<Launch.Addon><Name>WristLink</Name><Path>x</Path></Launch.Addon></SimBase.Document>]]>';
  const xml = OTHERS.replace('  <Launch.Addon>\r\n', `  <Descr>${data}</Descr>\r\n  <Launch.Addon>\r\n`);
  const on = edit(xml, EXE);
  assert.ok(on.includes(data));
  assert.ok(on.indexOf('--background') > on.indexOf(data));
  assert.equal(edit(on, null), xml);
  assert.equal(edit(xml, null), xml);
});

const WRISTLINK = '<Launch.Addon><Name><![CDATA[WristLink]]></Name><Path><![CDATA[C:\\R&D\\WristLink.exe]]></Path></Launch.Addon>';
const around = (inside, head = '') => `${head}<SimBase.Document>${inside}</SimBase.Document>`;
function read(t, xml, encoding = 'latin1') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wristlink-')), 'exe.xml'); t.after(() => fs.rmSync(path.dirname(file), { recursive: true }));
  fs.writeFileSync(file, xml, encoding);
  return status(file);
}

test('a name in CDATA is our entry, not a second one', (t) => {
  assert.deepEqual(read(t, around(WRISTLINK)), { enabled: true, path: 'C:\\R&D\\WristLink.exe' });
  const on = edit(around(WRISTLINK), EXE);
  assert.equal(on.match(/<Launch\.Addon>/g).length, 1);
  assert.equal(edit(around(WRISTLINK), null), around(''));
});

test('processing instructions and nested elements are left alone', () => {
  const xml = around('<?note <Launch.Addon><Name>WristLink</Name></Launch.Addon></SimBase.Document> ?><Other><Launch.Addon><Name>WristLink</Name></Launch.Addon></Other>');
  assert.equal(edit(xml, null), xml);
  assert.equal(edit(edit(xml, EXE), null).replace('\n', ''), xml);
});

test('refuses XML that is not well-formed', () => {
  const entry = '<Launch.Addon><Name>A</Name></Launch.Addon>';
  assert.doesNotThrow(() => edit(around(entry, '\xef\xbb\xbf<?xml version="1.0"?>\n<!-- a - b -->\n'), EXE));
  for (const xml of [
    around('<Launch.Addon><Name>A</Launch.Addon></Name>'), around('<Launch.Addon><Name>A</Name>'), around('</Launch.Addon>'),
    around('<Path>C:\\R&D</Path>'), around('<a b=c/>'), around('a < b'), around('<!-- a -- b -->'), around('<!-- open'), around('<![CDATA[ open'),
    around(entry) + 'text', around(entry) + around(entry), around(entry, 'text'), around('<?xml version="1.0"?>'), '<SimBase.Document/>', around(entry).slice(0, -1),
  ]) for (const exe of [EXE, null]) assert.throws(() => edit(xml, exe), /no changes made/, xml);
});

test('the declared encoding decides', (t) => {
  // The same bytes: UTF-8 for an a with a ring, or two characters in Windows-1252.
  const xml = (encoding) => around('<Launch.Addon><Name>WristLink</Name><Path>C:\\\xc3\xa5\\W.exe</Path></Launch.Addon>', encoding ? `<?xml version="1.0" encoding="${encoding}"?>` : '');
  for (const [encoding, folder] of [['Windows-1252', '\u00c3\u00a5'], ['utf-8', '\u00e5'], [null, '\u00e5']]) assert.equal(read(t, xml(encoding)).path, `C:\\${folder}\\W.exe`);
  assert.match(read(t, xml('nonsense')).error, /text encoding/);
});
