import type { Config } from 'tailwindcss'
import colors from 'tailwindcss/colors'
import plugin from 'tailwindcss/plugin'

// Tokens from DESIGN.md. @nuxt/ui 2 defines none of these, so without this they paint nothing.
const token = (name: string) => `rgb(var(--${name}) / <alpha-value>)`
const vars = (v: Record<string, string>) => Object.fromEntries(Object.entries(v).map(([k, rgb]) => [`--${k}`, rgb]))

// @nuxt/ui paints shade 500 (light) and 400 (dark). Moving 500 down the scale keeps text at 4.5:1 or better.
type Shade = 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950
const deepen = (c: Record<Shade, string>, at500: Shade, at600: Shade) =>
  ({ ...c, 500: c[at500], 600: c[at600], 700: c[at600] })

const status = (name: string, c: Record<Shade, string>) => ({ ...deepen(c, 700, 800), DEFAULT: token(name) })

export default <Partial<Config>>{
  theme: {
    extend: {
      colors: {
        ...Object.fromEntries(
          ['background', 'foreground', 'card', 'muted', 'muted-foreground', 'accent', 'border'].map(n => [n, token(n)]),
        ),
        cobalt: deepen(colors.blue, 600, 700),
        success: status('success', colors.green),
        warning: status('warning', colors.amber),
        error: status('error', colors.red),
      },
      // `text-muted` is secondary text, `bg-muted` is a faint surface
      textColor: { muted: token('muted-foreground') },
    },
  },
  plugins: [plugin(({ addComponents }) => addComponents({
    // a wide table scrolls sideways on a phone; its actions column stays on screen
    // clipped to the padding box, or the cell paints over the line between rows
    '.pin-actions tr > :last-child': { position: 'sticky', right: '0', backgroundColor: 'rgb(var(--card))', backgroundClip: 'padding-box' },
  })), plugin(({ addBase }) => addBase({
    ':root': vars({ 'background': '250 250 250', 'foreground': '23 23 23', 'card': '255 255 255', 'muted': '245 245 245', 'muted-foreground': '82 82 82', 'accent': '240 240 240', 'border': '229 229 229', 'success': '21 128 61', 'warning': '180 83 9', 'error': '185 28 28' }),
    // attribute selector: Tailwind drops base rules for a class it never sees in the source
    'html[class~="dark"]': vars({ 'background': '10 10 10', 'foreground': '250 250 250', 'card': '23 23 23', 'muted': '38 38 38', 'muted-foreground': '163 163 163', 'accent': '38 38 38', 'border': '46 46 46', 'success': '74 222 128', 'warning': '251 191 36', 'error': '248 113 113' }),
    'body': { backgroundColor: 'rgb(var(--background))', color: 'rgb(var(--foreground))' },
    '@media (prefers-reduced-motion: reduce)': {
      '*, ::before, ::after': { 'animation': 'none !important', 'transition-duration': '0.01ms !important' },
    },
    // touch screens and phone widths: 44px tap targets. :where() lets layout utilities still win
    '@media (pointer: coarse), (max-width: 767px)': {
      ':where(button, select, input:not([type="checkbox"], [type="radio"]), a[href])': { 'min-height': '44px' },
      ':where(a[href])': { 'min-width': '44px', 'display': 'inline-flex', 'align-items': 'center' },
      // a button can be only an icon here, so it needs the width as much as the height
      ':where(button)': { 'min-width': '44px' },
    },
  }))],
}
