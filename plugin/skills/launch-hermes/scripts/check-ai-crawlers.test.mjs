import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkAiCrawlers } from './check-ai-crawlers.mjs';

function site(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'ai-crawl-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(root, name), body, 'utf8');
  return root;
}

test('passes when llms.txt and permissive robots exist', (t) => {
  const root = site(t, {
    'llms.txt': '# docs\n',
    'robots.txt': 'User-agent: *\nAllow: /\n',
    'index.html': '<html><head><title>App</title></head></html>',
  });
  const r = checkAiCrawlers(root);
  assert.equal(r.ok, true);
});

test('fails when GPTBot is disallowed', (t) => {
  const root = site(t, {
    'llms.txt': '# docs\n',
    'robots.txt': 'User-agent: GPTBot\nDisallow: /\n',
  });
  const r = checkAiCrawlers(root);
  assert.equal(r.ok, false);
  assert.ok(r.blocking.some((b) => b.includes('GPTBot')));
});