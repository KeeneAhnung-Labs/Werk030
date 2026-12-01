package authz

import rego.v1

# Main allow/deny — Nuxt server (PEP) calls OPA sidecar (PDP) in Phase 4.3.
# Today: requireOrgMember() in console/server/utils/ handles this inline.

default allow := false
default deny := false

allow if {
    is_org_member
    not deny
}

deny if {
    is_human_only_action
    not is_human_principal
}

is_org_member if {
    some m in input.memberships
    m.org_id == input.org_id
    m.principal_id == input.principal.id
}

# Actions that only a human principal (kind = "human") may perform
human_only_actions := {"approval.decide", "budget.update", "org.settings.update", "agent.fire"}

is_human_only_action if { input.action in human_only_actions }

is_human_principal if { input.principal.kind == "human" }
