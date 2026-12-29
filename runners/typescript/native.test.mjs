import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { dependencyArgs } from './native.mjs';

test('the probe can link shared and per-crate Cargo outputs on every host', () => {
  const outputs = (...files) => ({filenames:files});
  const local = join('target','debug','deps');
  const shared = [outputs(join(local,'a.rlib')),outputs(join(local,'b.rlib'))];
  assert.deepEqual(dependencyArgs(shared),['-L','dependency='+local]);

  const dirs = ['library','transitive dependency','macro'].map(d => join('build',d,'out'));
  for (const ext of ['so','dll','dylib']) {
    const split = [
      outputs(join(dirs[0],'a.rlib'),join(dirs[0],'a.rmeta')),
      outputs(join(dirs[1],'b.rlib'),join(dirs[1],'c.rlib')),
      outputs(join(dirs[2],'derive.'+ext)),
      outputs(join('examples','chart.exe')),
      {},
    ];
    assert.deepEqual(dependencyArgs(split),dirs.flatMap(dir => ['-L','dependency='+dir]));
  }
});
