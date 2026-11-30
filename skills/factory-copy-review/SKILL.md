---
name: factory-copy-review
description: UI copy review for an adopted product — checks user-visible text against the org's locale, market settings and brand voice, and that no market text is hardcoded. Run it on any PR or diff that touches *.vue files with user-visible strings, i18n/locale files, or marketing copy, even when nobody asks for a copy check. Use when the user says "factory-copy-review", "check copy", "review UI text", "review the wording", or asks whether strings are hardcoded or match the locale.
---

# factory-copy-review

Review user-visible text in a PR against the product's locale, market settings and brand voice.

## Before you start

Read the copy rules for this product:

1. `docs/ADOPTER-CONTEXT.md` in the repo: locale, market notes, brand voice, form of address,
   words to avoid.
2. The org's settings in the factory, when the PR comes from a factory run: `locale` (the language
   agents write content in) and the market settings.

If neither names a locale, review in the language the existing UI copy already uses and say so in
one line. The factory's own console is English only; this skill reviews the adopter's product copy.

## When to run

Load this skill when the diff touches any of:
- `*.vue` files with user-visible strings
- i18n / locale files (`*.json`, `*.yaml` under `locales/`, `i18n/`, `lang/`)
- Marketing copy files

## Checklist

For every user-visible string in the diff:

| Check | Rule |
|---|---|
| **Locale** | The text is correct for the product's locale, including regional variant (e.g. `es-419` vs `es-ES`, `en-US` vs `en-GB`): spelling, vocabulary, date and number formats. |
| **Brand voice** | Register, form of address and tone match the adopter context. |
| **No market text in code** | No hardcoded country names, currency symbols, prices, city names or customer names. |
| **Config source** | Any string that varies by market (currency, country, company name) comes from the product's tenant or locale config, not from a literal or an i18n value with a market baked in. |
| **Adopter copy rules** | Every copy rule in `docs/ADOPTER-CONTEXT.md` holds. |

## Output format

```
## Copy review

Locale: <locale> (source: <ADOPTER-CONTEXT.md | org settings | existing copy>)

### ✅ Passes
- <rule>: <evidence>

### ⚠ Warnings (possible issues)
- <rule>: <evidence> — verify before merge

### ❌ Failures (blocking)
- <rule>: <file>:<line> — <what is wrong>
```

A ❌ finding is a blocking QA finding. Report it as a Gap in factory-qa's output.
