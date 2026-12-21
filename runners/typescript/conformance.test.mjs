import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import Ajv from 'ajv';
import { execute } from './execute.mjs';
import { verify } from './verify.mjs';

const root = new URL('../../', import.meta.url);
const read = name => JSON.parse(readFileSync(new URL(name, root), 'utf8'));
const validate = new Ajv({ strict: true, strictTuples: false }).compile(read('schema.json'));
const files = readdirSync(new URL('cases/', root)).filter(name => name.endsWith('.json'));
assert.ok(files.length, 'no conformance cases found');

for (const file of files) {
  const fixture = read('cases/' + file);
  test(file, async () => {
    assert.ok(validate(fixture), JSON.stringify(validate.errors));
    assert.equal(file, fixture.id + '.json');
    verify(await execute(fixture.chart), fixture);
  });
}

test('fork-join accepts either sibling finishing first', async () => {
  const fixture = read('cases/fork-join.json');
  for (const [slow, fast] of [['left', 'right'], ['right', 'left']]) {
    const result = await execute(fixture.chart, slow);
    assert.equal(result.record.commitLog[1].runtimeStageId.split('#')[0], fast);
    verify(result, fixture);
  }
});

test('the join cannot move ahead of a sibling or reverse the steps within it', async () => {
  const fixture = read('cases/fork-join.json');
  const result = structuredClone(await execute(fixture.chart, 'right'));
  const log = result.record.commitLog;
  const last = log.pop();
  log.splice(2, 0, last);
  assert.throws(() => verify(result, fixture), /recorded writes/);
  log.push(...log.splice(2, 1));
  [log[1], log[2]] = [log[2], log[1]];
  assert.throws(() => verify(result, fixture), /recorded writes/);
});

test('a matching final state cannot hide changed per-write read evidence', async () => {
  const fixture = read('cases/sequence.json');
  const result = structuredClone(await execute(fixture.chart));
  result.record.commitLog[1].trace[0].readKeys = [];
  assert.throws(() => verify(result, fixture), /recorded writes/);
});

test('the schema rejects an unknown operation and a delete with a value', () => {
  const fixture = read('cases/scope-writes.json');
  const ops = fixture.chart[1].ops;
  ops.push({ op: 'erase', key: 'example' });
  assert.equal(validate(fixture), false);
  ops.pop();
  ops.push({ op: 'delete', key: 'example', value: null });
  assert.equal(validate(fixture), false);
});
