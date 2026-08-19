import assert from "node:assert/strict";
import test from "node:test";

import { sanitizeTraceContent } from "../src/trace-content.mjs";

test("redacts credentials from trace content", () => {
  const fakeKey = ["sk", "or", "v1", "secretvalue"].join("-");
  const sanitized = sanitizeTraceContent({
    content: `Authorization: Bearer private-token and ${fakeKey}`,
    password: "correct horse battery staple",
  });

  assert.doesNotMatch(sanitized.content, /private-token/);
  assert.ok(!sanitized.content.includes(fakeKey));
  assert.equal(sanitized.password, "[REDACTED]");
});

test("truncates oversized trace strings", () => {
  const sanitized = sanitizeTraceContent("abcdefgh", { maxStringCharacters: 4 });

  assert.match(sanitized, /^abcd… \[TRUNCATED 4 characters\]$/);
});
