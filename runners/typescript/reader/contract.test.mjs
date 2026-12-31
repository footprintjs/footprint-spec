import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../json.mjs';
import { loadChecks, requests, compare, readSuite, allChecks } from './contract.mjs';
import { javascript } from './reference.mjs';

const checks = loadChecks();
const payload = requests(checks);
const perfect = checks.map(({id, expected:answer}) => ({id, answer}));
const item = perfect.findIndex(v => v.answer.during?.length === 2);
test('the request reveals no answer or allowed deviations', () => {
  assert.equal(checks.length,98);
  assert.equal(payload.length,checks.length);
  for (const q of payload) {
    assert.deepEqual(Object.keys(q).sort(), ['id','question','record']);
    assert.equal(typeof q.record, 'string');
    assert.ok(Array.isArray(decode(q.record).commitLog));
  }
  assert.equal(compare(checks,[...perfect].reverse()).matches, checks.length);
});
test('reject a damaged bundle and duplicate property names', () => {
  assert.throws(() => readSuite('[]', {sha256:'0'.repeat(64)}), /digest/);
  assert.throws(() => decode('[{"id":1,"\\u0069d":2}]'), /duplicate/);
});
test('missing, extra, duplicated and malformed replies are never credited', () => {
  for (const bad of [null,perfect.slice(1),[...perfect,perfect[0]],
    [...perfect.slice(1),perfect[1]], [...perfect.slice(1),{id:'unknown',answer:{}}],
    [...perfect.slice(1),{...perfect[0],extra:1}]]) assert.throws(() => compare(checks,bad));
});
test('a bad source, reversed order, lost gap, wrong type or extra payload fails', () => {
  assert.notEqual(item,-1);
  for(const change of [{during:[1,0]},{before:'0'},{before:2},{value:99},{recorded:false}]) {
    const rows = structuredClone(perfect);
    Object.assign(rows[item].answer,change);
    assert.equal(compare(checks,rows).unexpected,1);
  }
  const rows = structuredClone(perfect);
  rows.find(v => v.answer.gaps?.length).answer.gaps = [];
  assert.equal(compare(checks,rows).unexpected,1);
});
test('the pinned reader matches every expected answer without exceptions', () => {
  const all = allChecks();
  assert.equal(all.length,368);
  const inputs = requests(all);
  for (const row of inputs) assert.deepEqual(Object.keys(row).sort(),['id','question','record']);
  const report = compare(all,inputs.map(javascript));
  assert.equal(report.unexpected,0, JSON.stringify(report.differences));
  assert.equal(report.matches,all.length);
});

test('a historical exception cannot silently excuse a changed answer', () => {
  const rows = structuredClone(perfect);
  const wrong = {error:'wrong'};
  const known = new Map([[rows[0].id,{label:'synthetic',answer:wrong}]]);
  rows[0].answer = wrong;
  assert.equal(compare(checks,rows,known).unexpected,0);
  assert.equal(compare(checks,rows).unexpected,1);
  assert.equal(compare(checks,perfect,known).unexpected,1);
  rows[0].answer = {error:'other'};
  assert.equal(compare(checks,rows,known).unexpected,1);
});

test('adapter checks exact read names and only warns through the last possible look', () => {
  const q = payload.find(x => x.id === 'pinned/earlier');
  const record = JSON.parse(q.record);
  const source = () => javascript({...q,record:JSON.stringify(record)}).answer;
  const [seed,bump,copy] = record.commitLog;
  const target = {before:0,during:[],initial:'absent',recorded:true,gaps:[]};
  assert.deepEqual(source(),target);
  bump.redactedPaths = ['units'];
  assert.deepEqual(source(),target);
  delete bump.redactedPaths;
  bump.trace[0].verb = 'bad';
  assert.deepEqual(source(),target);
  bump.trace[0].verb = 'set';
  seed.idx = 10;
  bump.idx = 11;
  delete copy.idx;
  copy.beganAt = 11;
  assert.deepEqual(source(),target);
  for (const bad of ['not-units',{},[{},'not-units']]) {
    copy.trace[0].readKeys = bad;
    assert.deepEqual(source(),{...target,recorded:false,gaps:['unconfirmed-read']});
  }
});
