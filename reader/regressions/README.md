# Saved record regression rules · draft

These questions extend the [reader draft](../0.1.0/README.md) without changing its pinned version or its observations about published readers. Each case supplies a JSON record, questions and expected answers. The suites are independent.

| File | Records | Questions | Scope |
| --- | ---: | ---: | --- |
| [replay.json](replay.json) | 22 | 32 | Missing operands, parent replacements and list holes |
| [portable.json](portable.json) | 42 | 80 | Parent merges, list paths and append tails |
| [seeded.json](seeded.json) | 17 | 73 | Initial state, list operands and writer recovery |
| [selectors.json](selectors.json) | 39 | 85 | Stored children, malformed trace paths and recovery |
| [clears.json](clears.json) | 31 | 62 | Clear markers and saved projections |
| [evidence.json](evidence.json) | 9 | 9 | Unchanged writes in damaged logs |

## Apply a step as a unit

Use the recorded operation order. A set takes its value from `overwrite`, an append takes its tail from `overwrite`, and a merge takes its delta from `updates`. A delete needs no value. The two trees are separate. A present null is a value.

Validate each surviving operation against the state left by earlier operations in the same step. If a required operand is absent or any surviving operation is invalid, refuse the **whole** step. Keep the previous state, even for unrelated fields, and report a gap at the original zero-based position. A refused step supplies no writer evidence. A gap interrupts attribution until a later readable write supplies it again.

A strict ancestor ends at a path segment boundary and has fewer segments than the child. Compare path segments exactly. A later set or deletion of a strict ancestor in the same step supersedes an earlier child set or append in the shared overwrite tree. Preserve the original recorded paths and order for writer attribution. Apply only the surviving values. An earlier parent write, a sibling or a later append cannot supersede that child.

## FT-CROSS-03 · A parent merge can erase a child delta

If a child merge still has a delta, apply the recorded operation normally. If the delta is missing, check for a **later merge** of a strict ancestor in the same step. A set, delete or append cannot explain a missing merge delta. The ancestor must have its own operand in `updates`.

Starting at that ancestor's operand, follow the remaining path toward the missing child. At each level where a segment still remains, use this table.

| Value at this level | What it proves |
| --- | --- |
| Object with the requested field | Continue into that field. |
| Object without the field | This merge could have preserved the child. It gives no proof of replacement. |
| Number, string, boolean or null | The merge replaces the subtree. |
| Empty list | The merge clears the list. |
| Nonempty list and a named segment | A list cannot preserve a named field. The merge replaces that field. |
| Nonempty list and an index segment | A list union can retain an existing item. Stop here. Even a scalar deeper inside the delta cannot prove replacement. |

Only a proven replacement by a qualifying later merge lets the reader skip the missing child value. Keep the recorded child write for attribution. Otherwise refuse the step. Check all other operations independently.

For example, merging into `["c","y"]` and then into `["c"]` can leave only `{"c":[1]}` in `updates`. The list replaces the named field. With `{"c":{}}`, an existing `y` might have survived, so its missing delta causes a gap. The first four portable records cover both full and delta encodings of the parent list and object examples.

## FT-CROSS-04 · List paths must identify items

An index segment is `0` or a sequence of ASCII decimal digits beginning with `1` through `9`, with value at most `9223372036854775807`. Use the same definition for the parent merge test. At an actual list every segment must be an index, including intermediate segments and deletes. Names such as `01`, `-1`, `note` and `length` are invalid on lists. They remain ordinary fields on an object.

A list can grow at its next index. A write beyond that point or a deletion that leaves a hole invalidates the step. An explicit null occupies a slot. To remove an item, store a replacement list.

## FT-CROSS-05 · Append requires a list tail

A surviving append needs a list in `overwrite` at the recorded path. An empty list is a valid tail. A scalar, null or object cannot stand in for a tail. A declared redaction covering the append path can supply a masked placeholder instead. Apply the existing mask and keep the original redaction paths. A sibling mask gives no such permission. A superseded append requires no separate tail.

## FT-CROSS-06 and FT-JS-11 · Replay, writers and reads must agree

Use the same starting state for all three questions. When the record supplies an `initialState`, start there even for a writer lookup. The initial state has no writer. For a `before` count of `n`, consider exactly the first `n` log entries, including gaps. A list present at the start imposes the same path rules as a list supplied by an earlier step.

When a step replaces a parent, compare the child before and after the step. For example, starting from `{"a":{"x":null}}`, setting `a` to `{}` removes `x` and counts as a write to it. Setting `a` to `{"x":null}` leaves the child unchanged. Both count as direct writes to `a`.

Validate paths independently in the target state and in the recorded operand tree. Within either `overwrite` or `updates`, a list supplies only its stored items through valid indices. For a write to `["a","length"]`, the operand `{"a":[]}` supplies no value, even if the target `a` is an object. The operand `{"a":{"length":0}}` supplies zero. A missing required value invalidates the entire step.

A refused step leaves the preceding state readable. Affected fields lose attribution across the gap. A later complete write to a field restores its writer. A read after that write can cite it while still reporting the earlier `commit-gap`.

## FT-CROSS-07 through FT-CROSS-09 · Which children exist?

Follow the stored JSON one segment at a time. Apply the same rule to the starting state and to the values before and after a parent write.

| Parent | Children available to a query |
| --- | --- |
| Object | Exactly the fields in the object. A field named `length` or `0` is valid. |
| List | Only stored items at valid indices. Names like `length`, `map` and `concat` are absent. |
| String, number, boolean or null | None. A string is one value, including when a segment is `0`. |

A query for a missing child is valid. Replacing a parent cannot create a writer for a child missing both before and after that step. For example, setting `a` to `[]` from an empty object leaves `["a","length"]` absent. Setting `a` to `{"length":0}` instead writes that child. A recorded read can name an absent child.

## FT-JS-13 · Malformed paths in the log

Each operation in a step needs a string path. A null path makes the whole step unreadable even if another operation in it has a valid path and value. Preserve the previous state and report the gap. A writer query ending before the damaged step still sees earlier writes. A query including the gap cannot credit a writer through it. A later complete write restores attribution at its original position. A read can cite that write and still report the earlier gap.

## FT-JS-16 · Evidence for unchanged writes

Check the structure of every commit before matching it to a stage. An invalid
clear or a missing required operand anywhere in the log leaves the join
unreliable. Return no writes and one `commit-gap` with a null index.
Check whether a list edit is possible by replaying from the starting state
through the exclusive cutoff, applying masks after each step. A rejected
edit in that prefix gives the same gap. Edits at or beyond the cutoff
cannot change this answer solely because of the list position.

All nine cases start with the retained-write example. The original, a valid
clear, a literal null and an impossible list edit after the cutoff still
credit the verification stage. The other five cases require a gap.

## FT-JS-15 · Saved clears

The independent [clears.json](clears.json) group adds 62 questions on 31
records. Keep it separate from the 368 questions above and in the draft.
The comparison covers the JSON value returned to a caller. A JavaScript
caller can also inspect an own field containing undefined before serialization.

Only a retained set can carry `cleared: true`. Its parent must exist in
`overwrite`. The final field must be omitted on an object, or present as
null at a valid list position. Reject a conflicting value, a missing parent,
a hole, a different verb or any other marker value. Keep the usual rule
for a missing unmarked operand. Reject the entire step when evidence is
invalid, including otherwise readable sibling writes.

A clear is a recorded write. Keep the other writes. When returning JSON,
omit cleared object fields and retain list positions as null. A later mask
can still hide a cleared slot, including after a skipped step. A deletion
removes the slot and a later mask cannot recreate it. A literal null on
an unmarked set remains a value. No rule infers clears inside larger values
whose children have no trace rows.

Validate marks against the original overwrite tree, then restore the
marked slots in that tree before resolving any row. A repeated set or
an enclosing set uses the same restored value. Merging a list containing
a clear with a list containing null retains both positions. A subsequent
set that changes a clear to null counts as a change. When comparing an
object field for writer attribution, absence and a clear compare equal.
Apply masks before comparing the visible values. Only the returned JSON
projects a cleared list item to null.

## Run the suites

From `runners/typescript` with the target JavaScript reader selected, pass both compiled native executables and a fresh report path. The default suite is `replay`.

```sh
node reader/regressions.mjs /path/to/rust-reader /path/to/swift-reader replay-result.json
node reader/regressions.mjs /path/to/rust-reader /path/to/swift-reader portable-result.json portable
node reader/regressions.mjs /path/to/rust-reader /path/to/swift-reader seeded-result.json seeded
node reader/regressions.mjs /path/to/rust-reader /path/to/swift-reader selectors-result.json selectors
node reader/clears.mjs /path/to/rust-reader /path/to/swift-reader clears-result.json
node reader/clears.mjs /path/to/rust-reader /path/to/swift-reader evidence-result.json evidence
```

The runner checks the file digest, record and question counts, and unique question IDs. Each reader receives the same inputs. Any different answer fails the run. All suites require exact answers.
