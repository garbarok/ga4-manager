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
