// A worker knows the requested flow and receives one current answer at a time.
import { createInterface } from 'node:readline';
import { flowChart, FlowChartExecutor, interrupt } from 'footprintjs';

const lines = createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]();
const request = JSON.parse((await lines.next()).value);
const {kind,items} = request;
const calls = {seed:0,answered:0,sibling:0,failed:0,join:0};
console.info = console.error;
function answer(s,prompt) {
  const value = interrupt(s,prompt);
  calls.answered++;
  s.answer = value;
}
const child = prompt => flowChart('ask',s => answer(s,prompt),'ask').build();
let flow = flowChart('seed',s => {
  calls.seed++;
  if (items) s.items = items;
  else s.answer = 'parent';
},'seed');
switch (kind) {
  case 'lazy-child':
    flow = flow.addLazySubFlowChartNext('sub',() => child('child'),'sub',{
      outputMapper:s => ({answer:s.answer})
    });
    break;
  case 'parallel-items':
    flow = flow.addParallelForEach('each','each',{
      items:s => s.items, maxBranches:2, into:'out', branch:item => child(item)
    });
    break;
  case 'branch-write':
  case 'branch-failure':
    flow.addListOfFunction([
      {id:'a',name:'a',fn:s => {
        s.before = 1;
        answer(s,'review');
        if (kind === 'branch-failure') {
          calls.failed++;
          throw Error('deliberate branch error');
        }
      }},
      {id:'b',name:'b',fn:s => { calls.sibling++; s.done = true; }}
    ],{failFast:request.policy !== 'best'});
    break;
  default: throw Error('unknown resume flow');
}
const chart = flow.addFunction('join',s => { calls.join++; s.joined = true; },'join').build();
const e = new FlowChartExecutor(chart,{commitValues:'delta',writeProvenance:'reads-prefix'});
if (Object.hasOwn(request,'save')) await e.resume(request.save,request.answer);
else await e.run({});
while (e.isPaused()) {
  const save = e.getCheckpoint();
  console.log(JSON.stringify({terminal:'paused',prompt:save.pauseData,calls,save}));
  const next = await lines.next();
  if (next.done) break;
  const reply = JSON.parse(next.value);
  if (!Object.hasOwn(reply,'answer')) throw Error('missing answer');
  await e.resume(save,reply.answer);
}
if (!e.isPaused()) {
  const {sharedState:state,initialState,commitLog} = e.getSnapshot();
  console.log(JSON.stringify({terminal:'complete',state,calls,record:{initialState,commitLog}}));
}
