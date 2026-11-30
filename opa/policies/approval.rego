package approval

import rego.v1

# Approval decision rules — called by the decide endpoint in Phase 4.3.
# Input: { principal: {id, kind}, approval: {assignee_id, requested_by, kind, status} }

default allow := false

allow if {
    not deny
    input.approval.assignee_id == input.principal.id
    input.approval.status == "pending"
}

deny if {
    input.approval.requested_by == input.principal.id
}

deny if {
    input.approval.kind in {"spec-approval", "merge-human-gate", "business-acceptance"}
    input.principal.kind != "human"
}
