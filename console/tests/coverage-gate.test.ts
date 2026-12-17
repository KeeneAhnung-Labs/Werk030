import { expect, test } from 'bun:test'
import { DOMAIN, tooLow } from './coverage-gate'

test('a module under the limit or missing from the table fails, the rest passes', () => {
  const table = DOMAIN.map((file) => ` ${file} | 100.00 | 80.00 | `)
  expect(tooLow(table.join('\n'))).toEqual([])
  expect(tooLow([` ${DOMAIN[0]} | 100.00 | 79.99 | 1-2`, ...table.slice(2)].join('\n'))).toEqual([`${DOMAIN[0]}: 79.99%`, `${DOMAIN[1]}: not measured`])
})
