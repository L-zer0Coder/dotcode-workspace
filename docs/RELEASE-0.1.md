# DotCode v0.1.0

This is the local-first release. Its main workflow is **choose a task → inspect a clean checkpoint → acquire a writer lease → edit, verify and commit → save the next checkpoint → release**. A manual prompt can be prepared for Codex, without invoking it.

## Verified on Windows

- `npm.cmd run verify`: TypeScript, 13 protocol/status/task tests, a concurrent lease test, and a real disposable-repo integration test.
- The integration test stops a second writer, refuses to drop or present an uncommitted change as a clean handoff, resumes a committed checkpoint, and recovers a separate task from backup. It also rejects a changed backup, an outdated note revision and cross-task note reuse.
- The local task board was verified in Edge for A → B → A selection, refresh persistence and copying the selected task ID.
- An explicitly authorized real thread was previously used to verify the read-only history API and the metadata handoff. No conversation text, tool output, source files or authorization data are part of this repository.

## Not included

This release doesn't auto-start/switch native Dot conversations, delegate model work to Codex, or transfer a live Codex execution lease. An actual Codex execution from a manual handback is not a release claim. Git content outside clean checked-in state is deliberately blocked at the handoff boundary, not silently backed up, stashed or discarded. Task backups restore the latest checkpoint to a fresh ID, not the repository or full note history. File checksums detect damage, not a malicious local actor with filesystem access. A local writer lease is cooperative and does not prevent out-of-band edits.
