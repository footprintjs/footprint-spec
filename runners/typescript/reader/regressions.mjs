import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {loadSupplement, suites, requests, compare} from './contract.mjs';
import {javascript, foottrace} from './reference.mjs';
import {native} from './native.mjs';

// Run one supplemental suite in isolation for a smaller diagnostic report.
const [rust, swift, file, suite = 'replay', ...extra] = process.argv.slice(2);
assert.ok(file && !extra.length, 'Pass Rust executable, Swift executable, fresh report path and optional suite');
assert.ok(Object.hasOwn(suites, suite), 'Choose replay, portable, seeded or selectors');
const entry = suites[suite];
const checks = loadSupplement(suite);
const payload = requests(checks);
const results = {
  javascript: compare(checks, payload.map(javascript)),
  rust: compare(checks, native(rust, payload)),
  swift: compare(checks, native(swift, payload))
};
writeFileSync(file, JSON.stringify({reader:'0.1.0',foottrace,entry,results},null,2)+'\n', {flag:'wx'});
for (const [lang,result] of Object.entries(results)) {
  console.log(lang, result.matches+'/'+result.checks);
  if (result.unexpected) process.exitCode = 1;
}
