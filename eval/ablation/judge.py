#!/usr/bin/env python3
"""Blinded judge. Usage: judge.py <runs_dir>. Shuffles runs under random ids, strips identifying lines,
asks a different model (opus, no tools) for 0-2 points, writes <run>/judge.json."""
import json, random, re, secrets, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
runs = sorted(p for p in Path(sys.argv[1]).iterdir() if (p / "diff.patch").exists() and re.match(r"[TH]\d-[ABC]-r[1-9]$", p.name))
random.shuffle(runs)
template = (HERE / "judge_prompt.md").read_text()
neutral = Path.home() / ".cache/ga4-ablation/judge-cwd"
neutral.mkdir(parents=True, exist_ok=True)


def blind(diff: str) -> str:
    out = []
    for line in diff.splitlines():
        if line.startswith("index ") or re.search(r"/Users/|\.cache/ga4-ablation|[TH]\d-[ABC]-r\d", line):
            continue
        out.append(line)
    s = "\n".join(out)
    return s[:60000] + ("\n[diff truncated]" if len(s) > 60000 else "")


def judge(run: Path):
    jid = secrets.token_hex(4)
    task = (HERE / "tasks" / f"{run.name[:2]}.md").read_text()
    prompt = template.replace("{{TASK}}", task).replace("{{DIFF}}", blind((run / "diff.patch").read_text()) or "(empty diff)")
    r = subprocess.run(["claude", "-p", "--model", "opus", "--tools", "", "--setting-sources", "local", "--settings", json.dumps({"claudeMdExcludes": [str(Path.home() / ".claude/CLAUDE.md"), str(Path.home() / ".claude/RTK.md")]}),
                        "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--no-session-persistence"],
                       input=prompt, capture_output=True, text=True, cwd=neutral, timeout=600)
    m = re.search(r"\{.*\}", r.stdout, re.S)
    res = json.loads(m.group(0)) if m else {"score": None, "reason": r.stdout[-300:] + r.stderr[-300:]}
    res["blind_id"] = jid
    (run / "judge.json").write_text(json.dumps(res))
    return jid, res


with ThreadPoolExecutor(6) as ex:
    for jid, res in ex.map(judge, runs):
        print(jid, res.get("score"), res.get("reason", "")[:120])
