import test from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  AGENT_ROLES,
  loadEvalBundle,
  splitHoldout,
  runEval,
  runTriggerEval,
  runBenchmarkEval,
  predictLoadFromDescription,
} from '../scripts/trigger-eval.mjs';

const SKILL_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('F288: load skill-prometheus eval fixtures', () => {
  const bundle = loadEvalBundle(SKILL_ROOT);
  assert.equal(bundle.skillName, 'skill-prometheus');
  assert.ok(bundle.description.includes('skill'));
  assert.ok(Array.isArray(bundle.triggers.cases));
  assert.ok(Array.isArray(bundle.benchmarks.tasks));
});

test('F288: holdout split is deterministic and respects pins', () => {
  const bundle = loadEvalBundle(SKILL_ROOT);
  const a = splitHoldout(bundle.triggers.cases, { holdoutRatio: 0.25, seed: 'skill-prometheus' });
  const b = splitHoldout(bundle.triggers.cases, { holdoutRatio: 0.25, seed: 'skill-prometheus' });
  assert.deepEqual(
    a.holdout.map(c => c.id),
    b.holdout.map(c => c.id),
  );
  const pinned = bundle.triggers.cases.find(c => c.id === 'negative-install-skill');
  assert.equal(pinned.split, 'holdout');
  assert.ok(a.holdout.some(c => c.id === 'negative-install-skill'));
});

test('F288: trigger runner completes stub eval', () => {
  const bundle = loadEvalBundle(SKILL_ROOT);
  const trigger = runTriggerEval(bundle, { stub: true });
  assert.equal(trigger.total, bundle.triggers.cases.length);
  assert.ok(trigger.pass >= 1);
  assert.ok(typeof predictLoadFromDescription('write a skill', bundle.description) === 'boolean');
});

test('F288: benchmark runner uses grader/comparator/analyzer roles', () => {
  const bundle = loadEvalBundle(SKILL_ROOT);
  const benchmark = runBenchmarkEval(bundle, { stub: true });
  assert.equal(benchmark.total, bundle.benchmarks.tasks.length);
  assert.ok(benchmark.withSkillWins >= 1);
  assert.deepEqual(AGENT_ROLES, ['grader', 'comparator', 'analyzer']);
  for (const run of benchmark.runs) {
    assert.equal(run.baseline.agent, 'grader');
    assert.equal(run.withSkill.agent, 'grader');
    assert.equal(run.comparator.agent, 'comparator');
  }
});

test('F288: full runEval ok on fixture', () => {
  const report = runEval(SKILL_ROOT, { stub: true });
  assert.equal(report.skill, 'skill-prometheus');
  assert.equal(report.analyzer.agent, 'analyzer');
  assert.ok(report.trigger.total > 0);
  assert.ok(report.benchmark.total > 0);
  assert.equal(report.ok, true);
});

test('F288: every plugin skill ships evals and the benchmark loop passes', () => {
  const skillsRoot = join(SKILL_ROOT, '..');
  const names = readdirSync(skillsRoot).filter(name => existsSync(join(skillsRoot, name, 'SKILL.md')));
  assert.ok(names.length >= 46);
  for (const name of names) {
    const root = join(skillsRoot, name);
    assert.ok(existsSync(join(root, 'evals', 'triggers.json')), `${name} missing evals/triggers.json`);
    const report = runEval(root, { stub: true });
    assert.equal(report.ok, true, `${name} eval failed`);
    assert.ok(report.benchmark.total > 0, `${name} benchmark empty`);
  }
});

test('F288: the loop goes red on a wrong trigger, on a benchmark that the skill does not win, and on a missing file', () => {
  const bundle = (expectLoad, baseline, withSkill) => ({ skillName: 'demo-skill', description: '',
    triggers: { cases: [{ id: 'a', user: 'use demo-skill', expectLoad }] },
    benchmarks: { tasks: [{ id: 't', scenario: 's', expect: { baseline: { pass: baseline }, withSkill: { pass: withSkill } } }] } });
  assert.equal(runTriggerEval(bundle(true)).ok, true);
  assert.equal(runTriggerEval(bundle(false)).ok, false);
  assert.equal(runBenchmarkEval(bundle(true, false, true)).ok, true);
  for (const [baseline, withSkill, winner] of [[true, true, 'tie'], [false, false, 'tie'], [true, false, 'baseline']]) {
    const report = runBenchmarkEval(bundle(true, baseline, withSkill));
    assert.deepEqual([report.ok, report.runs[0].comparator.winner], [false, winner]);
  }
  assert.throws(() => loadEvalBundle(join(SKILL_ROOT, 'tests')), /missing .*triggers\.json/);
});
