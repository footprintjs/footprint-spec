import { timing } from './timing.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { stateAt, findLastWriter, findReadSources, findUnchangedWrites } = require('foottrace');
const pkg = JSON.parse(readFileSync(new URL('../node_modules/foottrace/package.json', import.meta.url)));
assert.equal(pkg.version,'4.6.3');
const delim = '\u001f';
const utf8 = (a,b) => Buffer.compare(Buffer.from(a),Buffer.from(b));

// The JS method answers a hypothetical question. Record separate observations
// about the question and quality of the input without changing writer positions.
function sources(record, at, key) {
  const log = record.commitLog;
  const row = log[at];
  const {before,during,initialStatePresence:initial,absenceReason,redacted} =
    findReadSources(log,at,key,{source:'saved',initialState:record.initialState});
  const continuation = log.slice(0,at).some(c => c.runtimeStageId === row.runtimeStageId);
  const recorded = !continuation && Array.isArray(row.trace) && row.trace.some(t =>
    Array.isArray(t?.readKeys) && t.readKeys.includes(key));
  const gaps = [];
  if (continuation) gaps.push('continuation');
  if (!recorded) gaps.push('unconfirmed-read');
  const {until,invalid} = timing(log,at);
  if (invalid) gaps.push('invalid-window');
  // Replay supplies warnings even if the JS source lookup still credits the row.
  const replay = stateAt(record,until-1);
  if (replay.skipped?.length) gaps.push('commit-gap');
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

export const known = new Map();
// Observed in 4.6.3 only. These are differences even in review mode.
known.set('damaged/source',{label:'FT-JS-01',answer:{
  before:1,during:[],initial:'absent',recorded:true,gaps:['commit-gap']
}});
known.set('initial-remove/child',{label:'FT-JS-02',answer:{
  before:null,during:[],initial:'present',recorded:true,gaps:[]
}});
known.set('initial-equal/child',{label:'FT-JS-02',answer:{
  before:0,during:[],initial:'present',recorded:true,gaps:[]
}});
known.set('witness-live/gap',{label:'saved-versus-live',answer:{writes:[],gaps:[]}});
known.set('saved-mask/gap',{label:'saved-versus-live',answer:{
  writes:[{index:1,runtimeStageId:'verify#1',stageId:'verify',readKeys:['cost','sku','stock']}],gaps:[]
}});
known.set('array-mask/sibling',{label:'array-mask-scope',answer:{
  before:null,during:[],initial:'present',recorded:true,gaps:[]
}});
