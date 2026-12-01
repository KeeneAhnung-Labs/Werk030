export const meta = {
  name: 'test-generator',
  description: 'Find untested modules under a path, write and run tests for each in parallel, then review their quality',
  whenToUse: 'Raising coverage on a directory: "use a workflow to generate tests for console/server/utils". Args: { path, max? }.',
  phases: [
    { title: 'Analyze', detail: 'list modules that lack tests' },
    { title: 'Generate', detail: 'one agent per module writes a test file and runs it' },
    { title: 'Review', detail: 'a reviewer checks each new test file' },
  ],
}

// Ported from the upstream factory's test-generator (never merged there) and rewritten to the
// Workflow API. Unlike the original, agents write and run the tests instead of returning text.
const input = typeof args === 'string' ? (() => { try { return JSON.parse(args) } catch { return { path: args } } })() : (args || {})
const target = input.path || '.'
const max = input.max || 10

const MODULES = {
  type: 'object',
  properties: {
    modules: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          exports: { type: 'array', items: { type: 'string' } },
          test_file: { type: 'string', description: 'where its new test file goes, following the repo convention' },
          test_command: { type: 'string', description: 'command that runs only that test file' },
        },
        required: ['path', 'exports', 'test_file', 'test_command'],
      },
    },
  },
  required: ['modules'],
}
const GENERATED = {
  type: 'object',
  properties: {
    test_file: { type: 'string' },
    passed: { type: 'boolean' },
    covers: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string', description: 'why a test fails, if any; a failing test that exposes a real bug is kept' },
  },
  required: ['test_file', 'passed', 'covers'],
}
const REVIEW = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    issues: { type: 'array', items: { type: 'string' } },
  },
  required: ['ok', 'issues'],
}

const found = await agent(
  `List the modules under ${target} that have no tests or clearly thin ones.
For each, give its main exports, the test file path that follows this repo's existing test layout and framework, and the command that runs just that file.
Skip generated code, vendored code and pure type files.`,
  { label: 'analyze', phase: 'Analyze', schema: MODULES },
)
const modules = found?.modules || []
if (modules.length > max) log(`${modules.length} modules lack tests; covering the first ${max} (pass max to raise it)`)
const work = modules.slice(0, max)
log(`Generating tests for ${work.length} modules`)

const results = await pipeline(
  work,
  m => agent(
    `Write tests for ${m.path} (exports: ${m.exports.join(', ') || 'see file'}) in ${m.test_file}.
Follow the framework and helpers the repo's existing tests use. Cover normal use, edge cases (empty, null, boundaries) and error paths.
Touch no file but ${m.test_file}. Run: ${m.test_command}
Fix tests that fail because the test is wrong. If one fails because the code is wrong, keep it and say so in notes.`,
    { label: `gen:${m.path}`, phase: 'Generate', schema: GENERATED },
  ),
  (gen, m) => gen && agent(
    `Review the test file ${gen.test_file} for ${m.path}. Does it test behavior rather than implementation details, cover edge and error cases, and have clear names?
List concrete issues only.`,
    { label: `review:${m.path}`, phase: 'Review', schema: REVIEW },
  ).then(review => ({ module: m.path, ...gen, review })),
)

const tests = results.filter(Boolean)
const summary = {
  modules_found: modules.length,
  written: tests.length,
  passing: tests.filter(t => t.passed).length,
  review_ok: tests.filter(t => t.review?.ok).length,
}
log(`${summary.written} test files written, ${summary.passing} passing, ${summary.review_ok} passed review`)
return { target, tests, summary }
