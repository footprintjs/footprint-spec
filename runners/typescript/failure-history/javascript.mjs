// One executor per process. Keep synthetic save data on the private channel.
import { flowChart, FlowChartExecutor, interrupt, refuseAnswer } from 'footprintjs';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const lines = createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]();
console.info = console.error;
const request = JSON.parse((await lines.next()).value);
const {kind,policy}=request;
const calls={seed:0,sibling:0,answered:0,failed:0,join:0,refused:0};
const failure=Error('deliberate failure');
const refusal=Error('invalid response');
const ready=Promise.withResolvers();
const release=Promise.withResolvers();
const done=Promise.withResolvers();
let attempted=false;
const ask=(s,key)=>{
  const value=interrupt(s,'review');
  if(value==='invalid'){
    s.discard=true;
    calls.refused++;
    refuseAnswer(s,refusal);
  }
  calls.answered++;
  s[key]=value;
};
const builder=flowChart('seed',s=>{ calls.seed++; s.n=1; },'seed');
if(kind==='questions'){
  for(const key of ['first','second']) builder.addFunction(key,s=>ask(s,key),key);
} else {
  builder.addListOfFunction([
    {id:'a',name:'a',fn:async s=>{
      if(kind==='late') await ready.promise;
      if(kind==='resumed') ask(s,'answer');
      s.partial=1;
      calls.failed++;
      throw failure;
    }},
    {id:'b',name:'b',fn:async s=>{
      calls.sibling++;
      if(kind!=='late'){s.ok=true;return;}
      ready.resolve();
      await release.promise;
      attempted=true;
      try { s.late=true; } finally { done.resolve(); }
    }}
  ],{failFast:policy==='fail-fast'});
}
const flow=builder.addFunction('join',s=>{calls.join++;s.joined=true;},'join').build();
const executor=new FlowChartExecutor(flow,{commitValues:'delta',writeProvenance:'reads-prefix'});
const snapshot=()=>{
  const {sharedState:state,initialState,commitLog,resumePrefixGap}=executor.getSnapshot({resumePrefix:true});
  if(resumePrefixGap!==undefined) assert.equal(resumePrefixGap,'resume-prefix-unavailable');
  return structuredClone({state,record:{initialState,commitLog},
    coverage:resumePrefixGap?'since-restore':'full'});
};
let {save,answer}=request;
for(;;){
  let terminal;
  try{
    if(save) await executor.resume(save,answer);
    else await executor.run({});
    terminal=executor.isPaused()?'paused':'complete';
  } catch(e) {
    if(e===refusal) terminal='refused';
    else if(e===failure) terminal='failed';
    else throw e;
  }
  if(terminal==='refused'){
    console.log(JSON.stringify({terminal,calls,save,...snapshot()}));
    break;
  }
  const row={...snapshot(),terminal,calls};
  if(kind==='late'){
    const closed=snapshot();
    release.resolve();
    await done.promise;
    await new Promise(resolve=>setImmediate(resolve));
    row.attempted=attempted;
    assert.deepEqual(snapshot(),closed,'late change');
    row.closed=true;
  }
  if(terminal==='paused'){
    save=executor.getCheckpoint();
    row.save=save;
    row.prompt=save.pauseData;
  }
  console.log(JSON.stringify(row));
  if(terminal!=='paused') break;
  const line=await lines.next();
  if(line.done) break;
  ({answer}=JSON.parse(line.value));
}
