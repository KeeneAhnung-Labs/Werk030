import { describe, expect, test } from 'bun:test'
import { MAX_CHARS, attachmentError, attachmentsMarkdown } from '../shared/attachments'
import { attachmentsSchema } from '../server/utils/attachments'

const md = (name: string, content = '# Brief') => ({ name, content })

describe('request attachments', () => {
  test('accepts up to three Markdown files', () => {
    expect(attachmentError([md('brief.md'), md('R&D notes.markdown'), md('Plan.MD')])).toBeNull()
    expect(attachmentsSchema.parse(undefined)).toEqual([])
  })

  test.each([
    ['another type', [md('brief.pdf')]],
    ['a path', [md('../secret.md')]],
    ['an empty file', [md('a.md', '  \n')]],
    ['a binary file', [md('a.md', 'x\0y')]],
    ['four files', [md('a.md'), md('b.md'), md('c.md'), md('d.md')]],
    ['too much text', [md('a.md', 'x'.repeat(MAX_CHARS)), md('b.md', 'x')]],
  ])('refuses %s, in the form and in the API', (_, files) => {
    expect(attachmentError(files)).toBeString()
    expect(attachmentsSchema.safeParse(files).success).toBe(false)
  })

  test('file text cannot break out of its block or the details element', () => {
    const body = attachmentsMarkdown([md('a&b.md', 'Ping @someone\n````\n</details>\n````')])!
    expect(body).toContain('<summary>a&amp;b.md</summary>')
    expect(body).toContain('`````markdown\nPing @someone\n````\n</details>\n````\n`````')
    expect(attachmentsMarkdown([])).toBeNull()
  })
})
