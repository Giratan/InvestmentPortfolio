import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { AssetTypeName, UserRoleName } from "@prisma/client";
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

test("portfolio operations enforce ownership and exact position invariants", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Portfolio-test-password-123";
  const userIds: string[] = [];
  let currencyId: string | undefined;
  const assetIds: string[] = [];

  try {
    const code = Array.from(randomBytes(3), (byte) =>
      String.fromCharCode(65 + byte % 26)
    ).join("");
    const currency = await testServer.prisma.currency.create({
      data: { code, name: `Portfolio test currency ${suffix}` },
      select: { id: true }
    });
    currencyId = currency.id;

    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const firstAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `P${suffix}`,
        name: "Portfolio test asset one",
        assetTypeId: stockType.id,
        currencyId
      },
      select: { id: true }
    });
    assetIds.push(firstAsset.id);
    const secondAsset = await testServer.prisma.asset.create({
      data: {
        ticker: `Q${suffix}`,
        name: "Portfolio test asset two",
        assetTypeId: stockType.id,
        currencyId
      },
      select: { id: true }
    });
    assetIds.push(secondAsset.id);

    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const firstUser = await testServer.prisma.user.create({
      data: {
        email: `portfolio-owner-${suffix}@example.test`,
        displayName: "Portfolio Owner",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    userIds.push(firstUser.id);
    const secondUser = await testServer.prisma.user.create({
      data: {
        email: `portfolio-other-${suffix}@example.test`,
        displayName: "Other Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    userIds.push(secondUser.id);

    const ownerSession = await login(testServer.url, firstUser.email, password);
    const otherSession = await login(testServer.url, secondUser.email, password);
    const ownerHeaders = {
      "content-type": "application/json",
      cookie: ownerSession.cookie,
      "x-csrf-token": ownerSession.csrfToken
    };

    const unauthenticated = await fetch(`${testServer.url}/api/portfolios`);
    assert.equal(unauthenticated.status, 401);

    const invalidWeights = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Invalid portfolio",
        baseCurrencyId: currencyId,
        positions: [
          { assetId: firstAsset.id, quantity: "1", weight: "45", purchasePrice: "50" },
          { assetId: secondAsset.id, quantity: "1", weight: "50", purchasePrice: "50" }
        ]
      })
    });
    assert.equal(invalidWeights.status, 400);

    const duplicatePosition = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Duplicate position portfolio",
        baseCurrencyId: currencyId,
        positions: [
          { assetId: firstAsset.id, quantity: "1", weight: "50", purchasePrice: "50" },
          { assetId: ` ${firstAsset.id} `, quantity: "1", weight: "50", purchasePrice: "50" }
        ]
      })
    });
    assert.equal(duplicatePosition.status, 400);

    for (const invalidPosition of [
      { assetId: firstAsset.id, quantity: "0", weight: "100", purchasePrice: "50" },
      { assetId: firstAsset.id, quantity: "1", weight: "100", purchasePrice: "0" }
    ]) {
      const invalidDecimalResponse: Response = await fetch(`${testServer.url}/api/portfolios`, {
        method: "POST",
        headers: ownerHeaders,
        body: JSON.stringify({
          name: "Invalid decimal portfolio",
          baseCurrencyId: currencyId,
          positions: [invalidPosition]
        })
      });
      assert.equal(invalidDecimalResponse.status, 400);
    }

    await testServer.prisma.asset.update({
      where: { id: firstAsset.id },
      data: { isActive: false }
    });
    const inactiveAsset = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Inactive asset portfolio",
        baseCurrencyId: currencyId,
        positions: [{
          assetId: firstAsset.id,
          quantity: "1",
          weight: "100",
          purchasePrice: "50"
        }]
      })
    });
    assert.equal(inactiveAsset.status, 404);
    await testServer.prisma.asset.update({
      where: { id: firstAsset.id },
      data: { isActive: true }
    });

    const createResponse = await fetch(`${testServer.url}/api/portfolios`, {
      method: "POST",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Long-term portfolio",
        baseCurrencyId: currencyId,
        positions: [{
          assetId: firstAsset.id,
          quantity: "2.50000000",
          weight: "100.0000",
          purchasePrice: "125.25000000",
          acquiredAt: "2025-01-02T03:04:05.000Z"
        }]
      })
    });
    assert.equal(createResponse.status, 201);
    assert.equal(createResponse.headers.get("cache-control"), "no-store");
    const created = await createResponse.json() as {
      item: {
        id: string;
        name: string;
        positions: Array<{ quantity: string; weight: string; purchasePrice: string }>;
      };
    };
    assert.equal(created.item.name, "Long-term portfolio");
    assert.equal(created.item.positions[0]?.quantity, "2.5");
    assert.equal(created.item.positions[0]?.weight, "100");
    const portfolioId = created.item.id;

    const otherUserRead = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      headers: { cookie: otherSession.cookie }
    });
    assert.equal(otherUserRead.status, 404);
    const otherUserUpdate = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: otherSession.cookie,
        "x-csrf-token": otherSession.csrfToken
      },
      body: JSON.stringify({
        name: "Unauthorized update",
        baseCurrencyId: currencyId,
        positions: [{
          assetId: firstAsset.id,
          quantity: "1",
          weight: "100",
          purchasePrice: "50"
        }]
      })
    });
    assert.equal(otherUserUpdate.status, 404);
    const otherUserDelete = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      method: "DELETE",
      headers: {
        cookie: otherSession.cookie,
        "x-csrf-token": otherSession.csrfToken
      }
    });
    assert.equal(otherUserDelete.status, 404);
    const otherUserList = await fetch(`${testServer.url}/api/portfolios`, {
      headers: { cookie: otherSession.cookie }
    });
    assert.deepEqual(await otherUserList.json(), { items: [] });

    const updatedResponse = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      method: "PUT",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Balanced portfolio",
        baseCurrencyId: currencyId,
        positions: [
          { assetId: firstAsset.id, quantity: "3.25", weight: "60", purchasePrice: "125.25" },
          { assetId: secondAsset.id, quantity: "1.5", weight: "40", purchasePrice: "90" }
        ]
      })
    });
    assert.equal(updatedResponse.status, 200);
    const updated = await updatedResponse.json() as {
      item: { name: string; positions: Array<{ weight: string }> };
    };
    assert.equal(updated.item.name, "Balanced portfolio");
    assert.deepEqual(updated.item.positions.map(({ weight }) => weight), ["60", "40"]);

    const invalidUpdate = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      method: "PUT",
      headers: ownerHeaders,
      body: JSON.stringify({
        name: "Must not be saved",
        baseCurrencyId: currencyId,
        positions: [{
          assetId: firstAsset.id,
          quantity: "3",
          weight: "99.9999",
          purchasePrice: "125.25"
        }]
      })
    });
    assert.equal(invalidUpdate.status, 400);
    const unchanged = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolioId },
      select: { name: true, positions: { select: { weight: true } } }
    });
    assert.equal(unchanged.name, "Balanced portfolio");
    assert.deepEqual(unchanged.positions.map(({ weight }) => weight.toString()), ["60", "40"]);

    const deleteResponse = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      method: "DELETE",
      headers: {
        cookie: ownerSession.cookie,
        "x-csrf-token": ownerSession.csrfToken
      }
    });
    assert.equal(deleteResponse.status, 204);
    const deleted = await testServer.prisma.portfolio.findUniqueOrThrow({
      where: { id: portfolioId },
      select: { deletedAt: true }
    });
    assert(deleted.deletedAt);
    const deletedRead = await fetch(`${testServer.url}/api/portfolios/${portfolioId}`, {
      headers: { cookie: ownerSession.cookie }
    });
    assert.equal(deletedRead.status, 404);
    const ownerListAfterDelete = await fetch(`${testServer.url}/api/portfolios`, {
      headers: { cookie: ownerSession.cookie }
    });
    assert.deepEqual(await ownerListAfterDelete.json(), { items: [] });
  } finally {
    if (userIds.length > 0) {
      await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (assetIds.length > 0) {
      await testServer.prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
    }
    if (currencyId) {
      await testServer.prisma.currency.deleteMany({ where: { id: currencyId } });
    }
    await testServer.close();
  }
});
