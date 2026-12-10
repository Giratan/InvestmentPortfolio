import "dotenv/config";
import { Prisma, UserRoleName } from "@prisma/client";
import prompts from "prompts";
import { z } from "zod";
import { Argon2PasswordHasher } from "../src/infrastructure/auth/Argon2PasswordHasher.js";
import { createPrismaClient } from "../src/infrastructure/database/prismaClient.js";

const emailSchema = z.string().trim().email().max(254);
const displayNameSchema = z.string().trim().min(1).max(100);

async function createAdmin(): Promise<void> {
  const prisma = createPrismaClient();
  try {
    await prisma.$connect();

    const emailAnswer = await prompts({
      type: "text",
      name: "value",
      message: "Administrator email",
      validate: (value: string) => emailSchema.safeParse(value).success || "Enter a valid email address."
    });
    const displayNameAnswer = await prompts({
      type: "text",
      name: "value",
      message: "Administrator display name",
      validate: (value: string) => displayNameSchema.safeParse(value).success || "Name is required (max 100 characters)."
    });
    const passwordAnswer = await prompts({
      type: "password",
      name: "value",
      message: "Administrator password (12-128 characters)",
      validate: (value: string) => value.length >= 12 && value.length <= 128 || "Password must be 12-128 characters."
    });
    const confirmationAnswer = await prompts({
      type: "password",
      name: "value",
      message: "Confirm administrator password",
      validate: (value: string) => value === passwordAnswer.value || "Passwords do not match."
    });

    const email = emailSchema.parse(emailAnswer.value).toLowerCase();
    const displayName = displayNameSchema.parse(displayNameAnswer.value);
    const password = z.string().min(12).max(128).parse(confirmationAnswer.value);
    const passwordHash = await new Argon2PasswordHasher().hash(password);

    const user = await prisma.user.create({
      data: {
        email,
        displayName,
        passwordHash,
        role: { connect: { name: UserRoleName.ADMIN } }
      },
      select: { id: true, email: true }
    });

    console.log(`Administrator account created: ${user.email} (${user.id})`);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new Error("An account with this email already exists.");
    }

    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

void createAdmin().catch((error: unknown) => {
  console.error("Administrator provisioning failed.", error);
  process.exitCode = 1;
});
