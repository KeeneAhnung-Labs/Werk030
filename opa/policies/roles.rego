package roles

import rego.v1

# Owner-only actions — member and agent roles cannot perform these
owner_only_actions := {
    "org.delete", "org.settings.update",
    "budget.create", "budget.delete",
    "agent.hire", "agent.fire",
    "repo.link", "repo.unlink",
}

default can_perform := false

can_perform if {
    some m in input.memberships
    m.org_id == input.org_id
    m.principal_id == input.principal.id
    m.role == "owner"
}

can_perform if {
    not input.action in owner_only_actions
    some m in input.memberships
    m.org_id == input.org_id
    m.principal_id == input.principal.id
}
