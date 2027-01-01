# Compare saved-record readers

This development tool runs [reader 0.1.0](../../../reader/0.1.0/). The JSON cases are independent of the tool. Neither native library loads JavaScript. Use only trusted local adapter binaries.

1. Build the Rust example in the native reader repository with `cargo build --locked --example reader_contract`. Set RUST to the absolute path of the resulting executable.
2. Build the Swift adapter using scripts/README.md in the Swift reader repository. Set SWIFT to its absolute executable path.
3. From runners/typescript, run the following with Node.js 22 or newer. Choose a fresh report name on every run.

~~~sh
npm ci --ignore-scripts
npm test
node reader/run.mjs "$RUST" "$SWIFT" report.json
node reader/clears.mjs "$RUST" "$SWIFT" clears-report.json
node reader/clears.mjs "$RUST" "$SWIFT" evidence-report.json evidence
~~~

The first reader command checks the original 368 questions including four [supplemental suites](../../../reader/regressions/). The second checks 62 answers about saved clears after conversion to JSON. The third checks the nine evidence cases using strict field comparisons. Reports include the reader version, input digests, counts and discrepancies. Every discrepancy fails the check. Missing, extra and duplicate responses are errors.

## What the comparison measures

The JS adapter loads the exact Foottrace package pinned as `foottrace-reader`. The separate `foottrace` dependency stays at 4.6.3 for the engine tests. It calls findReadSources for preceding and possible writers and initial presence. The adapter adds bounds checks, exact read-name and continuation checks, timing validity and replay warnings through the exclusive end. This is why a skipped row can appear with a warning even though the JS source method by itself supplies no warning. For unchanged writes it calls findUnchangedWrites, keeps the position and reason, and normalizes name ordering. Replay uses stateAt and findLastWriter.

The adapter checks the queried commit separately from the earlier writer window. An unreadable commit keeps its position and cannot confirm a read. A well-formed read can survive a failed list edit. Foottrace 5.0.0 reports that failure through the replay gap text. When updating the pin, check the list-edit regression alongside the missing-operand and null-entry tests.

The checker deliberately alters answers in its tests. The companion digest and input files must be reviewed independently before updating the pin. Never update the expected facts from a reader's observed output.

## Pull request checks

The [Shared reader checks](../../../.github/workflows/readers.yml) workflow runs on every pull request and on pushes to main. A single macOS job builds the Rust and Swift 0.2.0 adapters at their released commits and uses the locked JavaScript reader 5.0.0. It verifies the published checksum list and all 15 files before running the three comparisons and the runner test suite.

The job summary shows 368 original checks, 62 clear checks and 9 evidence checks per reader. A failing command, missing result, shortened group, stale exception or mismatch fails the job. To check the same reports locally, use `all.json`, `clears.json` and `evidence.json` as the three output names above in a fresh directory. From `runners/typescript` run `node reader/ci-report.mjs /path/to/reports`.
