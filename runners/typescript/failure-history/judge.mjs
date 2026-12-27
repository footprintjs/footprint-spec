import {checkFork,checkJoin,checkSet} from '../write-evidence.mjs';
import assert from 'node:assert/strict';
import {chainHistory,siblingAtPause} from './branches.mjs';
import {scopes} from '../scopes.mjs';

export function policy(request, settings) {
  const value = Object.hasOwn(request,'policy') ? request.policy : settings.forkFailure;
  assert.ok(['fail-fast','best-effort'].includes(value),'unknown failure policy');
  return value;
}
const stages = (run,name) => run.record.commitLog.filter(e=>e.runtimeStageId.split('#')[0]===name);
const writes = (run,path) => run.record.commitLog.flatMap(e=>e.trace??[]).filter(t=>t.path===path);

export function failure(run, {kind,expect}) {
  assert.equal(run.terminal,expect.terminal,'outcome');
  assert.equal(run.state.n,1,'seed state');
  assert.equal(run.state.runs?.a?.partial,1,'missing pre-error write');
  checkFork(run,kind==='resumed');
  const sibling = run.state.runs.b;
  if (kind==='late') {
    assert.equal(run.attempted,true,'late writer actually ran');
    assert.equal(run.closed,true,'closed snapshot changed');
    assert.equal(sibling,undefined,'late write published');
    // A child can expose the cancelled edit even when its parent is clean.
    // Inspect edits as well as final state so deleting it later cannot hide it.
    for(const scope of Object.values(scopes(run))){
      const hasLate=state=>state && (Object.hasOwn(state,'late') || Object.hasOwn(state.runs?.b??{},'late'));
      assert.ok(!hasLate(scope.state) && !hasLate(scope.record.initialState),'late state');
      for(const entry of scope.record.commitLog){
        assert.ok(!hasLate(entry.overwrite) && !hasLate(entry.updates),'late payload');
        assert.ok(!(entry.trace??[]).some(t=>t.path.split('\u001f').at(-1)==='late'),'late trace');
      }
    }
  }
  if (kind==='chain'){
    assert.equal(run.held,true,'branch did not reach the hold stage');
    if(!expect.joins)assert.equal(run.closed,true,'unsettled cancellation');
    assert.deepEqual(run.state,{n:1,runs:{a:{partial:1}},...(expect.joins?{joined:true}:{})});
    return;
  }
  if (kind==='resumed' || expect.joins===1) assert.deepEqual(sibling,{ok:true},'finished sibling lost');
  if (sibling!==undefined) assert.deepEqual(sibling,{ok:true});
  assert.deepEqual(run.state,{n:1,runs:{
    a:kind==='resumed'?{answer:'yes',partial:1}:{partial:1},
    ...(sibling ? {b:sibling}:{})},...(expect.joins?{joined:true}:{})});
}

export function outcome(row, fixture, calls) {
  const {kind,expect} = fixture;
  assert.equal(row.terminal,expect.terminal);
  assert.equal(calls.seed,1,'seed visits');
  assert.equal(calls.join,expect.joins,'join calls');
  checkJoin(row,expect.joins);
  const expectedFollowup=expect.followup??0;
  assert.equal(calls.followup??0,expectedFollowup,'follow-up calls');
  const visits=Object.values(scopes(row)).flatMap(scope=>scope.record.commitLog)
    .filter(c=>c.runtimeStageId.split('#')[0].split('/').at(-1)==='followup');
  assert.equal(visits.length,expectedFollowup,'follow-up record');
  if(kind==='chain')chainHistory(row,expectedFollowup===1);
  if(kind==='questions') {
    assert.equal(calls.answered,2,'answers');
    assert.equal(calls.refused,fixture.steps.filter(s=>s.refused).length,'refusals');
    assert.deepEqual(row.state,{n:1,first:false,second:null,joined:true});
    const {commitLog,initialState}=row.record;
    const first=checkSet(commitLog,'first','first',Object.hasOwn(initialState,'first') ? undefined : false);
    const second=checkSet(commitLog,'second','second',null);
    assert.ok(first<second,'second answer before first');
    assert.equal(writes(row,'discard').length,0,'refused edit entered history');
    assert.equal(calls.failed,0);
    assert.equal(calls.sibling,0);
  } else {
    assert.equal(calls.failed,1,'deliberate failure callback');
    assert.equal(calls.answered,kind==='resumed'?1:0);
    assert.equal(calls.refused,0);
    if(kind!=='fork'||expect.joins===1) assert.equal(calls.sibling,1,'sibling calls');
    else assert.ok([0,1].includes(calls.sibling));
    if (row.state.runs?.b) assert.equal(calls.sibling,1);
    failure(row,fixture);
  }
}

// Coverage is declared independently of replay. Absence of a seed is never
// evidence of a valid restart. Require a boundary retained by the harness.
export function history(row, boundary, planned) {
  const full = row.coverage==='full';
  assert.ok(full || row.coverage==='since-restore','unverified coverage');
  assert.equal(row.coverage,boundary ? planned : 'full','history declaration');
  assert.deepEqual(row.record.initialState,full ? {} : boundary.state,'restore base');
  const seeds = stages(row,'seed');
  assert.equal(seeds.length,full?1:0,'seed count in history');
  if (full) {
    assert.equal(row.record.commitLog[0],seeds[0],'seed order');
    if (boundary) assert.deepEqual(row.record.commitLog.slice(0,boundary.record.commitLog.length),
      boundary.record.commitLog,'lost prefix');
  }
}

export function pause(row,fixture,index,calls,refused=0) {
  assert.equal(row.terminal,'paused');
  assert.equal(row.prompt,'review');
  assert.equal(calls.seed,1);
  assert.equal(calls.join,0);
  assert.equal(calls.answered,index);
  assert.equal(calls.failed,0);
  checkJoin(row,0);
  assert.equal(calls.refused,refused,'pause refusals');
  assert.equal(calls.followup??0,0,'pause follow-up');
  if(fixture.kind==='resumed') {
    siblingAtPause(row);
    assert.equal(calls.sibling,1);
    assert.deepEqual(row.state,{n:1,runs:{b:{ok:true}}});
  } else {
    checkSet(row.record.commitLog,'first','first',index===0 ? undefined : false);
    checkSet(row.record.commitLog,'second','second',undefined);
    assert.equal(calls.sibling,0,'unexpected sibling');
    assert.deepEqual(row.state,index===0?{n:1}:{n:1,first:false});
  }
}

// Archive assembly is optional. These receipts belong to a trusted host.
// A refusal never issues a new segment. State equality alone cannot link runs.
export function validateChain(chain) {
  assert.ok(chain.length);
  const seen = new Set();
  const identity=value=>(typeof value==='string' && value.length>0) || (Number.isSafeInteger(value) && value>0);
  for(const [i,s] of chain.entries()){
    assert.ok(identity(s.run) && identity(s.id) && !seen.has(s.id),'duplicate or missing identity');
    seen.add(s.id);
    assert.equal(s.run,chain[0].run,'different run');
    assert.equal(s.previous,i===0?null:chain[i-1].id,'predecessor');
    assert.equal(s.start,i===0?0:chain[i-1].end,'gap or overlap');
    assert.ok(Number.isSafeInteger(s.end) && s.end>=s.start);
    if(i) assert.deepEqual(s.base,chain[i-1].state,'segment state');
  }
}

// Check only after running the corrected reply so a failure retains both
// observations. Do not manufacture a snapshot from a private wait.
export function checkRefusals(result,fixture) {
  assert.equal(result.refusals.length,(fixture.steps??[]).filter(s=>s.refused).length);
  for (const {visible,unchangedWait,before} of result.refusals) {
    assert.equal(unchangedWait,true);
    if(visible.record){
      assert.deepEqual(visible.state,before,'refused draft in immediate snapshot');
      checkJoin(visible,0);
      assert.equal(writes(visible,'discard').length,0,'refused draft in history');
    }
  }
}
