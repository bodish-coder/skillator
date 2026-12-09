// F216: the drawn flow (docs/status-flow.json) and ticket-meta's allowed moves are the same set,
// and the sh and ps1 ports print the same table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  assert.equal(flow.nodes.length, 13);   // F262: bench node; F218: no [v] verified node
});

// 36 status rows (DESIGN section 1; F218: verify also on a verified [%], no [v] rows) + 9 assign rows (owner ruling Q2: the box is kept, [-] reopens to [ ];
// O6: no assign row from [x]) + defer and status deferred from [~] (owner ruling O2) + status blocked from [~] (block draws it).
test('F216: ticket-meta.sh flow prints 54 rows, key TAB [from] TAB [to]', () => {
  const rows = sh();
  assert.equal(rows.length, 54);
  for (const l of rows) assert.match(l, /^[a-z]+( [a-z]+)?( --no-live)?\t\[.\]\t\[.\]$/);
  assert.equal(rows[0], 'start\t[ ]\t[~]');
  assert.equal(rows[1], 'coded\t[~]\t[c]');
  assert.ok(!rows.some(l => l.startsWith('assign\t[x]')), 'no done -> pending reopen (O6)');
  assert.ok(rows.includes('assign\t[-]\t[ ]') && rows.includes('assign\t[~]\t[~]'), 'assign rows (Q2)');
  assert.ok(rows.includes('defer\t[~]\t[>]') && rows.includes('status deferred\t[~]\t[>]'), 'defer from [~] (O2)');
  assert.ok(rows.includes('status blocked\t[~]\t[!]'), 'status blocked from [~], as block');
  assert.equal(rows[53], 'hand cancel\t[ ]\t[-]');
  assert.ok(!rows.some(l => l.includes('[v]')), 'F218: no [v] row');
});

test('F216: every move ticket-meta allows is drawn, and every drawn move is allowed', () => {
  assert.deepEqual([...moves(sh())].sort(), [...drawn(flow)].sort());
});

test('F216: ticket-meta.ps1 flow prints the same table', { skip: process.platform !== 'win32' }, () => {
  assert.deepEqual(ps(), sh());
});

const ports = [['sh', 'sh', []]];
if (process.platform === 'win32') ports.push(['ps1', 'powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File']]);

for (const [port, command, args] of ports) {
  test(`documentation tickets use their own completion path (${port})`, t => {
    const cwd = mkdtempSync(join(tmpdir(), 'ticket-documentation-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const init = spawnSync('git', ['init', '-q'], { cwd, encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr);
    const board = join(cwd, 'TICKETS.md');
    writeFileSync(board, '- [ ] F1 - Implement the design [src: D1]\n- [ ] D1 - Research links [Notes](docs/research.md)\n- [~] D2 - Determine what is owed\n');
    writeFileSync(join(cwd, 'TICKETS-archive.md'), '- [x] D8 - Old findings\n');
    const run = (script, ...cli) => spawnSync(command, [...args, script, ...cli], {
      cwd, encoding: 'utf8', env: {
        ...process.env, TEAMS_STATUS_POSTS: 'off', PENDING_SESSIONS_DIR: join(cwd, 'no-sessions'),
        PENDING_DF_CMD: 'echo disabled', PENDING_MEM_CMD: 'echo 0',
      },
    });
    const allocator = join(repo, 'plugin', 'practice', 'scripts', `next-id.${port}`);
    const reservation = run(allocator, 'D');
    assert.equal(reservation.status, 0, reservation.stderr);
    assert.equal(reservation.stdout.trim(), '9');

    const pending = run(join(here, `pending.${port}`), '--kv');
    assert.equal(pending.status, 0, pending.stderr);
    assert.match(pending.stdout, /TICKET= \|D1\|/);
    assert.match(pending.stdout, /TICKET=~\|D2\|/);
    assert.doesNotMatch(pending.stdout, /OWED=D2/);

    const meta = (...cli) => run(join(here, `ticket-meta.${port}`), ...cli);
    const stage = spawnSync('git', ['add', 'TICKETS.md', 'TICKETS-archive.md'], { cwd, encoding: 'utf8' });
    assert.equal(stage.status, 0, stage.stderr);
    const commit = spawnSync('git', ['-c', 'user.name=Documentation Test', '-c', 'user.email=docs@example.test', 'commit', '-qm', 'Record D2 findings'], { cwd, encoding: 'utf8' });
    assert.equal(commit.status, 0, commit.stderr);
    const reconcile = meta('reconcile', 'D2');
    assert.equal(reconcile.status, 0, reconcile.stderr);
    assert.doesNotMatch(reconcile.stdout, /D2/);

    const picks = meta('pick');
    assert.equal(picks.status, 0, picks.stderr);
    assert.match(picks.stdout, /pick F1/);
    assert.doesNotMatch(picks.stdout, /(?:pick|skip) D\d/);
    assert.match(meta('pick', 'D2').stdout, /skip D2 documentation/);
    for (const cli of [['coded', 'D2'], ['verify', 'D2', 'pass', 'fixtures'], ['testing', 'D2', 'browser'], ['tested', 'D2', 'pass']]) {
      const refused = meta(...cli);
      assert.notEqual(refused.status, 0, refused.stdout);
      assert.match(`${refused.stdout}${refused.stderr}`, /D2 is a documentation ticket/);
    }
    assert.notEqual(meta('done', 'D2', '--no-live', 'not-possible').status, 0);
    const empty = meta('done', 'D2');
    assert.notEqual(empty.status, 0);
    assert.match(`${empty.stdout}${empty.stderr}`, /record findings or a linked document/i);
    const missing = meta('done', 'D1', 'Documented in docs/research.md');
    assert.notEqual(missing.status, 0);
    assert.match(`${missing.stdout}${missing.stderr}`, /linked document could not be found/i);
    mkdirSync(join(cwd, 'docs'));
    const outside = mkdtempSync(join(tmpdir(), 'skillator-doc-outside-'));
    t.after(() => rmSync(outside, { recursive: true, force: true }));
    writeFileSync(join(outside, 'research.md'), '# Other workspace\n');
    const linked = join(cwd, 'docs/research.md');
    symlinkSync(join(outside, 'research.md'), linked);
    const escaped = meta('done', 'D1', 'Documented in docs/research.md');
    assert.notEqual(escaped.status, 0);
    assert.match(`${escaped.stdout}${escaped.stderr}`, /outside this workspace/);
    rmSync(linked);
    writeFileSync(join(cwd, 'docs/research.md'), '# Findings\n');
    for (const [id, evidence] of [['D1', 'Documented in docs/research.md'], ['D2', 'Findings recorded']]) {
      const closed = meta('done', id, evidence);
      assert.equal(closed.status, 0, `${closed.stdout}${closed.stderr}`);
    }
    const saved = readFileSync(board, 'utf8');
    assert.match(saved, /- \[x\] D1 - Research links \[Notes\]\(docs\/research\.md\).*Documented in docs\/research\.md/);
    assert.match(saved, /- \[x\] D2 - Determine what is owed.*Findings recorded/);
    assert.match(saved, /- \[ \] F1 - Implement the design \[src: D1\]/);
  });
}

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
