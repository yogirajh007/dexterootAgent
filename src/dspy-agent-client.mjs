export class DspyAgentClient {
  constructor({ baseUrl = process.env.AGENT_URL ?? "http://localhost:8000", fetchImpl = fetch } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.fetchImpl = fetchImpl;
  }

  async *stream({ conversationId, messages, model, signal }) {
    yield { type: "status", status: "planning" };
    const response = await this.fetchImpl(`${this.baseUrl}/v1/respond`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversation_id: conversationId,
        model,
        messages: messages.map(({ role, text }) => ({ role, text })),
      }),
      signal,
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.detail ?? `DSPy agent returned ${response.status}`);
    }

    const result = await response.json();
    for (const call of result.tool_calls ?? []) {
      yield { type: "tool_start", name: call.name };
      yield { type: "tool_end", name: call.name };
    }
    yield { type: "status", status: "responding" };
    if (!result.answer?.trim()) throw new Error("DSPy agent returned an empty response");
    yield { type: "delta", text: result.answer };
  }
}
