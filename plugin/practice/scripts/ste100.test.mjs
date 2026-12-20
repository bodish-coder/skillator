import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('F307: current and newly armed projects share the CLI style rule', () => {
  for (const path of ['skills/grayskull-power/SKILL.md', 'skills/grayskull-power/references/arming.md']) {
    const text = read(path).replace(/\s+/g, ' ');
    assert.match(text, /ASD-STE100 .*?user-facing CLI replies, including questions, progress updates, and summaries/);
    assert.ok(text.includes('Keep code, commands, paths, identifiers, quotations, and raw output exact.'));
    assert.ok(text.includes("Preserve required formats and the user's requested language and style."));
  }
});

test('F308: Picard checks meaning before it shows the rewrite on every host', () => {
  for (const path of ['commands/engage-picard.md', ...['cursor', 'opencode', 'pi', 'gemini', 'antigravity'].map(host =>
    'host-commands/' + host + '/engage-picard' + ({ gemini: '.toml', antigravity: '/SKILL.md' }[host] ?? '.md'))]) {
    const text = read(path).replace(/\s+/g, ' ');
    assert.match(text, /Rewrite it.*ASD-STE100 .*rewritten prompt.*lost conditions or changes in meaning.*Show it/, path);
  }
});
