import assert from "node:assert/strict";
import test from "node:test";

import { MockChatTransport } from "../public/mock-chat.js";

async function collect(stream) {
  const events = [];
  for await (const event of stream) events.push(event);
  return events;
}

test("streams status, text deltas, and completion", async () => {
  const transport = new MockChatTransport({ delayMs: 0 });
  const events = await collect(transport.streamReply({ message: "Hello" }));

  assert.equal(events[0].type, "status");
  assert.equal(events.at(-1).type, "done");
  assert.match(
    events.filter((event) => event.type === "delta").map((event) => event.text).join(""),
    /mocked Dexteroot assistant/,
  );
});

test("rejects empty messages", async () => {
  const transport = new MockChatTransport({ delayMs: 0 });
  await assert.rejects(() => collect(transport.streamReply({ message: "  " })), TypeError);
});

test("honors cancellation", async () => {
  const transport = new MockChatTransport({ delayMs: 0 });
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => collect(transport.streamReply({ message: "Hello", signal: controller.signal })),
    { name: "AbortError" },
  );
});
