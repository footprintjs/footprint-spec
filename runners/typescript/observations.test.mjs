import {write} from './test-records.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {load} from './bundle.mjs';
import {scenario} from './judge.mjs';
import {history,outcome,checkRefusals} from './failure-history/judge.mjs';

const data=load();
const seed=write('seed#0','n',1);
const join=write('join#3','joined',true);
const a=write('a#1','runs.a.partial',1);
const b=write('b#2','runs.b.ok',true);
const best=data.scenarios.find(item=>item.id==='fork-best-effort');
const fork={kind:'fork',expect:{terminal:'complete',joins:1}};
const calls={seed:1,sibling:1,failed:1,answered:0,refused:0,join:1};
const row=entries=>({terminal:'complete',state:structuredClone(best.expect.state),
  record:{initialState:{},commitLog:structuredClone(entries)}});
for (const [name,check] of [
  ['base',r=>scenario(r,best)],
  ['companion',r=>outcome(r,fork,calls)],
]){
  test(name+' permits either sibling order, never an early or artificial join',()=>{
    check(row([seed,a,b,join]));
    check(row([seed,b,a,join]));
    for(const log of [
      [seed,join,a,b], [seed,b,join,a], [seed,b,a,join,{...b,phase:'repeat',trace:[],overwrite:{}}],
      [seed,a,b,{...join,phase:'repeat'}],
      [seed,a,b,{runtimeStageId:'b/join#8',trace:[]},join],
      [{...seed,trace:[...seed.trace,...join.trace],overwrite:{n:1,joined:true}},a,b,
        {runtimeStageId:'join#3',trace:[]}],
    ])assert.throws(()=>check(row(log)));
  });
  test(name+' requires the seed value at the start, even if a later stage writes it',()=>{
    const run=entry=>{
      if(name==='companion') history({...entry,coverage:'full'},undefined,'full');
      check(entry);
    };
    run(row([seed,b,a,join]));
    const late={...join,overwrite:{n:1,joined:true},trace:[...seed.trace,...join.trace]};
    assert.throws(()=>run(row([{runtimeStageId:'seed#0',trace:[]},b,a,late])));
    assert.throws(()=>run(row([seed,b,a,late])));
    assert.throws(()=>run(row([b,seed,a,join])));
  });
  test(name+' requires a real set by each owner with the promised value',()=>{
    check(row([seed,a,b,join]));
    for(const change of [
      log=>log[2].runtimeStageId='a#9',
      log=>log[1].trace[0].verb='delete',
      log=>delete log[1].overwrite,
      log=>log[1].overwrite.runs.a.partial=2,
      log=>log[2].phase='repeat',
      log=>log.splice(2,1),
      log=>log[3].overwrite.joined=false,
    ]){
      const r=row([seed,a,b,join]);
      change(r.record.commitLog);
      assert.throws(()=>check(r));
    }
  });
}
test('a deletion is not proof of the write preceding a deliberate error',()=>{
  const strict=data.scenarios.find(s=>s.id==='fork-propagate');
  const r={terminal:'failed',state:{n:1,runs:{a:{partial:1}}},record:{commitLog:[seed,structuredClone(a)]}};
  scenario(r,strict);
  r.record.commitLog[1].trace[0].verb='delete';
  delete r.record.commitLog[1].overwrite;
  assert.throws(()=>scenario(r,strict));
});
test('the second answer belongs to second and must precede join, including after a restart',()=>{
  const question={kind:'questions',expect:fork.expect,steps:[]};
  const counts={...calls,answered:2,failed:0,sibling:0};
  const first=write('first#1','first',false),second=write('second#2','second',null);
  const check=(log,initialState={})=>outcome({terminal:'complete',
    state:{n:1,first:false,second:null,joined:true},record:{commitLog:log,initialState}},question,counts);
  check([seed,first,second,join]);
  check([second,join],{n:1,first:false});
  assert.throws(()=>check([seed,first,join,second]));
  assert.throws(()=>check([seed,second,first,join]));
  assert.throws(()=>check([seed,first,{...second,runtimeStageId:'first#4'},join]));
  assert.throws(()=>check([{...second,overwrite:{}},join],{n:1,first:false}));
});
test('a refusal cannot join even when the draft and joined flag are absent',()=>{
  const check=id=>checkRefusals({refusals:[{before:{n:1},unchangedWait:true,
    visible:{state:{n:1},record:{commitLog:[{runtimeStageId:id,trace:[]}]}}}]},{steps:[{refused:true}]});
  check('first#2');
  assert.throws(()=>check('join#2'));
});

test('a suffix cannot write n again under another name',()=>{
  const boundary={state:{n:1}};
  const run=commitLog=>history({coverage:'since-restore',record:{initialState:{n:1},commitLog}},
    boundary,'since-restore');
  run([]);
  assert.throws(()=>run([write('first#9','n',1)]));
});
