import assert from 'node:assert/strict';

export function scopes(output) {
  const {children = {}} = output;
  assert.ok(children && typeof children === 'object' && !Array.isArray(children),'invalid child scopes');
  assert.ok(!Object.hasOwn(children,'root'),'child scope shadows root');
  for (const child of Object.values(children)) {
    assert.ok(child && typeof child === 'object' && !Array.isArray(child),'invalid child scope');
    if (Object.hasOwn(child,'children')) assert.deepEqual(child.children,{},'unexpected nested scopes');
  }
  return {root:output,...children};
}
