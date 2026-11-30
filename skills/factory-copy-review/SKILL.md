---
name: factory-copy-review
description: SoulTech UI copy review — es-419 correctness and TenantConfig compliance. factory-qa loads it on PRs that touch *.vue files, i18n files, or copy. Use when user says "factory-copy-review", "check copy", or "review UI text".
---

# factory-copy-review

Review UI text in a PR for es-419 correctness and SoulTech copy rules.

## When to run

Load this skill when the diff touches any of:
- `*.vue` files with user-visible strings
- i18n / locale files (`*.json`, `*.yaml` under `locales/`, `i18n/`, `lang/`)
- Marketing copy files

## Checklist

For every user-visible string in the diff:

| Check | Rule |
|---|---|
| **es-419** | Is the Spanish Latin American, not Castilian? Watch: `vosotros`, `ordenador`, `coche` → these are Spain-Spanish and must be replaced. |
| **No market text in code** | No hardcoded `"Bolivia"`, `"Bs"`, `"Bs."`, `"tú"` (informal address), prices, country-specific city names. |
| **TenantConfig source** | Any string that varies by market (currency symbol, country name, company name) must come from `TenantConfig`, not from a string literal or i18n key with a hardcoded value. |
| **`St*` prefix** | Shared UI components that render copy are named `St<Name>`. |
| **No `Co-Authored-By`** | Commit messages in this PR contain no `Co-Authored-By` trailer. |

## Output format

```
## Copy review

### ✅ Passes
- <rule>: <evidence>

### ⚠ Warnings (possible issues)
- <rule>: <evidence> — verify before merge

### ❌ Failures (blocking)
- <rule>: <file>:<line> — <what is wrong>
```

A ❌ finding is a blocking QA finding. Report it as a Gap in factory-qa's output.
