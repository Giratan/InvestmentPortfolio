import { PrismaClient } from "@prisma/client";
import { getDatabaseUrl } from "./databaseUrl.js";

export function createPrismaClient(): PrismaClient {
  const databaseUrl = getDatabaseUrl();

  return new PrismaClient({
    datasources: {
      db: { url: databaseUrl }
    }
  });
}
