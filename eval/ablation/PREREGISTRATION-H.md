# Instruction ablation, round 2 (harder tasks): pre-registration

Committed before any round-2 run. Round 1 (`PREREGISTRATION.md`, `RESULTS.md`) hit the probe ceiling; this round uses harder tasks.

## Tasks

- H1: replay of #86 (generative AI scope + platform properties, 17 files) on its parent ec9625a.
- H2: open issue #53, a new native MCP tool `ga4_realtime` end to end (no reference solution exists).
- H3: replay of 6a61889 (`analytics:` block support + GA4 name rules on load) on its parent 1c4f238.

Prompts: `tasks/H1.md`, `tasks/H2.md`, `tasks/H3.md`.

## Conditions

Same sets as round 1 (A all text, B ROOT+DOMAIN, C ROOT), but the text comes from each task's own base commit,
so docs never describe a solution written after the task. Same isolation, model (sonnet), $6 cap, 3 replicates: 27 runs.

## Score

8 automated points (`grade.py`, calibrated: base H1 1.0 / H2 1.5 / H3 1.5; reference H1 8.0 / H3 8.0) + 2 blinded-judge points.
Rejection probes count only when the matching valid case works, so a missing flag earns nothing.
H2 has no reference: a probe bug found while grading is fixed without looking at conditions, and every run is regraded.

## Prune rule (unchanged)

Per task, median of 3. Larger set KEPT only if its median beats the smaller one by >= 2.0 on at least one task and is not
below it by >= 1.0 on any task. A KEPT set that round 1 deleted is restored from git, limited to the files runs actually opened.
