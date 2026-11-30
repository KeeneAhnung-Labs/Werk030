#!/usr/bin/env bash
# Guard: AI-first artifact structure (AGENTS.md rule 17)
set -euo pipefail

STAGED=$(git diff --cached --name-only --diff-filter=ACM)

# Check 1: TypeScript functions have explicit return types
while IFS= read -r file; do
  [[ "$file" =~ \.ts$ ]] || continue
  [[ -f "$file" ]] || continue

  # Find exported functions without return type annotations
  if grep -n '^export function [^(]*([^)]*)[[:space:]]*{' "$file" | grep -v ': '; then
    echo "❌ AI-first violation: TypeScript function missing return type in $file"
    echo "   Add explicit return type: function name(...): ReturnType {"
    exit 1
  fi
done <<< "$STAGED"

# Check 2: Markdown heading hierarchy (no level jumps)
while IFS= read -r file; do
  [[ "$file" =~ \.md$ ]] || continue
  [[ -f "$file" ]] || continue

  python3 -c "
import sys, re
with open('$file') as f:
    text = f.read()
    headings = re.findall(r'^(#{1,6}) ', text, re.M)
    levels = [len(h) for h in headings]
    for i in range(len(levels)-1):
        if levels[i+1] > levels[i] + 1:
            print(f'❌ AI-first violation: Heading hierarchy skip in $file')
            print(f'   Level {levels[i]} → {levels[i+1]} at heading {i+2}')
            sys.exit(1)
" || exit 1
done <<< "$STAGED"

# Check 3: Code blocks in markdown are tagged with language
while IFS= read -r file; do
  [[ "$file" =~ \.md$ ]] || continue
  [[ -f "$file" ]] || continue
  [[ "$file" =~ node_modules|\.git ]] && continue

  if grep -n '^```$' "$file" | head -1; then
    echo "❌ AI-first violation: Untagged code block in $file (line above)"
    echo "   Use: \`\`\`bash or \`\`\`typescript or \`\`\`json"
    exit 1
  fi
done <<< "$STAGED"

exit 0
