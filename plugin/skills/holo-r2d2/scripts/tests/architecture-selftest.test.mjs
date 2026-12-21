import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RENDER_LOOP_STEPS,
  validateLayout,
  dryRunFile,
} from '../architecture-selftest.mjs';

const skillRoot = join(dirname(fileURLToPath(import.meta.url)), '../..');

test('render-and-look steps are five named phases', () => {
  assert.equal(RENDER_LOOP_STEPS.length, 5);
  assert.deepEqual(RENDER_LOOP_STEPS[0], 'render-to-file');
});

test('F302 reference layout is complete', () => {
  const result = validateLayout(skillRoot);
  assert.equal(result.ok, true, JSON.stringify(result.missing));
});

test('dry-run fixtures validate', () => {
  const checklist = dryRunFile(
    join(skillRoot, 'scripts/fixtures/architecture-dry-run-checklist.json'),
  );
  assert.equal(checklist.ok, true, checklist.errors);
  const iso = dryRunFile(join(skillRoot, 'scripts/fixtures/architecture-isomorphism-stub.json'));
  assert.equal(iso.ok, true, iso.errors);
});