---
id: 2026-11-30-external-research
type: research-notes
title: "External research for the Werk030 architecture discovery"
created: 2026-11-30
status: raw notes — input to the discovery docs, not decisions
---

# External research notes (30 Nov 2026)

> Facts read from primary sources this day, with the URL. **UNVERIFIED** marks anything not
> confirmed from a primary page. These notes feed the architecture discovery; they decide nothing.
> Re-check anything before quoting it in a decision.

## 1 · Driving coding agents headlessly

| Agent | Headless surface | Notes |
|---|---|---|
| Claude Code | `claude -p`, `--output-format json/stream-json`, `--json-schema`, `--resume`; Agent SDK (TS, Python) | `--bare` skips repo hooks, plugins, MCP, CLAUDE.md. **Without `--bare`, `-p` runs the repo's `.claude/settings.json` hooks and `.mcp.json` servers with no trust dialog**, so untrusted repos need `--bare` or isolation. https://code.claude.com/docs/en/headless |
| Claude Code permissions | modes `default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`; `--permission-prompt-tool` (MCP) | PreToolUse hook: exit 2 blocks. A hook that times out does **not** block unless `onFailure: "block"`. https://code.claude.com/docs/en/hooks |
| Claude Code sandbox | off by default; Seatbelt (macOS), bubblewrap (Linux) | Covers **only Bash/PowerShell/Monitor** and children. Read/Edit/Write, WebFetch, MCP, hooks run outside it. Reads are broad by default (incl. `~/.ssh`). Env vars inherited. Runtime: `@anthropic-ai/sandbox-runtime`. https://code.claude.com/docs/en/sandboxing |
| OpenCode | HTTP server with OpenAPI 3.1 (`/docs/openapi.json`), session prompt/interrupt/event APIs; pairing-code auth | Permission rules `{action, resource, effect}` allow/deny/ask, last match wins; defaults are permissive. `opencode run` and SDK: UNVERIFIED. https://opencode.ai/docs/server/ · https://opencode.ai/docs/permissions/ |
| OMP | Most likely **oh-my-pi** (`can1357/oh-my-pi`, MIT, fork of Pi): `omp -p`, `--mode rpc` (NDJSON stdio), TS SDK, `omp acp` | Identification is ours; confirm with the brief's author. https://github.com/can1357/oh-my-pi |
| Paperclip `claude_local` | runs `claude --print` stream-json | **`dangerouslySkipPermissions` defaults to true**; `engine` defaults to ACP. Adapter export API not documented (UNVERIFIED). https://docs.paperclip.ing/adapters/claude-local |
| ACP (Agent Client Protocol) | stdio JSON-RPC between client and agent | Agents page lists 50+ agents incl. Claude (via adapter), Codex (adapter), Gemini CLI, OpenCode, OpenHands, Goose, Pi. Spec semantics (permissions, streaming) UNVERIFIED. https://agentclientprotocol.com/overview/agents |
| MCP | spec **2026-07-28**, stateless; OAuth 2.1 resource server, RFC 9728/8707, PKCE, audience validation, no token passthrough | Security page lists confused deputy, token passthrough, SSRF, session hijack, local server compromise. Does **not** cover tool poisoning. https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization |
| A2A | v1.0, Linux Foundation, Apache 2.0 | https://a2a-protocol.org/latest/ |

## 2 · Durable workflow engines

| Engine | Licence | Self-host | Human-in-the-loop |
|---|---|---|---|
| Temporal | MIT | server + DB (deps not verified) | Signals/Updates (pages not read) |
| Restate | **BSL 1.1** (no third-party hosted service; Apache 2.0 after 4 y) | single Rust binary | suspend on external events; awakeables UNVERIFIED |
| DBOS Transact | MIT (TS repo) | **Postgres only**, a library | `recv(suspend=True)` waits without resources; exactly-once sends |
| Hatchet | MIT | Postgres | UNVERIFIED |
| Inngest | server SSPL (delayed Apache 2.0) | — | `waitForEvent` |
| NATS JetStream | Apache 2.0 | — | none: streams, consumers, ack/redelivery, KV, object store; `Nats-Msg-Id` dedup window **2 min default**; at-least-once. **No workflow state machine, timers, signals or versioning** |

## 3 · Execution isolation

| Tech | Boundary | macOS | Notes |
|---|---|---|---|
| Rootless Docker/Podman | namespaces + seccomp, shared kernel | via Linux VM | primary pages not fetched (UNVERIFIED) |
| gVisor | user-space kernel (Sentry) | no | higher syscall overhead, compatibility gaps. https://gvisor.dev/docs/ |
| Kata | VM per pod | no | Apache 2.0 |
| Firecracker | KVM microVM + jailer | no (Linux KVM) | init ≤ 125 ms, ≤ 5 MiB VMM overhead (spec). Egress policy is yours to build |
| Apple Containerization | VM per container | **yes**, Apple silicon, macOS 26 | Apache 2.0; "sub-second" start claimed |
| bubblewrap | unprivileged namespaces | no | "not a complete sandbox"; caller defines policy |
| nsjail | namespaces + seccomp-bpf + cgroups | no | Apache 2.0 |
| Landlock | self-applied LSM | no | FS + TCP ports; **no domain filtering** |
| srt (sandbox-runtime) | Seatbelt / bubblewrap + proxy | yes | beta; network default-deny through allowlisting proxy; blocks loopback/metadata IPs after DNS |

Pattern seen in practice (srt): no direct network, all egress through an allowlisting proxy, block
private and metadata ranges after DNS resolution. **Git worktrees are not a boundary.**

## 4 · Policy engines

- **OPA/Rego**: CNCF graduated; Go library, HTTP server, WASM (`opa build -t wasm`, no `http.send`). General ABAC over JSON.
- **Cedar**: CNCF **Sandbox** (Oct 2025); Rust implementation. Bindings UNVERIFIED.
- **OpenFGA**: Zanzibar-style ReBAC; a service with a datastore, not embedded.

## 5 · GitHub

- Installation tokens: **1 h** lifetime; can be narrowed at creation to `repositories` / `repository_ids` (≤ 500) and a subset of `permissions`. New token format `ghs_APPID_JWT` rolling out. https://docs.github.com/en/rest/apps/apps
- Webhooks: `X-Hub-Signature-256` = HMAC-SHA256 of the raw body; constant-time compare.
- Free plan: rulesets/protected branches for **public repos only** per the pricing page (re-check).
- Secondary limits: 100 concurrent, 900 REST points/min, 80 content-creating requests/min, 500/h.

## 6 · Supply chain and audit

- SLSA v1.1 (v1.2 is current, not read): L2 = hosted build signs provenance; L3 = hardened, signing secret unreachable from build steps.
- Sigstore cosign keyless: OIDC → Fulcio short-lived cert → Rekor entry; trust root via TUF.
- GitHub artifact attestations: `actions/attest@v4`, needs `id-token: write`, `attestations: write`.
- OpenSSF Scorecard: 18 checks (Branch-Protection, Pinned-Dependencies, Token-Permissions, Dangerous-Workflow, …).
- Syft: SBOMs in CycloneDX and SPDX.
- Tamper-evident log: **Tessera** (Go, Apache 2.0, tile-based, witnessing). A hash-chained Postgres table needs external anchoring, because the DB owner can rewrite the whole chain.

## 7 · Identity and secrets

- SPIFFE: `spiffe://trust-domain/workload`, short-lived X.509/JWT SVIDs via the Workload API.
- OpenBao: MPL-2.0, dynamic secrets with leases. Vault: BSL 1.1. Infisical: MIT except `ee/`.

## 8 · Threat framing

- OWASP LLM Top 10 (2025): LLM01 Prompt Injection … LLM06 Excessive Agency … LLM10 Unbounded Consumption. https://genai.owasp.org/llm-top-10/
- OWASP Top 10 for Agentic Applications (9 Dec 2025): titles from secondary sources only (ASI01 Agent Goal Hijack … ASI10 Rogue Agents); verify against the official PDF.
- "Lethal trifecta": private data + untrusted content + external communication. https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/

## 9 · Comparable systems

- OpenHands: MIT; SDK, Agent Server (REST), automation server; ACP agent.
- GitHub Copilot coding agent: proprietary; one branch/PR per task; Actions sessions stop at 59 min; firewall allowlist.
- OpenAI Symphony: Apache 2.0 spec + Elixir reference; polls a Linear board, isolated runs; "trusted environments" preview.
- AI-SDLC framework: Apache 2.0, `v1alpha1`, operator decision gates, DSSE attestations.
- Devin, Factory.ai: commercial; first-party docs not read.
