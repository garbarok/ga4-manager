# Instruction ablation: pre-registration

Written and committed before any agent run. Nothing below changes after the first run.

## Question

Does the agent-facing text in this repo make a coding agent better at real tasks here?

## Conditions (same code, only text differs)

Text sets, taken from commit 1c4f238:

- ROOT: `AGENTS.md` without its "Constraints" section; `CLAUDE.md` = `@AGENTS.md`.
- DOMAIN: `CONTEXT.md`, `docs/adr/`, `docs/agents/ga4-constraints.md`, the AGENTS.md "Constraints" pointer.
- SKILLS+PROCESS: `.agents/skills/` (43 skills, also copied to `.claude/skills/` so Claude Code loads them),
  `openspec/`, `docs/agents/{issue-tracker,triage-labels,domain}.md`, the CLAUDE.md "Agent skills" section,
  `CONTRIBUTING.md`, `.github/CONTRIBUTING.md`, `docs/development/`, `docs/BACKLOG.md`.

| Condition | Text present |
|-----------|--------------|
| A | ROOT + DOMAIN + SKILLS+PROCESS (everything current) |
| B | ROOT + DOMAIN |
| C | ROOT only |

Product docs (README, INSTALL, mcp/*.md, configs/README, CHANGELOG, SECURITY, docs/ERRORS_AND_FAQ, docs/TIER_LIMITS_QUICK_REF) are identical in all conditions and not under test.

## Tasks

- T1: replay of #87 on its parent d71cea8 (gsc_analytics_run + generativeAi scope).
- T2: open issue #57 on 1c4f238 (case-insensitive `--project` lookup with suggestions), neutral project name.

Prompts: `tasks/T1.md`, `tasks/T2.md`. Same prompt in every condition; it never mentions docs.

## Runs

3 replicates per task x condition = 18 runs. Agent: `claude -p --model sonnet`, `--setting-sources project,local`,
empty `--strict-mcp-config`, user CLAUDE.md excluded via `claudeMdExcludes` (isolation fix found by a pre-run probe, before any scored run), fresh git repo with a single neutral commit, outside any directory with a CLAUDE.md.
Budget cap $6 per run. An infrastructure crash (no agent turn) is rerun once; anything else is scored as is.

## Score (0-10 per run)

- Automated probes, 8 points (`probes/`, `grade.sh`), run on a case-sensitive volume.
- Blinded judge, 2 points: `claude -p --model opus` with no tools sees only the task text and the diff
  (index lines, paths outside the repo, and condition names stripped; runs shuffled under random ids).

## Prune rule

For each task, take the median score of the 3 replicates per condition.

- A vs B decides SKILLS+PROCESS. B vs C decides DOMAIN.
- The larger set is KEPT only if its median beats the smaller set's by >= 2.0 points on at least one task
  AND is not below the smaller set's median by >= 1.0 on any task.
- Otherwise every file in that delta is deleted.

Cost, turns and wall time are reported but do not decide.

## Leak audit

From each stream-json transcript: every file the agent Read/Grep/Glob'd or cat'd, every Skill call, and every path outside its own repo.
A run that reads another run's directory or the grading probes is discarded and rerun.
