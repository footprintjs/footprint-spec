// Check each result against the frozen group size. A perfect score on a
// shortened run, a missing reader or a stale exception must fail the job.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';

const groups = [
  ['all',368,'0.1.0/manifest.json'],
  ['clears',62,'regressions/clears.json'],
  ['evidence',9,'regressions/evidence.json']
];
const readers = ['javascript','rust','swift'];
const directory = process.argv[2];
const reports = groups.map(([name,count,source]) => {
  const report = JSON.parse(readFileSync(join(directory,name+'.json'),'utf8'));
  const file = new URL('../../../reader/'+source,import.meta.url);
  const digest = createHash('sha256').update(readFileSync(file)).digest('hex');
  const actual = name === 'all' ? report.manifestSha256 : report.entry?.sha256;
  if (digest !== actual || report.foottrace !== '5.0.0' || (name === 'all' && report.reader !== '0.1.0')) {
    throw new Error('Wrong inputs or JS reader in '+name);
  }
  return {name,count,results:report.results};
});

console.log('## Shared reader checks\n');
console.log('| Reader | Original | Clears | Evidence | Total |');
console.log('| --- | ---: | ---: | ---: | ---: |');
for (const reader of readers) {
  let total = 0;
  let passed = true;
  const scores = reports.map(({name,count,results}) => {
    const score = results?.[reader];
    const perfect = {checks:count,matches:count,differences:[],stale:[],unexpected:0};
    if (!isDeepStrictEqual(score,perfect)) {
      passed = false;
      process.exitCode = 1;
      console.error(reader+' failed the '+name+' group',score);
    }
    if (!Number.isSafeInteger(score?.matches) || score.matches < 0 || score.matches > count ||
        score.checks !== count) return 'Incomplete';
    total += score.matches;
    return score.matches+'/'+count;
  });
  console.log('| '+[reader,...scores,passed ? total+'/439' : 'Failed'].join(' | ')+' |');
}
