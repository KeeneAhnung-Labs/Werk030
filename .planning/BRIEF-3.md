# Werk030 discovery brief, part 3 of 3 (§20–27)

## 20. Developer experience

Werk030 must be usable without requiring developers to understand the internal orchestration infrastructure.

Evaluate:

- CLI-first workflows.
- Declarative repository configuration.
- Version-controlled workflow definitions.
- Reusable agent profiles.
- Reusable policy templates.
- Project initialization.
- Local development mode.
- Dry-run execution.
- Workflow inspection.
- Execution history.
- GitHub-native interaction.
- Optional web-based factory dashboard.
- Extensible SDKs.
- Plugin and adapter development.

Developers should be able to progressively adopt individual factory capabilities without replacing their entire engineering workflow.

Avoid forcing organizations into a proprietary project management methodology.

## 21. Open-source ecosystem

[Removed: names an organisation and its other projects. Repo rule: no company or product names.]

## 22. Product boundaries and non-goals

Werk030 must not become:

- Another general-purpose chatbot.
- Another proprietary coding agent.
- An IDE replacement.
- A replacement for Git.
- A mandatory replacement for GitHub.
- A general-purpose project management platform.
- An unrestricted autonomous agent swarm.
- A black-box software generation platform.
- A platform that promises secure software without verification.
- An unnecessary abstraction around every engineering tool.
- A distributed microservices architecture without demonstrated need.

The primary value proposition is governed engineering orchestration, not AI-generated code volume.

## 23. Required research and deliverables

Before implementation, perform a comprehensive product and architecture discovery process.

### Phase A: Product discovery

Produce:

- Product vision.
- Problem statement.
- Target users.
- User personas.
- Jobs to be done.
- Market positioning.
- Competitive landscape.
- Differentiation strategy.
- Core use cases.
- Product requirements.
- Explicit non-goals.

### Phase B: Technical research

Research and compare:

- AI coding agent integration mechanisms.
- Multi-agent orchestration frameworks.
- Durable workflow engines.
- Event-driven architectures.
- Agent communication protocols.
- MCP and other relevant integration standards.
- Secure sandbox technologies.
- Policy engines.
- GitHub integration mechanisms.
- Engineering knowledge management.
- Software supply chain security.
- Existing AI software factories.

Use primary documentation and current evidence.

Do not invent integration capabilities or assume compatibility.

### Phase C: Architecture design

Produce:

- System context diagram.
- Container and component diagrams.
- Domain model.
- Bounded context map.
- Workflow state model.
- Agent capability model.
- Integration architecture.
- Event model.
- Artifact model.
- Data ownership model.
- Deployment architecture.
- Security architecture.
- Threat model.
- Architecture Decision Records.
- Failure-mode analysis.
- Operational architecture.

### Phase D: Security and governance

Produce:

- Trust boundary analysis.
- Threat model using an appropriate methodology.
- Agent permission model.
- Execution isolation strategy.
- Identity and credential architecture.
- Human approval model.
- Policy enforcement architecture.
- Supply chain security strategy.
- Data classification model.
- Audit and evidence strategy.
- Incident response and emergency termination strategy.

### Phase E: Implementation strategy

Produce:

- Recommended technology stack with alternatives.
- Repository structure.
- Module boundaries.
- Interface contracts.
- Agent adapter contracts.
- Integration adapter contracts.
- Testing strategy.
- CI/CD strategy.
- Local development environment.
- Deployment strategy.
- Migration and extension strategy.

### Phase F: Execution planning

Produce:

- Implementation roadmap.
- Prioritized implementation phases.
- Dependency graph.
- Structured execution plans.
- Acceptance criteria.
- Risk register.
- Definition of done.
- GitHub Issues proposals.
- GitHub Project board structure.
- Milestone definitions.

All plans must be independently verifiable and traceable to product requirements and architectural decisions.

## 24. Minimum viable product

The MVP should demonstrate one complete, secure, traceable engineering workflow.

A developer should be able to:

1. Register or initialize a GitHub repository.
2. Configure an existing AI coding agent.
3. Analyze repository architecture.
4. Identify and document architectural decisions.
5. Generate a structured implementation roadmap.
6. Generate and verify execution plans.
7. Approve selected work items.
8. Synchronize them with GitHub Issues and Projects.
9. Assign an approved task to an AI agent.
10. Execute the task in a restricted environment.
11. Independently verify the implementation.
12. Generate a pull request with supporting evidence.
13. Request human review.
14. Maintain traceability from architecture to implementation.

Prioritize a small, working vertical slice over a large collection of incomplete infrastructure components.

The MVP must demonstrate the factory's security model, not merely its ability to orchestrate agents.

## 25. Success criteria

Werk030 should be considered successful when it can demonstrate:

- Reduced time from requirements to verified implementation.
- Improved architecture conformance.
- Reduced undocumented architectural decisions.
- Improved engineering traceability.
- Reduced repetitive coordination work.
- Reliable synchronization between planning and execution.
- Reusable engineering knowledge.
- Interoperability between different coding agents.
- Independently enforceable security controls.
- Predictable human oversight.
- Measurable software quality.
- Recoverable workflow failures.
- Transparent execution costs.
- Reduced dependency on individual AI providers.

Do not optimize for lines of generated code, number of agents, number of generated documents, or superficial automation metrics.

Optimize for verified engineering outcomes.

## 26. Execution instructions

Begin with discovery and research.

Do not immediately generate production code.

First establish the problem, requirements, existing capabilities, constraints, assumptions, risks, and architectural alternatives.

For every significant recommendation:

- Explain the problem being solved.
- Identify viable alternatives.
- Document the trade-offs.
- Assess security implications.
- Assess operational complexity.
- Assess maintainability.
- Assess vendor lock-in.
- Explain why the recommendation is appropriate.
- Define how the decision can be validated.

Clearly distinguish between verified facts, assumptions, recommendations, proposed capabilities, and unresolved questions.

Do not claim security, compliance, performance, or interoperability capabilities that have not been independently validated.

Use the reference multi-agent workflow as the initial foundation, but challenge and improve it wherever necessary.

The final architecture should emerge from evidence and requirements rather than from a predetermined technology stack.

## 27. Brand identity

Project: Werk030

Category: Open-source, security-first AI Software Factory

Brand origin: Berlin, Germany. Werk represents engineering, craftsmanship, and industrial production. 030 represents Berlin's telephone area code and cultural identity.

Primary tagline: Handwerk statt Hype.

English tagline: Engineering over hype.

Berliner signature: Keen Chaos. Mit System.

Product philosophy:

**AI is the workforce. Architecture is the blueprint. Werk030 is the factory.**

Positioning statement:

**Not another coding agent. The factory that makes agents work together.**

Build Werk030 as an engineering platform that professionals can trust, understand, extend, inspect, and operate independently.
