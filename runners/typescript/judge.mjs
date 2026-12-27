import assert from 'node:assert/strict';
import { stateAt } from 'foottrace';

import { scopes } from './scopes.mjs';
const equal = (observed,expected,path) => assert.deepEqual(observed,expected,path);

export function execution(actual,expected) {
  if (Object.hasOwn(actual,'terminal')) equal(actual.terminal,'complete','terminal');
  equal(Object.keys(scopes(actual)).sort(),Object.keys(scopes(expected)).sort(),'child scopes');
  for (const [name,scope] of Object.entries(scopes(expected))) {
    const received = scopes(actual)[name];
    equal(received.state,scope.state,name+'.state');
  }
}

function portable(entry) {
  const {stage,stageId,idx,...saved} = entry;
  if (Array.isArray(saved.redactedPaths) && saved.redactedPaths.length === 0) delete saved.redactedPaths;
  for (const key of ['updates','overwrite']) {
    const value = saved[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length) delete saved[key];
  }
  return saved;
}

// Translate delivery positions to fixture positions. Only the head of each
// unfinished chain is eligible. The next ordinary event stays behind the join.
function positions(log, expected, parallel) {
  assert.ok(Array.isArray(log),'commitLog must be an array');
  equal(log.length,expected.length,'commit count');
  const order = expected.map((_,i) => i);
  if (!parallel) return order;
  const pending = structuredClone(parallel.chains);
  const end = parallel.start + pending.flat().length;
  for (let i = parallel.start; i < end; i++) {
    const entry = log[i];
    const chain = pending.find(([head]) => head !== undefined &&
      expected[head].runtimeStageId === entry.runtimeStageId && expected[head].phase === entry.phase);
    assert.ok(chain,'illegal parallel event at '+i);
    order[i] = chain.shift();
  }
  return order;
}

export function record(actual,fixture,steps) {
  const observed = scopes(actual);
  equal(Object.keys(observed).sort(),Object.keys(scopes(fixture.expect)).sort(),'record scopes');
  for (const [name,scope] of Object.entries(scopes(fixture.expect))) {
    const got = observed[name].record;
    const wanted = scope.record;
    equal(got.initialState,wanted.initialState,name+'.initialState');
    const order = positions(got.commitLog,wanted.commitLog,name === 'root' && steps.parallel);
    order.forEach((index,i) => {
      equal(portable(got.commitLog[i]),wanted.commitLog[index],name+'.commitLog['+i+']');
    });
  }
}

export function readWithFoottrace(actual) {
  return Object.fromEntries(Object.entries(scopes(actual)).map(([name,{record}]) => {
    const states = record.commitLog.map((_,i) => {
      const point = stateAt(record,i);
      equal(point.skipped,undefined,name+'.skipped['+i+']');
      return point.state;
    });
    return [name,[record.initialState,...states]];
  }));
}

function expectedStates(log,expected,steps,name) {
  const states = structuredClone(steps[name]);
  const parallel = name === 'root' && steps.parallel;
  const order = positions(log,expected.commitLog,parallel);
  if (parallel) {
    const seen = new Set();
    const heads = parallel.chains.map(chain => chain[0]);
    for (let i=parallel.start; i<parallel.start+parallel.chains.flat().length; i++) {
      seen.add(order[i]);
      states[i] = parallel.states[heads.filter(h => seen.has(h)).join(',')];
    }
  }
  return [expected.initialState,...states];
}

export function replay(observed,actual,fixture,steps) {
  equal(Object.keys(observed).sort(),Object.keys(scopes(fixture.expect)).sort(),'reader scopes');
  for (const [name,scope] of Object.entries(scopes(fixture.expect))) {
    const log = scopes(actual)[name].record.commitLog;
    const wanted = expectedStates(log,scope.record,steps,name);
    assert.ok(Array.isArray(observed[name]),name+'.positions must be an array');
    equal(observed[name].length,wanted.length,name+'.length');
    wanted.forEach((state,i) => equal(observed[name][i],state,name+'.after('+i+')'));
  }
}

export function scenario(actual,{expect,answers}) {
  if (answers) {
    assert.ok(Array.isArray(actual.prompts),'prompts must be an array');
    equal([...actual.prompts].sort(),answers.map(a => a.prompt).sort(),'prompts');
  }
  for (const [key,value] of Object.entries(expect)) {
    if (key === 'joined') {
      const log = actual.record.commitLog;
      assert.ok(Array.isArray(log),'commitLog must be an array');
      // No join alone cannot distinguish this deliberate error from an
      // unrelated failure before either branch even started.
      const b = actual.state.runs?.b;
      if (!value) equal(actual.state,{n:1,runs:{a:{partial:1},...(b===undefined?{}:{b:{ok:true}})}},'failed state');
      const partial = log.flatMap(entry => (entry.trace ?? [])
        .filter(t => t.path==='runs\u001fa\u001fpartial').map(() => entry.runtimeStageId.split('#')[0]));
      equal(partial,['a'],'pre-error write');
      const visits = log.filter(b => b.runtimeStageId.split('#')[0] === 'join');
      equal(visits.length,value ? 1 : 0,'join visits');
      if (value) equal(actual.state.joined,true,'joined');
      else equal(Object.hasOwn(actual.state,'joined'),false,'join must not run');
    } else equal(actual[key],value,key);
  }
}
