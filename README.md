# FootPrint flowchart cases

Shared test cases for comparing native flowchart engines. Each file under
[`cases/`](cases/) gives a chart, the state it should produce, and a JSON
record that Foottrace can replay. The cases live here so the engine packages
can ship independently.

Start with [sequence](cases/sequence.json). Three stages set a value, save
a copy and change the original. The expected record identifies the stage
that read the original value even though the final state has changed.

## Run the reference tests

From this repository with Node.js 22 or newer and npm installed, run

```sh
cd runners/typescript
npm ci --ignore-scripts
npm test
```

The runner uses the published TypeScript engine from Node.js. Its
[lockfile](runners/typescript/package-lock.json) pins all test dependencies.
No checkout or build of the engine is required.

The Rust and Swift adapters live in separate repositories. The paths below assume sibling checkouts.

| Implementation | Status |
| --- | --- |
| TypeScript | Nine cases using footprintjs 16.0.0 and foottrace 4.3.1 |
| Rust | `../footprint-rs/scripts/verify.mjs`, 9/9 rechecked with Foottrace |
| Swift | `../footprint-swift/scripts/verify.mjs`, 9/9 previously checked at 292bb35 with the 15.3.0 and 4.2.0 baseline |

## Additional behavior checks

[behavior.json](behavior.json) contains independent scenario parameters and expected
outcomes. The Rust comparison runner at `../footprint-rs/scripts/scenarios.mjs` passes
only the inputs to native implementations. Arithmetic maps x to 3x and adds 3.
Approval asks for a decision about n. The failure case writes in two branches and
fails one of them. The mount case returns an array to an existing parent key.
These checks are separate from the original chart grammar and nine fixtures.

## What to compare

| Case | Observable result |
| --- | --- |
| [Stage](cases/stage-read-own-write.json) | A stage sees its own write and preserves an explicit null. |
| [Sequence](cases/sequence.json) | A later write leaves an earlier copy intact. |
| [Scope writes](cases/scope-writes.json) | Nested merges preserve siblings, appended items retain duplicates and a delete removes the key. |
| Decider [first match](cases/decider-first-match.json), [boundary](cases/decider-second-match.json) and [fallback](cases/decider-fallback.json) | Only the selected branch commits. |
| [Fork and join](cases/fork-join.json) | Siblings write the same key under separate paths. The join reads both and the parent keeps its own value. |
| [Loop](cases/loop.json) | Each visit gets a distinct runtime ID. The counter stops at two. |
| [Subflow](cases/subflow.json) | Only mapped values cross the boundary. The child has its own replayable record. |

## Add a case or a runner

1. Add a JSON file named after its `id` in `cases/`. Follow the [case schema](schema.json).
   Use unique stage names in each chart. Write the expected state and record by hand.
2. Build the chart using only `chart`. Each ordinary stage executes `ops` in order.
   `copy` reads a dot-separated path. `add` reads an integer and adds the given value.
   Both write using `set`. Deciders take the first matching threshold. A loop checks
   its stop condition after the body. Subflow maps use destination keys and source names.
3. Compare the live state and recorded commits with `expect`. Replay the actual JSON
   and the fixture record separately using Foottrace. Repeat for each child.
4. Keep adapters and dependencies in `runners/<language>/`. Pin the Git commit
   of the cases when comparing runs across implementations. Record disagreements
   in [findings](FINDINGS.md) before changing an expectation.

The schema describes these test inputs and their expected results. The
[Foottrace record contract](https://github.com/footprintjs/foottrace/blob/main/docs/guides/record-contract.md)
defines the underlying record. The experiment leaves retries, pause and resume,
timeouts, redaction, narrative and nested dynamic forks open for later work.
