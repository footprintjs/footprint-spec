# Footprint flowchart contract

Version **1.0.0** defines what a flowchart run must show in its result, its saved record and each replay step. Use the [v1.0.0 tag](https://github.com/footprintjs/footprint-spec/tree/v1.0.0) and verify the manifest digest. Conformance covers the named checks. It does not imply that engines have identical APIs or support every optional feature.

The SHA-256 of the 1.0.0 manifest is `be30853ed43ab35f5ad6a7874949c08ecfd2e5845110bbc455a8fb5e6f3e986b`.

Read the [rules](rules/contract.md) and [manifest](manifest.json) first. The contract contains data, schemas and written rules. Engines and readers are free to use their own native APIs. This repository also contains optional development tools.

## Reading an existing record

The separate [reader companion 0.1.0](reader/0.1.0/) asks which writes could have supplied a read, and what a saved stage tells us about an attempted write. It has its own cases and [comparison tool](runners/typescript/reader/). It leaves the engine contract and its digest unchanged.

## Start with one case

[Sequence](cases/sequence.json) sets two units, copies that value to before, then adds three. The correct final values are five and two. A faithful record also shows the read of units before the copy. A reader must still show two units immediately after that copy. See the [expected intermediate states](checks/prefixes.json).

| Evidence | Scope |
| --- | --- |
| [Nine core charts](cases/) | Check live results, child scopes and writes. Replay every initial and intermediate state from each writer and the frozen fixtures. |
| [Ten optional scenarios](checks/scenarios.json) | Check arithmetic, approvals, failure policies and array mapping. Declare support before running. |
| [Four optional resume cases](checks/resume.json) | Test a lazy child, two parallel items, isolated branch writes and a resumed branch failure. Run each live and after restarting. |
| [Default observation](checks/scenarios.json) | Record what happens if the caller omits the failure policy. This has no pass credit. |
| [Checker controls](controls/checker.json) | Reject faulty records even when final values match. Test all 120 orderings of the fork example. |

The [case schema](schema.json) and original cases remain unchanged. [behavior.json](behavior.json) is retained for older comparison scripts. Its language-specific expectations have no authority in this version. Use checks/scenarios.json and checks/resume.json. The [original findings](FINDINGS.md) explain the recording settings.

## Run the checks

Use Node.js 22 or newer for the example runner. From the repository root run

```sh
cd runners/typescript
npm ci --ignore-scripts
npm test
```

To compare both engines, use a clean [Rust checkout](https://github.com/footprintjs/footprint-rust) at tag `v0.2.0` with Rust 1.88.0. Use the actual paths to your checkout and a fresh output folder outside both repositories. From runners/typescript run

```sh
node run.mjs /path/to/footprint-rust /path/to/results
```

The lockfile pins FootPrintJS 17.0.1 and Foottrace 4.6.3. The runner compiles the native examples and a [small probe](runners/rust/) using the same locked Rust dependencies. It emits a verdict report, evidence by case and a separate approval history comparison. It exits unsuccessfully if a required or claimed check fails. Optional behavior tests and historical record differences have distinct scopes. Read the [runner guide](runners/typescript/README.md) for reproduction and interpretation.

## Compare fork failures and restored history

The optional [failure and history checks](runners/typescript/failure-history/README.md) add 13 cases per engine. They cover fork policy, cancellation before a second stage, late writes, refusing an answer and the history a reader can see after a restart. Each engine keeps its own checkpoint format. The companion has its own version and results. Run it separately from the core checks.

## Implement another language

1. Export the bundle. Validate its digest, version and references before running.
2. Translate each chart into native calls. Give the engine only the request and current action. Keep the expected answers in a separate harness.
3. Compare results using the rules and test the checker with the supplied controls.
4. Record the exact versions and writer by reader results using the [report schema](schemas/report.json). Keep unsupported and untested features visible.

A test suite can use the data without installing this repository's example tools. Private checkpoints remain local to the originating engine. See the [record document](https://github.com/footprintjs/foottrace/blob/0d50d8c394cb17dd9d6aef7cc8737e3ff2e57bd4/docs/guides/record-contract.md) for the underlying wire format.

## Compare array merges

The optional [array merge checks](runners/typescript/array-merge/README.md) define how to merge a new list, clear a list and merge an object over numbered list entries. Eleven examples test the live result, the saved patch and every replay step. They are scored separately from 1.0.0.
