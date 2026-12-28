import {write} from '../test-records.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {policy,outcome,history,validateChain,checkRefusals,pause} from './judge.mjs';

const settings={forkFailure:'fail-fast'};
const strict={kind:'fork',expect:{terminal:'failed',joins:0}};
const calls={seed:1,answered:0,sibling:0,refused:0,failed:1,join:0};
const seed=write('seed#0','n',1);
const failed=()=>({state:{n:1,runs:{a:{partial:1}}},terminal:'failed',
  record:{initialState:{},commitLog:[structuredClone(seed),
    write('a#1','runs.a.partial',1)]}});
test('inherit, override and reject unknown or absent bundle policies',()=>{
  assert.equal(policy({},settings),'fail-fast');
  assert.equal(policy({policy:'best-effort'},settings),'best-effort');
  assert.equal(policy({},{forkFailure:'best-effort'}),'best-effort');
  assert.throws(()=>policy({policy:'unknown'},settings));
  assert.throws(()=>policy({policy:null},settings));
  assert.throws(()=>policy({},{}));
});
test('allow either legal order, reject missing, duplicated or misplaced branch writes',()=>{
  outcome(failed(),strict,calls);
  const sibling=failed();
  sibling.state.runs.b={ok:true};
  sibling.record.commitLog.push(write('b#2','runs.b.ok',true));
  outcome(sibling,strict,{...calls,sibling:1});
  for(const change of [r=>delete r.state.runs.a,r=>r.record.commitLog.pop(),
    r=>r.state.partial=1,r=>r.record.commitLog.push(r.record.commitLog[1]),
    r=>r.terminal='complete',r=>r.state.joined=true,
    r=>r.record.commitLog.push({runtimeStageId:'join#3'})]){
    const row=failed(); change(row);
    assert.throws(()=>outcome(row,strict,calls));
  }
  assert.throws(()=>outcome(failed(),strict,{...calls,failed:0}));
  assert.throws(()=>outcome(failed(),strict,{...calls,join:1}));
});
test('late test requires a real attempt and a stable record',()=>{
  const late={...strict,kind:'late'};
  const row={...failed(),closed:true,attempted:true};
  const observed={...calls,sibling:1};
  outcome(row,late,observed);
  for(const patch of [{closed:false},{attempted:false}]){
    assert.throws(()=>outcome({...row,...patch},late,observed));
  }
  row.record.commitLog.push({runtimeStageId:'b#2',trace:[{path:'runs\u001fb\u001flate'}]});
  assert.throws(()=>outcome(row,late,observed));
});
test('the earlier sibling must actually have finished before answering',()=>{
  const row={terminal:'paused',prompt:'review',state:{n:1,runs:{b:{ok:true}}},
    record:{initialState:{},commitLog:[seed,write('b#2','runs.b.ok',true)]}};
  const before={...calls,failed:0,sibling:1};
  pause(row,{kind:'resumed'},0,before);
  assert.throws(()=>pause(row,{kind:'resumed'},0,{...before,sibling:0}));
  delete row.state.runs.b;
  assert.throws(()=>pause(row,{kind:'resumed'},0,before));
});
test('reject invented history, missing prefix and duplicate seed',()=>{
  const boundary={state:{n:1},record:{initialState:{},commitLog:[seed]}};
  const full={...failed(),coverage:'full'};
  history(full,boundary,'full');
  for(const mutate of [r=>r.record.commitLog.shift(),r=>r.record.commitLog.push(seed),
    r=>r.record.commitLog[0].trace=[],r=>r.coverage=undefined]){
    const row=structuredClone(full); mutate(row);
    assert.throws(()=>history(row,boundary,'full'));
  }
  const part={coverage:'since-restore',record:{initialState:{n:1},commitLog:[]}};
  history(part,boundary,'since-restore');
  assert.throws(()=>history({...part,coverage:'full'},boundary,'full'));
  assert.throws(()=>history(part,undefined,'since-restore'));
  part.record.initialState={};
  assert.throws(()=>history(part,boundary,'since-restore'));
});
test('do not join unrelated, reordered, missing, duplicate or overlapping pieces',()=>{
  const chain=[{run:'A',id:1,previous:null,start:0,end:2,state:{n:1}},
    {run:'A',id:2,previous:1,start:2,end:3,base:{n:1}}];
  validateChain(chain);
  assert.throws(()=>validateChain(chain.toReversed()));
  for(const patch of [{run:'B'},{id:1},{previous:4},{start:1},{start:3},{base:{}}]){
    assert.throws(()=>validateChain([chain[0],{...chain[1],...patch}]));
  }
});
test('a corrected answer cannot hide a discarded edit exposed earlier',()=>{
  const fixture={steps:[{refused:true}]};
  const attempt={unchangedWait:true,before:{n:1},visible:{state:{n:1},record:{commitLog:[]}}};
  const inspect=()=>checkRefusals({refusals:[attempt]},fixture);
  inspect();
  attempt.visible.state.discard=true;
  assert.throws(inspect);
  delete attempt.visible.state.discard;
  attempt.visible.record.commitLog.push({trace:[{path:'discard'}]});
  assert.throws(inspect);
  assert.throws(()=>checkRefusals({refusals:[]},fixture));
});
test('a refused edit cannot hide in an untraced payload',()=>{
  for(const key of ['overwrite','updates']){
    const entry={runtimeStageId:'first#2',trace:[],[key]:{discard:true}};
    const attempt={unchangedWait:true,before:{n:1},visible:{state:{n:1},record:{commitLog:[entry]}}};
    assert.throws(()=>checkRefusals({refusals:[attempt]},{steps:[{refused:true}]}),/discard/);
  }
});
test('the cancelled child never publishes a late edit, even one it then removes',()=>{
  const late={...strict,kind:'late'};
  const row={...failed(),closed:true,attempted:true};
  const check=()=>outcome(row,late,{...calls,sibling:1});
  check();
  const b={state:{},record:{initialState:{},commitLog:[]}};
  row.children={b};
  check();
  b.state.late=true;
  b.record.commitLog.push({runtimeStageId:'b#0',trace:[{path:'late'}],overwrite:{late:true}});
  assert.throws(check);
  delete b.state.late;
  b.record.commitLog.push({runtimeStageId:'b#1',trace:[{path:'late',verb:'delete'}]});
  assert.throws(check);
});

test('the branch that failed must own the recorded pre-error write',()=>{
  const row=failed();
  outcome(row,strict,calls);
  row.record.commitLog[1].runtimeStageId='b#1';
  assert.throws(()=>outcome(row,strict,calls));
});

test('both sibling names describe a single completed visit',()=>{
  const b=write('b#2','runs.b.ok',true);
  const child={state:{ok:true},record:{initialState:{},commitLog:[write('b#0','ok',true)]}};
  const check=children=>pause({terminal:'paused',prompt:'review',state:{n:1,runs:{b:{ok:true}}},
    record:{initialState:{},commitLog:[seed,b]},children},{kind:'resumed'},0,{...calls,failed:0,sibling:1});
  check({b:child});
  check({'b#2:child':child});
  child.record.commitLog.push({runtimeStageId:'b#1',trace:[{path:'ok'}]});
  assert.throws(()=>check({'b#2:child':child}));
  child.record.commitLog.pop();
  assert.throws(()=>check({b:child,'b#2:child':child}));
});
