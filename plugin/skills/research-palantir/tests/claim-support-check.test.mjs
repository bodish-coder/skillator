import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  checkClaimSupport,
  parseEvidenceStore,
  parseClaimsDoc,
  normalizeForAnchor,
} from '../scripts/claim-support-check.mjs';

const here = dirname(fileURLToPath(import.meta.url));

describe('claim-support-check', () => {
  it('passes fixture claim against fixture evidence', () => {
    const evPath = join(here, 'fixtures', 'sample-evidence.json');
    const clPath = join(here, 'fixtures', 'sample-claims.json');
    const map = parseEvidenceStore(readFileSync(evPath, 'utf8'));
    const claims = parseClaimsDoc(readFileSync(clPath, 'utf8'));
    const result = checkClaimSupport(map, claims);
    assert.equal(result.ok, true);
    assert.equal(result.errors.length, 0);
  });

  it('normalizes anchors for matching', () => {
    const norm = normalizeForAnchor('  Docs/Research!!  ');
    assert.ok(norm.includes('docs'));
    assert.ok(norm.includes('research'));
  });
});