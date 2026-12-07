#!/usr/bin/env bash
# Run a command, keep its exit code, and repeat the tail of its output as a workflow annotation.
# Annotations are readable through the checks API without a token, which job logs are not.
# Usage: annotate.sh <title> <command> [args...]
set -uo pipefail
title=$1; shift
out=$("$@" 2>&1); rc=$?
printf '%s\n' "$out"
tail=$(printf '%s\n' "$out" | tail -n 60 | awk 'BEGIN{ORS="%0A"} {gsub(/%/,"%25"); gsub(/\r/,"%0D"); print}')
echo "::notice title=${title} (exit ${rc})::${tail}"
exit "$rc"
