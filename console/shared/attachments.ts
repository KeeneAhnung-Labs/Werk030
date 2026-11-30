// Markdown files attached to Business and Marketing requests. One rule set for the form and the API.
export const MAX_FILES = 3
/** All files together: a GitHub issue body holds 65 536 characters, and the form fields need room too. */
export const MAX_CHARS = 50_000

export interface Attachment { name: string; content: string }

const NAME = /^[^\\/<>\r\n]{1,100}\.(md|markdown)$/i

/** Why the files cannot be sent (shown in the request form), or null. */
export function attachmentError(files: Attachment[]): string | null {
  if (files.length > MAX_FILES) return `Attach at most ${MAX_FILES} files.`
  for (const file of files) {
    if (!NAME.test(file.name)) return `"${file.name}" is not a valid .md file.`
    if (!file.content.trim()) return `"${file.name}" is empty.`
    if (file.content.includes('\0')) return `"${file.name}" is not a text file.`
  }
  if (files.reduce((n, f) => n + f.content.length, 0) > MAX_CHARS) return 'The files exceed 50,000 characters in total.'
  return null
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Issue section for the files. Each one is fenced, so it cannot mention people or change the issue's structure. */
export function attachmentsMarkdown(files: Attachment[]): string | null {
  if (!files.length) return null
  const blocks = files.map(({ name, content }) => {
    // the fence must be longer than any run of backticks inside the file
    const fence = '`'.repeat(Math.max(3, ...(content.match(/`+/g) ?? []).map(run => run.length + 1)))
    return `<details>\n<summary>${escapeHtml(name)}</summary>\n\n${fence}markdown\n${content}\n${fence}\n\n</details>`
  })
  return ['**Attached files:**', ...blocks].join('\n\n')
}
