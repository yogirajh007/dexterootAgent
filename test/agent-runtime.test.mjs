import assert from "node:assert/strict";
import test from "node:test";

import { AgentRuntime, boundedContext, selectToolNames } from "../src/agent-runtime.mjs";
import { ToolRegistry } from "../src/tools/tool-registry.mjs";

async function collect(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

test("captures sanitized model input and output when tracing content is enabled", async () => {
  const observations = [];
  const trace = {
    startObservation(_name, attributes) {
      const updates = [];
      observations.push({ attributes, updates });
      return { update(value) { updates.push(value); }, end() {} };
    },
  };
  const provider = {
    model: "test-model",
    traceMessages(messages) {
      return [{ role: "system", content: "System prompt" }, ...messages];
    },
    async *stream() {
      yield "Rendered answer";
    },
  };
  const runtime = new AgentRuntime({ provider, tools: new ToolRegistry(), captureTraceContent: true });

  await collect(runtime.stream({ messages: [{ role: "user", text: "Hello" }], trace }));

  assert.equal(observations[0].attributes.input.messages[0].content, "System prompt");
  assert.equal(observations[0].updates[0].output.content, "Rendered answer");
});

test("omits tool schemas for ordinary chat", async () => {
  let completed = false;
  const provider = {
    async complete() {
      completed = true;
    },
    async *stream() {
      yield "Direct answer";
    },
  };
  const runtime = new AgentRuntime({ provider, tools: new ToolRegistry() });

  const events = await collect(runtime.stream({ messages: [{ role: "user", text: "Write a short poem" }] }));

  assert.equal(completed, false);
  assert.deepEqual(events.map(({ type }) => type), ["status", "delta"]);
});

test("falls back to a streamed response when a tool decision is empty", async () => {
  let streamed = false;
  const provider = {
    model: "test-model",
    async complete() {
      return { content: "", toolCalls: [] };
    },
    async *stream() {
      streamed = true;
      yield "Fallback answer";
    },
  };
  const wikipedia = {
    name: "wikipedia_search",
    description: "Search Wikipedia",
    parameters: { type: "object" },
    async execute() {},
  };
  const runtime = new AgentRuntime({ provider, tools: new ToolRegistry([wikipedia]) });

  const events = await collect(runtime.stream({ messages: [{ role: "user", text: "What was the result?" }] }));

  assert.equal(streamed, true);
  assert.equal(events.at(-1).text, "Fallback answer");
});

test("executes an allowed Wikipedia call and synthesizes its result", async () => {
  let synthesisMessages;
  let completions = 0;
  const provider = {
    async complete({ messages, tools }) {
      completions += 1;
      if (completions === 1) {
        assert.equal(tools.length, 1);
        return {
          content: "",
          toolCalls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "wikipedia_search", arguments: '{"query":"Ada Lovelace"}' },
            },
          ],
        };
      }
      synthesisMessages = messages;
      return { content: "Ada Lovelace was a mathematician. https://example.test/ada", toolCalls: [] };
    },
    async *stream() {},
  };
  const wikipedia = {
    name: "wikipedia_search",
    description: "Search Wikipedia",
    parameters: { type: "object" },
    async execute({ query }) {
      assert.equal(query, "Ada Lovelace");
      return { results: [{ title: "Ada Lovelace", url: "https://example.test/ada" }] };
    },
  };
  const runtime = new AgentRuntime({ provider, tools: new ToolRegistry([wikipedia]) });

  const events = await collect(runtime.stream({ messages: [{ role: "user", text: "Who was Ada Lovelace?" }] }));

  assert.deepEqual(events.map(({ type }) => type), ["status", "tool_start", "tool_end", "status", "delta"]);
  assert.equal(synthesisMessages.at(-1).role, "tool");
  assert.match(synthesisMessages.at(-1).content, /example\.test/);
});

test("falls back to direct streaming when tool synthesis remains empty", async () => {
  let completions = 0;
  const provider = {
    model: "test-model",
    async complete() {
      completions += 1;
      return completions === 1
        ? {
            content: "",
            toolCalls: [
              { id: "call-1", type: "function", function: { name: "wikipedia_search", arguments: '{"query":"Ada"}' } },
            ],
          }
        : { content: "", toolCalls: [] };
    },
    async *stream() {
      yield "Direct recovery";
    },
  };
  const wikipedia = {
    name: "wikipedia_search",
    description: "Search Wikipedia",
    parameters: { type: "object" },
    async execute() {
      return { results: [] };
    },
  };
  const runtime = new AgentRuntime({ provider, tools: new ToolRegistry([wikipedia]) });

  const events = await collect(runtime.stream({ messages: [{ role: "user", text: "Who was Ada?" }] }));

  assert.equal(events.at(-1).text, "Direct recovery");
});

test("bounds context by message count and characters", () => {
  const messages = Array.from({ length: 20 }, (_, index) => ({ role: "user", text: `${index}`.repeat(20) }));
  const result = boundedContext(messages, { maxMessages: 3, maxCharacters: 50 });

  assert.ok(result.length <= 3);
  assert.ok(result.reduce((total, message) => total + message.text.length, 0) <= 50);
  assert.equal(result.at(-1).text, "19".repeat(20));
});

test("selects Wikipedia only for likely reference questions", () => {
  assert.deepEqual(selectToolNames("What is the capital of Bhutan?"), ["wikipedia_search"]);
  assert.deepEqual(selectToolNames("Refactor this function"), []);
});
