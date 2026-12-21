import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractRules, loadRules, scan, lint, run, DEFAULT_RULES } from './prose-lint.mjs';

const RULES_DOC = '```json prose-lint-rules\n' + JSON.stringify({
  patterns: [
    { id: 'not-just', re: "\\b(it'?s|it is) not (just|only)\\b", msg: 'escalation' },
    { id: 'delve', re: '\\bdelv(e|es|ed|ing)\\b', msg: 'delve' },
  ],
  density: [{ id: 'em-dash', char: '—', per: 1000, max: 2, msg: 'em-dash overuse' }],
}) + '\n```\n';

function tmp(name, body) {
  const dir = mkdtempSync(join(tmpdir(), 'prose-lint-'));
  const path = join(dir, name);
  writeFileSync(path, body, 'utf8');
  return path;
}

test('extractRules parses the fenced block and compiles patterns', () => {
  const rules = extractRules(RULES_DOC);
  assert.equal(rules.patterns.length, 2);
  assert.ok(rules.patterns[0].compiled instanceof RegExp);
  assert.equal(rules.density[0].char, '—');
});

test('extractRules rejects a document with no rules block', () => {
  assert.throws(() => extractRules('# no block here'), /no .*prose-lint-rules block/);
});

test('extractRules rejects an invalid-JSON block', () => {
  assert.throws(() => extractRules('```json prose-lint-rules\n{ bad json\n```'), /not valid JSON/);
});

test('scan catches a catalogued tell with its line and leaves clean prose alone', () => {
  const rules = extractRules(RULES_DOC);
  const dirty = scan('All fine here.\nIt is not just fast.\nWe delve into the data.', rules);
  assert.deepEqual(dirty.map(f => f.id), ['not-just', 'delve']);
  assert.deepEqual(dirty.map(f => f.line), [2, 3]);
  assert.equal(scan('The import runs in 40 ms. It writes one file.', rules).length, 0);
});

test('density flags em-dash overuse past the allowance', () => {
  const rules = extractRules(RULES_DOC);
  // short text: allowance floors to max=2, so three em-dashes trip it
  const findings = scan('a — b — c — d', rules);
  assert.deepEqual(findings.map(f => f.id), ['em-dash']);
  assert.equal(scan('a — b — c', rules).length, 0);
});

test('the real floor document loads and the tool is clean against clean prose', () => {
  const rules = loadRules(DEFAULT_RULES);
  assert.ok(rules.patterns.length >= 8, 'the shipped floor carries its catalogue');
  const clean = tmp('clean.md', '# Report\n\nThe build runs in 40 ms and writes one file. Tests pass.\n');
  assert.equal(lint([clean], rules).tells, 0);
});

test('run exits 1 on a tell, 0 when clean, and 2 on bad input', () => {
  const doc = tmp('rules.md', RULES_DOC);
  const dirty = tmp('dirty.md', 'We delve into it.');
  const clean = tmp('clean.md', 'It writes one file.');
  assert.equal(run([dirty, '--rules', doc]).code, 1);
  assert.equal(run([clean, '--rules', doc]).code, 0);
  assert.equal(run([dirty, '--rules', doc, '--max', '1']).code, 0);
  assert.equal(run([]).code, 2);
  assert.match(run(['x.md', '--rules', tmp('empty.md', 'no block')]).text, /prose-lint:/);
});

test('--json output omits compiled regexes and reports the tell count', () => {
  const doc = tmp('rules.md', RULES_DOC);
  const dirty = tmp('dirty.md', 'We delve in.');
  const out = run([dirty, '--rules', doc, '--json']);
  const parsed = JSON.parse(out.text);
  assert.equal(parsed.tells, 1);
  assert.equal(parsed.files[0].findings[0].id, 'delve');
  assert.ok(!out.text.includes('compiled'));
});
