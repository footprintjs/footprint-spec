# Array merge 0.1.0

This separately scored companion pins the footprint-spec 1.0.0 manifest in
[cases.json](cases.json). The SHA-256 of the original case file is
`2e4675063f5d3d45bf425aa64721c39c4c1a740c710f32baadb3c71d5593f904`.
The base contract and its historical results stay unchanged.

## Merge rules

Apply these rules at each field, including fields nested in an object.
Use the [contract's JSON domain](../../../rules/contract.md).

| Incoming value | Previous value | Result |
| --- | --- | --- |
| Empty list | Any or absent | Clear the field to `[]`. |
| Nonempty list | Absent or any non-list | Copy the whole list, including duplicates. |
| Nonempty list | List, even `[]` | Visit old entries and then incoming entries, keeping only the first occurrence of each primitive and every occurrence of an object or list. |
| Object | List | Start with the old entries as fields named `"0"`, `"1"`, etc. Merge incoming fields recursively, including any matching indices. |
| Object | Object | Merge fields recursively and keep untouched fields. |
| Object | Absent or primitive | Start with an empty object and merge fields recursively. |
| Primitive | Any or absent | Replace the value. |

Primitives compare by JSON type and value. For example, `true`, `1` and
`"1"` are distinct. Compare strings exactly, with no Unicode normalization.
An absent field and an existing empty list differ. Merging `[1,1,2]` into
the first gives `[1,1,2]` and into the second gives `[1,2]`.
These rules apply only to the merge operation. Append and subflow output
mapping keep their existing rules.

## How to test another implementation

For each case, start with an empty root. Stage `seed#0` sets `box` to
`before`. Stage `patch#1` merges `patch` into `box`. Give the engine
only these operations. Require the chart to complete and the entire live result to equal
`{"box": after}`. With the base delta settings, require exactly one trace row
per commit with path `box`, no read keys and the corresponding verb.
The first commit carries `overwrite.box = before`, the second
`updates.box = patch`. Apply the base comparison rules to each record.

Replay each original record from the empty root through both writes.
Require the states `{}`, `{"box": before}` and `{"box": after}`.
Also replay a direct single-commit fixture starting at `before`. Its
`patch#0` commit merges the sole key of `patch`, with no read keys and
`updates = patch`. Require `before` and then `after`. No writer needs
a particular method signature. Each failing or missing result fails the run.

## Example runner

Start in `runners/typescript` with clean source checkouts, the locked npm
dependencies and fresh output directories outside the checkouts. Use the
[same prerequisites](../failure-history/README.md) as the history checks.

```sh
npm ci --ignore-scripts
node --test array-merge.test.mjs
node failure-history/build.mjs "$RUST_SOURCE" "$SWIFT_SOURCE" "$WORK"
node array-merge/run.mjs "$RUST_SOURCE" "$OUT" "$SWIFT_SOURCE" "$WORK"
```

This checks 11 cases with three writers and two readers (Foottrace for
JavaScript and the Rust engine's record reader). Each case has three live
checks and eight replays, for 121 checks. The two-writer form, for hosts
without Swift, runs 88 checks with its own output directory.

```sh
node array-merge/run.mjs "$RUST_SOURCE" "$OUT_TWO"
```

Keep `report.json` and `evidence.json` for review. The compiled Rust probe in
the output directory is disposable. Rebuild native probes after source changes.
A failed writer can still supply a record for diagnosis. If a writer produces
no record, its two replay checks fail too.
