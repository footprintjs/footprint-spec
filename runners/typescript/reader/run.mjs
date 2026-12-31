import { writeFileSync } from 'node:fs';
import { allChecks, requests, compare, pin, suites } from './contract.mjs';
import { javascript, foottrace } from './reference.mjs';
import { native } from './native.mjs';

const [rust,swift,file,...extra] = process.argv.slice(2);
if (!file || extra.length) {
  throw new Error('Usage: node reader/run.mjs RUST SWIFT REPORT.json');
}
const checks = allChecks();
const payload = requests(checks);
const results = {
  javascript: compare(checks,payload.map(javascript)),
  rust: compare(checks,native(rust,payload)),
  swift: compare(checks,native(swift,payload))
};
writeFileSync(file,JSON.stringify({reader:'0.1.0',foottrace,manifestSha256:pin,supplements:suites,results},null,2)+'\n',{flag:'wx'});
for (const [language,r] of Object.entries(results)) {
  console.log(language,r.matches+'/'+r.checks,'matched,',r.differences.length,'different,',r.stale.length,'stale');
  if (r.unexpected || r.differences.length) process.exitCode = 1;
}
