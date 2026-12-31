# Compare saved-record readers

This development tool runs [reader 0.1.0](../../../reader/0.1.0/). The JSON cases are independent of the tool. Neither native library loads JavaScript. Use only trusted local adapter binaries.

1. Build the Rust example in the native reader repository with `cargo build --locked --example reader_contract`. Set RUST to the absolute path of the resulting executable.
2. Build the Swift adapter using scripts/README.md in the Swift reader repository. Set SWIFT to its absolute executable path.
3. From runners/typescript, run the following with Node.js 22 or newer. Choose a fresh report name on every run.

~~~sh
npm ci --ignore-scripts
npm test
node reader/run.mjs "$RUST" "$SWIFT" report.json
~~~

The strict command writes a report and exits unsuccessfully on any difference. A zero exit in the optional review mode below means the list of discrepancies is exactly as recorded. A newly fixed answer makes the list stale and fails that mode too. Both modes show actual matches and differences separately. Missing, extra and duplicate responses are errors.

~~~sh
node reader/run.mjs "$RUST" "$SWIFT" review.json --review-known
~~~

## What the comparison measures

The JS adapter uses the locked Foottrace 4.6.3 package. It calls findReadSources for preceding and possible writers and initial presence. The adapter adds bounds checks, exact read-name and continuation checks, timing validity and replay warnings through the exclusive end. This is why a skipped row can appear with a warning even though the JS source method by itself supplies no warning. For unchanged writes it calls findUnchangedWrites, keeps the position and reason, and normalizes name ordering. Replay uses stateAt and findLastWriter.

[Recorded observations](reference.mjs) are specific to that JS package and exact question and answer pairs. They do not apply to either native adapter.

| Observation | Cases | What differs |
| --- | --- | --- |
| FT-JS-01 | damaged/source | The JS source search credits a commit skipped during replay. |
| FT-JS-02 | initial-remove/child and initial-equal/child | A parent edit is evaluated without the starting child value. |
| Saved and live evidence | witness-live/gap and saved-mask/gap | JS can accept a claim of live capture and disregard a saved restriction. The companion never upgrades trust from bytes alone. |
| Array masking | array-mask/sibling | A marker inside an array conservatively covers the container in the native readers. JS reports the named path alone. |

The checker deliberately alters answers in its tests. The companion digest and input files must be reviewed independently before updating the pin. Never update the expected facts from a reader's observed output.
