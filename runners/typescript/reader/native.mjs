import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { decode } from '../json.mjs';

export function native(binary, payload) {
  const result = spawnSync(binary,[],{
    input: JSON.stringify(payload), encoding:'utf8', timeout:120_000, maxBuffer:32*1024*1024
  });
  if (result.error) throw result.error;
  assert.equal(result.status,0,'reader failed '+(result.signal ?? result.status));
  return decode(result.stdout);
}
