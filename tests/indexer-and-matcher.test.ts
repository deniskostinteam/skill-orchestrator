import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { matchCatalog } from '../src/core/matcher.js';
import { stemEnglish, stemRussian } from '../src/core/stemmer.js';
import { parseFrontmatter } from '../src/indexer/frontmatter.js';
import { buildSkillIndex, detectSkillChanges, lintSkills } from '../src/indexer/scanner.js';

test('Frontmatter parser handles quoted colons, multiline folded/literal blocks, inline and block lists', () => {
  const md = `---
name: "postgres:patterns"
description: >
  Optimize PostgreSQL queries,
  indexes, and schema migrations.
keywords: [sql, postgres, "migration:safe"]
conflict_with:
  - legacy-sql
disable-model-invocation: false
priority: 95
---

# Body text
`;
  const parsed = parseFrontmatter(md);
  assert.equal(parsed.data.name, 'postgres:patterns');
  assert.equal(parsed.data.description, 'Optimize PostgreSQL queries, indexes, and schema migrations.');
  assert.deepEqual(parsed.data.keywords, ['sql', 'postgres', 'migration:safe']);
  assert.deepEqual(parsed.data.conflict_with, ['legacy-sql']);
  assert.equal(parsed.data['disable-model-invocation'], false);
  assert.equal(parsed.data.priority, 95);
});

test('RU/EN stemmer normalizes inflections for BM25F recall', () => {
  assert.equal(stemRussian('ошибками'), stemRussian('ошибка'));
  assert.equal(stemRussian('миграциями'), stemRussian('миграция'));
  assert.equal(stemEnglish('testing'), stemEnglish('tests'));
  assert.equal(stemEnglish('migrations'), stemEnglish('migration'));
});

test('Scanner + BM25F matcher respect deprecated, expired, conflict_with, detectSkillChanges, and lintSkills', () => {
  const root = mkdtempSync(join(tmpdir(), 'so-idx-'));
  const skillsDir = join(root, 'skills');

  const writeSkill = (name: string, yaml: string): void => {
    const dir = join(skillsDir, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\n${yaml}\n---\n# ${name}\n`, 'utf8');
  };

  writeSkill(
    'sql-v2',
    'name: sql-v2\ndescription: Modern PostgreSQL SQL optimization and migration guide.\npriority: 90\nconflict_with: [sql-v1]',
  );
  writeSkill(
    'sql-v1',
    'name: sql-v1\ndescription: Older PostgreSQL SQL optimization and migration guide.\npriority: 50',
  );
  writeSkill(
    'old-deprecated',
    'name: old-deprecated\ndescription: Deprecated PostgreSQL SQL skill.\nlifecycle: deprecated',
  );
  writeSkill(
    'expired-skill',
    'name: expired-skill\ndescription: Expired PostgreSQL SQL skill.\nexpires_at: 2020-01-01',
  );

  const idx1 = buildSkillIndex({
    homeDir: root,
    extraSkillDirs: [{ dir: skillsDir, source: 'test', host: 'test', priority: 80 }],
  });

  const match = matchCatalog('PostgreSQL SQL migration optimization', idx1, { topSkills: 5 });
  const names = match.skills.map((m) => m.item.name);
  assert.ok(names.includes('sql-v2'));
  assert.ok(!names.includes('sql-v1'), 'conflict_with must exclude sql-v1');
  assert.ok(!names.includes('old-deprecated'), 'deprecated skill must be excluded');
  assert.ok(!names.includes('expired-skill'), 'expired skill must be excluded');

  const lint = lintSkills(idx1);
  assert.ok(lint.some((i) => i.skillId.includes('old-deprecated')));
  assert.ok(lint.some((i) => i.skillId.includes('expired-skill')));

  writeSkill('sql-v2', 'name: sql-v2\ndescription: Updated modern PostgreSQL SQL guide with RLS.');
  writeSkill('new-skill', 'name: new-skill\ndescription: Brand new testing skill.');
  const idx2 = buildSkillIndex({
    homeDir: root,
    extraSkillDirs: [{ dir: skillsDir, source: 'test', host: 'test', priority: 80 }],
  });
  const diff = detectSkillChanges(idx1, idx2);
  assert.ok(diff.added.some((id) => id.endsWith(':new-skill')));
  assert.ok(diff.modified.some((id) => id.endsWith(':sql-v2')));
});
