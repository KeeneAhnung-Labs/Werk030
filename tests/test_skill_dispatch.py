#!/usr/bin/env python3
"""Real setup/launcher boundaries with fake external tools. No host or GitHub writes."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

KIT = Path(os.environ.get('FACTORY_TEST_PACK', Path(__file__).resolve().parents[1]))
NAMES = ['factory-board','factory-build','factory-qa','factory-review','factory-collect','visual','git-sync','ui-refine-loop','pr-security-review','factory-rules','factory-copy-review',
         'tdd','implement','codebase-design','code-review','diagnosing-bugs','verification-before-completion','testing-strategy']

class Dispatch(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name).resolve()
        self.root, self.home, self.bin = [self.base / name for name in ['repo','home','bin']]
        for path in [self.root,self.home,self.bin]: path.mkdir()
        self.env = dict(os.environ, PATH=str(self.bin) + os.pathsep + os.environ['PATH'],
                        FACTORY_SKILLS_HOME=str(self.home), FACTORY_GITHUB_RETRY_DELAY='0',
                        FACTORY_GITHUB_HALT_FILE=str(self.base / 'halt.json'), CALL_LOG=str(self.base / 'calls.jsonl'))
        subprocess.run(['git','init','-q',str(self.root)], check=True)
        self.config = self.base / 'config.json'
        self.config.write_text('{"max_workers":1,"verify_commands":["git diff --check"],"usage_fallback":"codex"}')
        self.tool('gh', '''import json,os,sys
args=sys.argv[1:]
with open(os.environ['CALL_LOG'],'a') as f:f.write(json.dumps({'tool':'gh','args':args})+'\\n')
if args[:2]==['issue','view']:
    fields=args[args.index('--json')+1] if '--json' in args else ''
    if fields=='state': print('OPEN')
    elif fields=='labels': print('{"labels":[]}')
    else: print(json.dumps({'number':int(args[2]),'title':'fixture','body':os.environ.get('ISSUE_BODY','')}))
else: sys.exit('unexpected GitHub mutation/read: '+str(args))
''')
        self.tool('codex', '''import json,os,re,sys
from pathlib import Path
args=sys.argv[1:];prompt=sys.stdin.read()
with open(os.environ['CALL_LOG'],'a') as f:f.write(json.dumps({'tool':'codex','prompt':prompt})+'\\n')
output=Path(args[args.index('--output-last-message')+1])
if 'Grade complexity' in prompt:
    if os.environ.get('REMOVE_AFTER_GRADE'):Path(os.environ['REMOVE_AFTER_GRADE']).unlink()
    result={'complexity':'low'}
else:
    card=json.loads(re.search(r'^Card: (.+)$',prompt,re.M).group(1))
    lane=re.search(r'Run super-(build|qa|review)',prompt).group(1)
    result={'status':'advanced','column':{'build':'QA','qa':'Review','review':'Done'}[lane], 'detail':'fixture','prUrl':None,'branch':None,'priorFindings':None}
output.write_text(json.dumps(result))
''')
        self.tool('claude', "import json,os\nwith open(os.environ['CALL_LOG'],'a') as f:f.write(json.dumps({'tool':'claude'})+'\\n')\n")
        self.tool('npx', "import json,os,sys\nwith open(os.environ['CALL_LOG'],'a') as f:f.write(json.dumps({'tool':'npx','args':sys.argv[1:]})+'\\n')\n")
        self.state = self.root / '.claude/factory-board'
        (self.state / 'inflight').mkdir(parents=True)
        (self.state / 'inflight/99').write_text('PID=99999\nLANE=review\n')
        (self.state / 'approval.json').write_text('{"human":"existing"}')
        (self.root / '.claude/worktrees/preserved').mkdir(parents=True)
        (self.root / '.claude/worktrees/preserved/user.txt').write_text('existing work')

    def tool(self,name,source):
        compile(source, name, 'exec')
        path=self.bin/name;path.write_text('#!/usr/bin/env python3\n'+source);path.chmod(0o755)

    def full(self,host='codex'):
        for name in NAMES:
            for surface in ['.agents/skills'] if host=='codex' else ['.claude/skills']:
                path=self.root/surface/name/'SKILL.md';path.parent.mkdir(parents=True,exist_ok=True);path.write_text('fixture skill instructions')

    def calls(self):
        path=self.base/'calls.jsonl'
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def invoke(self,script,*args):
        return subprocess.run(['bash',str(KIT/'scripts'/script),*args],cwd=self.root,env=self.env,text=True,capture_output=True)

    def preserved(self):
        self.assertEqual((self.state/'inflight/99').read_text(),'PID=99999\nLANE=review\n')
        self.assertEqual((self.state/'approval.json').read_text(),'{"human":"existing"}')
        self.assertEqual((self.root/'.claude/worktrees/preserved/user.txt').read_text(),'existing work')
        self.assertFalse((self.state/'codex-wave.pid').exists())

    def test_standalone_missing_skills_creates_no_log_or_worktree(self):
        subprocess.run(['git','-C',str(self.root),'-c','user.name=Fixture','-c','user.email=fixture@example.com','commit','--allow-empty','-qm','fixture'],check=True)
        directory=self.root/'.claude/bin';directory.mkdir()
        for name in ['factory-github-read.py','factory-skills-ready.py']:
            shutil.copy2(KIT/'scripts'/name,directory/name)
        self.env.update(REPO_DIR=str(self.root),BASE_BRANCH=subprocess.check_output(['git','-C',str(self.root),'branch','--show-current'],text=True).strip())
        result=subprocess.run(['bash',str(KIT/'skills/factory-build/scripts/factory-build-dispatch.sh'),'1'],cwd=self.root,env=self.env,text=True,capture_output=True)
        self.assertEqual(result.returncode,10,result.stderr)
        self.assertFalse((self.root/'.planning/factory-build-logs').exists())
        self.assertFalse((self.root/'.claude/worktrees/issue-1').exists())
        self.assertTrue(all(c['tool']=='gh' and c['args'][:2]==['issue','view'] for c in self.calls()))
        self.preserved()

    def test_setup_fix_reports_missing_even_after_successful_installer(self):
        (self.root/'skills-lock.json').write_text('{"mattpocock/skills":true}')
        for command,extra in [('check',[]),('fix',['--no-helpers']),('fix',[])]:
            result=subprocess.run([sys.executable,str(KIT/'scripts/factory-setup.py'),command,'--root',str(self.root),'--pack',str(KIT),'--home',str(self.home),*extra],env=self.env,text=True,capture_output=True)
            self.assertEqual(result.returncode,1,result.stderr)
            output=json.loads(result.stdout)
            self.assertFalse(output['helper_skills']);self.assertFalse(output['green'])
            self.assertTrue(any(e['status']=='missing' for e in output['helper_readiness']['entries']))
            self.assertNotIn("Matt Pocock's coding skills added",output.get('fixed',[]))
        npx=[c['args'] for c in self.calls() if c['tool']=='npx']
        # One `fix` without --no-helpers: Matt Pocock's pack, then the optional security-audit.
        self.assertEqual(len(npx),2,npx)
        self.assertIn('mattpocock/skills',npx[0])
        self.assertEqual(npx[1][npx[1].index('add'):],['add','cloudflare/security-audit-skill','--skill','security-audit','-a','claude-code','-y'])

    def test_setup_security_audit_is_optional_and_lock_detected(self):
        self.full('claude')
        (self.root/'skills-lock.json').write_text('{"mattpocock/skills":true,"cloudflare/security-audit-skill":true}')
        for command,extra in [('check',[]),('fix',[])]:
            result=subprocess.run([sys.executable,str(KIT/'scripts/factory-setup.py'),command,'--root',str(self.root),'--pack',str(KIT),'--home',str(self.home),*extra],env=self.env,text=True,capture_output=True)
            output=json.loads(result.stdout)
            self.assertTrue(output['security_audit'],result.stdout)
            entry=next(e for e in output['helper_readiness']['entries'] if e['name']=='security-audit')
            self.assertEqual(entry['requirement'],'optional')
        self.assertEqual([c for c in self.calls() if c['tool']=='npx'],[])

if __name__=='__main__':unittest.main()
