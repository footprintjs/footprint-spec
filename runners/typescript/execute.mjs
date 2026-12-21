import { setImmediate as yieldTurn } from 'node:timers/promises';
import { decide, flowChart, FlowChartExecutor } from 'footprintjs';

// The adapter only sees the chart. Expected results never drive execution.
function handler({ ops }) {
  return scope => {
    for (const { op, key, value, from } of ops) {
      switch (op) {
        case 'set': scope.$setValue(key, structuredClone(value)); break;
        case 'merge': scope.$update(key, structuredClone(value)); break;
        case 'append': scope[key].push(...structuredClone(value)); break;
        case 'delete': scope.$delete(key); break;
        case 'copy': scope.$setValue(key, scope.$read(from)); break;
        case 'add': scope.$setValue(key, scope.$read(from) + value); break;
        default: throw new Error('Unsupported operation: ' + op);
      }
    }
  };
}

function mapper(fields) {
  return source => Object.fromEntries(
    Object.entries(fields).map(([key, from]) => [key, source[from]])
  );
}

function build([first, ...steps], deferBranch) {
  let chart = flowChart(first.id, handler(first), first.id);
  for (const step of steps) {
    const { id } = step;
    if (step.ops) {
      chart.addFunction(id, handler(step), id);
    } else if (step.decide) {
      const rules = step.decide.map(({ key, gte, then }) => ({
        when: { [key]: { gte } }, then,
      }));
      const choice = chart.addDeciderFunction(id, s => decide(s, rules, step.fallback), id);
      for (const branch of step.branches) {
        choice.addFunctionBranch(branch.id, branch.id, handler(branch));
      }
      chart = choice.end();
    } else if (step.fork) {
      chart.addListOfFunction(step.fork.map(branch => ({
        id: branch.id, name: branch.id,
        fn: async scope => {
          if (branch.id === deferBranch) await yieldTurn();
          handler(branch)(scope);
        },
      })), { failFast: true });
    } else if (step.loopTo) {
      chart.addFunction(id, scope => {
        if (scope.$read(step.until.key) >= step.until.gte) scope.$break();
      }, id).loopTo(step.loopTo);
    } else if (step.subflow) {
      chart.addSubFlowChartNext(id, build(step.subflow), id, {
        inputMapper: mapper(step.input), outputMapper: mapper(step.output),
      });
    } else {
      throw new Error('Unsupported chart step: ' + JSON.stringify(step));
    }
  }
  return chart.build();
}

export async function execute(chart, deferBranch) {
  const engine = new FlowChartExecutor(build(chart, deferBranch), {
    commitValues: 'delta', writeProvenance: 'reads-prefix',
  });
  await engine.run({ maxIterations: 32 });
  const { initialState, commitLog, sharedState, subflowResults } = engine.getSnapshot();
  const children = {};
  // A mount also has a runtime-id alias. Each fixture here mounts a child once.
  for (const [id, result] of Object.entries(subflowResults ?? {})) {
    if (id.includes('#')) continue;
    const { initialState, history, globalContext } = result.treeContext;
    children[id] = { state: globalContext, record: { initialState, commitLog: history } };
  }
  return { state: sharedState, record: { initialState, commitLog }, children };
}
