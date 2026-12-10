import { randomBytes } from "node:crypto";
import type { AuthenticatedUser, RegisterUserInput, StoredAuthUser } from "./AuthTypes.js";
import type { AuthUserRepository } from "../ports/AuthUserRepository.js";
import type { PasswordHasher } from "../ports/PasswordHasher.js";

export class AuthService {
  private dummyPasswordHash: Promise<string> | undefined;

  constructor(
    private readonly users: AuthUserRepository,
    private readonly passwords: PasswordHasher
  ) {}

  async register(input: RegisterUserInput): Promise<AuthenticatedUser> {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await this.passwords.hash(input.password);
    const user = await this.users.createInvestor({
      email,
      passwordHash,
      displayName: input.displayName
    });
    return this.toAuthenticatedUser(user);
  }

  async authenticate(emailInput: string, password: string): Promise<AuthenticatedUser | null> {
    const user = await this.users.findByEmail(emailInput.trim().toLowerCase());
    const passwordHash = user?.passwordHash ?? await this.getDummyPasswordHash();
    const passwordMatches = await this.passwords.verify(passwordHash, password);

    if (!user || !passwordMatches || !user.isActive) {
      return null;
    }

    return this.toAuthenticatedUser(user);
  }

  async getActiveUser(id: string): Promise<AuthenticatedUser | null> {
    const user = await this.users.findById(id);
    return user?.isActive ? this.toAuthenticatedUser(user) : null;
  }

  private toAuthenticatedUser(user: StoredAuthUser): AuthenticatedUser {
    return {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: user.role
    };
  }

  private getDummyPasswordHash(): Promise<string> {
    this.dummyPasswordHash ??= this.passwords.hash(randomBytes(32).toString("base64url"));
    return this.dummyPasswordHash;
  }
}
