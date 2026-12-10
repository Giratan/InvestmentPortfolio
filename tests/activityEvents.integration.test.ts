import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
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
): Promise<{ cookie: string }> {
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
  return { cookie: sessionCookie(loginResponse) };
}

test("users can read only their own activity events", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex");
  const password = "Activity-test-password-123";
  const userIds: string[] = [];

  try {
    const firstEmail = `activity-a-${suffix}@example.test`;
    const secondEmail = `activity-b-${suffix}@example.test`;

    for (const email of [firstEmail, secondEmail]) {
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
        body: JSON.stringify({ email, password, displayName: "Activity User" })
      });
      assert.equal(registerResponse.status, 201);
      const registered = await registerResponse.json() as { user: { id: string } };
      userIds.push(registered.user.id);
    }

    const secondUser = await testServer.prisma.user.findUniqueOrThrow({
      where: { email: secondEmail },
      select: { id: true }
    });
    const secondSession = await login(testServer.url, secondEmail, password);

    assert.equal((await fetch(`${testServer.url}/api/activity-events`)).status, 401);

    const firstUser = await testServer.prisma.user.findUniqueOrThrow({
      where: { email: firstEmail },
      select: { id: true }
    });
    const firstSession = await login(testServer.url, firstEmail, password);

    const activityResponse = await fetch(
      `${testServer.url}/api/activity-events?limit=100`,
      { headers: { cookie: firstSession.cookie } }
    );
    assert.equal(activityResponse.status, 200);
    const page = await activityResponse.json() as {
      items: Array<{ action: string; userId: string | null; entityId: string | null }>;
    };
    assert(page.items.length >= 2, "Expected register and login events.");
    const actions = page.items.map((event) => event.action);
    assert(actions.includes("AUTH_REGISTER"));
    assert(actions.includes("AUTH_LOGIN"));
    assert(
      page.items.every((event) => event.userId === null || event.userId === firstUser.id),
      "The feed must not contain other users' events."
    );

    const spoofed = await fetch(
      `${testServer.url}/api/activity-events?userId=${secondUser.id}`,
      { headers: { cookie: firstSession.cookie } }
    );
    assert.equal(spoofed.status, 200);
    const spoofedPage = await spoofed.json() as {
      items: Array<{ userId: string | null }>;
    };
    assert(
      spoofedPage.items.every((event) => event.userId === null || event.userId === firstUser.id),
      "The userId filter must not expose another user's events."
    );

    const secondActivity = await fetch(
      `${testServer.url}/api/activity-events?action=AUTH_LOGIN`,
      { headers: { cookie: secondSession.cookie } }
    );
    assert.equal(secondActivity.status, 200);
    const secondPage = await secondActivity.json() as {
      items: Array<{ userId: string | null }>;
    };
    assert(
      secondPage.items.every((event) => event.userId === null || event.userId === secondUser.id),
      "Each user sees only their own activity."
    );
  } finally {
    if (userIds.length > 0) {
      await testServer.prisma.auditEvent.deleteMany({
        where: {
          OR: [
            { userId: { in: userIds } },
            { entityId: { in: userIds } }
          ]
        }
      });
      await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testServer.close();
  }
});
