import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { validateResumes, modes } from './resume-data.mjs';
import { scopes as scopeTable } from './scopes.mjs';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const verifyDigest = (bytes, digest) => assert.equal(sha(bytes), digest, 'file digest');
const same = (a,b) => assert.deepEqual([...a].sort(), [...b].sort());
const distinct = items => assert.equal(new Set(items).size, items.length, 'duplicate ID');

// JSON.parse alone silently accepts a duplicate key. Check the original tokens,
// including escaped spellings, before trusting any parsed document.
export function parse(raw) {
  const value = JSON.parse(raw, (_, item) => Object.is(item,-0) ? 0 : item);
  const keys = [];
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if (token === '{') keys.push(new Set());
    else if (token === '}') keys.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      assert.ok(!keys.at(-1).has(key), 'duplicate property '+key);
      keys.at(-1).add(key);
    } else if (!token.startsWith('"')) {
      assert.ok(/^-?\d+$/.test(token) && Number.isSafeInteger(Number(token)), 'portable integer required');
    }
  }
  return value;
}

const validators = new Map();
function schema(def, value) {
  const key = sha(JSON.stringify(def));
  if (!validators.has(key)) validators.set(key, new Ajv({strict:true,strictTuples:false}).compile(def));
  const check = validators.get(key);
  assert.ok(check(value), JSON.stringify(check.errors));
}

function references(chart) {
  const seen = new Set();
  const include = id => {
    assert.ok(!seen.has(id), 'duplicate stage '+id);
    seen.add(id);
  };
  for (const step of chart) {
    if (step.loopTo) assert.ok(chart.slice(0,chart.indexOf(step)).some(s => s.id === step.loopTo));
    if (step.id) include(step.id);
    if (step.subflow) references(step.subflow);
    for (const child of step.fork ?? step.branches ?? []) include(child.id);
    if (step.decide) {
      const ids = step.branches.map(b => b.id);
      for (const dest of [step.fallback,...step.decide.map(d => d.then)]) assert.ok(ids.includes(dest));
    }
  }
}

export function validate(data) {
  const {manifest, core, prefixes, scenarios, schemas, controls} = data;
  schema(schemas.manifest, manifest);
  schema(schemas.prefixes, prefixes);
  schema(schemas.scenarios, scenarios);
  schema(schemas.resume,data.resumes);
  validateResumes(data.resumes);
  const all = [...scenarios,...data.resumes];
  const ids = manifest.cases.map(c => c.id);
  distinct([...ids,...all.map(s => s.id)]);
  same(ids, Object.keys(core));
  same(ids, Object.keys(prefixes));
  same(manifest.groups.extensions, all.filter(s => s.expect).map(s => s.id));
  same(manifest.groups.diagnostics, scenarios.filter(s => !s.expect).map(s => s.id));
  for (const {id,file} of manifest.cases) {
    assert.equal(file,'cases/'+id+'.json');
    const fixture = core[id];
    schema(schemas.case, fixture);
    assert.equal(fixture.id,id);
    references(fixture.chart);
    const steps = prefixes[id];
    const scopes = scopeTable(fixture.expect);
    const fork = fixture.chart.find(s => s.fork);
    same(Object.keys(steps), [...Object.keys(scopes), ...(fork ? ['parallel'] : [])]);
    for (const [name,scope] of Object.entries(scopes)) {
      assert.equal(steps[name].length,scope.record.commitLog.length);
      assert.deepEqual(steps[name].at(-1),scope.state);
    }
    if (fork) {
      const log = fixture.expect.record.commitLog;
      for (const [i,chain] of steps.parallel.chains.entries()) {
        for (const index of chain) assert.equal(log[index].runtimeStageId.split('#')[0],fork.fork[i].id);
      }
    }
  }
  assert.ok(prefixes[controls.orders.id].parallel);
  for (const defect of controls.defects) assert.ok(Object.hasOwn(core,defect.id));
  return data;
}

export const required = [
  'schema.json','checks/prefixes.json','checks/scenarios.json','controls/checker.json',
  'schemas/manifest.json','schemas/scenarios.json','schemas/prefixes.json','schemas/report.json',
  'rules/contract.md','checks/resume.json','schemas/resume.json',
];

export function load(dir = root, pin) {
  const read = path => readFileSync(join(dir,path));
  const raw = read('manifest.json');
  if (pin) verifyDigest(raw,pin);
  const manifest = parse(raw.toString());
  const files = {};
  const paths = [...required, ...readdirSync(join(dir,'cases')).filter(p => p.endsWith('.json')).map(p => 'cases/'+p)];
  same(paths,Object.keys(manifest.files));
  for (const path of paths) {
    const bytes = read(path);
    verifyDigest(bytes, manifest.files[path]);
    if (path.endsWith('.json')) files[path] = parse(bytes.toString());
  }
  const schemas = Object.fromEntries(['manifest','scenarios','prefixes','report','resume'].map(k => [k,files['schemas/'+k+'.json']]));
  schemas.case = files['schema.json'];
  schema(schemas.manifest,manifest);
  return validate({
    digest:sha(raw), manifest, schemas,
    core:Object.fromEntries(manifest.cases.map(({id,file}) => [id,files[file]])),
    prefixes:files['checks/prefixes.json'], scenarios:files['checks/scenarios.json'],
    controls:files['controls/checker.json'],resumes:files['checks/resume.json'],
  });
}

export function checkReport(report, data) {
  schema(data.schemas.report,report);
  assert.equal(report.manifestSha256,data.digest);
  assert.deepEqual(report.settings,data.manifest.settings);
  const engines = Object.keys(report.engines);
  const readers = Object.keys(report.readers);
  same(engines,Object.keys(report.claims));
  const wanted = new Map();
  const key = (id,writer,check,reader='') => JSON.stringify([id,writer,check,reader]);
  for (const writer of engines) {
    assert.notEqual(writer,'fixture');
    for (const name of report.claims[writer]) assert.ok(data.manifest.groups.extensions.includes(name));
    for (const id of Object.keys(data.core)) {
      for (const area of ['execution','record']) wanted.set(key(id,writer,area),'required');
    }
    for (const {id} of data.resumes) {
      const kind = report.claims[writer].includes(id) ? 'required' : 'optional';
      for (const mode of modes) wanted.set(key(id,writer,'resume-'+mode),kind);
    }
    for (const {id,expect} of data.scenarios) {
      const claimed = report.claims[writer].includes(id);
      wanted.set(key(id,writer,expect ? 'behavior' : 'diagnostic'), !expect ? 'observe' : claimed ? 'required' : 'optional');
    }
  }
  for (const id of Object.keys(data.core)) for (const writer of ['fixture',...engines]) {
    for (const reader of readers) wanted.set(key(id,writer,'replay',reader),'required');
  }
  for (const row of report.results) {
    const code = key(row.id,row.writer,row.check,row.reader);
    const kind = wanted.get(code);
    assert.ok(kind,'unexpected or duplicate result '+code);
    wanted.delete(code);
    if (kind === 'optional') assert.ok(['untested','unsupported'].includes(row.status));
    if (kind === 'observe') {
      assert.ok(['observed','error'].includes(row.status));
      if (row.status === 'observed') assert.ok(row.observation);
    }
    if (kind === 'required') assert.ok(['pass','fail','error'].includes(row.status));
    assert.equal(!!row.difference, ['fail','error'].includes(row.status));
  }
  assert.equal(wanted.size,0,'missing results');
  return !report.results.some(r => ['error','fail'].includes(r.status));
}
