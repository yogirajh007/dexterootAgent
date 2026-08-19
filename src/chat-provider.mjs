const MOCK_REPLY =
  "This response came through the persisted agent API. Configure AGENT_PROVIDER=openrouter and provide OPENROUTER_API_KEY to use OpenRouter.";

function wait(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class MockChatProvider {
  async *stream({ signal }) {
    for (const text of MOCK_REPLY.match(/\S+\s*/g) ?? []) {
      await wait(35, signal);
      yield text;
    }
  }
}

export class OpenAIChatProvider {
  constructor({
    apiKey,
    baseUrl = "https://api.openai.com/v1",
    model = "gpt-4o-mini",
    headers = {},
    fetchImpl = fetch,
  }) {
    if (!apiKey) throw new Error("An API key is required for the configured model provider");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.model = model;
    this.headers = headers;
    this.fetchImpl = fetchImpl;
  }

  async *stream({ messages, signal }) {
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
        ...this.headers,
      },
      body: JSON.stringify({
        model: this.model,
        stream: true,
        messages: [
          { role: "system", content: "You are Dexteroot, a concise and helpful assistant." },
          ...messages.map(({ role, text }) => ({ role, content: text })),
        ],
      }),
      signal,
    });

    if (!response.ok) {
      const details = (await response.text()).slice(0, 500);
      throw new Error(`Model provider returned ${response.status}: ${details}`);
    }
    if (!response.body) throw new Error("Model provider returned no response body");

    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const value = line.trim();
        if (!value.startsWith("data:")) continue;
        const data = value.slice(5).trim();
        if (!data || data === "[DONE]") continue;
        const text = JSON.parse(data).choices?.[0]?.delta?.content;
        if (text) yield text;
      }
    }
  }
}

export class OpenRouterChatProvider extends OpenAIChatProvider {
  constructor({ apiKey, baseUrl = "https://openrouter.ai/api/v1", model = "openai/gpt-4o-mini", fetchImpl }) {
    super({
      apiKey,
      baseUrl,
      model,
      fetchImpl,
      headers: {
        "HTTP-Referer": "https://github.com/dexteroot-agent",
        "X-OpenRouter-Title": "Dexteroot Agent",
      },
    });
  }
}

export function createChatProvider(environment = process.env) {
  const provider = environment.AGENT_PROVIDER ?? "mock";
  if (provider === "mock") return new MockChatProvider();
  if (provider === "openrouter") {
    if (!environment.OPENROUTER_API_KEY) {
      throw new Error("OPENROUTER_API_KEY is required when AGENT_PROVIDER=openrouter");
    }
    return new OpenRouterChatProvider({
      apiKey: environment.OPENROUTER_API_KEY,
      baseUrl: environment.OPENROUTER_BASE_URL,
      model: environment.OPENROUTER_MODEL,
    });
  }
  if (provider === "openai") {
    return new OpenAIChatProvider({
      apiKey: environment.OPENAI_API_KEY,
      baseUrl: environment.OPENAI_BASE_URL,
      model: environment.OPENAI_MODEL,
    });
  }
  throw new Error(`Unsupported AGENT_PROVIDER: ${provider}`);
}
