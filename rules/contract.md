# Flowchart conformance 1.0.0-rc.2

This candidate defines a finite set of observations. An implementation is free to use any data structures, scheduling model, syntax or runtime. The contract is the manifest and exactly the files it lists. Runners are examples. Applications need none of them.

## Reading a bundle

Pin the Git revision and SHA-256 of the exact bytes of manifest.json. Verify the digest of each listed file over its original bytes. Use UTF-8 with LF and JSON Schema draft 7. Reject duplicate keys (including escaped aliases), duplicate IDs, missing or conflicting references, incompatible versions and undeclared operations before execution. Every number in test data is written as an integer between −9007199254740991 and 9007199254740991 inclusive. Zero has one value. Object key order is immaterial. Arrays preserve order and duplicates. Missing, null and deletion are distinct.

The nine case files and schema.json originate at eabddfba6cb9708ee29e56cbf82a7b6214129e97. The manifest pins the underlying Foottrace record document. The case schema constrains the examples here only. The contract version is independent of engine, reader and save versions.

## Core execution

Use a new empty root for each chart. Deliver only chart and fixed settings to the adapter. All nine charts must finish successfully. Compare live state and exact child membership and state. Verify the executed path separately in the record. The runner owns expected results. An adapter must not fill in absent evidence.

* **stage-read-own-write, sequence** — Run operations in order, including reads of pending changes. Set replaces a value. Copy reads a dot-separated path and writes its value. Add reads an integer and writes the sum. Observe snapshots by value.
* **scope-writes** — Merge recursively by object field. Append reads the array and extends it with the given tail. Delete removes a key without a payload.
* **decider-first-match, decider-second-match, decider-fallback** — Use the first rule whose key is greater than or equal to the threshold. Otherwise visit the fallback. Only the selected branch runs. These checks cover selection, without a claim about predicate explanations.
* **loop** — Execute the body before each stop test. Jump to the named prior step while the specified threshold is unmet. Each visit has its own runtime ID.
* **subflow** — Input and output maps are destination to source. Only listed values cross the boundary. The child has its own state and record. The scope table reserves root for the parent. A child called root is invalid in this profile. Compare the child by mount name, excluding runtime aliases. Check both mount phases and the child input commit.
* **fork-join** — Isolate sibling writes under runs / branch ID. Only join after both finish. Number the branch IDs by declaration. Sibling delivery may interleave.

## Records and readers

Use delta writes, the distinct ordered prefix of top-level keys read before each write and explicit fail-fast for core forks. A read is evidence of access only. Preserve path segments separated by U+001F. Match each commit in the fixture including runtimeStageId, phase, trace row order, path, verb, readKeys and payload. Set and append carry overwrite data (append carries the tail), merge carries updates and delete carries neither. Compare initialState and commitLog. Within each commit ignore only stage, stageId, idx, empty redactedPaths arrays and empty updates or overwrite objects. Preserve the original JSON for readers.

In checks/prefixes.json each scope lists the state after each commit in fixture order. Include the initial state as position zero when reporting replay. For each frozen record and each writer, ask each named reader for every position, including child positions. Require no skipped commit. Keep delivery order throughout replay.

For fork-join, parallel.start is the first parallel offset, zero-based. Each chain is an ordered list of zero-based fixture offsets. Match the next delivered commit to an eligible chain head by runtimeStageId and phase, then remove that head. No other event can cross the block. During the block, look up parallel.states using the comma-separated first offsets of chains that have started, in declaration order. The repeat markers leave state unchanged. Compare the ordinary root positions outside the block. The full root list also supplies the canonical delivery example.

## Optional execution cases

checks/scenarios.json separates request, current resume action and expected result. Run each request from scratch. These are behavior checks, with no claim about the exact recorded encoding. Translate each request into these operations, using the specified stage names.

* **arithmetic** — Stage triple writes input multiplied by three as triple. Stage add reads triple and sets add to that value plus three.
* **approval** — Stage seed sets n from input. Stage ask pauses with an object containing n. Check the prompt before providing the answer, including a supplied null. Resume writes answer. Count actual seed, ask and resume calls in that order across the entire interaction. Live keeps the executor. Restart closes the first process and restores its serialized save with the same engine in a fresh process. Never compare saves or exchange them across engines.
* **failure** — Stage seed sets n to 1. Fork two branches. Branch a writes partial equal to 1 and fails deliberately. Branch b writes ok equal to true. Join sets joined to true. Strict means fail-fast, propagating this failure without entering join. Check both the joined marker and recorded join visits. Strict requires neither. Best requires the marker and one visit. Work completed by b before cancellation may vary. Best means best effort, completing b and joining. Default omits the policy. Report the resulting terminal and state as a diagnostic with no expected answer. An unrelated error never satisfies a deliberate failure. This fixture does not control the timing of a late write.
* **mount** — Stage seed sets items from input. Mount child with stage patch setting the child's items from patch. Return an object with the direct field items from child to parent. Use the requested array policy. Compare the full resulting parent state, preserving duplicates.

## Resume cases

Each entry in checks/resume.json defines one optional behavior. A claim requires two separate results, resume-live and resume-restart. Use a new empty root for each. In live mode keep the executor across all answers. In restart mode serialize the private save, close the process and create a fresh process with the same chart and engine at **every** pause. Supply only the current answer after checking the prompt. Match prompts by value, exactly once per key, in either order. Reject skipped or unexpected questions.

Count actual seed and join calls, successful returns of the question operation (answered), executions of branch b (sibling) and deliberate errors raised (failed). Accumulate counts over the whole run, including replaced processes. At every pause require one seed and no join. After the body completes, join writes joined equal to true. Compare the full final state, terminal outcome and counts. These cases make no claim about identical save formats or history boundaries.

* **lazy-child** — Seed answer with the string parent. Load a child at execution time. Its ask stage pauses with child and writes its answer. Map only answer back to the parent.
* **parallel-items** — Seed items from the request. Run a child per item with concurrency two. Each child asks with its item as the prompt and writes answer. Collect item, zero-based index and answer in out, preserving input order. Use distinct replies.
* **branch-write** — Seed answer with parent. Fork with best effort. Branch a writes before equal to 1, asks with review and writes answer inside its own scope. Branch b writes done equal to true. Keep the parent's answer unchanged.
* **branch-failure** — Repeat branch-write, raising a deliberate ordinary error in a immediately after writing the answer. The best effort policy preserves the writes, finishes b once and runs join once.

## Controls and reports

In controls/checker.json apply each defect to a fresh valid original and require failure at its named check. Paths use slash-delimited keys and zero-based array indices. Replay targets the scope to sequence-of-states table including initial state. A replace can add a previously absent field. For orders, keep fixed offsets first and enumerate every permutation of the remaining offsets. Only the listed orders pass. Valid originals must pass too.

Declare the writer, reader and optional case lists before running. Report engine and reader revisions, exact bundle revision and manifest digest, settings, platform and results per schemas/report.json. A core execution claim requires all nine execution checks. A core writer also needs its nine record checks and replay by a named reader. Report reader results per writer and for frozen fixtures separately. Every claimed extension must pass. Unclaimed extensions are unsupported or untested. Observations carry no pass credit. Every required row must occur exactly once. A wrong observation fails with the first difference. A timeout, crash or broken adapter is an error. Invalid suite data stops the job. Preserve original inputs and outputs for diagnosis. No silent skips.

A patch changes no verdict. A minor adds optional capabilities or coverage of an existing rule, requiring a fresh run. Changing required answers, promoting optional behavior or incompatible schemas requires a major version with a migration note. Keep prior pins available. Review disagreements against the original inputs and both outputs before changing a case. No implementation has a deciding vote.
