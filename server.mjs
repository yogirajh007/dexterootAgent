import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { ConversationStore } from "./src/conversation-store.mjs";
import { DspyAgentClient } from "./src/dspy-agent-client.mjs";
import { logger } from "./src/logger.mjs";
import { createMemoryStore } from "./src/memory-store.mjs";
import { configuredModel, isAllowedModel, MODEL_CATALOG } from "./src/models.mjs";
import { createObservability } from "./src/observability.mjs";

const publicDirectory = resolve(fileURLToPath(new URL("./public/", import.meta.url)));
const markedModulePath = resolve(fileURLToPath(new URL("./node_modules/marked/lib/marked.esm.js", import.meta.url)));
const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const dataFile = resolve(process.env.DATA_FILE ?? fileURLToPath(new URL("./data/conversations.json", import.meta.url)));
const store = new ConversationStore(dataFile);
const memoryStore = createMemoryStore();
const observability = createObservability();
const agent = new DspyAgentClient();
const defaultModel = configuredModel(process.env.OPENROUTER_MODEL);

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

function sendJson(response, status, body) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 64 * 1024) throw Object.assign(new Error("Request body is too large"), { status: 413 });
  }
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    throw Object.assign(new Error("Request body must be valid JSON"), { status: 400 });
  }
}

function publicPath(pathname) {
  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  const path = resolve(publicDirectory, relativePath);
  return path.startsWith(publicDirectory + sep) ? path : null;
}

function emit(response, event) {
  if (!response.destroyed && !response.writableEnded) response.write(`data: ${JSON.stringify(event)}\n\n`);
}

async function streamMessage(request, response, conversationId) {
  const body = await readJson(request);
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (!content) {
    sendJson(response, 400, { error: "content is required" });
    return;
  }
  if (content.length > 8000) {
    sendJson(response, 400, { error: "content must not exceed 8000 characters" });
    return;
  }
  const model = body.model ?? defaultModel;
  if (typeof model !== "string" || !isAllowedModel(model)) {
    sendJson(response, 400, { error: "model is not available" });
    return;
  }

  const userMessage = await store.appendMessage(conversationId, { role: "user", text: content });
  if (!userMessage) {
    sendJson(response, 404, { error: "Conversation not found" });
    return;
  }
  const conversation = await store.find(conversationId);
  const controller = new AbortController();
  response.on("close", () => {
    if (!response.writableEnded) controller.abort();
  });

  response.writeHead(200, {
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "content-type": "text/event-stream; charset=utf-8",
    "x-accel-buffering": "no",
    "x-content-type-options": "nosniff",
  });
  emit(response, { type: "accepted", userMessage });
  emit(response, { type: "status", status: "thinking" });

  const runId = randomUUID();
  const startedAt = Date.now();
  let text = "";
  logger.info("run.started", { runId, conversationId, model, inputCharacters: content.length });
  try {
    await observability.traceRun({ conversationId, model, inputCharacters: content.length, input: content }, async (trace) => {
      for await (const event of agent.stream({
        conversationId,
        messages: conversation.messages,
        signal: controller.signal,
        model,
      })) {
        if (event.type === "delta") text += event.text;
        emit(response, event);
      }
      return observability.captureContent
        ? { status: "complete", content: text, runId }
        : { status: "complete", outputCharacters: text.length, runId };
    });
    await store.appendMessage(conversationId, { role: "assistant", text, status: "complete" });
    try {
      await memoryStore.rememberTurn({ conversationId, userText: content, assistantText: text });
    } catch (error) {
      logger.error("memory.write_failed", { runId, conversationId, error: error.message });
    }
    logger.info("run.completed", { runId, conversationId, durationMs: Date.now() - startedAt, outputCharacters: text.length });
    emit(response, { type: "done" });
    void observability.flush().catch((error) => logger.error("observability.flush_failed", { error: error.message }));
  } catch (error) {
    const stopped = error?.name === "AbortError" || controller.signal.aborted;
    const persistedText = text || (stopped ? "Response stopped." : "The response could not be completed.");
    await store.appendMessage(conversationId, {
      role: "assistant",
      text: persistedText,
      status: stopped ? "stopped" : "error",
    });
    logger.error(stopped ? "run.cancelled" : "run.failed", {
      runId,
      conversationId,
      durationMs: Date.now() - startedAt,
      error: error.message,
    });
    if (!stopped) emit(response, { type: "error", message: "The DSPy agent could not complete the response" });
  } finally {
    if (!response.writableEnded) response.end();
  }
}

async function handleApi(request, response, pathname) {
  if (request.method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, { status: "ok" });
    return true;
  }

  if (request.method === "GET" && pathname === "/api/models") {
    sendJson(response, 200, {
      default: defaultModel,
      models: MODEL_CATALOG,
    });
    return true;
  }

  if (request.method === "GET" && pathname === "/api/conversations") {
    sendJson(response, 200, await store.list());
    return true;
  }

  if (request.method === "POST" && pathname === "/api/conversations") {
    await readJson(request);
    sendJson(response, 201, await store.create());
    return true;
  }

  const conversationMatch = pathname.match(/^\/api\/conversations\/([^/]+)$/);
  if (request.method === "GET" && conversationMatch) {
    const conversation = await store.find(decodeURIComponent(conversationMatch[1]));
    sendJson(response, conversation ? 200 : 404, conversation ?? { error: "Conversation not found" });
    return true;
  }

  const messageMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (request.method === "POST" && messageMatch) {
    await streamMessage(request, response, decodeURIComponent(messageMatch[1]));
    return true;
  }

  const memoryMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/memories$/);
  if (request.method === "GET" && memoryMatch) {
    const conversationId = decodeURIComponent(memoryMatch[1]);
    if (!(await store.find(conversationId))) {
      sendJson(response, 404, { error: "Conversation not found" });
      return true;
    }
    sendJson(response, 200, await memoryStore.list(conversationId));
    return true;
  }

  if (pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API endpoint not found" });
    return true;
  }
  return false;
}

async function serveStatic(response, pathname) {
  const path = pathname === "/vendor/marked.esm.js" ? markedModulePath : publicPath(pathname);
  if (!path || !(await stat(path)).isFile()) return false;

  response.writeHead(200, {
    "cache-control": "no-store",
    "content-type": contentTypes[extname(path)] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  });
  createReadStream(path).pipe(response);
  return true;
}

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    if (await handleApi(request, response, pathname)) return;
    if (request.method === "GET" && (await serveStatic(response, pathname))) return;
    sendJson(response, 404, { error: "Not found" });
  } catch (error) {
    if (error?.code === "ENOENT") {
      sendJson(response, 404, { error: "Not found" });
      return;
    }
    logger.error("http.failed", { method: request.method, path: request.url, error: error.message });
    sendJson(response, error.status ?? 500, { error: error.status ? error.message : "Internal server error" });
  }
});

server.listen(port, () => {
  logger.info("server.started", { port, observability: observability.enabled });
});

async function shutdown() {
  logger.info("server.stopping");
  server.close();
  await Promise.all([memoryStore.close(), observability.shutdown()]);
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
