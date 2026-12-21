#!/usr/bin/env node
// F303: static AI-crawler readiness checks for a site root (pre-launch).
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AI_AGENTS = [
  'GPTBot',
  'ClaudeBot',
  'Claude-Web',
  'anthropic-ai',
  'Google-Extended',
  'PerplexityBot',
];

export function checkAiCrawlers(siteRoot) {
  const root = resolve(siteRoot);
  const findings = [];
  const blocking = [];

  const llms = ['llms.txt', 'llms-full.txt'].find((name) => existsSync(resolve(root, name)));
  if (llms) findings.push(`ok: found ${llms}`);
  else blocking.push('missing llms.txt or llms-full.txt (recommended for AI crawlers)');

  const robotsPath = resolve(root, 'robots.txt');
  if (!existsSync(robotsPath)) {
    blocking.push('missing robots.txt');
  } else {
    const robots = readFileSync(robotsPath, 'utf8');
    const disallowsAll = /User-agent:\s*\*\s*[\s\S]*?Disallow:\s*\/\s*$/im.test(robots);
    if (disallowsAll) blocking.push('robots.txt Disallow: / for User-agent: * blocks all crawlers');
    for (const agent of AI_AGENTS) {
      const re = new RegExp(`User-agent:\\s*${agent}[\\s\\S]*?Disallow:\\s*/\\s*`, 'i');
      if (re.test(robots)) blocking.push(`robots.txt blocks ${agent}`);
    }
    if (!blocking.some((b) => b.startsWith('robots.txt'))) findings.push('ok: robots.txt present and not fully blocking AI agents listed');
  }

  const indexPath = resolve(root, 'index.html');
  if (existsSync(indexPath)) {
    const html = readFileSync(indexPath, 'utf8');
    if (!/<title>[^<]+<\/title>/i.test(html) && !/name=["']description["']/i.test(html)) {
      blocking.push('index.html lacks <title> and meta description');
    } else findings.push('ok: index.html has title or meta description');
  }

  return { ok: blocking.length === 0, findings, blocking, root };
}

function usage() {
  console.error('usage: check-ai-crawlers.mjs [--root path]');
  console.error('  Checks llms.txt, robots.txt AI agent blocks, and basic index.html metadata.');
}

function main() {
  const args = process.argv.slice(2);
  let root = process.cwd();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--root') { root = resolve(args[++i]); continue; }
    if (a === '-h' || a === '--help') { usage(); return 0; }
    console.error(`unknown arg: ${a}`);
    usage();
    return 2;
  }
  const r = checkAiCrawlers(root);
  for (const line of r.findings) console.log(line);
  for (const line of r.blocking) console.error(`FAIL: ${line}`);
  if (r.ok) {
    console.log('check-ai-crawlers: ok');
    return 0;
  }
  console.error(`check-ai-crawlers: ${r.blocking.length} issue(s)`);
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}