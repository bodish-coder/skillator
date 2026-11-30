// F216: the drawn flow (docs/status-flow.json) and ticket-meta's allowed moves are the same set,
// and the sh and ps1 ports print the same table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const flow = JSON.parse(readFileSync(join(repo, 'docs', 'status-flow.json'), 'utf8'));

const rowsOf = out => out.replace(/\r/g, '').split('\n').filter(Boolean);
const sh = () => {
  const r = spawnSync('sh', [join(here, 'ticket-meta.sh'), 'flow'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return rowsOf(r.stdout);
};
const ps = () => {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(here, 'ticket-meta.ps1'), 'flow'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return rowsOf(r.stdout);
};
const moves = rows => new Set(rows.map(l => l.split('\t')).filter(c => c[1] !== c[2]).map(c => `${c[1]} -> ${c[2]}`));

// The drawing's status-to-status moves; a step node (kind "step") is walked through, a self-loop dropped.
function drawn(f) {
  const box = new Map(f.nodes.filter(n => n.kind === 'status').map(n => [n.id, n.box]));
  const reach = (id, seen = new Set()) => {
    if (box.has(id)) return [box.get(id)];
    if (seen.has(id)) return [];
    seen.add(id);
    return f.edges.filter(e => e.from === id).flatMap(e => reach(e.to, seen));
  };
  const set = new Set();
  for (const e of f.edges) {
    if (!box.has(e.from)) continue;
    for (const to of reach(e.to)) if (to !== box.get(e.from)) set.add(`${box.get(e.from)} -> ${to}`);
  }
  return set;
}

test('F216: status-flow.json carries the drawn edges', () => {
  assert.ok(Array.isArray(flow.edges) && flow.edges.length > 0, 'docs/status-flow.json has no edges');
  assert.equal(flow.nodes.length, 12);   // F218: no [v] verified node
});

// 36 status rows (DESIGN section 1; F218: verify also on a verified [%], no [v] rows) + 9 assign rows (owner ruling Q2: the box is kept, [-] reopens to [ ];
// O6: no assign row from [x]) + defer and status deferred from [~] (owner ruling O2) + status blocked from [~] (block draws it).
test('F216: ticket-meta.sh flow prints 48 rows, key TAB [from] TAB [to]', () => {
  const rows = sh();
  assert.equal(rows.length, 48);
  for (const l of rows) assert.match(l, /^[a-z]+( [a-z]+)?( --no-live)?\t\[.\]\t\[.\]$/);
  assert.equal(rows[0], 'start\t[ ]\t[~]');
  assert.equal(rows[1], 'coded\t[~]\t[c]');
  assert.ok(!rows.some(l => l.startsWith('assign\t[x]')), 'no done -> pending reopen (O6)');
  assert.ok(rows.includes('assign\t[-]\t[ ]') && rows.includes('assign\t[~]\t[~]'), 'assign rows (Q2)');
  assert.ok(rows.includes('defer\t[~]\t[>]') && rows.includes('status deferred\t[~]\t[>]'), 'defer from [~] (O2)');
  assert.ok(rows.includes('status blocked\t[~]\t[!]'), 'status blocked from [~], as block');
  assert.equal(rows[47], 'hand cancel\t[ ]\t[-]');
  assert.ok(!rows.some(l => l.includes('[v]')), 'F218: no [v] row');
});

test('F216: every move ticket-meta allows is drawn, and every drawn move is allowed', () => {
  assert.deepEqual([...moves(sh())].sort(), [...drawn(flow)].sort());
});

test('F216: ticket-meta.ps1 flow prints the same table', { skip: process.platform !== 'win32' }, () => {
  assert.deepEqual(ps(), sh());
});

// O5: the flow editor the owner looks at draws exactly the flow file's arrows and nodes (its built-in DEFAULT).
test('F216: docs/status-flow-editor.html draws the same flow as status-flow.json', () => {
  const html = readFileSync(join(repo, 'docs', 'status-flow-editor.html'), 'utf8');
  const m = html.match(/^const DEFAULT = (\{[\s\S]*?\n\});$/m);
  assert.ok(m, 'no DEFAULT in the editor');
  const def = new Function(`return (${m[1]});`)();
  const key = e => JSON.stringify([e.from, e.to, e.label, e.who, e.by, e.exists]);
  assert.deepEqual(def.edges.map(key), flow.edges.map(key));
  assert.deepEqual(def.nodes, flow.nodes);
});
