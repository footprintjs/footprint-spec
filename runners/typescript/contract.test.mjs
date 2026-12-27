import {write} from './test-records.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, validate, parse, checkReport, verifyDigest } from './bundle.mjs';
import { execution, record, replay, readWithFoottrace, scenario } from './judge.mjs';

const data = load();
const original = id => structuredClone(data.core[id].expect);
const check = (id, result) => record(result, data.core[id], data.prefixes[id]);

test('the frozen candidate includes every core and extension exactly once', () => {
  assert.equal(Object.keys(data.core).length, 9);
  assert.equal(data.scenarios.length, 11);
  for (const [id, fixture] of Object.entries(data.core)) {
    execution(fixture.expect, fixture.expect);
    check(id, fixture.expect);
    replay(readWithFoottrace(fixture.expect), fixture.expect, fixture, data.prefixes[id]);
  }
});

test('broken test data and incompatible manifests stop the job', () => {
  for (const change of [
    x => x.manifest.version = '2.0.0',
    x => x.manifest.cases.pop(),
    x => x.manifest.cases[0] = x.manifest.cases[1],
    x => x.manifest.cases[0].file = '../not-a-case.json',
    x => x.manifest.settings.writes = 'full',
    x => delete x.core.sequence,
    x => x.core.loop.chart[2].loopTo = 'missing',
    x => x.core.sequence.chart[1].id = 'load',
    x => x.core['decider-fallback'].chart[1].fallback = 'missing',
    x => x.scenarios.push(x.scenarios[0]),
    x => delete x.scenarios[3].resume.answer,
    x => x.scenarios.at(-1).expect = {terminal:'complete'},
    x => x.prefixes.loop.root.pop(),
    x => x.prefixes['fork-join'].parallel.chains[0][1] = 3,
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.throws(() => validate(altered), String(change));
  }
  assert.throws(() => verifyDigest('changed', data.manifest.files['schema.json']));
  for (const bad of ['{"n":1,"n":2}', '{"n":0,"\\u006e":1}', '9007199254740992', '1.25']) {
    assert.throws(() => parse(bad));
  }
  assert.equal(parse('-0'), 0);
});

function* permutations(items) {
  if (!items.length) yield [];
  for (const value of items) {
    for (const tail of permutations(items.filter(i => i !== value))) yield [value, ...tail];
  }
}

test('accept exactly six of 120 fork orders including every legal interleaving', () => {
  const {id, fixed, permute, accept} = data.controls.orders;
  let good = 0, bad = 0;
  for (const order of permutations(permute)) {
    const outcome = original(id);
    outcome.record.commitLog = [...fixed, ...order].map(i => outcome.record.commitLog[i]);
    if (accept.some(list => list.join() === order.join())) {
      check(id, outcome);
      replay(readWithFoottrace(outcome), outcome, data.core[id], data.prefixes[id]);
      good++;
    } else {
      assert.throws(() => check(id, outcome));
      bad++;
    }
  }
  assert.deepEqual([good,bad], [6,114]);
});

for (const defect of data.controls.defects) {
  const {id, check: area, path} = defect;
  test('reject ' + id + ' ' + area + ' defect at ' + path, () => {
    const actual = original(id);
    const states = structuredClone(readWithFoottrace(actual));
    const keys = path.slice(1).split('/');
    const last = keys.pop();
    const obj = keys.reduce((o,k) => o[k], area === 'replay' ? states : actual);
    if (defect.remove) delete obj[last];
    else obj[last] = defect.replace;
    const run = {
      execution: () => execution(actual, data.core[id].expect),
      record: () => check(id, actual),
      replay: () => replay(states, actual, data.core[id], data.prefixes[id]),
    };
    assert.throws(run[area], {name:'AssertionError'});
  });
}

test('resume cannot skip the prompt or repeat work even with a correct final state', () => {
  const item = data.scenarios.find(s => s.id === 'approval-null');
  const observed = structuredClone(item.expect);
  scenario(observed, item);
  assert.throws(() => scenario({...observed,calls:[2,1,1]},item));
  assert.throws(() => scenario({...observed,prompt:null},item));
  assert.throws(() => scenario({...observed,state:{n:0}},item));
});

test('a missing result or incomplete report cannot pass', () => {
  assert.throws(() => checkReport({},data));
});

test('a child cannot shadow the real root for execution, records or either reader', async () => {
  const {readWithRust} = await import('./adapters.mjs');
  const valid = original('sequence');
  const damaged = {state:{units:999},record:{initialState:{},commitLog:[]},children:{root:valid}};
  assert.throws(() => execution(damaged,valid), /scope/);
  assert.throws(() => check('sequence',damaged), /scope/);
  assert.throws(() => readWithFoottrace(damaged), /scope/);
  assert.throws(() => readWithRust('should-never-run',damaged), /scope/);
  assert.throws(() => execution({...valid,children:[]},valid));
  assert.throws(() => execution({...valid,terminal:null},valid));
  assert.throws(() => check('sequence',{...valid,record:{initialState:{},commitLog:{...valid.record.commitLog,length:3}}}));
});

test('failure policies check join visits, even if the state marker is missing', () => {
  const strict = data.scenarios.find(s => s.id === 'fork-propagate');
  const best = data.scenarios.find(s => s.id === 'fork-best-effort');
  const event = {runtimeStageId:'join#3'};
  const stopped = {state:{n:1,runs:{a:{partial:1}}},terminal:'failed',
    record:{commitLog:[write('seed#0','n',1),write('a#1','runs.a.partial',1)]}};
  const log = stopped.record.commitLog;
  scenario(stopped,strict);
  assert.throws(() => scenario({...stopped,record:{commitLog:[...log,event]}},strict));
  assert.throws(() => scenario({...best.expect,record:{commitLog:log}},best));
  assert.throws(() => scenario({...best.expect,record:{commitLog:[...log,event,event]}},best));
});
