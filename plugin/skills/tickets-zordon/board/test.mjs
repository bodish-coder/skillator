import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(here, "index.html");

function loadBoardRuntime(hash = "") {
  const html = readFileSync(htmlPath, "utf8");
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2, "index.html must contain the app script block");
  const code = scripts[scripts.length - 1][1];

  const elements = new Map();
  const makeEl = () => ({
    textContent: "",
    innerHTML: "",
    value: "",
    checked: false,
    disabled: false,
    className: "",
    id: "",
    htmlFor: "",
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    querySelectorAll() { return []; },
    append() {},
    remove() {},
    focus() {},
    select() {},
  });
  const getEl = (sel) => {
    if (!elements.has(sel)) elements.set(sel, makeEl());
    return elements.get(sel);
  };

  const sandbox = {
    Intl,
    URLSearchParams,
    Set,
    Object,
    String,
    Boolean,
    parseInt,
    setTimeout,
    clearTimeout,
    localStorage: { getItem: () => null, setItem() {} },
    location: { hash, pathname: "/index.html" },
    history: { replaceState(_s, _t, url) { sandbox.lastUrl = url; } },
    addEventListener() {},
    window: {
      matchMedia: () => ({ matches: false, addEventListener() {} }),
    },
    document: {
      documentElement: { lang: "en", dataset: {}, classList: { toggle() {} } },
      body: { classList: { add() {}, remove() {} } },
      querySelector: (sel) => getEl(sel),
      querySelectorAll: () => [],
      getElementById: (id) => getEl("#" + id),
      createElement: () => makeEl(),
      addEventListener() {},
      createRange: () => ({ selectNodeContents() {} }),
    },
  };

  vm.runInNewContext(
    `${code}\n;globalThis.__board = { parse, tally, tallyLine, visible, grouped, setPlain, rowHTML, load, app, toHash };`,
    sandbox,
    { filename: "index.html" }
  );

  return { ...sandbox.__board, elements, getEl, sandbox };
}

test("source metadata is separate from the title", () => {
  const { parse } = loadBoardRuntime();
  const { tickets: [ticket] } = parse("- [ ] F199 - Report from CI [app: web] [src: test runner] [priority: P1] [severity: critical] [release: next] [depends-on: F198] [priority-rule: 2]");
  assert.equal(ticket.title, "Report from CI");
  assert.equal(ticket.tags.map(([name, value]) => `${name}=${value}`).join(","), "app=web,src=test runner,priority=P1,severity=critical,release=next,depends-on=F198,priority-rule=2");
});

test("documentation tickets have their own group and filter", () => {
  const { load, grouped, visible, app, toHash, sandbox } = loadBoardRuntime();
  assert.equal(load("- [ ] B1 - Fix error\n- [ ] D1 - Research result. [Notes](docs/research.md)", "fixture"), true);
  assert.deepEqual(Array.from(grouped(visible()), g => g.title), ["Bugs", "Documentation"]);
  toHash();
  assert.doesNotMatch(sandbox.lastUrl, /[#&]t=/);
  app.types.delete("D");
  assert.deepEqual(Array.from(visible(), t => t.id), ["B1"]);
  toHash();
  assert.match(sandbox.lastUrl, /t=B%2CF%2CA(?:&|$)/);
});

test("A204: parse preserves lowercase sub-ticket suffix and normalizes only prefix", () => {
  const { parse } = loadBoardRuntime();
  const input = [
    "## Bugs",
    "- [~] B2 — Parent",
    "  - [ ] B2a — Child sub-part",
    "- [ ] b2b — Lowercase prefix and suffix sub-part",
  ].join("\n");

  const { tickets, errs } = parse(input);
  assert.equal(errs.length, 0);
  assert.equal(tickets.length, 3);

  assert.deepEqual(
    {
      id: tickets[0].id,
      prefix: tickets[0].prefix,
      num: tickets[0].num,
      part: tickets[0].part,
      parent: tickets[0].parent,
      sub: tickets[0].sub,
    },
    { id: "B2", prefix: "B", num: 2, part: "", parent: null, sub: false }
  );

  assert.deepEqual(
    {
      id: tickets[1].id,
      prefix: tickets[1].prefix,
      num: tickets[1].num,
      part: tickets[1].part,
      parent: tickets[1].parent,
      sub: tickets[1].sub,
    },
    { id: "B2a", prefix: "B", num: 2, part: "a", parent: "B2", sub: true }
  );

  assert.deepEqual(
    {
      id: tickets[2].id,
      prefix: tickets[2].prefix,
      num: tickets[2].num,
      part: tickets[2].part,
      parent: tickets[2].parent,
      sub: tickets[2].sub,
    },
    { id: "B2b", prefix: "B", num: 2, part: "b", parent: "B2", sub: true }
  );
});

test("A204: B2a groups under Bugs in type mode, under state with parent in status mode, and copies canonical ID", () => {
  const { load, app, grouped, visible, getEl } = loadBoardRuntime();
  const input = [
    "## Bugs",
    "- [~] B2 — Parent bug",
    "  - [ ] B2a — Child sub-part",
  ].join("\n");

  app.view = "type";
  assert.equal(load(input, "fixture"), true);

  const typeGroups = grouped(visible());
  assert.deepEqual(
    Array.from(typeGroups, (g) => ({ title: g.title, ids: Array.from(g.items, (t) => t.id) })),
    [{ title: "Bugs", ids: ["B2", "B2a"] }]
  );
  const plainByType = getEl("#plain").textContent;
  assert.match(plainByType, /^Bugs\n  \[~\] B2 — Parent bug\n    \[ \] B2a — Child sub-part\n/m);
  assert.equal(plainByType.includes("B2A"), false);
  assert.equal(plainByType.includes("Unrecognised IDs"), false);

  app.view = "status";
  load(input, "fixture");
  const statusGroups = grouped(visible());
  assert.deepEqual(
    Array.from(statusGroups, (g) => ({ title: g.title, ids: Array.from(g.items, (t) => t.id) })),
    [
      { title: "Pending", ids: ["B2a"] },
      { title: "In-progress", ids: ["B2"] },
    ]
  );
  const plainByStatus = getEl("#plain").textContent;
  assert.match(plainByStatus, /^Pending\n  \[ \] B2a — Child sub-part \(B2\)\n\nIn-progress\n  \[~\] B2 — Parent bug\n/m);
  assert.match(getEl("#out").innerHTML, /\(B2\)/);
});

test("A204 / A180: historical aliases before dash and at end of title parse, group, and copy cleanly", () => {
  const { load, parse, app, grouped, visible, getEl } = loadBoardRuntime();
  const input = [
    "## Features",
    "- [%] F107 (was F97) — clone-odo: a clean-room app-cloning skill [owner: @sher] (testing: unit tests pass)",
    "  - [ ] F107a (was f97a) — sub-part with historical alias",
    "## Bugs",
    "- [!] B8 — Fix crash (was B7) (blocked: waiting on B2a)",
  ].join("\n");

  const parsed = parse(input);
  assert.equal(parsed.errs.length, 0);
  assert.equal(parsed.tickets.length, 3);

  assert.equal(parsed.tickets[0].id, "F107");
  assert.equal(parsed.tickets[0].prefix, "F");
  assert.equal(parsed.tickets[0].title, "(was F97) clone-odo: a clean-room app-cloning skill");
  assert.equal(parsed.tickets[0].why, "testing: unit tests pass");

  assert.equal(parsed.tickets[1].id, "F107a");
  assert.equal(parsed.tickets[1].prefix, "F");
  assert.equal(parsed.tickets[1].part, "a");
  assert.equal(parsed.tickets[1].parent, "F107");
  assert.equal(parsed.tickets[1].sub, true);
  assert.equal(parsed.tickets[1].title, "(was F97a) sub-part with historical alias");

  assert.equal(parsed.tickets[2].id, "B8");
  assert.equal(parsed.tickets[2].title, "Fix crash (was B7)");
  assert.equal(parsed.tickets[2].why, "blocked: waiting on B2a");

  app.view = "type";
  load(input, "fixture");
  assert.deepEqual(
    Array.from(grouped(visible()), (g) => ({ title: g.title, ids: Array.from(g.items, (t) => t.id) })),
    [
      { title: "Bugs", ids: ["B8"] },
      { title: "Features", ids: ["F107", "F107a"] },
    ]
  );
  const plainType = getEl("#plain").textContent;
  assert.ok(plainType.includes("  [%] F107 — (was F97) clone-odo: a clean-room app-cloning skill [owner: @sher] (testing: unit tests pass)"));
  assert.ok(plainType.includes("    [ ] F107a — (was F97a) sub-part with historical alias"));
  assert.ok(plainType.includes("  [!] B8 — Fix crash (was B7) (blocked: waiting on B2a)"));

  app.view = "status";
  load(input, "fixture");
  assert.deepEqual(
    Array.from(grouped(visible()), (g) => ({ title: g.title, ids: Array.from(g.items, (t) => t.id) })),
    [
      { title: "Pending", ids: ["F107a"] },
      { title: "Dev testing", ids: ["F107"] },
      { title: "Blocked", ids: ["B8"] },
    ]
  );
  const plainStatus = getEl("#plain").textContent;
  assert.ok(plainStatus.includes("  [ ] F107a — (was F97a) sub-part with historical alias (F107)"));
  assert.ok(plainStatus.includes("  [%] F107 — (was F97) clone-odo: a clean-room app-cloning skill [owner: @sher] (testing: unit tests pass)"));
});

test("F207: [^] live testing parses, counts as open, sits after testing", () => {
  const { parse, tally, tallyLine } = loadBoardRuntime();
  const { tickets, errs } = parse("## Features\n- [v] F43 — Checked\n- [^] F44 — In live test [live-tester: @asha]\n- [%] F40 — Built\n- [x] F42 — Done\n");
  assert.equal(errs.length, 0);
  assert.deepEqual(Array.from(tickets, t => t.st), ["%", "^", "%", "x"]);   // F218: a legacy [v] reads as [%]; a host array (the runtime lives in a vm context)
  const live = tickets.find(t => t.id === "F44");
  assert.equal(live.title, "In live test");
  assert.equal(live.tags.map(([k, v]) => `${k}=${v}`).join(","), "live-tester=@asha");
  const c = tally(tickets);
  assert.equal(c.live, 1);
  assert.equal(c.open, 3);
  assert.equal(tallyLine(c), "3 open (0 pending · 0 in-progress · 0 coded · 2 dev · 0 bench · 1 live · 0 blocked · 0 decide) · 0 deferred · 1 closed (1 done · 0 cancelled) · 4 total");
});

test("F262: [b] bench testing parses, counts as open bench, not dev and not live", () => {
  const { parse, tally, tallyLine } = loadBoardRuntime();
  const { tickets, errs } = parse("## Features\n- [b] F90 — On the rig [bench-tester: @ben]\n- [%] F40 — Built\n- [^] F44 — In live test\n- [x] F42 — Done\n");
  assert.equal(errs.length, 0);
  const bench = tickets.find(t => t.id === "F90");
  assert.equal(bench.st, "b");
  assert.equal(bench.title, "On the rig");
  assert.equal(bench.tags.map(([k, v]) => `${k}=${v}`).join(","), "bench-tester=@ben");
  const c = tally(tickets);
  assert.equal(c.bench, 1);
  assert.equal(c.dev, 1);
  assert.equal(c.live, 1);
  assert.equal(c.open, 3);
  assert.equal(tallyLine(c), "3 open (0 pending · 0 in-progress · 0 coded · 1 dev · 1 bench · 1 live · 0 blocked · 0 decide) · 0 deferred · 1 closed (1 done · 0 cancelled) · 4 total");
});

test("F216: [c] coded parses, counts as open, [decide-from:] is a tag", () => {
  const { parse, tally } = loadBoardRuntime();
  const { tickets, errs } = parse("## Features\n- [%] F40 — Built\n- [c] F45 — Coded thing [decide-from: ~]\n- [~] F41 — Going\n- [x] F42 — Done\n");
  assert.equal(errs.length, 0);
  assert.deepEqual(Array.from(tickets, t => t.st), ["%", "c", "~", "x"]);   // a host array: the runtime lives in a vm context
  const coded = tickets.find(t => t.id === "F45");
  assert.equal(coded.title, "Coded thing");
  assert.equal(coded.tags.map(([k, v]) => `${k}=${v}`).join(","), "decide-from=~");
  const c = tally(tickets);
  assert.equal(c.coded, 1);
  assert.equal(c.open, 3);
});

test("F216: an old saved s= with in-progress or testing but no coded still shows [c] rows", () => {
  const old = loadBoardRuntime("#s=pending,inprogress,testing");
  assert.ok(old.app.states.has("c"));
  assert.ok(old.app.states.has("~") && old.app.states.has("%") && old.app.states.has(" "));
  // a list with neither keeps its choice: no coded added
  assert.ok(!loadBoardRuntime("#s=pending,blocked").app.states.has("c"));
});

test("F216: an unversioned s= gains coded only; a hidden live stays hidden", () => {
  const old = loadBoardRuntime("#s=inprogress");
  for (const k of ["~", "c"]) assert.ok(old.app.states.has(k), k);
  assert.ok(!old.app.states.has("^"));
});

test("F216: an f=2 hash keeps a hidden coded hidden, and toHash -> fromHash round-trips it", () => {
  assert.ok(!loadBoardRuntime("#f=2&s=inprogress").app.states.has("c"));
  const b = loadBoardRuntime("#f=2&s=pending,inprogress,testing");
  b.toHash();
  assert.match(b.sandbox.lastUrl, /f=2/);
  const again = loadBoardRuntime(b.sandbox.lastUrl);
  assert.ok(!again.app.states.has("c"));
  assert.ok(again.app.states.has("~") && again.app.states.has("%"));
});
