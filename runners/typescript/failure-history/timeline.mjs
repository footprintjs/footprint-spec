import assert from 'node:assert/strict';
import {scopes} from '../scopes.mjs';

// A run may expose cumulative snapshots or disjoint wait segments. Remember
// the visible prefix separately from the checkpoint used to restore state.
export function timeline() {
  const visible=new Map();
  const issued=new Map();
  return {
    restart(coverage) {
      // A restored suffix starts a new prefix. Earlier visits still belong
      // to the same run and must not be emitted a second time.
      if(coverage==='since-restore')visible.clear();
    },
    inspect(row) {
      const records=scopes(row);
      for(const name of visible.keys())assert.ok(Object.hasOwn(records,name),'missing scope prefix '+name);
      for(const [name,scope] of Object.entries(records)){
        const prefix=visible.get(name)??[];
        const seen=new Set(issued.get(name));
        const log=scope.record.commitLog;
        if(!row.segment){
          assert.deepEqual(log.slice(0,prefix.length),prefix,'changed or missing prefix '+name);
        }
        // A wait segment is only the delta. The final live record must
        // contain the concatenation of all segments from this session.
        const extra=row.segment ? log : log.slice(prefix.length);
        for(const entry of extra){
          const id=entry.runtimeStageId;
          assert.ok(typeof id==='string' && id.length,'missing stage identity');
          // A fork can have a distinct repeat bundle for the same visit.
          const visit=JSON.stringify([id,entry.phase??null]);
          assert.ok(!seen.has(visit),'duplicate history entry '+name+' '+id);
          seen.add(visit);
        }
        // A refused attempt is observable, but the next try starts at the
        // unchanged wait. Its first accepted visit may reuse the attempt ID.
        if(row.terminal==='refused')continue;
        visible.set(name,[...prefix,...extra]);
        issued.set(name,seen);
      }
    }
  };
}
