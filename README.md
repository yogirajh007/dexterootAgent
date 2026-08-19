# Dexteroot Agent Web

Milestone 2 provides a mobile-first chat client backed by a persistent HTTP API and either a local mock or OpenRouter as the model provider. Conversations are stored on disk using atomic JSON-file updates. Completed turns can be stored as episodic memories in FalkorDB. Factual questions can use a bounded, read-only Wikipedia tool before the final response. Assistant messages render GitHub-flavored Markdown using DOM construction rather than unsanitized HTML. The app is containerized and keeps both data stores in named volumes.

The durable roadmap is in [`docs/PLAN.md`](docs/PLAN.md), and the tool execution policy is in [`docs/TOOL_CALL_PLAN.md`](docs/TOOL_CALL_PLAN.md).

This intentionally remains a small single-process system. A database and worker queue should be introduced only when concurrent use or long-running tools require them.

## Run locally

Requires Node.js 20 or newer.

```sh
npm start
```

Open <http://localhost:3000>. Conversations are written to `data/conversations.json`.

The mock provider is the default. To use OpenRouter:

```sh
cp .env.example .env
# Set OPENROUTER_API_KEY in .env
set -a; source .env; set +a
AGENT_PROVIDER=openrouter npm start
```

Supported settings:

- `AGENT_PROVIDER`: `mock` or `openrouter`
- `OPENROUTER_API_KEY`: OpenRouter credential
- `OPENROUTER_BASE_URL`: defaults to `https://openrouter.ai/api/v1`
- `OPENROUTER_MODEL`: defaults to `google/gemini-3.7-flash`
- `DATA_FILE`: defaults to `data/conversations.json`
- `MEMORY_PROVIDER`: `none` (local default) or `falkordb`
- `FALKORDB_URL`: defaults to `redis://localhost:6379`
- `FALKORDB_GRAPH`: defaults to `dexteroot`
- `PORT`: defaults to `3000`

## Run in a container

```sh
docker compose up --build
```

Compose reads the same provider variables from the environment, starts FalkorDB, and persists state in the `conversations` and `falkordb-data` volumes. To enable a real provider, export the settings first or use a local `.env` file:

```sh
AGENT_PROVIDER=openrouter OPENROUTER_API_KEY=... docker compose up --build
```

## Observability

The application writes structured JSON lifecycle logs to stdout without including prompts, responses, tool results, or credentials:

```sh
docker compose logs -f app
```

Set `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, and `LANGFUSE_BASE_URL` to export chat-run, model-generation, and tool observations through the official Langfuse OpenTelemetry SDK. Compose defaults the Langfuse endpoint to `http://host.docker.internal:3000`, allowing the app container to reach a Langfuse instance exposed on the host.

Traces contain conversation identifiers, model and tool names, durations, character counts, errors, and token usage when OpenRouter supplies it. Raw textual content is excluded by default. Set `LANGFUSE_CAPTURE_CONTENT=true` to capture bounded system/user/assistant messages, model outputs, tool arguments, and tool results. Known credential patterns and sensitive fields are redacted before export; avoid enabling content capture for chats whose data must not leave the application.

## Verify

```sh
npm test
npm run check
docker compose config
```

## API

- `GET /api/health`
- `GET /api/conversations`
- `POST /api/conversations`
- `GET /api/conversations/:id`
- `POST /api/conversations/:id/messages`
- `GET /api/conversations/:id/memories`

The message endpoint responds as `text/event-stream` with `accepted`, `status`, `tool_start`, `tool_end`, `delta`, `done`, or `error` events. This keeps the browser independent of the model provider and leaves the API reusable by future clients such as Telegram.
