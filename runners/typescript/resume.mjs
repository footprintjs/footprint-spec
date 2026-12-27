import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { questions } from './inputs.mjs';
import { modes } from './resume-data.mjs';

const jsWorker = fileURLToPath(new URL('./resume-worker.mjs',import.meta.url));

function worker(bridge) {
  const child = spawn(bridge ?? process.execPath,bridge ? [] : [jsWorker],{timeout:10000});
  const closed = once(child,'close');
  const lines = createInterface({input:child.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]();
  let errors = '';
  child.stderr.on('data',chunk => { errors += chunk; });
  return {
    async step(message) {
      child.stdin.write(JSON.stringify(message)+'\n');
      const line = await lines.next();
      assert.ok(!line.done,errors || 'missing worker result');
      return JSON.parse(line.value);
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

function addCounts(previous,counts) {
  const keys = ['seed','answered','sibling','failed','join'];
  assert.deepEqual(Object.keys(counts).sort(),[...keys].sort(),'counter keys');
  return Object.fromEntries(keys.map(key => {
    assert.ok(Number.isSafeInteger(counts[key]) && counts[key] >= 0,'invalid count '+key);
    return [key,(previous[key] ?? 0)+counts[key]];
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
  let completed = {};
  let current = worker(bridge);
  try {
    let reply = await current.step(item.request);
    while (reply.terminal === 'paused') {
      const {prompt,save} = reply;
      const counts = addCounts(completed,reply.calls);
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
    return {...reply,prompts,calls:addCounts(completed,reply.calls)};
  } finally {
    await current.close();
  }
}
