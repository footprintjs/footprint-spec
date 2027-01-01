# Saved-record reader 0.1.0 · frozen

Use the [complete file list](../README.md) and [supplemental rules](../regressions/README.md) with this base manifest.

Which writes could a stage have seen? Did another stage keep a write even though the log shows no change? The answers describe recorded evidence in a single scope. A source is a possibility. It does not establish a cause.

This companion leaves the flowchart contract unchanged. Verify the raw UTF-8 bytes of the [manifest](manifest.json) against SHA-256
~~~text
50d8b7a0d038946c9eb77b76502f7f5ccf2be4401fe585c680b6e4275d478bdb
~~~
Then verify each file against its manifest entry. Use LF line endings.

| Examples | What they check |
| --- | --- |
| [Read sources](read-sources.json) | Initial values, overlap, restarts, missing stamps, partial logs, parents and child paths |
| [Retained writes](unchanged-writes.json) | Stage identity, intervals, missing tracking and repeated stages |
| [Restrictions](restrictions.json) | Redaction, disabled tracking and saved claims about live capture |
| [Replay](replay.json) | State and last writer before and after recorded changes |

## How to run a case

Each file is an array of groups. A group has an id, one saved record and checks. A check has its own id, a question and the expected answer. Join the group and check ids with a slash. Give the reader only the id, record and question. Compare every field against the expected answer, including explicit nulls. Object property order is immaterial. Array order and exact string spelling matter. Reject missing, duplicate or extra answers. No implementation-specific exceptions belong in these files.

The optional process adapter receives a single JSON array on standard input. Each item has the form below. The record is serialized once as a JSON string. Return a single array on standard output in any order, with one id and answer per item.

~~~json
[{"id":"example/read","record":"{\"initialState\":{\"x\":null},\"commitLog\":[{\"runtimeStageId\":\"use#0\",\"trace\":[{\"path\":\"result\",\"verb\":\"set\",\"readKeys\":[\"x\"]}],\"overwrite\":{\"result\":1}}]}","question":{"kind":"readSources","path":["x"],"at":0}}]
~~~

~~~json
[{"id":"example/read","answer":{"before":null,"during":[],"initial":"present","recorded":true,"gaps":[]}}]
~~~

Use typed questions with integer counts and positions. For readSources validate the position before the path. Count every commit, even empty or skipped ones. Use zero-based positions in the supplied array. A count includes exactly that many entries. Counts may range from zero through the length. A position must identify an entry. An invalid position or count gives {"error":"out-of-bounds"}. Use arrays of path segments. Dots in a segment are literal. An empty array or a segment containing the wire separator U+001F gives {"error":"invalid-path"}. A rejected record gives {"error":"invalid-record"}. An unreadable commit in a usable log is a gap.

## readSources

Ask for a path at the position of the stage's first commit. Return these five fields only.

| Field | Meaning |
| --- | --- |
| before | Last relevant writer strictly before the first possible look, or null |
| during | Distinct possible writers inside the window in increasing position order |
| initial | "present" including null, "absent" if missing from a supplied base, or "unknown" without an initial state |
| recorded | True only when a trace row of the first bundle names the exact joined path in its readKeys array |
| gaps | Sorted, distinct reasons listed below |

A direct set, merge, append or delete counts as a write even if the value remains equal. A write below the queried field also counts. For a write above it, compare the visible child before and after the entire commit, starting with the supplied initial state. Missing differs from null. Exclude the reader's own commit. An unknown or masked history cannot establish absence.

The window covers positions from its start up to, but excluding, its end. With no stamps, fall back to commit order. Both boundaries equal the reader's position and actual timing is unknown. With a beganAt count, the start is the first entry whose producer index can reach that count. A later sawUntil count gives the end at the first entry whose producer index must reach that count. Without a later look use beganAt for both counts. A pinned reader can therefore exclude a change that finished before it committed.

- For a complete log, producer indices equal array positions. For slices use explicit idx values. A non-increasing index starts a new stretch. A missing index is at least one past the previous one, starting from zero. Leave enough space before the next explicit index. A silent suffix uses consecutive indices. A restart can leave an unstamped tail without a finite upper bound.
- Count only the reader's current stretch when mapping a stamp. Earlier stretches can still supply a preceding writer. A stamp preceding a restart's first available index cannot isolate a stretch, so widen across the prior log.
- Without a valid start, widen to all earlier entries unless a restart at zero fixes the start. With a valid start and invalid end, widen the end to the reader. A start must be a nonnegative integer strictly below the reader's upper index. A later end must be greater than the start and no greater than that upper index.

| Gap | Meaning |
| --- | --- |
| unconfirmed-read | No exact read name was retained for this question. A lookup may still have candidates. |
| continuation | An earlier entry has this runtime stage id. A later entry supplies no new read evidence. |
| invalid-window | Inconsistent timing requires a wider answer. |
| commit-gap | A damaged relevant entry was skipped. Discard attribution up to and including that gap. Later visible writes still count. |
| redacted | A mask intersects the question in the visible prefix. Preserve positions without returning values. A mask descending through an array or scalar conservatively covers that entire value. Object siblings remain independent. |

## unchangedWrites

Ask for a single top-level key and an exclusive before count. Return writes and gaps. A retained name is evidence that a stage recorded an attempt. It cannot prove equality, intent or arithmetic. Equal snapshots alone establish no attempt.

1. Require a runId and logAddress with the same logRunId and an empty drillPath. Validate the scope before the log, and the log before the tree. Join each log entry to a unique executionTree node by runtimeStageId and matching stageId to node id. Follow next in the same scope. Exclude subflows, children and branches.
2. Inspect entries strictly after the last committed change to that field and strictly before the cutoff. A direct commit, including an equal set, starts a new interval. Check redactedPaths from the change itself through the interval. A mask anywhere on the key or below it withholds the writes.
3. For each named key retained in stageWrites return index, runtimeStageId, stageId and readKeys. Take names from stageReads and undefinedReadKeys, deduplicate by exact spelling and sort in UTF-8 byte order. Return writes in position order. Never return payloads.
4. A saved claim of live tracking cannot certify that silence means no attempt. Respect restrictive capture metadata for the same run, root log address and bounded interval. Explicitly different scopes do not apply. A disabled channel withholds that stage's observation. A redacted channel in the interval withholds all candidate writes.
5. Report the earliest index of each gap reason in position order. Use null for a scope-wide problem. A positive observation can coexist with gaps at other positions.

| Reason | Meaning |
| --- | --- |
| ambiguous-key | Dotted or U+001F-delimited name in a top-level query |
| malformed | Missing or malformed scope or evidence |
| scope-mismatch | Different run or unmatched stage identity |
| child-namespace | Non-root address or child node |
| repeated-stage | Duplicate runtime identity or phased continuation |
| commit-gap | Unusable log, missing stage identity or inconsistent position |
| write-bag-missing | No tree or no saved stage writes |
| tracking-unverified | No retained key and no independent confirmation of coverage |
| tracking-disabled | Recording was explicitly disabled |
| redacted | A matching restriction hides evidence |

## Existing questions

For state, after is a count. Return state, skipped positions as gaps, masked paths as redacted and a basis of "initial+log" or "log-only". Only this query returns values. For lastWriter, before is an exclusive count. Return writer as a runtime stage id or null. See the [example runner](../../runners/typescript/reader/) for comparison details and limitations.
