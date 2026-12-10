import assert from "node:assert/strict";
import express from "express";
import { test } from "node:test";
import { requireRole } from "../src/presentation/authentication.js";

test("role middleware rejects investors from administrator endpoints", async () => {
  const app = express();
  app.use((request, _response, next) => {
    request.authenticatedUser = {
      id: "investor-id",
      email: "investor@example.test",
      displayName: "Investor",
      role: "INVESTOR"
    };
    next();
  });
  app.get("/admin", requireRole("ADMIN"), (_request, response) => {
    response.status(204).end();
  });

  const server = app.listen(0);
  const address = server.address();
  assert(address && typeof address === "object");

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/admin`);
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.error.code, "INSUFFICIENT_PERMISSIONS");
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});
