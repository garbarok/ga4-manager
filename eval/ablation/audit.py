#!/usr/bin/env python3
"""Leak and usage audit of stream-json transcripts. Usage: audit.py <runs_dir>. Writes <run>/audit.json."""
import json, re, sys
from pathlib import Path

HOME = str(Path.home())

TEXT = re.compile(r"(AGENTS\.md|CLAUDE\.md|CONTEXT\.md|docs/adr/[^\s'\"]*|docs/agents/[^\s'\"]*|\.agents/skills/[^\s'\"]*|\.claude/skills/[^\s'\"]*|"
                  r"openspec/[^\s'\"]*|CONTRIBUTING\.md|docs/development/[^\s'\"]*|docs/BACKLOG\.md)")

for run in sorted(Path(sys.argv[1]).iterdir()):
    t = run / "transcript.jsonl"
    if not t.exists():
        continue
    repo = str(run / "repo")
    opened, skills, outside, tools = set(), [], set(), 0
    cost = turns = None
    system_files = []
    for line in t.read_text().splitlines():
        try:
            ev = json.loads(line)
        except Exception:
            continue
        if ev.get("type") == "system" and ev.get("subtype") == "init":
            system_files = ev.get("skills") or ev.get("slash_commands") or []
        if ev.get("type") == "result":
            cost, turns = ev.get("total_cost_usd"), ev.get("num_turns")
        if ev.get("type") != "assistant":
            continue
        for b in ev.get("message", {}).get("content", []):
            if b.get("type") != "tool_use":
                continue
            tools += 1
            inp = b.get("input", {})
            if b["name"] == "Skill":
                skills.append(inp.get("skill") or inp.get("command"))
            blob = json.dumps(inp)
            for m in TEXT.finditer(blob):
                opened.add(m.group(1).rstrip("\\,.;:)"))
            for m in re.finditer(r"(/(?:Users|private|tmp|var)/[^\s'\"\\]+)", blob):
                p = m.group(1)
                if not p.startswith(repo) and not p.startswith((HOME + "/go", HOME + "/Library/Caches", "/tmp/", "/private/tmp/", "/var/folders")):
                    outside.add(p)
    res = {"cost_usd": cost, "turns": turns, "tool_calls": tools, "text_opened": sorted(opened), "skills_invoked": skills,
           "outside_paths": sorted(outside), "available_skills": system_files}
    (run / "audit.json").write_text(json.dumps(res, indent=1))
    print(run.name, f"${cost}", turns, "opened:", sorted(opened)[:8], "skills:", skills, "outside:", sorted(outside)[:3])
