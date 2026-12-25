import assert from 'node:assert/strict';
import { copyFileSync,mkdirSync } from 'node:fs';
import { dirname,join,resolve } from 'node:path';
import { root,load } from './bundle.mjs';

assert.ok(process.argv[2],'node export.mjs EMPTY_DESTINATION');
const dest = resolve(process.argv[2]);
const {manifest,digest} = load();
mkdirSync(dest);
for (const name of ['manifest.json',...Object.keys(manifest.files)]) {
  mkdirSync(dirname(join(dest,name)),{recursive:true});
  copyFileSync(join(root,name),join(dest,name));
}
console.log(load(dest,digest).digest);
