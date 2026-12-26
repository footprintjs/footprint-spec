import {timeline} from './timeline.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drive} from './drive.mjs';
import {outcome} from './judge.mjs';

const empty = runtimeStageId => ({runtimeStageId,trace:[]});
const seed=empty('seed#0');
const calls={seed:1,answered:0,sibling:0,failed:0,refused:0,join:0};
const wait=(state,log,answered)=>({state,prompt:'review',terminal:'paused',calls:{...calls,answered},
  coverage:'full',record:{initialState:{},commitLog:log}});
const paused=wait({n:1},[seed,empty('first#1')],0);
const again=wait({n:1,first:false},[...paused.record.commitLog,empty('first#2'),empty('second#3')],1);
const end={terminal:'complete',state:{n:1,first:false,second:null,joined:true},
  record:{initialState:{},commitLog:[...again.record.commitLog,empty('second#4'),empty('join#5')]},
  coverage:'full',calls:{...calls,answered:2,join:1}};

// Feed observations to the real driver using the same line protocol as the native probes.
const emit=`
  const rows=JSON.parse(process.argv[1]);
  const lines=require('node:readline').createInterface({input:process.stdin});
  let i;
  lines.on('line',line=>{
    i??=JSON.parse(line).save?.index??0;
    const row=rows[i++];
    if(row.terminal==='paused')row.save={index:i};
    console.log(JSON.stringify(row));
  });
`;
function inspect(rows, modes=['live','live'],options={}) {
  const steps=modes.map((mode,i)=>({mode,answer:i===0?false:null}));
  const fixture={kind:'questions',steps,expect:{terminal:'complete',joins:1}};
  return drive(fixture,{forkFailure:'fail-fast'},
    {command:[process.execPath,'-e',emit,JSON.stringify(rows)],restored:'full',...options},()=>({}));
}
test('a live timeline keeps every earlier pause, even a step with no writes',async()=>{
  await inspect([paused,again,end]);
  for(const change of [log=>log.splice(1,1),log=>log[1].runtimeStageId='other#1',
    log=>log.push(log[1]),log=>log[3].trace.push({path:'other'})]){
    const bad=structuredClone(end);
    change(bad.record.commitLog);
    await assert.rejects(inspect([paused,again,bad]),/prefix|duplicate/);
  }
});
test('full restart keeps the old prefix once, including on later live replies',async()=>{
  const rows=[paused,again,end].map(row=>structuredClone(row));
  rows[1].calls.seed=rows[2].calls.seed=0;
  await inspect(rows,['restart','live']);
  rows[2].record.commitLog.push(empty('first#1'));
  await assert.rejects(inspect(rows,['restart','live']),/duplicate/);
  rows[2].record.commitLog.pop();
  rows[2].record.commitLog[3].runtimeStageId='other#3';
  await assert.rejects(inspect(rows,['restart','live']),/prefix/);
});
test('a new timeline retains its own prefix after restart and excludes earlier steps',async()=>{
  const rows=[paused,again,end].map(row=>structuredClone(row));
  for(const row of rows.slice(1)){
    row.coverage='since-restore';
    row.calls.seed=0;
    row.record.initialState={n:1};
    row.record.commitLog.splice(0,2);
  }
  const run=()=>inspect(rows,['restart','live'],{restored:'since-restore'});
  await run();
  rows[2].record.commitLog.push(empty('first#1'));
  await assert.rejects(run(),/duplicate/);
  rows[2].record.commitLog.pop();
  rows[2].record.commitLog.shift();
  await assert.rejects(run(),/prefix/);
});
test('cancellation forbids the follow-up even with no writes, in the parent or child',()=>{
  const fixture={kind:'late',expect:{terminal:'failed',joins:0}};
  const count={...calls,sibling:1,failed:1,followup:0};
  const run={state:{n:1,runs:{a:{partial:1}}},terminal:'failed',attempted:true,closed:true,
    record:{initialState:{},commitLog:[seed,{runtimeStageId:'a#1',trace:[{path:'runs\u001fa\u001fpartial'}]}]}};
  outcome(run,fixture,count);
  assert.throws(()=>outcome(run,fixture,{...count,followup:1}),/follow-up/);
  const bad=structuredClone(run);
  bad.record.commitLog.push(empty('followup#99'));
  assert.throws(()=>outcome(bad,fixture,count),/follow-up/);
  const child={record:{commitLog:[empty('b/child/followup#1')]}};
  assert.throws(()=>outcome({...run,children:{b:child}},fixture,count),/follow-up/);
});

test('wait segments must reappear intact in the final live timeline',()=>{
  const track=timeline();
  const segment={...again,segment:true,record:{commitLog:again.record.commitLog.slice(2)}};
  track.inspect({...paused,segment:true});
  track.inspect(segment);
  const changed=structuredClone(end);
  changed.record.commitLog[3].runtimeStageId='altered#3';
  assert.throws(()=>track.inspect(changed),/prefix/);
  track.inspect(end);
});
test('child history keeps each reported phase of a visit exactly once',()=>{
  const track=timeline();
  const stage=empty('child#1');
  const bundle={...stage,phase:'repeat'};
  const row=log=>({...paused,children:{branch:{record:{commitLog:log}}}});
  track.inspect(row([stage]));
  assert.throws(()=>track.inspect(paused),/missing scope/);
  assert.throws(()=>track.inspect(row([empty('renamed#1')])),/prefix/);
  track.inspect(row([stage,bundle]));
  assert.throws(()=>track.inspect(row([stage,bundle,bundle])),/duplicate/);
});
test('the best-effort control needs both a call and a recorded visit',()=>{
  const fixture={kind:'chain',expect:{terminal:'complete',joins:1,followup:1}};
  const count={...calls,sibling:1,failed:1,followup:1,join:1};
  const row={state:{n:1,runs:{a:{partial:1}},joined:true},terminal:'complete',held:true,
    record:{commitLog:[seed,{runtimeStageId:'a#1',trace:[{path:'runs\u001fa\u001fpartial'}]},empty('join#1')]},
    children:{b:{record:{commitLog:[empty('followup#1')]}}}};
  outcome(row,fixture,count);
  assert.throws(()=>outcome(row,fixture,{...count,followup:0}),/follow-up calls/);
  assert.throws(()=>outcome({...row,children:{}},fixture,count),/follow-up record/);
});
test('a refusal must preserve the wait but does not consume an accepted visit ID',()=>{
  const track=timeline();
  track.inspect(paused);
  const attempt={...paused,terminal:'refused',record:{commitLog:[...paused.record.commitLog,empty('first#2')]}};
  assert.throws(()=>track.inspect({...attempt,record:{commitLog:[seed,empty('other#1')]}}),/prefix/);
  track.inspect(attempt);
  track.inspect(again);
  assert.throws(()=>track.inspect({...end,record:{commitLog:[...end.record.commitLog,empty('first#2')]}}),/duplicate/);
});
