# Token-efficient tool-call plan

## Scope

Milestone 3 introduces bounded, read-only textual tools. Wikipedia is the first concrete tool. Durable runs, approvals, browser automation, file handling, and arbitrary tool chains remain later work.

## Execution path

1. **Bound conversation context** to the latest 12 messages and 12,000 characters. Full history remains in storage but is not sent on every request.
2. **Route tools deterministically** using the current user text. This avoids a separate routing-model call and omits all tool schemas for ordinary conversation.
3. **Expose only eligible tools**. A factual or explicitly Wikipedia-oriented question receives the single compact Wikipedia schema; unrelated prompts receive none.
4. **Ask the model once for a decision** when a tool is eligible. If it answers directly, return that answer without another model call.
5. **Validate the call** against the selected allowlist, parse JSON arguments, and reject malformed or unavailable calls.
6. **Execute with existing cancellation** and strict tool limits. At most two calls are accepted, although only one tool is currently registered.
7. **Normalize and cap output**. Wikipedia returns at most three introductory extracts of 1,200 characters each; serialized tool context is capped at 5,000 characters.
8. **Synthesize once** using the bounded conversation plus compact tool results. The system prompt requires source URLs from tool results to be cited.
9. **Stream lifecycle events** (`planning`, `tool_start`, `tool_end`, and text deltas) without exposing raw internal prompts or large tool payloads to the client.
10. **Persist only the final answer** in conversation history and episodic memory. Raw results are transient in this milestone, reducing storage and accidental context growth.

## Tool contract

Each tool owns explicit data rather than hidden agent state:

- stable name;
- short model-facing description;
- JSON input schema;
- asynchronous execution function accepting an abort signal;
- JSON-serializable output containing provenance.

The registry provides allowlisted definitions and execution. Provider protocol, routing policy, and tool mechanism remain separate.

## Wikipedia tool

The tool uses one MediaWiki request with a search generator, introductory plaintext extracts, and canonical page URLs. It requests at most three pages and does not crawl linked content. Inputs are limited to 200 characters.

## Token and safety budgets

- No tool schemas for non-factual prompts.
- Maximum 12 messages / 12,000 context characters.
- Maximum two tool calls per response.
- Maximum three Wikipedia results.
- Maximum 1,200 characters per extract.
- Maximum 5,000 serialized tool-result characters.
- Read-only public endpoint; no credentials or side effects.
- User cancellation propagates through model and HTTP tool requests.

## Next increments

- Persist explicit run and tool-call records for replay and auditing.
- Add per-call timeouts, token/cost accounting, and manual approval policy.
- Replace keyword routing with a compact capability index when enough tools exist to justify it.
- Add search and page-reading tools without turning Wikipedia into a general browser.
- Retrieve relevant semantic memories rather than appending all memories to context.
