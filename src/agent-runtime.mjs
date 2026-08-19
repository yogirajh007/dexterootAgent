const TOOL_QUERY_PATTERN =
  /\b(wikipedia|wiki|who (?:is|was|are|were)|what (?:is|was|are|were)|where (?:is|was|are|were)|when (?:did|was|is)|which (?:country|city|person)|tell me about|history of|known for|born|capital of)\b/i;

function messageText(message) {
  return message.text ?? message.content ?? "";
}

export function boundedContext(messages, { maxMessages = 12, maxCharacters = 12_000 } = {}) {
  const selected = [];
  let characters = 0;
  for (let index = messages.length - 1; index >= 0 && selected.length < maxMessages; index -= 1) {
    const text = messageText(messages[index]);
    if (selected.length && characters + text.length > maxCharacters) break;
    const available = Math.max(0, maxCharacters - characters);
    selected.unshift({ role: messages[index].role, text: text.slice(-available) });
    characters += Math.min(text.length, available);
  }
  return selected;
}

export function selectToolNames(message) {
  return TOOL_QUERY_PATTERN.test(message) ? ["wikipedia_search"] : [];
}

function parseArguments(value) {
  if (!value) return {};
  try {
    return JSON.parse(value);
  } catch {
    throw new Error("The model supplied invalid tool arguments");
  }
}

function compactToolResult(result, limit) {
  const text = JSON.stringify(result);
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

export class AgentRuntime {
  constructor({ provider, tools, maxToolCalls = 2, maxToolResultCharacters = 5_000, toolTimeoutMs = 8_000 }) {
    this.provider = provider;
    this.tools = tools;
    this.maxToolCalls = maxToolCalls;
    this.maxToolResultCharacters = maxToolResultCharacters;
    this.toolTimeoutMs = toolTimeoutMs;
  }

  async *stream({ messages, signal }) {
    const context = boundedContext(messages);
    const latest = messageText(context.at(-1) ?? {});
    const selectedNames = selectToolNames(latest);

    if (!selectedNames.length || typeof this.provider.complete !== "function") {
      yield { type: "status", status: "responding" };
      for await (const text of this.provider.stream({ messages: context, signal })) {
        yield { type: "delta", text };
      }
      return;
    }

    yield { type: "status", status: "planning" };
    const decision = await this.provider.complete({
      messages: context,
      tools: this.tools.definitions(selectedNames),
      signal,
    });
    const calls = (decision.toolCalls ?? []).slice(0, this.maxToolCalls);

    if (!calls.length) {
      yield { type: "status", status: "responding" };
      if (decision.content) yield { type: "delta", text: decision.content };
      return;
    }

    const augmented = [
      ...context,
      { role: "assistant", content: decision.content ?? "", tool_calls: calls },
    ];
    for (const call of calls) {
      if (!selectedNames.includes(call.function?.name)) throw new Error("The model requested an unavailable tool");
      yield { type: "tool_start", name: call.function.name };
      const timeoutSignal = AbortSignal.timeout(this.toolTimeoutMs);
      const toolSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
      const result = await this.tools.execute(call.function.name, parseArguments(call.function.arguments), {
        signal: toolSignal,
      });
      augmented.push({
        role: "tool",
        tool_call_id: call.id,
        content: compactToolResult(result, this.maxToolResultCharacters),
      });
      yield { type: "tool_end", name: call.function.name };
    }

    yield { type: "status", status: "responding" };
    for await (const text of this.provider.stream({ messages: augmented, signal })) {
      yield { type: "delta", text };
    }
  }
}
