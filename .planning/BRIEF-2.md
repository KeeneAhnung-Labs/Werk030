# Werk030 discovery brief, part 2 of 3 (§11–19)

## 11. Human governance and autonomy

Define configurable autonomy levels.

| Level | Capability |
|---|---|
| L0 | Read-only discovery and analysis |
| L1 | Research and documentation proposals |
| L2 | Planning and work item proposals |
| L3 | Isolated implementation and testing |
| L4 | Pull request creation and approved integration workflows |
| L5 | Explicitly authorized release and deployment workflows |

Autonomy levels must be constrained by organizational policies, repository permissions, environment classifications, risk assessments, and task-specific authorization.

Higher autonomy must not automatically imply broader permissions.

Human approval should be required for high-risk actions, including:

- Security-sensitive architectural changes.
- Authentication and authorization modifications.
- Cryptographic implementation changes.
- Destructive operations.
- Production infrastructure changes.
- Privilege escalation.
- Sensitive data access.
- Deployment into protected environments.
- Policy modifications.
- Changes to the factory's own security controls.

The factory must support pause, resume, cancel, reject, revise, and rollback operations where technically possible.

## 12. Engineering knowledge and context

Werk030 must solve the problem of fragmented and ephemeral engineering knowledge.

Engineering artifacts should remain persistent, versioned, discoverable, and reusable across agents and sessions.

Potential artifacts include:

- Business requirements.
- Product specifications.
- Architecture Decision Records.
- Architecture diagrams.
- System context models.
- Threat models.
- Security policies.
- Research documents.
- Technical specifications.
- Implementation roadmaps.
- Phase plans.
- Execution plans.
- Acceptance criteria.
- Test evidence.
- Review findings.
- Release records.
- Operational runbooks.

Evaluate repository-native knowledge management alongside dedicated artifact storage, search, and retrieval infrastructure.

Do not introduce vector databases or RAG pipelines without demonstrating their necessity.

Context retrieval must preserve:

- Artifact provenance.
- Version information.
- Access permissions.
- Project boundaries.
- Trust classification.
- Source references.
- Freshness.
- Relevance.

Retrieved content must never implicitly acquire instruction authority.

Agents should receive the minimum context required to complete their authorized task.

## 13. Architecture governance

Werk030 must actively preserve architectural integrity throughout implementation.

Evaluate capabilities for:

- ADR lifecycle management.
- Architecture baselines.
- Architectural fitness functions.
- Dependency validation.
- Module boundary enforcement.
- API contract validation.
- Event schema compatibility.
- Data ownership validation.
- Technology policy enforcement.
- Architecture drift detection.
- Technical debt tracking.
- Security architecture conformance.
- Infrastructure architecture validation.

Agents must not silently introduce new architectural patterns, frameworks, dependencies, or infrastructure components that contradict approved decisions.

When a change requires a new architectural decision, the factory should initiate an explicit decision workflow rather than allowing undocumented architectural drift.

## 14. GitHub integration

GitHub should be the first external engineering platform supported by Werk030.

Evaluate integration with:

- GitHub Apps.
- GitHub Organizations.
- Repositories.
- Issues.
- Projects.
- Milestones.
- Labels.
- Pull requests.
- Reviews.
- Checks.
- Actions.
- Releases.
- Branch protection.
- Repository rulesets.
- Webhooks.

The integration must support:

- Bidirectional synchronization where appropriate.
- Explicit ownership of synchronized fields.
- Stable external identifiers.
- Duplicate prevention.
- Conflict detection and resolution.
- Webhook signature verification.
- Idempotent event processing.
- API rate-limit handling.
- Retry and recovery mechanisms.
- Permission-scoped operations.
- Traceability between local artifacts and external work items.

Determine the authoritative source for each category of information.

GitHub should be an integration provider, not the internal domain model or a mandatory permanent dependency.
## 15. Secure execution environments

Evaluate multiple execution strategies:

- Local development environments.
- Isolated Git worktrees.
- Containers.
- Rootless containers.
- Sandboxed runtimes.
- Virtual machines.
- MicroVMs.
- Remote execution workers.
- Kubernetes-based workers where justified.

Differentiate workspace separation from actual security isolation.

Git worktrees alone must not be considered a security boundary.

Each execution should have an explicit contract defining:

- Authorized repository.
- Repository revision.
- Task identifier.
- Agent identity.
- Allowed capabilities.
- Allowed tools.
- Filesystem permissions.
- Network permissions.
- Credential scope.
- CPU and memory limits.
- Execution timeout.
- Expected artifacts.
- Acceptance criteria.
- Required verification steps.

The execution environment must be disposable, reproducible, and independently observable wherever possible.

## 16. Verification and software quality

Agent-generated claims must never be accepted as sufficient evidence of successful implementation.

Werk030 must prioritize independent, deterministic verification.

Evaluate integration with:

- Unit tests.
- Integration tests.
- End-to-end tests.
- Contract tests.
- Architecture tests.
- Static analysis.
- Dependency scanning.
- Secret scanning.
- Container scanning.
- Infrastructure-as-code scanning.
- License compliance checks.
- Software Bill of Materials generation.
- Artifact signing.
- Build provenance.
- Reproducible builds where practical.
- Performance regression testing.
- Accessibility verification where applicable.

A task must not be marked complete solely because an implementation agent reports success.

Completion must depend on predefined acceptance criteria and independently collected evidence.

## 17. Traceability and engineering evidence

Werk030 must maintain an explicit relationship between:

Business Requirement → Architecture Decision → Roadmap → Phase → Execution Plan → Work Item → Agent Execution → Commit → Pull Request → Verification Evidence → Approval → Release

Every significant engineering action should be attributable to:

- A human or agent identity.
- A workflow execution.
- An authorized task.
- A specific repository revision.
- Applicable policies.
- Relevant architecture decisions.
- Input and output artifacts.
- Verification results.
- Approval decisions.

Evaluate cryptographic integrity and tamper-evident evidence mechanisms where justified.

The objective is to make software delivery explainable, inspectable, reproducible, and auditable.

## 18. Observability and operational intelligence

Design observability for both traditional software components and AI agent workflows.

Evaluate metrics including:

- Workflow completion rates.
- Agent execution success rates.
- Task execution duration.
- Planning accuracy.
- Verification failure rates.
- Security policy violations.
- Architecture drift.
- Human intervention frequency.
- Retry frequency.
- Context consumption.
- Token consumption.
- AI provider costs.
- Execution infrastructure costs.
- Cost per completed work item.
- Time from requirement to verified implementation.

Support structured logging, distributed tracing, metrics, and execution timelines.

Evaluate OpenTelemetry as a potential standard.

Avoid collecting sensitive prompts, credentials, proprietary source code, or personal data in telemetry by default.

## 19. Deployment and operational models

Werk030 should be designed for progressive adoption.

Evaluate:

### Individual developers

Local-first execution, minimal infrastructure, repository-native configuration, and integration with existing coding agents.

### Small teams

Shared planning, centralized workflow coordination, GitHub integration, execution policies, and collaborative governance.

### Enterprises

Self-hosted deployment, organizational policies, isolated workers, centralized audit, identity integration, multi-project management, and controlled autonomy.

### Regulated environments

Restricted network environments, controlled model access, data sovereignty, evidence collection, strict execution policies, and independently enforceable security boundaries.

Evaluate cloud-native deployment without assuming Kubernetes is required.

Consider lightweight deployment models and alternatives such as Minga where appropriate.

Support offline or restricted-network operation where agent and model integrations permit it.

*Continued in [BRIEF-3.md](BRIEF-3.md) (§20–27).*
