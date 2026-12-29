import assert from 'node:assert/strict';
import test from 'node:test';
import {load} from './bundle.mjs';
import {compare} from './compare.mjs';
import {readWithFoottrace,replay,scenario} from './judge.mjs';

// Match on the JSON, never the identity of the caller's chart.
const key = JSON.stringify;
function controls(data) {
  const charts = new Map(Object.values(data.core).map(c => [key(c.chart),c.expect]));
  return {
    core:chart => structuredClone(charts.get(key(chart))),
    behavior:({id}) => id==='integer-flow'
      ? {terminal:'complete',state:{triple:18,add:21}} : {terminal:'complete',state:{}}
  };
}
function run(data,writers,claims) {
  const perWriter = value => Object.fromEntries(Object.keys(writers).map(k => [k,value]));
  const header = {revision:'1'.repeat(40),platform:'simulated',engines:perWriter('test'),
    readers:{example:'test'},claims:perWriter(claims)};
  return compare(data,header,writers,{example:readWithFoottrace});
}

test('one writer cannot change the score key, the next writer or retained evidence', async () => {
  const data=load();
  const before=structuredClone(data);
  const good=controls(data);
  let leaked=false;
  const wrong={core(chart){
    const answer=good.core(chart);
    chart.splice(0);
    return answer;
  },behavior(item){
    if(item.id!=='integer-flow')return good.behavior(item);
    if(item.expect){ leaked=true; item.expect.state.add=999; }
    item.request.input=999;
    return {terminal:'complete',state:{triple:18,add:999}};
  }};
  const result=await run(data,{wrong,good},['integer-flow']);
  assert.equal(leaked,false,'expected state exposed');
  assert.deepEqual(data,before);
  assert.equal(result.ok,false);
  const failures=result.report.results.filter(r=>['error','fail'].includes(r.status));
  assert.deepEqual(failures.map(r=>[r.writer,r.id,r.status]),[['wrong','integer-flow','fail']]);
  assert.equal(result.evidence['integer-flow'].wrong.state.add,999);
});

test('approval and both resume modes get a private request and one checked reply at a time', async()=>{
  const data=load();
  const before=structuredClone(data);
  const good=controls(data);
  const item=data.resumes.find(r=>r.id==='resume-parallel-items');
  const adapter={...good,behavior(input,reply){
    if(!input.resume)return good.behavior(input);
    assert.deepEqual(Object.keys(input).sort(),['id','request','resume']);
    assert.deepEqual(input.resume,{mode:'restart'});
    const prompt={n:0};
    assert.throws(()=>reply({n:42}));
    assert.equal(reply(prompt),null);
    assert.throws(()=>reply(prompt));
    return {prompt,terminal:'complete',calls:[1,1,1],state:{n:0,answer:null}};
  },resume(input,mode,reply){
    assert.deepEqual(Object.keys(input).sort(),['id','request']);
    assert.equal(input.request.kind,'parallel-items');
    input.request.kind='changed';
    const prompts=[];
    for(const {prompt,answer} of item.answers.toReversed()){
      assert.equal(reply(prompt),answer);
      assert.throws(()=>reply(prompt));
      prompts.push(prompt);
    }
    return {...structuredClone(item.expect),prompts};
  }};
  const result=await run(data,{adapter},['approval-null',item.id]);
  assert.deepEqual(result.report.results.filter(r=>r.difference),[]);
  assert.ok(result.ok);
  assert.deepEqual(data,before);
});

test('a string is not a prompt list and a numeric-keyed object is not a replay array',()=>{
  const data=load();
  const item=data.resumes.find(r=>r.id==='resume-parallel-items');
  const prompts=item.answers.map(a=>a.prompt);
  scenario({...item.expect,prompts},item);
  assert.throws(()=>scenario({...item.expect,prompts:prompts.join('')},item));
  const fixture=data.core.sequence;
  const {root}=readWithFoottrace(fixture.expect);
  replay({root},fixture.expect,fixture,data.prefixes.sequence);
  assert.throws(()=>replay({root:{...root,length:root.length}},fixture.expect,fixture,data.prefixes.sequence));
});

test('a bare failure cannot stand in for the deliberate fork error',()=>{
  const item=load().scenarios.find(r=>r.id==='fork-propagate');
  const run={terminal:'failed',state:{},record:{initialState:{},commitLog:[]}};
  assert.throws(()=>scenario(run,item));
  run.state={n:1,runs:{a:{partial:1}}};
  assert.throws(()=>scenario(run,item));
});
