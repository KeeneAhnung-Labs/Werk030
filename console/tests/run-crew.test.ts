// The worker signs, crews/auth.py verifies: the two canonical forms must be the same bytes (FNFR-34)
import { test, expect } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { signCrewTask } from '../workers/crew'

const CREWS = join(import.meta.dir, '../../crews')

test('crews accepts a signature over accented text, emoji, quotes and newlines', () => {
  const task = { description: 'Prüfen – "café" 😀\nnaïve\t  end', locale: 'de', org_name: 'Ünit' }
  const ts = Math.floor(Date.now() / 1000)
  const payload = { run_id: 'r1', timestamp: ts, signature: signCrewTask('s3cret', ts, 'r1', 'factory.crew.spec', task), task }
  const check = 'import json,sys; sys.path.insert(0, sys.argv[1]); from auth import verify_message; print(verify_message("factory.crew.spec", json.load(sys.stdin), "s3cret"))'
  expect(execFileSync('python3', ['-I', '-c', check, CREWS], { input: JSON.stringify(payload) }).toString().trim()).toBe('True')
})
