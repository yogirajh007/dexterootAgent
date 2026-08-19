import assert from "node:assert/strict";
import test from "node:test";

import { createMemoryStore, FalkorMemoryStore, NullMemoryStore } from "../src/memory-store.mjs";

function fakeClient(result = []) {
  return {
    isOpen: false,
    commands: [],
    on() {},
    async connect() {
      this.isOpen = true;
    },
    async quit() {
      this.isOpen = false;
    },
    async sendCommand(command) {
      this.commands.push(command);
      return result;
    },
  };
}

test("memory is disabled by default", () => {
  assert.ok(createMemoryStore({}) instanceof NullMemoryStore);
});

test("writes an episodic turn to FalkorDB", async () => {
  const client = fakeClient();
  const store = new FalkorMemoryStore({ client, graph: "test" });

  const memory = await store.rememberTurn({
    conversationId: "conversation-1",
    userText: "I prefer concise answers",
    assistantText: "Understood",
  });

  assert.equal(memory.type, "episodic");
  assert.equal(client.commands[0][0], "GRAPH.QUERY");
  assert.equal(client.commands[0][1], "test");
  assert.match(client.commands[0][2], /HAS_MEMORY/);
});

test("maps compact FalkorDB rows", async () => {
  const client = fakeClient([
    ["headers"],
    [[[2, "memory-1"], [2, "Question"], [2, "Answer"], [2, "2025-01-01T00:00:00.000Z"]],],
  ]);
  const store = new FalkorMemoryStore({ client });

  assert.deepEqual(await store.list("conversation-1"), [
    {
      id: "memory-1",
      conversationId: "conversation-1",
      userText: "Question",
      assistantText: "Answer",
      createdAt: "2025-01-01T00:00:00.000Z",
      type: "episodic",
    },
  ]);
});
