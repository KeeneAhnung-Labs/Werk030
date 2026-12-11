#!/usr/bin/env python3
"""scripts/factory-mcp.py: one .agents/mcp.json, each host's own MCP file, and the team's own entries
left alone. Also pins setup's helper command to named, missing skills only (never the whole pack).

Offline: runs the script on temp folders and loads factory-setup-common.py for helpers_cmd.
"""
import importlib.util
import json
import subprocess
import sys
import tempfile
from pathlib import Path

KIT = Path(__file__).resolve().parent.parent
MCP = KIT / "scripts" / "factory-mcp.py"
SOURCE = {"mcpServers": {
    "docs": {"command": "npx", "args": ["-y", "docs-mcp"], "env": {"DOCS_TOKEN": "${DOCS_TOKEN}", "MODE": "ro"}},
    "tracker": {"type": "http", "url": "https://mcp.example.test/mcp", "headers": {"Authorization": "Bearer ${TRACKER_KEY}"}},
}}
ALL = ["claude", "codex", "opencode", "cursor", "gemini", "vibe", "droid"]


def run(root: Path, *hosts: str) -> str:
    p = subprocess.run([sys.executable, str(MCP), str(root), *hosts], capture_output=True, text=True)
    assert p.returncode == 0, p.stderr
    return p.stdout


def js(root: Path, rel: str) -> dict:
    return json.loads((root / rel).read_text())


def fresh(source: dict = SOURCE) -> Path:
    root = Path(tempfile.mkdtemp())
    (root / ".agents").mkdir()
    (root / ".agents" / "mcp.json").write_text(json.dumps(source))
    return root


def test_each_host_gets_its_own_shape() -> None:
    root = fresh()
    out = run(root, *ALL)
    assert js(root, ".mcp.json")["mcpServers"]["tracker"]["type"] == "http"
    assert "type" not in js(root, ".mcp.json")["mcpServers"]["docs"]
    assert js(root, ".cursor/mcp.json")["mcpServers"]["tracker"]["headers"]["Authorization"] == "Bearer ${env:TRACKER_KEY}"
    gem = js(root, ".gemini/settings.json")["mcpServers"]
    assert gem["tracker"]["httpUrl"] == "https://mcp.example.test/mcp" and "url" not in gem["tracker"]
    assert js(root, ".factory/mcp.json")["mcpServers"]["docs"]["type"] == "stdio"
    oc = js(root, "opencode.json")["mcp"]
    assert oc["docs"] == {"type": "local", "command": ["npx", "-y", "docs-mcp"],
                          "environment": {"DOCS_TOKEN": "{env:DOCS_TOKEN}", "MODE": "ro"}}
    assert oc["tracker"]["type"] == "remote"
    codex = (root / ".codex/config.toml").read_text()
    assert '[mcp_servers."docs"]' in codex and 'env_vars = ["DOCS_TOKEN"]' in codex and 'env = { "MODE" = "ro" }' in codex
    assert 'bearer_token_env_var = "TRACKER_KEY"' in codex
    assert "vibe does not expand" in out and not (root / ".vibe/config.toml").exists()
    if sys.version_info >= (3, 11):
        import tomllib
        assert set(tomllib.loads(codex)["mcp_servers"]) == {"docs", "tracker"}


def test_vibe_takes_literal_servers() -> None:
    root = fresh({"mcpServers": {"local": {"command": "uvx", "args": ["thing"], "env": {"LEVEL": "debug"}}}})
    run(root, "vibe")
    text = (root / ".vibe/config.toml").read_text()
    assert '[[mcp_servers]]\nname = "local"\ntransport = "stdio"' in text
    if sys.version_info >= (3, 11):
        import tomllib
        assert tomllib.loads(text)["mcp_servers"][0]["env"] == {"LEVEL": "debug"}


def test_team_entries_survive_and_removals_clean_up() -> None:
    root = fresh()
    (root / ".mcp.json").write_text(json.dumps({"mcpServers": {"docs": {"command": "mine"}, "own": {"command": "x"}}}))
    (root / ".codex").mkdir()
    (root / ".codex/config.toml").write_text('model = "o"\n\n[mcp_servers.tracker]\nurl = "https://own.test"\n')
    out = run(root, "claude", "codex")
    assert js(root, ".mcp.json")["mcpServers"]["docs"] == {"command": "mine"}, "the repo's own docs entry wins"
    assert 'kept the repo\'s own "docs"' in out and 'kept the repo\'s own "tracker"' in out
    assert js(root, ".agents/mcp-managed.json") == {".mcp.json": ["tracker"]}
    # Drop every server: only what the script wrote goes away.
    (root / ".agents/mcp.json").write_text('{"mcpServers": {}}')
    run(root, "claude", "codex")
    assert js(root, ".mcp.json")["mcpServers"] == {"docs": {"command": "mine"}, "own": {"command": "x"}}
    codex = (root / ".codex/config.toml").read_text()
    assert "factory-mcp" not in codex and 'url = "https://own.test"' in codex and codex.startswith('model = "o"')


def test_rerun_is_a_no_op() -> None:
    root = fresh()
    run(root, *ALL)
    before = {p: p.read_text() for p in root.rglob("*") if p.is_file()}
    assert "🔌" not in run(root, *ALL)
    assert before == {p: p.read_text() for p in root.rglob("*") if p.is_file()}


def test_unreadable_files_are_left_alone() -> None:
    root = fresh()
    (root / "opencode.json").write_text('{ // comments\n "mcp": {} }')
    out = run(root, "opencode")
    assert (root / "opencode.json").read_text().startswith("{ // comments") and "not plain JSON" in out
    (root / ".agents/mcp.json").write_text("[1]")
    assert "needs {" in run(root, "claude") and not (root / ".mcp.json").exists()


def test_unsafe_entries_are_refused() -> None:
    root = fresh({"mcpServers": {"leak": {"command": "run", "args": ["--key=${KEY}"]},
                                 "bad name!": {"command": "x"}, "ok": {"command": "x"}}})
    out = run(root, "claude")
    assert "leak refused" in out and "bad name! refused" in out
    assert list(js(root, ".mcp.json")["mcpServers"]) == ["ok"]


def test_setup_installs_only_missing_named_helpers() -> None:
    spec = importlib.util.spec_from_file_location("common", KIT / "scripts" / "factory-setup-common.py")
    common = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(common)  # type: ignore[union-attr]
    assert "'*'" not in common.HELPERS_CMD and "--skill code-review" in common.HELPERS_CMD
    entries = [{"name": "mattpocock-skills:tdd", "status": "missing"},
               {"name": "mattpocock-skills:code-review", "status": "resolved"},
               {"name": "ponytail:ponytail", "status": "missing"}]
    cmd = common.helpers_cmd({"entries": entries})
    assert "--skill tdd" in cmd and "code-review" not in cmd
    assert common.helpers_cmd({"entries": entries[1:]}) is None, "nothing of the pack missing → no npx run"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
    print("PASS: test_mcp.py")
