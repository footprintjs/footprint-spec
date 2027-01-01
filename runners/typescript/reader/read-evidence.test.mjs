import { test } from 'node:test';
import assert from 'node:assert/strict';
import { javascript } from './reference.mjs';

const operation = {verb:'set',path:'out',readKeys:['x']};
const reader = {runtimeStageId:'read',trace:[operation],overwrite:{out:1}};
const writer = {runtimeStageId:'seed',trace:[{verb:'set',path:'x'}],overwrite:{x:2}};
const confirmed = {before:null,during:[],initial:'present',recorded:true,gaps:[]};
const damaged = {...confirmed,recorded:false,gaps:['commit-gap','unconfirmed-read']};

function read(commitLog,at=commitLog.length-1) {
  const record = JSON.stringify({initialState:{x:null,list:[]},commitLog});
  return javascript({id:'read',record,question:{kind:'readSources',path:['x'],at}}).answer;
}

test('a read needs a complete saved operation, including its operand', () => {
  for (const row of [
    {...reader,overwrite:{}},
    {...reader,trace:[{...operation,verb:'merge'}]},
    {...reader,trace:[{...operation,verb:'append'}]},
    {...reader,trace:[{...operation,cleared:true}]},
  ]) assert.deepEqual(read([row]),damaged);
});

test('one broken operation or a missing stage invalidates the whole read', () => {
  for (const row of [
    {...reader,trace:[{...operation,verb:'unknown'}]},
    {...reader,trace:[operation,{verb:'set',path:'missing'}]},
    {...reader,trace:[operation,null]},
    {trace:reader.trace,overwrite:reader.overwrite},
  ]) assert.deepEqual(read([row]),damaged);
});

test('a null value, a marked clear and a delete are valid evidence', () => {
  for (const row of [
    reader,
    {...reader,overwrite:{out:null}},
    {...reader,trace:[{...operation,cleared:true}],overwrite:{}},
    {...reader,trace:[{...operation,verb:'delete'}],overwrite:{}},
  ]) assert.deepEqual(read([row]),confirmed);
});

test('a list edit that fails during replay does not invalidate a well-formed read', () => {
  const update = {...reader,trace:[{...operation,path:'list\u001f3'}],overwrite:{list:{3:1}}};
  const remove = {...reader,trace:[operation,{verb:'delete',path:'out\u001f0'}],overwrite:{out:[1]}};
  for (const row of [update,remove]) {
    assert.deepEqual(read([row]),confirmed);
    assert.deepEqual(read([row,{...reader,runtimeStageId:'next'}]),{...confirmed,gaps:['commit-gap']});
  }
});

test('current damage preserves earlier writers and mask warnings', () => {
  assert.deepEqual(read([writer,null]),{...damaged,before:0});
  assert.deepEqual(read([{...writer,redactedPaths:['x']},{...reader,overwrite:{}}]),
    {...damaged,before:0,gaps:['commit-gap','redacted','unconfirmed-read']});
});

test('a missing identity is never a continuation, even across adjacent gaps', () => {
  assert.deepEqual(read([null]),damaged);
  assert.deepEqual(read([null,null]),damaged);
  assert.deepEqual(read([{},{}]),damaged);
  assert.deepEqual(read([{...reader,overwrite:{}},reader]),
    {...damaged,gaps:['commit-gap','continuation','unconfirmed-read']});
});

test('an earlier null keeps its position and permits later evidence', () => {
  assert.deepEqual(read([writer,null,reader]),{...confirmed,gaps:['commit-gap']});
  assert.deepEqual(read([writer,null,{...writer,runtimeStageId:'later'},reader]),
    {...confirmed,before:2,gaps:['commit-gap']});
});

test('timing excludes unreadable neighbors outside the read window', () => {
  const first = {...writer,idx:0};
  const timed = {...reader,beganAt:1};
  assert.deepEqual(read([first,null,timed]),{...confirmed,before:0});
  assert.deepEqual(read([first,timed,null,{...writer,idx:5}],1),{...confirmed,before:0});
});
