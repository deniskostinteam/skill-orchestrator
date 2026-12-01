import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { isTrivialOrConfirmationPrompt, matchCandidates } from '../src/core/matcher.js';
import { buildSkillIndex } from '../src/indexer/scanner.js';

function createSkill(root: string, name: string, description: string, manualOnly = false): void {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: "${description}"\n${manualOnly ? 'disable-model-invocation: true\n' : ''}---\n# ${name}\n`,
    'utf8',
  );
}

test('multi-host scanner indexes skills across Antigravity & Claude dirs and matches RU/EN + multimodal attachments', () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'orch-home-'));
  try {
    const agySkills = join(fakeHome, '.gemini', 'config', 'skills');
    const claudeSkills = join(fakeHome, '.claude', 'skills');
    const supaPlugin = join(fakeHome, '.gemini', 'config', 'plugins', 'supabase');

    createSkill(agySkills, 'image-to-code', 'Turn website screenshots and design mockups into real frontend code.');
    createSkill(agySkills, 'frontend-design', 'Design distinctive modern landing pages and interfaces.');
    createSkill(agySkills, 'xlsx', 'Read, create, and edit Excel spreadsheets with formulas.');
    createSkill(claudeSkills, 'custom-claude-skill', 'Special workflow from Claude Code directory.');

    mkdirSync(join(supaPlugin, 'skills', 'supabase-postgres-best-practices'), { recursive: true });
    writeFileSync(
      join(supaPlugin, 'plugin.json'),
      JSON.stringify({ name: 'supabase', description: 'Supabase Postgres & Auth plugin' }),
      'utf8',
    );
    writeFileSync(
      join(supaPlugin, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { supabase_mcp: { command: 'npx' } } }),
      'utf8',
    );
    createSkill(
      join(supaPlugin, 'skills'),
      'supabase-postgres-best-practices',
      'Postgres performance tuning, indexes, and RLS best practices.',
    );

    const index = buildSkillIndex({
      homeDir: fakeHome,
      cachePath: join(fakeHome, 'cache.json'),
      forceRebuild: true,
    });

    assert.ok(index.skills.some((s) => s.name === 'image-to-code'));
    assert.ok(index.skills.some((s) => s.name === 'custom-claude-skill'));
    assert.ok(index.plugins.some((p) => p.mcpServers.includes('supabase_mcp')));

    const designMatch = matchCandidates('сверстай лендинг по этому макету', index, {
      attachments: ['hero-mockup.png'],
    });
    assert.ok(designMatch.detectedAttachmentKinds.includes('image'));
    const topNames = designMatch.skills.slice(0, 3).map((m) => m.item.name);
    assert.ok(topNames.includes('image-to-code'));
    assert.ok(topNames.includes('frontend-design'));

    const excelMatch = matchCandidates('посчитай итоги по таблице', index, {
      attachments: ['sales.xlsx'],
    });
    assert.equal(excelMatch.skills[0]?.item.name, 'xlsx');

    assert.equal(isTrivialOrConfirmationPrompt('да'), true);
    assert.equal(isTrivialOrConfirmationPrompt('ок'), true);
    assert.equal(isTrivialOrConfirmationPrompt('/plan'), true);
    assert.equal(isTrivialOrConfirmationPrompt('сделай миграцию базы пользователей'), false);
  } finally {
    rmSync(fakeHome, { recursive: true, force: true });
  }
});
