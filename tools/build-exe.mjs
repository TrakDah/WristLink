// Builds dist/WristLink-<version>/ and a zip: WristLink.exe (Node Single Executable Application, as in iCDU), README and licenses.
// Run on Windows x64: npm ci && npm test && npm run build
// --node-exe <file>: another Node binary of the same version, to build for Windows from another system.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const at = process.argv.indexOf('--node-exe');
const nodeExe = at > 0 ? path.resolve(process.argv[at + 1]) : process.execPath;
const dist = path.join(root, 'dist'), out = path.join(dist, `WristLink-${version}`);
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 1. All code in one CommonJS file.
const bundle = path.join(dist, 'wristlink.cjs');
const built = await build({ entryPoints: [path.join(root, 'src/main.js')], bundle: true, platform: 'node', target: 'node22', format: 'cjs', outfile: bundle,
  logLevel: 'warning', logOverride: { 'empty-import-meta': 'silent' }, metafile: true, define: { __WRISTLINK_VERSION__: JSON.stringify(version) } });

// Every bundled package must be in the notices with the right version.
const notices = fs.readFileSync(path.join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8').replace('__NODE_VERSION__', process.versions.node);
const packages = new Set(Object.keys(built.metafile.inputs).map((f) => /node_modules[\\/]([^\\/]+)[\\/](?!.*node_modules)/.exec(f)?.[1]).filter(Boolean));
for (const name of packages) {
  const v = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version;
  if (!notices.includes(`| ${name} | ${v} |`)) throw new Error(`THIRD-PARTY-NOTICES.md is missing ${name} ${v}`);
}

// 2. The pages and the signed Apple shortcuts go inside the exe, byte for byte.
const assets = {};
for (const f of fs.readdirSync(path.join(root, 'assets'), { recursive: true }).map(String)) {
  const file = path.join(root, 'assets', f);
  if (fs.statSync(file).isFile() && /\.(html|shortcut)$/.test(f)) assets[f.replaceAll('\\', '/')] = file;
}
for (const line of fs.readFileSync(path.join(root, 'assets/shortcuts/SHA256SUMS.txt'), 'utf8').split(/\r?\n/).filter(Boolean)) {
  const [, sum, name] = /^(\S+)\s+(.+)$/.exec(line);
  if (crypto.createHash('sha256').update(fs.readFileSync(assets[`shortcuts/${name}`])).digest('hex') !== sum) throw new Error(`${name} has changed`);
}
const config = path.join(dist, 'sea-config.json'), blob = path.join(dist, 'sea.blob');
fs.writeFileSync(config, JSON.stringify({ main: bundle, output: blob, disableExperimentalSEAWarning: true, assets }));
execFileSync(process.execPath, ['--experimental-sea-config', config], { stdio: 'inherit' });
const bytes = fs.readFileSync(nodeExe), windows = bytes.toString('latin1', 0, 2) === 'MZ';
const exe = path.join(out, windows ? 'WristLink.exe' : 'WristLink');
// Our own name and icon, which Windows shows in the firewall question and in Task Manager. Node's signature no longer applies and is removed.
function branded() {
  const pe = NtExecutable.from(bytes, { ignoreCert: true }), res = NtExecutableResource.from(pe);
  const { id, lang } = Resource.IconGroupEntry.fromEntries(res.entries)[0];
  const icon = Data.IconFile.from(fs.readFileSync(path.join(root, 'tools/wristlink.ico')));
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, icon.icons.map((i) => i.data));
  const [info] = Resource.VersionInfo.fromEntries(res.entries), numbers = [...version.split('.').map(Number), 0];
  info.setFileVersion(...numbers); info.setProductVersion(...numbers);
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, { FileDescription: 'WristLink', ProductName: 'WristLink', CompanyName: 'WristLink', InternalName: 'WristLink', OriginalFilename: 'WristLink.exe',
      FileVersion: version, ProductVersion: version, LegalCopyright: 'Contains Node.js and other software; see THIRD-PARTY-NOTICES.md' });
  }
  info.outputToResourceEntries(res.entries);
  res.outputResource(pe);
  return Buffer.from(pe.generate());
}
fs.writeFileSync(exe, windows ? branded() : bytes, { mode: 0o755 });
execFileSync(process.execPath, [path.join(root, 'node_modules/postject/dist/cli.js'), exe, 'NODE_SEA_BLOB', blob,
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2', '--overwrite'], { stdio: 'inherit' });

// 3. No console window: the PE header's Subsystem 3 (console) -> 2 (Windows GUI).
if (windows) {
  const file = fs.openSync(exe, 'r+'), head = Buffer.alloc(4096);
  fs.readSync(file, head, 0, head.length, 0);
  const pe = head.readUInt32LE(0x3c);
  if (head.toString('latin1', pe, pe + 4) !== 'PE\0\0' || head.readUInt16LE(pe + 92) !== 3) throw new Error('Unexpected exe format');
  fs.writeSync(file, Buffer.from([2, 0]), 0, 2, pe + 92);
  fs.closeSync(file);
}

// 4. The complete source, in every release and as a zip of its own.
const SOURCE = ['.gitattributes', '.github', '.gitignore', 'LICENSE.txt', 'README.md', 'README.txt', 'THIRD-PARTY-NOTICES.md', 'package.json', 'package-lock.json', 'src', 'assets', 'docs', 'test', 'tools', 'licenses'];
const source = path.join(dist, `WristLink-${version}-source`);
fs.rmSync(source, { recursive: true, force: true });
for (const f of SOURCE) fs.cpSync(path.join(root, f), path.join(source, f), { recursive: true });
fs.cpSync(source, path.join(out, 'source'), { recursive: true });

// 5. Documents, checksums and zip.
for (const f of ['README.txt', 'LICENSE.txt']) fs.copyFileSync(path.join(root, f), path.join(out, f));
fs.writeFileSync(path.join(out, 'THIRD-PARTY-NOTICES.md'), notices);
fs.cpSync(path.join(root, 'licenses'), path.join(out, 'licenses'), { recursive: true });
for (const f of [bundle, blob, config]) fs.rmSync(f);
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const files = fs.readdirSync(out, { recursive: true }).map(String).filter((f) => fs.statSync(path.join(out, f)).isFile()).sort();
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), files.map((f) => `${sha(path.join(out, f))}  ${f.replaceAll('\\', '/')}\r\n`).join(''));
for (const folder of [source, out]) {
  const zip = `${folder}.zip`;
  fs.rmSync(zip, { force: true });
  // tar.exe is part of Windows and, unlike Compress-Archive, includes files such as .gitignore.
  if (process.platform === 'win32') execFileSync(`${process.env.SystemRoot}\\System32\\tar.exe`, ['-a', '-cf', zip, path.basename(folder)], { cwd: dist, stdio: 'inherit' });
  else execFileSync('zip', ['-qr', zip, path.basename(folder)], { cwd: dist, stdio: 'inherit' });
  console.log(`Done: ${zip}\nsha256 ${sha(zip)}`);
}
fs.rmSync(source, { recursive: true });
