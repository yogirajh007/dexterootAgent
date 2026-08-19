import { logger } from "./logger.mjs";
import { sanitizeTraceContent } from "./trace-content.mjs";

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

function usageDetails(usage) {
  if (!usage) return undefined;
  return {
    input: usage.prompt_tokens,
    output: usage.completion_tokens,
    total: usage.total_tokens,
  };
}

function endWithError(observation, error) {
  observation?.update({ level: "ERROR", statusMessage: error.message });
  observation?.end();
}

export class AgentRuntime {
  constructor({
    provider,
    tools,
    captureTraceContent = false,
    maxToolCalls = 2,
    maxToolResultCharacters = 5_000,
    toolTimeoutMs = 8_000,
  }) {
    this.provider = provider;
    this.tools = tools;
    this.captureTraceContent = captureTraceContent;
    this.maxToolCalls = maxToolCalls;
    this.maxToolResultCharacters = maxToolResultCharacters;
    this.toolTimeoutMs = toolTimeoutMs;
  }

  #traceInput(messages, tools = []) {
    if (!this.captureTraceContent) return { messageCount: messages.length, toolCount: tools.length };
    const providerMessages = this.provider.traceMessages?.(messages) ?? messages;
    return sanitizeTraceContent({ messages: providerMessages, tools });
  }

  #traceCompletion(result) {
    if (!this.captureTraceContent) {
      return { contentCharacters: result.content.length, toolCalls: result.toolCalls.map((call) => call.function?.name) };
    }
    return sanitizeTraceContent({ content: result.content, toolCalls: result.toolCalls });
  }

  async #completeModel({ messages, tools, signal, trace, phase = "decision" }) {
    const startedAt = Date.now();
    const observation = trace?.startObservation(
      `model-${phase}`,
      {
        model: this.provider.model ?? "unknown",
        input: this.#traceInput(messages, tools),
      },
      { asType: "generation" },
    );
    logger.info("model.started", { phase, model: this.provider.model ?? "unknown" });
    try {
      const result = await this.provider.complete({ messages, tools, signal });
      observation?.update({
        output: this.#traceCompletion(result),
        ...(result.usage ? { usageDetails: usageDetails(result.usage) } : {}),
      });
      observation?.end();
      logger.info("model.completed", { phase, durationMs: Date.now() - startedAt });
      return result;
    } catch (error) {
      endWithError(observation, error);
      logger.error("model.failed", { phase, durationMs: Date.now() - startedAt, error: error.message });
      throw error;
    }
  }

  async *#streamModel({ messages, signal, trace, phase }) {
    const startedAt = Date.now();
    const observation = trace?.startObservation(
      "model-response",
      { model: this.provider.model ?? "unknown", input: { phase, ...this.#traceInput(messages) } },
      { asType: "generation" },
    );
    logger.info("model.started", { phase, model: this.provider.model ?? "unknown" });
    let characters = 0;
    let capturedOutput = "";
    let usage;
    try {
      for await (const text of this.provider.stream({ messages, signal, onUsage: (value) => (usage = value) })) {
        characters += text.length;
        if (this.captureTraceContent && capturedOutput.length < 12_000) {
          capturedOutput += text.slice(0, 12_000 - capturedOutput.length);
        }
        yield text;
      }
      if (!characters) {
        const error = new Error("Model provider returned an empty response");
        error.code = "EMPTY_MODEL_RESPONSE";
        throw error;
      }
      observation?.update({
        output: this.captureTraceContent
          ? sanitizeTraceContent({ content: capturedOutput, characters, truncated: characters > capturedOutput.length })
          : { characters },
        ...(usage ? { usageDetails: usageDetails(usage) } : {}),
      });
      observation?.end();
      logger.info("model.completed", { phase, durationMs: Date.now() - startedAt, outputCharacters: characters });
    } catch (error) {
      endWithError(observation, error);
      logger.error("model.failed", { phase, durationMs: Date.now() - startedAt, error: error.message });
      throw error;
    }
  }

  async *stream({ messages, signal, trace }) {
    const context = boundedContext(messages);
    const latest = messageText(context.at(-1) ?? {});
    const selectedNames = selectToolNames(latest);
    logger.info("agent.routed", { messageCount: context.length, tools: selectedNames });

    if (!selectedNames.length || typeof this.provider.complete !== "function") {
      yield { type: "status", status: "responding" };
      for await (const text of this.#streamModel({ messages: context, signal, trace, phase: "direct" })) {
        yield { type: "delta", text };
      }
      return;
    }

    yield { type: "status", status: "planning" };
    const decision = await this.#completeModel({
      messages: context,
      tools: this.tools.definitions(selectedNames),
      signal,
      trace,
    });
    const calls = (decision.toolCalls ?? []).slice(0, this.maxToolCalls);

    if (!calls.length) {
      yield { type: "status", status: "responding" };
      if (decision.content) {
        yield { type: "delta", text: decision.content };
        return;
      }
      for await (const text of this.#streamModel({ messages: context, signal, trace, phase: "empty-decision-fallback" })) {
        yield { type: "delta", text };
      }
      return;
    }

    const augmented = [
      ...context,
      { role: "assistant", content: decision.content ?? "", tool_calls: calls },
    ];
    for (const call of calls) {
      if (!selectedNames.includes(call.function?.name)) throw new Error("The model requested an unavailable tool");
      const input = parseArguments(call.function.arguments);
      const startedAt = Date.now();
      const observation = trace?.startObservation(
        call.function.name,
        {
          input: this.captureTraceContent
            ? sanitizeTraceContent(input)
            : { argumentNames: Object.keys(input) },
        },
        { asType: "tool" },
      );
      logger.info("tool.started", { tool: call.function.name });
      yield { type: "tool_start", name: call.function.name };
      try {
        const timeoutSignal = AbortSignal.timeout(this.toolTimeoutMs);
        const toolSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
        const result = await this.tools.execute(call.function.name, input, { signal: toolSignal });
        const compactResult = compactToolResult(result, this.maxToolResultCharacters);
        augmented.push({ role: "tool", tool_call_id: call.id, content: compactResult });
        observation?.update({
          output: this.captureTraceContent
            ? sanitizeTraceContent(result, { maxStringCharacters: this.maxToolResultCharacters })
            : { characters: compactResult.length },
        });
        observation?.end();
        logger.info("tool.completed", {
          tool: call.function.name,
          durationMs: Date.now() - startedAt,
          outputCharacters: compactResult.length,
        });
        yield { type: "tool_end", name: call.function.name };
      } catch (error) {
        endWithError(observation, error);
        logger.error("tool.failed", { tool: call.function.name, durationMs: Date.now() - startedAt, error: error.message });
        throw error;
      }
    }

    yield { type: "status", status: "responding" };
    const synthesis = await this.#completeModel({
      messages: augmented,
      tools: [],
      signal,
      trace,
      phase: "tool-synthesis",
    });
    if (synthesis.content) {
      yield { type: "delta", text: synthesis.content };
      return;
    }

    logger.info("model.fallback", { reason: "empty_tool_synthesis" });
    for await (const text of this.#streamModel({
      messages: context,
      signal,
      trace,
      phase: "direct-after-tool-failure",
    })) {
      yield { type: "delta", text };
    }
  }
}
