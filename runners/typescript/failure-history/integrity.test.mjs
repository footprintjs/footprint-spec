import {write} from '../test-records.mjs';
import {readWithFoottrace} from '../judge.mjs';
import {timeline} from './timeline.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {drive} from './drive.mjs';
import {checkRefusals,outcome} from './judge.mjs';

const empty = runtimeStageId => ({runtimeStageId,trace:[]});
const seed=write('seed#0','n',1);
const calls={seed:1,answered:0,sibling:0,failed:0,refused:0,join:0};
const wait=(state,log,answered)=>({state,prompt:'review',terminal:'paused',calls:{...calls,answered},
  coverage:'full',record:{initialState:{},commitLog:log}});
const paused=wait({n:1},[seed,empty('first#1')],0);
const again=wait({n:1,first:false},[...paused.record.commitLog,write('first#2','first',false),empty('second#3')],1);
const end={terminal:'complete',state:{n:1,first:false,second:null,joined:true},
  record:{initialState:{},commitLog:[...again.record.commitLog,write('second#4','second',null),write('join#5','joined',true)]},
  coverage:'full',calls:{...calls,answered:2,join:1}};

// Feed observations to the real driver using the same line protocol as the native probes.
const emit=`
  const rows=JSON.parse(process.argv[1]);
  const lines=require('node:readline').createInterface({input:process.stdin});
  let i;
  lines.on('line',line=>{
    const {save,answer}=JSON.parse(line);
    i??=save?.index??0;
    const step=rows[i++];
    const row=step.replies ? step.replies[answer] : step;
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
    record:{initialState:{},commitLog:[seed,write('a#1','runs.a.partial',1)]}};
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
    record:{commitLog:[seed,write('a#1','runs.a.partial',1),write('join#1','joined',true)]},
    children:{b:{state:{},record:{initialState:{},commitLog:[empty('hold#0'),empty('followup#1')]}}}};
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

test('the successful sibling must hold then follow up in one child without writing',()=>{
  const fixture={kind:'chain',expect:{terminal:'complete',joins:1,followup:1}};
  const count={...calls,sibling:1,failed:1,followup:1,join:1};
  const row={state:{n:1,runs:{a:{partial:1}},joined:true},terminal:'complete',held:true,
    record:{commitLog:[seed,write('a#1','runs.a.partial',1),empty('b#2'),write('join#5','joined',true)]},
    children:{b:{state:{},record:{initialState:{},commitLog:[empty('b/hold#3'),empty('b/followup#4')]}}}};
  outcome(row,fixture,count);
  for(const change of [
    log=>log.shift(), log=>log.reverse(), log=>log.push(empty('hold#8')),
    log=>log[0].phase='repeat', log=>log[0].trace.push({path:'hidden'}),
    log=>log[1].updates={hidden:1},log=>log[0].overwrite={hidden:1},
    (log,bad)=>bad.children.b.state={hidden:1},
    (log,bad)=>bad.record.commitLog.push(log.shift()),
    (log,bad)=>bad.children.other={state:{},record:{initialState:{},commitLog:[log.pop()]}}
  ]){
    const bad=structuredClone(row);
    change(bad.children.b.record.commitLog,bad);
    assert.throws(()=>outcome(bad,fixture,count));
  }
});

test('a completed sibling stays finished after live, full and partial restores',async()=>{
  const b=write('b#2','runs.b.ok',true);
  const a={runtimeStageId:'a#3',overwrite:{runs:{a:{answer:'yes',partial:1}}},
    trace:['answer','partial'].map(k=>({path:'runs\u001fa\u001f'+k,verb:'set'}))};
  const atPause={...wait({n:1,runs:{b:{ok:true}}},[seed,b,{...empty('b#2'),phase:'repeat'}],0),
    calls:{...calls,sibling:1},children:{b:{state:{ok:true},record:{initialState:{},commitLog:[write('b#0','ok',true)]}}}};
  for(const [mode,restored] of [['live','full'],['restart','full'],['restart','since-restore']]){
    const suffix=restored==='since-restore';
    const step={mode,answer:'yes'};
    const run=(first,last)=>drive({kind:'resumed',steps:[step],expect:{terminal:'failed',joins:0}},
      {forkFailure:'fail-fast'},{command:[process.execPath,'-e',emit,JSON.stringify([first,last])],restored},()=>({}));
    const last={terminal:'failed',state:{n:1,runs:{a:{partial:1,answer:'yes'},b:{ok:true}}},
      calls:{...(mode==='live'?atPause.calls:{...calls,seed:0}),answered:1,failed:1},coverage:restored,
      record:{initialState:suffix?atPause.state:{},commitLog:[...(suffix?[]:atPause.record.commitLog),a]}};
    // Native full-history workers keep the root. Only the segmented worker exposes branch scopes.
    const first=structuredClone(atPause);
    if(mode==='restart'&&!suffix) delete first.children;
    else last.children=suffix?{b:{state:{ok:true},record:{initialState:{ok:true},commitLog:[]}}}:atPause.children;
    await run(first,last);
    for(const entry of [{...b,runtimeStageId:'b#80'},empty('b#80'),{...empty('b#80'),phase:'repeat'},
      {...b,runtimeStageId:'other#80'}]){
      const wrong=structuredClone(last);
      wrong.record.commitLog.push(entry);
      await assert.rejects(run(first,wrong));
    }
    if(last.children){
      const wrong=structuredClone(last);
      wrong.children.b.record.commitLog.push(empty('b#80'));
      await assert.rejects(run(first,wrong));
    }
  }
});

test('a segment declaration cannot disappear at the second pause',async()=>{
  const first={...paused,segment:true,runID:'run',waitID:'one'};
  const second={...again,segment:true,runID:'run',waitID:'two',previous:'one',
    calls:{...again.calls,seed:0},coverage:'since-restore',
    record:{initialState:first.state,commitLog:again.record.commitLog.slice(2)}};
  const last={...end,calls:{...end.calls,seed:0},coverage:'since-restore',
    record:{initialState:first.state,commitLog:end.record.commitLog.slice(2)}};
  const run=row=>inspect([first,row,last],['restart','live'],{segments:true,restored:'since-restore'});
  await run(second);
  const {segment,runID,waitID,previous,...stripped}=second;
  await assert.rejects(run(stripped));
  for(const patch of [{waitID:[]},{segment:1},{waitID:1.5},{waitID:{}},{previous:'wrong'}])
    await assert.rejects(run({...second,...patch}));
});

test('a child cannot reveal a refused draft, even if no snapshot is promised',async()=>{
  const refusal={terminal:'refused',save:{index:1},calls:{...calls,refused:1},
    children:{leak:{state:{discard:true},record:{initialState:{},commitLog:[]}}}};
  const first={...paused,segment:true,runID:'r',waitID:'one'};
  const second={...again,segment:true,runID:'r',waitID:'two',previous:'one',calls:{...again.calls,refused:1},
    record:{initialState:first.state,commitLog:again.record.commitLog.slice(2)}};
  const last={...end,calls:{...end.calls,refused:1}};
  for(const segments of [true,false]){
    const rows=segments?[first,refusal,second,last]:[paused,{...paused,...refusal},
      {...again,calls:second.calls},last];
    const run=input=>drive({kind:'questions',steps:[{mode:'live',answer:'invalid',refused:true},
      {mode:'live',answer:false},{mode:'live',answer:null}],expect:{terminal:'complete',joins:1}},
      {forkFailure:'fail-fast'},{command:[process.execPath,'-e',emit,JSON.stringify(input)],restored:'full',segments},()=>({}));
    const valid=structuredClone(rows);
    delete valid[1].children;
    await run(valid);
    await assert.rejects(run(rows),/child/);
  }
});

test('the same restored wait may have no history or expose a refusal before retry',async()=>{
  const fixture={kind:'questions',steps:[{mode:'restart',answer:'invalid',refused:true},
    {mode:'restart',answer:false},{mode:'live',answer:null}],expect:{terminal:'complete',joins:1}};
  const first={...paused,segment:true,runID:'run',waitID:'one'};
  const suffix=row=>({...row,calls:{...row.calls,seed:0},coverage:'since-restore',
    record:{initialState:first.state,commitLog:row.record.commitLog.slice(2)}});
  const second={...suffix(again),segment:true,runID:'run',waitID:'two',previous:'one'};
  const run=async history=>{
    const invalid={terminal:'refused',save:{index:1},calls:{...calls,seed:0,refused:1},...history};
    const rows=[first,{replies:{invalid,false:second}},suffix(end)];
    const seen=[];
    const result=await drive(fixture,{forkFailure:'fail-fast'},{
      command:[process.execPath,'-e',emit,JSON.stringify(rows)],restored:'since-restore',segments:true
    },row=>{seen.push(row.terminal);return readWithFoottrace(row);});
    assert.deepEqual(seen,history ? ['paused','refused','paused','complete'] : ['paused','paused','complete']);
    assert.equal(result.segments.length,2);
    assert.equal(result.refusals[0].unchangedWait,true);
    checkRefusals(result,fixture);
    return result.refusals[0];
  };
  assert.equal((await run()).points,undefined);
  const snapshot=(state,commitLog)=>({state,coverage:'since-restore',children:{},
    record:{initialState:first.state,commitLog}});
  const clean=snapshot(first.state,[]);
  assert.deepEqual((await run(clean)).points.root,[first.state]);
  const draft=write('first#2','discard',true);
  await assert.rejects(run(snapshot({n:1,discard:true},[draft])),/refused draft in immediate snapshot/);
  const undo={runtimeStageId:'first#3',trace:[{path:'discard',verb:'delete'}]};
  await assert.rejects(run(snapshot(first.state,[draft,undo])),/refused draft in replay/);
  await assert.rejects(run({...clean,coverage:'full'}),/history declaration/);
  await assert.rejects(run({state:first.state}));
  await assert.rejects(run({record:clean.record,coverage:clean.coverage}));
});

test('pause counters cannot claim side effects that disappear on completion',async()=>{
  for(const field of ['sibling','refused','followup']){
    const bad={...again,calls:{...again.calls,[field]:1}};
    await assert.rejects(inspect([paused,bad,end]));
  }
});
