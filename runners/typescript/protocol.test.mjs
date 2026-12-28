import assert from 'node:assert/strict';
import test from 'node:test';
import {adapters} from './adapters.mjs';
import {load} from './bundle.mjs';
import {drive} from './failure-history/drive.mjs';
import {observe} from './inputs.mjs';
import {scenario} from './judge.mjs';

// Script the same JSON line protocol without requiring a native toolchain.
// Preserve raw replies so duplicate properties reach the real parser.
const script=`
  const rows=JSON.parse(process.argv[1]);
  const lines=require('node:readline').createInterface({input:process.stdin});
  let i;
  lines.on('line',line=>{
    const input=JSON.parse(line);
    i??=input.save?.index??0;
    console.log(rows[i++]);
  });
`;
const command=rows=>[process.execPath,'-e',script,JSON.stringify(
  rows.map(row=>typeof row==='string'?row:JSON.stringify(row)))];
const data=load();
const child=data.resumes.find(c=>c.id==='resume-lazy-child');
const counts={seed:1,join:0,answered:0,sibling:0,failed:0};
const wait={terminal:'paused',prompt:'child',calls:counts,save:{index:1,fraction:0.5}};
function check(item,mode,rows) {
  const worker=adapters({bridge:command(rows)}).rust;
  return observe(worker,item,mode).then(actual=>scenario(actual,item));
}
for (const mode of ['live','restart']) {
  const final={...child.expect,calls:{...child.expect.calls,seed:Number(mode==='live')}};
  const run=(pause=wait,done=final)=>check(child,mode,[pause,done]);
  test(mode+' never counts an answer before delivery, even when the total looks right',async()=>{
    await run();
    await assert.rejects(run({...wait,calls:{...counts,answered:1}},
      {...final,calls:{...final.calls,answered:Number(mode==='live')}}),/answer/);
  });
  test(mode+' rejects duplicate or escaped reply keys even when the last value is correct',async()=>{
    await run({...wait,save:{...wait.save,list:[{a:1},{a:2}],s:'{ "a": 4 }'}});
    const prompt=JSON.stringify(wait).replace('"prompt":','"pro\\u006dpt":"wrong","prompt":');
    const answer=JSON.stringify(final).replace('"answer":','"answer":"wrong","answer":');
    await assert.rejects(run(prompt),/duplicate property prompt/);
    await assert.rejects(run(wait,answer),/duplicate property answer/);
  });
}
test('a live pause cannot claim impossible side effects and retract them later',async()=>{
  for(const k of ['sibling','failed']){
    await assert.rejects(check(child,'live',[{...wait,calls:{...counts,[k]:1}},child.expect]),/sibling|fail/);
  }
  const parallel=data.resumes.find(c=>c.id==='resume-parallel-items');
  const pause=(prompt,answered)=>({...wait,prompt,calls:{...counts,answered}});
  await check(parallel,'live',[pause('B',0),pause('A',1),parallel.expect]);
  await assert.rejects(check(parallel,'live',[pause('B',0),pause('A',2),parallel.expect]),/answer/);
});
test('an approval restart checks its own counters before adding them',async()=>{
  const item=data.scenarios.find(c=>c.id==='approval-null');
  const begin={prompt:item.expect.prompt,calls:[1,1,0],save:{index:1}};
  const run=(calls,first=begin)=>check(item,'restart',[first,{...item.expect,calls}]);
  await run([0,0,1]);
  await assert.rejects(run([null,false,true]));
});
test('a live approval produces exactly one result after the prompt',async()=>{
  const item=data.scenarios.find(c=>c.id==='approval-live');
  const begin={prompt:item.expect.prompt,calls:[1,1,0],save:{index:1}};
  const run=(...rows)=>check(item,'live',[begin,rows.map(row=>JSON.stringify(row)).join('\n')]);
  await run(item.expect);
  for(const extra of [begin,{...item.expect,terminal:'failed'}]){
    await assert.rejects(run(item.expect,extra),/unexpected extra worker output/);
  }
});
test('verify the approval prompt before a duplicate can be collapsed',async()=>{
  const item=data.scenarios.find(c=>c.id==='approval-null');
  const initial='{"prompt":{"n":42,"n":0},"calls":[1,1,0],"save":{"index":1}}';
  await assert.rejects(check(item,'restart',[initial,{...item.expect,calls:[0,0,1]}]),/duplicate property n/);
});
test('the companion rejects an ambiguous history before evaluating it',async()=>{
  const fixture={kind:'questions',expect:{terminal:'complete',joins:1}};
  const worker={command:command(['{"state":{"first":1,"first":false}}'])};
  await assert.rejects(drive(fixture,{forkFailure:'fail-fast'},worker,()=>({})),/duplicate property first/);
});
