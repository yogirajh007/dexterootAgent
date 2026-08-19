import assert from "node:assert/strict";
import test from "node:test";

import { DspyAgentClient } from "../src/dspy-agent-client.mjs";

async function collect(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

test("forwards bounded chat data and maps a DSPy response to events", async () => {
  let request;
  const client = new DspyAgentClient({
    baseUrl: "http://agent.test",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(
        JSON.stringify({
          answer: "A sourced answer",
          tool_calls: [{ name: "wikipedia_search", arguments: { query: "Ada" } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  const events = await collect(
    client.stream({
      conversationId: "conversation-1",
      model: "anthropic/claude-opus-5",
      messages: [{ role: "user", text: "Who is Ada?" }],
    }),
  );

  assert.equal(request.url, "http://agent.test/v1/respond");
  assert.equal(JSON.parse(request.options.body).model, "anthropic/claude-opus-5");
  assert.deepEqual(events.map(({ type }) => type), ["status", "tool_start", "tool_end", "status", "delta"]);
  assert.equal(events.at(-1).text, "A sourced answer");
});

test("surfaces DSPy service errors", async () => {
  const client = new DspyAgentClient({
    fetchImpl: async () => new Response(JSON.stringify({ detail: "Agent failed" }), { status: 502 }),
  });

  await assert.rejects(
    () => collect(client.stream({ conversationId: "conversation-1", model: "model", messages: [] })),
    /Agent failed/,
  );
});
