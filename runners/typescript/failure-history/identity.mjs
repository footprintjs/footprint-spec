import {createHash} from 'node:crypto';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fileHash=path=>hash(readFileSync(path));

// Observe the module bytes supplied to Node, including any test build
// selected by an earlier loader. Run once in a fresh process before JS use.
export async function javascriptIdentity(){
  const root=new URL('./',import.meta.resolve('footprintjs')).href;
  const modules=new Map();
  const hook=registerHooks({load(url,context,next){
    const result=next(url,context);
    if(url.startsWith(root))modules.set(url.slice(root.length),hash(result.source));
    return result;
  }});
  try { await import('footprintjs'); } finally { hook.deregister(); }
  assert.ok(modules.has('lib/memory/StageContext.js'),'missing JS build evidence');
  const sorted=[...modules].sort(([a],[b])=>a<b?-1:a>b?1:0);
  return {sha256:hash(JSON.stringify(sorted)),count:sorted.length};
}

export function nativeIdentity(spec,work,chart){
  return {spec,
    sources:{rust:fileHash(new URL('./probe.rs',import.meta.url)),
      swift:fileHash(new URL('./Probe.swift',import.meta.url))},
    executables:{rust:fileHash(join(work,'rust-probe')),swift:fileHash(join(work,'swift-probe')),
      chart:fileHash(chart)}};
}

export function verifyNative(expected,current){
  assert.deepEqual(expected,current,'spec revision, probe sources or binaries changed, rebuild native probes');
}
