// The Windows Firewall rule that lets the phone reach WristLink.
// Reading needs no rights. Changing needs an administrator: WristLink.exe is started a second time, with a question from Windows.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const PRIVATE_OR_DOMAIN = 3, TCP = 6, ANY = 256, BLOCK = 0, ALLOW = 1;

// Windows' own firewall object: quick, and the same in every Windows language. Paths are passed as environment variables, never as code.
const OURS = '$p.Rules | Where-Object { $_.Enabled -and $_.Direction -eq 1 -and $_.ApplicationName -and ([Environment]::ExpandEnvironmentVariables($_.ApplicationName) -eq $env:WRISTLINK_EXE_PATH) }';
export const READ = `$ErrorActionPreference='Stop'
$p = New-Object -ComObject HNetCfg.FwPolicy2
$now = $p.CurrentProfileTypes
$on = $false
foreach ($t in 1,2,4) { if (($now -band $t) -and $p.FirewallEnabled($t)) { $on = $true } }
$rules = @(${OURS} | ForEach-Object { @{ action = [int]$_.Action; protocol = [int]$_.Protocol; profiles = [int]$_.Profiles; ports = [string]$_.LocalPorts } })
ConvertTo-Json -Compress -Depth 4 @{ on = $on; profiles = [int]$now; rules = $rules }`;
// A rule that blocks wins over every permission. It may be a saved "no" (Cancel in the question from Windows) or made on purpose, and Windows
// does not say which. So it is only turned off when the user has agreed, and never deleted. Rules that allow are not touched.
export const UNBLOCK = `$ErrorActionPreference='Stop'
$p = New-Object -ComObject HNetCfg.FwPolicy2
@(${OURS} | Where-Object { $_.Action -eq 0 }) | ForEach-Object { $_.Enabled = $false }`;
export const ELEVATE = `$ErrorActionPreference='Stop'
$p = Start-Process -FilePath $env:WRISTLINK_EXE_PATH -ArgumentList ('--firewall=' + $env:WRISTLINK_FIREWALL) -Verb RunAs -Wait -PassThru
exit $p.ExitCode`;
const RULE_FAILED = 12, UNBLOCK_FAILED = 13;   // exit codes of the second WristLink.exe

const powershell = (script, env, timeout) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, ...env }, windowsHide: true, timeout });

/** 'open', 'closed' (no rule lets the phone in), 'blocked' (a rule keeps it out) or 'public' (not open, and Windows calls the network public). */
export function evaluate({ on, profiles, rules }, port) {
  if (!on) return 'open';
  const covers = (ports) => !ports || ports === '*' || ports.split(',').some((p) => { const [from, to = from] = p.split('-').map(Number); return port >= from && port <= to; });
  const matching = rules.filter((r) => (r.profiles & profiles) && [TCP, ANY].includes(r.protocol) && covers(r.ports));
  const blocked = matching.some((r) => r.action === BLOCK);
  if (!blocked && matching.some((r) => r.action === ALLOW)) return 'open';
  if (!(profiles & PRIVATE_OR_DOMAIN)) return 'public';
  return blocked ? 'blocked' : 'closed';
}

/** As evaluate, or 'unknown' when it cannot be read. */
export async function status(exe, port) {
  if (process.platform !== 'win32' || !exe) return 'unknown';
  try {
    const { stdout } = await powershell(READ, { WRISTLINK_EXE_PATH: exe }, 15_000);
    return evaluate(JSON.parse(stdout), port);
  } catch { return 'unknown'; }
}

/** Asks Windows for permission and waits until it is done. Rejects with the reason. unblock: the user agreed to turn off block rules. */
export async function configure(exe, port, unblock, ps = powershell) {
  try { await ps(ELEVATE, { WRISTLINK_EXE_PATH: exe, WRISTLINK_FIREWALL: `${port}${unblock ? ',unblock' : ''}` }, 180_000); } catch (e) {
    if (e.code === RULE_FAILED) throw new Error('Windows did not accept the firewall rule. The phone may still be blocked.');
    if (e.code === UNBLOCK_FAILED) throw new Error('The firewall rule was added, but the rule that blocks WristLink could not be turned off.');
    if (e.killed) throw new Error('Windows did not get an answer in time. Try again.');
    throw new Error('Windows did not get permission. Nothing was changed.');
  }
}

/** The netsh commands for the only rule we own, named WristLink: replace it with one that allows the home network. */
export const commands = (exe, port) => [
  ['delete', 'rule', 'name=WristLink', 'dir=in'],
  ['add', 'rule', 'name=WristLink', 'dir=in', 'action=allow', `program=${exe}`, 'protocol=TCP', `localport=${port}`, 'profile=private,domain', 'remoteip=localsubnet', 'enable=yes'],
].map((args) => ['advfirewall', 'firewall', ...args]);

/** In the second WristLink.exe, which runs as administrator. Does nothing else, and reads no settings. */
export function applyAsAdministrator(argument) {
  const [, digits, unblock] = /^(\d{1,5})(,unblock)?$/.exec(argument) ?? [], port = Number(digits);
  if (!(port >= 1 && port <= 65535)) return RULE_FAILED;
  const system = `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32`, netsh = `${system}\\netsh.exe`;
  const [remove, add] = commands(process.execPath, port);
  const options = { windowsHide: true, stdio: 'ignore', env: { ...process.env, WRISTLINK_EXE_PATH: process.execPath } };
  try { execFileSync(netsh, remove, options); } catch { /* there was none */ }
  try { execFileSync(netsh, add, options); } catch { return RULE_FAILED; }
  if (!unblock) return 0;
  try {
    execFileSync(`${system}\\WindowsPowerShell\\v1.0\\powershell.exe`, ['-NoProfile', '-NonInteractive', '-Command', UNBLOCK], options);
    return 0;
  } catch { return UNBLOCK_FAILED; }
}
