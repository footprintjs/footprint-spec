import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
import { load, root } from './bundle.mjs';
import { rustTools } from './native.mjs';
import { adapters, readWithRust } from './adapters.mjs';
import { readWithFoottrace } from './judge.mjs';
import { approvals } from './approval-review.mjs';
import { compare } from './compare.mjs';

const [rustPath,outPath,bundlePath,pin] = process.argv.slice(2);
assert.ok(rustPath && outPath,'node run.mjs RUST_CHECKOUT OUTPUT [BUNDLE SHA256]');
assert.equal(Boolean(bundlePath),Boolean(pin),'pass bundle and digest together');
const data = load(bundlePath,pin);
const revision = execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
const status = execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim();
assert.equal(status,'','use a clean spec revision and an external output directory');
if (bundlePath) assert.equal(data.digest,load().digest,'bundle does not belong to this revision');
const version = name => JSON.parse(readFileSync(new URL('./node_modules/'+name+'/package.json',import.meta.url))).version;
const out = resolve(outPath);
mkdirSync(out,{recursive:true});
const temporary = mkdtempSync(join(tmpdir(),'footprint-check-'));
try {
  const rust = rustTools(resolve(rustPath),temporary);
  const writers = adapters(rust);
  const readers = {foottrace:readWithFoottrace,rust:output => readWithRust(rust.bridge,output)};
  const header = {
    revision,platform:[process.platform,process.arch,process.version,execFileSync('rustc',['-V'],{encoding:'utf8'}).trim()].join(' '),
    engines:{javascript:version('footprintjs'),rust:rust.revision},
    readers:{foottrace:version('foottrace'),rust:rust.revision},
    claims:Object.fromEntries(Object.keys(writers).map(key => [key,data.manifest.groups.extensions])),
  };
  const {report,evidence,ok} = await compare(data,header,writers,readers);
  for (const [name,value] of Object.entries({report,evidence})) {
    writeFileSync(join(out,name+'.json'),JSON.stringify(value,null,2)+'\n');
  }
  console.log('Manifest',data.digest,'at',revision);
  console.log('Writers',header.engines,'Readers',header.readers);
  const counts = {};
  for (const row of report.results) {
    const label = [row.writer,row.check,row.reader,row.status].filter(Boolean).join(' ');
    counts[label] = (counts[label] ?? 0)+1;
    if (row.status !== 'pass') console.log(JSON.stringify(row));
  }
  console.table(counts);
  if (!ok) process.exitCode = 1;
  else {
    const observations = await approvals(data,evidence,rust.bridge,writers);
    writeFileSync(join(out,'approval-history.json'),JSON.stringify(observations,null,2)+'\n');
  }
} finally {
  rmSync(temporary,{recursive:true});
}
