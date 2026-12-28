import {decode} from './json.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { scopes } from './scopes.mjs';
import { runQuestions } from './resume.mjs';
import { parse } from './bundle.mjs';

const js = [process.execPath,fileURLToPath(new URL('./js-worker.mjs',import.meta.url))];
function invoke([command,...args], input) {
  return parse(execFileSync(command,args,{
    input:JSON.stringify(input),encoding:'utf8',timeout:10000,stdio:['pipe','pipe','pipe'],
  }));
}

// Restart closes the first process before the same engine reads its own save.
// Live resume sends the reply to that very process, after checking the prompt.
async function approval(command, item, respond) {
  const [exe,...args] = command;
  const child = spawn(exe,args,{timeout:10000});
  const closed = once(child,'close');
  const lines = createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  let errors = '';
  child.stderr.on('data',chunk => { errors += chunk; });
  try {
    child.stdin.write(JSON.stringify(item.request)+'\n');
    const {value} = await lines.next();
    assert.ok(value,errors || 'missing pause');
    const {prompt,save,calls} = decode(value);
    assert.deepEqual(calls,[1,1,0],'calls at pause');
    assert.ok(save,'missing continuation');
    const reply = {answer:respond(prompt)};
    const restart = item.resume.mode === 'restart';
    child.stdin.end(restart ? '' : JSON.stringify(reply)+'\n');
    const next = await lines.next();
    if (!restart && !next.done) assert.ok((await lines.next()).done,'unexpected extra worker output');
    const [code] = await closed;
    assert.equal(code,0,errors || 'approval worker failed');
    assert.equal(next.done,restart,'unexpected resume count');
    const result = restart ? invoke(command,{...item.request,save,...reply}) : parse(next.value);
    if (restart) {
      // Never coerce nulls or booleans to plausible counts by adding first.
      assert.deepEqual(result.calls,[0,0,1],'calls after approval restart');
      result.calls = result.calls.map((n,i) => n+calls[i]);
    }
    return {...result,prompt};
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  }
}

export function adapters(native) {
  return {
    javascript:{
      resume:(item,mode,reply) => runQuestions(item,mode,reply),
      core:chart => invoke(js,{chart}),
      behavior:(item,reply) => item.resume ? approval(js,item,reply) : invoke(js,item.request)
    },
    rust:{
      resume:(item,mode,reply) => runQuestions(item,mode,reply,native.bridge),
      core:chart => invoke([native.chart],chart),
      behavior:(item,reply) => {
        if (item.resume) return approval([native.bridge].flat(),item,reply);
        const raw = invoke([native.scenario],item.request);
        if (raw.terminal === 'failed') assert.equal(raw.message,'intentional','branch failure');
        return {terminal:raw.terminal,state:raw.run.state,record:raw.run.record};
      },
    }
  };
}

export function readWithRust(bridge,actual) {
  return Object.fromEntries(Object.entries(scopes(actual))
    .map(([name,{record}]) => [name,invoke([bridge],{record})]));
}
