# Findings from the TypeScript runner

These observations apply to the pinned versions in the runner. Revisit them
with the first native implementation before deciding which details to require.

- **Deletes and appends.** The engine's default full encoding can represent a
  delete as a set with an undefined payload. JSON drops that property. The tests
  select the existing delta encoding, which records a delete verb and stores only
  the appended tail for an append. A stored null remains distinct from an absent key.
- **Reads.** The reads-prefix mode records keys read before each write in that
  stage. The delete in the scope case therefore names the earlier array read.
  A read in this list alone does not prove that the write depended on it.
- **Forks.** The two children write under separate runs / branch ID paths.
  Foottrace encodes path segments with U+001F. In observed runs the sibling
  bundles can interleave, including the repeat phase. Compare each sibling's
  own sequence within the fork and preserve the join boundary. Replay the
  original log order. The sample IDs use declaration order for their numeric
  suffixes even when completion order reverses.
- **Subflows.** The mount has a merge-back bundle and an exit bundle. Its
  input mapping also seeds a separate child log. Combining these logs loses
  the scope boundary.
- **Comparison limits.** The adapter omits display names, advisory stage IDs,
  log offsets and empty optional containers. It compares runtime IDs, phases,
  trace rows, read keys and payloads. The decider cases check branch selection
  through executed stages. They do not yet compare full predicate explanations.
  Fixture values are plain JSON. Rich objects, reference identity and numeric
  edge cases are outside this trial.
