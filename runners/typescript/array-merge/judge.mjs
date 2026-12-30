import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stateAt} from 'foottrace';
import {parse, sha} from '../bundle.mjs';
import {record} from '../judge.mjs';

export const digest = '2e4675063f5d3d45bf425aa64721c39c4c1a740c710f32baadb3c71d5593f904';

export function cases(raw = readFileSync(new URL('./cases.json',import.meta.url),'utf8')) {
  const data = parse(raw);
  assert.equal(sha(raw),digest,'array cases changed');
  assert.equal(data.version,'0.1.0');
  assert.equal(data.cases.length,11);
  assert.equal(new Set(data.cases.map(item=>item.id)).size,11);
  for (const {patch} of data.cases) assert.equal(Object.keys(patch).length,1);
  return data;
}

// Only send operations to the chart adapter. Expected values stay here.
export function chart({before,patch}) {
  return structuredClone([
    {id:'seed',ops:[{op:'set',key:'box',value:before}]},
    {id:'patch',ops:[{op:'merge',key:'box',value:patch}]},
  ]);
}

function write(id, path, verb, delta) {
  return {runtimeStageId:id,trace:[{path,verb,readKeys:[]}],
    [verb === 'set' ? 'overwrite' : 'updates']:delta};
}

export function expected({before,patch,after}) {
  return {state:{box:after},record:{initialState:{},commitLog:[
    write('seed#0','box','set',{box:before}),
    write('patch#1','box','merge',{box:patch}),
  ]}};
}

export function direct({before,patch}) {
  return {initialState:before,commitLog:[
    write('patch#0',Object.keys(patch)[0],'merge',patch),
  ]};
}

export function checkWrite(item, actual) {
  const expect = expected(item);
  assert.deepEqual(actual.state,expect.state,'live state');
  record(actual,{expect},{});
}

export function foottrace(saved) {
  return Array.from({length:saved.commitLog.length+1},(_,count) => {
    const point = stateAt(saved,count-1);
    assert.equal(point.skipped,undefined,'skipped an operation');
    return point.state;
  });
}

export function checkReplay(item,points,isDirect) {
  const {before,after} = item;
  const wanted = isDirect ? [before,after] : [{},{box:before},{box:after}];
  assert.deepEqual(points,wanted,'replayed states');
}

// Keep the two reader outcomes separate. A failed writer can still
// produce useful diagnostic evidence but never earns a passing verdict.
export function compareMerges(items,writers,readers) {
  const results = [];
  const evidence = [];
  function verify(row,fn) {
    try {
      fn();
      results.push({...row,status:'pass'});
    } catch (error) {
      const message = error.stderr?.toString().trim() || error.message;
      results.push({...row,status:error.code==='ERR_ASSERTION'?'fail':'error',
        reason:message.split('\n')[0],expected:error.expected,observed:error.actual});
    }
  }
  for (const item of items) {
    const {id} = item;
    for (const [writer,invoke] of [['fixture',null],...Object.entries(writers)]) {
      const sample = {id,writer,replays:{}};
      evidence.push(sample);
      const fixture = writer==='fixture';
      if (fixture) sample.record = direct(item);
      else verify({id,writer},()=>{
        sample.run = invoke(chart(item));
        checkWrite(item,sample.run);
      });
      for (const [reader,replay] of Object.entries(readers)) {
        verify({id,writer,reader},()=>{
          const saved = fixture ? sample.record : sample.run?.record;
          assert.ok(saved,'writer did not produce a record');
          const points = replay(structuredClone(saved));
          sample.replays[reader] = points;
          checkReplay(item,points,fixture);
        });
      }
    }
  }
  return {results,evidence,passed:results.every(r=>r.status==='pass')};
}
