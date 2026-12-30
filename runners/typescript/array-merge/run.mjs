import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {load,parse,root} from '../bundle.mjs';
import {adapters,readWithRust} from '../adapters.mjs';
import {rustTools} from '../native.mjs';
import {nativeIdentity,verifyNative} from '../failure-history/identity.mjs';
import {cases,compareMerges,digest,foottrace} from './judge.mjs';

const args = process.argv.slice(2).map(arg=>resolve(arg));
assert.ok(args.length===2 || args.length===4,
  'node run.mjs RUST_CHECKOUT OUTPUT [SWIFT_CHECKOUT BUILD_DIRECTORY]');
const [rust,out,swift,work] = args;
function head(cwd) {
  const git = (...cmd)=>execFileSync('git',cmd,{cwd,encoding:'utf8'}).trim();
  assert.equal(git('status','--porcelain'),'','use clean sources');
  return git('rev-parse','HEAD');
}
const data = cases();
load(root,data.base);
const revision = head(root);
// Use the workers' exact command and inherited environment. A loader passed
// only to the parent must never label an unmodified child as a custom build.
const script=`import {javascriptIdentity} from '${new URL('../failure-history/identity.mjs',import.meta.url).href}';
  console.log(JSON.stringify(await javascriptIdentity()));`;
const javascript=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'}));
const require = createRequire(import.meta.url);
const js = {...javascript,version:require('footprintjs/package.json').version};
const reader = require('foottrace/package.json').version;
mkdirSync(out);
const native = rustTools(rust,out);
const {javascript:jsAdapter,rust:rustAdapter} = adapters(native);
const writers = {javascript:jsAdapter.core,rust:rustAdapter.core};
const engines = {javascript:js,foottrace:reader,rust:native.revision};
if (swift) {
  const inputs = JSON.parse(readFileSync(join(work,'inputs.json'),'utf8'));
  engines.swift = head(swift);
  assert.equal(inputs.swift,engines.swift,'rebuild Swift');
  assert.equal(inputs.rust,native.revision,'rebuild Rust');
  verifyNative(inputs.proof,nativeIdentity(revision,work,inputs.chart));
  writers.swift = chart => parse(execFileSync(inputs.chart,[],{
    input:JSON.stringify(chart),encoding:'utf8',timeout:10000,stdio:['pipe','pipe','pipe'],
  }));
}
const readers = {foottrace,rust:record=>readWithRust(native.bridge,{record}).root};
const {results,evidence,passed} = compareMerges(data.cases,writers,readers);
assert.equal(results.length, data.cases.length * (swift ? 11 : 8));
assert.equal(head(root),revision);
assert.equal(head(rust),engines.rust);
if (swift) assert.equal(head(swift),engines.swift);
const report = {revision,engines,version:data.version,base:data.base,digest,results,passed};
for (const [name,object] of Object.entries({report,evidence})) {
  writeFileSync(join(out,name+'.json'),JSON.stringify(object,null,2)+'\n');
}
for (const row of results.filter(row=>row.status!=='pass')) console.error(row);
console.log('Array merge checks',results.filter(row=>row.status==='pass').length,'/',results.length);
if(!passed) process.exitCode=1;
