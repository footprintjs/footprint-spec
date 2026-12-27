import assert from 'node:assert/strict';

// Only bundle values have to be portable integers. Worker envelopes can
// include private engine saves with fractional time and other numeric fields.
// JSON.parse alone silently accepts a duplicate key. Check the original tokens,
// including escaped spellings, before trusting any parsed document.
export function decode(raw,{portable=false}={}) {
  const value = JSON.parse(raw, portable ? (_,item)=>Object.is(item,-0) ? 0 : item : undefined);
  const keys = [];
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
    if (token === '{') keys.push(new Set());
    else if (token === '}') keys.pop();
    else if (token.endsWith(':')) {
      const key = JSON.parse(token.slice(0,-1));
      assert.ok(!keys.at(-1).has(key), 'duplicate property '+key);
      keys.at(-1).add(key);
    } else if (portable && !token.startsWith('"')) {
      assert.ok(/^-?\d+$/.test(token) && Number.isSafeInteger(Number(token)), 'portable integer required');
    }
  }
  return value;
}
