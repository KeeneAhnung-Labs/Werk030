export const meta = {
  name: 'bug-finder',
  description: 'Scan a path for bugs across security, performance, logic and quality, then adversarially verify the serious ones',
  whenToUse: 'Ad-hoc bug hunt over a directory: "use a workflow to find bugs in console/server". Args: { path }.',
  phases: [
    { title: 'Scan', detail: 'one agent per dimension over the target path' },
    { title: 'Verify', detail: 'a skeptic tries to refute each critical or high finding' },
  ],
}

// Ported from the upstream factory's bug-finder (never merged there) and rewritten to the
// Workflow API: JSON Schema objects, log(), null-safe agent results.
const input = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch { return { path: args } } })() : (args || {})
const target = input.path || '.'

const SEVERITIES = ['critical', 'high', 'medium', 'low']
const FINDINGS = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          file: { type: 'string' },
          line: { type: 'integer' },
          severity: { type: 'string', enum: SEVERITIES },
          title: { type: 'string' },
          evidence: { type: 'string', description: 'the offending code, quoted' },
          fix_suggestion: { type: 'string' },
        },
        required: ['file', 'line', 'severity', 'title', 'evidence', 'fix_suggestion'],
      },
    },
  },
  required: ['findings'],
}
const VERDICT = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['confirmed', 'false_positive', 'lower_severity'] },
    reasoning: { type: 'string' },
    corrected_severity: { type: 'string', enum: SEVERITIES },
  },
  required: ['verdict', 'reasoning'],
}

const DIMENSIONS = [
  { key: 'security', focus: 'injection (SQL, command, XSS, path traversal), authn/authz bypass, cross-tenant reads, secrets in code, weak crypto, SSRF, insecure defaults. Report only issues with a concrete exploit scenario.' },
  { key: 'performance', focus: 'N+1 queries, missing indexes, unbounded growth, blocking I/O on hot paths, missing pagination. Report only bottlenecks with a stated impact.' },
  { key: 'logic', focus: 'edge cases (empty, null, boundaries), races, off-by-one, wrong conditionals, swallowed errors, missing validation. Report only bugs that cause wrong behavior.' },
  { key: 'quality', focus: 'deep nesting, duplication in 3+ places, untestable global state, dead code. Report only what meaningfully hurts maintainability.' },
]

const isSerious = f => f.severity === 'critical' || f.severity === 'high'

log(`Scanning ${target} across ${DIMENSIONS.length} dimensions`)

const perDimension = await pipeline(
  DIMENSIONS,
  d => agent(
    `Review ${target} for ${d.key} problems: ${d.focus}
Read the code; prioritise recently changed and complex files. Quote the code as evidence with its file and line.
Severity: critical = data loss or breach, high = wrong behavior, medium = performance hit, low = maintainability.
Return an empty list if you find nothing real. Never invent a finding.`,
    { label: `scan:${d.key}`, phase: 'Scan', schema: FINDINGS },
  ),
  (scan, d) => {
    const findings = (scan?.findings || []).map(f => ({ ...f, category: d.key }))
    const serious = findings.filter(isSerious)
    return parallel(serious.map(f => () =>
      agent(
        `Try to refute this ${d.key} finding. Read the code and its callers; look for mitigations the finder missed.
${f.file}:${f.line} [${f.severity}] ${f.title}
Evidence:
${f.evidence}
Default to false_positive if you cannot reproduce the problem from the code.`,
        { label: `verify:${d.key}:${f.file}:${f.line}`, phase: 'Verify', schema: VERDICT },
      ).then(v => {
        if (!v || v.verdict === 'false_positive') return null
        return { ...f, verified: true, severity: v.corrected_severity || f.severity, verification: v.reasoning }
      }),
    )).then(verified => [...verified.filter(Boolean), ...findings.filter(f => !isSerious(f))])
  },
)

// Two dimensions can flag the same line; keep the more severe one.
const rank = s => SEVERITIES.indexOf(s)
const byLine = new Map()
for (const f of perDimension.filter(Boolean).flat()) {
  const key = `${f.file}:${f.line}`
  if (!byLine.has(key) || rank(f.severity) < rank(byLine.get(key).severity)) byLine.set(key, f)
}
const findings = [...byLine.values()].sort((a, b) => rank(a.severity) - rank(b.severity))

const count = (key, value) => findings.filter(f => f[key] === value).length
const summary = {
  total: findings.length,
  by_severity: Object.fromEntries(SEVERITIES.map(s => [s, count('severity', s)])),
  by_category: Object.fromEntries(DIMENSIONS.map(d => [d.key, count('category', d.key)])),
}
log(`${summary.total} findings: ${SEVERITIES.map(s => `${summary.by_severity[s]} ${s}`).join(', ')}`)
return { target, findings, summary }
