import { writeFileSync } from 'node:fs';
import { loadChecks, requests, compare } from './contract.mjs';
import { javascript, known } from './reference.mjs';
import { native } from './native.mjs';

const [rust,swift,file,flag] = process.argv.slice(2);
if (!file || (flag && flag !== '--review-known')) {
  throw new Error('Usage: node reader/run.mjs RUST SWIFT REPORT.json [--review-known]');
}
const checks = loadChecks();
const payload = requests(checks);
const results = {
  javascript: compare(checks,payload.map(javascript),known),
  rust: compare(checks,native(rust,payload)),
  swift: compare(checks,native(swift,payload))
};
writeFileSync(file,JSON.stringify({reader:'0.1.0',foottrace:'4.6.3',results},null,2)+'\n',{flag:'wx'});
for (const [language,r] of Object.entries(results)) {
  console.log(language,r.matches+'/'+r.checks,'matched,',r.differences.length,'different,',r.stale.length,'stale');
  if (r.unexpected || (r.differences.length && flag !== '--review-known')) process.exitCode = 1;
}
