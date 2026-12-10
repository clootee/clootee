// Run with vsce on PATH and the backend's locked build dependencies installed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { archive, checkHistory, checkPayload, stripDependencyNotes } from '../public-snapshot.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'clootee-vsix-'));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
try {
  checkHistory('HEAD');
  const base = path.join(temp, 'runtime');
  const ext = path.join(temp, 'extension');
  fs.mkdirSync(base);
  fs.mkdirSync(ext);
  const source = path.join(temp, 'source.tar');
  archive(source, true);
  run('tar', ['-xf', source, '-C', base], temp);
  checkPayload(base);
  const backend = path.join(base, 'projects/claude_hub/backend');
  const modules = path.join(backend, 'node_modules');
  fs.symlinkSync(path.join(root, 'projects/claude_hub/backend/node_modules'), modules, 'dir');
  run(process.execPath, ['scripts/build.js', '--force'], backend);
  fs.unlinkSync(modules);
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], backend);
  stripDependencyNotes(modules);
  fs.rmSync(path.join(modules, '.bin'), { recursive: true, force: true });
  checkPayload(base);
  run('tar', ['-czf', path.join(ext, 'runtime.tgz'), '.'], base);
  for (const file of ['README.md', 'extension.cjs', 'package.json', 'icon.png']) fs.copyFileSync(path.join(here, file), path.join(ext, file));
  for (const file of ['LICENSE', 'NOTICE']) fs.copyFileSync(path.join(base, file), path.join(ext, file));
  const { version } = JSON.parse(fs.readFileSync(path.join(base, 'version.json')));
  if (JSON.parse(fs.readFileSync(path.join(ext, 'package.json'))).version !== version) throw Error('Extension version differs from runtime');
  const output = path.join(root, 'release-output', 'clootee-' + version + '.vsix');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  run('vsce', ['package', '--no-dependencies', '--out', output], ext);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
