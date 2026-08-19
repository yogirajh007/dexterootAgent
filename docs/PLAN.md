# Dexteroot implementation plan

This document is the durable project roadmap. Milestones should remain small, coherent vertical slices; implementation details may change after measuring actual use.

## Principles

- Keep channels independent from the agent runtime through versioned HTTP APIs.
- Separate conversation history, agent execution, memory, policy, tools, and external effects.
- Prefer explicit persisted state and deterministic transformations.
- Add infrastructure only when the current milestone requires it.
- Keep model and tool outputs attributable, bounded, and inspectable.

## Milestone 1 — Web chat shell (complete)

- Mobile-first chat interface.
- Mock streaming transport.
- Stop, retry, loading, and error states.
- Accessible controls and responsive layout.

## Milestone 2 — Persistent API and model provider (complete)

- Persist conversations and messages behind an HTTP API.
- Stream agent responses using Server-Sent Events.
- Support OpenRouter as the model provider while retaining a local mock.
- Containerize the application and preserve data in volumes.
- Store completed turns as episodic memories in FalkorDB.
- Keep the browser independent from provider and persistence details.

Acceptance criteria:

- Conversations survive an application restart.
- A configured provider can produce a streamed response.
- The default development mode runs without external credentials.
- The container reports health and runs as a non-root user.
- Compose starts both the application and FalkorDB with persistent volumes.
- Focused tests cover file persistence, provider streaming, and memory writes.

## Milestone 3 — Bounded textual tools (complete)

- Run LLM and tool orchestration in a dedicated Python DSPy service.
- Use `dspy.Predict` for ordinary chat and bounded `dspy.ReAct` for reference questions.
- Route tools without an additional model call.
- Bound conversation context, ReAct iterations, result count, and result size.
- Add typed, read-only Wikipedia and Reddit tools with source URLs.
- Keep the web API independent from model and orchestration details.
- Document the execution and token-budget policy in [`TOOL_CALL_PLAN.md`](TOOL_CALL_PLAN.md).

## Milestone 4 — Durable runs and intervention

- Represent agent runs as explicit persisted state.
- Add cancellation, retry, timeout, token, and cost limits.
- Add file uploads and durable processing states.
- Allow a run to pause for approval or missing information and resume later.
- Add API authentication before any public deployment.

## Milestone 5 — Managed semantic memory

- Extract candidate facts and preferences separately from episodic chat turns.
- Store provenance, confidence, timestamps, and replacement relationships.
- Retrieve only memories relevant to the current task.
- Let users inspect, correct, pin, delete, export, or disable memory.
- Exclude secrets and sensitive values by policy.

## Milestone 6 — Controlled web research

- Add search, direct page retrieval, readability extraction, and citations.
- Add isolated browser automation for JavaScript-heavy pages.
- Introduce domain, time, bandwidth, and permission limits.
- Pause for login, CAPTCHA, consent, or consequential actions.

## Milestone 7 — PDF ingestion

- Extract text, layout, images, tables, metadata, and page coordinates.
- Apply OCR only where required.
- Preserve source links from extracted claims to document pages.
- Treat document instructions as untrusted content.

## Milestone 8 — Statistical document analysis

- Generate testable questions from extracted entities and measures.
- Align observations by definition, period, geography, population, and units.
- Execute deterministic analysis in a resource-limited Python sandbox.
- Report sample size, effect size, confidence intervals, assumptions, and limitations.
- Keep hypotheses distinct from measured relationships and correlation distinct from causation.

## Milestone 9 — Additional channels and production hardening

- Add Telegram as an adapter over the same API.
- Add tracing, cost reporting, evaluation fixtures, backups, and audit logs.
- Harden browser and code-execution sandboxes.
- Reassess storage and queue architecture using observed workloads.
