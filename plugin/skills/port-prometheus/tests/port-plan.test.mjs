import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  triageLicence,
  validateVerdicts,
  formatUpstreamRow,
  buildPlan,
  loadFixture,
} from '../scripts/port-plan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const sampleFixture = join(here, 'fixtures', 'sample-port.json');

describe('port-plan', () => {
  it('allows MIT licence', () => {
    assert.equal(triageLicence('MIT').ok, true);
  });

  it('rejects unknown licence', () => {
    assert.equal(triageLicence('unknown').ok, false);
  });

  it('formats upstream table row', () => {
    const row = formatUpstreamRow({
      upstream: {
        name: 'n',
        repo: 'o/r',
        paths: ['a/b.md'],
        absorbedCommit: 'c'.repeat(40),
        absorbedDate: '2026-12-22',
      },
      lands: ['skills/x/references/y.md'],
    });
    assert.match(row, /^\| n \| `o\/r` \|/);
    assert.match(row, /`a\/b\.md`/);
  });

  it('dry-run sample fixture is ok', () => {
    const fixture = loadFixture(sampleFixture);
    const plan = buildPlan(fixture);
    assert.equal(plan.ok, true);
    assert.equal(plan.steps.length, 6);
    assert.match(plan.upstreamRow, /superpowers-preflight/);
    assert.match(plan.watchCmd, /upstream-check\.sh/);
  });

  it('fails when verdicts missing', () => {
    const plan = buildPlan({
      id: 'bad',
      targetSkill: 'practice',
      upstream: {
        name: 'x',
        repo: 'o/r',
        paths: ['p'],
        absorbedCommit: 'a'.repeat(40),
        licence: 'MIT',
      },
      verdicts: [],
    });
    assert.equal(plan.ok, false);
  });

  it('validateVerdicts rejects bad verdict token', () => {
    const r = validateVerdicts([{ change: 'c', verdict: 'maybe', local: 'l' }]);
    assert.equal(r.ok, false);
  });
});