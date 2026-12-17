// FNFR-72: at least 80% of the lines of every domain module. Reads what `bun test tests --coverage` printed.
// The API routes run in the server's own process, so they are not in the table; the HTTP suites test them.
export const DOMAIN = [
  'workers/queue.ts', 'server/utils/run-queue.ts', // checkout
  'workers/budget.ts', 'workers/routines.ts',
  'server/utils/approver.ts', 'server/utils/decide-approval.ts', 'server/utils/acceptance.ts', 'server/utils/answer-ask.ts', // approvals
  'server/utils/access.ts', 'server/utils/start-card.ts', // policy: who may do what, and what may start
]
const LIMIT = 80

export function tooLow(table: string): string[] {
  return DOMAIN.flatMap((file) => {
    const row = table.split('\n').find((line) => line.split('|')[0]!.trim() === file)
    const lines = Number(row?.split('|')[2])
    return lines >= LIMIT ? [] : [`${file}: ${row ? `${lines}%` : 'not measured'}`]
  })
}

if (import.meta.main) {
  const low = tooLow(await Bun.file(process.argv[2]!).text())
  if (low.length) {
    console.error(`Under ${LIMIT}% line coverage:\n${low.join('\n')}`)
    process.exit(1)
  }
  console.log(`${DOMAIN.length} domain modules at ${LIMIT}% or more`)
}
