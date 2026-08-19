# Dexteroot Agent Web

Dexteroot is a mobile-first chat client with a persistent HTTP API, a Python DSPy agent backend, OpenRouter model selection, bounded Wikipedia and Reddit research tools, FalkorDB episodic memory, and Langfuse tracing. Assistant messages render safe GitHub-flavored Markdown.

The durable roadmap is in [`docs/PLAN.md`](docs/PLAN.md), and the tool policy is in [`docs/TOOL_CALL_PLAN.md`](docs/TOOL_CALL_PLAN.md).

## Architecture

- **Web/API container (Node.js):** static UI, SSE transport, conversation persistence, memory writes, and channel-independent endpoints.
- **Agent container (Python):** DSPy signatures, direct prediction, ReAct tool execution, OpenRouter calls, and agent-level Langfuse traces.
- **FalkorDB:** episodic turn memory.

Ordinary prompts use one `dspy.Predict` path. Likely reference or Reddit questions use a bounded `dspy.ReAct` path with typed Wikipedia and Reddit tools and at most two iterations. This avoids paying the ReAct token cost for every chat message.

## Run

Copy the example configuration and provide an OpenRouter key:

```sh
cp .env.example .env
# Set OPENROUTER_API_KEY in .env
docker compose up --build
```

Open <http://localhost:3001>.

The UI allows these verified OpenRouter models:

- Gemini 3.7 Flash
- Claude Opus 5
- Claude Fable 5
- GPT-5.6 Sol

Conversations and FalkorDB state are persisted in named Docker volumes.

## Settings

- `AGENT_URL`: DSPy service URL; Compose sets this automatically.
- `OPENROUTER_API_KEY`: OpenRouter credential.
- `OPENROUTER_BASE_URL`: defaults to `https://openrouter.ai/api/v1`.
- `OPENROUTER_MODEL`: default UI model, `google/gemini-3.7-flash` by default.
- `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET`: optional Reddit app credentials; anonymous RedditWarp access works but shares stricter rate limits.
- `DATA_FILE`: conversation JSON path.
- `MEMORY_PROVIDER`: `none` or `falkordb`.
- `FALKORDB_URL`: FalkorDB Redis URL.
- `FALKORDB_GRAPH`: defaults to `dexteroot`.
- `PORT`: published web port, `3001` under Compose.

## Observability

Both application containers emit lifecycle logs:

```sh
docker compose logs -f app agent
```

Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `LANGFUSE_BASE_URL` to export web run traces and DSPy generation/tool observations. Compose reaches a host Langfuse instance through `http://host.docker.internal:3000`.

Raw content is excluded by default. Set `LANGFUSE_CAPTURE_CONTENT=true` to capture bounded prompts, outputs, tool arguments, and tool results. Known credential patterns and sensitive fields are redacted, but content capture should remain disabled for data that must not leave the application.

## Verify

```sh
npm test
npm run check
npm run test:agent
docker compose config
```

## API

- `GET /api/health`
- `GET /api/models`
- `GET /api/conversations`
- `POST /api/conversations`
- `GET /api/conversations/:id`
- `POST /api/conversations/:id/messages`
- `GET /api/conversations/:id/memories`

The message endpoint emits `accepted`, `status`, `tool_start`, `tool_end`, `delta`, `done`, or `error` events over Server-Sent Events. The API remains reusable by future clients such as Telegram.
