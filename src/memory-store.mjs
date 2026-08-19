import { randomUUID } from "node:crypto";
import { createClient } from "redis";

function cypherString(value) {
  return JSON.stringify(String(value));
}

function compactValue(value) {
  return Array.isArray(value) && value.length === 2 ? value[1] : value;
}

export class NullMemoryStore {
  async connect() {}
  async close() {}
  async rememberTurn() {}
  async list() {
    return [];
  }
}

export class FalkorMemoryStore {
  constructor({ url = "redis://localhost:6379", graph = "dexteroot", client } = {}) {
    this.graph = graph;
    this.client = client ?? createClient({ url });
    this.client.on?.("error", (error) => console.error("FalkorDB connection error:", error.message));
  }

  async connect() {
    if (!this.client.isOpen) await this.client.connect();
  }

  async close() {
    if (this.client.isOpen) await this.client.quit();
  }

  async rememberTurn({ conversationId, userText, assistantText }) {
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const query = `
      CYPHER conversationId=${cypherString(conversationId)} memoryId=${cypherString(id)} userText=${cypherString(userText)} assistantText=${cypherString(assistantText)} createdAt=${cypherString(createdAt)}
      MERGE (c:Conversation {id: $conversationId})
      CREATE (m:Memory:Episodic {
        id: $memoryId,
        userText: $userText,
        assistantText: $assistantText,
        createdAt: $createdAt
      })
      CREATE (c)-[:HAS_MEMORY]->(m)
      RETURN m.id
    `.replace(/\s+/g, " ").trim();

    await this.connect();
    await this.client.sendCommand(["GRAPH.QUERY", this.graph, query, "--compact"]);
    return { id, conversationId, userText, assistantText, createdAt, type: "episodic" };
  }

  async list(conversationId) {
    const query = `
      CYPHER conversationId=${cypherString(conversationId)}
      MATCH (:Conversation {id: $conversationId})-[:HAS_MEMORY]->(m:Memory)
      RETURN m.id, m.userText, m.assistantText, m.createdAt
      ORDER BY m.createdAt DESC
    `.replace(/\s+/g, " ").trim();

    await this.connect();
    const result = await this.client.sendCommand(["GRAPH.RO_QUERY", this.graph, query, "--compact"]);
    const rows = Array.isArray(result?.[1]) ? result[1] : [];
    return rows.map(([id, userText, assistantText, createdAt]) => ({
      id: compactValue(id),
      conversationId,
      userText: compactValue(userText),
      assistantText: compactValue(assistantText),
      createdAt: compactValue(createdAt),
      type: "episodic",
    }));
  }
}

export function createMemoryStore(environment = process.env) {
  const provider = environment.MEMORY_PROVIDER ?? "none";
  if (provider === "none") return new NullMemoryStore();
  if (provider === "falkordb") {
    return new FalkorMemoryStore({
      url: environment.FALKORDB_URL,
      graph: environment.FALKORDB_GRAPH,
    });
  }
  throw new Error(`Unsupported MEMORY_PROVIDER: ${provider}`);
}
