import assert from "node:assert/strict";
import test from "node:test";

import { configuredModel, isAllowedModel, MODEL_CATALOG } from "../src/models.mjs";

test("exposes the requested OpenRouter models", () => {
  const ids = MODEL_CATALOG.map(({ id }) => id);
  assert.ok(ids.includes("anthropic/claude-opus-5"));
  assert.ok(ids.includes("anthropic/claude-fable-5"));
  assert.ok(ids.includes("openai/gpt-5.6-sol"));
});

test("falls back from an unconfigured model", () => {
  assert.equal(configuredModel("unknown/model"), MODEL_CATALOG[0].id);
  assert.equal(isAllowedModel("unknown/model"), false);
});
