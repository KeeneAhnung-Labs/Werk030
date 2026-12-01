# OPA policies — Werk030 (pre-staged)

**Status:** pre-staged, NOT active. Nothing evaluates these policies at runtime: no OPA sidecar
runs in any compose file, and no route calls one.

Today: `requireOrgMember()` in `console/server/utils/` handles authorization inline.
Planned: replace inline checks with `opa.check(input)` call to an OPA sidecar on `:8181`.

## Planned pattern (policy enforcement point → policy decision point)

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

## Planned migration

1. Add an OPA sidecar to `docker-compose.prod.yml` (`:8181`, policy dir mounted)
2. Add `checkPolicy(event, action)` to `console/server/utils/`
3. Replace `requireOrgMember()` calls with `checkPolicy()`
4. Add `opa/tests/` with Rego unit tests
