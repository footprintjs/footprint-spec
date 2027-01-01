import { timing } from './timing.mjs';
import { createRequire } from 'node:module';
import { readFileSync, realpathSync } from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
// Engine cases use their own compatible peer. This adapter loads only the
// exact reader package named by the separate npm alias in the same lock.
const readerRoot = new URL('../node_modules/foottrace-reader/', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json',readerRoot),'utf8'));
const project = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
assert.equal(pkg.name,'foottrace');
export const foottrace = pkg.version;
assert.equal(project.devDependencies['foottrace-reader'],'npm:foottrace@'+foottrace);
assert.equal(require.resolve('foottrace-reader'),realpathSync(new URL(pkg.main,readerRoot)));
const { stateAt, findLastWriter, findReadSources, findUnchangedWrites } = require('foottrace-reader');
const delim = '\u001f';
const utf8 = (a,b) => Buffer.compare(Buffer.from(a),Buffer.from(b));

// Check the reader alone. isCommitBundle checks shape but accepts missing
// operands. The pinned stateAt reports both malformed data and failures
// applying a valid edit. Only the latter leave the recorded read intact.
function readableCommit(row) {
  const [gap] = stateAt({commitLog:[row]},0).skipped ?? [];
  return !gap || gap.reason === 'invalid list field or non-contiguous array edit';
}

// The JS method answers a hypothetical question. Record separate observations
// about the question and quality of the input without changing writer positions.
function sources(record, at, key) {
  const log = record.commitLog;
  const row = log[at];
  const {before,during,initialStatePresence:initial,absenceReason,redacted} =
    findReadSources(log,at,key,{source:'saved',initialState:record.initialState});
  const stage = row?.runtimeStageId;
  const continuation = typeof stage === 'string' && log.slice(0,at).some(c => c?.runtimeStageId === stage);
  const readable = readableCommit(row);
  const recorded = readable && !continuation && row.trace.some(t =>
    Array.isArray(t?.readKeys) && t.readKeys.includes(key));
  const gaps = [];
  if (continuation) gaps.push('continuation');
  if (!recorded) gaps.push('unconfirmed-read');
  const {until,invalid} = timing(log,at);
  if (invalid) gaps.push('invalid-window');
  // Earlier gaps and masks count only through the last possible look.
  const replay = stateAt(record,until-1);
  if (!readable || replay.skipped?.length) gaps.push('commit-gap');
  if (redacted || absenceReason === 'redacted' || replay.redactedPaths.some(path =>
      path === key || path.startsWith(key+delim) || key.startsWith(path+delim))) gaps.push('redacted');
  return {before:before === -1 ? null : before,during,initial,recorded,gaps:gaps.sort()};
}

function answer(record,q) {
  const log = record.commitLog;
  const n = q.at ?? q.before ?? q.after;
  if (!Number.isSafeInteger(n) || n < 0 || n > log.length || (q.kind === 'readSources' && n === log.length))
    return {error:'out-of-bounds'};
  if (q.path && (!q.path.length || q.path.some(p => p.includes(delim)))) return {error:'invalid-path'};
  const key = q.path?.join(delim);
  switch (q.kind) {
    case 'readSources': return sources(record,n,key);
    case 'unchangedWrites': {
      const {writes,gaps} = findUnchangedWrites(record,q.key,n,{source:'saved'});
      return {
        writes:writes.map(({commitIdx:index,runtimeStageId,stageId,readKeys}) =>
          ({index,runtimeStageId,stageId,readKeys:[...new Set(readKeys)].sort(utf8)})),
        gaps:gaps.map(({reason,commitIdx}) => ({reason,index:commitIdx ?? null}))
      };
    }
    case 'state': {
      const view = stateAt(record,n-1);
      return {state:view.state,basis:view.basis,gaps:(view.skipped ?? []).map(v=>v.index),redacted:view.redactedPaths};
    }
    case 'lastWriter': return {writer:findLastWriter(log,key,n,{source:'saved',initialState:record.initialState})?.runtimeStageId ?? null};
    default: throw new Error('unknown reader question');
  }
}
export function javascript({id,record,question}) {
  return {id,answer:answer(JSON.parse(record),question)};
}
