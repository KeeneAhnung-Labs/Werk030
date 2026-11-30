# OPA policies — SoulTech Factory (Phase 4.3 pre-stage)

**Status:** pre-staged, NOT yet active.

Today: `requireOrgMember()` in `console/server/utils/` handles authorization inline.
Phase 4.3: replace inline checks with `opa.check(input)` call to an OPA sidecar on `:8181`.

## Pattern (bridge-latam)

```
Nuxt server (PEP) → POST http://opa:8181/v1/data/authz/allow
                  ← { result: true | false }
```

## Policies

| File | Decides |
|---|---|
| `policies/authz.rego` | Main allow/deny for org-scoped routes |
| `policies/roles.rego` | Role hierarchy: owner > member > agent |
| `policies/approval.rego` | Who may decide an approval request |

## Input shape

```json
{
  "principal": { "id": "uuid", "kind": "human | agent" },
  "org_id": "uuid",
  "action": "approval.decide",
  "memberships": [{ "org_id": "uuid", "principal_id": "uuid", "role": "owner" }],
  "approval": { "id": "uuid", "kind": "spec-approval", "status": "pending",
                "requested_by": "uuid", "assignee_id": "uuid" }
}
```

## Phase 4.3 migration

1. Add OPA sidecar to `docker/prod/compose.yml` (`:8181`, policy dir mounted)
2. Add `checkPolicy(event, action)` to `console/server/utils/`
3. Replace `requireOrgMember()` calls with `checkPolicy()`
4. Add `opa/tests/` with Rego unit tests
