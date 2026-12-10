import { z } from "zod";

const databaseUrlSchema = z.string().url().refine(
  (value) => value.startsWith("mysql://"),
  "DATABASE_URL must use the MySQL protocol"
);

export function validateDatabaseUrl(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("DATABASE_URL is required.");
  }

  const result = databaseUrlSchema.safeParse(value);
  if (!result.success) {
    throw new Error("DATABASE_URL must be a valid MySQL connection URL.");
  }

  return result.data;
}

export function getDatabaseUrl(): string {
  return validateDatabaseUrl(process.env.DATABASE_URL);
}
