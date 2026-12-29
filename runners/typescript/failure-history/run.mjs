import {decode} from '../json.mjs';
import {nativeIdentity,verifyNative} from './identity.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {resolve,join,dirname} from 'node:path';
import {drive} from './drive.mjs';
import {policy,checkRefusals} from './judge.mjs';

const [rust,swift,bin,out]=process.argv.slice(2).map(p=>resolve(p));
assert.ok(out,'node run.mjs RUST_SOURCE SWIFT_SOURCE PROBE_DIRECTORY EMPTY_OUTPUT');
const spec=resolve(process.env.FOOTPRINT_SPEC??fileURLToPath(new URL('../../../',import.meta.url)));
const part = name=>import(pathToFileURL(join(spec,'runners/typescript',name+'.mjs')));
const {load,parse,sha}=await part('bundle');
const {rustTools}=await part('native');
const {adapters,readWithRust}=await part('adapters');
const {readWithFoottrace}=await part('judge');
const {compare}=await part('compare');
const {scopes}=await part('scopes');
const git=(source,...args)=>execFileSync('git',args,{cwd:source,encoding:'utf8'}).trim();
const raw=readFileSync(new URL('./cases.json',import.meta.url),'utf8');
const test=parse(raw);
assert.equal(test.version,'0.2.1');
assert.equal(sha(raw),'d451d7ed674d24f495f0a5755a714764eff565a5b88914dad85ce87c856505d5');
const data=load(spec,test.base);
for(const item of test.cases)policy(item,data.manifest.settings);
const inputs=JSON.parse(readFileSync(join(bin,'inputs.json'),'utf8'));
for (const source of [spec,swift,rust]) {
  assert.equal(git(source,'status','--porcelain'),'','use clean sources');
}
assert.equal(git(swift,'rev-parse','HEAD'),inputs.swift,'rebuild Swift probes');
assert.equal(git(rust,'rev-parse','HEAD'),inputs.rust,'rebuild Rust probes');
verifyNative(inputs.proof,nativeIdentity(git(spec,'rev-parse','HEAD'),bin,inputs.chart));
// Use the workers' exact command and inherited environment. A loader passed
// only to the parent must never label an unmodified child as a custom build.
const script=`import {javascriptIdentity} from '${new URL('./identity.mjs',import.meta.url).href}';
  console.log(JSON.stringify(await javascriptIdentity()));`;
const javascript=JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'}));
const native=rustTools(rust,bin);
const targets={
  javascript:{command:[process.execPath,fileURLToPath(new URL('./javascript.mjs',import.meta.url))],restored:'since-restore'},
  rust:{command:[join(bin,'rust-probe')],restored:'full'},
  swift:{command:[join(bin,'swift-probe')],restored:'since-restore',segments:true}
};
const readers={foottrace:readWithFoottrace,rust:row=>readWithRust(native.bridge,row)};
function replay(run){
  const positions=readers.foottrace(run);
  assert.deepEqual(readers.rust(run),positions,'readers disagree');
  for(const [scope,points] of Object.entries(positions)){
    const original=scopes(run)[scope];
    assert.equal(points.length,original.record.commitLog.length+1);
    assert.deepEqual(points.at(-1),original.state,'snapshot vs replay '+scope);
  }
  return positions;
}
function version(name){
  let path=dirname(fileURLToPath(import.meta.resolve(name)));
  while(path!==dirname(path)){
    const file=join(path,'package.json');
    if(existsSync(file)){
      const pkg=JSON.parse(readFileSync(file));
      if(pkg.name===name) return pkg.version;
    }
    path=dirname(path);
  }
  throw Error('missing package '+name);
}
const engines={javascript:version('footprintjs')+'+esm.'+javascript.sha256,rust:native.revision,swift:git(swift,'rev-parse','HEAD')};
const header={
  revision:git(spec,'rev-parse','HEAD'),platform:[process.platform,process.arch,process.version,
    execFileSync('rustc',['-V'],{encoding:'utf8'}).trim(),execFileSync('swift',['--version'],{encoding:'utf8'}).split('\n')[0]].join(' '),
  engines,readers:{foottrace:version('foottrace'),rust:native.revision},
  claims:Object.fromEntries(Object.keys(engines).map(name=>[name,data.manifest.groups.extensions]))
};
assert.equal(version('footprintjs'),'17.0.1');
assert.equal(header.readers.foottrace,'4.6.3');
mkdirSync(out);
const save=(file,value)=>writeFileSync(join(out,file+'.json'),JSON.stringify(value,null,2)+'\n');
{
  const binary=inputs.chart;
  const observed=decode(execFileSync(process.execPath,['scripts/scenarios.mjs'],{cwd:swift,
    env:{...process.env,FOOTPRINT_SPEC:spec,FOOTPRINT_CHART:binary},encoding:'utf8'}));
  assert.equal(observed.manifest,data.digest);
  assert.deepEqual(observed.unsupported,[]);
  const writers={...adapters(native),swift:{
    core:chart=>{
      const entry=Object.entries(data.core).find(([,item])=>JSON.stringify(item.chart)===JSON.stringify(chart));
      return observed.core[entry[0]].run;
    },
    // The Swift harness drove its native worker one prompt at a time.
    // Verify the recorded questions again against the private answer key.
    behavior:(item,reply)=>{
      const run=observed.scenarios[item.id];
      if(item.resume) reply(run.prompt);
      return run;
    },
    resume:(item,mode,reply)=>{
      const run=observed.resumes[item.id+'/'+mode];
      run.prompts.forEach(reply);
      return run;
    }
  }};
  const base=await compare(data,header,writers,readers);
  save('original-report',base.report);
  save('original-evidence',base.evidence);
  assert.ok(base.ok,JSON.stringify(base.report.results.filter(r=>r.difference).slice(0,2)));
  for(const id of data.manifest.groups.extensions.concat('fork-default')){
    for(const row of Object.values(base.evidence[id])){
      for(const result of row.live?[row.live,row.restart]:[row]) replay(result);
    }
  }
  console.log('Original checks',base.report.results.filter(r=>r.status==='pass').length,
    'observations',base.report.results.filter(r=>r.status==='observed').length);
}
const rows=[],evidence={};
for(const fixture of test.cases){
  for(const [name,target] of Object.entries(targets)){
    const id=fixture.id+'/'+name;
    try{
      const result=await drive(fixture,data.manifest.settings,target,replay);
      evidence[id]=result;
      const counts={policy:result.policy,processes:result.pids.length,
        coverage:result.records.at(-1).coverage,
        positions:[...result.records,...result.refusals].flatMap(r=>Object.values(r.points??{})).reduce((n,list)=>n+list.length,0)};
      try {
        checkRefusals(result,fixture);
      } catch(error) {
        rows.push({id,status:'fail',...counts,reason:error.message});
        console.error('FAIL',id,error.message);
        process.exitCode=1;
        continue;
      }
      rows.push({id,status:'pass',...counts});
      console.log('PASS',id);
    } catch(error){
      console.error(id,error.stack);
      rows.push({id,status:error.code==='ERR_ASSERTION'?'fail':'error',reason:error.message});
      process.exitCode=1;
    }
  }
}
assert.equal(new Set(rows.map(r=>r.id)).size,test.cases.length*3);
save('evidence',evidence);
save('report',{version:test.version,sha256:sha(raw),manifest:data.digest,originalChecked:true,swiftBuild:inputs.configuration,
  build:{...inputs.proof,javascript},revision:header.revision,platform:header.platform,engines,readers:header.readers,rows});
console.log('Supplement',rows.filter(r=>r.status==='pass').length,'/',rows.length);
