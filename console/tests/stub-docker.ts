// A stand-in `docker` on PATH: records what it got, runs `extra` in the container's workdir
// and prints a claude result. `kill` writes the container's name to a marker file.
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export function stubDocker(dir: string, { extra = '', isError = false } = {}) {
  const result = JSON.stringify({ type: 'result', is_error: isError, result: 'all good, ping @someone', total_cost_usd: 0.25, usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 } })
  writeFileSync(join(dir, 'docker'), `#!/bin/sh
if [ "$1" = kill ]; then echo "$2" >> '${dir}/killed'; exit 0; fi
case "$1" in logs) echo ready; exit 0;; network|create|start|rm) exit 0;; esac
printf '%s\\n' "$@" > '${dir}/args'
while [ "$1" != "-w" ]; do shift; done
cd "$2"; pwd > '${dir}/cwd'; ls > '${dir}/files'
${extra}
echo '${result}'
exit ${isError ? 1 : 0}
`)
  chmodSync(join(dir, 'docker'), 0o755)
}
