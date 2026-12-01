"""visual.py skillmap and map loading: skeleton view model of a skill pack, map validation, logos."""

from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

from visual_common import portable_path


MAP_KINDS = {"public", "lane", "external", "verb", "script", "hook", "board"}


def load_map(path: Path) -> dict:
    model = json.loads(path.read_text(encoding="utf8"))
    data = dict(model)
    data["kind"] = "map"
    views = model.get("views") or []
    root_view = next((v for v in views if not v.get("parent")), views[0] if views else {})
    data.setdefault("title", model.get("title") or root_view.get("title") or path.stem)
    top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=path.resolve().parent,
                         capture_output=True, text=True).stdout.strip()
    data["_root"] = top or str(path.resolve().parent)
    data.setdefault("source", portable_path(path.resolve(), Path(data["_root"])))
    embed_logos(data, path.resolve().parent)
    return data


def embed_logos(d: dict, base: Path) -> int:
    """Inline each view's intake `logo` (an SVG path relative to the map file), so the page works offline."""
    import base64
    n = 0
    for v in d.get("views", []):
        for src in v.get("intake", []):
            logo = src.get("logo")
            if logo and not str(logo).startswith("data:") and (base / logo).is_file():
                src["logo"] = "data:image/svg+xml;base64," + base64.b64encode((base / logo).read_bytes()).decode()
                n += 1
    return n


def embed_avatars(d: dict) -> int:
    """Fetch each author's GitHub avatar once (cached, 96 px for the 26 px name-tag headshot on 2x screens)
    and inline it, so the page works offline."""
    import base64
    import urllib.request
    cache = Path.home() / ".cache" / "visual" / "avatars"
    cache.mkdir(parents=True, exist_ok=True)
    n = 0
    for login, a in (d.get("authors") or {}).items():
        if not isinstance(a, dict) or str(a.get("avatar", "")).startswith("data:"):
            continue
        f = cache / f"{re.sub(r'[^A-Za-z0-9_.-]', '_', login)}@96.png"
        if not f.exists() or f.stat().st_size < 100:
            try:
                req = urllib.request.Request(f"https://github.com/{login}.png?size=96", headers={"User-Agent": "visual.py"})
                with urllib.request.urlopen(req, timeout=10) as r:
                    f.write_bytes(r.read())
            except Exception:
                continue  # the page falls back to an initials badge
        data = f.read_bytes()
        mime = "image/jpeg" if data[:3] == b"\xff\xd8\xff" else "image/png"
        a["avatar"] = f"data:{mime};base64," + base64.b64encode(data).decode()
        n += 1
    return n


def validate_map(d: dict) -> list[str]:
    """Hard errors only: dangling ids would render as holes."""
    all_nodes = [*d.get("nodes", []), *(n for v in d.get("views", []) for n in v.get("nodes", []))]
    ids = {n.get("id") for n in all_nodes}
    vids = {v.get("id") for v in d.get("views", [])}
    out = []
    seen = set()
    for n in all_nodes:
        nid = n.get("id")
        if not nid or nid in seen:
            out.append(f"missing or duplicate node id {nid!r}")
        seen.add(nid)
        if n.get("opensView") and n["opensView"] not in vids:
            out.append(f"node {nid!r}: opens unknown view {n['opensView']!r}")
    if not d.get("views"):
        out.append("no views")
    for v in d.get("views", []):
        if v.get("parent") and v["parent"] not in vids and v["parent"] not in ids:
            out.append(f"view {v.get('id')!r}: parent {v['parent']!r} is not a view")
        for nid, override in v.get("nodeOverrides", {}).items():
            if nid not in ids:
                out.append(f"view {v.get('id')!r}: overrides unknown node {nid!r}")
            if override.get("opensView") and override["opensView"] not in vids:
                out.append(f"view {v.get('id')!r}: override opens unknown view {override['opensView']!r}")
        for i in v.get("nodeIds", []):
            if i not in ids:
                out.append(f"view {v.get('id')!r}: unknown node {i!r}")
        members = set(v.get("nodeIds", []))
        for i in v.get("stepIds", []):
            if i not in members:
                out.append(f"view {v.get('id')!r}: main step {i!r} is not in nodeIds")
        for i in v.get("browserOrder", []):
            if i not in vids:
                out.append(f"view {v.get('id')!r}: browser opens unknown view {i!r}")
        families = {f.get("id"): f for f in v.get("containers", [])}
        if None in families or len(families) != len(v.get("containers", [])):
            out.append(f"view {v.get('id')!r}: missing or duplicate container id")
        for fid, family in families.items():
            for i in family.get("nodeIds", []):
                if i not in members:
                    out.append(f"view {v.get('id')!r}: container {fid!r} includes non-visible node {i!r}")
            trail, cursor = set(), fid
            while cursor:
                if cursor in trail:
                    out.append(f"view {v.get('id')!r}: cyclic container {fid!r}")
                    break
                trail.add(cursor)
                if cursor not in families:
                    out.append(f"view {v.get('id')!r}: container {fid!r} has unknown parent {cursor!r}")
                    break
                cursor = families[cursor].get("parent")
        for src in v.get("intake", []):
            if src.get("to") not in members:
                out.append(f"view {v.get('id')!r}: intake {src.get('label')!r} feeds non-visible node {src.get('to')!r}")
        for i in v.get("tour", []):
            if i not in members:
                out.append(f"view {v.get('id')!r}: tour stop {i!r} is not in nodeIds")
        for e in v.get("edges", []) or []:
            if isinstance(e, dict) and (e.get("from") not in ids or e.get("to") not in ids):
                out.append(f"view {v.get('id')!r}: edge {e.get('from')}->{e.get('to')} has an unknown end")
    for e in d.get("edges", []):
        if e.get("from") not in ids or e.get("to") not in ids:
            out.append(f"edge {e.get('from')}->{e.get('to')} has an unknown end")
    return out[:40]


FM = re.compile(r"^---\n(.*?)\n---\n", re.S)


def frontmatter(text: str) -> dict:
    """Tiny YAML subset: `key: value`, `key: >-` folded blocks, quoted scalars."""
    m = FM.match(text)
    out: dict = {}
    if not m:
        return out
    key = None
    for line in m[1].splitlines():
        kv = re.match(r"^([A-Za-z][\w-]*):\s*(.*)$", line)
        if kv:
            key, val = kv[1], kv[2].strip()
            out[key] = "" if val in (">-", ">", "|", "|-") else val.strip("\"'")
        elif key and line.startswith((" ", "\t")):
            out[key] = (out[key] + " " + line.strip()).strip()
    return out


def first_sentence(s: str) -> str:
    s = re.split(r"(?<=[.!?])\s+(?=[A-Z])", s.strip(), maxsplit=1)[0]
    return s.strip()


def cmd_skillmap(a) -> None:
    sk = Path(a.skills_dir).resolve()
    top = subprocess.run(["git", "rev-parse", "--show-toplevel"], cwd=sk, capture_output=True,
                         text=True).stdout.strip()
    top_p = Path(top) if top else sk.parent
    pack = sk.parent
    rel = lambda p: os.path.relpath(p, top_p)
    fam = {}
    fpath = sk / "families.json"
    if fpath.is_file():
        for group in json.loads(fpath.read_text()).values():
            for name, blurb in (group.get("skills") or {}).items():
                fam[name] = blurb
    skills = {}
    for md in sorted(sk.glob("*/SKILL.md")):
        text = md.read_text(encoding="utf8")
        fm = frontmatter(text)
        name = fm.get("name") or md.parent.name
        skills[name] = {"dir": md.parent, "md": md, "text": text, "fm": fm}
    # skills installed beside the pack's host repo count as known dependencies
    ext_md: dict[str, Path] = {}  # name -> SKILL.md of skills installed beside the pack
    for d in (top_p / ".agents" / "skills", top_p / ".claude" / "skills", Path.home() / ".claude" / "skills"):
        if d.is_dir():
            for p in sorted(d.glob("*/SKILL.md")):
                ext_md.setdefault(p.parent.name, p.resolve())
    plugins = Path.home() / ".claude" / "plugins"
    if plugins.is_dir():  # plugin skills: <plugins>/**/skills/<name>/SKILL.md
        for p in sorted(plugins.glob("**/skills/*/SKILL.md")):
            ext_md.setdefault(p.parent.name, p.resolve())
    known_ext = set(ext_md)

    def origin(name: str) -> str:
        p = str(ext_md.get(name, ""))
        m = re.search(r"/plugins/(?:cache/)?([^/]+)/", p)
        if m:
            return m[1] + " plugin"
        m = re.search(r"/vendor/([^/]+)/", p)
        return m[1] if m else ("~/.claude/skills" if p.startswith(str(Path.home() / ".claude")) else "repo skills")

    def ext_mentions(text: str, own: str) -> set[str]:
        found = {d.split(":", 1)[1] for d in re.findall(r"`([a-z][\w-]*:[a-z][\w-]*)`", text)}
        found |= set(re.findall(r"`/?([a-z][a-z0-9-]+)`", text)) | set(re.findall(r"(?<![\w/])/([a-z][a-z0-9-]+)\b", text))
        return {w for w in found if w in known_ext and w != own and w not in skills}
    nodes, edges, views = {}, [], []

    def add_node(n):
        nodes.setdefault(n["id"], n)
        return n["id"]

    def edge(f, t, label, when=""):
        if f != t and not any(e["from"] == f and e["to"] == t for e in edges):
            edges.append({"from": f, "to": t, "label": label, "when": when})

    def add_ext(n: str) -> str:
        did = "dep:" + n
        if did not in nodes:
            md = ext_md.get(n)
            fm = frontmatter(md.read_text(encoding="utf8")) if md else {}
            desc = fm.get("description", "")
            when = re.search(r"\bUse (?:it )?when (.*)$", desc, re.S)
            add_node({"id": did, "label": n, "kind": "external", "external": True, "origin": origin(n), "verbs": [],
                      "what": first_sentence(desc), "when": ("Use when " + when[1].strip()) if when else "",
                      "how": "", "source": portable_path(md, top_p)})
        return did

    script_re = re.compile(r"(?<![\w/.-])((?:scripts|workflows|bin)/[\w.-]+\.(?:sh|py|js|mjs))")
    for name, s in skills.items():
        desc = s["fm"].get("description", "")
        when = re.search(r"\bUse (?:it )?when (.*)$", desc, re.S)
        blurb = fam.get(name, "")
        kind = "lane" if re.search(r"\blane\b", blurb, re.I) else "public"
        verbs = []
        for m in re.finditer(r"`/?%s ([a-z][a-z-]+)" % re.escape(name), s["text"]):
            if m[1] not in verbs:
                verbs.append(m[1])
        body = FM.sub("", s["text"])
        para = next((p.strip() for p in re.split(r"\n\s*\n", body)
                     if p.strip() and not p.lstrip().startswith(("#", "|", "-", "```", ">"))), "")
        add_node({"id": name, "label": name if kind == "lane" else "/" + name, "kind": kind,
                  "verbs": verbs, "what": blurb or first_sentence(desc),
                  "when": ("Use when " + when[1].strip()) if when else "",
                  "how": re.sub(r"\s+", " ", para)[:400], "source": rel(s["md"])})
        for v in verbs:
            vid = f"{name}:{v}"
            lines = [l for l in s["text"].splitlines() if re.search(r"`/?%s %s\b" % (re.escape(name), v), l)]
            row = next((l for l in lines if l.lstrip().startswith("|")), lines[0] if lines else "")
            cells = [c.strip() for c in row.strip().strip("|").split("|")] if row.lstrip().startswith("|") else []
            what = cells[-1] if cells else ""
            add_node({"id": vid, "label": f"/{name} {v}", "kind": "public", "verbs": [],
                      "what": re.sub(r"`", "", what)[:300], "when": f"User runs `/{name} {v}`",
                      "how": "", "source": rel(s["md"])})
            edge(name, vid, "verb")
    # mentions: skills, scripts, external skill deps
    for name, s in skills.items():
        text = FM.sub("", s["text"])
        for other in skills:
            if other != name and re.search(r"(?:`/?%s`|/%s\b)" % (re.escape(other), re.escape(other)), text):
                edge(name, other, "invokes")
        for m in sorted(set(script_re.findall(text))):
            base = m.split("/", 1)[1]
            cand = [s["dir"] / m, pack / m, *(pack / "skills").glob(f"*/scripts/{base}")]
            hit = next((c for c in cand if c.is_file()), None)
            sid = "script:" + base
            add_node({"id": sid, "label": base, "kind": "script", "verbs": [],
                      "what": "", "when": f"Run by {name}", "how": "",
                      "source": rel(hit) if hit else m})
            edge(name, sid, "runs")
        deps = {d for d in re.findall(r"`([a-z][\w-]*:[a-z][\w-]*)`", text)
                if d.split(":", 1)[1] in known_ext and d.split(":", 1)[1] not in skills}
        deps |= {w for w in re.findall(r"`/?([a-z][a-z0-9-]+)`", text) if w in known_ext and w not in skills}
        for d in sorted(deps):
            did = "dep:" + d.split(":", 1)[-1]
            add_ext(d.split(":", 1)[-1])
            edge(name, did, "uses")
    # board
    board_users = [n for n, s in skills.items() if re.search(r"GitHub Project", s["text"])]
    if board_users:
        add_node({"id": "board", "label": "GitHub Project", "kind": "board", "verbs": [],
                  "what": "The Project board: cards move Backlog → Ready → Build → QA → Review → Done.",
                  "when": "Read and written by every lane", "how": "", "source": ""})
        for n in board_users:
            edge(n, "board", "moves cards")
    # verb mentions of lanes → verb view edges
    for name, s in skills.items():
        for v in nodes[name]["verbs"]:
            vid = f"{name}:{v}"
            chunk = "\n".join(l for l in s["text"].splitlines() if re.search(r"\b%s %s\b" % (re.escape(name), v), l))
            for ref in sorted(set(re.findall(r"references/[\w.-]+\.md", chunk))):  # follow the verb's routed reference
                rp = s["dir"] / ref
                if rp.is_file():
                    chunk += "\n" + rp.read_text(encoding="utf8")
            for other in skills:
                if other != name and re.search(r"\b%s\b" % re.escape(other), chunk):
                    edge(vid, other, "dispatches")
            for m in sorted(set(script_re.findall(chunk))):
                if "script:" + m.split("/", 1)[1] in nodes:
                    edge(vid, "script:" + m.split("/", 1)[1], "runs")
    # hooks
    snip = pack / "hooks" / "settings-snippet.json"
    hook_ids = []
    if snip.is_file():
        cfg = json.loads(snip.read_text()).get("hooks", {})
        for event, groups in cfg.items():
            eid = "event:" + event
            add_node({"id": eid, "label": event, "kind": "hook", "verbs": [],
                      "what": f"Claude Code {event} event", "when": "Every matching tool call",
                      "how": "", "source": rel(snip)})
            hook_ids.append(eid)
            for g in groups:
                for h in g.get("hooks", []):
                    script = re.search(r"([\w.-]+\.py)", h.get("command", ""))
                    if not script:
                        continue
                    hid = "hook:" + script[1]
                    hp = pack / "hooks" / script[1]
                    add_node({"id": hid, "label": script[1], "kind": "hook", "verbs": [],
                              "what": "", "when": "", "how": "", "source": rel(hp) if hp.is_file() else ""})
                    w = nodes[hid]["when"]
                    tag = f"{event}: {g.get('matcher', '*')}"
                    nodes[hid]["when"] = f"{w}; {tag}" if w else tag
                    if hid not in hook_ids:
                        hook_ids.append(hid)
                    edge(eid, hid, g.get("matcher", "*")[:18], tag)
    # views: overview → per-skill → per-verb; hooks view
    top_ids = [n for n in skills] + (["board"] if "board" in nodes else [])
    pack_name = pack.name
    views.append({"id": "overview", "parent": None, "title": pack_name,
                  "nodeIds": top_ids + (["hooks"] if hook_ids else [])})
    if hook_ids:
        add_node({"id": "hooks", "label": "Guard hooks", "kind": "hook", "verbs": [],
                  "what": f"{len([h for h in hook_ids if h.startswith('hook:')])} guard scripts wired into settings.json",
                  "when": "Installed by install.sh unless --no-hooks", "how": "", "source": rel(snip)})
        views.append({"id": "hooks", "parent": "overview", "title": "Guard hooks", "nodeIds": hook_ids})
    for name in skills:
        out_ids = [e["to"] for e in edges if e["from"] == name]
        if not out_ids:
            continue
        views.append({"id": name, "parent": "overview", "title": nodes[name]["label"],
                      "nodeIds": [name] + out_ids, "star": name})
        for v in nodes[name]["verbs"]:
            vid = f"{name}:{v}"
            kids = [e["to"] for e in edges if e["from"] == vid]
            if kids:
                views.append({"id": vid, "parent": name, "title": f"/{name} {v}", "nodeIds": [vid] + kids, "star": vid})
    vid_set = {v["id"] for v in views}
    for v in views:  # view edges: every model edge whose ends are both on the view
        ids = set(v["nodeIds"])
        v["edges"] = [e for e in edges if e["from"] in ids and e["to"] in ids
                      and (not v.get("star") or e["from"] == v["star"])]  # a skill's view shows what it triggers
        v.pop("star", None)
    if getattr(a, "deep", False):  # external skills open onto the skills they trigger, as deep as the files go
        queue = [i[4:] for i in nodes if i.startswith("dep:")]
        seen = set()
        while queue:
            n = queue.pop(0)
            if n in seen or n not in ext_md:
                continue
            seen.add(n)
            kids = sorted(ext_mentions(FM.sub("", ext_md[n].read_text(encoding="utf8")), n))
            if not kids:
                continue
            for k in kids:
                add_ext(k)
                edge("dep:" + n, "dep:" + k, "triggers")
                queue.append(k)
            parent = next((v["id"] for v in views if "dep:" + n in v["nodeIds"]), "overview")
            ids = ["dep:" + n] + ["dep:" + k for k in kids]
            views.append({"id": "dep:" + n, "parent": parent, "title": n, "nodeIds": ids,
                          "edges": [e for e in edges if e["from"] == "dep:" + n and e["to"] in ids]})
    model = {"title": f"{pack_name} skill map", "subtitle": "Skeleton generated by visual.py skillmap — enrich what/when/how",
             "nodes": list(nodes.values()), "edges": edges, "views": views}
    text = json.dumps(model, indent=2, ensure_ascii=False)
    if a.out:
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text(text + "\n", encoding="utf8")
        print(json.dumps({"out": str(Path(a.out).resolve()), "nodes": len(nodes), "edges": len(edges),
                          "views": len(views)}))
    else:
        print(text)


# ---------- check: headless Chrome screenshots + label overlap ----------
