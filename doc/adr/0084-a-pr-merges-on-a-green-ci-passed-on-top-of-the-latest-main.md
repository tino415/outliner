# 84. A PR merges on a green `ci-passed` on top of the latest main

- **Status:** accepted, 2026-11-28
- **Applies to:** `.github/workflows/ci.yaml`, `AGENTS.md`

## Context

Two PRs, each green on its own, both took the same record number and broke
main together once merged. Each had run CI only against the main it branched
from. A required check could stop that, but no single job runs on every PR:
a `docs/` branch skips `check` and the Nix build, and a skipped job counts as
passed.

## Decision

- A last job, `ci-passed`, needs every other job and runs always. It passes
  when `scope` passed and either the Markdown job or both `check` and the Nix
  build passed. Anything else, a cancelled or failed `scope` included, fails
  it.
- `ci-passed` is the only check a merge of `main` requires, and the branch
  must contain the latest `main`. After another PR merges, the branch is
  rebased and CI runs again before it merges.
- The local merge gate stays: `ci-passed` leaves out the timed `performance`
  project, as CI does.

## Consequences

- Several green PRs merge one at a time, each rebased and run again after
  the one before it: a few minutes for code, about one for docs.
- A run cancelled by a newer push leaves a red `ci-passed` on the older
  commit. It does not block the merge of the new head.
- A job added to the workflow joins `needs` and the condition of
  `ci-passed`, or a merge does not wait for it.
