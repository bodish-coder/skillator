#!/usr/bin/env node
// F303: deterministic cold-reader gate (doc-coauthoring Stage 3 — no live subagent).
import { readFileSync } from 'node:fs';

/**
 * @param {string} markdown document under test
 * @param {{ id: string, question: string, mustInclude: string[] }[]} qa
 * @returns {string[]} missing evidence lines (empty = pass)
 */
export function coldReaderCheck(markdown, qa) {
  const doc = markdown.toLowerCase();
  const errors = [];
  for (const row of qa) {
    for (const phrase of row.mustInclude) {
      if (!doc.includes(phrase.toLowerCase())) {
        errors.push(`${row.id}: missing "${phrase}" (Q: ${row.question})`);
      }
    }
  }
  return errors;
}

export function coldReaderCheckFile(path, qa) {
  return coldReaderCheck(readFileSync(path, 'utf8'), qa);
}