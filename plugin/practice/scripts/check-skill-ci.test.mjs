import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkillSizes, findSkillMdFiles } from './check-skill-size.mjs';
import { findBrokenLinks, findLayoutViolations, FORBIDDEN_ROOT_NAMES } from './check-skill-layout.mjs';
import { scanText, checkHiddenContent, listSkillMarkdown } from './check-hidden-content.mjs';

test('checkSkillSizes fails new oversize SKILL.md and respects grandfather', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-size-'));
  const skill = join(root, 'plugin/skills/demo');
  mkdirSync(skill, { recursive: true });
  const file = join(skill, 'SKILL.md');
  writeFileSync(file, 'x'.repeat(25_000), 'utf8');
  const rel = 'plugin/skills/demo/SKILL.md';
  assert.equal(checkSkillSizes({ root, limit: 20_000 }).violations.length, 1);
  assert.equal(checkSkillSizes({ root, limit: 20_000, grandfather: [rel] }).violations.length, 0);
});

test('findSkillMdFiles lists one SKILL.md per skill folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-list-'));
  mkdirSync(join(root, 'plugin/skills/a'), { recursive: true });
  mkdirSync(join(root, 'plugin/skills/b'), { recursive: true });
  writeFileSync(join(root, 'plugin/skills/a/SKILL.md'), '# a\n', 'utf8');
  writeFileSync(join(root, 'plugin/skills/b/SKILL.md'), '# b\n', 'utf8');
  assert.equal(findSkillMdFiles(join(root, 'plugin/skills')).length, 2);
});

test('layout flags forbidden root names under a skill', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-layout-'));
  const skill = join(root, 'plugin/skills/demo');
  mkdirSync(join(skill, 'node_modules'), { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '# ok\n', 'utf8');
  const hits = findLayoutViolations({ root });
  assert.ok(hits.some(h => h.path.endsWith('demo/node_modules')));
  assert.ok(FORBIDDEN_ROOT_NAMES.has('node_modules'));
});

test('A284: a link in a reference is read from the folder of that reference', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-links-'));
  const refs = join(root, 'plugin/skills/demo/references');
  mkdirSync(refs, { recursive: true });
  writeFileSync(join(root, 'plugin/skills/demo/SKILL.md'), '[a](references/a.md) [web](https://x.example/y.md) `[no](code.md)`\n', 'utf8');
  writeFileSync(join(refs, 'b.md'), '# b\n', 'utf8');
  writeFileSync(join(refs, 'a.md'), '[good](b.md#part) [bad](references/b.md) [t](gone.md "title") [p](100%.md)\n```md\n[no](example.md)\n```\n- item\n  ```md\n  [no](example.md)\n  ```\n', 'utf8');
  assert.deepEqual(findBrokenLinks({ root }), [
    ...['references/b.md', 'gone.md', '100%.md'].map(link => ({ path: 'plugin/skills/demo/references/a.md', reason: `link to a missing file: ${link}` })),
  ]);
});

test('A290: the command itself fails on a broken link', () => {
  const skills = mkdtempSync(join(tmpdir(), 'skill-links-'));
  mkdirSync(join(skills, 'demo'));
  const run = text => {
    writeFileSync(join(skills, 'demo/SKILL.md'), text, 'utf8');
    return spawnSync(process.execPath, [fileURLToPath(new URL('./check-skill-layout.mjs', import.meta.url)), '--skills-dir', skills], { encoding: 'utf8' });
  };
  assert.equal(run('[a](SKILL.md)\n').status, 0);
  const broken = run('[a](gone.md)\n');
  assert.equal(broken.status, 1);
  assert.match(broken.stderr, /link to a missing file: gone\.md/);
});

test('A293: a link out of the skills folder is refused, also when the file is there', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-links-'));
  for (const skill of ['a', 'b']) mkdirSync(join(root, 'plugin/skills', skill), { recursive: true });
  writeFileSync(join(root, 'plugin/PLATFORMS.md'), '# p\n', 'utf8');
  writeFileSync(join(root, 'plugin/skills/b/SKILL.md'), '# b\n', 'utf8');
  writeFileSync(join(root, 'plugin/skills/a/SKILL.md'), '[b](../b/SKILL.md) [p](../../PLATFORMS.md#tiers)\n', 'utf8');
  const hits = findBrokenLinks({ root });
  assert.deepEqual(hits.map(hit => hit.path), ['plugin/skills/a/SKILL.md']);
  assert.match(hits[0].reason, /^link out of the skills folder: \.\.\/\.\.\/PLATFORMS\.md\./);
});

test('hidden scan detects HTML comments and zero-width characters', () => {
  const text = 'clean line\n<!-- secret -->\nhas\u200Bwidth\n';
  const findings = scanText(text);
  assert.deepEqual(findings.map(f => f.id), ['html-comment', 'zero-width']);
});

test('hidden scan detects multiline HTML comments and single-line comments', () => {
  const multiline = '<!--\nhidden instruction\n-->';
  const single = '<!-- one line -->';
  const multiFindings = scanText(multiline);
  const singleFindings = scanText(single);
  assert.equal(multiFindings.length, 1);
  assert.equal(multiFindings[0].id, 'html-comment');
  assert.equal(multiFindings[0].line, 1);
  assert.equal(singleFindings.length, 1);
  assert.equal(singleFindings[0].id, 'html-comment');
  assert.equal(singleFindings[0].line, 1);
});

test('hidden scan walks fixture skills tree', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-hidden-'));
  const skill = join(root, 'plugin/skills/demo');
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, 'SKILL.md'), '# visible\n<!-- hidden instruction -->\n', 'utf8');
  const violations = checkHiddenContent({ root });
  assert.equal(violations.length, 1);
  assert.equal(listSkillMarkdown({ root }).length, 1);
  assert.match(readFileSync(join(skill, 'SKILL.md'), 'utf8'), /hidden instruction/);
});

test('F289 F290: the size and hidden-content commands exit 1 on a violation, and the size limit is exact', () => {
  const skills = mkdtempSync(join(tmpdir(), 'skill-gates-'));
  mkdirSync(join(skills, 'demo'));
  const run = (script, text) => {
    writeFileSync(join(skills, 'demo/SKILL.md'), text, 'utf8');
    return spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), '--skills-dir', skills], { encoding: 'utf8' });
  };
  assert.equal(run('./check-skill-size.mjs', 'x'.repeat(20_000)).status, 0);
  const large = run('./check-skill-size.mjs', `${'x'.repeat(19_998)}\u20ac`);   // 19,999 characters, 20,001 bytes
  assert.equal(large.status, 1);
  assert.match(large.stderr, /OVERSIZE .*demo\/SKILL\.md: 20001 bytes/);
  assert.equal(run('./check-hidden-content.mjs', '# visible\n').status, 0);
  const hidden = run('./check-hidden-content.mjs', '# visible\n<!-- hidden instruction -->\n');
  assert.equal(hidden.status, 1);
  assert.match(hidden.stderr, /HIDDEN .*demo\/SKILL\.md:2 \[html-comment\]/);
});
