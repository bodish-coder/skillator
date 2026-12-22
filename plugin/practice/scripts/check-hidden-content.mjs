#!/usr/bin/env node
// F289: scan skill markdown for hidden or smuggled text (HTML comments, zero-width, concealed spans).
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT_SKILLS = 'plugin/skills';

const ZERO_WIDTH = /[\u200B-\u200D\uFEFF]/;

export const RULES = [
  { id: 'html-comment', re: /<!--[\s\S]*?-->/, message: 'HTML comment' },
  { id: 'zero-width', re: ZERO_WIDTH, message: 'zero-width character' },
  {
    id: 'hidden-span',
    re: /<(span|div)\b[^>]*\b(?:hidden|style\s*=\s*["'][^"']*(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0|opacity\s*:\s*0)[^"']*["'])/i,
    message: 'concealed HTML element',
  },
];

export function listSkillMarkdown({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const skillsRoot = resolve(root, skillsDir);
  const files = [];
  if (!existsSync(skillsRoot)) return files;
  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(path);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        files.push(path);
      }
    }
  }
  walk(skillsRoot);
  return files.sort();
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

export function scanText(text, rules = RULES) {
  const findings = [];
  for (const rule of rules) {
    const flags = rule.re.flags.includes('g') ? rule.re.flags : `${rule.re.flags}g`;
    const re = new RegExp(rule.re.source, flags);
    let match = re.exec(text);
    while (match) {
      const line = lineNumberAt(text, match.index);
      const sample = match[0].replace(/\s+/g, ' ').trim().slice(0, 120);
      findings.push({ id: rule.id, line, message: rule.message, sample });
      if (match.index === re.lastIndex) re.lastIndex++;
      match = re.exec(text);
    }
  }
  return findings;
}

export function scanFile(file, rules = RULES) {
  return scanText(readFileSync(file, 'utf8'), rules);
}

export function checkHiddenContent({ root = repo, skillsDir = DEFAULT_SKILLS } = {}) {
  const violations = [];
  for (const file of listSkillMarkdown({ root, skillsDir })) {
    const rel = relative(root, file).replace(/\\/g, '/');
    const findings = scanFile(file);
    if (findings.length) violations.push({ path: rel, findings });
  }
  return violations;
}

function usage() {
  console.error(`usage: check-hidden-content [--skills-dir rel]
  scans plugin/skills/**/*.md for smuggled or invisible content.`);
}

function main() {
  const args = process.argv.slice(2);
  let skillsDir = DEFAULT_SKILLS;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') { usage(); return 0; }
    if (a === '--skills-dir') { skillsDir = args[++i]; continue; }
    console.error('check-hidden-content: unknown argument: ' + a);
    usage();
    return 2;
  }
  const violations = checkHiddenContent({ root: repo, skillsDir });
  if (!violations.length) {
    console.log('check-hidden-content: ok');
    return 0;
  }
  for (const v of violations) {
    for (const f of v.findings) {
      console.error(`HIDDEN ${v.path}:${f.line} [${f.id}] ${f.message} — ${f.sample}`);
    }
  }
  const count = violations.reduce((n, v) => n + v.findings.length, 0);
  console.error(`check-hidden-content: ${count} finding(s) in ${violations.length} file(s)`);
  return 1;
}

const entry = resolve(process.argv[1] || '');
if (entry && resolve(fileURLToPath(import.meta.url)) === entry) process.exitCode = main();