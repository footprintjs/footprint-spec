# Fork failures and history 0.2.1

Opt-in companion to footprint-spec 1.0.0. [Cases](cases.json) and the rules below define the observations. The three native probes and Node runner are examples. This patch updates the reference to the stable contract and preserves all 13 examples and verdicts. The case document pins it by digest. The runner also pins the case document and checks for repeated JSON keys.

## Rules for an implementation

Use a fresh root, a stage named seed that sets n to 1 and a join that sets joined to true. Count seed, answered, refused, sibling, failed, followup and join calls as they actually happen, including across process exits. A program sees the request and the current reply only. Both readers must agree at every visible position, including the starting state. Each scope must replay to its reported state. No oracle data belongs in a worker.

1. **Policy**. An explicit choice wins. An omitted choice inherits the manifest's forkFailure setting. Reject other policies. Always pass the resolved choice to the native engine. The base suite's unscored fork-default observation continues to call the native default directly.
2. **Fork**. Branch a sets partial to 1 and raises the deliberate application error. Branch b sets ok to true. Each writes under its own name in runs. Accept either sibling order. Fail-fast preserves a's write exactly once in both state and trace, propagates the intended error and skips join. A sibling that finished in time can remain visible. Best effort keeps both branches' writes, finishes and joins once. Count real join calls and recorded join visits separately.
3. **Late**. Hold b until a knows that b has started. Make a fail as above. Only after cancellation or closure may b attempt to set late to true. Verify that the attempt happened and neither state nor replay contains the late result. A late callback must never start a follow-up stage. Cooperative shutdown may take time. No sleep determines the winner.
4. **Chain**. Give branch b two stages, hold and followup. Neither writes state. Wait for hold to start before a fails. With fail-fast, release hold only after cancellation or closure. Require zero followup calls and zero recorded visits in any scope. With best effort, let hold finish normally. Require one followup call, one recorded visit and one join. A successful hold must reach the next stage in this control.
5. **Resumed**. Branch a first asks review. Require b's completed ok at the pause. Deliver the specified answer, then a writes answer and partial before raising the same error. Require both values and b's previously completed work. No repeat of b, extra question or join.
6. **Questions**. Two different stages named first and second ask the same prompt review. Store the replies under the respective stage names. False and null must remain distinct. In the refusal control, first writes discard and explicitly refuses invalid. Keep the original wait, omit the draft from any exposed snapshot and replay, and retry from that same save. Inspect the refused attempt before retrying. A host returning only the unchanged wait need not synthesize a snapshot. The successful run ends with n equal to 1, first equal to false, second equal to null and joined equal to true.
7. **History**. Live keeps the executor. Restart closes the old process before starting the next and passes only the engine's own serialized save, request and current answer. A full timeline begins at the original state and retains its seed and prior recorded prefix exactly once. A since-restore timeline starts at the last saved scope state and excludes earlier work. At every reply, compare each visible scope to its previous entries, including pauses and steps with no writes. Keep the earlier entries unchanged and in order. An accepted visit and phase must occur at most once across the run, including across restarts. Validate a refused attempt against its starting prefix but keep it separate. A retry of the unchanged wait can reuse that attempt’s identifier. Distinct phases of the same visit are allowed. For a live run with separate wait segments, the final record must include their concatenated prefix. Declare coverage before checking replay. The JavaScript probe requests the missing-prefix signal, Rust uses the default complete checkpoint, and Swift uses the known session boundary. Swift's separately archived wait segments describe the interval between questions. Validate the logical run, wait IDs, predecessor, position and state boundaries before using them. An archived piece alone cannot stand in for a full live timeline. No allocation strategy, task ordering or checkpoint encoding is prescribed.

Claim this extension only when every row passes for the named writer. A mismatch fails the claim. A crash or missing proof cannot earn credit. The report keeps the original unscored observations separate. The harness exercises controlled synthetic inputs. It does not establish that archives from independent hosts are authentic or safe to combine.

## Run the comparison

On a Mac with Node 24.21.0, Swift 6.1.2 and Rust 1.88.0, use clean source revisions. Use a fresh build directory and a new output path outside all three checkouts. Pin the existing TypeScript runner's lockfile. From footprint-spec, with RUST_SOURCE, SWIFT_SOURCE, WORK and OUT set to absolute paths, run

```sh
npm --prefix runners/typescript ci --ignore-scripts
export CARGO_TARGET_DIR="$WORK/target"
export FOOTPRINT_SPEC="$PWD"
node --test runners/typescript/*.test.mjs runners/typescript/failure-history/*.test.mjs
cd runners/typescript/failure-history
node build.mjs "$RUST_SOURCE" "$SWIFT_SOURCE" "$WORK"
node run.mjs "$RUST_SOURCE" "$SWIFT_SOURCE" "$WORK" "$OUT"
```

Set SWIFT_CONFIGURATION=release on the build command to use optimized Swift. The example probes depend on SwiftPM's macOS object layout. Rebuild after changing any inputs. The driver runs the original nine charts, optional cases and native defaults before the extra checks. It writes original-report.json, original-evidence.json, report.json and evidence.json. The last file omits serialized private saves. The original report labels JavaScript with the package version and a SHA-256 digest of loaded ESM modules. The companion report includes the module count, spec revision and SHA-256 digests of the native probe sources and binaries. A stale probe or different build revision stops the run. Use the same module selection for the runner and all workers. These checks identify builds and catch accidental mix-ups. They do not authenticate code supplied by another host. An expected disagreement still produces a nonzero exit.

To check this directory outside a spec checkout, point FOOTPRINT_SPEC at the pinned source and make the same locked packages resolvable by the runner and probe. Do not substitute an engine-specific expectation or change the base bundle to resolve a disagreement.
