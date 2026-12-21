import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coldReaderCheckFile } from '../../../practice/scripts/cold-reader.mjs';
import { validateSpec } from './spec-outcomes.test.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const fixture = resolve(here, 'fixtures/cold-reader-spec.md');

const qa = [
  {
    id: 'r3',
    question: 'How are amounts represented?',
    mustInclude: ['whole cents', 'never a float'],
  },
  {
    id: 'evidence',
    question: 'Where is R2 verified?',
    mustInclude: ['tests/expense_staff_id.test.ts'],
  },
  {
    id: 'scope',
    question: 'What is explicitly out of scope?',
    mustInclude: ['multi-currency'],
  },
];

test('spec-watson golden spec answers cold-reader questions', () => {
  const errors = coldReaderCheckFile(fixture, qa);
  assert.deepEqual(errors, [], errors.join('\n'));
});

test('spec-watson cold-reader fixture passes validateSpec', () => {
  const md = readFileSync(fixture, 'utf8');
  const { valid, errors } = validateSpec(md);
  assert.equal(valid, true, errors.join('\n'));
});