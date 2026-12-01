#!/usr/bin/env bash
# Offline: bug-finder, test-generator and impact-analyzer run against a stubbed Workflow API.
set -euo pipefail
cd "$(dirname "$0")/../workflows"
node - <<'JS'
const fs = require('fs')
const AsyncFunction = (async () => {}).constructor
const pipeline = async (items, ...stages) => Promise.all(items.map(async (item, i) => {
  let r = await stages[0](item, item, i)
  for (const s of stages.slice(1)) { if (r === null) return null; r = await s(r, item, i) }
  return r
}))
const parallel = async thunks => Promise.all(thunks.map(t => t().catch(() => null)))
const run = (file, args, agent) => {
  const src = fs.readFileSync(file, 'utf8').replace(/^export const meta/m, 'const meta')
  for (const s of src.matchAll(/schema: (\w+)/g)) if (!/^[A-Z]+$/.test(s[1])) throw Error(`${file}: schema ${s[1]} is not a constant`)
  return new AsyncFunction('args', 'agent', 'pipeline', 'parallel', 'log', src)(args, agent, pipeline, parallel, () => {})
}
const ok = (cond, msg) => { if (!cond) throw Error(msg) }
const f = (file, line, severity, title) => ({ file, line, severity, title, evidence: 'x', fix_suggestion: 'y' })

;(async () => {
  // bug-finder: refuted findings drop, downgrades apply, one line keeps its worst finding, a dead scan is tolerated.
  const bugs = await run('bug-finder.js', '{"path":"src"}', async (prompt, o) => {
    if (o.schema.required.includes('verdict')) {
      if (prompt.includes('a.ts:1')) return { verdict: 'false_positive', reasoning: 'guarded' }
      if (prompt.includes('b.ts:2')) return { verdict: 'lower_severity', reasoning: 'rare', corrected_severity: 'medium' }
      return { verdict: 'confirmed', reasoning: 'real' }
    }
    ok(prompt.includes('Review src'), 'target path must reach the scan prompt')
    if (o.label === 'scan:security') return { findings: [f('a.ts', 1, 'critical', 'sqli'), f('c.ts', 3, 'high', 'idor')] }
    if (o.label === 'scan:logic') return { findings: [f('b.ts', 2, 'high', 'race'), f('c.ts', 3, 'low', 'naming')] }
    if (o.label === 'scan:quality') return null
    return { findings: [] }
  })
  ok(!bugs.findings.some(x => x.file === 'a.ts'), 'false positive must be dropped')
  ok(bugs.findings.find(x => x.file === 'b.ts').severity === 'medium', 'lower_severity must downgrade')
  const c = bugs.findings.filter(x => x.file === 'c.ts')
  ok(c.length === 1 && c[0].severity === 'high' && c[0].verified, 'same line keeps the verified high finding')
  ok(bugs.findings[0].severity === 'high' && bugs.summary.total === 2, 'sorted, deduped summary')

  // test-generator: max caps the work, a dead generator drops out.
  const tests = await run('test-generator.js', { path: 'lib', max: 2 }, async (prompt, o) => {
    if (o.label === 'analyze') return { modules: ['m1', 'm2', 'm3'].map(p => ({ path: p, exports: [], test_file: `${p}.test`, test_command: 't' })) }
    if (o.label === 'gen:m2') return null
    if (o.label.startsWith('gen:')) return { test_file: 'm1.test', passed: true, covers: ['a'] }
    return { ok: true, issues: [] }
  })
  ok(tests.summary.modules_found === 3 && tests.summary.written === 1 && tests.summary.review_ok === 1, 'test-generator summary')

  // impact-analyzer: needs a file, takes the worst risk, names dimensions with no result.
  await run('impact-analyzer.js', {}, async () => ({})).then(() => ok(false, 'must throw without file'), e => ok(/needs args/.test(e.message), e.message))
  const impact = await run('impact-analyzer.js', 'src/org.ts', async (prompt, o) => {
    if (o.label === 'map') return { direct: ['a'], indirect: [], tests: ['t'] }
    if (o.label === 'impact:data') return null
    return { risk: o.label === 'impact:security' ? 'high' : 'low', affected: [], findings: [], actions: [] }
  })
  ok(impact.file === 'src/org.ts' && impact.risk === 'high' && impact.missing.join() === 'data', 'impact-analyzer result')
  console.log('PASS: workflow ports (bug-finder, test-generator, impact-analyzer)')
})().catch(e => { console.error(e); process.exit(1) })
JS
