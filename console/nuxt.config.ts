export default defineNuxtConfig({
  compatibilityDate: '2024-11-01',
  future: { compatibilityVersion: 4 },
  modules: ['@nuxt/ui', 'nuxt-nats'],
  // status colors bound dynamically (:color="STATUS_COLOR[...]") need safelisting
  ui: { safelistColors: ['primary', 'success', 'warning', 'error'] },
  nats: {
    servers: [process.env.NATS_URL ?? 'nats://localhost:4222'],
  },
  runtimeConfig: {
    // Server-only: ZITADEL + DB
    databaseUrl: process.env.DATABASE_URL || '',
    zitadelIssuer: process.env.ZITADEL_ISSUER || '',
    zitadelClientId: process.env.ZITADEL_CLIENT_ID || '',
    zitadelClientSecret: process.env.ZITADEL_CLIENT_SECRET || '',  // empty = PKCE (public client)
    sessionSecret: process.env.SESSION_SECRET || '',
    // Public: nothing sensitive
    public: {
      appName: 'Werk030', // override with NUXT_PUBLIC_APP_NAME
    },
  },
  nitro: {
    // websocket: without it the upgrade for /_ws/runs is refused
    experimental: { wasm: false, websocket: true },
    routeRules: {
      '/**': {
        headers: {
          'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data: https:; connect-src 'self' ws: wss:; frame-src 'self' http://localhost:8080;",
        },
      },
    },
  },
})
