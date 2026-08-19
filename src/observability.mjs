import { LangfuseSpanProcessor } from "@langfuse/otel";
import { startActiveObservation } from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

import { logger } from "./logger.mjs";

export function createObservability(environment = process.env) {
  const configured = Boolean(environment.LANGFUSE_PUBLIC_KEY && environment.LANGFUSE_SECRET_KEY);
  if (!configured) {
    logger.info("observability.disabled", { reason: "missing_langfuse_credentials" });
    return {
      enabled: false,
      async traceRun(_attributes, operation) {
        return operation(null);
      },
      async flush() {},
      async shutdown() {},
    };
  }

  const processor = new LangfuseSpanProcessor();
  const provider = new NodeTracerProvider({ spanProcessors: [processor] });
  provider.register();
  logger.info("observability.enabled", { exporter: "langfuse", baseUrl: environment.LANGFUSE_BASE_URL });

  return {
    enabled: true,
    traceRun({ conversationId, inputCharacters }, operation) {
      return startActiveObservation(
        "chat-run",
        async (observation) => {
          observation.update({
            input: { characters: inputCharacters },
            metadata: { conversationId },
          });
          try {
            const output = await operation(observation);
            observation.update({ output });
            return output;
          } catch (error) {
            observation.update({ level: "ERROR", statusMessage: error.message });
            throw error;
          }
        },
        { asType: "agent" },
      );
    },
    flush() {
      return processor.forceFlush();
    },
    async shutdown() {
      await processor.forceFlush();
      await provider.shutdown();
    },
  };
}
