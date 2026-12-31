#!/usr/bin/env node
// F289: bounded node --test bundle for CI (fast practice tests only, under ~5 min).
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));

// validate.test.mjs runs under validate.mjs (validator-selftest) in the same workflow.
const CI_TEST_FILES = [
  'plugin/practice/scripts/check-skill-ci.test.mjs',
  'plugin/practice/scripts/installed-links.test.mjs',
  'plugin/practice/scripts/ste100.test.mjs',
  'plugin/practice/scripts/prose-lint.test.mjs',
  'plugin/skills/skill-prometheus/tests/trigger-eval.test.mjs',
  'plugin/skills/skill-prometheus/tests/connectors.test.mjs',
  'plugin/skills/design-arwen/tests/handoff.test.mjs',
  'plugin/skills/canvas-arwen/tests/render-loop-selftest.test.mjs',
  'plugin/skills/research-palantir/tests/transcript.test.mjs',
  'plugin/skills/tube-scout-loki/tests/tube.test.mjs',
  'plugin/skills/tube-write-loki/tests/title-check.test.mjs',
  'plugin/skills/studio-loki/tests/skill.test.mjs',
  'plugin/skills/tube-cut-loki/tests/tube-lists.test.mjs',
  'plugin/skills/insta-scout-loki/tests/insta.test.mjs',
  'plugin/skills/reply-studio-loki/tests/insta-reply.test.mjs',
  'plugin/skills/reply-studio-loki/tests/ways.test.mjs',
  'plugin/skills/insta-write-loki/tests/caption-check.test.mjs',
  'plugin/skills/insta-cut-loki/tests/insta-clips.test.mjs',
  'plugin/skills/auto-optimus/tests/auto-optimus.test.mjs',
  'plugin/skills/tickets-zordon/tests/ticket-meta-a280.test.mjs',
];

const files = CI_TEST_FILES.map(rel => resolve(repo, rel));
const result = spawnSync(process.execPath, ['--test', ...files], { cwd: repo, stdio: 'inherit', env: process.env });
process.exit(result.status ?? 1);