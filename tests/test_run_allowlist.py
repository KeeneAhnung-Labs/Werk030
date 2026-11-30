#!/usr/bin/env python3
"""The run allowlist covers every .claude/bin script that pre-flight and the lanes call (#38).

Onboard writes the base list from run-workflow.md -> "Mid-run permission prompts", so a
script missing there stalls a fresh install on a prompt (and a headless run never starts).
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUN_WORKFLOW = ROOT / "skills/factory-board/references/run-workflow.md"
CALLERS = [
    RUN_WORKFLOW,
    ROOT / "workflows/factory-wave.js",
    ROOT / "skills/factory-build/SKILL.md",
    ROOT / "skills/factory-qa/SKILL.md",
    ROOT / "skills/factory-qa/references/board-tester.md",
    ROOT / "skills/factory-review/SKILL.md",
]
EXEMPT = set()
REF = re.compile(r"(?:(bash|python3|source) )?\.claude/bin/([A-Za-z0-9_-]+\.(?:sh|py))")
RULE = re.compile(r'"(Bash\([^"]*\))"')

failures = []


def check(cond, msg):
    if not cond:
        failures.append(msg)


text = RUN_WORKFLOW.read_text()
section = text.split("## Mid-run permission prompts", 1)[1].split("\n## ", 1)[0]
base = section.split("plus your project's test runners", 1)[0]
rules = set(RULE.findall(section))  # base list + merge lines
base_rules = set(RULE.findall(base))


def covered(script, form, pool):
    forms = [form] if form else ["bash", "python3", "source", None]
    for f in forms:
        target = f".claude/bin/{script}" if f is None else f"{f} .claude/bin/{script}"
        if f"Bash({target}:*)" in pool:
            return True
    return False


for path in CALLERS:
    for form, script in set(REF.findall(path.read_text())):
        if script in EXEMPT:
            continue
        pool = rules if script == "factory-merge-gate.sh" else base_rules
        check(covered(script, form or None, pool),
              f"{path.relative_to(ROOT)} calls {(form + ' ') if form else ''}.claude/bin/{script}"
              " but the run allowlist has no rule for it")

for rule in ("Bash(python3 .claude/bin/factory-github-read.py:*)",
             "Bash(.claude/bin/factory-github-read.py:*)"):
    check(rule in base_rules, f"base allowlist misses {rule}")

check(re.search(r'claude -p "/factory-board run"', section) is not None,
      "run-workflow.md must say whether claude -p \"/factory-board run\" is supported")
check(".claude/factory-board/" in section and ".claude/worktrees/" in section,
      "run-workflow.md must say how a headless run writes .claude/factory-board/ and .claude/worktrees/")

if failures:
    for f in failures:
        print(f"FAIL: {f}", file=sys.stderr)
    sys.exit(1)
print("PASS: test_run_allowlist.py")
