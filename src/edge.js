// Microsoft Edge, which shows WristLink's window.
import fs from 'node:fs';
import path from 'node:path';

export function edgePath(env = process.env, exists = fs.existsSync) {
  return [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean)
    .map((dir) => path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((file) => exists(file)) ?? null;
}
