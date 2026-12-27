// Shared by the optional failure cases and the history companion. A correct
// final value alone cannot identify the stage or the visit that produced it.
import assert from 'node:assert/strict';
import {scopes} from './scopes.mjs';

const stage = entry => entry.runtimeStageId.split('#')[0];
const at = (object,parts) => parts.reduce((value,key)=>value?.[key],object);

// Look at both the trace and the data. A second payload without a trace,
// or a deletion without a payload, must not masquerade as a single set.
export function checkSet(log,owner,path,value) {
  const parts=path.split('\u001f');
  let position=-1;
  for(const [i,entry] of log.entries()){
    const edits=(entry.trace??[]).filter(t=>t.path===path);
    const written=at(entry.overwrite,parts);
    assert.equal(at(entry.updates,parts),undefined,'unexpected merge for '+path);
    if(!edits.length && written===undefined)continue;
    assert.equal(position,-1,'duplicate write to '+path);
    assert.deepEqual(edits.map(t=>t.verb),['set'],'expected set of '+path);
    assert.equal(stage(entry),owner,'writer of '+path);
    assert.equal(entry.phase,undefined,'write outside primary visit for '+path);
    assert.equal(written,value,'value of '+path);
    position=i;
  }
  // Undefined is outside the JSON value domain and means no new write.
  assert.equal(position>=0,value!==undefined,'write evidence for '+path);
  return position;
}

export function checkSeed(log,full) {
  const visits=log.filter(entry=>stage(entry)==='seed');
  assert.equal(visits.length,full ? 1 : 0,'seed count in history');
  const index=checkSet(log,'seed','n',full ? 1 : undefined);
  if(full)assert.equal(index,0,'seed order');
}

export function checkJoin(row,expected){
  const log=row.record.commitLog;
  const visits=Object.values(scopes(row)).flatMap(scope=>scope.record.commitLog)
    .filter(e=>stage(e).split('/').at(-1)==='join');
  assert.equal(visits.length,expected,'join record');
  if(expected)assert.equal(visits[0],log.at(-1),'join must finish the root after its dependencies');
  checkSet(log,'join','joined',expected ? true : undefined);
}

export function checkFork(row,resumed=false){
  const {commitLog:log,initialState}=row.record;
  checkSet(log,'a','runs\u001fa\u001fpartial',1);
  if(resumed)checkSet(log,'a','runs\u001fa\u001fanswer','yes');
  // A restarted suffix inherits a completed sibling. The driver already
  // verified the restore base against the pause and forbids repeating b.
  const inherited=resumed && row.coverage==='since-restore' && initialState?.runs?.b?.ok===true;
  checkSet(log,'b','runs\u001fb\u001fok',row.state.runs.b && !inherited ? true : undefined);
}
