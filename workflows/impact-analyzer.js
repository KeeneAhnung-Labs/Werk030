export const meta = {
  name: 'impact-analyzer',
  description: 'Map what depends on a file or module, then assess the API, data, security and testing impact of changing it',
  whenToUse: 'Before a risky change: "use a workflow to analyze the impact of changing console/server/utils/org.ts". Args: { file, change? }.',
  phases: [
    { title: 'Map', detail: 'importers, indirect dependents and covering tests' },
    { title: 'Analyze', detail: 'one agent per impact dimension' },
  ],
}

// Ported from the upstream factory's impact-analyzer (never merged there) and rewritten to the
// Workflow API: JSON Schema objects, log(), null-safe agent results.
const input = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch { return { file: args } } })() : (args || {})
const target = input.file || input.path
if (!target) throw new Error('impact-analyzer needs args { file, change? }')
const change = input.change ? `The planned change: ${input.change}` : 'No specific change was given; assess a change to its public surface.'

const list = { type: 'array', items: { type: 'string' } }
const DEPS = {
  type: 'object',
  properties: { direct: list, indirect: list, tests: list },
  required: ['direct', 'indirect', 'tests'],
}
const IMPACT = {
  type: 'object',
  properties: {
    risk: { type: 'string', enum: ['none', 'low', 'medium', 'high'] },
    affected: { ...list, description: 'file paths or identifiers that would be affected' },
    findings: list,
    actions: { ...list, description: 'what to do before or with the change' },
  },
  required: ['risk', 'affected', 'findings', 'actions'],
}

const DIMENSIONS = [
  { key: 'api', ask: 'Which exported functions, routes or types would change, which callers break, and what is the migration path?' },
  { key: 'data', ask: 'Which tables, schemas or stored formats are touched, are migrations needed, and is there a consistency risk?' },
  { key: 'security', ask: 'Does it sit on an auth, tenant-isolation or signing path? Could the change widen access or leak data?' },
  { key: 'testing', ask: 'Which tests cover it and its dependents, where are the gaps, and which new tests does the change need?' },
]

const deps = await agent(
  `Find what depends on ${target}: the files that import it directly, dependents two or three levels further out, and the tests that exercise it. Use real paths from the repo.`,
  { label: 'map', phase: 'Map', schema: DEPS },
)
if (!deps) throw new Error(`could not map dependents of ${target}`)
log(`${deps.direct.length} direct and ${deps.indirect.length} indirect dependents, ${deps.tests.length} tests`)

const results = await parallel(DIMENSIONS.map(d => () =>
  agent(
    `Assess the ${d.key} impact of changing ${target}. ${change}
${d.ask}
Dependents: ${JSON.stringify(deps)}
Read the code before answering; report risk none if there is no ${d.key} impact.`,
    { label: `impact:${d.key}`, phase: 'Analyze', schema: IMPACT },
  ),
))

const impacts = Object.fromEntries(DIMENSIONS.map((d, i) => [d.key, results[i]]))
const order = ['none', 'low', 'medium', 'high']
const risk = results.filter(Boolean).reduce((top, r) => (order.indexOf(r.risk) > order.indexOf(top) ? r.risk : top), 'none')
const missing = DIMENSIONS.filter((d, i) => !results[i]).map(d => d.key)
if (missing.length) log(`no result for: ${missing.join(', ')}`)
log(`Overall risk: ${risk}`)
return { file: target, dependencies: deps, impacts, risk, missing }
