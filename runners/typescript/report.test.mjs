import assert from 'node:assert/strict';
import test from 'node:test';
import { checkReport,load } from './bundle.mjs';
import { compare } from './compare.mjs';
import { readWithFoottrace } from './judge.mjs';

const data = load();
const header = {
  revision:'1'.repeat(40),platform:'synthetic control',engines:{test:'control'},
  readers:{example:'test'},claims:{test:[]}
};
// A checker control only. The adapter in a live run never has fixture answers.
const outputs = new Map(Object.values(data.core).map(c => [JSON.stringify(c.chart),c.expect]));
const fake = {core:chart => structuredClone(outputs.get(JSON.stringify(chart))),
  behavior:() => ({terminal:'complete',state:{}})};
const inspect = adapter => compare(data,header,{test:adapter},{example:readWithFoottrace});

test('a correct control passes and every absent, double or misclassified claim blocks a report',async () => {
  const {report,ok} = await inspect(fake);
  assert.ok(ok);
  for (const change of [
    r => r.results.shift(),
    r => r.results.push(r.results[0]),
    r => r.results[0].status = 'untested',
    r => r.results.at(-1).observation = {},
    r => r.results.at(-1).observation = {terminal:"complete"},
    r => r.results.at(-1).observation = {terminal:"paused",state:{}},
    r => r.results.at(-1).status = 'pass',
    r => r.results.find(row => row.check === 'behavior').status = 'pass',
    r => r.claims.test.push('integer-flow'),
    r => r.claims.test.push('no-case'),
    r => r.manifestSha256 = 'f'.repeat(64),
  ]) {
    const invalid = structuredClone(report);
    change(invalid);
    assert.throws(() => checkReport(invalid,data));
  }
});

test('same final answer, damaged read evidence fails only the affected record', async () => {
  const {report,ok} = await inspect({...fake,core:chart => {
    const output = fake.core(chart);
    if (JSON.stringify(chart) === JSON.stringify(data.core.sequence.chart)) output.record.commitLog[1].trace[0].readKeys = [];
    return output;
  }});
  assert.equal(ok,false);
  const failures = report.results.filter(r => ['error','fail'].includes(r.status));
  assert.equal(failures.length,1);
  const [row] = failures;
  assert.deepEqual([row.id,row.check,row.status],['sequence','record','fail']);
  assert.match(row.difference.path,/commitLog\[1\]/);
});

test('an adapter crash invalidates only its dependent checks',async () => {
  const {ok,report} = await inspect({...fake,core:chart => {
    if (JSON.stringify(chart) === JSON.stringify(data.core.loop.chart)) throw Error('controlled adapter crash');
    return fake.core(chart);
  }});
  assert.equal(ok,false);
  const errors = report.results.filter(r => r.status === 'error');
  assert.equal(errors.length,3);
  assert.ok(errors.every(r => r.id === 'loop' && r.writer === 'test'));
});

test('a claimed resume requires exactly one live and one fresh-process result',async () => {
  const {report} = await inspect(fake);
  const {id} = data.resumes[0];
  report.claims.test.push(id);
  const rows = report.results.filter(row => row.id === id);
  assert.deepEqual(rows.map(r => r.check).sort(),['resume-live','resume-restart']);
  for (const row of rows) row.status = 'pass';
  assert.ok(checkReport(report,data));
  for (const change of [
    r => r.results = r.results.filter(row => row.id !== id || row.check !== 'resume-live'),
    r => r.results.push(rows[1]),
    r => r.results.find(row => row.id === id).status = 'unsupported',
  ]) {
    const copy = structuredClone(report);
    change(copy);
    assert.throws(() => checkReport(copy,data));
  }
});
