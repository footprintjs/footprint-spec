import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

function group(count,file) {
  const bytes = readFileSync(new URL('../../../reader/'+file,import.meta.url));
  const digest = createHash('sha256').update(bytes).digest('hex');
  const header = file.endsWith('manifest.json')
    ? {reader:'0.1.0',manifestSha256:digest} : {entry:{sha256:digest}};
  const results = {};
  for (const name of ['javascript','rust','swift']) {
    results[name] = {checks:count,matches:count,differences:[],stale:[],unexpected:0};
  }
  return {...header,foottrace:'5.0.0',results};
}

test('CI requires the complete frozen answer count from each reader', t => {
  const reports = {
    all:group(368,'0.1.0/manifest.json'),
    clears:group(62,'regressions/clears.json'),
    evidence:group(9,'regressions/evidence.json')
  };
  const directory = mkdtempSync(join(tmpdir(),'reader-reports-'));
  const script = fileURLToPath(new URL('./ci-report.mjs',import.meta.url));
  const files = new Set();
  t.after(() => {
    for (const path of files) unlinkSync(path);
    rmdirSync(directory);
  });
  function run(data) {
    for (const [name,report] of Object.entries(data)) {
      const path = join(directory,name+'.json');
      writeFileSync(path,JSON.stringify(report));
      files.add(path);
    }
    return spawnSync(process.execPath,[script,directory],{encoding:'utf8',timeout:10000});
  }
  const clean = run(reports);
  assert.equal(clean.status,0,clean.stderr);
  assert.equal(clean.stdout.match(/439\/439/g)?.length,3);
  for (const change of [
    r => { delete r.evidence.results.swift; },
    r => { Object.assign(r.clears.results.rust,{checks:61,matches:61}); },
    r => { r.all.results.javascript.matches--; },
    r => { r.evidence.results.javascript.stale.push('old'); },
    r => { r.all.results.swift.differences.push({id:'changed'}); },
    r => { r.clears.results.rust.unexpected++; },
    r => { r.evidence.entry.sha256 = r.clears.entry.sha256; },
    r => { r.all.foottrace = '4.6.3'; }
  ]) {
    const copy = structuredClone(reports);
    change(copy);
    const failed = run(copy);
    assert.equal(failed.status,1,String(change));
    assert.ok((failed.stdout.match(/439\/439/g)?.length ?? 0) < 3);
  }
});
