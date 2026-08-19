import { LangfuseSpanProcessor } from "@langfuse/otel";
import { startActiveObservation } from "@langfuse/tracing";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

import { logger } from "./logger.mjs";
import { sanitizeTraceContent } from "./trace-content.mjs";

export function createObservability(environment = process.env) {
  const configured = Boolean(environment.LANGFUSE_PUBLIC_KEY && environment.LANGFUSE_SECRET_KEY);
  if (!configured) {
    logger.info("observability.disabled", { reason: "missing_langfuse_credentials" });
    return {
      enabled: false,
      captureContent: false,
      async traceRun(_attributes, operation) {
        return operation(null);
      },
      async flush() {},
      async shutdown() {},
    };
  }

  const captureContent = environment.LANGFUSE_CAPTURE_CONTENT === "true";
  const processor = new LangfuseSpanProcessor();
  const provider = new NodeTracerProvider({ spanProcessors: [processor] });
  provider.register();
  logger.info("observability.enabled", {
    exporter: "langfuse",
    baseUrl: environment.LANGFUSE_BASE_URL,
    captureContent,
  });

  return {
    enabled: true,
    captureContent,
    traceRun({ conversationId, model, inputCharacters, input }, operation) {
      return startActiveObservation(
        "chat-run",
        async (observation) => {
          observation.update({
            input: captureContent ? sanitizeTraceContent({ content: input }) : { characters: inputCharacters },
            metadata: { conversationId, model, captureContent },
          });
          try {
            const output = await operation(observation);
            observation.update({ output: captureContent ? sanitizeTraceContent(output) : output });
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
