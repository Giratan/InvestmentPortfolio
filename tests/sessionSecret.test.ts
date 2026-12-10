import assert from "node:assert/strict";
import { test } from "node:test";
import { getSessionSecret } from "../src/infrastructure/auth/sessionSecret.js";

test("accepts a secret with at least 32 bytes", () => {
  const secret = "a".repeat(32);
  assert.equal(getSessionSecret(secret), secret);
});

test("rejects missing and short session secrets", () => {
  assert.throws(() => getSessionSecret(null), /at least 32 bytes/);
  assert.throws(() => getSessionSecret("short"), /at least 32 bytes/);
  assert.throws(
    () => getSessionSecret("replace-with-at-least-32-random-characters"),
    /at least 32 bytes/
  );
});
