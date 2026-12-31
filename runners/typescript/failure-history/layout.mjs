// SwiftPM reports its own bin path. Use only products from that directory.
import {existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export function linkInputs(bin) {
  const library = join(bin, 'libFootprint.a');
  if (existsSync(library) && existsSync(join(bin, 'Footprint.swiftmodule'))) {
    return ['-I', bin, library];
  }
  const objects = join(bin, 'Footprint.build');
  const modules = join(bin, 'Modules');
  const inputs = existsSync(objects) ? readdirSync(objects)
    .filter(name => name.endsWith('.swift.o')).sort().map(name => join(objects, name)) : [];
  assert.ok(inputs.length && existsSync(join(modules,'Footprint.swiftmodule')),
    'Missing Footprint module or link inputs in the current SwiftPM products');
  return ['-I', modules, ...inputs];
}
