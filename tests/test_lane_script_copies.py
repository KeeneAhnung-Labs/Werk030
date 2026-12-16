#!/usr/bin/env python3
"""One source for the lane scripts (RENAME-PLAN 8.3.1): the copies inside the `factory` binary match scripts/.

approval, status and collect-state exist twice because the script's last lines hand over to the binary:
above those lines both copies must be the same. (lane.sh is checked in test_opencode_lane.py.)
The binary's skills-ready must find the files it loads, so --hydrate works from it too. Offline: `gh` is a stub.
"""
import os
from pathlib import Path
import re
import subprocess
import tempfile

KIT = Path(__file__).resolve().parent.parent
FACTORY = KIT / 'factory-cli/target/release/factory'


def above_main(path):
    parts = re.split(r'''\nif __name__ == ["']__main__["']:\n''', (KIT / path).read_text())
    assert len(parts) == 2, f'{path}: expected one __main__ block'
    return parts[0]


def main():
    for embedded, script in (('approval', 'approval'), ('status', 'status'), ('collect_state', 'collect-state')):
        assert above_main(f'factory-cli/src/cmd/impl/{embedded}.py') == above_main(f'scripts/factory-{script}.py'), \
            f'scripts/factory-{script}.py drifted from the copy in the factory binary'

    assert FACTORY.exists(), 'build factory first: cd factory-cli && cargo build --release'
    with tempfile.TemporaryDirectory() as tmp:
        gh = Path(tmp, 'gh')
        gh.write_text('#!/bin/sh\necho "reached gh" >&2\nexit 1\n')
        gh.chmod(0o755)
        (Path(tmp) / 'empty').mkdir()  # an empty TMPDIR: files left by an earlier command must not help
        env = {**os.environ, 'PATH': f'{tmp}:{os.environ["PATH"]}', 'TMPDIR': f'{tmp}/empty'}
        run = subprocess.run([str(FACTORY), 'skills-ready', '--root', tmp, '--home', tmp, '--host', 'codex',
                              '--cards', '-', '--hydrate'],
                             input='[{"number": 12, "status": "Ready"}]', text=True, capture_output=True, env=env)
        output = run.stdout + run.stderr
        assert 'No such file' not in output and "can't open file" not in output and 'Traceback' not in output, output
    print('ok: the lane scripts have one source')


if __name__ == '__main__':
    main()
