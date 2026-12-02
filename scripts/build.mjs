import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const buildTests = process.argv.includes('--tests');
const runTests = process.argv.includes('--run');

mkdirSync('dist', { recursive: true });

const common = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  sourcemap: false,
  logLevel: 'silent',
};

const entries = [
  { entry: 'src/cli.ts', out: 'dist/cli.js' },
  { entry: 'src/hook-entry.ts', out: 'dist/hook.js' },
  { entry: 'src/mcp/server.ts', out: 'dist/mcp.js' },
];

for (const item of entries) {
  await build({
    ...common,
    entryPoints: [item.entry],
    outfile: item.out,
    banner: { js: '#!/usr/bin/env node' },
  });
  try {
    chmodSync(item.out, 0o755);
  } catch {
    // Non-POSIX filesystems
  }
}

if (buildTests) {
  rmSync('dist-test', { recursive: true, force: true });
  mkdirSync('dist-test', { recursive: true });
  const testFiles = readdirSync('tests')
    .filter((name) => name.endsWith('.test.ts'))
    .map((name) => join('tests', name));

  if (testFiles.length > 0) {
    await build({
      ...common,
      entryPoints: testFiles,
      outdir: 'dist-test',
    });
    if (runTests) {
      const built = readdirSync('dist-test')
        .filter((name) => name.endsWith('.test.js'))
        .sort()
        .map((name) => join('dist-test', name));
      const res = spawnSync(process.execPath, ['--test', ...built], { stdio: 'inherit' });
      process.exit(res.status ?? 1);
    }
  }
}
