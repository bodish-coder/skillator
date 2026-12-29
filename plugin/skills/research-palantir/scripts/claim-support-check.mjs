#!/usr/bin/env node
/**
 * Deterministic claim ↔ evidence support check (research-palantir).
 * No network. JSON paths or --selftest.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { videoId } from './transcript.mjs';

/**
 * @param {string} text
 */
export function normalizeForAnchor(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * @param {unknown} body
 */
export function parseEvidenceStore(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
    throw new Error('evidence must be { "items": [ { "id", "snippet", ... } ] }');
  }
  /** @type {Map<string, { id: string, snippet?: string }>} */
  const map = new Map();
  for (const item of data.items) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string') {
      throw new Error('each evidence item needs string id');
    }
    map.set(item.id, item);
  }
  return map;
}

/**
 * @param {unknown} body
 */
export function parseClaimsDoc(body) {
  const data = typeof body === 'string' ? JSON.parse(body) : body;
  if (!data || typeof data !== 'object' || !Array.isArray(data.claims)) {
    throw new Error('claims must be { "claims": [ ... ] }');
  }
  return /** @type {{ claims: Array<Record<string, unknown>> }} */ (data);
}

/**
 * @param {Map<string, { id: string, snippet?: string }>} evidenceMap
 * @param {{ claims: Array<Record<string, unknown>> }} claimsDoc
 */
export function checkClaimSupport(evidenceMap, claimsDoc) {
  /** @type {Array<{ claim_id: string, code: string, message: string }>} */
  const errors = [];

  for (const claim of claimsDoc.claims) {
    const claimId = typeof claim.id === 'string' ? claim.id : '(missing-id)';
    const evidenceIds = claim.evidence_ids;
    const confidence = claim.confidence;
    const anchorQuote = claim.anchor_quote;

    if (!Array.isArray(evidenceIds) || evidenceIds.length === 0) {
      errors.push({
        claim_id: claimId,
        code: 'missing_evidence_ids',
        message: 'claim must list at least one evidence_ids entry',
      });
      continue;
    }

    const linked = [];
    for (const eid of evidenceIds) {
      if (typeof eid !== 'string') {
        errors.push({
          claim_id: claimId,
          code: 'unknown_evidence_id',
          message: `evidence id must be string, got ${typeof eid}`,
        });
        continue;
      }
      const ev = evidenceMap.get(eid);
      if (!ev) {
        errors.push({
          claim_id: claimId,
          code: 'unknown_evidence_id',
          message: `unknown evidence id: ${eid}`,
        });
      } else {
        linked.push(ev);
      }
    }

    const needSnippet =
      (typeof anchorQuote === 'string' && anchorQuote.length > 0) ||
      confidence === 'verified';
    if (needSnippet) {
      for (const ev of linked) {
        const snip = ev.snippet;
        if (typeof snip !== 'string' || snip.trim().length === 0) {
          errors.push({
            claim_id: claimId,
            code: 'empty_snippet',
            message: `evidence ${ev.id} needs non-empty snippet for anchor/verified`,
          });
        }
      }
    }

    // F317: rows of one video (`source`) are one source, however many are cited; A285: also when a row has only the link,
    // on any site
    const sourceOf = (ev) => nameOf(ev.source) || nameOf(ev.url) || ev.id;
    if (confidence === 'verified' && (evidenceIds.length < 2 || (linked.length === evidenceIds.length && new Set(linked.map(sourceOf)).size < 2))) {
      errors.push({
        claim_id: claimId,
        code: 'verified_needs_two',
        message: 'verified confidence requires at least two evidence_ids from different sources',
      });
    }

    if (typeof anchorQuote === 'string' && anchorQuote.length > 0 && linked.length > 0) {
      const normAnchor = normalizeForAnchor(anchorQuote);
      const found = linked.some((ev) => {
        const snip = typeof ev.snippet === 'string' ? ev.snippet : '';
        return normalizeForAnchor(snip).includes(normAnchor);
      });
      if (!found) {
        errors.push({
          claim_id: claimId,
          code: 'anchor_not_found',
          message: 'anchor_quote not found in any linked snippet',
        });
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

/** One name for each way to write a page's address: a start time, http, www., a last / and a place in the page change nothing. */
function nameOf(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (videoId(text)) return `youtube:${videoId(text)}`;
  if (/^(n\/?a|none|unknown|-)$/i.test(text)) return '';
  const link = /^([\w-]+\.)+[a-z]{2,}\//i.test(text) ? 'https://' + text : text;
  if (!/^https?:\/\//i.test(link) || !URL.canParse(link)) return text;
  const u = new URL(link);
  // shortcut: a bare number in t= is a start time on these sites only, because forums number their threads so
  const video = /(^|\.)(vimeo|dailymotion|twitch|ted)\.(com|tv)$/.test(u.hostname);
  const time = u.searchParams.get('t') ?? '';
  if (/^(?=\d)(\d+h)?(\d+m)?(\d+s)?$/.test(time) || (video && /^\d+$/.test(time))) u.searchParams.delete('t');
  // some sites name the page itself there: #/two, #!two, and on a start page also #two
  const place = /^#[!/]/.test(u.hash) || (u.pathname === '/' && !/^#t=/.test(u.hash)) ? u.hash : '';
  const query = u.searchParams.toString();             // one spelling for %20 and +
  return u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + (query && '?' + query) + place;
}

function selftest() {
  const evidence = {
    items: [
      { id: 'ev-1', snippet: 'Alpha bravo charlie delta echo.' },
      { id: 'ev-2', snippet: 'Separate source confirms bravo charlie.' },
    ],
  };
  const map = parseEvidenceStore(evidence);

  const good = checkClaimSupport(map, {
    claims: [
      {
        id: 'c1',
        evidence_ids: ['ev-1'],
        anchor_quote: 'bravo charlie',
        confidence: 'supported',
      },
      {
        id: 'c2',
        evidence_ids: ['ev-1', 'ev-2'],
        confidence: 'verified',
      },
    ],
  });
  if (!good.ok) throw new Error(`selftest good: ${JSON.stringify(good.errors)}`);

  const bad = checkClaimSupport(map, {
    claims: [{ id: 'c3', evidence_ids: ['ev-99'] }],
  });
  if (bad.ok) throw new Error('selftest bad: expected failure');

  const anchorFail = checkClaimSupport(map, {
    claims: [{ id: 'c4', evidence_ids: ['ev-1'], anchor_quote: 'not in text' }],
  });
  if (anchorFail.ok || !anchorFail.errors.some((e) => e.code === 'anchor_not_found')) {
    throw new Error('selftest anchor');
  }

  console.log('claim-support-check selftest ok');
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(`usage: claim-support-check.mjs <evidence.json> <claims.json>
       claim-support-check.mjs --selftest`);
    process.exit(0);
  }

  if (argv.includes('--selftest')) {
    selftest();
    process.exit(0);
  }

  const positional = argv.filter((a) => !a.startsWith('-'));
  if (positional.length < 2) {
    console.error('usage: claim-support-check.mjs <evidence.json> <claims.json> | --selftest');
    process.exit(2);
  }

  const evidencePath = resolve(positional[0]);
  const claimsPath = resolve(positional[1]);
  if (!existsSync(evidencePath) || !existsSync(claimsPath)) {
    console.error('evidence.json or claims.json not found');
    process.exit(2);
  }

  const evidenceMap = parseEvidenceStore(readFileSync(evidencePath, 'utf8'));
  const claimsDoc = parseClaimsDoc(readFileSync(claimsPath, 'utf8'));
  const result = checkClaimSupport(evidenceMap, claimsDoc);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

const __filename = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  main(process.argv.slice(2));
}