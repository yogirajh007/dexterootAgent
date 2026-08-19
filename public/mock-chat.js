const DEFAULT_REPLY =
  "This is a mocked response from the Milestone 1 interface. Messages arrive as a stream, using the same small event contract that a real agent API can implement later.";

function abortError() {
  const error = new Error("The response was stopped");
  error.name = "AbortError";
  return error;
}

function wait(milliseconds, signal) {
  if (signal?.aborted) return Promise.reject(abortError());

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function replyFor(message) {
  const normalized = message.trim().toLowerCase();

  if (normalized.includes("milestone")) {
    return "Milestone 1 focuses on the chat experience: a responsive layout, accessible controls, streaming responses, and clear stop, retry, loading, and error states.";
  }

  if (normalized.includes("hello") || normalized.includes("hi")) {
    return "Hello! I am the mocked Dexteroot assistant. The interface is ready; a real agent runtime and persistent conversations will be connected in a later milestone.";
  }

  return DEFAULT_REPLY;
}

export class MockChatTransport {
  constructor({ delayMs = 45 } = {}) {
    this.delayMs = delayMs;
  }

  async *streamReply({ message, signal }) {
    if (!message?.trim()) throw new TypeError("A message is required");
    if (signal?.aborted) throw abortError();

    yield { type: "status", status: "thinking" };
    await wait(this.delayMs * 2, signal);

    if (message.trim() === "/error") {
      throw new Error("Simulated connection failure");
    }

    yield { type: "status", status: "responding" };
    const chunks = replyFor(message).match(/\S+\s*/g) ?? [];

    for (const text of chunks) {
      await wait(this.delayMs, signal);
      yield { type: "delta", text };
    }

    yield { type: "done" };
  }
}
