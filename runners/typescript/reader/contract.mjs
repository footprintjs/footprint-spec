import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { decode } from '../json.mjs';

const root = new URL('../../../reader/0.1.0/', import.meta.url);
const pin = '50d8b7a0d038946c9eb77b76502f7f5ccf2be4401fe585c680b6e4275d478bdb';
const read = name => readFileSync(new URL(name,root),'utf8');
function verify(raw, digest) {
  assert.equal(createHash('sha256').update(raw).digest('hex'),digest,'reader digest mismatch');
  return decode(raw,{portable:true});
}
export function readSuite(raw, entry) {
  const groups = verify(raw,entry.sha256);
  assert.equal(groups.length,entry.records);
  const checks = groups.flatMap(({id:group,record,checks}) => {
    assert.match(group,/^[a-z0-9-]+$/);
    assert.ok(Array.isArray(record.commitLog) && checks.length);
    return checks.map(({id,question,expected}) => {
      assert.match(id,/^[a-z0-9-]+$/);
      assert.ok(['state','lastWriter','readSources','unchangedWrites'].includes(question.kind));
      assert.ok(expected && typeof expected === 'object');
      return {id:group+'/'+id,record:JSON.stringify(record),question,expected};
    });
  });
  assert.equal(checks.length,entry.checks);
  return checks;
}
export function loadChecks() {
  const manifest = verify(read('manifest.json'),pin);
  assert.equal(manifest.version,'0.1.0');
  verify(read('../../manifest.json'),manifest.engineManifestSha256);
  const checks = manifest.suites.flatMap(entry => readSuite(read(entry.file),entry));
  assert.equal(new Set(checks.map(c => c.id)).size,checks.length,'duplicate question');
  return checks;
}
export function requests(checks) {
  return checks.map(({id,record,question}) => ({id,record,question}));
}

// No wildcard exemptions. A vanished deviation means the observation needs review too.
export function compare(checks, replies, known = new Map()) {
  assert.ok(Array.isArray(replies));
  assert.equal(replies.length,checks.length,'reply count');
  const answers = new Map();
  for (const row of replies) {
    assert.deepEqual(Object.keys(row).sort(),['answer','id']);
    assert.ok(!answers.has(row.id),'duplicate reply '+row.id);
    answers.set(row.id,row.answer);
  }
  const differences = [], stale = new Set(known.keys());
  let unexpected = 0;
  for (const {id,expected} of checks) {
    assert.ok(answers.has(id),'no reply for '+id);
    const actual = answers.get(id);
    if (equal(actual,expected)) continue;
    const issue = known.get(id);
    const observed = issue && equal(actual,issue.answer);
    stale.delete(id);
    if (!observed) unexpected++;
    differences.push({id,expected,actual,issue:observed ? issue.label : null});
  }
  return {checks:checks.length,matches:checks.length-differences.length,differences,
    stale:[...stale],unexpected:unexpected+stale.size};
}
