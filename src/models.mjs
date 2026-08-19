export const MODEL_CATALOG = Object.freeze([
  { id: "google/gemini-3.7-flash", label: "Gemini 3.7 Flash" },
  { id: "anthropic/claude-opus-5", label: "Claude Opus 5" },
  { id: "anthropic/claude-fable-5", label: "Claude Fable 5" },
  { id: "openai/gpt-5.6-sol", label: "GPT-5.6 Sol" },
]);

export function configuredModel(model) {
  return MODEL_CATALOG.some(({ id }) => id === model) ? model : MODEL_CATALOG[0].id;
}

export function isAllowedModel(model) {
  return MODEL_CATALOG.some(({ id }) => id === model);
}
