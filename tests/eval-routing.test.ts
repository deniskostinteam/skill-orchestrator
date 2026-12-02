import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { findPackageRoot } from '../src/adapters/registry.js';
import type { SkillIndex } from '../src/config/types.js';
import { isTrivialOrConfirmationPrompt, matchCatalog } from '../src/core/matcher.js';

interface EvalFixture {
  readonly catalog: readonly { readonly name: string; readonly description: string; readonly keywords?: readonly string[] }[];
  readonly queries: readonly {
    readonly prompt: string;
    readonly expectedAny: readonly string[];
    readonly forbidden?: readonly string[];
  }[];
}

test('Eval: 64 bilingual RU/EN queries achieve precision@3 >= 0.85, recall@5 >= 0.90, and 0 trap violations', () => {
  const root = findPackageRoot();
  const fixturePath = join(root, 'tests', 'fixtures', 'eval-queries.json');
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as EvalFixture;

  assert.ok(fixture.queries.length >= 64, `Expected >= 64 eval queries, got ${fixture.queries.length}`);

  const index: SkillIndex = {
    version: 2,
    builtAt: new Date().toISOString(),
    registryHash: 'eval-v2',
    fingerprint: 'eval-v2',
    workspaceKey: 'eval',
    untrustedWorkspacesSkipped: [],
    conflicts: [],
    skills: fixture.catalog.map((s) => ({
      id: `eval:${s.name}`,
      name: s.name,
      description: s.description,
      path: `/eval/${s.name}/SKILL.md`,
      source: 'eval',
      host: 'eval',
      priority: 80,
      manualOnly: false,
      untrustedWorkspace: false,
      keywords: s.keywords ?? [],
      tags: [],
      conflictWith: [],
      lifecycle: 'active',
      contentHash: 'eval',
      byteSize: 400,
      tokenEstimate: 100,
      attachmentTriggers: [],
    })),
    plugins: [],
    subagents: [],
  };

  let hitAt3 = 0;
  let hitAt5 = 0;
  let evaluated = 0;
  const failures: string[] = [];
  const trapViolations: string[] = [];

  for (const q of fixture.queries) {
    if (q.expectedAny.length === 0) {
      assert.equal(isTrivialOrConfirmationPrompt(q.prompt), true, `Expected trivial prompt: "${q.prompt}"`);
      continue;
    }

    assert.equal(isTrivialOrConfirmationPrompt(q.prompt), false, `Technical prompt wrongly skipped as trivial: "${q.prompt}"`);
    evaluated += 1;
    const match = matchCatalog(q.prompt, index, { topSkills: 5 });
    const top3 = match.skills.slice(0, 3).map((m) => m.item.name);
    const top5 = match.skills.slice(0, 5).map((m) => m.item.name);

    const ok3 = q.expectedAny.some((e) => top3.includes(e));
    const ok5 = q.expectedAny.some((e) => top5.includes(e));
    if (ok3) hitAt3 += 1;
    else failures.push(`MISS@3 "${q.prompt}" -> got [${top3.join(', ')}], expected any of [${q.expectedAny.join(', ')}]`);
    if (ok5) hitAt5 += 1;

    if (q.forbidden) {
      for (const bad of q.forbidden) {
        if (top3.includes(bad)) {
          trapViolations.push(`TRAP "${q.prompt}" matched forbidden "${bad}" in top3 [${top3.join(', ')}]`);
        }
      }
    }
  }

  const precisionAt3 = hitAt3 / Math.max(1, evaluated);
  const recallAt5 = hitAt5 / Math.max(1, evaluated);

  assert.equal(trapViolations.length, 0, `Trap violations:\n${trapViolations.join('\n')}`);
  assert.ok(precisionAt3 >= 0.85, `Expected precision@3 >= 0.85, got ${precisionAt3.toFixed(3)}\n${failures.join('\n')}`);
  assert.ok(recallAt5 >= 0.90, `Expected recall@5 >= 0.90, got ${recallAt5.toFixed(3)}\n${failures.join('\n')}`);
});
