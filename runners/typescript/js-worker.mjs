import { createInterface } from 'node:readline';
import { flowChart, FlowChartExecutor } from 'footprintjs';
import { execute } from './execute.mjs';

const lines = createInterface({ input: process.stdin, crlfDelay:Infinity })[Symbol.asyncIterator]();
const send = data => console.log(JSON.stringify(data));
console.info = console.error; // Keep engine diagnostics off the JSON channel.
const request = JSON.parse((await lines.next()).value);
const modes = { commitValues:'delta', writeProvenance:'reads-prefix' };

async function run({kind,input,policy,patch,save}) {
  const calls = [0,0,0];
  const deliberate = Error('intentional');
  const seed = fn => flowChart('seed',fn,'seed');
  const builders = {
    arithmetic: () => flowChart('triple', s => { s.triple = input*3; }, 'triple')
      .addFunction('add', s => { s.add = s.triple+3; },'add'),
    approval: () => seed(s => { calls[0]++; s.n = input; }).addPausableFunction('ask',{
      execute(s) { calls[1]++; return {pause:true,data:{n:s.n}}; },
      resume(s,value) { calls[2]++; s.answer = value; }
    },'ask'),
    failure: () => seed(s => { s.n = 1; }).addListOfFunction([
      {id:'a',name:'a',fn:s => { s.partial = 1; throw deliberate; }},
      {id:'b',name:'b',fn:s => { s.ok = true; }}
    ], policy === 'default' ? undefined : {failFast:policy === 'strict'})
      .addFunction('join',s => { s.joined = true; },'join'),
    mount: () => seed(s => { s.items = input; }).addSubFlowChartNext('child',
      flowChart('patch',s => { s.items = patch; },'patch').build(),'child',
      { outputMapper:s => ({items:s.items}),arrayMerge:policy }),
  };
  const executor = new FlowChartExecutor(builders[kind]().build(),policy === 'default' ? {} : modes);
  let terminal = 'complete';
  try {
    if (save) await executor.resume(save,request.answer);
    else {
      await executor.run({});
      if (executor.isPaused()) {
        const pending = executor.getCheckpoint();
        send({prompt:pending.pauseData,save:pending,calls});
        const action = await lines.next();
        if (action.done) return;
        const reply = JSON.parse(action.value);
        if (!Object.hasOwn(reply,'answer')) throw Error('missing answer');
        await executor.resume(pending,reply.answer);
      }
    }
    if (executor.isPaused()) terminal = 'paused';
  } catch (error) {
    if (kind !== 'failure' || error !== deliberate) throw error;
    terminal = 'failed';
  }
  const {sharedState:state,initialState,commitLog} = executor.getSnapshot();
  send({terminal,state,record:{initialState,commitLog},calls});
}

if (request.chart) send(await execute(request.chart));
else await run(request);
