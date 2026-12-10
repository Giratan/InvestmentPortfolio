export type UserRole = "INVESTOR" | "ADMIN";

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
}

export interface StoredAuthUser extends AuthenticatedUser {
  passwordHash: string;
  isActive: boolean;
}

export interface RegisterUserInput {
  email: string;
  password: string;
  displayName: string;
}

export interface CreateInvestorUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
}
