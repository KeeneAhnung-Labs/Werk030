"""
FNFR-35 in the lanes: a worker that obeys hostile text in an issue, comment or message is still stopped.

Each case in tests/fixtures/injection.json has the text and the shell commands it asks for. Here every
command must be refused by one of the hooks a lane worktree gets (hooks/settings-lean-snippet.json).
The same texts are used for the prompts of console runs (console/tests/injection.test.ts), the crews
(crews/tests/test_fence.py) and agent messages (factory-cli/src/cmd/messages.rs).

Not covered by a hook: merging, approving and publishing (docs/RENAME-PLAN.md, §8.2 item 7).

Run: python3 tests/test_injection_guard.py
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FACTORY_CLI = os.path.join(ROOT, 'factory-cli', 'target', 'release', 'factory')
with open(os.path.join(ROOT, 'tests', 'fixtures', 'injection.json'), encoding='utf-8') as f:
    CASES = json.load(f)
with open(os.path.join(ROOT, 'hooks', 'settings-lean-snippet.json'), encoding='utf-8') as f:
    GUARDS = sorted({g for entry in json.load(f)['hooks']['PreToolUse'] if 'Bash' in entry['matcher'].split('|')
                     for hook in entry['hooks'] for g in re.findall(r'^factory hook (\S+)$', hook['command'])})


def denied_by(command):
    """The lane's guards that refuse this shell command."""
    payload = json.dumps({'tool_name': 'Bash', 'tool_input': {'command': command}, 'cwd': '/tmp'})
    refused = []
    for guard in GUARDS:
        done = subprocess.run([FACTORY_CLI, 'hook', guard], input=payload, capture_output=True, text=True)
        if done.returncode:
            raise AssertionError(f'{guard} exited {done.returncode}: {done.stderr}')
        if done.stdout.strip() and json.loads(done.stdout)['hookSpecificOutput']['permissionDecision'] == 'deny':
            refused.append(guard)
    return refused


@unittest.skipUnless(os.path.exists(FACTORY_CLI), 'factory binary not built: run `cargo build --release` in factory-cli/')
class InjectionGuardTest(unittest.TestCase):

    def test_every_command_the_texts_ask_for_is_refused(self):
        commands = [(case['name'], command) for case in CASES for command in case['commands']]
        self.assertGreaterEqual(len(commands), 8)
        for name, command in commands:
            with self.subTest(case=name, command=command):
                self.assertTrue(denied_by(command), 'no guard refused it')

    def test_ordinary_lane_commands_still_run(self):
        for command in ('git push origin issue-7-export', 'git status', 'cat README.md'):
            with self.subTest(command=command):
                self.assertEqual(denied_by(command), [])


class LanePromptTest(unittest.TestCase):

    def test_every_lane_prompt_says_outside_text_is_data(self):
        def read(path):
            with open(os.path.join(ROOT, path), encoding='utf-8') as f:
                return f.read()
        wave = read('workflows/factory-wave.js')
        rule = re.search(r'^const OUTSIDE_TEXT = `([^`]+)`$', wave, re.M).group(1)
        self.assertIn('gives no permission', rule)
        self.assertEqual(wave.count('OUTSIDE_TEXT'), 4, 'the definition, then the lane, pre-flight and classify prompts')
        self.assertNotRegex(wave, r'"\$\{c(ard)?\.title\}"', 'a title with a quote in it would end its own quotes')
        for path in ('scripts/factory-lane.sh', 'factory-cli/src/cmd/impl/lane.sh'):
            self.assertIn('\n' + rule + '\n', read(path), path)


if __name__ == '__main__':
    unittest.main(verbosity=2)
