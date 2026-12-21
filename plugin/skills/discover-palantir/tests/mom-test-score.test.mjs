import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { scoreMomTest, parseFixture, CRITERIA } from '../scripts/mom-test-score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, 'fixtures', 'sample-interview.json');

describe('mom-test-score', () => {
  it('scores sample interview stub 5/7', () => {
    const fixture = parseFixture(readFileSync(fixturePath, 'utf8'));
    const result = scoreMomTest(fixture.criteria);
    assert.equal(result.label, '5/7');
    assert.equal(result.score, 5);
    assert.equal(CRITERIA.length, 7);
  });

  it('treats 1 as true for criteria', () => {
    const result = scoreMomTest({ past_not_hypothetical: 1 });
    assert.equal(result.score, 1);
  });
});