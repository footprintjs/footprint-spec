# Test probe

The existing Rust examples run core charts and ordinary scenarios. This small test tool uses the same locked build for replay and pause observations. It calls Record::after at every position and counts actual callbacks on the native pausable flow. The live path keeps the executor between messages. On restart a separate process restores only the Rust save. The four additional resume flows use native lazy children, parallel items and best-effort forks. Inputs arrive as newline-delimited JSON. The probe has no dependency on a case catalog or expected answers.
