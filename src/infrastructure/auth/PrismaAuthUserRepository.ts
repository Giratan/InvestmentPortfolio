import { Prisma, PrismaClient, UserRoleName } from "@prisma/client";
import { EmailAlreadyRegisteredError } from "../../application/auth/AuthErrors.js";
import type { AuthUserRepository } from "../../application/ports/AuthUserRepository.js";
import type {
  CreateInvestorUserInput,
  StoredAuthUser
} from "../../application/auth/AuthTypes.js";
import type {
  AdminUserView,
  CreateUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UserPage
} from "../../application/users/UserAdminTypes.js";

const userSelection = {
  id: true,
  email: true,
  displayName: true,
  passwordHash: true,
  isActive: true,
  role: { select: { name: true } }
} satisfies Prisma.UserSelect;

type UserRecord = Prisma.UserGetPayload<{ select: typeof userSelection }>;

export class PrismaAuthUserRepository implements AuthUserRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async createInvestor(
    input: CreateInvestorUserInput
  ): Promise<StoredAuthUser> {
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          displayName: input.displayName,
          role: { connect: { name: UserRoleName.INVESTOR } }
        },
        select: userSelection
      });

      return this.toStoredAuthUser(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new EmailAlreadyRegisteredError();
      }

      throw error;
    }
  }

  async createUser(input: CreateUserInput): Promise<StoredAuthUser> {
    try {
      const user = await this.prisma.user.create({
        data: {
          email: input.email,
          passwordHash: input.passwordHash,
          displayName: input.displayName,
          role: { connect: { name: input.role } }
        },
        select: userSelection
      });

      return this.toStoredAuthUser(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new EmailAlreadyRegisteredError();
      }

      throw error;
    }
  }

  async listUsers(query: ListUsersQuery): Promise<UserPage> {
    const where: Prisma.UserWhereInput = {};
    if (query.search) {
      where.OR = [
        { email: { contains: query.search } },
        { displayName: { contains: query.search } }
      ];
    }
    if (query.role) {
      where.role = { name: query.role };
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.cursor) {
      where.email = { gt: query.cursor };
    }

    const records = await this.prisma.user.findMany({
      where,
      orderBy: { email: "asc" },
      take: query.limit + 1,
      select: {
        id: true,
        email: true,
        displayName: true,
        isActive: true,
        role: { select: { name: true } }
      }
    });
    const page = records.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map((record) => this.toAdminUserView(record)),
      nextCursor: records.length > query.limit && last ? last.email : null
    };
  }

  async updateUser(id: string, input: UpdateUserInput): Promise<AdminUserView | null> {
    const existing = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true }
    });
    if (!existing) {
      return null;
    }

    const data: Prisma.UserUpdateInput = {};
    if (input.displayName !== undefined) {
      data.displayName = input.displayName;
    }
    if (input.isActive !== undefined) {
      data.isActive = input.isActive;
    }
    if (input.role !== undefined) {
      data.role = { connect: { name: input.role } };
    }

    const user = await this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        email: true,
        displayName: true,
        isActive: true,
        role: { select: { name: true } }
      }
    });
    return this.toAdminUserView(user);
  }

  private toAdminUserView(user: {
    id: string;
    email: string;
    displayName: string;
    isActive: boolean;
    role: { name: UserRoleName };
  }): AdminUserView {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role.name,
      isActive: user.isActive
    };
  }

  async findByEmail(email: string): Promise<StoredAuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: userSelection
    });

    return user ? this.toStoredAuthUser(user) : null;
  }

  async findById(id: string): Promise<StoredAuthUser | null> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: userSelection
    });

    return user ? this.toStoredAuthUser(user) : null;
  }

  private toStoredAuthUser(user: UserRecord): StoredAuthUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      passwordHash: user.passwordHash,
      isActive: user.isActive,
      role: user.role.name
    };
  }
}
