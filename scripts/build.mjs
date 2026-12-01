import { build } from 'esbuild';
import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const buildTests = process.argv.includes('--tests');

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
  chmodSync(item.out, 0o755);
}

if (buildTests) {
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
  }
}
