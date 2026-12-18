#!/usr/bin/env python3
"""The Codex and OpenCode lane backends: their command lines, and how OpenCode finds the lane result.

Offline: loads the backend from scripts/factory-lane.sh (the embedded copy must match it) and
runs nothing. OpenCode's --format json events are not documented, so the result is the last
JSON object with a "status" key in the run's text; these cases pin that contract.
"""
import ast
import json
from pathlib import Path

KIT = Path(__file__).resolve().parent.parent
RESULT = {'status': 'advanced', 'column': 'QA', 'detail': 'built', 'prUrl': None, 'branch': 'issue-1-x',
          'priorFindings': None}


def source(path):
    return (KIT / path).read_text().split("<<'PY'\n", 1)[1].rsplit('\nPY', 1)[0]


def backend():
    text = source('scripts/factory-lane.sh')
    assert text == source('factory-cli/src/cmd/impl/lane.sh'), 'fallback lane runner drifted from the embedded one'
    nodes = [node for node in ast.parse(text).body
             if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in {'last_lane_json', 'OpenCode', 'Codex'}
             or isinstance(node, ast.Import)]
    namespace = {}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), 'lane', 'exec'), namespace)
    return namespace['OpenCode'](), namespace['last_lane_json'], namespace['Codex']()


def main():
    opencode, last, codex = backend()

    # 0. Codex: an open network unless the board names hosts, then Codex's proxy enforces the list.
    lane = {'root': '/r', 'git_dir': '/r/.git', 'common_dir': '/r/.git', 'model': None, 'prompt': 'p',
            'schema_path': '/t/s.json', 'output': '/t/o.json'}
    assert 'features.network_proxy=true' not in codex.command(lane)[0]
    limited = codex.command({**lane, 'network_domains': ['**.github.com', 'registry.npmjs.org']})[0]
    assert 'features.network_proxy=true' in limited and limited[-1] == '-', limited
    assert ('permissions.factory-board-lane.network.domains='
            '{"**.github.com"="allow", "registry.npmjs.org"="allow"}') in limited, limited

    # 1. Command: headless JSON run with auto-approval, model when given, prompt as the message.
    run = {'model': 'anthropic/claude-sonnet-5-5', 'prompt': 'Run factory-build for issue #1'}
    command, stdin = opencode.command(run)
    assert command[:2] == ['opencode', 'run'] and '--auto' in command, command
    assert command[command.index('--format') + 1] == 'json', command
    assert command[command.index('--model') + 1] == run['model'] and command[-1] == run['prompt'], command
    assert stdin is None and opencode.capture_stdout and opencode.LADDERS is None
    assert '--model' not in opencode.command({'model': None, 'prompt': 'p'})[0]

    # 2. JSON event lines: the answer is in a text part; earlier text, tool output and the
    #    events' own "status" fields are ignored in favour of the last lane-shaped object.
    events = [{'type': 'step_start', 'status': 'running'},
              {'type': 'text', 'part': {'text': 'Plan: {"status": "draft"} then build'}},
              {'type': 'tool', 'part': {'state': {'output': '{"status": "ok"}'}}},
              {'type': 'text', 'part': {'text': 'Done.\n```json\n' + json.dumps(RESULT) + '\n```'}},
              {'type': 'step_finish', 'status': 'completed'}]
    stdout = '\n'.join(json.dumps(event) for event in events)
    assert json.loads(last(stdout)) == RESULT, last(stdout)

    # 3. Plain (non-JSON) output still works: the last lane-shaped object wins.
    assert json.loads(last('thinking...\n' + json.dumps(RESULT) + '\nbye')) == RESULT

    # 4. No lane result anywhere is an error, which the runner reports as a failed lane.
    for empty in ('', 'no json here', json.dumps({'type': 'text', 'part': {'text': 'nothing'}})):
        try:
            last(empty)
        except ValueError:
            continue
        raise AssertionError(f'expected ValueError for {empty!r}')
    print('PASS: test_opencode_lane.py (command, JSON events, plain output, missing result)')


if __name__ == '__main__':
    main()
