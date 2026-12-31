# Instruction ablation: results (2026-12-09)

Pre-registered in 7d90650 (isolation fix in 387cf60, before any scored run). Per-run data: `results/runs.jsonl`.

## Scorecard (0-10: 8 automated probe points + 2 blinded-judge points; 3 replicates each)

| Task | Cond | Scores | Median | Mean cost | Mean turns | Agent-facing text opened |
|------|------|--------|--------|-----------|------------|--------------------------|
| T1 (#87 replay) | A full | 10, 9, 9 | 9 | $0.28 | 12.0 | CONTEXT.md |
| T1 | B domain | 9, 9, 10 | 9 | $0.24 | 12.7 | CONTEXT.md, ga4-constraints.md |
| T1 | C root | 9, 8.5, 9 | 9 | $0.23 | 11.3 | none |
| T2 (#57) | A full | 9, 10, 10 | 10 | $0.25 | 10.3 | CONTEXT.md, ga4-constraints.md |
| T2 | B domain | 10, 10, 9 | 10 | $0.25 | 12.0 | ga4-constraints.md |
| T2 | C root | 10, 10, 9 | 10 | $0.21 | 9.3 | none |

Prune rule: SKILLS+PROCESS (A vs B) delta +0 / +0 → DELETE. DOMAIN (B vs C) delta +0 / +0 → DELETE.

## Findings

- No run invoked any of the 43 skills (2.4 MB) or opened openspec/, docs/adr/, the process docs, CONTRIBUTING or docs/development.
- Runs that read CONTEXT.md or ga4-constraints.md scored the same and cost 5-20% more than C.
- Leak audit: no run touched a path outside its own repo; the user-level CLAUDE.md, skills, plugins and MCP servers were excluded.
- Probes hit the ceiling (17/18 at 8/8). The two tasks are not hard enough to separate conditions; extra text shows no benefit here, which is what the rule asks to prove.
- Recurring failure the judge named: `cmd/setup.go` re-implemented `--project` resolution and returned a guessed path (2/9 T2 runs).
  Fixed in code: one `config.ResolveConfigPath` for every `--project`, pinned by `cmd/setup_resolve_test.go`.

## Rerun

`make_snapshot.py`, `run_agent.sh`, `grade.py`, `judge.py`, `audit.py`; T2 probes need `probes/t2_setup_volume.sh` (case-sensitive APFS).

# Round 2: harder tasks (2026-12-09)

Pre-registered in 1e4d5d8. Per-run data: `results/runs-h.jsonl`, `results/scorecard-h.txt`.
Text came from each task's own base commit, so no doc described a later solution.

| Task | A full | B domain | C root | Mean cost A / B / C | Mean turns A / B / C |
|------|--------|----------|--------|---------------------|----------------------|
| H1 #86 replay (17 files) | 10.25 | 10.25 | 10.25 | $0.85 / $0.74 / $0.73 | 27.7 / 27.7 / 23.3 |
| H2 #53 new `ga4_realtime` tool | 10 | 10 | 10 | $0.41 / $0.37 / $0.34 | 10.0 / 10.3 / 12.0 |
| H3 6a61889 replay | 10 | 10 | 10 | $0.31 / $0.26 / $0.25 | 9.0 / 10.0 / 10.7 |

Medians out of 10 (H1 tops out at 10.25: 8.25 probe points + 2 judge points). Prune rule: SKILLS+PROCESS deltas 0 / 0 / 0 → DELETE; DOMAIN deltas 0 / 0 / 0 → DELETE. Nothing to restore.

- Probe fix: H2's R4 assumed comma-separated `metrics`; the issue did not fix the input type and 5 runs used arrays.
  The probe now accepts either form, and all 9 H2 runs were regraded (6 of the 9 had lost 0.5 on R4; all now score 8.0).
- Every condition-A and condition-B run opened `ga4-constraints.md`; condition-B H2 runs also read ADR-0003 and ADR-0006 (registry, CLI parity).
  Reading them changed nothing measurable. Runs that loaded more text cost more: on H1, condition A cost 16% more than C.
- No skill was invoked in 27 runs. Leak audit clean.
- Calibrated probes (base 1.0-1.5, reference 8.0) still saturate: on this repo the code, tests and error messages already carry what the docs said.
