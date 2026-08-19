async function json(response) {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? `Request failed with status ${response.status}`);
  return body;
}

export class ApiChatTransport {
  constructor({ baseUrl = "/api" } = {}) {
    this.baseUrl = baseUrl;
  }

  async listModels() {
    return json(await fetch(`${this.baseUrl}/models`));
  }

  async listConversations() {
    return json(await fetch(`${this.baseUrl}/conversations`));
  }

  async getConversation(id) {
    return json(await fetch(`${this.baseUrl}/conversations/${encodeURIComponent(id)}`));
  }

  async createConversation() {
    return json(
      await fetch(`${this.baseUrl}/conversations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
  }

  async *streamReply({ conversationId, message, model, signal }) {
    const response = await fetch(`${this.baseUrl}/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/event-stream" },
      body: JSON.stringify({ content: message, model }),
      signal,
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error ?? `Request failed with status ${response.status}`);
    }
    if (!response.body) throw new Error("The server returned no response body");

    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";
      for (const event of events) {
        const data = event
          .split("\n")
          .find((line) => line.startsWith("data:"))
          ?.slice(5)
          .trim();
        if (!data) continue;
        const parsed = JSON.parse(data);
        if (parsed.type === "error") throw new Error(parsed.message);
        yield parsed;
      }
    }
  }
}
