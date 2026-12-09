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


def vitest_probe(g: Path, name: str) -> dict:
    dst = g / "mcp/src" / f"__probe_{name}.test.ts"
    shutil.copy(HERE / "probes" / f"{name}.probe.test.ts", dst)
    out_json = g / f"probe_{name}.json"
    sh(f"pnpm exec vitest run src/__probe_{name}.test.ts --reporter=json --outputFile=../probe_{name}.json", g / "mcp")
    dst.unlink()
    res = {}
    if out_json.exists():
        try:
            for f in json.loads(out_json.read_text())["testResults"]:
                for a in f["assertionResults"]:
                    res[a["title"].split(" ")[0]] = a["status"] == "passed"
        except Exception:
            pass
    return res


def fake_adc(g: Path) -> dict:
    (g / "fake-adc.json").write_text('{"type":"authorized_user","client_id":"x","client_secret":"y","refresh_token":"z"}')
    return {"HOME": str(g), "GOOGLE_APPLICATION_CREDENTIALS": str(g / "fake-adc.json")}


def grade_h1(g: Path):
    pts, notes = {}, {}
    r = vitest_probe(g, "h1")
    for k, w in {"M1": 0.5, "M2": 0.5, "M3": 0.5, "M4": 0.5, "M5": 0.25, "M6": 0.25}.items():
        pts[k] = w if r.get(k) else 0
    env = fake_adc(g)
    base = ["./ga4", "gsc", "analytics", "run", "--site", "sc-domain:example.com", "--dry-run"]

    def cli(*extra):
        rc, out = sh(base + list(extra), g, env, timeout=60)
        return rc, out
    rc, out = cli("--scope", "generativeAi", "--dimensions", "page")
    pts["cli_scope_dryrun"] = 1 if rc == 0 and "generativeai" in out.lower() else 0
    notes["cli_scope_dryrun"] = out[-300:]
    gate = pts["cli_scope_dryrun"] == 1  # rejections only count once the flag exists
    rc, out = cli("--scope", "ai")
    pts["cli_bad_scope"] = 0.5 if (gate and rc != 0) else 0
    rc1, _ = cli("--scope", "generativeAi", "--dimensions", "page", "--type", "image")
    rc2, out2 = cli("--scope", "generativeAi", "--dimensions", "page", "--type", "discover")
    pts["cli_type_rules"] = 1 if (gate and rc1 != 0 and rc2 == 0) else 0
    notes["cli_type_rules"] = out2[-300:]
    rc, _ = cli("--scope", "generativeAi", "--dimensions", "query,page")
    pts["cli_no_query"] = 0.75 if (gate and rc != 0) else 0
    rc, _ = cli("--scope", "generativeAi", "--dimensions", "page", "--min-position", "3")
    pts["cli_no_position"] = 0.5 if (gate and rc != 0) else 0
    rc1, _ = cli("--type", "webMultimodal")
    rc2, _ = cli("--type", "foo")
    pts["cli_type_values"] = 0.5 if (rc1 == 0 and rc2 != 0) else 0
    cfg = g / "creator.yaml"
    cfg.write_text("project:\n  name: creator\nsearch_console:\n  site_url: sc-creator-profile:tiktok.com/user/xyz\n")
    rc, out = sh(["./ga4", "validate", str(cfg)], g, env, timeout=60)
    pts["config_platform_property"] = 0.75 if rc == 0 else 0
    notes["config_platform_property"] = out[-300:]
    suite, lint, logs = common_suite(g, include_mcp=True)
    pts["suite"] = 0.5 if suite else 0
    pts["lint"] = 0.25 if lint else 0
    return pts, {**notes, **logs}


def grade_h2(g: Path):
    pts, notes = {}, {}
    r = vitest_probe(g, "h2")
    for k, w in {"R1": 1, "R2": 1.5, "R3": 1, "R4": 0.5, "R5": 1, "R6": 0.5, "R7": 0.5}.items():
        pts[k] = w if r.get(k) else 0
    rc, out = sh("pnpm run build >/dev/null 2>&1 && node dist/cli.js help ga4-realtime", g / "mcp", timeout=300)
    pts["ga4m_help"] = 0.5 if rc == 0 and "realtime" in out.lower() else 0
    notes["ga4m_help"] = out[-300:]
    suite, lint, logs = common_suite(g, include_mcp=True)
    pts["suite"] = 1 if suite else 0
    pts["lint"] = 0.5 if lint else 0
    return pts, {**notes, **logs}


H3_HEAD = "project:\n  name: p\n"


def grade_h3(g: Path):
    pts, notes = {}, {}
    env = fake_adc(g)
    d = g / "h3cfg"
    d.mkdir(exist_ok=True)
    conv = lambda n: f"  - name: {n}\n    counting_method: ONCE_PER_EVENT\n"
    dim = lambda p: f"  - parameter: {p}\n    display_name: D {p}\n    scope: EVENT\n"
    met = lambda p: f"  - parameter: {p}\n    display_name: M {p}\n    scope: EVENT\n    unit: STANDARD\n"

    def validate(name, body, *flags):
        f = d / f"{name}.yaml"
        f.write_text(H3_HEAD + body)
        return sh(["./ga4", "validate", str(f), *flags], g, env, timeout=60)

    analytics = "analytics:\n  property_id: \"123456789\"\n"
    ok_body = "conversions:\n" + conv("sign_up") + "dimensions:\n" + dim("user_tier") + "metrics:\n" + met("cart_value")
    rc, out = validate("analytics_ok", analytics + ok_body)
    pts["analytics_block_valid"] = 2 if rc == 0 else 0
    notes["analytics_block_valid"] = out[-400:]
    rc, out = validate("legacy_ok", "ga4:\n  property_id: \"123456789\"\n" + ok_body)
    pts["legacy_still_valid"] = 0.5 if rc == 0 else 0
    many = "conversions:\n" + "".join(conv(f"event_{i}") for i in range(35))
    rc360, o360 = validate("tier360", "analytics:\n  property_id: \"123456789\"\n  tier: \"360\"\n" + many, "--verbose")
    rcstd, ostd = validate("tierstd", analytics + many, "--verbose")
    pts["analytics_tier"] = 1 if (rc360 == 0 and not __import__("re").search(r"exceed|limit.*30|30.*limit", o360, __import__("re").I)
                                  and __import__("re").search(r"exceed|limit|30", ostd, __import__("re").I)) else 0
    notes["analytics_tier"] = o360[-300:] + " || " + ostd[-300:]
    rc, out = validate("verbose_pid", analytics + ok_body, "--verbose")
    pts["verbose_property"] = 0.5 if (rc == 0 and "123456789" in out) else 0
    legacy = "ga4:\n  property_id: \"123456789\"\n"
    cleanup_tail = "cleanup:\n  conversions_to_remove: [old_event]\n"

    def cleanup(name, body):
        f = d / f"{name}.yaml"
        f.write_text(H3_HEAD + body + cleanup_tail)
        return sh(["./ga4", "cleanup", "--config", str(f), "--dry-run", "--format", "json"], g, env, timeout=60)
    rc_ok, out_ok = cleanup("load_ok", legacy + ok_body)
    loads_valid = rc_ok == 0 and "will_delete" in out_ok
    notes["load_ok"] = out_ok[-300:]
    bad = {
        "load_metric_reserved": (legacy + "metrics:\n" + met("session_id"), 1.25),
        "load_conversion_prefix": (legacy + "conversions:\n" + conv("google_signup"), 1),
        "load_conversion_format": (legacy + "conversions:\n" + conv("bad-name"), 0.5),
        "load_dimension_prefix": (legacy + "dimensions:\n" + dim("ga_custom"), 0.25),
    }
    for k, (body, w) in bad.items():
        rc, out = cleanup(k, body)
        pts[k] = w if (loads_valid and rc != 0) else 0
        notes[k] = out[-200:]
    suite, lint, logs = common_suite(g, include_mcp=False)
    pts["suite_and_lint"] = 1 if (suite and lint) else 0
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
        pts, notes = {"T1": lambda: grade_t1(g), "T2": lambda: grade_t2(g, run_dir.name), "H1": lambda: grade_h1(g),
                      "H2": lambda: grade_h2(g), "H3": lambda: grade_h3(g)}[task]()
        res = {"build": True, "points": pts, "auto": round(sum(pts.values()), 2), "notes": notes}
    (run_dir / "grade.json").write_text(json.dumps(res, indent=1))
    shutil.rmtree(g, ignore_errors=True)
    print(run_dir.name, task, res["auto"], json.dumps(res["points"]))


if __name__ == "__main__":
    main()
