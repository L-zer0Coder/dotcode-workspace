---
name: dotcode-phase0-verify
description: Verify a previously prepared DotCode Phase 0 local metadata-only handoff.
---

# Verify a DotCode Phase 0 handoff

1. Use the attached computer holding the DotCode checkout.
2. Require an explicitly authorized source checkout and a prepared handoff directory name. Do not discover unrelated histories or select another repository.
3. From the DotCode root, run `node scripts/phase-0/real-handoff.mts verify <handoff-name> <absolute-source-checkout>`.
4. Report the checksum, history coverage, and Git verification status. Never present metadata verification as execution handoff. Do not start Work or Codex, change the source checkout, read conversation bodies, or upload the pack.
