import {decode} from './json.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { questions } from './inputs.mjs';
import { modes } from './resume-data.mjs';

const jsWorker = fileURLToPath(new URL('./resume-worker.mjs',import.meta.url));

function worker(bridge) {
  const [exe,...args] = bridge ? [bridge].flat() : [process.execPath,jsWorker];
  const child = spawn(exe,args,{timeout:10000});
  const closed = once(child,'close');
  const lines = createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  let errors = '';
  child.stderr.on('data',chunk => { errors += chunk; });
  return {
    async step(message) {
      child.stdin.write(JSON.stringify(message)+'\n');
      const line = await lines.next();
      assert.ok(!line.done,errors || 'missing worker result');
      return decode(line.value);
    },
    async finish() {
      child.stdin.end();
      const next = await lines.next();
      const [code] = await closed;
      assert.equal(code,0,errors || 'worker failed');
      assert.ok(next.done,'unexpected extra worker output');
    },
    async close() {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    }
  };
}

function addCounts(previous,counts,last) {
  const keys = ['seed','answered','sibling','failed','join'];
  assert.deepEqual(Object.keys(counts).sort(),[...keys].sort(),'counter keys');
  return Object.fromEntries(keys.map(key => {
    assert.ok(Number.isSafeInteger(counts[key]) && counts[key] >= 0,'invalid count '+key);
    const total=(previous[key] ?? 0)+counts[key];
    assert.ok(Number.isSafeInteger(total) && total>=(last[key]??0),'decreasing or unsafe count '+key);
    return [key,total];
  }));
}

// A restarted leg begins with zero local counters. A live leg keeps its own.
// Close the old process before creating its replacement, even between two items.
export async function resumeCase(item,mode,bridge) {
  // Used by the standalone Swift harness and the worker tests.
  const {reply,finish} = questions(item);
  const output = await runQuestions(structuredClone({request:item.request}),mode,reply,bridge);
  finish();
  return output;
}

export async function runQuestions(item,mode,respond,bridge) {
  assert.ok(modes.includes(mode));
  const prompts = [];
  // Completed legs are added only once. The last observation also includes
  // the live leg, whose counters may stay unchanged but cannot go backwards.
  let completed = {};
  let last = {};
  let current = worker(bridge);
  try {
    let reply = await current.step(item.request);
    while (reply.terminal === 'paused') {
      const {prompt,save} = reply;
      const counts = addCounts(completed,reply.calls,last);
      assert.ok(counts.answered<=prompts.length,'answer before delivery');
      const branch=item.request.kind.startsWith('branch-');
      assert.ok(counts.sibling<=Number(branch),'unexpected sibling at pause');
      assert.equal(counts.failed,0,'failure before answer');
      last=counts;
      assert.equal(counts.join,0,'joined while waiting');
      assert.equal(counts.seed,1,'seed calls at pause');
      assert.ok(save,'missing continuation');
      const answer = respond(prompt);
      prompts.push(prompt);
      if (mode === 'restart') {
        await current.finish();
        completed = counts;
        current = worker(bridge);
        reply = await current.step({...item.request,save,answer});
      } else reply = await current.step({answer});
    }
    await current.finish();
    return {...reply,prompts,calls:addCounts(completed,reply.calls,last)};
  } finally {
    await current.close();
  }
}
