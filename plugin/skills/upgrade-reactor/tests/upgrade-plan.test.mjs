import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildUpgradePlan, parseSurvey, isSemverMajor } from '../scripts/upgrade-plan.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixturePath = join(here, 'fixtures', 'sample-survey.json');

describe('upgrade-plan', () => {
  it('treats 0.x minor as major', () => {
    assert.equal(isSemverMajor('0.3.1', '0.4.0'), true);
    assert.equal(isSemverMajor('1.0.0', '1.1.0'), false);
  });

  it('plans batch + one commit per major from sample survey', () => {
    const survey = parseSurvey(readFileSync(fixturePath, 'utf8'));
    const plan = buildUpgradePlan(survey);
    assert.equal(plan.ok, true);
    assert.equal(plan.summary.majorCount, 2);
    assert.equal(plan.summary.nonMajorCount, 2);
    assert.equal(plan.summary.commitCount, 3);
    assert.equal(plan.commits[0].kind, 'batch');
    assert.equal(plan.commits[0].message, 'chore(deps): update dependencies');
    assert.equal(plan.commits[1].kind, 'major');
    assert.match(plan.commits[1].message, /vite/);
    assert.equal(plan.commits[1].changelogResearch.package, 'vite');
    assert.equal(plan.peerWidening.length, 1);
    assert.match(plan.peerWidening[0].widenTo, /\^19/);
  });
});