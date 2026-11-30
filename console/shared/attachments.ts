// Markdown files attached to Business and Marketing requests. One rule set for the form and the API.
export const MAX_FILES = 3
/** All files together: a GitHub issue body holds 65 536 characters, and the form fields need room too. */
export const MAX_CHARS = 50_000

export interface Attachment { name: string; content: string }

const NAME = /^[^\\/<>\r\n]{1,100}\.(md|markdown)$/i

/** Why the files cannot be sent (es-419, shown to Business and Marketing), or null. */
export function attachmentError(files: Attachment[]): string | null {
  if (files.length > MAX_FILES) return `Adjunta como máximo ${MAX_FILES} archivos.`
  for (const file of files) {
    if (!NAME.test(file.name)) return `«${file.name}» no es un archivo .md válido.`
    if (!file.content.trim()) return `«${file.name}» está vacío.`
    if (file.content.includes('\0')) return `«${file.name}» no es un archivo de texto.`
  }
  if (files.reduce((n, f) => n + f.content.length, 0) > MAX_CHARS) return 'Los archivos superan los 50 000 caracteres en total.'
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
  return ['**Archivos adjuntos:**', ...blocks].join('\n\n')
}
