import {readFileSync, writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {readSuite, requests, compare} from './contract.mjs';
import {javascript} from './reference.mjs';
import {native} from './native.mjs';

// Supplemental cases stay separate from the pinned reader draft.
const [rust, swift, file, suite = 'replay', ...extra] = process.argv.slice(2);
assert.ok(file && !extra.length, 'Pass Rust executable, Swift executable, fresh report path and optional suite');
const suites = {
  replay: {sha256: '7936a73dfeff30e9f2928553d54569e309a05bfcbe8b15c42d8a5009dd0d0fe0', records: 22, checks: 32},
  portable: {sha256: '354b45c5b805da5617aafc06b2245084ed90bb64d54f328faff87f50452c5a61', records: 42, checks: 80}
};
assert.ok(Object.hasOwn(suites, suite), 'Choose replay or portable');
const entry = suites[suite];
const raw = readFileSync(new URL('../../../reader/regressions/'+suite+'.json', import.meta.url), 'utf8');
const checks = readSuite(raw, entry);
assert.equal(new Set(checks.map(c => c.id)).size, checks.length);
const payload = requests(checks);
const results = {
  javascript: compare(checks, payload.map(javascript)),
  rust: compare(checks, native(rust, payload)),
  swift: compare(checks, native(swift, payload))
};
writeFileSync(file, JSON.stringify({entry,results},null,2)+'\n', {flag:'wx'});
for (const [lang,result] of Object.entries(results)) {
  console.log(lang, result.matches+'/'+result.checks);
  if (result.unexpected) process.exitCode = 1;
}
