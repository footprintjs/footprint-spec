import {nativeIdentity} from './identity.mjs';
// Build the separate test probes against the same sources as the rc.2 tools.
import {execFileSync} from 'node:child_process';
import {readdirSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const [rust,swift,work]=process.argv.slice(2).map(p=>resolve(p));
assert.ok(work,'node build.mjs RUST_SOURCE SWIFT_SOURCE DEDICATED_BUILD_DIR');
const spec=resolve(process.env.FOOTPRINT_SPEC??fileURLToPath(new URL('../../../',import.meta.url)));
const file=name=>fileURLToPath(new URL(name,import.meta.url));
const {dependencyArgs}=await import(pathToFileURL(join(spec,'runners/typescript/native.mjs')));
function cleanHead(path){
  const git=(...args)=>execFileSync('git',args,{cwd:path,encoding:'utf8'}).trim();
  assert.equal(git('status','--porcelain'),'','build from clean sources');
  return git('rev-parse','HEAD');
}
const revisions=()=>[spec,rust,swift].map(cleanHead);
const inputsAtStart=revisions();
mkdirSync(work,{recursive:true});
const artifacts=execFileSync('cargo',['build','--locked','--example','chart','--example','scenario',
  '--message-format=json'],{cwd:rust,encoding:'utf8'}).trim().split('\n').map(s=>JSON.parse(s));
const extern=name=>{
  const files=artifacts.filter(a=>a.target?.name===name).flatMap(a=>a.filenames??[])
    .filter(f=>f.endsWith('.rlib'));
  assert.equal(files.length,1,'expected one '+name+' library');
  return ['--extern',name+'='+files[0]];
};
execFileSync('rustc',['--edition=2024','-Dwarnings',file('probe.rs'),...dependencyArgs(artifacts),
  ...extern('footprint_rs'),...extern('serde_json'),'-o',join(work,'rust-probe')],{stdio:'inherit'});
const configuration=process.env.SWIFT_CONFIGURATION??'debug';
assert.ok(['debug','release'].includes(configuration));
const args=['build','-c',configuration,'--package-path',swift,'--scratch-path',join(work,'build'),
  '--cache-path',join(work,'cache'),'-Xswiftc','-warnings-as-errors','-j','4'];
execFileSync('swift',args,{stdio:'inherit'});
const bin=execFileSync('swift',[...args,'--show-bin-path'],{encoding:'utf8'}).trim();
const objects=join(bin,'Footprint.build');
const inputs=readdirSync(objects).filter(f=>f.endsWith('.swift.o')).map(f=>join(objects,f));
assert.ok(inputs.length,'missing SwiftPM objects');
execFileSync('swiftc',['-swift-version','6','-warnings-as-errors','-parse-as-library',
  '-module-cache-path',join(bin,'ModuleCache'),'-I',join(bin,'Modules'),...inputs,
  file('Probe.swift'),'-o',join(work,'swift-probe')],{stdio:'inherit'});

assert.deepEqual(revisions(),inputsAtStart,'source revisions changed during build');
const chart=join(bin,'footprint-chart');
writeFileSync(join(work,'inputs.json'),JSON.stringify({
  swift:inputsAtStart[2],rust:inputsAtStart[1],chart,configuration,proof:nativeIdentity(inputsAtStart[0],work,chart)
}));
