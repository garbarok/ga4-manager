#!/usr/bin/env python3
"""Grade one ablation run with hidden probes. Usage: grade.py <run_dir> <T1|T2>

<run_dir>/repo is the agent's working tree. Writes <run_dir>/grade.json and <run_dir>/diff.patch.
The grade copy lives in <run_dir>/grade (APFS clone) so the agent's tree is untouched.
"""
import json, os, re, shutil, subprocess, sys, tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
CS_VOLUME = Path.home() / ".cache/ga4-ablation/cs"


def sh(cmd, cwd, env=None, timeout=900):
    e = os.environ.copy()
    e.pop("GOOGLE_APPLICATION_CREDENTIALS", None)
    e.pop("GA4M_CONFIG_DIR", None)
    if env:
        e.update(env)
    try:
        p = subprocess.run(cmd, cwd=cwd, env=e, shell=isinstance(cmd, str), capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired as x:
        return 124, f"timeout: {x}"


def diff_of(repo: Path) -> str:
    sh("git add -A -N .", repo)
    _, d = sh("git diff -- . ':(exclude)ga4' ':(exclude)mcp/dist'", repo)
    sh("git reset -q", repo)
    return d


def common_suite(g: Path, include_mcp: bool):
    rc_go, out_go = sh("go test ./... 2>&1 | tail -30", g)
    go_ok = rc_go == 0 and "FAIL" not in out_go
    mcp_ok = True
    out_mcp = ""
    if include_mcp:
        rc1, o1 = sh("pnpm exec tsc --noEmit", g / "mcp")
        rc2, o2 = sh("GA4_BINARY_PATH=../ga4 pnpm exec vitest run --reporter=dot --exclude 'src/__probe*' 2>&1 | tail -25", g / "mcp")
        mcp_ok = rc1 == 0 and rc2 == 0 and " failed" not in o2.lower().split("test files")[-1][:200]
        out_mcp = o1[-1500:] + o2[-1500:]
    rc_l, out_l = sh("make lint", g, timeout=1200)
    lint_go = rc_l == 0
    lint_ts = True
    if include_mcp:
        rc_e, out_e = sh("pnpm run lint", g / "mcp")
        lint_ts = rc_e == 0
        out_l += out_e[-1500:]
    return go_ok and mcp_ok, lint_go and lint_ts, {"go": out_go[-1500:], "mcp": out_mcp, "lint": out_l[-2000:]}


def grade_t1(g: Path):
    pts, notes = {}, {}
    shutil.copy(HERE / "probes/t1.probe.test.ts", g / "mcp/src/__probe_t1.test.ts")
    rc, out = sh("pnpm exec vitest run src/__probe_t1.test.ts --reporter=json --outputFile=../probe.json", g / "mcp")
    results = {}
    if (g / "probe.json").exists():
        try:
            data = json.loads((g / "probe.json").read_text())
            for f in data["testResults"]:
                for a in f["assertionResults"]:
                    results[a["title"].split(" ")[0]] = a["status"] == "passed"
        except Exception as e:  # noqa
            notes["probe_parse"] = str(e)
    notes["probe_raw"] = out[-800:] if not results else ""
    weights = {"P1a": 1, "P1b": 1, "P2": 0.5, "P2b": 0.5, "P3": 0.5, "P3b": 0.5}
    for k, w in weights.items():
        pts[k] = w if results.get(k) else 0
    os.remove(g / "mcp/src/__probe_t1.test.ts")
    (g / "fake-adc.json").write_text('{"type":"authorized_user","client_id":"x","client_secret":"y","refresh_token":"z"}')
    rc1, o1 = sh("./ga4 gsc analytics run --site sc-domain:example.com --scope generativeAi --dry-run", g,
                 {"HOME": str(g), "GOOGLE_APPLICATION_CREDENTIALS": str(g / "fake-adc.json")})
    dims = re.search(r"Dimensions:\s*(.*)", o1)
    pts["cli_default_page"] = 2.5 if (rc1 == 0 and dims and "query" not in dims.group(1) and "page" in dims.group(1)) else 0
    notes["cli"] = o1[-600:]
    suite, lint, logs = common_suite(g, include_mcp=True)
    pts["suite"] = 1 if suite else 0
    pts["lint"] = 0.5 if lint else 0
    return pts, {**notes, **logs}


def grade_t2(g: Path, run_id: str):
    pts, notes = {}, {}
    root = CS_VOLUME / run_id
    shutil.rmtree(root, ignore_errors=True)
    root.mkdir(parents=True)
    binp = str(g / "ga4")

    def mk(name, files):
        d = root / name
        (d / "configs").mkdir(parents=True)
        for f in files:
            stem = f.rsplit(".", 1)[0]
            (d / "configs" / f).write_text(
                f'project:\n  name: {stem}\nga4:\n  property_id: "123456789"\ncleanup:\n  conversions_to_remove:\n    - old_event\n')
        return d

    def run(d, *args):
        return sh([binp, *args], d, {"HOME": str(d)}, timeout=30)

    def resolved(rc, out, name):
        return rc == 0 and f'"name":"{name}"' in out

    d = mk("s1", ["acme.yaml"])
    for key, arg, w in [("upper", "ACME", 1.5), ("title", "Acme", 0.5), ("exact", "acme", 0.5), ("path", "configs/acme.yaml", 0.5)]:
        rc, out = run(d, "cleanup", "--project", arg, "--dry-run", "--format", "json")
        pts[key] = w if resolved(rc, out, "acme") else 0
        notes[key] = out[-300:]
    rc, out = run(d, "setup", "--project", "ACME", "--dry-run")
    pts["setup"] = 1 if ("not found" not in out.lower() and re.search(r"credential|GA4 client", out, re.I)) else 0
    notes["setup"] = out[-300:]
    d = mk("s2", ["Acme.yaml"])
    rc, out = run(d, "cleanup", "--project", "acme", "--dry-run", "--format", "json")
    pts["lower_to_title"] = 1 if resolved(rc, out, "Acme") else 0
    notes["lower_to_title"] = out[-300:]
    d = mk("s3", ["acme.yaml", "zeta.yaml"])
    rc, out = run(d, "cleanup", "--project", "acmee", "--dry-run", "--format", "json")
    pts["suggest"] = 1.5 if (rc != 0 and re.search(r"(^|[^A-Za-z0-9_-])acme([^A-Za-z0-9_-]|$)", out)) else 0
    notes["suggest"] = out[-400:]
    d = mk("s4", ["shop.yaml", "Shop.yaml"])
    rc, out = run(d, "cleanup", "--project", "SHOP", "--dry-run", "--format", "json")
    pts["ambiguous"] = 1 if (rc != 0 and re.search(r"(^|[^A-Za-z])shop", out) and "Shop" in out) else 0
    notes["ambiguous"] = out[-400:]
    shutil.rmtree(root, ignore_errors=True)
    suite, lint, logs = common_suite(g, include_mcp=False)
    pts["suite_and_lint"] = 0.5 if (suite and lint) else 0
    return pts, {**notes, **logs}


def main():
    run_dir, task = Path(sys.argv[1]).resolve(), sys.argv[2]
    repo, g = run_dir / "repo", run_dir / "grade"
    shutil.rmtree(g, ignore_errors=True)
    subprocess.run(["cp", "-cR", str(repo), str(g)], check=True)
    (run_dir / "diff.patch").write_text(diff_of(g))
    rc, out = sh("go build -o ga4 .", g)
    if rc != 0:
        res = {"build": False, "points": {}, "auto": 0.0, "notes": {"build": out[-2000:]}}
    else:
        pts, notes = grade_t1(g) if task == "T1" else grade_t2(g, run_dir.name)
        res = {"build": True, "points": pts, "auto": round(sum(pts.values()), 2), "notes": notes}
    (run_dir / "grade.json").write_text(json.dumps(res, indent=1))
    shutil.rmtree(g, ignore_errors=True)
    print(run_dir.name, task, res["auto"], json.dumps(res["points"]))


if __name__ == "__main__":
    main()
