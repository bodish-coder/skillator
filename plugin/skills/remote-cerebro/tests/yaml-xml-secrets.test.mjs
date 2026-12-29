// A297: secrets in YAML and XML forms, whole and split at each line and at each byte.
// All the secrets are fake; each has the word "hidden".
import test from "node:test";
import assert from "node:assert/strict";
import { safeLines } from "../hooks/cerebro-bridge.mjs";
import { blockFilter, redact } from "../hooks/cerebro-core.mjs";

const env = {};
/** What a desk or phone gets when the text comes in these parts. */
function stream(parts) {
  let out = "";
  const s = safeLines({ show: (t) => { out += redact(t, { env }); }, withhold() {} });
  for (const p of parts) s.feed(Buffer.from(p));
  s.end(); return out;
}
/** Each path that a text can take: name -> output. */
function paths(text) {
  const t = `${text}\n`, bytes = Buffer.from(t), lines = t.split(/(?<=\n)/), f = blockFilter();
  const out = { whole: redact(t, { env }), "one chunk": stream([t]), "each line": stream(lines), "each byte": stream([...bytes].map((b) => Buffer.from([b]))) };
  out["one event for each line"] = lines.map((l) => redact(f(l), { env })).join("");
  for (let i = 1; i < bytes.length; i++) out[`cut at byte ${i}`] = stream([bytes.subarray(0, i), bytes.subarray(i)]);
  return out;
}

const PRIVATE = "PRIVATE KEY"; // joined at run time, so that a secret scanner does not see a key here
const WORDS = "hidden ".repeat(200);
const SECRETS = {
  "a long quoted value on the next line": `api_key =\n"${WORDS}"`,
  "a long quoted value on the next line, short first word": `password:\n  'a ${WORDS}'`,
  "name at the end of a YAML block, then a long quoted value": `password: |\n  run --password\nhidden-value api_key =\n"${WORDS}"`,
  // A name without a value on its line, then a line with a secret of its own.
  "name, then a PEM key": `private_key:\n-----BEGIN RSA ${PRIVATE}-----\nhiddenAA\nhiddenBB\n-----END RSA ${PRIVATE}-----`,
  "name, then a base64 key": "client_private_key:\n  LS0tLS1CRUdJTiBh\n  hiddenDDDD\n  hiddenEE==",
  "name, then an XML element": "password:\n<password>\n  hidden one\n</password>",
  "name, then a YAML block": "password:\nprivate_key: |\n  hidden1\n  hidden two",
  "name, then a second name": "PASSWORD=\nAPI_KEY='hidden value'",
  "name, then a second name, YAML": 'password:\napi_key: "hidden value"',
  "name, then a JSON name": "password:\n\"api_key\": 'hidden value'",
  "name, then Basic": "TOKEN=\nAuthorization: Basic hiddenhidden",
  "name, then a flag": "token:\n--password hidden12",
  "name, then a flag, lone CR": "token:\r--password hidden12\r",
  "name, then a JSON name, lone CR": "password:\r\"api_key\": 'hidden value'\r",
  "name, then a second name and a space": "password:\napi_key: hidden-value",
  "a value that looks like a name with =": "SECRET=\nMyPassword1hidden=\nend",
  "a value that looks like a name with :": "password:\nhidden_token: hello",
  "base64 key whose last line looks like a name": "LS0tLS1CRUdJTiBhidden\nhiddentoken=\nthe end",
  "base64 key, then a long name and a GitHub key": `LS0tLS1CRUdJTiBhidden\nhiddenEE==\nMYLONGVARIABLENAMEXXXXXX=ghp_${"hidden".repeat(7)}`,
  "base64 key, then a path and a Stripe key": `LS0tLS1CRUdJTiBhidden\nhiddenEE==\nhome/user/projects/apps/sk_live_${"hidden".repeat(4)}`,
  "base64 key after Bearer": "Authorization: Bearer LS0tLS1CRUdJTiBhidden\nhiddenEE\nhiddenE==",
  "YAML tag, then a flag": "token: !!str --password hidden12\npassword: &a --password hidden12\npassword: --password hidden12",
  "URL password after a long word": `${"a".repeat(70)}://u:hidden@host/x`,
  "link below a quoted YAML token": "'token': # c\n  https://hooks.example/hidden",
  "link below a JSON token": '{"token":\n"https://hooks.example/hidden"}',
  "a second YAML key in the value": "password: # c\n  hidden one\n  password: # a\n# b\n    hidden two",
  "three names": "PASSWORD=\nAPI_KEY=\nTOKEN=\nhidden-value",
  "name at the end of a YAML block, then a second name": "password: |\n  run --password\nAPI_KEY=\nhidden-value",
  "name at the end of a YAML block": "password: !!str\n  hidden one\n  run --password\nhidden-value",
  "block that ends on the line where a block in it ends": "password: |\n  hidden key is LS0tLS1CRUdJTiBh\nhiddenAAAA==. Done",
  "block that ends where an element in it ends": "password: |\n  hidden <api_key>hidden\nhidden two</api_key>",
  "base64 key, then a diff": '+LS0tLS1CRUdJTiBPhidden\n+hiddenEE==\n+PASSWORD="hidden value"',
  "base64 key, then a path and a name": 'LS0tLS1CRUdJTiBhidden\nhiddenEE==\na/PASSWORD="hidden value"',
  "base64 key, then a JWT": "LS0tLS1CRUdJTiBhidden\nhiddenEE==\neyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.hidden1.hidden2",
  "base64 key, then Bearer": "LS0tLS1CRUdJTiBhidden\nhiddenEE==\nBearer hidden-abc-def",
  "base64 key, then a Google key": `LS0tLS1CRUdJTiBhidden\nhiddenEE==\nAIza${"hidden".repeat(5)}_hidden`,
  "YAML comment, value on the next line": "password: # prod\n  hidden-value",
  "YAML comment, two words and two lines": "password: # prod\n  hidden one\n  hidden two",
  "YAML comment on its own line": "password:\n  # prod\n\n  hidden one",
  "YAML comment with a smaller indent": "db:\n  password: # a\n# b\n    hidden one",
  "YAML comment, quoted value": 'password: # prod\n  "hidden: one"',
  "YAML comment, list": "passwords: # prod\n  - hidden one\n  - hidden two",
  "YAML comment, link below password": "password: # prod\n  https://hidden.example/x",
  "YAML block with a comment": "password: | # prod\n  hidden one\n  hidden two",
  "YAML tag": "password: !!str hidden-value",
  "YAML tag, quoted value": 'password: !!str "hidden value"',
  "YAML tag and anchor": "password: !!str &a hidden-value",
  "YAML tag, value on the next line": "password: !!str\n  hidden one",
  "YAML tag, block": "password: !!binary |\n  hidden one\n  hidden two",
  "YAML value that looks like a tag": "password: !hidden99 x",
  "YAML quoted key, block": '"password": |\n  hidden one\n  hidden two',
  "YAML single-quoted key, block": "db:\n  - 'api_key': >-\n      hidden one\n\n      hidden two",
  "YAML quoted key, comment": '"password": # prod\n  hidden one',
  "YAML comment with a line separator": "password: # a\u2028b\n  hidden one",
  "YAML lone CR": "password: # prod\r  hidden one\r  hidden two\r",
  "YAML CRLF": "password: # prod\r\n  hidden one\r\n  hidden two",
  "link below password": "webhook_secret:\n  https://hooks.example/hidden/x",
  "base64 key, indented": "tls.key: |\n    LS0tLS1CRUdJTiBhidden\n    hiddenDDDD\n    hiddenEE==",
  "base64 key, then a secret": "k: |\n  LS0tLS1CRUdJTiBhidden\n  hiddenEE==\npassword: hidden-value",
  "link below a name with =": "webhook_secret=\n  https://hooks.example/hidden/x",
  "link below api_key": "api_key:\n  https://hooks.example/hidden/x",
  "link below access_key": "access_key:\nhttps://hooks.example/hidden/x",
  "link below credential": "credential:\nhttps://hooks.example/hidden/x",
  "link below github_token": "github_token: # c\n  https://hooks.example/hidden/x",
  "link below a flag": "run --api-key\nhttps://hooks.example/hidden/x",
  "link below a JSON name": '{"webhook_secret":\n  "https://hooks.example/hidden/x"}',
  "link below an env name": "API_TOKEN=\nhttps://hooks.example/hidden/x",
  "a value below a comment that ends with a name": "api_token: # c\n# Authorization: Bearer\nhidden-value12",
  "a value below a comment that ends with a key": "password: # c\n# api_key:\nhidden-value",
  "YAML comment without a space": "password:\n  #production\n  hidden one",
  "YAML tag below the key": "password:\n  !!str\n  hidden one",
  "YAML anchor and block below the key": "password:\n  &a |\n  hidden one\n  hidden two",
  "YAML list at the indent of its key": "passwords: # c\n- hidden one\n- hidden two",
  "YAML tag, then a second name": "password: !ref api_key: hidden77",
  "long name": `secret${"x".repeat(300)}=hidden77`,
  "base64 key at the end of a sentence": "key is LS0tLS1CRUdJTiBh\nhiddenAAAA==. Done",
  "base64 key without padding, then a sentence": "key is LS0tLS1CRUdJTiBh\nhiddenAAAA. Done",
  "XML attribute with a slash at its end": "<password url=http://x/>hidden</password>",
  "XML private key and access key": "<access_key>hidden</access_key> <private-key><v>hidden</v></private-key>",
  "XML text before a child": "<password>hidden<b>hidden</b>hidden</password>",
  "XML text before a child, over lines": "<password>\nhidden<b>x</b>hidden\n</password>",
  "XML child without indent, text on its line": "<password>\n<value>hidden\n</value>\n</password>",
  "XML child alone on its line, same indent": "<password>\n<value>\nhidden\n</value>\n</password>",
  "XML child alone on its line, smaller indent": "  <password>\n<value>\nhidden\n</value>\n  </password>",
  "XML child alone on its line, after a sentence": "Here it is: <password>\n<value>\nhidden\n</value>\n</password>",
  "XML child, usage in an attribute": '<key usage="sign"><privateKey>\n  <value>\n    hidden\n  </value>\n</privateKey></key>',
  "XML child, usage in the text before": "disk usage 5%, <password>\n  <value>\nhidden\n</value></password>",
  "XML child with its text, below a usage line": "usage: login <password>\n<value>hidden\n</value></password>",
  "XML closing tag over lines": "<password>hidden</password\n>",
  "XML CDATA": "<password><![CDATA[hidden-value]]></password>",
  "XML CDATA with tags": "<password><![CDATA[hidden</password><b>hidden]]>hidden</password>",
  "XML CDATA over lines": "<password>\n  <![CDATA[\nhidden <one>\n\nhidden two\n]]>\n</password>",
  "XML CDATA after text": "note: <password>hidden<![CDATA[hidden\nhidden]]></password>",
  "XML comment": "<password><!-- old:\n<a>hidden --> hidden </password>",
  "XML child": "<password><value>hidden-value</value></password>",
  "XML children over lines": "<cfg>\n  <password>\n    <value>\n      hidden one\n    </value>\n    <value>hidden two</value>\n  </password>\n</cfg>",
  "XML children without indent": '<password>\n<value a="1">hidden</value>\n<value>hidden</value>\n</password >',
  "XML child after a sentence": "note: <password><value>hidden\n</value>hidden</password>",
  "XML attribute with a tag in quotes": "<password hint='<x>' b=\"it's\">hidden</password>",
  "XML tag over lines, child": '<password\n  type="x"><value>hidden</value>\n  <b>hidden</b></password>',
};
// A name below a base64 key looks like one more base64 line, and its value must not show for that.
for (const [key, i] of [["flat", ""], ["indented", "  "]]) for (const [end, l] of [["==", "hiddenEE=="], ["=", "hiddenE="], ["no padding", "hiddenEE"]]) {
  for (const s of ['PASSWORD="hidden-value"', "PASSWORD='hidden value'", "PASSWORD=$hidden", "PASSWORD=ab$hidden", 'password: "hidden value"',
    "PASSWORD=\nhidden_value", 'PASSWORD=\n"hidden value"', 'productionSecretAccessKeys_a="hidden value"']) {
    SECRETS[`base64 key (${key}, ${end}), then ${s}`] = `${i}LS0tLS1CRUdJTiBhidden\n${i}${l}\n${s}`;
  }
}
for (const [name, s] of Object.entries(SECRETS)) {
  test(`A297: hidden: ${name}`, () => {
    for (const [p, out] of Object.entries(paths(`before: 1\n${s}\n<x>after</x>`))) {
      assert.ok(!out.includes("hidden"), `${p}: ${JSON.stringify(out)}`);
      assert.ok(out.includes("before: 1\n") && out.includes("after</x>"), `${p}: normal text is lost: ${JSON.stringify(out)}`);
    }
  });
}

// Normal output of a host, most of it from the other tests. It must not change.
const NORMAL = [
  "plain text, nothing secret", "see https://example.com/docs and user@example.com", "basic usage: npm test",
  "https://registry.npmjs.org:443/@scope/pkg", "error: not signed in", "price 10 €", "{ json-ish }", "a <b>x</b>", "Vec<Token> and <T>",
  "db:\n  host: db1 # main\n  port: !!int 5432\n  text: |\n    one\n    two",
  "Open this page to get a token:\n  https://example.com/device",
  "token:\n  https://example.com/device?user_code=ABCD-EFGH",
  "token: # sign in\n  https://example.com/device",
  "usage: login <token> <file>\n  <file>   the path\n  -h       help",
  "usage: login [<token>|<file>] <dir>", "  <token> <file>  copy the file",
  "credentials: # who\n  user: bob\n  host: db1", "password:\n# Next part\nnormal text", "<token /> <b>x</b>\n<c>y</c>",
];
test("A297: normal output is not changed", () => {
  const text = (x) => x.replace(/\n+/g, "\n"); // the bridge does not show a chunk that is only a blank line
  for (const s of [...NORMAL, NORMAL.join("\n\n")]) for (const [p, out] of Object.entries(paths(s))) assert.equal(text(out), text(`${s}\n`), p);
});
test("A297: usage text with <token> at the end of a line, or with its own help, shows the lines after it", () => {
  for (const s of ["Arguments:\n  <TOKEN>\n          The token to use\n\n  <FILE>\n          The path\nOptions: -h",
    "  <token>  The token to use\n  <file>   The path\nOptions: -h", "usage: login <token>\n             <file>\nOptions: -h"]) {
    assert.equal(redact(s), s);
    for (const [p, out] of Object.entries(paths(s))) assert.match(out, /<file>[^]*Options: -h/i, `${p}: ${out}`);
  }
});

test("A297: a <token> does not take the closing tag of a later one", () => {
  for (const s of ["usage: login <token> <file>\nshown 1\n<token>hidden</token>", "<token>\n<file>\nshown 1\n<token>hidden</token>"]) {
    // Line by line, the second one looks the same as an element with a child.
    for (const [p, out] of Object.entries(s[0] === "u" ? paths(s) : { whole: redact(s) })) assert.ok(out.includes("<file>\nshown 1\n") && !out.includes("hidden"), `${p}: ${out}`);
  }
});
test("A297: code with a tag or a type that has a secret name shows the lines after it", () => {
  for (const s of ["<Foo>\n  <PasswordInput value={pw}/>\n  <Button>Go</Button>\n</Foo>\nend", "<Foo>\n  <PasswordInput disabled/>\n  <Button>Go</Button>\nend",
    "<Foo>\n  <PasswordInput\n    value={pw}\n    onChange={(e) => set(e)}\n  />\n  <Button>Go</Button>\nend",
    "const [t] = useState<Token | null>(null);\nconst x = 1;\nreturn <Button>Go</Button>;\nend", "f(): Promise<Token>\n<Button>Go</Button>\nend"]) {
    for (const [p, out] of Object.entries(paths(s))) assert.match(out, /<Button>Go<\/Button>[^]*end/, `${p}: ${out}`);
  }
});
test("A297: a known secret with spaces, on the line after a name, stays hidden", () => {
  const ctx = { env: { MY_PASSWORD: "correct horse hidden" } }, text = "password:\ncorrect horse hidden\nend\n"; let out = "";
  const s = safeLines({ ctx, show: (t) => { out += redact(t, ctx); }, withhold() {} }); s.feed(Buffer.from(text));
  for (const o of [out, redact(text, ctx)]) assert.ok(!/horse|hidden/.test(o) && o.includes("end"), o);
});
test("A297: a line of a known secret stays whole after a YAML block that ends with a flag", () => {
  const ctx = { env: { PEMKEY_SECRET: "alpha beta one\ngamma delta two" } };
  assert.doesNotMatch(redact("password: |\n  x --password\nalpha beta one\nend", ctx), /alpha|beta/);
});
test("A297: a lone CR in one event does not end a YAML block", () => {
  const f = blockFilter(), out = ["password: |\r  hidden one", "  hidden two", "end"].map((l) => redact(f(l))).join("\n");
  assert.ok(!out.includes("hidden") && out.includes("end"), out);
});
test("A297: an element that opens where a withheld block takes over from another stays hidden", () => {
  const out = redact(stream('usage: login <token>\n"password": |\n  hidden one\n  <password>\n<value>\nhidden\n</value>\n  </password>\nend\n'.split(/(?<=\n)/)));
  assert.ok(!out.includes("hidden") && out.includes("end"), out);
});
test("A297: a long secret in a child element stays hidden after the limit for usage text", () => {
  for (const [a, b] of [["<password>\n  <value>\n", "  </value>\n</password>"], ["note: <password><value>\n", "</value></password>"], ["<password>\n<value>\n", "</value>\n</password>"], ["usage: <password><![CDATA[\n", "]]></password>"]]) {
    const s = `${a}${`${"QUJD".repeat(19)}\n`.repeat(70)}hidden\n${b}\nend\n`;
    for (const out of [redact(s), stream([s]), stream(s.split(/(?<=\n)/))]) assert.ok(!/hidden|QUJD/.test(out) && out.includes("end"), out.slice(0, 300));
  }
});
test("A297: text that is withheld by mistake leaves a notice and has a limit", () => {
  for (const s of ["password: # c\n  # see <token>\n  user: bob\n", "Arguments:\n  <TOKEN>\n  <FILE>\n"]) {
    const f = blockFilter(); let out = s.split(/(?<=\n)/).map((l) => f(l)).join(""), n = 0;
    assert.match(out, /until its end\]/);
    while (!out.includes("normal")) { out += f("a normal line\n"); n++; }
    assert.ok(n * 14 < 70000, `${n} lines`);
  }
});

test("A297: long text does not block the bridge", () => {
  const units = ["a.", "x ", "token", "token ", "<token ", "<token>", "<token> ", "<tokentoken", "</token>", "<token '", "secret.", "token=x ", "token: !a api_key: ", "<token>x<b>", "<token> <b> ", "</token ", "- ", "<token '' ", "<token><a><![CDATA[</token>]]>", "<token><![CDATA[", "password: # ",
    "password: !!str ", "token: !a ", "token: \n", "  password: # c\n", "password:\n# c\n", "LS0tLS1CRUdJTiBh\n    ", "://a:", "a://b:c", " ", "\t#"];
  for (const size of [65536, 1048576]) for (const u of units) {
    const s = u.repeat(size / u.length), l = `${s.replace(/\n/g, " ")}\n`, f = blockFilter(), t0 = performance.now();
    redact(s); f(l); f(l);
    assert.ok(performance.now() - t0 < 10000, `${JSON.stringify(u)} ${size}: ${performance.now() - t0} ms`); // quadratic = minutes
  }
  const t0 = performance.now(); redact(`LS0tLS1CRUdJTiBh\n${"token=".repeat(170000)}\nabc`);
  assert.ok(performance.now() - t0 < 5000, `names after a base64 key: ${performance.now() - t0} ms`);
});

test("A297: a line that almost matches does not take exponential time", () => {
  const starts = ["password: ", '"password": ', "password: !a", "  !a", "  - ", "<token ", "<password>", "<token a='", "LS0tLS1CRUdJTi", "token:", ""];
  const pumps = [" #", " !a", " &a", " |", " >", " - ", "- ", " ", "\t", "#", "a: ", "' ", "\"", "=/", "a.", "\u2028", "\r", "<a ", "a\n"];
  for (const a of starts) for (const p of pumps) for (const end of ["\u2028x", "\u2029x", "\rx", "x"]) for (const before of ["", "password:\n"]) {
    const s = `${before}${a}${p.repeat(2000)}${end}`, f = blockFilter(), t0 = performance.now();
    redact(s); for (const l of s.split(/(?<=\n)/)) f(l);
    assert.ok(performance.now() - t0 < 3000, JSON.stringify([before, a, p, end]));
  }
});
