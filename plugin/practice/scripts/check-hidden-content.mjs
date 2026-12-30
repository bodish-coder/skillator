#!/usr/bin/env node
// F289: scan skill markdown for hidden or smuggled text (HTML comments, invisible characters, concealed elements).
// It reads only our own skill files, and it is not a parser of HTML or CSS. It does not find:
// - other CSS that hides: a small opacity such as 0.01, a colour like the background, a place off the page,
//   a class, a <style> block, a CSS escape or comment;
// - a tag or a style that is written with HTML entities or backslash escapes;
// - a closed <details>, <template>, <script>, <!DOCTYPE ..> or <? .. ?>, or a link line that no one uses: [//]: # (text);
// - a comment in a code fence that a list or an HTML block ends early.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const DEFAULT_SKILLS = 'plugin/skills';

const HIDDEN_STYLE = String.raw`(?:display\s*:\s*none|visibility\s*:\s*hidden|(?:font-size|opacity)\s*:\s*0(?!\.?\d*[1-9]))`;

export const RULES = [
  // Closed or not. Code shows its comments to the reader, so it does not count.
  { id: 'html-comment', re: /<!--/, message: 'HTML comment', outsideCode: true },
  // The one exception is a single U+FE0F after an emoji.
  { id: 'invisible-character', re: /(?<!\p{Extended_Pictographic})\uFE0F|(?!\uFE0F)[\p{Default_Ignorable_Code_Point}\p{Cf}]/u, message: 'invisible character' },
  {
    id: 'hidden-element',
    // First an attribute of any tag, with quoted values read whole; then the older, wider form for span and div.
    re: new RegExp(String.raw`<[a-z][\w:-]*(?=[\s/])(?:"[^"]*"|'[^']*'|[^"'>])*?(?<=[\s/"'])(?:hidden(?=[\s=>/]|$)|style\s*=\s*(?:"[^"]*?|'[^']*?|[^\s"'>]*?)${HIDDEN_STYLE})`
      + String.raw`|<(?:span|div)\b[^>]*\b(?:hidden|style\s*=\s*["'][^"']*${HIDDEN_STYLE})`, 'i'),
    message: 'concealed HTML element',
  },
];

const blank = text => text.replace(/[^\n]/g, ' ');

/** Blanks the code spans. */
const blankSpans = text => text.replace(/\\[^\n]|(?<!`)(`+)(?!`)([^]*?[^`])\1(?!`)|`+/g, (all, ticks) => ticks ? blank(all) : all);

/** The same text, at the same places, with the code blanked. When it is not clear that a text is code, it stays. */
function withoutCode(text) {
  let fence;
  const lines = text.split('\n').map(line => {
    const mark = /^( {0,3})(`{3,}(?=[^`]*$)|~{3,})(.*)$/.exec(line.replace(/\r$/, ''));
    if (!fence) {
      if (mark) fence = { ticks: mark[2], top: !mark[1] };
      return line;
    }
    if (mark && mark[2].startsWith(fence.ticks) && !mark[3].trim()) { fence = undefined; return line; }
    return fence.top ? blank(line) : line;   // a fence with spaces before it can be in a list, which can end it
  });
  // A span can start on an earlier line of its paragraph, or a heading can end it, so both readings must agree.
  const each = lines.map(blankSpans).join('\n');
  const whole = lines.join('\n').split(/(\n[ \t\r]*\n)/).map(blankSpans).join('');
  return lines.join('\n').replace(/<!--/g, (all, at) => each.startsWith(all, at) || whole.startsWith(all, at) ? all : blank(all));
}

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
    const read = rule.outsideCode ? withoutCode(text) : text;
    const flags = rule.re.flags.includes('g') ? rule.re.flags : `${rule.re.flags}g`;
    const re = new RegExp(rule.re.source, flags);
    let match = re.exec(read);
    while (match) {
      const line = lineNumberAt(text, match.index);
      const sample = text.slice(match.index, match.index + Math.max(match[0].length, 120)).replace(/\s+/g, ' ').trim().slice(0, 120);
      findings.push({ id: rule.id, line, message: rule.message, sample });
      if (match.index === re.lastIndex) re.lastIndex++;
      match = re.exec(read);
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
