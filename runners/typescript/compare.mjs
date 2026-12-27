import { observe } from './inputs.mjs';
import { execution, record, replay, scenario } from './judge.mjs';
import { modes } from './resume-data.mjs';
import { checkReport } from './bundle.mjs';

function difference(error) {
  return {
    path:error.message.split('\n')[0] || error.name,
    expected:error.expected === undefined ? 'valid result' : error.expected,
    observed:error.actual === undefined ? error.message : error.actual,
  };
}

function check(row,fn) {
  try {
    fn();
    return {...row,status:'pass'};
  } catch (error) {
    return {...row,status:error.name === 'AssertionError' ? 'fail' : 'error',difference:difference(error)};
  }
}

export async function compare(data, header, writers, readers) {
  const results = [];
  const evidence = {};
  const report = {...header,version:data.manifest.version,manifestSha256:data.digest,
    settings:data.manifest.settings,results};
  for (const [id,fixture] of Object.entries(data.core)) {
    const steps = data.prefixes[id];
    evidence[id] = {};
    for (const writer of ['fixture',...Object.keys(writers)]) {
      let output;
      const source = {id,writer};
      try {
        output = structuredClone(writer === 'fixture' ? fixture.expect : await writers[writer].core(structuredClone(fixture.chart)));
      } catch (error) {
        for (const area of ['execution','record']) {
          results.push({...source,check:area,status:'error',difference:difference(error)});
        }
        for (const reader of Object.keys(readers)) {
          results.push({...source,check:'replay',reader,status:'error',difference:difference(error)});
        }
        continue;
      }
      const points = {};
      evidence[id][writer] = {output,points};
      if (writer !== 'fixture') {
        results.push(check({...source,check:'execution'},() => execution(output,fixture.expect)));
        results.push(check({...source,check:'record'},() => record(output,fixture,steps)));
      }
      for (const [reader,read] of Object.entries(readers)) {
        results.push(check({...source,check:'replay',reader},() => {
          points[reader] = structuredClone(read(structuredClone(output)));
          replay(points[reader],output,fixture,steps);
        }));
      }
    }
  }
  for (const item of data.resumes) {
    const {id} = item;
    evidence[id] = {};
    for (const [writer,adapter] of Object.entries(writers)) {
      evidence[id][writer] = {};
      for (const mode of modes) {
        const row = {id,writer,check:'resume-'+mode};
        if (!header.claims[writer].includes(id)) {
          results.push({...row,status:'untested'});
          continue;
        }
        try {
          const output = await observe(adapter,item,mode);
          evidence[id][writer][mode] = output;
          results.push(check(row,() => scenario(output,item)));
        } catch (error) {
          const problem = difference(error);
          evidence[id][writer][mode] = {problem};
          results.push({...row,status:error.name === 'AssertionError' ? 'fail' : 'error',difference:problem});
        }
      }
    }
  }
  for (const item of data.scenarios) {
    const {id,expect} = item;
    evidence[id] = {};
    for (const [writer,adapter] of Object.entries(writers)) {
      const row = {id,writer,check:expect ? 'behavior' : 'diagnostic'};
      if (expect && !header.claims[writer].includes(id)) {
        results.push({...row,status:'untested'});
        continue;
      }
      try {
        const output = await observe(adapter,item);
        evidence[id][writer] = output;
        if (expect) results.push(check(row,() => scenario(output,item)));
        else {
          const {terminal,state} = output;
          results.push({...row,status:'observed',observation:{terminal,state}});
        }
      } catch (error) {
        results.push({...row,status:'error',difference:difference(error)});
      }
    }
  }
  return {report,evidence,ok:checkReport(report,data)};
}
