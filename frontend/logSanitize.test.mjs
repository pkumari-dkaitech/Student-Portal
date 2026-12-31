import assert from "node:assert/strict";
import { sanitizeLogMessage } from "./logSanitize.mjs";

assert.match(
  sanitizeLogMessage('{"error":{"message":"Incorrect API key provided: sk-proj-ABC123"}}'),
  /OPENAI_API_KEY/i,
);
assert.equal(sanitizeLogMessage("plain error"), "plain error");
assert.match(sanitizeLogMessage("Bearer sk-proj-secret-token-here"), /redacted/);

console.log("logSanitize.test.mjs: ok");