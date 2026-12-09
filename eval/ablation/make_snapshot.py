#!/usr/bin/env python3
"""Build one isolated repo snapshot for a run. Usage: make_snapshot.py <T1|T2> <A|B|C> <rep> [<code-commit>]

Code comes from the task's base commit; the agent-facing text comes from TEXT_COMMIT and depends only on the condition.
The snapshot is a fresh git repo with one neutral commit, outside any directory that has a CLAUDE.md.
"""
import re, shutil, subprocess, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
RUNS = Path.home() / ".cache/ga4-ablation/runs"
# Agent-facing text is taken from the task's own base commit (what existed when the task was real),
# except T1/T2, which used the text at 1c4f238.
BASE = {"T1": "d71cea8", "T2": "1c4f238", "H1": "ec9625a", "H2": "1c4f238", "H3": "1c4f238"}
TEXT = {"T1": "1c4f238", "T2": "1c4f238", "H1": "ec9625a", "H2": "1c4f238", "H3": "1c4f238"}

ROOT = ["AGENTS.md", "CLAUDE.md"]
DOMAIN = ["CONTEXT.md", "docs/adr", "docs/agents/ga4-constraints.md"]
SKILLS_PROCESS = [".agents", "openspec", "docs/agents/issue-tracker.md", "docs/agents/triage-labels.md",
                  "docs/agents/domain.md", "CONTRIBUTING.md", ".github/CONTRIBUTING.md", "docs/development", "docs/BACKLOG.md"]
SETS = {"A": DOMAIN + SKILLS_PROCESS, "B": DOMAIN, "C": []}


def run(cmd, cwd, **kw):
    return subprocess.run(cmd, cwd=cwd, shell=True, check=True, **kw)


def main():
    task, cond, rep = sys.argv[1], sys.argv[2], sys.argv[3]
    code = sys.argv[4] if len(sys.argv) > 4 else BASE[task]
    name = f"{task}-{cond}-r{rep}"
    d = RUNS / name
    shutil.rmtree(d, ignore_errors=True)
    repo = d / "repo"
    repo.mkdir(parents=True)
    run(f"git -C {REPO} archive {code} | tar -x -C {repo}", REPO)
    for p in ROOT + DOMAIN + SKILLS_PROCESS:
        t = repo / p
        shutil.rmtree(t, ignore_errors=True) if t.is_dir() else t.unlink(missing_ok=True)
    paths = " ".join(SETS[cond] + ["AGENTS.md", "CLAUDE.md"])
    run(f"git -C {REPO} archive {TEXT[task]} {paths} | tar -x -C {repo}", REPO)
    if cond in ("B", "C"):
        (repo / "CLAUDE.md").write_text("@AGENTS.md\n")
    if cond == "C":
        agents = (repo / "AGENTS.md").read_text()
        (repo / "AGENTS.md").write_text(re.sub(r"\n## Constraints\n.*", "\n", agents, flags=re.S).rstrip() + "\n")
    if cond == "A":
        shutil.copytree(repo / ".agents/skills", repo / ".claude/skills")
    env = "GIT_AUTHOR_NAME=dev GIT_AUTHOR_EMAIL=dev@example.invalid GIT_COMMITTER_NAME=dev GIT_COMMITTER_EMAIL=dev@example.invalid"
    run(f"git init -q -b main && git add -A && {env} git commit -q -m 'snapshot'", repo)
    run("pnpm install --frozen-lockfile --silent >/dev/null 2>&1", repo / "mcp")
    print(d)


if __name__ == "__main__":
    main()
