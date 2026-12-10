import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { UserRoleName } from "@prisma/client";
import { test } from "node:test";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import { createTestServer } from "./helpers/testServer.js";

function sessionCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert(cookie, "Expected the server to set a session cookie.");
  return cookie;
}

async function login(
  baseUrl: string,
  email: string,
  password: string
): Promise<{ cookie: string; csrfToken: string }> {
  const csrfResponse = await fetch(`${baseUrl}/api/auth/csrf-token`);
  assert.equal(csrfResponse.status, 200);
  const guestCookie = sessionCookie(csrfResponse);
  const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: guestCookie,
      "x-csrf-token": csrfToken
    },
    body: JSON.stringify({ email, password })
  });
  assert.equal(loginResponse.status, 200);
  const loginBody = await loginResponse.json() as { csrfToken: string };
  return { cookie: sessionCookie(loginResponse), csrfToken: loginBody.csrfToken };
}

test("provider configuration is administrator-only and requires approved mappings", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const adminEmail = `provider-admin-${suffix.toLowerCase()}@example.test`;
  const investorEmail = `provider-investor-${suffix.toLowerCase()}@example.test`;
  const password = "Provider-test-password-123";
  const code = `TEST_PROVIDER_${suffix}`;
  const credentialEnvKey = `TEST_QUOTE_API_TOKEN_${suffix}`;
  const previousCredential = process.env[credentialEnvKey];
  let adminId: string | undefined;
  let investorId: string | undefined;
  let providerId: string | undefined;

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "Provider Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    adminId = admin.id;
    const investor = await testServer.prisma.user.create({
      data: {
        email: investorEmail,
        displayName: "Provider Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true }
    });
    investorId = investor.id;

    const sourcesPath = `${testServer.url}/api/market-data/sources`;
    const anonymousList = await fetch(sourcesPath);
    assert.equal(anonymousList.status, 401);

    const adminSession = await login(testServer.url, adminEmail, password);
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };
    const investorSession = await login(testServer.url, investorEmail, password);
    const forbiddenList = await fetch(sourcesPath, {
      headers: { cookie: investorSession.cookie }
    });
    assert.equal(forbiddenList.status, 403);

    const createResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code,
        name: "Test quote provider",
        endpointTemplate: "https://quotes.example.test/v1/{ticker}",
        authType: "BEARER_TOKEN_ENV",
        credentialEnvKey,
        priority: 10,
        pollIntervalSeconds: 60
      })
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json() as {
      item: {
        id: string;
        isEnabled: boolean;
        credentialEnvKey: string | null;
        mappingProfile: unknown;
      };
    };
    providerId = created.item.id;
    assert.equal(created.item.isEnabled, false);
    assert.equal(created.item.credentialEnvKey, credentialEnvKey);
    assert.equal(created.item.mappingProfile, null);
    assert(!JSON.stringify(created).includes("actual-secret-value"));

    const duplicateResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code,
        name: "Duplicate provider",
        endpointTemplate: "https://quotes.example.test/v1/{ticker}"
      })
    });
    assert.equal(duplicateResponse.status, 409);

    const rawSecretResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code: `RAW_SECRET_${suffix}`,
        name: "Raw secret attempt",
        endpointTemplate: "https://quotes.example.test/v1/{ticker}",
        token: "actual-secret-value"
      })
    });
    assert.equal(rawSecretResponse.status, 400);

    const insecureEndpointResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code: `INSECURE_${suffix}`,
        name: "Insecure provider",
        endpointTemplate: "http://quotes.example.test/v1/{ticker}"
      })
    });
    assert.equal(insecureEndpointResponse.status, 400);

    const secretQueryResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code: `QUERY_SECRET_${suffix}`,
        name: "Query secret provider",
        endpointTemplate: "https://quotes.example.test/v1/{ticker}?key=secret"
      })
    });
    assert.equal(secretQueryResponse.status, 400);

    const apiKeyQueryResponse = await fetch(sourcesPath, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        code: `API_KEY_QUERY_${suffix}`,
        name: "API key query provider",
        endpointTemplate: "https://quotes.example.test/v1/{ticker}?api_key=secret"
      })
    });
    assert.equal(apiKeyQueryResponse.status, 400);

    const suggestionResponse = await fetch(
      `${sourcesPath}/${created.item.id}/mapping-suggestions`,
      {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          sample: {
            data: {
              quotes: [{
                timestamp: "2025-01-02T15:04:05.123Z",
                last: "100.25",
                bid: "100.2",
                ask: "100.3"
              }]
            }
          }
        })
      }
    );
    assert.equal(suggestionResponse.status, 200);
    const { suggestion } = await suggestionResponse.json() as {
      suggestion: {
        administratorApprovalRequired: boolean;
        candidates: Array<{
          recordPath: Array<string | number>;
          fields: {
            observedAt?: Array<string | number>;
            lastPrice?: Array<string | number>;
            bidPrice?: Array<string | number>;
            askPrice?: Array<string | number>;
          };
          missingRequiredFields: string[];
        }>;
      };
    };
    assert.equal(suggestion.administratorApprovalRequired, true);
    const candidate = suggestion.candidates[0];
    assert(candidate?.fields.observedAt);
    assert(candidate.fields.lastPrice);
    assert.deepEqual(candidate.missingRequiredFields, []);

    const prematureEnable = await fetch(`${sourcesPath}/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ isEnabled: true })
    });
    assert.equal(prematureEnable.status, 400);

    const mappingProfile = {
      version: 1,
      recordPath: candidate.recordPath,
      observedAtPath: candidate.fields.observedAt,
      lastPricePath: candidate.fields.lastPrice,
      bidPricePath: candidate.fields.bidPrice,
      askPricePath: candidate.fields.askPrice
    };
    const missingCredential = await fetch(`${sourcesPath}/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ mappingProfile, isEnabled: true })
    });
    assert.equal(missingCredential.status, 400);

    process.env[credentialEnvKey] = "test-only-value";
    const approveMapping = await fetch(`${sourcesPath}/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ mappingProfile, isEnabled: true })
    });
    assert.equal(approveMapping.status, 200);
    const approved = await approveMapping.json() as {
      item: { isEnabled: boolean; mappingProfile: { version: number } };
    };
    assert.equal(approved.item.isEnabled, true);
    assert.equal(approved.item.mappingProfile.version, 1);
  } finally {
    if (previousCredential === undefined) {
      delete process.env[credentialEnvKey];
    } else {
      process.env[credentialEnvKey] = previousCredential;
    }
    if (providerId) {
      await testServer.prisma.marketDataSource.deleteMany({ where: { id: providerId } });
    }
    if (adminId) {
      await testServer.prisma.user.deleteMany({ where: { id: adminId } });
    }
    if (investorId) {
      await testServer.prisma.user.deleteMany({ where: { id: investorId } });
    }
    await testServer.close();
  }
});
