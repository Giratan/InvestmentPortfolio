import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { UserRoleName } from "@prisma/client";
import { test } from "node:test";
import type { BenchmarkRateObservationInput } from "../src/application/benchmarkRates/BenchmarkRateTypes.js";
import type { OfficialBenchmarkRateProvider } from "../src/application/ports/OfficialBenchmarkRateProvider.js";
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

function dateDaysAgo(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

test("benchmark rate synchronization and reads are restricted to administrators", async () => {
  let effectiveDate = "";
  const provider: OfficialBenchmarkRateProvider = {
    async fetch(currencyCode, range): Promise<readonly BenchmarkRateObservationInput[]> {
      effectiveDate = range.from;
      const sourceCode = currencyCode === "RUB"
        ? "RUONIA"
        : currencyCode === "USD"
          ? "SOFR"
          : currencyCode === "EUR"
            ? "ESTR"
            : null;
      if (!sourceCode) {
        throw new Error("Unsupported test currency.");
      }
      if (currencyCode !== "RUB" && currencyCode !== "USD" && currencyCode !== "EUR") {
        throw new Error("Unsupported test currency.");
      }
      return [{
        currencyCode,
        sourceCode,
        effectiveDate,
        annualRatePercent: "3.910000",
        sourceUrl: "https://example.test/benchmark-rate"
      }];
    }
  };
  const testServer = await createTestServer(provider);
  const suffix = randomBytes(6).toString("hex");
  const password = "Benchmark-test-password-123";
  const adminEmail = `benchmark-admin-${suffix}@example.test`;
  const investorEmail = `benchmark-investor-${suffix}@example.test`;
  let adminId: string | undefined;
  let investorId: string | undefined;
  let observationDate: string | undefined;

  try {
    await testServer.prisma.currency.findUniqueOrThrow({
      where: { code: "USD" },
      select: { id: true }
    });
    for (let attempt = 0; attempt < 100; attempt++) {
      const candidate = dateDaysAgo(30 + randomBytes(2).readUInt16BE() % 1_700);
      const existing = await testServer.prisma.benchmarkRateObservation.findUnique({
        where: {
          sourceCode_effectiveDate: {
            sourceCode: "SOFR",
            effectiveDate: new Date(`${candidate}T00:00:00.000Z`)
          }
        },
        select: { id: true }
      });
      if (!existing) {
        effectiveDate = candidate;
        observationDate = candidate;
        break;
      }
    }
    assert(effectiveDate, "A free historical date should be available for the test.");
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "Benchmark Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    adminId = admin.id;
    const investor = await testServer.prisma.user.create({
      data: {
        email: investorEmail,
        displayName: "Benchmark Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true }
    });
    investorId = investor.id;

    const endpoint = `${testServer.url}/api/market-data/benchmark-rates/USD`;
    assert.equal((await fetch(`${endpoint}?from=${effectiveDate}&through=${effectiveDate}`)).status, 401);

    const investorSession = await login(testServer.url, investorEmail, password);
    const forbiddenRead = await fetch(
      `${endpoint}?from=${effectiveDate}&through=${effectiveDate}`,
      { headers: { cookie: investorSession.cookie } }
    );
    assert.equal(forbiddenRead.status, 403);

    const adminSession = await login(testServer.url, adminEmail, password);
    const headers = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };
    const syncResponse = await fetch(`${endpoint}/sync`, {
      method: "POST",
      headers,
      body: JSON.stringify({ from: effectiveDate, through: effectiveDate })
    });
    assert.equal(syncResponse.status, 200);
    const syncResult = await syncResponse.json() as {
      currencyCode: string;
      sourceCode: string;
      items: Array<{ effectiveDate: string; annualRatePercent: string }>;
    };
    assert.equal(syncResult.currencyCode, "USD");
    assert.equal(syncResult.sourceCode, "SOFR");
    assert.equal(syncResult.items.length, 1);
    assert.equal(syncResult.items[0]?.effectiveDate, effectiveDate);
    assert.equal(syncResult.items[0]?.annualRatePercent, "3.91");

    const listResponse = await fetch(
      `${endpoint}?from=${effectiveDate}&through=${effectiveDate}`,
      { headers: { cookie: adminSession.cookie } }
    );
    assert.equal(listResponse.status, 200);
    const listResult = await listResponse.json() as {
      items: Array<{ effectiveDate: string; sourceUrl: string }>;
    };
    assert.equal(listResult.items.length, 1);
    assert.equal(listResult.items[0]?.sourceUrl, "https://example.test/benchmark-rate");

    const invalidRange = await fetch(`${endpoint}/sync`, {
      method: "POST",
      headers,
      body: JSON.stringify({ from: "2026-13-40", through: "2026-13-40" })
    });
    assert.equal(invalidRange.status, 400);

  } finally {
    if (observationDate) {
      await testServer.prisma.benchmarkRateObservation.deleteMany({
        where: {
          sourceCode: "SOFR",
          effectiveDate: new Date(`${observationDate}T00:00:00.000Z`)
        }
      });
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
