// prose-lint — scan prose against the shared floor in references/plain-prose.md.
// Offline, read-only: it reads text files and prints tells; it changes nothing.
// The rules live in plain-prose.md (one source of truth); this parses and applies them.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const DEFAULT_RULES = fileURLToPath(new URL('../../references/plain-prose.md', import.meta.url));

// Pull the fenced ```json prose-lint-rules block out of the floor document.
export function extractRules(markdown) {
  const fence = /```json\s+prose-lint-rules\s*\n([\s\S]*?)\n```/.exec(markdown);
  if (!fence) throw new Error('no ```json prose-lint-rules block found in the floor document');
  let parsed;
  try { parsed = JSON.parse(fence[1]); }
  catch (error) { throw new Error('prose-lint-rules block is not valid JSON: ' + error.message); }
  const patterns = Array.isArray(parsed.patterns) ? parsed.patterns : [];
  const density = Array.isArray(parsed.density) ? parsed.density : [];
  if (!patterns.length && !density.length) throw new Error('prose-lint-rules block has no rules');
  for (const rule of patterns) {
    if (!rule.id || !rule.re) throw new Error('a pattern rule is missing id or re');
    try { rule.compiled = new RegExp(rule.re, 'gi'); }
    catch (error) { throw new Error(`pattern rule ${rule.id} has an invalid regex: ${error.message}`); }
  }
  return { patterns, density };
}

export function loadRules(path = DEFAULT_RULES) {
  return extractRules(readFileSync(path, 'utf8'));
}

// Scan one document. Returns [{ id, line, col, text, msg }], one per tell.
export function scan(text, rules) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  for (const rule of rules.patterns) {
    lines.forEach((line, index) => {
      rule.compiled.lastIndex = 0;
      let match;
      while ((match = rule.compiled.exec(line)) !== null) {
        findings.push({ id: rule.id, line: index + 1, col: match.index + 1, text: match[0], msg: rule.msg || '' });
        if (match.index === rule.compiled.lastIndex) rule.compiled.lastIndex++;
      }
    });
  }
  for (const rule of rules.density) {
    const count = rule.char ? text.split(rule.char).length - 1 : 0;
    const per = rule.per || 1000;
    const allowed = Math.max(rule.max || 0, Math.floor((text.length / per) * (rule.max || 0)));
    if (count > allowed) {
      findings.push({ id: rule.id, line: 0, col: 0, text: `${count}× "${rule.char}"`, msg: `${rule.msg || 'overuse'} (${count} in ${text.length} chars; ${allowed} allowed)` });
    }
  }
  findings.sort((a, b) => a.line - b.line || a.col - b.col);
  return findings;
}

// Lint a set of files. Returns { files:[{path, findings}], tells }.
export function lint(paths, rules) {
  const files = paths.map(path => ({ path, findings: scan(readFileSync(path, 'utf8'), rules) }));
  return { files, tells: files.reduce((sum, file) => sum + file.findings.length, 0) };
}

export function format(result) {
  const out = [];
  for (const file of result.files) {
    for (const f of file.findings) {
      const where = f.line ? `${file.path}:${f.line}:${f.col}` : file.path;
      out.push(`${where}: [${f.id}] ${f.msg} - "${f.text}"`);
    }
  }
  out.push(`prose-lint: ${result.tells} tells in ${result.files.length} file${result.files.length === 1 ? '' : 's'}`);
  return out.join('\n');
}

export function run(argv) {
  const args = argv.slice();
  let rulesPath = DEFAULT_RULES, max = 0, json = false;
  const paths = [];
  while (args.length) {
    const a = args.shift();
    if (a === '--rules') rulesPath = args.shift();
    else if (a === '--max') max = parseInt(args.shift(), 10) || 0;
    else if (a === '--json') json = true;
    else if (a === '-h' || a === '--help') { return { code: 0, text: 'usage: prose-lint <file>... [--max N] [--rules path] [--json]' }; }
    else paths.push(a);
  }
  if (!paths.length) return { code: 2, text: 'prose-lint: no files given\nusage: prose-lint <file>... [--max N] [--rules path] [--json]' };
  let rules;
  try { rules = loadRules(rulesPath); }
  catch (error) { return { code: 2, text: 'prose-lint: ' + error.message }; }
  let result;
  try { result = lint(paths, rules); }
  catch (error) { return { code: 2, text: 'prose-lint: ' + error.message }; }
  const text = json ? JSON.stringify(result, (k, v) => (k === 'compiled' ? undefined : v), 2) : format(result);
  return { code: result.tells > max ? 1 : 0, text };
}

if (import.meta.url === `file://${process.argv[1]}` || fileURLToPath(import.meta.url) === process.argv[1]) {
  const { code, text } = run(process.argv.slice(2));
  process.stdout.write(text + '\n');
  process.exit(code);
}
