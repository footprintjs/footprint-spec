import assert from 'node:assert/strict';

export const modes = ['live','restart'];

// Cross-field checks for the four fixtures. All expected values are authored
// in the bundle. A runner never generates the answer key from its engine.
export function validateResumes(cases) {
  for (const {id,request,answers,expect} of cases) {
    const {kind,items} = request;
    const branch = kind.startsWith('branch-');
    assert.equal(id,'resume-'+kind);
    const keys = items ?? [branch ? 'review' : 'child'];
    assert.deepEqual(answers.map(a => a.prompt).sort(),[...keys].sort());
    const byKey = new Map(answers.map(a => [a.prompt,a.answer]));
    assert.equal(new Set(byKey.values()).size,keys.length,'use distinct answers');
    assert.equal(expect.calls.answered,keys.length);
    assert.equal(expect.calls.sibling,Number(branch));
    assert.equal(expect.calls.failed,Number(kind === 'branch-failure'));
    if (items) {
      assert.deepEqual(expect.state.items,items);
      assert.deepEqual(expect.state.out,items.map((item,index) => ({item,index,answer:byKey.get(item)})));
    } else if (branch) {
      assert.equal(expect.state.answer,'parent');
      assert.deepEqual(expect.state.runs,{a:{before:1,answer:byKey.get('review')},b:{done:true}});
    } else assert.equal(expect.state.answer,byKey.get('child'));
  }
}
