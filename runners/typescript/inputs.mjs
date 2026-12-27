import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';

// The harness owns a fresh prompt table for each writer and each mode.
// Responses are looked up by question, never by the order workers finish.
export function questions(item) {
  const pending = item.answers ? [...item.answers] :
    [{prompt:item.expect.prompt,answer:item.resume.answer}];
  return {
    reply(prompt) {
      const index = pending.findIndex(question => isDeepStrictEqual(question.prompt,prompt));
      assert.ok(index >= 0,'unexpected or repeated question');
      const [question] = pending.splice(index,1);
      return structuredClone(question.answer);
    },
    finish() { assert.equal(pending.length,0,'a required question was skipped'); }
  };
}

export async function observe(adapter,item,mode) {
  const input = structuredClone({id:item.id,request:item.request});
  if (!item.resume && !item.answers) return structuredClone(await adapter.behavior(input));
  const {reply,finish} = questions(item);
  if (item.resume) input.resume = {mode:mode ?? item.resume.mode};
  const result = item.answers ? await adapter.resume(input,mode,reply) : await adapter.behavior(input,reply);
  finish();
  return structuredClone(result);
}
