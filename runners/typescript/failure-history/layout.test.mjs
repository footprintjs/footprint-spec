import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {linkInputs} from './layout.mjs';

test('Swift probe links complete products in either SwiftPM layout', () => {
  const bin = mkdtempSync(join(tmpdir(), 'merge-layout-'));
  try {
    const archive = join(bin,'libFootprint.a');
    writeFileSync(archive, '');
    assert.throws(()=>linkInputs(bin), /Missing Footprint/);
    const modules = join(bin,'Modules');
    const objects = join(bin,'Footprint.build');
    mkdirSync(modules);
    mkdirSync(objects);
    writeFileSync(join(modules,'Footprint.swiftmodule'), '');
    writeFileSync(join(objects,'not-an-object'), '');
    assert.throws(()=>linkInputs(bin), /Missing Footprint/);
    const part = join(objects,'Scope.swift.o');
    writeFileSync(part, '');
    assert.deepEqual(linkInputs(bin),['-I', modules, part]);
    mkdirSync(join(bin,'Footprint.swiftmodule'));
    assert.deepEqual(linkInputs(bin),['-I', bin, archive]);
  } finally {
    rmSync(bin, {recursive:true});
  }
});
