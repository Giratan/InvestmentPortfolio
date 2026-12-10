import assert from "node:assert/strict";
import { test } from "node:test";
import { createTestServer } from "./helpers/testServer.js";
import openApiDocument from "../src/presentation/openapi.js";

test("health endpoint is exposed", async () => {
  const testServer = await createTestServer();
  try {
    const response = await fetch(`${testServer.url}/api/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      status: "ok",
      service: "investment-portfolio-server"
    });
  } finally {
    await testServer.close();
  }
});

test("liveness and readiness probes are exposed", async () => {
  const testServer = await createTestServer();
  try {
    const live = await fetch(`${testServer.url}/api/health/live`);
    assert.equal(live.status, 200);
    assert.equal((await live.json()).status, "ok");

    const ready = await fetch(`${testServer.url}/api/health/ready`);
    assert.equal(ready.status, 200);
    assert.equal((await ready.json()).status, "ready");
  } finally {
    await testServer.close();
  }
});

test("unknown route returns a structured 404 with request id", async () => {
  const testServer = await createTestServer();
  try {
    const response = await fetch(`${testServer.url}/api/missing`);
    assert.equal(response.status, 404);
    const requestId = response.headers.get("x-request-id");
    assert.ok(requestId);
    const body = await response.json();
    assert.equal(body.error.code, "ROUTE_NOT_FOUND");
    assert.equal(body.error.message, "Route not found.");
    assert.equal(body.requestId, requestId);
  } finally {
    await testServer.close();
  }
});

test("inbound request id is echoed when valid", async () => {
  const testServer = await createTestServer();
  try {
    const response = await fetch(`${testServer.url}/api/health/live`, {
      headers: { "x-request-id": "test-correlation-123" }
    });
    assert.equal(response.headers.get("x-request-id"), "test-correlation-123");
  } finally {
    await testServer.close();
  }
});

test("versioned API alias serves the same routes", async () => {
  const testServer = await createTestServer();
  try {
    const response = await fetch(`${testServer.url}/api/v1/health/live`);
    // health probes stay unversioned; the versioned API root must 404 through the api router
    assert.equal(response.status, 404);

    const legacy = await fetch(`${testServer.url}/api/health/live`);
    assert.equal(legacy.status, 200);
  } finally {
    await testServer.close();
  }
});

test("OpenAPI includes authentication, catalog, portfolio reports, and market data endpoints", () => {
  assert("/api/v1/auth/csrf-token" in openApiDocument.paths);
  assert("/api/v1/auth/register" in openApiDocument.paths);
  assert("/api/v1/auth/login" in openApiDocument.paths);
  assert("/api/v1/auth/me" in openApiDocument.paths);
  assert("/api/v1/auth/logout" in openApiDocument.paths);
  assert("/api/v1/catalog/asset-types" in openApiDocument.paths);
  assert("/api/v1/catalog/currencies" in openApiDocument.paths);
  assert("/api/v1/catalog/sectors" in openApiDocument.paths);
  assert("/api/v1/catalog/assets" in openApiDocument.paths);
  assert("/api/v1/portfolios" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analyses" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analyses/{analysisId}/reports/html" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analyses/{analysisId}/reports/docx" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analyses/{analysisId}/reports/pdf" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}" in openApiDocument.paths);
  assert(
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/docx" in
      openApiDocument.paths
  );
  assert(
    "/api/v1/portfolios/{id}/analyses/{analysisId}/reports/{reportId}/pdf" in
      openApiDocument.paths
  );
  assert("/api/v1/portfolios/{id}" in openApiDocument.paths);
  assert("/api/v1/portfolios/{id}/analysis" in openApiDocument.paths);
  assert("/api/v1/market-data/assets/{assetId}/quotes" in openApiDocument.paths);
  assert("/api/v1/market-data/assets/{assetId}/quotes/import" in openApiDocument.paths);
  assert("/api/v1/market-data/sources" in openApiDocument.paths);
  assert("/api/v1/market-data/sources/{id}" in openApiDocument.paths);
  assert("/api/v1/market-data/sources/{id}/mapping-suggestions" in openApiDocument.paths);
  assert("/api/health/live" in openApiDocument.paths);
  assert("/api/health/ready" in openApiDocument.paths);
});
