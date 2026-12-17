// @nuxt/ui 2 theme. Character and rationale: ../DESIGN.md. Finish: 1px borders, no shadows on the page plane.
// gray-500 placeholders keep 4.5:1 on white; the library default (gray-400) does not.
const placeholder = 'placeholder-gray-500 dark:placeholder-gray-400'
const flatField = { color: { white: { outline: 'shadow-none' } }, variant: { outline: 'shadow-none' } }

export default defineAppConfig({
  ui: {
    primary: 'cobalt',
    gray: 'neutral',
    card: {
      background: 'bg-card dark:bg-card',
      ring: 'ring-1 ring-border dark:ring-border',
      divide: 'divide-y divide-border dark:divide-border',
      rounded: 'rounded-xl',
      shadow: 'shadow-none',
      header: { padding: 'px-4 py-3 sm:px-4 sm:py-3' },
      body: { padding: 'px-4 py-4 sm:p-4' },
      footer: { padding: 'px-4 py-3 sm:px-4 sm:py-3' },
    },
    button: {
      color: { white: { solid: 'shadow-none' }, gray: { solid: 'shadow-none' } },
      variant: { solid: 'shadow-none' },
    },
    input: { ...flatField, placeholder },
    // A select shows its placeholder as text, so it needs the colour itself
    select: { ...flatField, placeholder: 'text-gray-500 dark:text-gray-400' },
    textarea: { ...flatField, placeholder },
    modal: { rounded: 'rounded-xl' },
  },
})
