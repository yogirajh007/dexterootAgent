import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ConversationStore } from "../src/conversation-store.mjs";

test("persists conversations and messages", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "dexteroot-store-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "conversations.json");
  const store = new ConversationStore(file);

  const conversation = await store.create();
  await store.appendMessage(conversation.id, { role: "user", text: "A persisted message" });
  await store.appendMessage(conversation.id, { role: "assistant", text: "A persisted reply" });

  const reloaded = new ConversationStore(file);
  const found = await reloaded.find(conversation.id);
  assert.equal(found.title, "A persisted message");
  assert.deepEqual(found.messages.map(({ role, text }) => ({ role, text })), [
    { role: "user", text: "A persisted message" },
    { role: "assistant", text: "A persisted reply" },
  ]);
  const persisted = await readFile(file, "utf8");
  assert.doesNotThrow(() => JSON.parse(persisted));
});

test("returns null when appending to an unknown conversation", async (context) => {
  const directory = await mkdtemp(join(tmpdir(), "dexteroot-store-"));
  context.after(() => rm(directory, { recursive: true, force: true }));
  const store = new ConversationStore(join(directory, "conversations.json"));

  assert.equal(await store.appendMessage("missing", { role: "user", text: "Hello" }), null);
});
