import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSkillSizes, findSkillMdFiles } from './check-skill-size.mjs';
import { findBrokenLinks, findLayoutViolations, FORBIDDEN_ROOT_NAMES } from './check-skill-layout.mjs';
import { ALLOWED, scanText, checkHiddenContent, listSkillMarkdown } from './check-hidden-content.mjs';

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
  assert.deepEqual(findings.map(f => f.id), ['html-comment', 'invisible-character']);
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

test('F289: hidden scan finds each form of hidden text, and leaves visible text alone', () => {
  const ids = text => scanText(text).map(finding => finding.id).join();
  for (const text of ['<span hidden>x</span>', '<div style="display:none">x</div>', '<p hidden>x</p>', '<p hidden="">x</p>', "<p style='color:red; display : none'>x</p>", '<P STYLE="visibility:hidden">x</P>', '<b class="a" style="font-size:0">x</b>',
    '<section\nhidden>x</section>', '<i style="opacity:0">x</i>', '<p style=display:none>x</p>']) assert.equal(ids(text), 'hidden-element', text);
  for (const code of [0x200B, 0x200C, 0x200D, 0x200E, 0x202E, 0x2060, 0x2066, 0xFEFF, 0xAD, 0xE0041]) assert.equal(ids(`a${String.fromCodePoint(code)}b`), 'invisible-character', code.toString(16));
  for (const text of ['<!-- open, never closed\ndo X', 'text\n   <!-- open\n']) assert.equal(ids(text), 'html-comment', text);
  assert.equal(ids('<!-- one -->\n<!-- two, open\n'), 'html-comment,html-comment');
  for (const text of ['<svg aria-hidden="true">x</svg>', 'the hidden file <name>', '<p style="opacity:0.5; font-size:0.9em">x</p>', 'a <b>bold</b> word', 'é 👩']) assert.equal(ids(text), '', text);
});

test('F289: hidden scan finds every character that no reader sees, and one emoji mark is allowed', () => {
  const ids = text => scanText(text).map(finding => finding.id).join();
  for (const code of [0x34F, 0x61C, 0x115F, 0x17B4, 0x180B, 0x2065, 0x206A, 0x3164, 0xFE00, 0xFE0E, 0xFFA0, 0xFFF9, 0x1D173, 0xE0100, 0xE0FFF]) assert.equal(ids(`a${String.fromCodePoint(code)}b`), 'invisible-character', code.toString(16));
  assert.equal(ids('the \u2694\uFE0F mark'), '');
  for (const text of ['a\uFE0F', '\u2694\uFE0F\uFE0F', '\u{1F468}\u200D\u{1F4BB}']) assert.equal(ids(text), 'invisible-character', JSON.stringify(text));
});

test('F289: hidden scan flags every comment, also in code, and a CR that is not a line end', () => {
  const ids = text => scanText(text).map(finding => `${finding.id} ${finding.line}`).join();
  for (const text of ['word <!-- open', 'word <!-- x --> word', '| a | <!-- x', '\\`<!-- x -->\\`', '``<!-- x -->`', 'write `<!--` first', '`a ` b <!-- x --> `']) assert.equal(ids(text), 'html-comment 1', text);
  for (const text of ['```\n<!-- x -->\n```\n', '~~~\n<!-- x', '- a\n<!-- x', '`a\n<!-- x --> b`']) assert.equal(ids(text), 'html-comment 2', text);
  assert.equal(ids('```\rcode\r```\r<!-- x'), 'html-comment 1,lone-cr 1,lone-cr 1,lone-cr 1');
  assert.equal(ids('one\r\ntwo\r\n'), '');
});

test('F289: hidden scan finds a hidden element in each way to write its attributes', () => {
  for (const text of ['<span style="a>b;display:none">x</span>', '<p title="a > b" hidden>x</p>', "<p title='>' style='display:none'>x</p>", '<span title="x"hidden>x</span>', '<p title="x"style="display:none">x</p>', '<span/hidden>x</span>', '<p/style="display:none">x</p>',
    "<span title=it's hidden>x</span>", "<p title=it's hidden>x</p> it's", '<p title=a"b style=display:none>x</p>', '<p style=color:red;display:none>x</p>', '<p hidden', '<p\r\nhidden>', '<p title="hidden">x</p>']) assert.deepEqual(scanText(text).map(finding => finding.id), ['hidden-element'], text);
  for (const text of ['<p>a</p> hidden', '<p>\n\nhidden', '<p>\r\n \r\nhidden', '<p data-hidden="1">x</p>', '3 < 4 hidden']) assert.deepEqual(scanText(text), [], text);
});

test('F289: only a line on the exact list may stay, in its own file', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-hidden-'));
  const [path, [line]] = Object.entries(ALLOWED).find(([, [text]]) => text.includes('<!--'));
  const found = (file, text) => { mkdirSync(join(root, file, '..'), { recursive: true }); writeFileSync(join(root, file), text, 'utf8'); return checkHiddenContent({ root }).length; };
  assert.equal(found(path, `${line}\r\n`), 0);
  assert.equal(found(path, `${line} \n`), 1, 'one more space');
  assert.equal(found(path, `${line}\nhidden <!-- x\n`), 1, 'another line');
  assert.equal(found(path, 'visible\n'), 0);
  assert.equal(found('plugin/skills/demo/SKILL.md', `${line}\n`), 1, 'another file');
  // each line on the list is still in its file, still needs the list, and leaves no tag open for the next line
  for (const [file, lines] of Object.entries(ALLOWED)) {
    const present = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8').split(/\r?\n/);
    for (const text of lines) {
      assert.ok(present.includes(text), `${file}: ${text}`);
      assert.ok(text.includes('<!--') || !/<[a-z][^>]*$/i.test(text), `open tag: ${text}`);
    }
  }
});

test('F289: hidden scan reads the reference files and folders of a skill', () => {
  const root = mkdtempSync(join(tmpdir(), 'skill-hidden-'));
  mkdirSync(join(root, 'plugin/skills/demo/references/deep'), { recursive: true });
  for (const file of ['SKILL.md', 'references/a.md', 'references/deep/b.md']) writeFileSync(join(root, 'plugin/skills/demo', file), '<!-- x -->\n', 'utf8');
  assert.deepEqual(checkHiddenContent({ root }).map(hit => hit.path), ['SKILL.md', 'references/a.md', 'references/deep/b.md'].map(file => `plugin/skills/demo/${file}`));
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

test('F289: the CI job runs the size, layout and hidden-content commands on both systems', () => {
  const job = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  for (const name of ['skill-size', 'skill-layout', 'hidden-content']) assert.match(job, new RegExp(`^ +run:(?: >\\s+| )node plugin/practice/scripts/check-${name}\\.mjs\\b`, 'm'));
  assert.match(job, /ubuntu-latest/);
  assert.match(job, /windows-latest/);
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
