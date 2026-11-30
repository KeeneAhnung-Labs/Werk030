// Extend @nuxt/ui v2 color types to include our semantic colors
declare module '@nuxt/ui/dist/runtime/types/badge' {
  export type BadgeColor =
    | 'white' | 'gray' | 'black'
    | 'primary' | 'success' | 'warning' | 'error' | 'neutral'
    | 'red' | 'orange' | 'amber' | 'yellow' | 'lime' | 'green' | 'emerald' | 'teal' | 'cyan' | 'sky' | 'blue' | 'indigo' | 'violet' | 'purple' | 'fuchsia' | 'pink' | 'rose'
}

declare module '@nuxt/ui/dist/runtime/types/button' {
  export type ButtonColor =
    | 'white' | 'gray' | 'black'
    | 'primary' | 'success' | 'warning' | 'error' | 'neutral'
    | 'red' | 'orange' | 'amber' | 'yellow' | 'lime' | 'green' | 'emerald' | 'teal' | 'cyan' | 'sky' | 'blue' | 'indigo' | 'violet' | 'purple' | 'fuchsia' | 'pink' | 'rose'
}
