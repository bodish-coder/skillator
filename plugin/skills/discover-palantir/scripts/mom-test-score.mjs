#!/usr/bin/env node
/**
 * Mom Test interview scorer — X/7 binary criteria (discover-palantir).
 * No network. JSON fixture or --selftest.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CRITERIA = [
  'past_not_hypothetical',
  'concrete_incident',
  'their_words_problem',
  'paid_time_or_money',
  'no_compliment_hunt',
  'drill_down',
  'commitment_signal',
];

const LABELS = {
  past_not_hypothetical: 'Past behavior',
  concrete_incident: 'Concrete incident',
  their_words_problem: 'Their problem',
  paid_time_or_money: 'Cost paid',
  no_compliment_hunt: 'No compliment hunt',
  drill_down: 'Drill-down',
  commitment_signal: 'Commitment',
};

/**
 * @param {Record<string, boolean|number>} criteria
 */
export function scoreMomTest(criteria) {
  const breakdown = {};
  let sum = 0;
  for (const key of CRITERIA) {
    const raw = criteria[key];
    const bit = raw === true || raw === 1 ? 1 : 0;
    breakdown[key] = bit;
    sum += bit;
  }
  return { score: sum, max: CRITERIA.length, breakdown, label: `${sum}/${CRITERIA.length}` };
}

/**
 * @param {unknown} body
 */
export function parseFixture(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object' || !data.criteria) {
    throw new Error('fixture must be { "id"?: string, "criteria": { ... } }');
  }
  return /** @type {{ id?: string, criteria: Record<string, boolean|number> }} */ (data);
}

function selftest() {
  const low = scoreMomTest({
    past_not_hypothetical: false,
    concrete_incident: false,
    their_words_problem: true,
    paid_time_or_money: false,
    no_compliment_hunt: true,
    drill_down: false,
    commitment_signal: false,
  });
  if (low.score !== 2) throw new Error(`selftest low: expected 2, got ${low.score}`);

  const high = scoreMomTest(Object.fromEntries(CRITERIA.map((k) => [k, true])));
  if (high.score !== 7) throw new Error(`selftest high: expected 7, got ${high.score}`);

  const parsed = parseFixture(
    JSON.stringify({ id: 't', criteria: { past_not_hypothetical: 1, concrete_incident: 1 } }),
  );
  if (parsed.id !== 't') throw new Error('selftest parse id');
  console.log('mom-test-score selftest ok');
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`usage: mom-test-score.mjs <interview.json>
       mom-test-score.mjs --selftest

criteria keys: ${CRITERIA.join(', ')}`);
    process.exit(0);
  }

  if (argv.includes('--selftest')) {
    selftest();
    process.exit(0);
  }

  const positional = argv.filter((a) => !a.startsWith('-'));
  if (!positional[0]) {
    console.error('usage: mom-test-score.mjs <interview.json> | --selftest');
    process.exit(2);
  }

  const path = resolve(positional[0]);
  if (!existsSync(path)) {
    console.error(`fixture not found: ${path}`);
    process.exit(2);
  }

  const fixture = parseFixture(readFileSync(path, 'utf8'));
  const result = scoreMomTest(fixture.criteria);
  const out = {
    id: fixture.id ?? path,
    ok: true,
    ...result,
    breakdownLabels: Object.fromEntries(
      Object.entries(result.breakdown).map(([k, v]) => [LABELS[k] ?? k, v]),
    ),
  };
  console.log(JSON.stringify(out, null, 2));
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  main(process.argv.slice(2));
}