import assert from 'node:assert/strict';
import test from 'node:test';
import { load, validate } from './bundle.mjs';
import { scenario } from './judge.mjs';
import { modes } from './resume-data.mjs';
import { resumeCase } from './resume.mjs';

const data = load();
for (const item of data.resumes) {
  for (const mode of modes) {
    test(item.id+' '+mode,async () => {
      const output = await resumeCase(item,mode);
      scenario(output,item);
    });
  }
}

test('reject conflicting inputs, prompt keys, answers and counters before execution',() => {
  for (const change of [
    cases => cases.pop(),
    cases => cases[0].request.kind = 'branch-write',
    cases => cases[1].answers[0].prompt = 'B',
    cases => cases[1].answers[1].answer = 'alpha',
    cases => cases[1].expect.state.out.reverse(),
    cases => cases[2].expect.state.answer = 'leaked',
    cases => cases[3].expect.calls.failed = 0,
  ]) {
    const copy = structuredClone(data);
    change(copy.resumes);
    assert.throws(() => validate(copy));
  }
});

test('catch a skipped question, duplicate callbacks, mixed answers, leaks and swallowed failures',() => {
  const sample = kind => {
    const item = data.resumes.find(c => c.request.kind === kind);
    const output = {...structuredClone(item.expect),prompts:item.answers.map(a => a.prompt)};
    scenario(output,item);
    return {item,output};
  };
  const {item,output} = sample('parallel-items');
  output.prompts.reverse();
  scenario(output,item);
  for (const change of [
    o => o.prompts.pop(),
    o => o.prompts[1] = o.prompts[0],
    o => o.calls.seed++,
    o => o.calls.answered++,
    o => o.state.out[1].answer = o.state.out[0].answer,
  ]) {
    const wrong = structuredClone(output);
    change(wrong);
    assert.throws(() => scenario(wrong,item));
  }
  for (const change of [
    o => o.state.answer = o.state.runs.a.answer,
    o => o.calls.sibling++,
    o => o.calls.join++,
    o => o.calls.failed--,
  ]) {
    const {item,output} = sample('branch-failure');
    change(output);
    assert.throws(() => scenario(output,item));
  }
});
