import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { matchCatalog } from '../src/core/matcher.js';
import { loadOrBuildSkillIndex } from '../src/indexer/scanner.js';

test('Benchmark: 500-skill synthetic index with active workspacePaths achieves p95 < 50ms', () => {
  const root = mkdtempSync(join(tmpdir(), 'so-bench-500-'));
  const skillsDir = join(root, 'skills');
  const cacheDir = join(root, 'cache');
  const workspace = join(root, 'repo');
  mkdirSync(skillsDir, { recursive: true });
  mkdirSync(workspace, { recursive: true });

  writeFileSync(
    join(workspace, 'package.json'),
    JSON.stringify({ name: 'bench-app', dependencies: { react: '19.0.0', typescript: '5.8.0' } }),
    'utf8',
  );
  writeFileSync(join(workspace, 'tsconfig.json'), '{}', 'utf8');

  const domains = ['react', 'postgres', 'security', 'docker', 'pytest', 'golang', 'rust', 'css', 'graphql', 'kubernetes'];
  for (let i = 0; i < 500; i += 1) {
    const dom = domains[i % domains.length]!;
    const dir = join(skillsDir, `${dom}-guide-${i}`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'SKILL.md'),
      `---\nname: ${dom}-guide-${i}\ndescription: Production patterns for ${dom} services, testing, debugging, and migrations module ${i}.\nkeywords: [${dom}, module-${i}, architecture]\n---\n\n# ${dom} guide ${i}\n`,
      'utf8',
    );
  }

  const scanOpts = {
    homeDir: root,
    workspacePaths: [workspace],
    trustedWorkspaces: [],
    extraSkillDirs: [{ dir: skillsDir, source: 'bench', host: 'bench', priority: 80 }],
    cacheDir,
  };

  const warmIndex = loadOrBuildSkillIndex(scanOpts);
  assert.equal(warmIndex.skills.length, 500);

  const queries = [
    'Fix failing pytest unit test in django postgres migration',
    'Сделай редизайн интерфейса на react и css',
    'Audit security vulnerabilities and SSRF in docker backend',
    'Optimize slow kubernetes deployment pipeline in golang',
  ];

  const latencies: number[] = [];
  for (let i = 0; i < 40; i += 1) {
    const q = queries[i % queries.length]!;
    const t0 = performance.now();
    const idx = loadOrBuildSkillIndex(scanOpts);
    const res = matchCatalog(q, idx, { topSkills: 5, workspacePaths: [workspace] });
    const dt = performance.now() - t0;
    assert.ok(res.skills.length > 0);
    latencies.push(dt);
  }

  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))] ?? 0;
  assert.ok(p95 < 50, `Expected 500-skill warm p95 < 50ms, got ${p95.toFixed(2)}ms`);
});
