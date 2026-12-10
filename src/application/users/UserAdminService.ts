import type { AuthUserRepository } from "../ports/AuthUserRepository.js";
import type { PasswordHasher } from "../ports/PasswordHasher.js";
import type {
  AdminUserView,
  ListUsersQuery,
  UpdateUserInput,
  UserPage
} from "./UserAdminTypes.js";
import { SelfAccountModificationError, UserNotFoundError } from "./UserAdminErrors.js";

export interface RegisterAdminUserInput {
  email: string;
  password: string;
  displayName: string;
  role: "INVESTOR" | "ADMIN";
}

export class UserAdminService {
  constructor(
    private readonly users: AuthUserRepository,
    private readonly passwords: PasswordHasher
  ) {}

  list(query: ListUsersQuery): Promise<UserPage> {
    return this.users.listUsers(query);
  }

  async create(input: RegisterAdminUserInput): Promise<AdminUserView> {
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.createUser({
      email: input.email.trim().toLowerCase(),
      passwordHash,
      displayName: input.displayName,
      role: input.role
    });
    return this.toAdminUserView(user);
  }

  async update(
    actorId: string,
    userId: string,
    input: UpdateUserInput
  ): Promise<AdminUserView> {
    if (userId === actorId && (
      input.isActive === false ||
      (input.role !== undefined && input.role !== "ADMIN")
    )) {
      throw new SelfAccountModificationError();
    }

    const user = await this.users.updateUser(userId, input);
    if (!user) {
      throw new UserNotFoundError();
    }
    return user;
  }

  private toAdminUserView(user: {
    id: string;
    email: string;
    displayName: string;
    role: "INVESTOR" | "ADMIN";
    isActive: boolean;
  }): AdminUserView {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      isActive: user.isActive
    };
  }
}
