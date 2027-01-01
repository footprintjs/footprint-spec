import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { readSuite, requests, compare } from './contract.mjs';
import { javascript, foottrace } from './reference.mjs';
import { native } from './native.mjs';

// Clear projections compare portable JSON. The evidence group and the
// original 368 questions use strict answers, including explicit nulls.
const [rust, swift, output, suite = 'clears', ...extra] = process.argv.slice(2);
assert.ok(output && !extra.length, 'Pass Rust executable, Swift executable and fresh report path');
assert.ok(suite === 'clears' || suite === 'evidence', 'Choose clears or evidence');
const file = new URL('../../../reader/regressions/'+suite+'.json',import.meta.url);
const entry = suite === 'clears'
  ? {records:31,checks:62,sha256:'5ea4fcc0fcae9627b5af3816c28c2446bd2febc99dbe1f24d2adb7715bb233d9'}
  : {records:9,checks:9,sha256:'e942fd806bd53841b5ca972381d3ba0bb2986775cfce2b3000a1f20936d14dd3'};
const checks = readSuite(readFileSync(file, 'utf8'), entry);
assert.equal(new Set(checks.map(q => q.id)).size, checks.length);
const payload = requests(checks);
const answers = payload.map(javascript);
const results = {
  javascript: compare(checks,suite === 'clears' ? JSON.parse(JSON.stringify(answers)) : answers),
  rust: compare(checks,native(rust,payload)),
  swift: compare(checks,native(swift,payload)),
};
writeFileSync(output,JSON.stringify({foottrace,entry,results},null,2)+'\n',{flag:'wx'});
for (const [name,result] of Object.entries(results)) {
  console.log(name,result.matches+'/'+result.checks,'matched');
  if (result.unexpected || result.stale.length || result.differences.length) process.exitCode = 1;
}
