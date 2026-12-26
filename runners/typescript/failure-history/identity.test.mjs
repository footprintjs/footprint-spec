import assert from 'node:assert/strict';
import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import {verifyNative} from './identity.mjs';

test('the same JS package version with different loaded code has a different identity',()=>{
  const hook=`import {registerHooks} from 'node:module';
    registerHooks({load(url,ctx,next){
      const result=next(url,ctx);
      if(!url.endsWith('/lib/memory/StageContext.js'))return result;
      return {...result,source:result.source+'\\n// comparison build'};
    }});`;
  const script=`import {javascriptIdentity} from '${new URL('./identity.mjs',import.meta.url).href}';
    console.log(JSON.stringify(await javascriptIdentity()));`;
  const run=(...opts)=>JSON.parse(execFileSync(process.execPath,[...opts,'--input-type=module','-e',script],{encoding:'utf8'}));
  const control=run();
  assert.deepEqual(control,run());
  const changed=run('--import','data:text/javascript,'+encodeURIComponent(hook));
  assert.equal(control.count,changed.count);
  assert.notEqual(control.sha256,changed.sha256);
});

test('stale probe sources, executables and spec revisions fail before comparison',()=>{
  const saved={spec:'a',sources:{rust:'b',swift:'c'},executables:{rust:'d',swift:'e',chart:'f'}};
  verifyNative(saved,structuredClone(saved));
  for(const key of ['spec','sources','executables']){
    const changed=structuredClone(saved);
    if(key==='spec') changed.spec='old';
    else changed[key].swift='old';
    assert.throws(()=>verifyNative(saved,changed),/rebuild native probes/);
  }
});
