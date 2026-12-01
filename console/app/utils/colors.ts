/**
 * Map semantic color names to Tailwind colors accepted by @nuxt/ui v2
 *
 * @nuxt/ui v2 accepts any Tailwind color at runtime, but TypeScript types
 * are restrictive. This utility maps our semantic names to known Tailwind colors.
 */

type SemanticColor = 'success' | 'warning' | 'error' | 'neutral' | 'primary'
type TailwindColor = 'green' | 'yellow' | 'red' | 'gray' | 'blue' | 'white' | 'black'

const colorMap: Record<SemanticColor, TailwindColor> = {
  success: 'green',
  warning: 'yellow',
  error: 'red',
  neutral: 'gray',
  primary: 'blue',
}

/**
 * Convert a semantic color to its Tailwind equivalent
 * Passthrough for colors that are already Tailwind colors
 */
export function toTailwindColor(color: SemanticColor | TailwindColor | string): TailwindColor | string {
  if (color in colorMap) {
    return colorMap[color as SemanticColor]
  }
  return color
}
