# Saved records with incomplete writes

These 32 additional questions use the same requests and answers as the reader draft. The 22 records in `replay.json` are separate from the pinned suite. The runner checks the file digest, record count, check count and unique question IDs. Each implementation must match every expected answer.

- Read a set value and an append tail from `overwrite`. Read a merge delta from `updates`. A missing operand leaves the earlier state intact, even for unrelated fields in the same step. Keep the skipped step's position.
- A later set or deletion of a strict parent in the same step replaces the earlier child's slot in the shared overwrite tree. Preserve the recorded paths and the original order for attribution. A sibling, an earlier parent write or a later append cannot supply that exception.
- A list can grow at its next index. Skipping an index or removing an existing item in place would create a hole. Refuse the whole step. An explicit null is an item. A numeric field on an object stays a field.

From `runners/typescript` with the target JS reader selected, pass the two compiled native executables and an unused results path.

```sh
node reader/regressions.mjs /path/to/rust-reader /path/to/swift-reader result.json
```

The command reports differences and exits unsuccessfully if any answer differs. These cases do not change the version, published expectations or known observations of the pinned reader suite.
