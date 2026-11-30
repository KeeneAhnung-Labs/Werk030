#!/usr/bin/env bash
# shim: delegates to stf merge-gate (box 0.4)
_d="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# installed layout keeps stf next to the shims; the factory repo builds it under stf/
for _stf in "${STF:-}" "$_d/stf" "$_d/../stf/target/release/stf"; do [ -x "$_stf" ] && break; done
[ -x "$_stf" ] || _stf=stf
exec "$_stf" merge-gate "$@"
