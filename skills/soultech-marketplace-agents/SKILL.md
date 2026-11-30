---
name: soultech-marketplace-agents
description: Repo profile for soultech-marketplace-agents — FastAPI, Python, uv, crewAI. Load before making any changes to this repo. Stack, verify commands, and conventions.
---

# soultech-marketplace-agents — repo profile

**Stack:** FastAPI, Python 3.12+, uv for dependency management; crewAI crews declared (not yet wired to the factory).

## Verify commands

Run these before every push:

```bash
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest -m "not integration and not live"
uv run python scripts/export_contract.py --check
```

## Conventions

- Dependencies managed with `uv`. Never `pip install` directly.
- `ruff` for linting and formatting — do not add `black` or `flake8`.
- Type annotations required; `mypy` must pass.
- Tests in `tests/`; integration tests marked `@pytest.mark.integration` and skipped in CI by default.
- Contract schema checked by `scripts/export_contract.py --check` — bump the contract version when the API shape changes.
- HMAC verification on inbound calls from the BFF (ADR-0017, `signedProxyHeaders` on the Nitro side).

## Branch / PR rules

- Branch: `issue-<N>-<slug>`
- PR closes its issue: `Closes #N`
- No `Co-Authored-By` trailer.
