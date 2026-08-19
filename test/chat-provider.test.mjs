import assert from "node:assert/strict";
import test from "node:test";

import {
  createChatProvider,
  MockChatProvider,
  OpenAIChatProvider,
  OpenRouterChatProvider,
} from "../src/chat-provider.mjs";

async function collect(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks.join("");
}

test("defaults to the mock provider", () => {
  assert.ok(createChatProvider({}) instanceof MockChatProvider);
});

test("requires a key for the OpenRouter provider", () => {
  assert.throws(() => createChatProvider({ AGENT_PROVIDER: "openrouter" }), /OPENROUTER_API_KEY/);
});

test("streams text from an OpenAI-compatible chat completion", async () => {
  let request;
  const fetchImpl = async (url, options) => {
    request = { url, options };
    const encoder = new TextEncoder();
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n'));
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"world"}}]}\n\n'));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      }),
      { status: 200 },
    );
  };
  const provider = new OpenAIChatProvider({ apiKey: "test-key", model: "test-model", fetchImpl });

  const reply = await collect(provider.stream({ messages: [{ role: "user", text: "Hi" }] }));

  assert.equal(reply, "Hello world");
  assert.equal(request.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(JSON.parse(request.options.body).model, "test-model");
  assert.equal(JSON.parse(request.options.body).tool_choice, "none");
  assert.equal(request.options.headers.authorization, "Bearer test-key");
});

test("returns structured model tool calls", async () => {
  let request;
  const provider = new OpenAIChatProvider({
    apiKey: "test-key",
    fetchImpl: async (_url, options) => {
      request = options;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: null,
                tool_calls: [{ id: "call-1", type: "function", function: { name: "lookup", arguments: "{}" } }],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  const result = await provider.complete({ messages: [], tools: [{ type: "function" }] });

  assert.equal(result.toolCalls[0].function.name, "lookup");
  assert.equal(JSON.parse(request.body).tool_choice, "auto");
});

test("disables tool calls for a completion without available tools", async () => {
  let request;
  const provider = new OpenAIChatProvider({
    apiKey: "test-key",
    fetchImpl: async (_url, options) => {
      request = options;
      return new Response(JSON.stringify({ choices: [{ message: { content: "Answer" } }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  await provider.complete({ messages: [], tools: [] });

  assert.equal(JSON.parse(request.body).tool_choice, "none");
});

test("configures OpenRouter defaults and attribution headers", async () => {
  let request;
  const provider = new OpenRouterChatProvider({
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response("data: [DONE]\n\n", { status: 200 });
    },
  });

  await collect(provider.stream({ messages: [{ role: "user", text: "Hi" }] }));

  assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(JSON.parse(request.options.body).model, "google/gemini-3.7-flash");
  assert.equal(request.options.headers["X-OpenRouter-Title"], "Dexteroot Agent");
});
