// Compare the history visible after resume separately from the behavior verdict.
import { deepStrictEqual } from 'node:assert';
import { readWithFoottrace } from './judge.mjs';
import { readWithRust } from './adapters.mjs';

export async function approvals(data,evidence,bridge,writers) {
  const observations = [];
  for (const item of data.scenarios.filter(s => s.resume)) {
    for (const [writer,adapter] of Object.entries(writers)) {
      for (const mode of ['live','restart']) {
        const control = {...item,resume:{...item.resume,mode}};
        const run = mode === item.resume.mode ? evidence[item.id][writer] : await adapter.behavior(control);
        deepStrictEqual(run.calls,item.expect.calls);
        deepStrictEqual(run.state,item.expect.state);
        deepStrictEqual(run.terminal,item.expect.terminal);
        const {record} = run;
        const foottrace = readWithFoottrace({record}).root;
        const rust = readWithRust(bridge,{record}).root;
        deepStrictEqual(foottrace,rust);
        deepStrictEqual(rust.at(-1),item.expect.state);
        observations.push({
          id:item.id,mode,writer,initial:record.initialState,
          stages:record.commitLog.map(b => b.runtimeStageId),foottrace,rust,
        });
      }
    }
  }
  return observations;
}
