import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { load, root, required, sha } from './bundle.mjs';

// Maintainer-only inventory. Never derive expected answers from an engine.
const read = file => readFileSync(join(root,file));
const cases = readdirSync(join(root,'cases')).filter(f => f.endsWith('.json')).sort()
  .map(file => ({id:file.slice(0,-5),file:'cases/'+file}));
const scenarios = JSON.parse(read('checks/scenarios.json'));
const resumes = JSON.parse(read('checks/resume.json'));
const paths = [...required,...cases.map(entry => entry.file)].sort();
const manifest = {
  version:'1.0.0-rc.2',
  record:{
    revision:'0d50d8c394cb17dd9d6aef7cc8737e3ff2e57bd4',
    document:'https://github.com/footprintjs/foottrace/blob/0d50d8c394cb17dd9d6aef7cc8737e3ff2e57bd4/docs/guides/record-contract.md'
  },
  settings:{writes:'delta',reads:'prefix',forkFailure:'fail-fast'},
  cases,
  groups:{
    extensions:[...scenarios,...resumes].filter(s => s.expect).map(s => s.id),
    diagnostics:scenarios.filter(s => !s.expect).map(s => s.id),
  },
  files:Object.fromEntries(paths.map(path => [path,sha(read(path))])),
};
writeFileSync(join(root,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(load().digest);
