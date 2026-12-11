#!/usr/bin/env python3
"""Write the repo's one MCP server list into each agent host's own config file.

Usage: factory-mcp.py <target-dir> <host>...
Hosts: claude codex opencode cursor gemini vibe droid (omp reads .mcp.json, so claude covers it).

Source: <target>/.agents/mcp.json in Claude Code's .mcp.json shape:
  {"mcpServers": {"<name>": {"command": "...", "args": [...], "env": {...}}
                          | {"type": "http" | "sse", "url": "...", "headers": {...}}}}
Secrets stay out of git: env and header values may say ${VAR}, and each host gets its own
spelling of that, or the server is skipped there with a note. ${VAR} anywhere else is refused.

Only what this script wrote is ever changed or removed: JSON files are tracked in
.agents/mcp-managed.json, TOML files keep a marked block. A team's own same-named entry wins,
and a file that is not plain JSON (opencode.json with comments, say) is left untouched.
Never fails the install: problems are printed as "!" lines and the exit code stays 0.
"""
import json
import os
import re
import sys
from typing import Callable, Dict, List, Optional, Tuple

Server = Dict[str, object]
PH = re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_]*)\}")
NAME = re.compile(r"^[A-Za-z0-9_.-]+$")
JSON_HOSTS: Dict[str, Tuple[str, str]] = {
    "claude": (".mcp.json", "mcpServers"),
    "cursor": (".cursor/mcp.json", "mcpServers"),
    "gemini": (".gemini/settings.json", "mcpServers"),
    "droid": (".factory/mcp.json", "mcpServers"),
    "opencode": ("opencode.json", "mcp"),
}
TOML_HOSTS: Dict[str, str] = {"codex": ".codex/config.toml", "vibe": ".vibe/config.toml"}
BEGIN = "# factory-mcp:begin — written from .agents/mcp.json by the factory installer; edit that file"
END = "# factory-mcp:end"
BLOCK = re.compile(r"\n*# factory-mcp:begin[^\n]*\n.*?# factory-mcp:end\n?", re.S)


class Skip(Exception):
    """This server cannot be expressed for this host."""


def check(name: str, s: object) -> Optional[str]:
    """Why a source entry is refused, or None. Runs once, before any host sees it."""
    if not NAME.match(name):
        return "name may hold only letters, digits, '.', '_' and '-'"
    if not isinstance(s, dict):
        return "entry is not an object"
    kind = s.get("type", "stdio" if "command" in s else None)
    if kind not in ("stdio", "http", "sse"):
        return "needs \"command\", or \"type\": \"http\" or \"sse\" with a \"url\""
    args = s.get("args", [])
    plain = [s.get("command")] + (args if isinstance(args, list) else [None]) if kind == "stdio" else [s.get("url")]
    if not (isinstance(plain[0], str) and plain[0]) or not all(isinstance(v, str) for v in plain):
        return "command/url must be a string and args a list of strings"
    if any("${" in v for v in plain):
        return "${VAR} is allowed only in env and headers"
    for key in ("env", "headers"):
        d = s.get(key, {})
        if not isinstance(d, dict) or not all(isinstance(v, str) for v in d.values()):
            return f"{key} must map names to strings"
    return None


def kind_of(s: Server) -> str:
    return str(s.get("type", "stdio"))


def spell(d: object, fmt: str) -> Dict[str, str]:
    return {k: PH.sub(lambda m: fmt.format(m.group(1)), v) for k, v in dict(d or {}).items()}


def plain_entry(s: Server, fmt: str, typed: bool, http_key: str = "url") -> Server:
    """Claude-like shape, shared by claude, cursor, gemini and droid."""
    if kind_of(s) == "stdio":
        e: Server = {"type": "stdio"} if typed else {}
        e.update({"command": s["command"], "args": list(s.get("args", []))})  # type: ignore[arg-type]
        env = spell(s.get("env"), fmt)
        return {**e, "env": env} if env else e
    e = {"type": kind_of(s)} if typed else {}
    e[http_key if kind_of(s) == "http" else "url"] = s["url"]
    hdr = spell(s.get("headers"), fmt)
    return {**e, "headers": hdr} if hdr else e


def opencode_entry(s: Server) -> Server:
    if kind_of(s) == "stdio":
        e: Server = {"type": "local", "command": [s["command"]] + list(s.get("args", []))}  # type: ignore[arg-type]
        env = spell(s.get("env"), "{{env:{}}}")
        return {**e, "environment": env} if env else e
    e = {"type": "remote", "url": s["url"]}
    hdr = spell(s.get("headers"), "{{env:{}}}")
    return {**e, "headers": hdr} if hdr else e


RENDER: Dict[str, Callable[[Server], Server]] = {
    "claude": lambda s: plain_entry(s, "${{{}}}", typed=kind_of(s) != "stdio"),
    "droid": lambda s: plain_entry(s, "${{{}}}", typed=True),
    "cursor": lambda s: plain_entry(s, "${{env:{}}}", typed=False),
    # Gemini: httpUrl is streamable HTTP, url is SSE.
    "gemini": lambda s: plain_entry(s, "${{{}}}", typed=False, http_key="httpUrl"),
    "opencode": opencode_entry,
}


def tv(v: object) -> str:
    """A TOML value. JSON string escapes are valid TOML basic-string escapes."""
    if isinstance(v, str):
        return json.dumps(v)
    if isinstance(v, list):
        return "[" + ", ".join(tv(x) for x in v) + "]"
    if isinstance(v, dict):
        return "{ " + ", ".join(f"{json.dumps(k)} = {tv(x)}" for k, x in v.items()) + " }" if v else "{}"
    raise TypeError(type(v))


def env_split(d: object, host: str) -> Tuple[Dict[str, str], List[str]]:
    """Literal env values, and names passed through from the parent (value exactly ${SAME})."""
    lit, fwd = {}, []
    for k, v in dict(d or {}).items():
        m = PH.fullmatch(v)
        if m and m.group(1) == k:
            fwd.append(k)
        elif PH.search(v):
            raise Skip(f"{host} cannot fill {k} from ${{VAR}}; write it as {k}=${{{k}}}")
        else:
            lit[k] = v
    return lit, fwd


def codex_headers(d: object) -> List[str]:
    lit, from_env, out = {}, {}, []
    for k, v in dict(d or {}).items():
        bearer = re.fullmatch(r"Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}", v)
        whole = PH.fullmatch(v)
        if k.lower() == "authorization" and bearer:
            out.append(f"bearer_token_env_var = {tv(bearer.group(1))}")
        elif whole:
            from_env[k] = whole.group(1)
        elif PH.search(v):
            raise Skip(f"codex cannot build header {k} from ${{VAR}}")
        else:
            lit[k] = v
    out += [f"http_headers = {tv(lit)}"] if lit else []
    return out + ([f"env_http_headers = {tv(from_env)}"] if from_env else [])


def codex_lines(name: str, s: Server) -> List[str]:
    out = [f"[mcp_servers.{json.dumps(name)}]"]
    if kind_of(s) == "stdio":
        lit, fwd = env_split(s.get("env"), "codex")
        out += [f"command = {tv(s['command'])}", f"args = {tv(list(s.get('args', [])))}"]  # type: ignore[arg-type]
        out += [f"env = {tv(lit)}"] if lit else []
        return out + ([f"env_vars = {tv(fwd)}"] if fwd else [])
    if kind_of(s) == "sse":
        raise Skip("codex has no SSE transport")
    return out + [f"url = {tv(s['url'])}"] + codex_headers(s.get("headers"))


def vibe_lines(name: str, s: Server) -> List[str]:
    values = list(dict(s.get("env") or {}).values()) + list(dict(s.get("headers") or {}).values())  # type: ignore[call-overload]
    # shortcut: vibe gets literal values only; ${VAR} servers are skipped until its expansion is documented.
    if any(PH.search(v) for v in values):
        raise Skip("vibe does not expand ${VAR}; add this server to .vibe/config.toml by hand")
    out = ["[[mcp_servers]]", f"name = {tv(name)}"]
    if kind_of(s) == "stdio":
        out += ['transport = "stdio"', f"command = {tv(s['command'])}", f"args = {tv(list(s.get('args', [])))}"]  # type: ignore[arg-type]
        return out + ([f"env = {tv(dict(s['env']))}"] if s.get("env") else [])  # type: ignore[call-overload]
    if kind_of(s) == "sse":
        raise Skip("vibe: SSE servers are not mapped; add this server by hand")
    out += ['transport = "streamable-http"', f"url = {tv(s['url'])}"]
    return out + ([f"headers = {tv(dict(s['headers']))}"] if s.get("headers") else [])  # type: ignore[call-overload]


TOML_RENDER: Dict[str, Callable[[str, Server], List[str]]] = {"codex": codex_lines, "vibe": vibe_lines}
TOML_TAKEN: Dict[str, Callable[[str], "re.Pattern[str]"]] = {  # the repo's own entry, outside the block
    "codex": lambda n: re.compile(r'^\s*\[mcp_servers\.(?:"%s"|%s)\]' % (re.escape(n), re.escape(n)), re.M),
    "vibe": lambda n: re.compile(r'^\s*name\s*=\s*"%s"\s*$' % re.escape(n), re.M),
}


def read(path: str) -> Optional[str]:
    if not os.path.exists(path):
        return None
    with open(path, encoding="utf-8") as f:
        return f.read()


def write(path: str, text: str) -> None:
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def merge_json(block: Dict[str, object], host: str, rel: str, servers: Dict[str, Server],
               mine: set, notes: List[str]) -> List[str]:
    """Update one host's server map in place; returns the names now managed there."""
    for n in mine - set(servers):
        block.pop(n, None)
    wrote = []
    for n, s in servers.items():
        try:
            entry = RENDER[host](s)
        except Skip as why:
            notes.append(f"{rel}: {n} skipped ({why})")
            continue
        if n in block and n not in mine and block[n] != entry:
            notes.append(f"{rel}: kept the repo's own \"{n}\"")
            continue
        block[n] = entry
        wrote.append(n)
    return wrote


def json_host(target: str, host: str, servers: Dict[str, Server], managed: Dict[str, List[str]],
              notes: List[str]) -> Optional[str]:
    """Merge into a JSON config. Returns the file's path when it changed."""
    rel, key = JSON_HOSTS[host]
    path, mine = os.path.join(target, rel), set(managed.get(rel, []))
    old = read(path)
    if old is None and not servers:
        return None
    try:
        data = json.loads(old) if old is not None else {}
    except ValueError:
        if servers or mine:
            notes.append(f"{rel}: not plain JSON — left untouched; add the servers by hand")
        return None
    if not isinstance(data, dict) or not isinstance(data.get(key, {}), dict):
        notes.append(f"{rel}: \"{key}\" is not an object — left untouched")
        return None
    block = data.setdefault(key, {})
    managed[rel] = merge_json(block, host, rel, servers, mine, notes)
    if not block:
        data.pop(key)
    new = json.dumps(data, indent=2) + "\n"
    if new == old or (old is None and not data):
        return None
    write(path, new)
    return rel


def toml_host(target: str, host: str, servers: Dict[str, Server], notes: List[str]) -> Optional[str]:
    """Replace the managed block in a TOML config. Returns the file's path when it changed."""
    rel = TOML_HOSTS[host]
    path = os.path.join(target, rel)
    old = read(path) or ""
    outside, lines = BLOCK.sub("\n", old).strip("\n"), []
    for n, s in servers.items():
        if TOML_TAKEN[host](n).search(outside):
            notes.append(f"{rel}: kept the repo's own \"{n}\"")
            continue
        try:
            lines += TOML_RENDER[host](n, s) + [""]
        except Skip as why:
            notes.append(f"{rel}: {n} skipped ({why})")
    block = "\n".join([BEGIN] + lines + [END]) + "\n" if lines else ""
    new = (outside + "\n\n" + block if outside else block) if block else (outside + "\n" if outside else "")
    if new == old:
        return None
    write(path, new)
    return rel


def load(src: str, notes: List[str]) -> Optional[Dict[str, Server]]:
    """The source servers; {} when there is no file; None when it is unusable."""
    text = read(src)
    if text is None:
        return {}
    try:
        raw = json.loads(text).get("mcpServers", {})
        if not isinstance(raw, dict):
            raise ValueError
    except (ValueError, AttributeError):
        notes.append(".agents/mcp.json: needs {\"mcpServers\": {...}} — MCP configs left as they are")
        return None
    good = {}
    for n, s in raw.items():
        why = check(n, s)
        if why:
            notes.append(f".agents/mcp.json: {n} refused ({why})")
        else:
            good[n] = s
    return good


def run(target: str, hosts: List[str], notes: List[str]) -> Tuple[int, List[str]]:
    mpath = os.path.join(target, ".agents", "mcp-managed.json")
    servers = load(os.path.join(target, ".agents", "mcp.json"), notes)
    if servers is None:
        return 0, []
    try:
        managed = json.loads(read(mpath) or "{}")
    except ValueError:
        managed = {}
    changed = []
    for host in dict.fromkeys(hosts):
        f = json_host(target, host, servers, managed, notes) if host in JSON_HOSTS \
            else toml_host(target, host, servers, notes)
        changed += [f] if f else []
    managed = {k: v for k, v in managed.items() if v}
    if managed or os.path.exists(mpath):
        write(mpath, json.dumps(managed, indent=2, sort_keys=True) + "\n")
    return len(servers), changed


def main(argv: List[str]) -> int:
    if len(argv) < 2 or any(h not in JSON_HOSTS and h not in TOML_HOSTS for h in argv[1:]):
        print("usage: factory-mcp.py <target-dir> <host>...  (hosts: "
              + " ".join(sorted(list(JSON_HOSTS) + list(TOML_HOSTS))) + ")", file=sys.stderr)
        return 64
    notes: List[str] = []
    count, changed = run(argv[0], argv[1:], notes)
    if changed:
        print(f"   🔌 {count} MCP server(s) from .agents/mcp.json → {', '.join(changed)}")
    for n in notes:
        print(f"   ! {n}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
