import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { createTestServer } from "./helpers/testServer.js";

function sessionCookie(response: Response): string {
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert(cookie, "Expected the server to set a session cookie.");
  return cookie;
}

test("registration, session login, CSRF protection, and logout work end to end", async () => {
  const testServer = await createTestServer();
  const email = `auth-${randomBytes(8).toString("hex")}@example.test`;
  let userId: string | undefined;

  try {
    const csrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    assert.equal(csrfResponse.status, 200);
    const guestCookie = sessionCookie(csrfResponse);
    const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
    assert.equal(csrfToken.length, 43);
    assert.match(csrfResponse.headers.get("set-cookie") ?? "", /HttpOnly/i);
    assert.match(csrfResponse.headers.get("set-cookie") ?? "", /SameSite=Lax/i);

    const registerResponse = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({
        email: email.toUpperCase(),
        password: "A-strong-password-123",
        displayName: "Test Investor"
      })
    });
    assert.equal(registerResponse.status, 201);
    const registered = await registerResponse.json() as { user: { id: string; email: string; role: string } };
    userId = registered.user.id;
    assert.equal(registered.user.email, email);
    assert.equal(registered.user.role, "INVESTOR");

    const savedUser = await testServer.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { passwordHash: true }
    });
    assert.match(savedUser.passwordHash, /^\$argon2id\$/);

    const duplicateResponse = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({
        email,
        password: "A-strong-password-123",
        displayName: "Duplicate"
      })
    });
    assert.equal(duplicateResponse.status, 409);

    const missingCsrfResponse = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie
      },
      body: JSON.stringify({ email, password: "A-strong-password-123" })
    });
    assert.equal(missingCsrfResponse.status, 403);

    const invalidLoginResponse = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({ email, password: "incorrect-password" })
    });
    assert.equal(invalidLoginResponse.status, 401);
    const invalidLoginBody = await invalidLoginResponse.json();

    const unknownAccountResponse = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({
        email: `unknown-${randomBytes(8).toString("hex")}@example.test`,
        password: "incorrect-password"
      })
    });
    assert.equal(unknownAccountResponse.status, 401);
    const unknownAccountBody = await unknownAccountResponse.json();
    assert.deepEqual(unknownAccountBody.error, invalidLoginBody.error);

    const loginResponse = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: guestCookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({ email, password: "A-strong-password-123" })
    });
    assert.equal(loginResponse.status, 200);
    const authenticatedCookie = sessionCookie(loginResponse);
    assert.notEqual(authenticatedCookie, guestCookie, "Login should rotate the session identifier.");
    const guestSessionResponse = await fetch(`${testServer.url}/api/auth/me`, {
      headers: { cookie: guestCookie }
    });
    assert.equal(guestSessionResponse.status, 401);
    const loginBody = await loginResponse.json() as {
      csrfToken: string;
      user: { id: string; email: string; role: string };
    };
    assert.equal(loginBody.user.id, userId);

    const sessionRow = await testServer.prisma.session.findFirst({
      where: { userId },
      select: { id: true, data: true }
    });
    assert(sessionRow);
    assert.equal(sessionRow.id.length, 64);
    assert.equal(sessionRow.data.includes("passwordHash"), false);

    const meResponse = await fetch(`${testServer.url}/api/auth/me`, {
      headers: { cookie: authenticatedCookie }
    });
    assert.equal(meResponse.status, 200);
    assert.deepEqual(await meResponse.json(), { user: loginBody.user });

    await testServer.prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    const disabledUserResponse = await fetch(`${testServer.url}/api/auth/me`, {
      headers: { cookie: authenticatedCookie }
    });
    assert.equal(disabledUserResponse.status, 401);
    await testServer.prisma.user.update({ where: { id: userId }, data: { isActive: true } });

    const reauthenticationCsrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const reauthenticationGuestCookie = sessionCookie(reauthenticationCsrfResponse);
    const { csrfToken: reauthenticationCsrfToken } = await reauthenticationCsrfResponse.json() as {
      csrfToken: string;
    };
    const reauthenticationResponse = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: reauthenticationGuestCookie,
        "x-csrf-token": reauthenticationCsrfToken
      },
      body: JSON.stringify({ email, password: "A-strong-password-123" })
    });
    assert.equal(reauthenticationResponse.status, 200);
    const reauthenticatedCookie = sessionCookie(reauthenticationResponse);
    const { csrfToken: reauthenticatedCsrfToken } = await reauthenticationResponse.json() as {
      csrfToken: string;
    };

    const logoutResponse = await fetch(`${testServer.url}/api/auth/logout`, {
      method: "POST",
      headers: {
        cookie: reauthenticatedCookie,
        "x-csrf-token": reauthenticatedCsrfToken
      }
    });
    assert.equal(logoutResponse.status, 204);

    const afterLogoutResponse = await fetch(`${testServer.url}/api/auth/me`, {
      headers: { cookie: reauthenticatedCookie }
    });
    assert.equal(afterLogoutResponse.status, 401);
  } finally {
    if (userId) {
      await testServer.prisma.user.deleteMany({ where: { id: userId } });
    }
    await testServer.close();
  }
});

test("registration rejects passwords shorter than twelve characters", async () => {
  const testServer = await createTestServer();
  try {
    const csrfResponse = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const cookie = sessionCookie(csrfResponse);
    const { csrfToken } = await csrfResponse.json() as { csrfToken: string };
    const response = await fetch(`${testServer.url}/api/auth/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie,
        "x-csrf-token": csrfToken
      },
      body: JSON.stringify({
        email: "weak-password@example.test",
        password: "short",
        displayName: "Weak Password"
      })
    });
    assert.equal(response.status, 400);
  } finally {
    await testServer.close();
  }
});
