import assert from "node:assert/strict";
import { test } from "node:test";
import { validateDatabaseUrl } from "../src/infrastructure/database/databaseUrl.js";

test("accepts a MySQL connection URL", () => {
  assert.equal(
    validateDatabaseUrl("mysql://user:password@localhost:3306/portfolio"),
    "mysql://user:password@localhost:3306/portfolio"
  );
});

test("rejects a missing database URL", () => {
  assert.throws(() => validateDatabaseUrl(undefined), /DATABASE_URL is required/);
});

test("rejects non-MySQL and malformed URLs", () => {
  assert.throws(
    () => validateDatabaseUrl("postgresql://user:password@localhost:5432/portfolio"),
    /valid MySQL connection URL/
  );
  assert.throws(
    () => validateDatabaseUrl("not-a-url"),
    /valid MySQL connection URL/
  );
});
