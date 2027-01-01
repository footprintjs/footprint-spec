# Saved-record readers

[0.1.0](0.1.0/) is frozen. Test readers directly on saved records without executing a chart. Each result names the reader version and the exact input digest. A later change to a published example or rule needs a new version. New questions can be added in a minor version. Changing an existing answer requires a major version after 1.0.

The frozen set has 439 questions across 229 record examples. The original 368 questions retain their input files and expected answers. Run the 62 clear checks and nine evidence checks separately. All three groups must pass. The [base rules](0.1.0/README.md) and [supplemental rules](regressions/README.md) apply together.

| Group | Records | Questions |
| --- | ---: | ---: |
| [Base manifest](0.1.0/manifest.json) | 69 | 98 |
| [Replay, portable operations, starting state and selectors](regressions/) | 120 | 270 |
| [Saved clears](regressions/clears.json) | 31 | 62 |
| [Evidence for unchanged writes](regressions/evidence.json) | 9 | 9 |

Verify the [file digests](0.1.0.sha256) from the repository root with `shasum -a 256 -c reader/0.1.0.sha256`. The original manifest and its engine dependency remain unchanged.

The [example runner](../runners/typescript/reader/) is optional. Its observations about a particular implementation do not define what a reader must return.
