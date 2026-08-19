# Dexteroot Agent Web

Milestone 1 is a dependency-free, mobile-first chat shell with mocked streaming responses. It deliberately contains no model integration, persistence, tools, or memory yet.

## Requirements

- Node.js 20 or newer

## Run

```sh
npm start
```

Open <http://localhost:3000>. For automatic server restarts during development, run `npm run dev`.

## Verify

```sh
npm test
npm run check
```

## Current event contract

The mock transport emits a small sequence of events:

- `{ type: "status", status: "thinking" | "responding" }`
- `{ type: "delta", text: string }`
- `{ type: "done" }`

A later API transport can implement this contract using Server-Sent Events without changing the presentation layer.

Type `/error` in the composer to exercise the recoverable error state.
