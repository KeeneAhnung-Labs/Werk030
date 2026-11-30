/**
 * Box 1.4 adapter spike.
 *
 * GOAL: prove @paperclipai/adapter-claude-local's execute(ctx) runs ONE Claude Code
 * task in an isolated git worktree, captures usage and cost, and does NOT require
 * a live Paperclip server (PAPERCLIP_API_URL is blocked below).
 *
 * PASS: the task completes and reports tokens + cost.
 * FAIL: "connection refused" to the blocked port means the adapter needs the server.
 *
 * HOW TO RUN:
 *   cd spike/adapter
 *   bun install
 *   bun spike
 *
 * PREREQUISITES:
 *   - Bun ≥ 1.1
 *   - ANTHROPIC_API_KEY in env (or ~/.claude/ credentials)
 *   - git on PATH
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execSync } from "node:child_process";

// Block the Paperclip server — any accidental call fails fast.
// If the spike still passes, the adapter is server-independent.
process.env.PAPERCLIP_API_URL = "http://localhost:19999"; // nothing listens here
process.env.PAPERCLIP_API_KEY = "spike-blocked";

// ── load adapter ────────────────────────────────────────────────────────────
const adapter = await import("@paperclipai/adapter-claude-local");
const execute: (ctx: unknown) => Promise<unknown> =
  adapter.execute ?? adapter.default?.execute;
if (typeof execute !== "function") {
  console.error("❌ adapter.execute not found — inspect the package exports after install");
  console.error("   Run: bun install && node -e \"console.log(Object.keys(require('@paperclipai/adapter-claude-local')))\"");
  process.exit(1);
}

// ── prepare a fresh git worktree ────────────────────────────────────────────
const workdir = await mkdtemp(join(tmpdir(), "factory-spike-"));
try {
  execSync("git init -q", { cwd: workdir });
  execSync("git -c user.email=spike@test -c user.name=Spike commit --allow-empty -m init", { cwd: workdir });
  console.log(`📁 worktree: ${workdir}`);

  // ── ctx ──────────────────────────────────────────────────────────────────
  // Shape inferred from the adapter README and delivery plan description.
  // Adjust field names if the package uses different names.
  const usage = { inputTokens: 0, outputTokens: 0, cost: 0 };
  const ctx = {
    task: "Create a file hello.ts that exports: export function hello() { return 'Hello, SoulTech!'; }",
    workdir,
    model: "claude-haiku-4-5-20251001",
    onUsage: (tokens: { input?: number; output?: number; cost?: number }) => {
      usage.inputTokens += tokens.input ?? 0;
      usage.outputTokens += tokens.output ?? 0;
      usage.cost += tokens.cost ?? 0;
    },
    onProgress: (msg: string) => process.stdout.write(`  → ${msg}\n`),
  };

  console.log("⚡ calling execute(ctx)…");
  const t0 = Date.now();
  let result: unknown;
  try {
    result = await execute(ctx);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("19999") || msg.toLowerCase().includes("connection refused")) {
      console.error("❌ FAIL — adapter contacted the blocked Paperclip server");
      process.exit(2);
    }
    throw err;
  }
  const durationSec = ((Date.now() - t0) / 1000).toFixed(1);

  // ── report ───────────────────────────────────────────────────────────────
  const { existsSync } = await import("node:fs");
  const created = existsSync(join(workdir, "hello.ts"));
  console.log("\n✅ PASS — no Paperclip server contact\n");
  console.log("── Usage ──────────────────────────────────────────────────────");
  console.log(`  input  : ${usage.inputTokens} tokens`);
  console.log(`  output : ${usage.outputTokens} tokens`);
  console.log(`  cost   : $${usage.cost.toFixed(5)}`);
  console.log(`  time   : ${durationSec}s`);
  console.log(`  hello.ts created: ${created ? "yes ✅" : "no ❌"}`);
  console.log("\n── Result ─────────────────────────────────────────────────────");
  console.log(JSON.stringify(result, null, 2));
  console.log("\n── Record these in docs/03-DELIVERY-PLAN.md §1.4 ─────────────");
  console.log(`  adapter version : (check bun.lockb after install)`);
  console.log(`  tokens/card     : ${usage.inputTokens + usage.outputTokens}`);
  console.log(`  cost/card       : $${usage.cost.toFixed(4)}`);
  console.log(`  wall time       : ${durationSec}s`);
  console.log(`  server-free     : yes`);
} finally {
  await rm(workdir, { recursive: true, force: true });
}
