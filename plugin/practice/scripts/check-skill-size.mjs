#!/usr/bin/env node
// F289: fail SKILL.md files over the compaction byte limit (default 20_000).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT_LIMIT = 20_000;
const DEFAULT_SKILLS = 'plugin/skills';

export function findSkillMdFiles(skillsRoot) {
  const files = [];
  if (!existsSync(skillsRoot)) return files;
  for (const name of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const skillMd = join(skillsRoot, name.name, 'SKILL.md');
    if (existsSync(skillMd)) files.push(skillMd);
  }
  return files.sort();
}

export function checkSkillSizes({ root = repo, limit = DEFAULT_LIMIT, grandfather = [], skillsDir = DEFAULT_SKILLS } = {}) {
  const skillsRoot = resolve(root, skillsDir);
  const allow = new Set(grandfather.map(p => p.replace(/\\/g, '/')));
  const violations = [];
  for (const file of findSkillMdFiles(skillsRoot)) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const bytes = statSync(file).size;
    if (bytes > limit && !allow.has(rel)) violations.push({ path: rel, bytes, limit });
  }
  violations.sort((a, b) => b.bytes - a.bytes);
  return { limit, violations, grandfathered: allow.size };
}

function loadGrandfather(file, root) {
  if (!file) return [];
  const path = resolve(root, file);
  const list = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(list) || list.some(item => typeof item !== 'string')) {
    throw new Error('Grandfather file must be a JSON array of relative paths');
  }
  return list;
}

function usage() {
  console.error(`usage: check-skill-size [--limit N] [--grandfather-file path] [--skills-dir rel]
  default limit ${DEFAULT_LIMIT} bytes; grandfather paths are skipped (known oversize until split).`);
}

function main() {
  const args = process.argv.slice(2);
  let limit = DEFAULT_LIMIT;
  let grandfatherFile = '';
  let skillsDir = DEFAULT_SKILLS;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { usage(); return 0; }
    if (a === '--limit') { limit = Number(args[++i]); continue; }
    if (a === '--grandfather-file') { grandfatherFile = args[++i]; continue; }
    if (a === '--skills-dir') { skillsDir = args[++i]; continue; }
    console.error('check-skill-size: unknown argument: ' + a);
    usage();
    return 2;
  }
  if (!Number.isFinite(limit) || limit < 1) {
    console.error('check-skill-size: --limit must be a positive number');
    return 2;
  }
  let grandfather = [];
  try { grandfather = loadGrandfather(grandfatherFile, repo); }
  catch (error) { console.error('check-skill-size: ' + error.message); return 2; }
  const { violations } = checkSkillSizes({ root: repo, limit, grandfather, skillsDir });
  if (!violations.length) {
    console.log(`check-skill-size: ok (${limit} byte limit, ${grandfather.length} grandfathered)`);
    return 0;
  }
  for (const v of violations) console.error(`OVERSIZE ${v.path}: ${v.bytes} bytes (limit ${v.limit})`);
  console.error(`check-skill-size: ${violations.length} SKILL.md over limit`);
  return 1;
}

const entry = resolve(process.argv[1] || '');
if (entry && resolve(fileURLToPath(import.meta.url)) === entry) process.exitCode = main();