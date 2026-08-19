# Token-efficient tool-call plan

## Scope

The LLM backend is a Python DSPy service. Wikipedia and Reddit search are the first bounded, read-only tools. Durable runs, approvals, browser automation, files, and arbitrary tool chains remain later work.

## Execution path

1. **Bound context** to the latest 12 messages and 12,000 characters. Full history remains persisted but is not sent on every request.
2. **Route deterministically** from the latest user message. This requires no routing-model call.
3. **Use `dspy.Predict` for ordinary chat** so prompts that do not need reference data incur one model call and receive no tool schema.
4. **Use `dspy.ReAct` for likely reference questions**. DSPy constrains tool names and argument types rather than relying on handwritten parsing of OpenAI-compatible tool events.
5. **Allow at most two ReAct iterations** with `wikipedia_search`, `reddit_search`, and DSPy's built-in `finish` action.
6. **Fetch compact reference data** through the `wikipedia` package: at most three introductory extracts, each capped at 1,200 characters, with canonical URLs.
7. **Fetch compact public discussions** through anonymous RedditWarp search: at most five posts with bounded bodies, scores, comment counts, timestamps, and permalinks.
8. **Synthesize through the DSPy output signature** as a Markdown answer. The signature requires citations and distinguishes Reddit opinion from fact.
9. **Return normalized answer and tool-call metadata** to the Node transport. Only the final answer is persisted in conversation history and episodic memory.

## DSPy contract

`ChatSignature` has explicit fields:

- `context`: bounded prior messages;
- `question`: latest user message;
- `answer`: concise Markdown output.

The Wikipedia function has a typed query. The Reddit function has typed query, subreddit, sort, and time-filter inputs. Both return compact JSON strings. DSPy derives and validates their interfaces, keeps trajectory state inside ReAct, and prevents calls to undeclared tool names.

## Token and safety budgets

- No model-based routing.
- No ReAct loop or tool instructions for ordinary prompts.
- Maximum 12 messages / 12,000 context characters.
- Maximum two ReAct iterations.
- Maximum three Wikipedia results and five Reddit results.
- Maximum 1,200 characters per Wikipedia extract and 800 characters per Reddit body.
- Wikipedia and Reddit query lengths limited to 200 characters.
- Reddit subreddit names, sort orders, and time filters are validated.
- Read-only public tools with no side effects; optional Reddit app credentials only improve rate limits.
- Model selection restricted to a server-side allowlist.
- Prompts and tool output are redacted and bounded before optional Langfuse capture.

## Current trade-offs

- DSPy currently returns a completed answer rather than token-level streaming; the channel API still emits consistent lifecycle and delta events.
- Browser cancellation closes the web request, but durable cancellation inside an already-running synchronous DSPy call is deferred to the durable-runs milestone.
- The Node process remains the HTTP/persistence bridge while Python owns all LLM and tool orchestration.

## Next increments

- Persist explicit run and tool-call records for replay, cancellation, and auditing.
- Add model cost accounting and per-run budgets.
- Replace keyword routing with a compact capability index only when enough tools justify it.
- Add general web search and page-reading tools without turning source-specific clients into a browser.
- Retrieve relevant semantic memories rather than appending all memories to context.
