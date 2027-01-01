import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { readSuite, requests, compare } from './contract.mjs';
import { javascript, foottrace } from './reference.mjs';
import { native } from './native.mjs';

// This separate group compares the JSON each process can actually return.
// The original 368 still use the strict comparison in run.mjs.
const [rust, swift, output, ...extra] = process.argv.slice(2);
assert.ok(output && !extra.length, 'Pass Rust executable, Swift executable and fresh report path');
const file = new URL('../../../reader/regressions/clears.json',import.meta.url);
const entry = {
  records:31,checks:62,sha256:'5ea4fcc0fcae9627b5af3816c28c2446bd2febc99dbe1f24d2adb7715bb233d9'
};
const checks = readSuite(readFileSync(file, 'utf8'), entry);
assert.equal(new Set(checks.map(q => q.id)).size, checks.length);
const payload = requests(checks);
const results = {
  javascript: compare(checks,JSON.parse(JSON.stringify(payload.map(javascript)))),
  rust: compare(checks,native(rust,payload)),
  swift: compare(checks,native(swift,payload)),
};
writeFileSync(output,JSON.stringify({foottrace,entry,results},null,2)+'\n',{flag:'wx'});
for (const [name,result] of Object.entries(results)) {
  console.log(name,result.matches+'/'+result.checks,'matched');
  if (result.unexpected || result.stale.length || result.differences.length) process.exitCode = 1;
}
