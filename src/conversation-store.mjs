import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

function now() {
  return new Date().toISOString();
}

export class ConversationStore {
  #conversations = [];
  #ready;
  #writes = Promise.resolve();

  constructor(filePath) {
    this.filePath = filePath;
    this.#ready = this.#load();
  }

  async #load() {
    try {
      const data = JSON.parse(await readFile(this.filePath, "utf8"));
      this.#conversations = Array.isArray(data.conversations) ? data.conversations : [];
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }

  async #save() {
    await mkdir(dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify({ conversations: this.#conversations }, null, 2)}\n`);
    await rename(temporaryPath, this.filePath);
  }

  async #mutate(operation) {
    await this.#ready;
    const result = this.#writes.then(async () => {
      const value = operation();
      await this.#save();
      return value;
    });
    this.#writes = result.catch(() => {});
    return result;
  }

  async list() {
    await this.#ready;
    return this.#conversations
      .map(({ messages, ...conversation }) => ({ ...conversation, messageCount: messages.length }))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async find(id) {
    await this.#ready;
    return structuredClone(this.#conversations.find((conversation) => conversation.id === id) ?? null);
  }

  create() {
    return this.#mutate(() => {
      const timestamp = now();
      const conversation = {
        id: randomUUID(),
        title: "New conversation",
        createdAt: timestamp,
        updatedAt: timestamp,
        messages: [],
      };
      this.#conversations.unshift(conversation);
      return structuredClone(conversation);
    });
  }

  appendMessage(conversationId, { role, text, status = "complete" }) {
    return this.#mutate(() => {
      const conversation = this.#conversations.find(({ id }) => id === conversationId);
      if (!conversation) return null;

      const timestamp = now();
      const message = { id: randomUUID(), role, text, status, createdAt: timestamp };
      conversation.messages.push(message);
      conversation.updatedAt = timestamp;
      if (role === "user" && conversation.title === "New conversation") {
        conversation.title = text.length > 38 ? `${text.slice(0, 38).trim()}…` : text;
      }
      return structuredClone(message);
    });
  }
}
