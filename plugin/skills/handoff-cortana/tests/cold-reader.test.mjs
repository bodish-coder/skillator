import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coldReaderCheckFile } from '../../../practice/scripts/cold-reader.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const fixture = resolve(here, 'fixtures/cold-reader-handoff.md');

const qa = [
  {
    id: 'next-action',
    question: 'What should the next worker do first?',
    mustInclude: ['npm test', 'apps/api'],
  },
  {
    id: 'branch',
    question: 'Which branch is active?',
    mustInclude: ['feature/auth-timeout'],
  },
  {
    id: 'trap',
    question: 'What environment trap must not be re-fixed?',
    mustInclude: ['REDIS_URL'],
  },
];

test('handoff-cortana golden handoff answers cold-reader questions', () => {
  const errors = coldReaderCheckFile(fixture, qa);
  assert.deepEqual(errors, [], errors.join('\n'));
});