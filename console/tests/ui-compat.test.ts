// The installed @nuxt/ui silently ignores newer-major syntax: blank labels, empty dialogs, empty selects.
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const vueFiles = (dir: string) => (readdirSync(dir, { recursive: true }) as string[]).filter(f => f.endsWith('.vue'))
const installed = new Set(vueFiles(join(root, 'node_modules/@nuxt/ui/dist/runtime/components')).map(f => `U${f.split('/').at(-1)!.slice(0, -4)}`))
const pages = vueFiles(join(root, 'app')).map(f => ({ f, src: readFileSync(join(root, 'app', f), 'utf8') }))
const offenders = (pattern: RegExp) => pages.filter(p => pattern.test(p.src)).map(p => p.f)
const template = (src: string) => src.slice(src.indexOf('<template>')).replace(/<!--[\s\S]*?-->/g, '')

describe('UI library compatibility', () => {
  test('every <U…> component exists in the installed version', () => {
    const missing = pages.flatMap(p => [...p.src.matchAll(/<(U[A-Z]\w*)/g)].map(m => m[1]!).filter(n => !installed.has(n)).map(n => `${p.f}: ${n}`))
    expect(missing).toEqual([])
  })

  test('no #body slot: modals take their content in the default slot', () => {
    expect(offenders(/<template #body>/)).toEqual([])
  })

  test('selects get :options, not :items', () => {
    expect(offenders(/<USelect\b[^>]*\s:items=/)).toEqual([])
  })
})

describe('console UI rules', () => {
  test('no em dashes in interface text', () => {
    expect(pages.filter(p => template(p.src).includes('—')).map(p => p.f)).toEqual([])
  })

  test('every internal link points at a page that exists', () => {
    const dead = pages.flatMap(p => [...p.src.matchAll(/\bto="`?(\/[^"`]*)`?"/g)].map(m => m[1]!)).filter((url) => {
      const parts = url.split('?')[0]!.replace(/\$\{[^}]+\}/g, 'x').split('/').filter(Boolean)
      let dirs = [join(root, 'app/pages')]
      for (const [i, part] of parts.entries()) {
        const last = i === parts.length - 1
        const names = dirs.flatMap(d => [part, ...readdirSync(d).filter(n => n.startsWith('['))].map(n => join(d, n)))
        if (last) return !names.some(n => existsSync(`${n.replace(/\.vue$/, '')}.vue`) || existsSync(join(n, 'index.vue')))
        dirs = names.filter(n => existsSync(n) && !n.endsWith('.vue'))
      }
      return false
    })
    expect(dead).toEqual([])
  })

  test('pages load lists through useApi, so failures never look empty', () => {
    expect(offenders(/await (useFetch|\$fetch)\(/).filter(f => f.startsWith('pages/') && f !== 'pages/index.vue')).toEqual([])
  })
})
