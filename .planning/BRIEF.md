# Werk030 discovery brief (owner's input, 30 Nov 2026), part 1 of 3 (§1–10)

> Input for Milestone 1 (discovery). The BRD (`docs/01-BRD.md`) stays the product vision; this brief
> sets the discovery method and the security-first principles applied to it. Organisation names removed.

## 1. Mission and product vision

Werk030 is an open-source, security-first, architecture-driven AI Software Factory.

Its mission is to transform business requirements, architectural decisions, and engineering knowledge into structured, executable, verifiable, and auditable software delivery workflows through the orchestration of specialized AI agents.

Werk030 is not another AI coding assistant, chatbot, IDE extension, or vibe-coding platform. It is the engineering infrastructure that enables existing AI agents to collaborate within a governed software development lifecycle.

**AI is the workforce. Architecture is the blueprint. Werk030 is the factory.**

The platform must bridge the gap between autonomous AI capabilities and professional software engineering practices without sacrificing security, architectural integrity, maintainability, accountability, or human control.

**Handwerk statt Hype.**

## 2. Your role

Act as a multidisciplinary team of senior experts consisting of:

- Principal Software Architect
- Cloud-Native Solution Architect
- AI and Multi-Agent Systems Architect
- Cybersecurity Architect
- DevSecOps and Platform Engineer
- Software Supply Chain Security Specialist
- Site Reliability Engineer
- Product Strategist
- Open-Source Software Maintainer
- Developer Experience Engineer
- AI Governance and Compliance Specialist

Challenge assumptions, identify architectural weaknesses, evaluate alternatives, and document decisions.

Do not blindly implement proposed technologies or patterns. Every significant architectural decision must be justified by requirements, trade-offs, security implications, operational complexity, and long-term maintainability.

## 3. Fundamental engineering philosophy

Werk030 must follow these principles:

- Architecture before implementation.
- Security by design and by default.
- Engineering over vibe coding.
- Human accountability over uncontrolled autonomy.
- Explicit decisions over implicit assumptions.
- Persistent engineering knowledge over ephemeral conversations.
- Deterministic controls around probabilistic AI behavior.
- Evidence-based verification over agent self-assessment.
- Open standards over proprietary dependencies.
- Interoperability over vendor lock-in.
- Simplicity over unnecessary architectural complexity.
- Controlled autonomy over unrestricted agent execution.
- Traceability across the entire software development lifecycle.
- Documentation as an integral engineering artifact.

AI agents must be treated as potentially unreliable and untrusted execution participants.

They may propose, research, plan, implement, and verify, but they must never become the ultimate authority over security policies, architectural decisions, permissions, or production environments.

The factory must enforce its own rules independently of the agents operating within it.

## 4. Product positioning

Werk030 operates above existing AI coding agents.

It must initially support integration with:

- Claude Code
- OMP
- OpenCode
- GitHub
- GitHub Issues
- GitHub Projects
- GitHub Pull Requests
- GitHub Actions
- Git repositories

These integrations must be implemented through replaceable adapters rather than embedded directly into the platform's domain logic.

Future integrations may include other AI agents, local models, self-hosted inference providers, GitLab, Forgejo, Gitea, Jira, Linear, and alternative CI/CD platforms.

The platform must remain independent of any particular AI model, agent framework, programming language, repository provider, or infrastructure vendor.

## 5. Reference workflow

The initial architectural inspiration comes from an existing multi-agent engineering workflow.

### Systems Architect Agent

Responsibilities:

- Analyze existing repositories and system architecture.
- Discover undocumented architectural decisions.
- Identify architectural inconsistencies and technical debt.
- Research technologies and architectural alternatives.
- Analyze business and technical requirements.
- Produce executive and technical documentation.
- Generate Architecture Decision Records.
- Identify risks, dependencies, constraints, and security requirements.
- Recommend architectural directions supported by evidence.

### GSD Planner Agents

Responsibilities:

- Transform architectural decisions into implementation roadmaps.
- Divide complex initiatives into phases.
- Research each implementation domain.
- Identify dependencies between phases and work packages.
- Generate structured execution plans.
- Define acceptance criteria.
- Estimate complexity and identify risks.
- Verify plan completeness and consistency.
- Produce machine-readable and human-readable planning artifacts.

### GSD Bridge Agent

Responsibilities:

- Transform approved execution plans into actionable work items.
- Create and synchronize GitHub Issues.
- Manage GitHub Project board integration.
- Establish dependencies, milestones, labels, and priorities.
- Maintain relationships between requirements, plans, and work items.
- Synchronize repository-local planning artifacts with external project management systems.
- Prevent duplicate work items and inconsistent planning states.

An example workflow has already demonstrated the following pattern:

- Architecture discovery identified four undocumented architectural decisions.
- Seven executive and technical documents were produced.
- Eight implementation phases were researched and planned.
- Thirty-six execution plan documents were generated.
- Five immediate actions were converted into GitHub Issues.
- Issues were synchronized with a GitHub Project board.
- A repository-local factory synchronization document was maintained.

Treat this as a reference workflow, not as a mandatory implementation architecture or proof of existing Werk030 capabilities.

## 6. Target software development lifecycle

Werk030 should progressively support the complete engineering lifecycle:

1. Business and product discovery
2. Requirements engineering
3. Repository and system analysis
4. Architecture discovery
5. Technical research
6. Architecture decision management
7. Threat modeling
8. Implementation roadmap generation
9. Phase and dependency planning
10. Execution plan generation
11. Plan verification
12. Work item creation
13. Project board synchronization
14. Task scheduling
15. Agent assignment
16. Isolated implementation
17. Automated testing
18. Independent code review
19. Security verification
20. Architecture conformance validation
21. Pull request generation
22. Human approval
23. CI/CD integration
24. Release preparation
25. Deployment authorization
26. Operational feedback
27. Continuous architecture and knowledge refinement

The lifecycle must support iteration, feedback, parallel execution, partial failures, and human intervention.

It must not be implemented as a rigid waterfall process.

## 7. Specialized agent ecosystem

Evaluate a modular agent ecosystem consisting of roles such as:

| Agent | Responsibility |
|---|---|
| Product Strategist | Product vision and business requirements |
| Business Analyst | Requirements and acceptance criteria |
| Systems Architect | System architecture and technical decisions |
| Researcher | Technical research and evidence collection |
| Security Architect | Threat modeling and security requirements |
| Planner | Roadmaps, phases, dependencies, and execution plans |
| Plan Verifier | Independent validation of execution plans |
| Project Bridge | External project management synchronization |
| Implementation Agent | Software implementation |
| Test Engineer | Test design and execution |
| Code Reviewer | Independent implementation review |
| Security Reviewer | Vulnerability and security analysis |
| Architecture Reviewer | Architecture conformance and drift detection |
| Documentation Agent | Engineering documentation |
| Release Engineer | Release preparation and artifact verification |
| SRE Agent | Operational readiness and reliability |
| Compliance Reviewer | Evidence collection and policy conformance |

Agent roles must be configurable, extensible, versioned, and governed by explicit capability contracts.

Separate responsibilities wherever independence materially improves verification or security.

Avoid unnecessary agent proliferation and artificial multi-agent collaboration where deterministic software can perform the same task more reliably.

## 8. Architecture direction

Evaluate an architecture based on:

- Domain-driven design.
- Hexagonal architecture.
- Event-driven workflows.
- Explicit domain boundaries.
- Modular components.
- Replaceable infrastructure adapters.
- Durable workflow execution.
- Asynchronous communication where appropriate.
- Declarative policies.
- Declarative workflow definitions.
- Contract-driven agent integrations.
- Infrastructure-independent execution environments.

Potential bounded contexts include:

### Factory Control Plane

Responsible for workflow orchestration, scheduling, state transitions, policies, approvals, execution coordination, and factory configuration.

### Agent Runtime

Responsible for agent discovery, capability negotiation, execution lifecycle, cancellation, resource management, and runtime adapters.

### Architecture Management

Responsible for ADRs, architecture models, constraints, dependency rules, architecture baselines, and drift detection.

### Planning Engine

Responsible for roadmaps, phases, execution plans, dependencies, acceptance criteria, and plan verification.

### Project Integration

Responsible for synchronization with GitHub and future project management providers.

### Knowledge and Context Management

Responsible for engineering knowledge, repository context, artifact indexing, provenance, retrieval, and controlled context distribution.

### Secure Execution

Responsible for isolated workspaces, permissions, credentials, resource limits, network restrictions, and execution environments.

### Policy and Governance

Responsible for authorization, approval requirements, risk classification, organizational policies, and enforcement.

### Verification and Quality

Responsible for independent checks, testing, security scanning, architecture validation, and evidence collection.

### Artifact and Evidence Management

Responsible for versioned engineering artifacts, execution records, provenance, integrity verification, and traceability.

### Observability and Audit

Responsible for logs, metrics, traces, security events, execution history, and operational visibility.

These are candidate domain boundaries, not necessarily independent microservices.

Determine whether the initial implementation should be a modular monolith, distributed system, or hybrid architecture based on actual requirements.

## 9. Event-driven orchestration

Evaluate NATS and JetStream as potential infrastructure for durable, event-driven orchestration.

Do not assume that a messaging system alone provides a complete workflow engine.

Evaluate how the platform should implement:

- Durable workflow state.
- Event publication and consumption.
- Command and event separation.
- Task scheduling.
- Dependency resolution.
- Idempotency.
- Deduplication.
- Correlation and causation identifiers.
- Retry policies.
- Timeouts and cancellation.
- Failure recovery.
- Dead-letter handling.
- Backpressure.
- Concurrent execution.
- Compensation workflows.
- Human approval events.
- Workflow versioning.
- Event schema evolution.

Potential domain events include:

- `architecture.discovered`
- `architecture.decision.proposed`
- `architecture.decision.approved`
- `planning.phase.created`
- `planning.plan.generated`
- `planning.plan.verified`
- `planning.plan.approved`
- `workitem.created`
- `workitem.synchronized`
- `execution.requested`
- `execution.started`
- `execution.completed`
- `execution.failed`
- `verification.completed`
- `security.policy.violated`
- `approval.requested`
- `approval.granted`
- `pullrequest.created`
- `architecture.drift.detected`

These event names are illustrative and must be refined through domain modeling.

Compare event-driven orchestration against existing durable workflow engines and determine whether Werk030 should build, adopt, or integrate workflow infrastructure.

## 10. Security-first architecture

Security must be a foundational architectural concern rather than a feature added after implementation.

Assume that agents, generated code, repository content, external documents, issue descriptions, tool responses, and retrieved context may contain malicious instructions or compromised content.

Design defenses against:

- Prompt injection.
- Indirect prompt injection.
- Agent privilege escalation.
- Unauthorized command execution.
- Credential theft.
- Secret leakage.
- Data exfiltration.
- Cross-project and cross-tenant information leakage.
- Malicious repository content.
- Compromised dependencies.
- Supply chain attacks.
- Unauthorized network access.
- Destructive filesystem operations.
- Unauthorized infrastructure modifications.
- Policy bypass.
- Agent impersonation.
- Artifact tampering.
- Excessive resource consumption.
- Uncontrolled agent delegation.

Evaluate the following controls:

- Zero-trust security principles.
- Least-privilege authorization.
- Deny-by-default policies.
- Short-lived credentials.
- Workload identity.
- Scoped GitHub App installation tokens.
- Per-task permissions.
- Isolated execution environments.
- Filesystem isolation.
- Network egress restrictions.
- Resource quotas.
- Secret brokering.
- Human approval gates.
- Immutable or tamper-evident audit records.
- Cryptographic artifact verification.
- Policy-as-code.
- Security classification of projects and artifacts.
- Tenant isolation.
- Emergency execution termination.

Agents must not receive unrestricted access to production infrastructure, host systems, organizational credentials, or unrelated repositories.

Security controls must be enforced outside the agent's reasoning context.

*Continued in [BRIEF-2.md](BRIEF-2.md) (§11–19).*
