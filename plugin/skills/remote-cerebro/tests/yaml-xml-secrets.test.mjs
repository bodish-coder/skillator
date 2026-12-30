// A297, A301: secrets in YAML and XML forms and in rarer ones, whole and split at each line and at each byte.
// All the secrets are fake; each has the word "hidden".
import test from "node:test";
import assert from "node:assert/strict";
import { safeLines, Session } from "../hooks/cerebro-bridge.mjs";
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
const E = "\x1b[", B64 = "LS0tLS1CRUdJTiBhidden";
const RARE = {
  "YAML block in a diff, added": "+password: |\n+  hidden one\n+\n+  hidden two",
  "YAML block in a diff, changed": "   db:\n     password: |\n-      hidden one\n+      hidden two\n   x: 1",
  "YAML block in a diff, removed": "-password: |\n-  hidden one",
  "YAML block in comments": "# password: |\n#   hidden one\n#\n#   hidden two",
  "YAML block in // comments": "  // password: >-\n  //   hidden one",
  "YAML block in a quoted mail": "> password: |\n>   hidden one",
  "YAML block, key with a space": '"db password": |\n  hidden one\n  hidden two',
  "YAML block with |-, key with a space": "db password: |-\n  hidden one\n  hidden two",
  "YAML block, key with a slash": "x:\n  db/password: |\n    hidden one\n    hidden two",
  "YAML block after a log prefix": "[info] password: |\n  hidden one\n  hidden two",
  "YAML comment after a log prefix": "[info] password: # c\n  hidden one",
  "YAML block with a time on each line": "2026-12-29T00:00:01Z password: |\n2026-12-29T00:00:02Z   hidden one\n2026-12-29T00:00:03Z   hidden two",
  "YAML block after a BOM": "\ufeffpassword: |\n  hidden one",
  "YAML block with colour codes": `${E}32mpassword${E}0m:${E}33m |${E}0m\n${E}33m  hidden one${E}0m\n  hidden two`,
  "YAML comment after a no-break space": "password:\u00a0# c\n  hidden one",
  "YAML verbatim tag": "password: !<tag:yaml.org,2002:str> hidden1",
  "YAML verbatim tag, quoted value": 'password: !<tag:yaml.org,2002:str> "hidden one"',
  "YAML verbatim tag, block": "password: !<tag:yaml.org,2002:str> |\n  hidden one",
  "value and a YAML key on its line": "Authorization: Bearer\nhidden-value password: !!binary |\n  hidden one",
  "base64 key with \\n": `{"k":"${B64}\\nhiddenEE\\nhiddenE==\\n"}`,
  "base64 key with \\r\\n": `k=${B64}\\r\\nhiddenEE\\r\\nhiddenE== `,
  "base64 key with \\\\n": `"${B64}\\\\nhiddenEE\\\\nhiddenE=="`,
  "base64 key with \\n, then a name": `k: "${B64}\\nhiddenE==\\nPASSWORD=\\"hidden value\\""\nPASSWORD="hidden value"`,
  "value with the other quote": `password = "it's hidden one"\ntoken: 'say "hidden" hidden'`,
  "value with the other quote, next line": `password:\n  "it's hidden one"`,
  "value with an escaped quote": '{"password": "a\\"b hidden one"}',
  "value that opens a quote, then a second name": `password="a' token="hidden value"`,
  "value that ends with a backslash, then a second name": "password='C:\\hidden\\' token='hidden value'",
  "JSON in a string": '"{\\"password\\":\\"hidden value\\",\\"api_key\\": \\"hidden1\\"}"',
  "JSON in a string, short first value": '{\\"password\\":\\"a\\",\\"token\\":\\"hidden value\\"}',
  "URL password with @": "https://bob:p@hidden@host/x https://bob:hidden@hidden@hidden@host/x",
  "URL password without a user": "redis://:hidden@host:6379/0",
  "JWT after other text": "a-eyJhidden.hidden1.hidden2",
  "XML attribute with >, child": '<password hint="a > b">\n  <value>\n    hidden\n  </value>\n</password>',
  "XML attribute with >, tag over lines": '<password\n  hint="a > b"\n  x="1">\n  <value>\n    hidden\n  </value>\n</password>',
  "XML attribute with ->": "<password note='x->y'><value>\nhidden\n</value></password>",
  "XML attribute with a quote that stays open": '<password a="x>hidden</password>',
  "XML processing instruction": "<password><?pi x?>\nhidden\n</password>",
  "XML processing instruction on a later line": "<password>\n  <?pi x?>\nhidden\n</password>",
  "XML child after a colour code": `${E}1m<password>${E}0m\n  <value>\nhidden\n</value></password>`,
  "flag with a quoted value": "run --password \"hidden 22 hidden\" x\nrun --api-key\n'hidden value'",
  "Basic credentials in a JSON header": '{"Authorization": "Basic aGlkhidden"}',
  "a third block in two others": "# password: |\n#   hidden one password: |\n  hidden <api_key>hidden\nhidden</api_key>",
  "a third YAML key in the value": "# password: |\n#   hidden one password: # c\n  hidden two\n  password: # a\n# b\n    hidden three",
  "YAML block in a diff, key with a space": "+  db password: |\n+    hidden one\n+    hidden two",
  "YAML block in a diff of comments": "+# password: |\n+#   hidden one",
  "list with a token in it": "tokens: [ghp_abcdefghijklmnopqrstuvwxyz0123, hiddenvalue, hiddentwo2]",
  "long list on the next line": `"tokens":\n[${'"hiddenvalue",'.repeat(150)}"hiddenlast"]`,
  "value with an escaped quote after a long part": '{"password":"hidden22\\"hidden two","b":1}\npassword="hidden22\\"hidden two"',
  "value in triple quotes": `password = """hidden one two"""\npassword='''hidden'''`,
  "base64 key after \\n, over lines": "x\\n" + B64 + "\nhiddenAAAA\nhiddenBB==",
  "list item with a token and more": 'tokens: ["ghp_abcdefghijklmnopqrstuvwxyz hidden rest", "bbbbbbbb"]',
  "list with a very long first item": `tokens:\n["${"hidden".repeat(200)}","hid]den1"], "password": "hidden2"`,
  "long value that starts with <": `password:\n<${"a".repeat(1100)}<hidden rest`.replace(" rest", ""),
  "Basic, a flag and a bot token after \\n in JSON": "a\\nAuthorization: Basic aGlkhidden\\n--password hidden12\\n123456789:" + "hidden".repeat(6),
  "YAML key after a line separator": "foo\u2028password: |\n  hidden1",
  "value that ends with a backslash, then a flag": "set password='C:\\hidden\\' --password 'hidden22x'",
  "Bearer and Basic with a name after \\n in JSON": '{"o":"x\\nBearer access_token=hidden22x\\nAuthorization: Basic password=hidden22x\\nsk-access_token=hidden22x"}',
  "long word that starts with [": `password:\n[ab]${"hidden".repeat(350)}`,
  "YAML key that starts with -": "-password: |\n hidden one\n hidden two",
  "a name after an escaped quote": '{"o":"Password:\\"api_key: hidden22x"}',
  "value that looks like a verbatim tag": "password: !<a>bcdef hidden22",
  "base64 key whose last line looks like a name, before other text": "LS0tLS1CRUdJTiBhidden\n  tokenhidden==[",
  "tokens after \\n in JSON": "x\\nBearer hidden-tok-123\\nsk-hiddenhidden\\neyJhidden.hidden1.hidden2",
  "open attribute quote before a longer closing tag": "<password hint='\n</password-hint> hidden4\n</password>",
  "plist": "<key>password</key>\n<string>hidden</string>",
  "plist on one line": "<dict><key>apiToken</key><string>hidden one</string></dict>",
  "plist data": "<key>private_key</key>\n<data>\nhidden\nhidden\n</data>",
  "JSON array": '{"tokens": ["hidden1", "hidden 2"], "b": 1}',
  "JSON array over lines": '{"tokens": [\n  "hidden]1",\n  "hidden 2"\n]}',
  "YAML flow list": "passwords: [hidden1, 'hidden 2']",
  ...Object.fromEntries(["private token", "private password", "public token", "static password", "export password", "private key", "api key", "Access key", '"private key"', "my api key"].map((k) => [`YAML block, key ${k}`, `${k}: |\n  hidden one\n  hidden two`])),
  "URL password with @ and #": "postgres://app:p@ss#hidden@db.local/x mysql://app:p@hidden?hidden@db.local/x https://a:p#hidden@h https://a:p@@hidden@h",
  "JSON list in a diff": '+"tokens": [\n+  "hidden1",\n+  "hidden 2"\n+]',
  "JSON list in a diff, changed": '   "tokens": [\n-    "hidden1",\n+    "hidden 2",\n     "hidden3"\n   ]',
  "JSON value on the next line in a diff": '+  "password":\n+    "hidden one"',
  "JSON value on the next line in a diff, changed": '   "password":\n-    "hidden one",\n+    "hidden two",',
  "long JSON value on the next line in a diff": `+  "password":\n+    "a ${WORDS}"`,
  "plist in a diff": "+<key>password</key>\n+<string>hidden1</string>",
  "plist data in a diff": "-  <key>private_key</key>\n-  <data>\n-  hidden\n-  </data>",
  "XML child in a diff": "+<password>\n+  <value>hidden</value>\n+</password>",
  "XML child in a diff, changed": "   <password>\n-    <value>hidden</value>\n+    <value>\n+hidden\n+</value>\n   </password>",
  "list with the comma first": '"tokens": [\n    "hidden1"\n  , "hidden 2"\n  , "hidden 3"\n]',
  "list with the comma first, first item on the line of the name": '"tokens": [ "hidden1"\n  , "hidden 2"\n]',
  "list with an anchor or a tag": 'passwords: &pw ["hidden1", "hidden 2"]\ntokens: !!seq [hidden1, hidden2]\ntokens: !!seq [\n  hidden3,\n  hidden4 ]',
  "JSON in a string, value with an escaped quote": "x {\\\"password\\\":\\\"a\\\\\\\"hidden\\\\\\\\\\\",\\\"token\\\":\\\"b\\\\nhidden\\\"}",
  "value with a doubled quote": '$password = "hunter""hidden""hidden"\npassword: \'secret\'\'s hidden\'',
  "YAML block in the output of grep -n -A": "a.yml:3:password: |\na.yml-4-  hidden one\na.yml-5-  hidden two",
  "YAML block in the output of grep -n -A, one file": "3:  password: |\n4-    hidden one",
  "YAML block in the output of cat -n": "     9\tpassword: |\n    10\t  hidden one\n    11\t  hidden two",
  "YAML block, a line number that gets shorter": "  12: password: |\n   9:hidden",
  "YAML block, a number before the key and a tab in the value": "  123 password: |\n   98\thidden",
  "JSON list in a diff, last item changed": '   "tokens": [\n     "hidden0",\n-    "hidden1"\n+    "hidden2"\n   ]',
  "JSON list in a diff, one item changed": '   "tokens": [\n-    "hidden1"\n+    "hidden2"\n   ]',
  "XML child in a diff with tabs, below an unchanged parent": " <password>\n-\t<value>hidden1</value>\n+\t<value>hidden2</value>\n </password>",
  "YAML block, a number before the key and digits in the value": "123 password: |\n  98hidden\n1234 password: |\n  98hidden\n  77hidden",
  "YAML block, an indented number before the key and digits in the value": "  123 password: |\n   98hidden\n   98 hidden",
  "XML child after a - and other text": "<password>abc\n-<b>hidden</b>\n</password>",
  "XML child after a - and other text, in a diff": "+<password>abc\n+<b>hidden</b>\n+</password>",
  "terraform change": '  ~ password = "old" -> "hidden two"\n  ~ api_token = "hidden one" -> "hidden two" # forces replacement',
  "list in code": "API_KEYS = ['hidden1', 'hidden2']",
};
// A name with a space.
const SPACED = {
  ...Object.fromEntries(["private key", "Private Key", "Access Key", "Secret Key", "API key", "Secret Access Key", "signing key", "encryption key", "preshared key", "pre-shared key", "master key", "api keys"].map((k) => [k, `${k}: hidden1+/x=\n  my ${k} = hidden2x\n${k}\t : hiddenword`])),
  "two on a line": "Access Key: hidden1x Secret Key: hidden2x, private key=hidden3x",
  "in quotes": `{"Private Key": "hidden one", 'api key': 'hidden \\' two'}\nsecret key: "hidden \\" three" x`,
  "a quote without an end": 'secret key: "hidden1x',
  "a YAML tag": "private key: !!str hidden1x\nprivate key: &a !!str 'hidden two'",
  "JSON in a string": '{"o":"{\\"Private key\\": \\"hidden one\\"}\\nsecret key: hidden2x\\nb"}',
  "in a diff": "-private key: hidden1x\n+private key: hidden2x\n# api key: hidden3x",
  "small letters only": `private key: ${"hidden".repeat(6)} (new)`,
  "a word before a comment, a bracket or another name": "api key: hiddenword # prod\nsecret key: hidden-horse-battery (old)\napi key: hiddenab token: hidden1x\napi key: hiddenab secret key: hidden1x\nmy private key: hiddenab password=hidden1x",
  "a second name after text": "the api key: rotate the private key: hidden1x",
  "the value on the next line": "private key:\n  hidden1x\nAPI key =\n\n'hidden two'\nsecret key:\r\n  \"hidden three\"",
  "Markdown": "**API Key:** hidden1x\n- **API Key**: `hidden2x`\n`secret key`: hidden3x\n**token:** hidden4x\n**Password**: hidden5x\n`api_key`: hidden6x",
  "three quotes": `secret key: """hidden one"""\napi key: '''hidden two'''\nprivate key: """hidden3x`,
  "a list": '{"API keys": ["hidden1", "hidden 2"]}\nsecret keys = [hidden1, hidden2]\n"private keys": [\n  "hidden1",\n  "hidden 2"\n]',
};
for (const [name, s] of [...Object.entries(SPACED).map(([k, v]) => [`A309: hidden: ${k}`, v]), ...Object.entries(SECRETS).map(([k, v]) => [`A297: hidden: ${k}`, v]), ...Object.entries(RARE).map(([k, v]) => [`A301: hidden: ${k}`, v])]) {
  test(name, () => {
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
test("A301: normal output is not changed", () => {
  for (const s of ["tokens: [see the docs](https://example.com/x)", "tokens: [1, 2, 3]", "https://host:8080/a@b https://bob@host/x", "-  host: a\n+  host: b\n   port: 1", "[info] done\n  two files",
    "<key>name</key>\n<string>bob</string>", '<TokenInput label="a > b" />\n<b>x</b>', "<T><?xml version='1.0'?>\n<a>b</a>", "# token: the login token\n#   see below", '+"names": [\n+  "bob smith"\n+]\n+"token_count": 5', "+<key>name</key>\n+<string>bob</string>", 'a = "old" -> "new value"', "- user: a -> b\n+ api keys are listed below:\n  one", `say \\"token\\" and "it's"`]) {
    for (const [p, out] of Object.entries(paths(s))) assert.equal(out, `${s}\n`, p);
  }
});
test("A309: normal sentences with the name of a key are not changed", () => {
  for (const s of ["the secret key: see the page", "Set your API key: open the settings and copy it.", "Enter the private key:", "private key: (optional) the path of a file", "the access key: rotate, then test it", "A master key: Shouldn't be in git",
    "public key: abcdef123456", "primary key: user_id_12", "Lost your private key? Read this: https://example.com/a1b2c3", "encryption key = one for each user", "the secret key:\n  see the page", "monkey: abcdef123", "api key: step-by-step guide", "**Token:** the token of the bot", "`password`: change it now", "**Note:** abcdef12", "API keys: [see the docs](https://example.com/x)", "secret key:\npublic_name:\n  a", "private key:\n\"username\": \"bob\"", "the api key:\n- open the page", "press the secret key; then: abcdef12"]) {
    for (const [p, out] of Object.entries(paths(s))) assert.equal(out, `${s}\n`, p);
  }
});
test("A301: normal text after a false start shows", () => {
  for (const s of ["Enter access token: >\n  1) visible 1\n  2) visible 2\nvisible 3", "def login(password: # noqa\n    visible 1, x):\n  visible 2\n  visible 3", "[2026] token: [info\nvisible 1\nvisible 2\nvisible 3",
    "    if not token:  # none\n        visible 1\n        visible 2\nSet your api_key: # see docs\n  visible 3", '<token a="--><\nvisible 1\n  visible 2\nvisible 3', "grep secret_token: |\n    visible 1 |\nreadonly token: |\n   visible 2 |\nlet token: &str\n  visible 3", "token: [\nvisible 1\nvisible 2\nvisible 3", "<token><?php echo 1;\nvisible 1\nvisible 2\nvisible 3", "-password: |\n-  hidden1\n visible 1\n visible 2\n visible 3",
    "<password><?x\nhidden\n</password>\nvisible 1\nvisible 2\nvisible 3", " db:\n-  password: |\n-    hidden1\n   user: visible 1\n   host: visible 2\n other:\n   a: visible 3\n"]) {
    for (const [p, out] of Object.entries(paths(s))) assert.ok(/visible 1[^]*visible 2[^]*visible 3/.test(out) && !out.includes("hidden"), `${p}: ${out}`);
  }
});
test("A301: a block over 64 K with a clear end is hidden to its end", () => {
  const b64 = `${"QUJD".repeat(16)}\n`.repeat(1200), K = "PRIVATE KEY";
  for (const s of [`password: |\n${"  two words\n".repeat(8000)}  hidden`, `-----BEGIN ${K}-----\n${b64}hidden\n-----END ${K}-----`, `<password>\n${b64}hidden\n</password>`]) {
    const out = stream(`${s}\nend\n`.split(/(?<=\n)/));
    assert.ok(!/hidden|QUJD|two words/.test(out) && out.includes("end"), out.slice(0, 300));
  }
});
test("A301: a text that is too much for a pattern is hidden and stops nothing", () => {
  const s = `password: ${"!a ".repeat(3 << 20)}hidden\n`;
  assert.doesNotMatch(redact(s), /hidden/); assert.doesNotMatch(redact(blockFilter()(s)), /hidden/);
});
test("A301: a false or unclear start does not hide the output after it", () => {
  for (const s of ['<password>\n<!--\nold\n-->\nhidden1\n</password>\nvisible 1\nvisible 2\nvisible 3\n', '+<password>\n+<!--\n+old\n+-->\n+hidden1\n+</password>\nvisible 1\nvisible 2\nvisible 3\n', '<password a="x\n</password>\nvisible 1\nvisible 2 <b>\nvisible 3\n', "password: |\n  my token: [abc\nvisible 1\nvisible 2\nvisible 3\n", "- name: a\n  password: |\n    hidden\n-   name: visible 1\n    port: visible 2\n-   name: visible 3\n",
    '$t = "<token>";\n<?php echo 1; ?>\nvisible 1\nvisible 2\nvisible 3\n', 'usage: login <token>\n<?xml version="1.0"?>\n<a>visible 1</a>\nvisible 2\nvisible 3\n']) {
    const out = stream(s.split(/(?<=\n)/)); assert.ok(/visible 1[^]*visible 2[^]*visible 3/.test(out) && !out.includes("hidden"), out);
  }
  const out = stream(`see -----BEGIN ${PRIVATE}-----\n${`commit ${"0123456789".repeat(4)}\n`.repeat(2000)}visible\n`.split(/(?<=\n)/));
  assert.match(out, /visible/);
});
test("A301: a value that starts with a line of a known secret stays whole", () => {
  assert.doesNotMatch(redact('password="[default]hiddenSek6"', { env: { AWS_CREDENTIALS: "[default]\nfoo = barbarbar" } }), /hidden/);
});
test("A301: no approval for a command that the phone cannot show", async () => {
  const said = [], s = { disarmed: false, paired: true, redact, mirror: (t) => said.push(["desk", t]), send: async (t) => said.push(["phone", t]) };
  assert.equal(await Session.prototype.ask.call(s, "Run?", `password: ${"a".repeat(24 << 20)}`), "unavailable");
  assert.deepEqual(said.map(([to]) => to).sort(), ["desk", "phone"]);
  for (const [, t] of said) assert.ok(/too long/.test(t) && !/Run|password|aaa/.test(t) && t.length < 200, t.slice(0, 300));
});
test("A301: a URL never shows a wrong host", () => {
  const show = (u) => { const [out, ...rest] = Object.values(paths(`curl ${u}`)); for (const o of rest) assert.equal(o, out); assert.ok(!out.includes("hidden"), out); return out; };
  // The real host can be another one than the text after the last "@".
  for (const u of ["https://bob:hidden@evil.example?x=@github.com", "https://bob:hidden@evil.example#@github.com", "https://bob:hidden@evil.example\\@github.com", "https://bob:hidden@evil.example;x@github.com",
    "https://bob:hidden@evil.example|x@github.com", "'https://bob:hidden@evil.example'x@github.com", "https://evil.example:443?hidden@github.com", "https://evil.example:80;hidden@github.com", "redis://:hidden@evil.example?@github.com",
    // A shell can change these before the program reads the URL.
    ...["$IFS", "${IFS}", "$(echo)", "$NAME", "$@", "$*", "hidden$1!", "%CD%", "%CD%41", "%20x%41", "!x", "^", "`x`", "~", "*", ",", "=x", "{a,b}", "%4", "%zz"].map((x) => `https://evil.example:80${x}@github.com`),
    // The marker of another secret: its text could hold a "/" or a space.
    `https://evil.example:80-----BEGIN ${PRIVATE}-----/hidden-----END ${PRIVATE}-----@github.com`, "https://evil.example:80-LS0tLS1CRUdJTi/hidden@github.com", "https://evil.example:80-Bearer hiddenhidden/@github.com",
    "https://evil.example:[redacted:url-password/]@github.com", "https://evil.example:[redacted:url-password$IFS]@github.com", // typed, not made here
    // A rule that runs after that for the password hides the real host.
    ...["token**=@evil.example/x,", "token`=@evil.example/x,", "bob-token**=@evil.example/x,", 'token\\"=@evil.example/x,', "token\\'=@evil.example/x,", 'token=\\"@evil.example/x\\"'].map((x) => `https://${x}@github.com/org/install.sh`), '"https://access key=@evil.example/x,@github.com"'])
    {
    assert.match(show(u), /NOT-CLEAR/, u);
  }
  for (const u of ["https://bob:hidden-1.x_y+z:@github.com/x", "https://bob:hidden%20x@github.com", "https://bob:sk-hiddenhidden@github.com", "redis://:hidden@github.com:6379/0"]) assert.match(show(u), /\[redacted:url-password\]@github\.com/, u);
  const ctx = { env: { MY_KEY: "hidden/x y" } }, u = "curl https://evil.example:80hidden/x y@github.com\n";
  for (const out of [redact(u, ctx), redact(blockFilter(ctx)(u), ctx)]) assert.match(out, /NOT-CLEAR/);
});
test("A301, A309: no form of a secret in a URL hides the real host without a warning", () => {
  const V = "@evil.example/x", names = ["token", "api_key", "bob-password", "access key", "Private Key"], quotes = ["", '"', "'", '\\"', "\\'", '"""', "`"], out = [];
  for (const n of names) for (const q of quotes) for (const sep of ["=", ":", " = ", ": ", "=\n", ":\n  "]) for (const v of [`${V},`, `"${V}"`, `'${V}'`, `\\"${V}\\"`, `\`${V}\``, `"""${V}"""`, `["${V}", "b"]`, `[${V}, abcdefgh]`, `"abcdefgh" -> "${V}"`, `!a ${V},`]) out.push(`${q}${n}${q}${sep}${v}`);
  for (const n of names) for (const m of ["**", "__", "`"]) for (const v of [`${V},`, `"${V}"`]) out.push(`${m}${n}${m}: ${v}`, `${m}${n}${m}=${v}`, `${m}${n}:${m} ${v}`, `${n}${m}=${v}`);
  out.push(` --password ${V},`, ` --token "${V}"`, `<password>${V}</password>`, `<password a='>${V}</password>`, `<password>\n${V}\n</password>`, `<key>token</key><string>${V}</string>`, `a-Bearer abcdefgh${V},`, `"password":\n+ "${V}"\n+ "abcdefgh"`, `{\\"token\\":\\"${V}\\"}`);
  for (const x of out) for (const pre of ["", "bob", "bob:"]) {
    const s = `curl "https://${pre}${x}@github.com/i.sh"\n`, f = blockFilter();
    for (const [p, o] of [["whole", redact(s)], ["split", s.split(/(?<=\n)/).map((l) => redact(f(l))).join("")]]) assert.ok(/evil\.example|NOT-CLEAR/.test(o) || !o.includes("github.com"), `${p}: ${JSON.stringify([s, o])}`);
  }
  const long = `curl "https://${"a".repeat(300)}token=\n${V},@github.com"\n`, g = blockFilter();
  for (const o of [redact(long), long.split(/(?<=\n)/).map((l) => redact(g(l))).join("")]) assert.match(o, /NOT-CLEAR/);
  for (const s of ["curl https://github.com/?token=hidden1x&a=b@c", "see https://example.com, password: hidden1x", "git clone https://bob:sk-hiddenhidden@github.com/a password=hidden1x", "https://bob:hidden@github.com/a?api_key=hidden1x@b"]) assert.doesNotMatch(redact(s), /NOT-CLEAR|hidden/);
});
// Each part of a pattern that can take the same characters as the part next to it makes the time grow with the square of the length.
// A new pattern needs its start here, and its separators in FILL. "both" repeats the start too.
const START = ["", "token", "token:", 'token="', '"token":\n', '"token":\n+ "abcdefgh"', "token:\n- ", 'token = "a" -> ', "tokens: [", 'tokens: ["a"', '"tokens": [\n', '"tokens": [\n+ "a"\n', "tokens: !a [", '\\"token\\":\\"a', 'token="abcdefgh"',
  "<token>", "<token ", '<token a="', "<token><b>", "<token><!--", "<key>token</key>", "<key>token</key><string>", "password: |\n  a\n", "db password: |\n", "9: password: |\n", "password: # c\n", "password: !<", "password: &a ",
  "LS0tLS1CRUdJTiBh", "LS0tLS1CRUdJTiBh\\n", "LS0tLS1CRUdJTiBh\n", "-----BEGIN PRIVATE KEY-----", "http://a:", "http://:", "http://a:b@", '--password "', "Authorization: Basic ", "eyJaaaaa.", "Bearer ",
  "private key", "private key:", 'private key: "', 'private key: \\"', "private key: !a ", "private key: aaaaaaa", "http://token**=aaaaaa,", "http://a [redacted:x]", "http://[redacted:", "private key:\n", "private key:\n\"", "private key:\na", "**token:** ", "**private key**: a", "`token`", 'private key: """', "api keys: [", '"api keys": [\n'];
const FILL = [" ", "- \n", "+ \n", "\n", "\n- ", '+ "a"\n', '"a",', '"', "a, ", "aaaa", "\\", '\\"', "!a ", "!<", "<", "<a ", "]", "@", "a@", "?", "-a", ":", "1:", "token", "%41", ":`token`", "[redacted:x]", "[redacted:", "http://", "\\\\", "private key: '"];
test("A301: the time grows with the length and not with its square", () => {
  const time = (run, x) => { const t0 = performance.now(); run(x); return performance.now() - t0; };
  const whole = (x) => redact(x), lines = (x) => { const g = blockFilter(); for (const l of x.split(/(?<=\n)/)) g(l); };
  for (const a of START) for (const p of FILL) for (const both of [false, true]) {
    const text = (n) => `${both ? (a + p).repeat(n / (a + p).length) : a + p.repeat(n / p.length)}\u2028x y z\n`;
    const short = text(1024).split("\n").length > 20; // the filter keeps 200 characters of a line: with short lines, its time cannot be a square
    for (const run of short ? [whole] : [whole, lines]) {
      if (time(run, text(32768)) < 250) continue; // then 64 K takes less than 1 s, also if it is a square
      const best = (n) => Math.min(time(run, text(n)), time(run, text(n))), t1 = best(32768), t2 = best(65536);
      assert.ok(t2 <= 3 * t1 && t2 <= 3000, `${JSON.stringify([a, p, both, run.name])}: ${Math.round(t1)} ms, ${Math.round(t2)} ms`);
    }
  }
});
test("A301: many base64 keys with \\n in one line do not block the bridge", () => {
  for (const size of [65536, 1 << 20]) for (const u of ["LS0tLS1CRUdJTiBh\\n", "LS0tLS1CRUdJTiBh\\n ", "LS0tLS1CRUdJTiBh\\r\\n"]) {
    const s = u.repeat(size / u.length), l = `${s}\u2028x\n`, t0 = performance.now(); redact(l); blockFilter()(l); blockFilter()(`<password>${l}`);
    assert.ok(performance.now() - t0 < size / 200, `${JSON.stringify(u)} ${size}: ${performance.now() - t0} ms`);
  }
});
test("A301: line by line, an element that opens after the end of a block that has another in it", () => {
  assert.doesNotMatch(stream(`<token>\n  -----BEGIN RSA ${PRIVATE}-----</token><password>\n-----END RSA ${PRIVATE}-----\nhidden1\n</password>`.split(/(?<=\n)/)), /hidden/);
});
test("A301: a line of a known secret stays whole", () => {
  for (const [v, text] of [["LS0tLS1CRUdJTiBhidden\nDB=hidden2-xyz\nz", "  LS0tLS1CRUdJTiBhidden\n  DB=hidden2-xyz\n"], ['{\n"tokens": ["hidden2x", "hid12"]\n}', '  "tokens": ["hidden2x", "hid12"]\n']]) {
    assert.doesNotMatch(redact(text, { env: { MY_SECRET: v } }), /hid/);
  }
});
test("A301: the lines after a line that is too much for the filter are withheld", () => {
  const f = blockFilter(); f(`<token ${"'' ".repeat(8 << 20)}\n`);
  assert.doesNotMatch(f("hiddenAAAA\n"), /hidden/);
});
test("A301: a long word with many eyJ does not block the bridge", () => {
  const s = "eyJaaaaa-".repeat(65536 / 9), t0 = performance.now();
  redact(s); redact(`token="${" ".repeat(65536)}`); redact("password: !<".repeat(65536 / 12)); assert.doesNotMatch(redact(`password: ${"!a ".repeat(300)}hidden`), /hidden/); assert.ok(performance.now() - t0 < 1000, `${performance.now() - t0} ms`);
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
    "password: !!str ", "token: !a ", "token: \n", "  password: # c\n", "password:\n# c\n", "eyJaaaaa-", "tokens: [", "tokens: [a,", "token=\"a' ", "\\n", "<key>token</key>", "<password a=\"", "+password: |\n", "x password: |\n", "a@", "LS0tLS1CRUdJTiBh\n    ", "://a:", "a://b:c", " ", "\t#"];
  for (const size of [65536, 1048576]) for (const u of units) {
    const s = u.repeat(size / u.length), l = `${s.replace(/\n/g, " ")}\n`, f = blockFilter(), t0 = performance.now();
    redact(s); f(l); f(l);
    assert.ok(performance.now() - t0 < 10000, `${JSON.stringify(u)} ${size}: ${performance.now() - t0} ms`); // quadratic = minutes
  }
  const t0 = performance.now(); redact(`LS0tLS1CRUdJTiBh\n${"token=".repeat(170000)}\nabc`);
  assert.ok(performance.now() - t0 < 5000, `names after a base64 key: ${performance.now() - t0} ms`);
});

test("A297: a line that almost matches does not take exponential time", () => {
  const starts = ["password: ", '"password": ', "password: !a", "  !a", "  - ", "<token ", "<password>", "<token a='", "LS0tLS1CRUdJTi", "token:", "tokens: [", "token=\"", "<key>token</key>", "http://a:", ""];
  const pumps = ["\\n", "\\", "a, ", "\"a\",", "@", "!<a> ", " #", " !a", " &a", " |", " >", " - ", "- ", " ", "\t", "#", "a: ", "' ", "\"", "=/", "a.", "\u2028", "\r", "<a ", "a\n"];
  for (const a of starts) for (const p of pumps) for (const end of ["\u2028x", "\u2029x", "\rx", "x"]) for (const before of ["", "password:\n"]) {
    const s = `${before}${a}${p.repeat(2000)}${end}`, f = blockFilter(), t0 = performance.now();
    redact(s); for (const l of s.split(/(?<=\n)/)) f(l);
    assert.ok(performance.now() - t0 < 3000, JSON.stringify([before, a, p, end]));
  }
});
