#!/usr/bin/env python3
"""factory-setup-board.py — `board-rank` and `board-migrate` for factory-setup.py.

Loaded by path from factory-setup.py (the names have hyphens). Not a command of its own.
Stdlib only; needs `gh` with project scope.
"""
from __future__ import annotations

import contextlib
import hashlib
import datetime as dt
import importlib.util
import json
import os

_spec = importlib.util.spec_from_file_location(
    "factory_setup_common", os.path.join(os.path.dirname(os.path.abspath(__file__)), "factory-setup-common.py"))
_common = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_common)
COLUMNS, LABELS, OLD_LABELS, run, load_json = (
    _common.COLUMNS, _common.LABELS, _common.OLD_LABELS, _common.run, _common.load_json)


# ── GitHub board: rank and migrate ────────────────────────────────────────────

def gh_json(*args, input=None):
    r = run(["gh", *args], input=input)
    if r.returncode != 0:
        raise RuntimeError(f"gh {' '.join(args[:3])}: {(r.stderr or r.stdout).strip()[:300]}")
    return json.loads(r.stdout or "{}")


def status_field(owner, number):
    fields = gh_json("project", "field-list", str(number), "--owner", owner, "--format", "json").get("fields", [])
    return next((f for f in fields if f.get("name") == "Status"), None)


def board_rank(owner):
    projects = gh_json("project", "list", "--owner", owner, "--format", "json", "--limit", "50").get("projects", [])
    ranked = []
    for p in projects:
        if p.get("closed"):
            continue
        f = status_field(owner, p["number"]) or {}
        have = [o["name"] for o in f.get("options", [])]
        low = {h.lower() for h in have}
        match = [c for c in COLUMNS if c.lower() in low]
        ranked.append({"number": p["number"], "title": p.get("title"), "url": p.get("url"),
                       "cards": (p.get("items") or {}).get("totalCount", 0),
                       "matches": len(match), "missing": [c for c in COLUMNS if c not in match],
                       "extra": [h for h in have if h.lower() not in {c.lower() for c in COLUMNS}]})
    ranked.sort(key=lambda r: (-r["matches"], -r["cards"], -r["number"]))
    best = ranked[0] if ranked and ranked[0]["matches"] >= 4 else None
    return {"owner": owner, "boards": ranked, "recommend": best and best["number"]}


OPTIONS_Q = "query($id:ID!){node(id:$id){... on ProjectV2SingleSelectField{options{id name color description}}}}"
UPDATE_M = ("mutation($id:ID!,$opts:[ProjectV2SingleSelectFieldOptionInput!]!){updateProjectV2Field(input:"
            "{fieldId:$id,singleSelectOptions:$opts}){projectV2Field{... on ProjectV2SingleSelectField{options{id name}}}}}")
COLORS = {"Backlog": "GRAY", "Ready": "BLUE", "Building": "YELLOW", "QA": "ORANGE", "Review": "PURPLE",
          "Blocked": "RED", "Done": "GREEN"}


def gql(query, variables):
    return gh_json("api", "graphql", "--input", "-", input=json.dumps({"query": query, "variables": variables}))


def item_labels(it):
    raw = (it.get("labels") or []) + ((it.get("content") or {}).get("labels") or [])
    return {(x.get("name") if isinstance(x, dict) else str(x)).lower() for x in raw}


# Explicit cursors keep the recovery snapshot complete on boards of any size.
ITEMS_Q = '''query($id:ID!,$after:String){node(id:$id){... on ProjectV2{
items(first:100,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{
id updatedAt type status:fieldValueByName(name:"Status"){
... on ProjectV2ItemFieldSingleSelectValue{name optionId}}
content{__typename ... on Issue{id number repository{nameWithOwner}
labels(first:100){totalCount pageInfo{hasNextPage endCursor} nodes{name}}}}}}}}}'''
ITEM_Q = '''query($id:ID!){node(id:$id){... on ProjectV2Item{
id updatedAt type status:fieldValueByName(name:"Status"){
... on ProjectV2ItemFieldSingleSelectValue{name optionId}}}}}'''
LABELS_Q = '''query($id:ID!,$after:String){node(id:$id){... on Issue{
labels(first:100,after:$after){totalCount pageInfo{hasNextPage endCursor} nodes{name}}}}}'''


def node_query(query, variables):
    result = gql(query, variables)
    if not isinstance(result, dict) or result.get('errors'):
        raise RuntimeError('GitHub returned an incomplete GraphQL response')
    node = (result.get('data') or {}).get('node')
    if not isinstance(node, dict):
        raise RuntimeError('GitHub did not return the requested board, field or item')
    return node


def connection_page(connection, seen, expected=None):
    if not isinstance(connection, dict):
        raise RuntimeError('GitHub omitted a required page')
    total, page, nodes = connection.get('totalCount'), connection.get('pageInfo'), connection.get('nodes')
    if (type(total) is not int or total < 0 or not isinstance(nodes, list) or
            not isinstance(page, dict) or type(page.get('hasNextPage')) is not bool or
            (expected is not None and total != expected)):
        raise RuntimeError('GitHub returned an incomplete or changing page count')
    cursor = page.get('endCursor') if page['hasNextPage'] else None
    if page['hasNextPage'] and (not isinstance(cursor, str) or not cursor or cursor in seen or not nodes):
        raise RuntimeError('GitHub pagination did not advance')
    return nodes, total, cursor


def issue_labels(issue_id, first=None):
    labels, seen, total, cursor = [], set(), None, None
    while True:
        conn = first if first is not None else node_query(LABELS_Q, {'id': issue_id, 'after': cursor}).get('labels')
        first = None
        nodes, total, cursor = connection_page(conn, seen, total)
        for label in nodes:
            if not isinstance(label, dict) or not isinstance(label.get('name'), str):
                raise RuntimeError('GitHub omitted an issue label')
            labels.append(label['name'])
        if cursor is None:
            break
        seen.add(cursor)
    if len(labels) != total or len(set(labels)) != total:
        raise RuntimeError('GitHub returned incomplete or duplicate issue labels')
    return sorted(labels)


def item_state(node):
    if (not isinstance(node, dict) or not isinstance(node.get('id'), str) or
            not isinstance(node.get('updatedAt'), str) or 'status' not in node):
        raise RuntimeError('GitHub returned an incomplete board item')
    status = node['status']
    if status is not None and (not isinstance(status, dict) or not isinstance(status.get('name'), str)
                               or not isinstance(status.get('optionId'), str)):
        raise RuntimeError('GitHub omitted the item Status value')
    return {'id': node['id'], 'status': status and status['name'], 'updatedAt': node['updatedAt']}


def board_items(pid):
    items, seen, total, cursor = [], set(), None, None
    while True:
        conn = node_query(ITEMS_Q, {'id': pid, 'after': cursor}).get('items')
        nodes, total, cursor = connection_page(conn, seen, total)
        for node in nodes:
            item = item_state(node)
            content = node.get('content')
            types = {'ISSUE': 'Issue', 'PULL_REQUEST': 'PullRequest', 'DRAFT_ISSUE': 'DraftIssue', 'REDACTED': None}
            kind = node.get('type')
            if kind not in types or 'content' not in node or (
                    kind == 'REDACTED' and content is not None) or (
                    kind != 'REDACTED' and (not isinstance(content, dict) or content.get('__typename') != types[kind])):
                raise RuntimeError('GitHub omitted the board item type or content; cannot safely migrate its labels')
            if isinstance(content, dict) and content.get('__typename') == 'Issue':
                repo = (content.get('repository') or {}).get('nameWithOwner')
                if not content.get('id') or type(content.get('number')) is not int or not repo:
                    raise RuntimeError('GitHub omitted the issue identity')
                item['issue'] = {'id': content['id'], 'number': content['number'], 'repo': repo,
                                 'labels': issue_labels(content['id'], content.get('labels'))}
            items.append(item)
        if cursor is None:
            break
        seen.add(cursor)
    if len(items) != total or len({it['id'] for it in items}) != total:
        raise RuntimeError('GitHub returned incomplete or duplicate board items')
    return items


def field_options(fid):
    opts = node_query(OPTIONS_Q, {'id': fid}).get('options')
    if not isinstance(opts, list) or not opts or any(
            not isinstance(o, dict) or any(not isinstance(o.get(k), str) for k in ('id', 'name', 'color', 'description'))
            for o in opts):
        raise RuntimeError('GitHub returned incomplete Status options')
    if len({o['name'].lower() for o in opts}) != len(opts) or len({o['id'] for o in opts}) != len(opts):
        raise RuntimeError('GitHub returned ambiguous Status options')
    return opts


def option_values(opts):
    return [{k: o[k] for k in ('name', 'color', 'description')} for o in opts]


def recovery_digest(saved):
    payload = {k: v for k, v in saved.items() if k != 'checksum'}
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


def save_recovery(path, saved):
    saved['checksum'] = recovery_digest(saved)
    durable_json(path, saved)


def durable_json(path, data):
    """Commit and read back each checkpoint before allowing the next remote write."""
    parent = os.path.dirname(path)
    os.makedirs(parent, exist_ok=True)
    temp = path + '.tmp'
    with open(temp, 'w') as stream:
        json.dump(data, stream, indent=2)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(temp, path)
    if os.name != 'nt':
        fd = os.open(parent, os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    if load_json(path) != data:
        raise RuntimeError('Could not verify the saved upgrade recovery record')


@contextlib.contextmanager
def migration_lock(path):
    """OS-released lock: a crashed upgrade never leaves a stale lock blocking recovery."""
    directory = os.path.dirname(path)
    os.makedirs(directory, exist_ok=True)
    # Upgrades of existing installations need this before onboard reaches its ignore-file step.
    try:
        with open(os.path.join(directory, '.gitignore'), 'x') as ignore:
            ignore.write('*\n')
    except FileExistsError:
        pass
    with open(path + '.lock', 'a+b') as stream:
        try:
            if os.name == 'nt':
                import msvcrt
                stream.write(b'\0'); stream.flush(); stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise RuntimeError('Another upgrade is using this board recovery record') from exc
        try:
            yield
        finally:
            if os.name == 'nt':
                stream.seek(0)
                msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)


def board_migrate(owner, number, repo, qa_all=False, dry=False, prune_empty=False, root=None, config_path=None):
    """Save first, reconcile each write, resume an interrupted upgrade without re-snapshotting."""
    proj = gh_json('project', 'view', str(number), '--owner', owner, '--format', 'json')
    if not isinstance(proj, dict) or not isinstance(proj.get('id'), str) or not proj.get('url'):
        raise RuntimeError('GitHub omitted the project identity')
    pid = proj['id']
    path = os.path.join(root or os.getcwd(), '.claude', 'factory-board', 'migrations',
                        hashlib.sha256(pid.encode()).hexdigest()[:24] + '.json')
    binding = {'project': pid, 'owner': owner, 'number': number, 'repo': repo}
    if dry:
        return prepare_migration(binding, proj['url'], qa_all, prune_empty)['result']
    try:
        with migration_lock(path):
            saved = load_json(path)
            if os.path.exists(path) and not isinstance(saved, dict):
                raise RuntimeError('Recovery record is unreadable; restore it from backup before retrying')
            if os.path.exists(path) and saved.get('checksum') != recovery_digest(saved):
                raise RuntimeError('Recovery record is damaged; restore it from backup before retrying')
            if saved and not saved.get('complete'):
                if saved.get('version') != 1 or saved.get('binding') != binding:
                    raise RuntimeError('Recovery record does not match this board/repository')
            else:
                saved = prepare_migration(binding, proj['url'], qa_all, prune_empty)
                save_recovery(path, saved)  # no GitHub mutation has occurred
            saved['result']['recovery_file'] = path
            resume_migration(saved, path)
            if config_path:
                current = load_json(config_path)
                if not isinstance(current, dict):
                    raise RuntimeError('Config is unreadable; keeping the upgrade pending')
                configured = current.get('project') or {}
                if configured.get('owner') != owner or int(configured.get('number', 0)) != number:
                    raise RuntimeError('Board config changed during upgrade; keeping the recovery record')
                if current.pop('_qa_all', None) is not None:
                    durable_json(os.path.abspath(config_path), current)
            saved['complete'] = True
            save_recovery(path, saved)
            return saved['result']
    except (OSError, ValueError, KeyError, TypeError, RuntimeError) as exc:
        raise RuntimeError(f'{exc}. Upgrade incomplete; keep {path}, fix the error and re-run the same board-migrate command. '
                           'Do not run the board until recovery succeeds.') from exc


def prepare_migration(binding, url, qa_all, prune_empty):
    field = status_field(binding['owner'], binding['number'])
    if not field or not field.get('id'):
        raise RuntimeError('project has no Status field')
    opts = field_options(field['id'])
    items = board_items(binding['project'])
    names = {o['name'].lower(): o for o in opts}
    in_use = {it['status'] for it in items}
    if any(s and s.lower() not in names for s in in_use):
        raise RuntimeError('Board Status values changed while taking the snapshot')
    desired = []
    for c in COLUMNS:
        desired.append(option_values([names[c.lower()]])[0] if c.lower() in names else
                       {'name': c, 'color': COLORS[c], 'description': ''})
    desired += option_values([o for o in opts if o['name'].lower() not in {c.lower() for c in COLUMNS}
                              and o['name'].lower() != 'skipped' and (not prune_empty or o['name'] in in_use)])
    result = {'url': url, 'added_columns': [c for c in COLUMNS if c.lower() not in names],
              'labels_created': [], 'labels_mapped': 0, 'qa_labelled': 0,
              'skipped_moved': 0, 'skipped_removed': 'skipped' in names, 'restored': 0,
              'preserved_edits': [], 'removed_items': [], 'status_backup': None}
    for item in items:
        item['want'] = 'Done' if (item['status'] or '').lower() == 'skipped' else item['status']
        result['skipped_moved'] += int(item['want'] != item['status'])
        issue = item.get('issue')
        if not issue:
            if qa_all and item['status'] not in ('Done', 'Skipped'):
                raise RuntimeError('QA-only conversion needs an accessible issue for every active card')
            continue
        before = issue['labels']
        after = set(before)
        for label in before:
            if label.lower() in OLD_LABELS:
                after.discard(label)
                after.add(OLD_LABELS[label.lower()])
                result['labels_mapped'] += 1
        if qa_all and item['status'] not in ('Done', 'Skipped') and not {n.lower() for n in after} & set(LABELS):
            after.add('qa')
            result['qa_labelled'] += 1
        issue['want'] = sorted(after)
        if before != issue['want'] and issue['repo'].lower() != binding['repo'].lower():
            raise RuntimeError('Board has an issue from another repository needing label conversion; migrate it in its own repository first')
    labels = repository_labels(binding['repo'])
    result['labels_created'] = [n for n in LABELS if n not in {s.lower() for s in labels}]
    return {'version': 1, 'qa_all': qa_all, 'prune_empty': prune_empty, 'binding': binding, 'field': field['id'], 'options': opts, 'desired': desired,
            'items': items, 'result': result, 'options_started': False, 'options_done': False,
            'labels_done': [], 'statuses_done': [], 'complete': False}


def repository_labels(repo):
    # --slurp yields every page separately, so a capped CLI list cannot hide a label.
    pages = gh_json('api', f'repos/{repo}/labels?per_page=100', '--paginate', '--slurp')
    if not isinstance(pages, list) or not pages or any(not isinstance(p, list) for p in pages):
        raise RuntimeError('GitHub returned incomplete repository labels')
    labels = [label for page in pages for label in page]
    if any(not isinstance(l, dict) or not isinstance(l.get('name'), str) for l in labels):
        raise RuntimeError('GitHub omitted a repository label')
    return [l['name'] for l in labels]


def resume_migration(saved, path):
    repo, pid, fid = saved['binding']['repo'], saved['binding']['project'], saved['field']
    checkpoint = lambda: save_recovery(path, saved)
    # Reconcile first; a lost response never causes a blind create/edit replay.
    for name, (color, desc) in LABELS.items():
        if name not in {s.lower() for s in repository_labels(repo)}:
            run(['gh', 'label', 'create', name, '--repo', repo, '--color', color, '--description', desc])
            if name not in {s.lower() for s in repository_labels(repo)}:
                raise RuntimeError(f'Could not verify creation of label {name}')
    for item in saved['items']:
        issue = item.get('issue')
        if not issue or issue['labels'] == issue['want']:
            continue
        current = issue_labels(issue['id'])
        if item['id'] in saved['labels_done']:
            if current != issue['want']:
                raise RuntimeError('Issue labels changed after conversion; review the saved recovery record')
            continue
        if current == issue['want']:
            saved['labels_done'].append(item['id']); checkpoint(); continue
        if current != issue['labels']:
            raise RuntimeError('Issue labels changed during upgrade; preserving the edit and stopping')
        checkpoint()  # persist the original and desired labels before the mutation
        args = ['gh', 'issue', 'edit', str(issue['number']), '--repo', issue['repo']]
        added, removed = set(issue['want']) - set(current), set(current) - set(issue['want'])
        if added:
            args += ['--add-label', ','.join(sorted(added))]
        if removed:
            args += ['--remove-label', ','.join(sorted(removed))]
        run(args)
        if issue_labels(issue['id']) != issue['want']:
            raise RuntimeError('Could not verify issue label conversion')
        saved['labels_done'].append(item['id']); checkpoint()

    opts = field_options(fid)
    rewrite = option_values(saved['options']) != saved['desired']
    if not saved['options_done']:
        if saved['options_started'] and option_values(opts) == saved['desired']:
            saved['options_done'] = True; checkpoint()
        else:
            if opts != saved['options']:
                raise RuntimeError('Status options changed during upgrade; preserving the edit and stopping')
            now = board_items(pid)
            signature = lambda items: sorted((i['id'], i['status'], i['updatedAt']) for i in items)
            if signature(now) != signature(saved['items']):
                raise RuntimeError('Board cards changed before the Status rewrite; preserving edits and stopping')
            if rewrite:
                if not saved['result'].get('status_backup'):
                    # Keep the original manual backup alongside the resumable recovery record.
                    directory = os.path.join(os.path.dirname(os.path.dirname(path)), 'backup')
                    backup = os.path.join(directory, f"board-{saved['binding']['number']}-{dt.datetime.now().strftime('%Y%m%d-%H%M%S-%f')}.json")
                    durable_json(backup, {item['id']: item['status'] for item in saved['items']})
                    saved['result']['status_backup'] = backup
                saved['options_started'] = True; checkpoint()
                try:
                    gql(UPDATE_M, {'id': fid, 'opts': saved['desired']})
                except (RuntimeError, ValueError):
                    pass  # the server may have applied it; only read-back settles this
                opts = field_options(fid)
                if option_values(opts) != saved['desired']:
                    raise RuntimeError('Could not verify the Status options rewrite')
            saved['options_done'] = True; checkpoint()
    if option_values(opts) != saved['desired']:
        raise RuntimeError('Status options changed after the rewrite; recovery will not overwrite them')
    ids = {o['name'].lower(): o['id'] for o in opts}
    # One complete read also distinguishes removed cards from unavailable partial responses.
    now = {it['id']: it for it in board_items(pid)}
    for item in saved['items']:
        key, want = item['id'], item['want']
        if key in saved['statuses_done']:
            continue  # later user edits, including clearing Status, belong to the user
        if key not in now:
            saved['result']['removed_items'].append(key)
            saved['statuses_done'].append(key); checkpoint(); continue
        current = item_state(node_query(ITEM_Q, {'id': key}))
        if current['status'] == want or want is None:
            saved['statuses_done'].append(key); checkpoint(); continue
        if current['status'] is not None and not (current['status'] == item['status'] and (current['status'] or '').lower() == 'skipped'):
            saved['result']['preserved_edits'].append(key)
            saved['statuses_done'].append(key); checkpoint(); continue
        pending = saved.get('pending_status')
        if pending and pending['id'] == key and current != pending:
            raise RuntimeError('An unfinished status restore conflicts with a newer edit; review it before resuming')
        saved['pending_status'] = current; checkpoint()
        run(['gh', 'project', 'item-edit', '--id', key, '--project-id', pid, '--field-id', fid,
             '--single-select-option-id', ids[want.lower()]])
        if item_state(node_query(ITEM_Q, {'id': key}))['status'] != want:
            raise RuntimeError('Could not verify a restored task status')
        saved['result']['restored'] += 1
        saved['statuses_done'].append(key)
        saved.pop('pending_status', None); checkpoint()
    # The upgrade is not complete until labels and columns still read back correctly.
    if option_values(field_options(fid)) != saved['desired']:
        raise RuntimeError('Status options changed before upgrade completion')
    for item in saved['items']:
        issue = item.get('issue')
        if issue and issue['labels'] != issue['want'] and issue_labels(issue['id']) != issue['want']:
            raise RuntimeError('Issue labels changed before upgrade completion')

