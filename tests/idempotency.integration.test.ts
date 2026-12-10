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

const CSV_HEADER = "tradeDate,openPrice,closePrice,highPrice,lowPrice,volume";

function csvFor(date: string): string {
  return `${CSV_HEADER}\n${date},100,101,102,99,1000\n`;
}

test("idempotency key replays stored response and rejects payload reuse", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(8).toString("hex");
  const password = "Idempotency-test-password-123";
  const key = `idem-${suffix}`;

  try {
    const currency = await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "RUB" },
      select: { id: true }
    });
    const stockType = await testServer.prisma.assetType.findUniqueOrThrow({
      where: { name: AssetTypeName.STOCK },
      select: { id: true }
    });
    const asset = await testServer.prisma.asset.create({
      data: {
        ticker: `IDEM${suffix}`,
        name: "Idempotency test asset",
        assetTypeId: stockType.id,
        currencyId: currency.id
      },
      select: { id: true }
    });
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const user = await testServer.prisma.user.create({
      data: {
        email: `idempotency-${suffix}@example.test`,
        displayName: "Idempotency user",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true, email: true }
    });
    const session = await login(testServer.url, user.email, password);
    const importUrl = `${testServer.url}/api/assets/${asset.id}/private-quotes/import`;
    const csvA = csvFor("2025-03-03");
    const csvB = csvFor("2025-03-04");
    const post = (csv: string, idempotencyKey?: string) => fetch(importUrl, {
      method: "POST",
      headers: {
        "content-type": "text/csv; charset=utf-8",
        cookie: session.cookie,
        "x-csrf-token": session.csrfToken,
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {})
      },
      body: csv
    });

    const first = await post(csvA, key);
    assert.equal(first.status, 200);
    const firstBody = await first.json();

    const replay = await post(csvA, key);
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), firstBody);

    const auditCount = await testServer.prisma.auditEvent.count({
      where: {
        userId: user.id,
        action: "PRIVATE_QUOTE_IMPORT",
        entityId: asset.id
      }
    });
    assert.equal(auditCount, 1, "Replay must not record a second audit event.");

    const reused = await post(csvB, key);
    assert.equal(reused.status, 422);
    const reusedBody = await reused.json() as { error: { code: string } };
    assert.equal(reusedBody.error.code, "IDEMPOTENCY_KEY_REUSED");

    const noKey = await post(csvB);
    assert.equal(noKey.status, 200);
  } finally {
    await testServer.close();
  }
});
