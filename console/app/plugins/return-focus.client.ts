// Nuxt UI 2 dialogs leave focus on <body> when they close, so keyboard users lose their place.
// Remember the last thing focused outside a dialog and go back to it once the dialog is gone.
const INSIDE = '#headlessui-portal-root, [role="dialog"]'

export default defineNuxtPlugin(() => {
  let last: HTMLElement | null = null
  document.addEventListener('focusin', (event) => {
    const el = event.target as HTMLElement
    if (!el.closest(INSIDE)) last = el
  })
  new MutationObserver((changes) => {
    const closed = changes.some(change => [...change.removedNodes].some(node =>
      node instanceof HTMLElement && (node.matches(INSIDE) || !!node.querySelector(INSIDE))))
    if (closed && document.activeElement === document.body && !document.querySelector('[role="dialog"]') && last?.isConnected) {
      last.focus({ preventScroll: true })
    }
  }).observe(document.body, { childList: true, subtree: true })
})
