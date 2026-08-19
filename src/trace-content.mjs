const KEY_PATTERN = /(api[_-]?key|authorization|cookie|password|secret|token)/i;
const SECRET_KEY_PATTERN = /\bsk-(?:or-v1|lf)-[A-Za-z0-9_-]+\b/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/-]+=*\b/gi;
const LABELED_SECRET_PATTERN =
  /((?:api[_ -]?key|authorization|password|secret|token)\s*[:=]\s*)\S+/gi;

function sanitizeString(value, maxStringCharacters) {
  const sanitized = value
    .replace(SECRET_KEY_PATTERN, "[REDACTED]")
    .replace(BEARER_PATTERN, "[REDACTED]")
    .replace(LABELED_SECRET_PATTERN, (_match, label) => `${label}[REDACTED]`);
  if (sanitized.length <= maxStringCharacters) return sanitized;
  return `${sanitized.slice(0, maxStringCharacters)}… [TRUNCATED ${sanitized.length - maxStringCharacters} characters]`;
}

export function sanitizeTraceContent(value, { maxStringCharacters = 12_000, maxDepth = 8 } = {}, depth = 0) {
  if (typeof value === "string") return sanitizeString(value, maxStringCharacters);
  if (value === null || typeof value !== "object") return value;
  if (depth >= maxDepth) return "[TRUNCATED depth]";
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeTraceContent(item, { maxStringCharacters, maxDepth }, depth + 1));
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      KEY_PATTERN.test(key)
        ? "[REDACTED]"
        : sanitizeTraceContent(item, { maxStringCharacters, maxDepth }, depth + 1),
    ]),
  );
}
