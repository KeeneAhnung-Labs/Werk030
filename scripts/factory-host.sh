#!/usr/bin/env bash
# shim: delegates to factory host (which agent host runs this shell: claude, codex or opencode)
_d="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# installed layout keeps factory next to the shims; the factory repo builds it under factory-cli/
for _factory_cli in "${FACTORY_CLI:-}" "$_d/factory" "$_d/../factory-cli/target/release/factory"; do [ -x "$_factory_cli" ] && break; done
[ -x "$_factory_cli" ] || _factory_cli=factory
exec "$_factory_cli" host "$@"
