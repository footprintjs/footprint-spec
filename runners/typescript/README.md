# Running the conformance checks

Run npm test here to check the original adapter, schemas, deliberate defects and checker. The original verify.mjs remains available for existing native adapters. The contract checker adds intermediate replay and independent execution and record results.

To reproduce a pinned data-only run, start from the same clean spec commit, with Node 22 or newer, locked npm dependencies and the Rust and Cargo tools on PATH. Supply an unused folder for export. Use the printed digest from the reviewed version and keep the output outside the source tree.

```sh
node export.mjs /path/to/bundle
node run.mjs /path/to/footprint-rust /path/to/results /path/to/bundle MANIFEST_SHA256
```

* **report.json** contains an entry for every writer, area and case. A failed claim or job error returns a nonzero exit. Use the case ID, writer and reader to find the first difference in evidence.json. For the default observation compare terminal outcome and presence of joined.
* **evidence.json** holds the actual case outputs, records and intermediate reader states. The core uses each engine's own chart adapter. The JavaScript worker runs the original chart adapter in a separate process. The Rust chart and scenario adapters come from the pinned Rust project.
* **approval-history.json** compares live and fresh-process continuations for the original approvals and all four resume cases. Each pair uses the same request. Inspect the initial state and visible stage IDs. The optional contract checks prompts, invocation counts and final state. These additional comparisons check both readers against the same post-resume record. They do not require identical history boundaries.

The adapters receive only the chart or scenario input. For pauses, the harness checks each prompt and callback counts before supplying the current answer. The two-item test restarts after both prompts and checks answer ownership independently of arrival order. It holds the save in memory, closing the first process before starting a replacement for restart. Adapter processes have a ten-second limit. A report is evidence for its exact input revision. Never label a dirty run as a release.

The bundle is the actual manifest plus its listed files. Only maintainers preparing a new version should use freeze.mjs. It refreshes file digests without generating answers. Preserve prior pins. Run all controls before using new data.

## Reading the results

A successful final state alone cannot prove the order of a fork. The checker looks for the branch's set operation and its value on the original visit. Either branch may finish first. When the flow joins, the join must be the last root visit and must set the joined flag. A rejected answer cannot join. The [history companion](failure-history/) also checks who wrote each answer, including false and null, and skips writes already covered by a verified restore boundary.

Check the counters before sending another answer. A worker cannot have received more answers than the driver sent. A live count cannot decrease. A new process starts at zero, so add earlier counts once. An approval restart has one resume and no new seed or question.

Each JSON reply has one value per key. The checker rejects duplicate keys even when one spelling uses a Unicode escape. A private save may contain fractional values. The bundle's portable integer rule still applies to test data.
