import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { scoreSb7OneLiner, parseFixture, CRITERIA } from '../scripts/sb7-one-liner-score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, 'fixtures', 'sample-one-liner.json');

describe('sb7-one-liner-score', () => {
  it('scores sample one-liner stub 6/7', () => {
    const fixture = parseFixture(readFileSync(fixturePath, 'utf8'));
    const result = scoreSb7OneLiner(fixture.criteria);
    assert.equal(result.label, '6/7');
    assert.equal(result.score, 6);
    assert.equal(CRITERIA.length, 7);
  });

  it('treats 1 as true for criteria', () => {
    const result = scoreSb7OneLiner({ character_named: 1 });
    assert.equal(result.score, 1);
  });
});