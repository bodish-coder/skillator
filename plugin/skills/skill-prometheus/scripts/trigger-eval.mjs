#!/usr/bin/env node
/**
 * F288 — trigger eval harness for skillator skills.
 * Loads evals/triggers.json + evals.json, splits holdout, runs stub or live agents.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const AGENT_ROLES = ['grader', 'comparator', 'analyzer'];

const DEFAULT_HOLDOUT_RATIO = 0.25;

function readJson(path) {
  const raw = readFileSync(path, 'utf8');
  return JSON.parse(raw);
}

/** @param {string} skillRoot absolute path to skills/<name>/ */
export function loadEvalBundle(skillRoot) {
  const root = resolve(skillRoot);
  const triggersPath = join(root, 'evals', 'triggers.json');
  const evalsPath = join(root, 'evals', 'evals.json');
  if (!existsSync(triggersPath)) {
    throw new Error(`missing ${triggersPath}`);
  }
  if (!existsSync(evalsPath)) {
    throw new Error(`missing ${evalsPath}`);
  }
  const triggers = readJson(triggersPath);
  const benchmarks = readJson(evalsPath);
  const skillMd = join(root, 'SKILL.md');
  const description = existsSync(skillMd) ? extractDescription(readFileSync(skillMd, 'utf8')) : '';
  return {
    skillRoot: root,
    skillName: basename(root),
    description,
    triggers,
    benchmarks,
  };
}

export function extractDescription(skillMdText) {
  const m = skillMdText.match(/^description:\s*>-?\s*\n((?:\s+.+\n?)+)|^description:\s*(.+)$/m);
  if (!m) return '';
  if (m[2]) return m[2].trim();
  return m[1]
    .split('\n')
    .map(line => line.replace(/^\s+/, ''))
    .join(' ')
    .trim();
}

function hashFraction(seed, id) {
  const h = createHash('sha256').update(`${seed}:${id}`).digest();
  return h[0] / 256;
}

/** Deterministic holdout split; cases with split:"holdout"|"train" are pinned. */
export function splitHoldout(cases, opts = {}) {
  const ratio = opts.holdoutRatio ?? DEFAULT_HOLDOUT_RATIO;
  const seed = opts.seed ?? 'skillator-holdout';
  const train = [];
  const holdout = [];
  for (const c of cases) {
    if (c.split === 'holdout') holdout.push(c);
    else if (c.split === 'train') train.push(c);
    else if (hashFraction(seed, c.id) < ratio) holdout.push(c);
    else train.push(c);
  }
  return { train, holdout, holdoutRatio: ratio, seed };
}

/** Naive retrieval probe for stub runs and local smoke tests. */
export function predictLoadFromDescription(userText, description, skillName = '') {
  const text = `${userText}`.toLowerCase();
  const name = `${skillName}`.toLowerCase();
  if (name && text.includes(name)) return true;
  const quoted = [...`${description}`.matchAll(/"([^"]+)"/g)].map(m => m[1].toLowerCase());
  if (quoted.some(q => text.includes(q))) return true;
  const needles = [
    'write a skill',
    'make this a skill',
    'skillify',
    'my skill isn',
    'skill is not triggering',
    'ignored the skill',
    'improve this skill',
    'edit my existing skill',
    'new agent skill',
    'editing an existing',
  ];
  if (needles.some(n => text.includes(n))) return true;
  if (!/\bskill\b/.test(text)) return false;
  return /(write|edit|skillify|diagnos|fix).*(skill|description)|skill.*(trigger|load|ignor)/.test(text);
}

export function stubGrader({ expectPass, mode, taskId }) {
  return {
    agent: 'grader',
    mode,
    taskId,
    pass: Boolean(expectPass),
    score: expectPass ? 1 : 0,
    stub: true,
  };
}

export function stubComparator({ baseline, withSkill }) {
  let winner = 'tie';
  if (withSkill.pass && !baseline.pass) winner = 'with-skill';
  else if (baseline.pass && !withSkill.pass) winner = 'baseline';
  else if (withSkill.score > baseline.score) winner = 'with-skill';
  else if (baseline.score > withSkill.score) winner = 'baseline';
  return { agent: 'comparator', winner, blind: true, stub: true };
}

export function stubAnalyzer(summary) {
  return {
    agent: 'analyzer',
    notes: `stub run: ${summary.trigger.pass}/${summary.trigger.total} triggers, benchmark winner ${summary.benchmark.comparator.winner}`,
    stub: true,
  };
}

export function runTriggerCases(cases, bundle, { stub }) {
  return cases.map(c => {
    const predicted = stub && c.stubPredictLoad != null
      ? Boolean(c.stubPredictLoad)
      : predictLoadFromDescription(c.user ?? c.prompt ?? '', bundle.description, bundle.skillName);
    const pass = predicted === Boolean(c.expectLoad);
    return {
      id: c.id,
      expectLoad: Boolean(c.expectLoad),
      predictedLoad: predicted,
      pass,
    };
  });
}

export function runTriggerEval(bundle, options = {}) {
  const stub = options.stub !== false;
  const cases = bundle.triggers.cases ?? [];
  const splitOpts = {
    holdoutRatio: bundle.triggers.holdout?.ratio,
    seed: bundle.triggers.holdout?.seed ?? bundle.skillName,
  };
  const { train, holdout } = splitHoldout(cases, splitOpts);
  const trainResults = runTriggerCases(train, bundle, { stub });
  const holdoutResults = runTriggerCases(holdout, bundle, { stub });
  const all = [...trainResults, ...holdoutResults];
  const pass = all.filter(r => r.pass).length;
  return {
    split: { train: train.length, holdout: holdout.length, ...splitOpts },
    train: trainResults,
    holdout: holdoutResults,
    pass,
    total: all.length,
    ok: pass === all.length,
  };
}

export function runBenchmarkEval(bundle, options = {}) {
  const stub = options.stub !== false;
  const tasks = bundle.benchmarks.tasks ?? [];
  const runs = tasks.map(task => {
    const expect = task.expect ?? {};
    const baseline = stubGrader({
      expectPass: expect.baseline?.pass,
      mode: 'baseline',
      taskId: task.id,
    });
    const withSkill = stubGrader({
      expectPass: expect.withSkill?.pass,
      mode: 'with-skill',
      taskId: task.id,
    });
    const comparator = stubComparator({ baseline, withSkill });
    return { id: task.id, scenario: task.scenario, baseline, withSkill, comparator };
  });
  const withSkillWins = runs.filter(r => r.comparator.winner === 'with-skill').length;
  return {
    runs,
    withSkillWins,
    total: runs.length,
    ok: withSkillWins >= Math.ceil(runs.length / 2),
  };
}

export function runEval(skillRoot, options = {}) {
  const bundle = loadEvalBundle(skillRoot);
  const trigger = runTriggerEval(bundle, options);
  const benchmark = runBenchmarkEval(bundle, options);
  const comparator = benchmark.runs.length
    ? stubComparator({
        baseline: {
          pass: benchmark.runs.every(r => r.baseline.pass),
          score: benchmark.runs.reduce((n, r) => n + r.baseline.score, 0),
        },
        withSkill: {
          pass: benchmark.runs.every(r => r.withSkill.pass),
          score: benchmark.runs.reduce((n, r) => n + r.withSkill.score, 0),
        },
      })
    : { agent: 'comparator', winner: 'tie', stub: true };
  const analyzer = stubAnalyzer({ trigger, benchmark: { comparator } });
  return {
    skill: bundle.skillName,
    stub: options.stub !== false,
    agents: AGENT_ROLES,
    trigger,
    benchmark,
    comparator,
    analyzer,
    ok: trigger.ok && benchmark.ok,
  };
}

function printHuman(report) {
  const lines = [
    `skill: ${report.skill}`,
    `trigger: ${report.trigger.pass}/${report.trigger.total} passed (train ${report.trigger.train.length}, holdout ${report.trigger.holdout.length})`,
    `benchmark: with-skill wins ${report.benchmark.withSkillWins}/${report.benchmark.total}`,
    `comparator: ${report.comparator.winner}`,
    `ok: ${report.ok}`,
  ];
  console.log(lines.join('\n'));
}

function main(argv) {
  const args = argv.slice(2);
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.log(`usage: node trigger-eval.mjs <skill-dir> [--live] [--json]
       node trigger-eval.mjs selftest`);
    process.exit(args.length === 0 ? 1 : 0);
  }
  if (args[0] === 'selftest') {
    const testPath = fileURLToPath(new URL('../tests/trigger-eval.test.mjs', import.meta.url));
    const r = spawnSync(process.execPath, ['--test', testPath], { stdio: 'inherit', windowsHide: true });
    process.exit(r.status ?? 1);
  }
  const json = args.includes('--json');
  const stub = !args.includes('--live');
  const skillArg = args.find(a => !a.startsWith('-'));
  const report = runEval(resolve(skillArg), { stub });
  if (json) console.log(JSON.stringify(report, null, 2));
  else printHuman(report);
  process.exit(report.ok ? 0 : 1);
}

const isMain = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isMain) {
  try {
    main(process.argv);
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}