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

test("administrators manage user accounts; investors are forbidden", async () => {
  const testServer = await createTestServer();
  const suffix = randomBytes(6).toString("hex");
  const password = "UserAdmin-test-password-123";
  const adminEmail = `useradmin-admin-${suffix}@example.test`;
  const targetEmail = `useradmin-target-${suffix}@example.test`;
  const userIds: string[] = [];

  try {
    const passwordHash = await new Argon2PasswordHasher().hash(password);
    const admin = await testServer.prisma.user.create({
      data: {
        email: adminEmail,
        displayName: "User Admin",
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true }
    });
    userIds.push(admin.id);
    const investor = await testServer.prisma.user.create({
      data: {
        email: `useradmin-investor-${suffix}@example.test`,
        displayName: "Plain Investor",
        passwordHash,
        role: { connect: { name: UserRoleName.INVESTOR } }
      },
      select: { id: true }
    });
    userIds.push(investor.id);

    const adminSession = await login(testServer.url, adminEmail, password);
    const investorSession = await login(
      testServer.url,
      `useradmin-investor-${suffix}@example.test`,
      password
    );
    const adminHeaders = {
      "content-type": "application/json",
      cookie: adminSession.cookie,
      "x-csrf-token": adminSession.csrfToken
    };

    // Investors cannot reach the user administration endpoints.
    assert.equal(
      (await fetch(`${testServer.url}/api/users`, {
        headers: { cookie: investorSession.cookie }
      })).status,
      403
    );
    assert.equal(
      (await fetch(`${testServer.url}/api/users`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: investorSession.cookie,
          "x-csrf-token": investorSession.csrfToken
        },
        body: JSON.stringify({
          email: targetEmail,
          password,
          displayName: "Forbidden",
          role: "INVESTOR"
        })
      })).status,
      403
    );

    // Admin creates a user with an explicit role.
    const createResponse = await fetch(`${testServer.url}/api/users`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        email: targetEmail.toUpperCase(),
        password,
        displayName: "Managed User",
        role: "INVESTOR"
      })
    });
    assert.equal(createResponse.status, 201);
    const created = await createResponse.json() as {
      item: { id: string; email: string; role: string; isActive: boolean };
    };
    userIds.push(created.item.id);
    assert.equal(created.item.email, targetEmail);
    assert.equal(created.item.role, "INVESTOR");
    assert.equal(created.item.isActive, true);

    // Duplicate email is rejected.
    const duplicateResponse = await fetch(`${testServer.url}/api/users`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        email: targetEmail,
        password,
        displayName: "Duplicate",
        role: "INVESTOR"
      })
    });
    assert.equal(duplicateResponse.status, 409);

    // Weak passwords are rejected before hashing.
    const weakResponse = await fetch(`${testServer.url}/api/users`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        email: `useradmin-weak-${suffix}@example.test`,
        password: "short",
        displayName: "Weak",
        role: "INVESTOR"
      })
    });
    assert.equal(weakResponse.status, 400);

    // The created user can authenticate.
    const targetSession = await login(testServer.url, targetEmail, password);
    assert(targetSession.cookie);

    // List supports role and active filters.
    const listResponse = await fetch(
      `${testServer.url}/api/users?role=INVESTOR&search=useradmin&limit=100`,
      { headers: { cookie: adminSession.cookie } }
    );
    assert.equal(listResponse.status, 200);
    const listPage = await listResponse.json() as {
      items: Array<{ id: string; email: string; role: string }>;
      nextCursor: string | null;
    };
    assert(listPage.items.some((item) => item.id === created.item.id));
    assert(listPage.items.every((item) => item.role === "INVESTOR"));
    assert(listPage.items.every((item) => !("passwordHash" in item)));

    // Admin promotes the user, then deactivates them; login is then refused.
    const promoteResponse = await fetch(`${testServer.url}/api/users/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "ADMIN", displayName: "Promoted Admin" })
    });
    assert.equal(promoteResponse.status, 200);
    const promoted = await promoteResponse.json() as {
      item: { role: string; displayName: string };
    };
    assert.equal(promoted.item.role, "ADMIN");
    assert.equal(promoted.item.displayName, "Promoted Admin");

    const deactivateResponse = await fetch(`${testServer.url}/api/users/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(deactivateResponse.status, 200);
    const deactivated = await deactivateResponse.json() as {
      item: { isActive: boolean };
    };
    assert.equal(deactivated.item.isActive, false);

    const blockedLoginCsrf = await fetch(`${testServer.url}/api/auth/csrf-token`);
    const blockedCookie = sessionCookie(blockedLoginCsrf);
    const { csrfToken: blockedCsrf } = await blockedLoginCsrf.json() as {
      csrfToken: string;
    };
    const blockedLogin = await fetch(`${testServer.url}/api/auth/login`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: blockedCookie,
        "x-csrf-token": blockedCsrf
      },
      body: JSON.stringify({ email: targetEmail, password })
    });
    assert.equal(blockedLogin.status, 401);

    // Empty updates and unknown users are rejected.
    const emptyUpdate = await fetch(`${testServer.url}/api/users/${created.item.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({})
    });
    assert.equal(emptyUpdate.status, 400);
    const missingUser = await fetch(`${testServer.url}/api/users/nonexistent-id`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(missingUser.status, 404);

    // An admin cannot deactivate or demote their own account.
    const selfDeactivate = await fetch(`${testServer.url}/api/users/${admin.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ isActive: false })
    });
    assert.equal(selfDeactivate.status, 400);
    const selfDemote = await fetch(`${testServer.url}/api/users/${admin.id}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify({ role: "INVESTOR" })
    });
    assert.equal(selfDemote.status, 400);

    // User administration is audited.
    const auditCount = await testServer.prisma.auditEvent.count({
      where: {
        action: { in: ["USER_CREATED", "USER_UPDATED"] },
        entityId: created.item.id
      }
    });
    assert.equal(auditCount, 3);
  } finally {
    await testServer.prisma.auditEvent.deleteMany({
      where: {
        OR: [
          { userId: { in: userIds } },
          { entityId: { in: userIds } }
        ]
      }
    });
    await testServer.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await testServer.close();
  }
});
