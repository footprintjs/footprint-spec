import assert from 'node:assert/strict';
import {checkSet} from '../write-evidence.mjs';
import {scopes} from '../scopes.mjs';

const stage = entry => entry.runtimeStageId.split('#')[0].split('/').at(-1);
const isSibling = name => /^b(?:#\d+:child)?$/.test(name);
const isStep = entry => ['hold','followup'].includes(stage(entry));

// A best-effort control has to demonstrate the very sequence cancellation
// would stop. A cancelled hold can be absent if the engine never committed it.
export function chainHistory(row,complete) {
  const steps=[];
  const children=Object.entries(scopes(row)).filter(([name,scope])=>{
    if(isSibling(name))return true;
    assert.ok(!scope.record.commitLog.some(isStep),'chain stage outside sibling');
    return false;
  });
  assert.ok(children.length<=1,'multiple chain children');
  for(const [,child] of children){
    assert.deepEqual(child.state,{},'chain child state');
    assert.deepEqual(child.record.initialState,{},'chain child base');
    for(const entry of child.record.commitLog){
      assert.deepEqual(entry.trace,[],'chain child write');
      for(const key of ['updates','overwrite']) {
        if(Object.hasOwn(entry,key))assert.deepEqual(entry[key],{},'chain child payload');
      }
      // A mount wrapper is a distinct visit in the Rust record.
      if(stage(entry)==='b')continue;
      assert.equal(entry.phase,undefined,'unexpected chain phase');
      steps.push(stage(entry));
    }
  }
  if(complete)assert.deepEqual(steps,['hold','followup'],'successful chain order');
  else if(steps.length)assert.deepEqual(steps,['hold'],'cancelled chain order');
}

function siblingWrite(entry) {
  return (entry.trace??[]).some(t=>t.path.split('\u001f').slice(0,2).join('/')==='runs/b') ||
    ['updates','overwrite'].some(key=>Object.hasOwn(entry[key]?.runs??{},'b'));
}

// Require an actual completed sibling at the wait. A repeat bundle is
// metadata for that visit. It cannot be a second visit or a second write.
export function siblingAtPause(row) {
  const log=row.record.commitLog;
  const visits=log.filter(e=>stage(e)==='b');
  const main=visits.filter(e=>e.phase===undefined);
  assert.equal(main.length,1,'completed sibling visit');
  const [visit]=main;
  assert.equal(visits[0],visit,'sibling visit order');
  assert.ok(visits.length<=2 && visits.slice(1).every(e=>
    e.runtimeStageId===visit.runtimeStageId && e.phase==='repeat'),'extra sibling phase');
  checkSet(log,'b','runs\u001fb\u001fok',true);
  assert.deepEqual(log.filter(siblingWrite),[visit],'sibling write');
  assert.deepEqual(visit.trace.map(t=>t.path),['runs\u001fb\u001fok'],'sibling trace');
  const children=Object.entries(row.children??{}).filter(([name])=>isSibling(name));
  assert.ok(children.length<=1,'duplicate sibling scopes');
  for(const [,child] of children){
    assert.deepEqual(child.state,{ok:true},'sibling state');
    const entries=child.record.commitLog;
    const [first,...rest]=entries;
    assert.ok(first && stage(first)==='b' && first.phase===undefined,'child visit');
    assert.ok(rest.length<=1 && rest.every(e=>e.phase==='repeat' &&
      e.runtimeStageId===first.runtimeStageId),'repeated child visit');
    checkSet(entries,'b','ok',true);
    assert.deepEqual(entries.flatMap(e=>e.trace).map(t=>t.path),['ok'],'child edits');
  }
}

export function afterSibling(row,previous) {
  const suffix=row.coverage==='since-restore';
  const extra=row.record.commitLog.slice(suffix?0:previous.record.commitLog.length);
  assert.ok(!extra.some(e=>stage(e)==='b'||siblingWrite(e)),'sibling repeated after pause');
  const prior=previous.children??{};
  const current=row.children??{};
  for(const name of new Set([...Object.keys(prior),...Object.keys(current)])){
    if(isSibling(name)){
      assert.ok(prior[name] && current[name],'missing or unexpected completed sibling');
      assert.deepEqual(current[name].state,prior[name].state,'changed sibling after pause');
      assert.deepEqual(current[name].record.commitLog,suffix?[]:prior[name].record.commitLog,
        'completed sibling history changed');
    } else {
      assert.ok(!current[name]?.record.commitLog.some(e=>stage(e)==='b'),'sibling in other scope');
    }
  }
}
