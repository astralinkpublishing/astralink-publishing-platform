import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const target = process.argv[2];
if (target && target !== 'admin' && target !== 'author') throw new Error('Select admin or author.');

for (const entry of target ? [target] : ['admin', 'author']) {
  const args = ['build', '--mode', 'ppms-preview'];
  if (entry === 'author') args.push('--config', 'vite.author.config.mjs');
  const result = spawnSync(process.execPath, ['node_modules/vite/bin/vite.js', ...args], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
  writeFileSync(resolve(entry === 'author' ? 'dist-author' : 'dist', '.ppms-synthetic'), 'ppms-preview\n');
}
