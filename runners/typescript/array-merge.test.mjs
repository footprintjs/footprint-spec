import assert from 'node:assert/strict';
import {test} from 'node:test';
import {cases,chart,checkWrite,checkReplay,compareMerges,direct,expected,foottrace} from './array-merge/judge.mjs';
import {load,root} from './bundle.mjs';

const data = cases();
test('the array suite pins the base contract and keeps answers out of requests',()=>{
  load(root,data.base);
  assert.throws(()=>cases(JSON.stringify(data)),/array cases changed/);
  assert.throws(()=>cases('{"id":1,"id":2}'),/duplicate property/);
  const item = data.cases[0];
  const changed = {...item,after:{a:[999]}};
  assert.deepEqual(chart(item),chart(changed));
  const steps = chart(item);
  steps[1].ops[0].value.a.length=0;
  assert.deepEqual(item.patch.a,[1,1,2]);
});

test('array merge checks every direct and nested reference prefix',()=>{
  for(const item of data.cases) {
    const fixture = expected(item);
    checkWrite(item,fixture);
    checkReplay(item,foottrace(fixture.record),false);
    checkReplay(item,foottrace(direct(item)),true);
  }
});

test('reject old merge answers, wrong deltas, substituted sets and wrong intermediate states',()=>{
  for (const [id,bad] of [['new-list',[1,2]],['clear-list',[1,2]],['object-on-list',{extra:3}]]) {
    const item = data.cases.find(x=>x.id===id);
    const wrong = structuredClone(expected(item));
    wrong.state.box.a = bad;
    assert.throws(()=>checkWrite(item,wrong),/root\.state/);
    assert.throws(()=>checkReplay(item,[item.before,{a:bad}],true),/replayed/);
  }
  const item = data.cases[3];
  for (const mutate of [
    row=>{row.updates.box.a=[0,1,2];},
    row=>{row.trace[0].verb='set';},
    row=>{row.trace[0].path='wrong';},
    row=>{row.runtimeStageId='other#1';},
  ]) {
    const wrong = structuredClone(expected(item));
    mutate(wrong.record.commitLog[1]);
    assert.throws(()=>checkWrite(item,wrong),/commitLog/);
  }
  assert.throws(()=>checkReplay(item,[{},{},{box:item.after}],false),/replayed/);
});

test('an unavailable writer or reader never counts as an array pass',()=>{
  const stop=()=>{throw Error('adapter unavailable');};
  const {results,passed}=compareMerges([data.cases[0]],{broken:stop},{broken:stop});
  assert.equal(passed,false);
  assert.equal(results.length,3);
  assert.ok(results.every(row=>row.status!=='pass'));
});

test('a failed or paused chart cannot pass by writing the right final value',()=>{
  const item = cases().cases[0];
  const run = expected(item);
  checkWrite(item,{...run,terminal:'complete'});
  for (const terminal of ['failed','paused']) {
    assert.throws(()=>checkWrite(item,{...run,terminal}),/terminal/);
  }
});
