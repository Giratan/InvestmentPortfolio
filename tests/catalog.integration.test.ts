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

test("catalog reads require login; administration is restricted to ADMIN", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex").toUpperCase();
  const adminEmail = `catalog-admin-${suffix.toLowerCase()}@example.test`;
  const investorEmail = `catalog-investor-${suffix.toLowerCase()}@example.test`;
  const adminPassword = "Catalog-admin-password-123";
  let adminId: string | undefined;
  let investorId: string | undefined;
  let currencyCode: string | undefined;
  let sectorName: string | undefined;
  let ticker: string | undefined;

  try {
    const adminHash = await new Argon2PasswordHasher().hash(adminPassword);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "Catalog Admin",
        passwordHash: adminHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    adminId = admin.id;
    const adminSession = await login(testServer.url, adminEmail, adminPassword);
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };

    const unauthenticatedResponse = await fetch(`${testServer.url}/api/catalog/currencies`);
    assert.equal(unauthenticatedResponse.status, 401);

    const assetTypesResponse = await fetch(`${testServer.url}/api/catalog/asset-types`, {
      headers: { cookie: adminSession.cookie }
    });
    assert.equal(assetTypesResponse.status, 200);
    const assetTypes = await assetTypesResponse.json() as {
      items: Array<{ name: string }>;
    };
    assert.deepEqual(assetTypes.items.map(({ name }) => name).sort(), [
      "BOND",
      "ETF",
      "FUND",
      "OTHER",
      "STOCK"
    ]);

    currencyCode = Array.from(randomBytes(3), (byte) => String.fromCharCode(65 + byte % 26)).join("");
    const currencyResponse = await fetch(`${testServer.url}/api/catalog/currencies`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ code: currencyCode.toLowerCase(), name: "Test currency" })
    });
    assert.equal(currencyResponse.status, 201);
    const currencyBody = await currencyResponse.json() as { item: { id: string; code: string } };
    assert.equal(currencyBody.item.code, currencyCode);

    const duplicateCurrencyResponse = await fetch(`${testServer.url}/api/catalog/currencies`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ code: currencyCode, name: "Duplicate currency" })
    });
    assert.equal(duplicateCurrencyResponse.status, 409);

    sectorName = `Catalog test sector ${suffix}`;
    const sectorResponse = await fetch(`${testServer.url}/api/catalog/sectors`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({ name: sectorName })
    });
    assert.equal(sectorResponse.status, 201);
    const sectorBody = await sectorResponse.json() as { item: { id: string } };

    ticker = `T${suffix}`;
    const assetResponse = await fetch(`${testServer.url}/api/catalog/assets`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        ticker: ticker.toLowerCase(),
        name: "Catalog test asset",
        assetType: "STOCK",
        currencyId: currencyBody.item.id,
        sectorId: sectorBody.item.id
      })
    });
    assert.equal(assetResponse.status, 201);
    const assetBody = await assetResponse.json() as {
      item: { id: string; ticker: string; currency: { code: string }; sector: { name: string } };
    };
    assert.equal(assetBody.item.ticker, ticker);
    assert.equal(assetBody.item.currency.code, currencyCode);
    assert.equal(assetBody.item.sector.name, sectorName);

    const missingReferenceResponse = await fetch(`${testServer.url}/api/catalog/assets`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        ticker: `M${suffix}`,
        name: "Missing reference asset",
        assetType: "STOCK",
        currencyId: "missing-currency"
      })
    });
    assert.equal(missingReferenceResponse.status, 404);

    const invalidStatusResponse = await fetch(
      `${testServer.url}/api/catalog/assets/${assetBody.item.id}/active`,
      {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({ isActive: "false" })
      }
    );
    assert.equal(invalidStatusResponse.status, 400);

    const deactivateResponse = await fetch(
      `${testServer.url}/api/catalog/assets/${assetBody.item.id}/active`,
      {
        method: "PATCH",
        headers: adminHeaders,
        body: JSON.stringify({ isActive: false })
      }
    );
    assert.equal(deactivateResponse.status, 200);

    const defaultAssetList = await fetch(
      `${testServer.url}/api/catalog/assets?search=${ticker}`,
      { headers: { cookie: adminSession.cookie } }
    );
    const activeAssets = await defaultAssetList.json() as { items: Array<{ id: string }> };
    assert.equal(activeAssets.items.length, 0);

    const inactiveAssetList = await fetch(
      `${testServer.url}/api/catalog/assets?search=${ticker}&includeInactive=true`,
      { headers: { cookie: adminSession.cookie } }
    );
    const inactiveAssets = await inactiveAssetList.json() as { items: Array<{ id: string }> };
    assert.equal(inactiveAssets.items[0]?.id, assetBody.item.id);

    const investorCsrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const investorGuestCookie = sessionCookie(investorCsrfResponse);
    const { csrfToken: investorCsrfToken } = await investorCsrfResponse.json() as {
      csrfToken: string;
    };
    const registrationResponse = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: investorGuestCookie,
        "x-csrf-token": investorCsrfToken
      },
      body: JSON.stringify({
        email: investorEmail,
        password: "Catalog-investor-password-123",
        displayName: "Catalog Investor"
      })
    });
    assert.equal(registrationResponse.status, 201);
    const registeredInvestor = await registrationResponse.json() as { user: { id: string } };
    investorId = registeredInvestor.user.id;
    const investorSession = await login(
      testServer.url,
      investorEmail,
      "Catalog-investor-password-123"
    );

    const investorCurrencyList = await fetch(`${testServer.url}/api/catalog/currencies`, {
      headers: { cookie: investorSession.cookie }
    });
    assert.equal(investorCurrencyList.status, 200);

    const investorWriteResponse = await fetch(`${testServer.url}/api/catalog/sectors`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: investorSession.cookie,
        "x-csrf-token": investorSession.csrfToken
      },
      body: JSON.stringify({ name: `Unauthorized ${suffix}` })
    });
    assert.equal(investorWriteResponse.status, 403);

    const investorInactiveList = await fetch(
      `${testServer.url}/api/catalog/assets?includeInactive=true`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(investorInactiveList.status, 403);

    const invalidCursorResponse = await fetch(
      `${testServer.url}/api/catalog/assets?cursor=missing-asset`,
      { headers: { cookie: adminSession.cookie } }
    );
    assert.equal(invalidCursorResponse.status, 400);
  } finally {
    if (ticker) {
      await testServer.prisma.asset.deleteMany({ where: { ticker } });
    }
    if (currencyCode) {
      await testServer.prisma.currency.deleteMany({ where: { code: currencyCode } });
    }
    if (sectorName) {
      await testServer.prisma.sector.deleteMany({ where: { name: sectorName } });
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
