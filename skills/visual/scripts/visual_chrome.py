"""visual.py check: headless Chrome screenshots (light + dark) and label-overlap checks."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path


CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "google-chrome", "chromium", "chromium-browser",
]


def find_chrome() -> str | None:
    import shutil
    for c in CHROME_CANDIDATES:
        if os.path.isfile(c) or shutil.which(c):
            return c
    return None


def chrome(binary: str, *args: str, done=None, timeout: int = 45) -> str:
    """Run headless Chrome and return stdout. Headless Chrome on macOS can linger after it has
    written its output, so poll for `done(stdout_text)` and stop it ourselves."""
    import shutil
    import tempfile
    # Chrome subprocesses can still write to the profile after the parent exits.
    prof = tempfile.mkdtemp()
    try:
        with tempfile.TemporaryFile("w+") as out:
            proc = subprocess.Popen([binary, "--headless", "--disable-gpu", "--hide-scrollbars",
                                     "--no-first-run", "--no-default-browser-check", "--mute-audio",
                                     f"--user-data-dir={prof}", *args],
                                    stdout=out, stderr=subprocess.DEVNULL, text=True)
            t0, text = time.time(), ""
            while time.time() - t0 < timeout:
                if proc.poll() is not None:
                    break
                out.seek(0)
                text = out.read()
                if done and done(text):
                    time.sleep(0.3)
                    break
                time.sleep(0.25)
            if proc.poll() is None:
                proc.kill()
                proc.wait()
            out.seek(0)
            return out.read()
    finally:
        # Python 3.9 has no TemporaryDirectory(ignore_cleanup_errors=...).
        # Retry late profile writes briefly; cleanup must never hide Chrome's result/error.
        for attempt in range(3):
            shutil.rmtree(prof, onerror=lambda *_: None)
            if not os.path.exists(prof):
                break
            if attempt < 2:
                time.sleep(0.1)



def run_check(page: Path, shots: Path | None, is_map: bool) -> dict:
    binary = find_chrome()
    if not binary:
        return {"skipped": "no Chrome/Chromium found"}
    url = page.as_uri()
    dom = chrome(binary, "--virtual-time-budget=6000", "--window-size=1440,900", "--dump-dom",
                 url + "#check=1&theme=dark", done=lambda t: "</html>" in t)
    m = re.search(r'<pre id="visual-check"[^>]*>(.*?)</pre>', dom, re.S)
    report = {}
    if m:
        import html as _html
        report = json.loads(_html.unescape(m[1]))
    else:
        report = {"error": "page did not report (JS error or no diagrams?)"}
    shots = shots or page.parent / f".{page.stem}-check"
    shots.mkdir(parents=True, exist_ok=True)
    size = "1440,900" if is_map else "1400,2600"
    taken = []
    plan = [("light", "theme=light"), ("dark", "theme=dark")]
    if is_map and report.get("childView"):
        plan.append(("drill-dark", f"theme=dark&view={report['childView']}"))
    if is_map and report.get("laneView"):
        plan.append(("lanes-light", f"theme=light&view={report['laneView']}"))
    for name, frag in plan:
        png = shots / f"{name}.png"
        if png.exists():
            png.unlink()
        chrome(binary, "--virtual-time-budget=4000", f"--window-size={size}",
               f"--screenshot={png}", f"{url}#shot=1&{frag}", done=lambda _t, p=png: p.exists() and p.stat().st_size > 0)
        if png.exists():
            taken.append(str(png))
    ov = report.get("overlaps", [])
    lane = lambda o: 'lane "' in o or 'lanes "' in o
    out = {"screenshots": taken, "overlaps": ov,
           "counts": {"crossings": sum(" cross" in o and not lane(o) for o in ov), "sharedLines": sum("share a line" in o for o in ov),
                      "labelOnLine": sum(" lies on edge " in o for o in ov),
                      "labelOnNode": sum(not lane(o) and (("covers node" in o) or ("overlaps node" in o)) for o in ov),
                      "lanes": sum(lane(o) for o in ov),
                      "other": sum(not lane(o) and not any(k in o for k in (" cross", "share a line", " lies on edge ", "covers node", "overlaps node")) for o in ov)},
           "routes": report.get("routes"), "lanes": report.get("lanes"),
           "checked": report.get("checked"), "errors": report.get("errors", [])}
    if "error" in report:
        out["errors"].append(report["error"])
    return out


def cmd_check(a) -> None:
    page = Path(a.page).resolve()
    html = page.read_text(encoding="utf8")
    res = run_check(page, Path(a.shots) if a.shots else None, '"kind": "map"' in html or '"kind":"map"' in html)
    print(json.dumps(res, indent=2))
    if res.get("overlaps") or res.get("errors"):
        sys.exit(2)
