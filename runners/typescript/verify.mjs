import assert from 'node:assert/strict';
import { stateAt } from 'foottrace';

function portableRecord(record) {
  // JSON drops the unused undefined payload on a delta delete. The verb survives.
  const saved = JSON.parse(JSON.stringify(record));
  for (const bundle of saved.commitLog) {
    // These tests exercise execution and replay, not display names or log offsets.
    delete bundle.stage;
    delete bundle.stageId;
    delete bundle.idx;
    if (bundle.redactedPaths?.length === 0) delete bundle.redactedPaths;
    for (const key of ['updates', 'overwrite']) {
      if (bundle[key] && !Object.keys(bundle[key]).length) delete bundle[key];
    }
  }
  return saved;
}

function comparisonOrder(log, chart) {
  const result = [...log];
  for (const { fork } of chart) {
    if (!fork) continue;
    const siblings = fork.map(branch => branch.id);
    const rank = entry => siblings.indexOf(entry.runtimeStageId.split('#')[0]);
    const start = result.findIndex(entry => rank(entry) >= 0);
    if (start < 0) continue;
    let end = start;
    while (end < result.length && rank(result[end]) >= 0) end++;
    // Stable grouping preserves the order WITHIN a branch. Never cross the join.
    const block = result.slice(start, end).sort((a, b) => rank(a) - rank(b));
    result.splice(start, block.length, ...block);
  }
  return result;
}

function checkScope(actual, expected, chart) {
  assert.deepEqual(actual.state, expected.state, 'live state');
  const saved = portableRecord(actual.record);
  assert.deepEqual(saved.initialState, expected.record.initialState, 'initial state');
  assert.deepEqual(comparisonOrder(saved.commitLog, chart),
    comparisonOrder(expected.record.commitLog, chart), 'recorded writes, reads, IDs and phases');

  // Replay both documents as written, never the grouped comparison order.
  for (const record of [saved, expected.record]) {
    const replay = stateAt(record, record.commitLog.length - 1);
    assert.equal(replay.skipped, undefined, 'every commit must be readable');
    assert.deepEqual(replay.state, expected.state, 'replayed state');
  }
}

export function verify(actual, { chart, expect }) {
  checkScope(actual, expect, chart);
  const children = expect.children ?? {};
  assert.deepEqual(Object.keys(actual.children).sort(), Object.keys(children).sort(), 'child scopes');
  for (const [id, expected] of Object.entries(children)) {
    checkScope(actual.children[id], expected, []);
  }
}
