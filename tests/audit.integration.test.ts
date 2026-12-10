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
  const body = await loginResponse.json() as { csrfToken: string };
  return { cookie: sessionCookie(loginResponse), csrfToken: body.csrfToken };
}

test("auth and user-data changes are recorded and visible to administrators only", async () => {
  const testStart = new Date();
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex");
  const password = "Audit-test-password-123";
  const investorEmail = `audit-investor-${suffix}@example.test`;
  const adminEmail = `audit-admin-${suffix}@example.test`;
  const userIds: string[] = [];
  const entityIds: string[] = [];

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "Audit Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    userIds.push(admin.id);

    // Investor registers through the public API.
    const csrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const guestCookie = sessionCookie(csrfResponse);
    const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
    const registerResponse = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({
        email: investorEmail,
        password,
        displayName: "Audit Investor"
      })
    });
    assert.equal(registerResponse.status, 201);
    const registered = await registerResponse.json() as { user: { id: string } };
    userIds.push(registered.user.id);

    // A failed login is audited without credentials.
    const failedLogin = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({ email: investorEmail, password: "wrong-password-123" })
    });
    assert.equal(failedLogin.status, 401);

    const investorSession = await login(testServer.url, investorEmail, password);
    const investor = await testServer.prisma.user.findUniqueOrThrow({
      where: { email: investorEmail },
      select: { id: true }
    });

    // Admin creates a currency through the catalog API (audited admin change).
    const adminSession = await login(testServer.url, adminEmail, password);
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };
    const currencyCode = `X${suffix.replace(/[^A-Fa-f]/g, "Q").slice(0, 2).toUpperCase()}`;
    const currencyResponse = await fetch(`${testServer.url}/api/catalog/currencies`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ code: currencyCode, name: "Audit Test Currency" })
    });
    assert.equal(currencyResponse.status, 201);
    const currency = await currencyResponse.json() as { item: { id: string } };
    entityIds.push(currency.item.id);

    // Investor creates a portfolio (audited user-data change).
    const assetTypesResponse = await fetch(`${testServer.url}/api/catalog/asset-types`, {
      headers: { cookie: investorSession.cookie }
    });
    const { items: assetTypes } = await assetTypesResponse.json() as {
      items: Array<{ id: string; name: string }>;
    };
    const stockType = assetTypes.find((type) => type.name === "STOCK");
    assert(stockType, "STOCK asset type should be seeded.");

    const assetResponse = await fetch(`${testServer.url}/api/catalog/assets`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        ticker: `AUD${suffix.slice(0, 4).toUpperCase()}`,
        name: "Audit Test Asset",
        assetType: "STOCK",
        currencyId: currency.item.id
      })
    });
    assert.equal(assetResponse.status, 201);
    const asset = await assetResponse.json() as { item: { id: string } };
    entityIds.push(asset.item.id);

    const portfolioResponse = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: investorSession.cookie,
        "x-csrf-token": investorSession.csrfToken
      },
      body: JSON.stringify({
        name: "Audit Portfolio",
        baseCurrencyId: currency.item.id,
        positions: [{
          assetId: asset.item.id,
          quantity: "10",
          weight: "100",
          purchasePrice: "100"
        }]
      })
    });
    assert.equal(portfolioResponse.status, 201);
    const portfolio = await portfolioResponse.json() as { item: { id: string } };
    entityIds.push(portfolio.item.id);

    // The audit endpoint is administrator-only.
    assert.equal(
      (await fetch(`${testServer.url}/api/audit-events`)).status,
      401
    );
    const investorAuditResponse = await fetch(`${testServer.url}/api/audit-events`, {
      headers: { cookie: investorSession.cookie }
    });
    assert.equal(investorAuditResponse.status, 403);

    const adminAuditResponse = await fetch(
      `${testServer.url}/api/audit-events?action=PORTFOLIO_CREATED&userId=${investor.id}`,
      { headers: { cookie: adminSession.cookie } }
    );
    assert.equal(adminAuditResponse.status, 200);
    const auditPage = await adminAuditResponse.json() as {
      items: Array<{
        action: string;
        entityType: string;
        entityId: string | null;
        userId: string | null;
        ipAddress: string | null;
        details: Record<string, unknown> | null;
      }>;
      nextCursor: string | null;
    };
    const portfolioEvent = auditPage.items.find(
      (event) => event.entityId === portfolio.item.id
    );
    assert(portfolioEvent, "PORTFOLIO_CREATED event should be recorded.");
    assert.equal(portfolioEvent.action, "PORTFOLIO_CREATED");
    assert.equal(portfolioEvent.entityType, "Portfolio");
    assert.equal(portfolioEvent.userId, investor.id);
    assert(portfolioEvent.ipAddress, "Audit events should retain the client address.");

    const authEvents = await testServer.prisma.auditEvent.findMany({
      where: {
        OR: [
          { userId: investor.id },
          { entityId: investor.id }
        ],
        action: { in: ["AUTH_REGISTER", "AUTH_LOGIN", "AUTH_LOGIN_FAILED", "AUTH_LOGOUT"] }
      },
      select: { action: true, userId: true, details: true }
    });
    const authActions = authEvents.map((event) => event.action);
    assert(authActions.includes("AUTH_REGISTER"));
    assert(authActions.includes("AUTH_LOGIN"));

    const failedCandidates = await testServer.prisma.auditEvent.findMany({
      where: {
        action: "AUTH_LOGIN_FAILED",
        createdAt: { gte: testStart }
      },
      select: { id: true, details: true }
    });
    const failedEvent = failedCandidates.find(
      (event) =>
        typeof event.details === "object" && event.details !== null &&
        (event.details as Record<string, unknown>).email === investorEmail
    );
    assert(failedEvent, "AUTH_LOGIN_FAILED event should be recorded.");
    const failedDetails = JSON.stringify(failedEvent.details);
    assert.equal(failedDetails.includes(password), false);
    assert.equal(failedDetails.includes("wrong-password"), false);

    const logoutResponse = await fetch(`${testServer.url}/api/auth/logout`, {
      method: "POST",
      headers: {
        cookie: investorSession.cookie,
        "x-csrf-token": investorSession.csrfToken
      }
    });
    assert.equal(logoutResponse.status, 204);
    const logoutEvents = await testServer.prisma.auditEvent.count({
      where: { action: "AUTH_LOGOUT", entityId: investor.id }
    });
    assert.equal(logoutEvents, 1);

    const catalogEvents = await testServer.prisma.auditEvent.count({
      where: {
        action: { in: ["CATALOG_CURRENCY_CREATED", "CATALOG_ASSET_CREATED"] },
        entityId: { in: entityIds }
      }
    });
    assert.equal(catalogEvents, 2);
  } finally {
    await testServer.prisma.auditEvent.deleteMany({
      where: {
        createdAt: { gte: testStart },
        action: "AUTH_LOGIN_FAILED"
      }
    });
    await testServer.prisma.auditEvent.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { entityId: { in: entityIds } },
          { entityId: { in: userIds } }
        ]
      }
    });
    if (entityIds.length > 0) {
      await testServer.prisma.portfolio.deleteMany({
        where: { id: { in: entityIds } }
      });
      await testServer.prisma.asset.deleteMany({
        where: { id: { in: entityIds } }
      });
      await testServer.prisma.currency.deleteMany({
        where: { id: { in: entityIds } }
      });
    }
    if (userIds.length > 0) {
      await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testServer.close();
  }
});
