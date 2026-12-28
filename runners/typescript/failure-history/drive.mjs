import {checkSeed} from '../write-evidence.mjs';
import {decode} from '../json.mjs';
import {afterSibling} from './branches.mjs';
import {timeline} from './timeline.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {history,policy,outcome,pause,validateChain} from './judge.mjs';

function processLeg([command,...args]){
  const child=spawn(command,args,{timeout:15000});
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  const closed=once(child,'close');
  let errors='';
  child.stderr.on('data',data=>{errors=(errors+data).slice(-2000);});
  return {
    pid:child.pid,
    async send(message){
      child.stdin.write(JSON.stringify(message)+'\n');
      const next=await lines.next();
      assert.ok(!next.done,errors||'worker closed before reply');
      return decode(next.value);
    },
    async end(){
      child.stdin.end();
      const rest=await lines.next();
      assert.deepEqual(await closed,[0,null],errors);
      assert.equal(rest.done,true,'unexpected extra reply');
    },
    stop(){if(child.exitCode===null && !child.signalCode)child.kill();}
  };
}

function totals(prior,leg,chain){
  const keys=['answered','failed','join','refused','seed','sibling'];
  if(chain || Object.hasOwn(leg,'followup'))keys.splice(2,0,'followup');
  assert.deepEqual(Object.keys(leg).sort(),keys);
  return Object.fromEntries(keys.map(k=>{
    assert.ok(Number.isSafeInteger(leg[k]) && leg[k]>=0,k);
    return [k,(prior[k]??0)+leg[k]];
  }));
}

export async function drive(fixture,settings,adapter,replay){
  const request={kind:fixture.kind,policy:policy(fixture,settings)};
  const steps=fixture.steps??[];
  const records=[],segments=[],refusals=[];
  const seen=timeline();
  let worker=processLeg(adapter.command);
  let boundary,previous,save,prior={},index=0;
  const pids=[worker.pid];
  try {
    let row=await worker.send(request);
    for(let action=0;;action++){
      const calls=totals(prior,row.calls,fixture.kind==='chain');
      const {save:privateSave,...visible}=row;
      // The declared adapter determines what proof is required. Removing
      // the segment flag must not downgrade a pause to an ordinary snapshot.
      const segmented=adapter.segments===true && row.terminal==='paused';
      assert.equal(row.segment??false,segmented,'wait segment declaration');
      if(fixture.kind==='questions' && Object.hasOwn(row,'children')){
        assert.deepEqual(row.children,{},'unexpected child in question flow');
      }
      if (row.terminal==='refused'){
        assert.equal(steps[action-1]?.refused,true,'unexpected refusal');
        assert.deepEqual(privateSave,save,'refusal changed checkpoint');
        assert.deepEqual(calls,{...records.at(-1).totals,refused:1});
        // A restored wait can have no history. Inspect any snapshot before
        // retrying, without counting it as a newly issued wait segment.
        const hasHistory=['state','record','children','coverage'].some(key=>Object.hasOwn(row,key));
        if(adapter.segments===true && !hasHistory) {
          refusals.push({visible,unchangedWait:true});
        } else {
          assert.ok(row.state && row.record,'incomplete refusal history');
          history(row,boundary,adapter.restored);
          seen.inspect(row);
          refusals.push({visible,points:replay(row),before:previous.state,unchangedWait:true});
        }
      } else {
        assert.ok(!steps[action-1]?.refused,'expected refusal');
        if (segmented) {
          assert.equal(adapter.segments,true);
          assert.equal(row.terminal,'paused');
          assert.equal(row.coverage,boundary?adapter.restored:'full');
          const start=segments.at(-1)?.end??0;
          segments.push({id:row.waitID,run:row.runID,previous:row.previous??null,
            start,end:start+row.record.commitLog.length,base:row.record.initialState,state:row.state});
          validateChain(segments);
          if(previous){
            assert.deepEqual(row.record.initialState,previous.state);
            checkSeed(row.record.commitLog,false);
          } else history(row,undefined,adapter.restored);
        } else history(row,boundary,adapter.restored);
        const coverage={root:row.segment && previous?'wait-segment':row.coverage};
        for(const [key,child] of Object.entries(row.children??{})){
          const earlier=boundary?.children?.[key];
          if(earlier) assert.deepEqual(child.record.initialState,earlier.state,'child restore base');
          else assert.deepEqual(child.record.initialState,{},'child base');
          coverage[key]=earlier?'since-restore':'full';
        }
        seen.inspect(row);
        if(fixture.kind==='resumed' && previous)afterSibling(row,previous);
        const points=replay(row);
        records.push({visible,coverage,points,totals:calls});
        if(action===steps.length){
          outcome(row,fixture,calls);
          await worker.end();
          return {policy:request.policy,pids,records,segments,refusals};
        }
        pause(row,fixture,index,calls,refusals.length);
        assert.ok(privateSave,'missing save');
        save=privateSave;
        previous=row;
      }
      const step=steps[action];
      assert.ok(step && ['restart','live'].includes(step.mode),'unexpected extra wait');
      if(!step.refused) index++;
      if(step.mode==='restart'){
        await worker.end();
        boundary=previous;
        seen.restart(adapter.restored);
        prior=calls;
        worker=processLeg(adapter.command);
        pids.push(worker.pid);
        row=await worker.send({...request,save,answer:step.answer});
      } else row=await worker.send({answer:step.answer});
    }
  } finally {worker.stop();}
}
