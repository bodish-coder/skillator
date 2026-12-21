import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  regressionVerdict,
  parseIteration,
  metricImproved,
  metricDelta,
} from '../scripts/regression-verdict.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, 'fixtures', 'sample-iteration.json');

describe('regression-verdict', () => {
  it('detects improvement by direction', () => {
    assert.equal(metricImproved(10, 12, 'higher'), true);
    assert.equal(metricImproved(10, 9, 'lower'), true);
    assert.equal(metricDelta(72, 74.5), 2.5);
  });

  it('returns keep from sample fixture', () => {
    const iter = parseIteration(readFileSync(fixturePath, 'utf8'));
    const out = regressionVerdict(iter);
    assert.equal(out.verdict, 'keep');
    assert.equal(out.ok, true);
    assert.equal(out.improved, true);
    assert.equal(out.guard, 'pass');
  });
});