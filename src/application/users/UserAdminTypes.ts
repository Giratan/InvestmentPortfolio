import type { UserRole } from "../auth/AuthTypes.js";

export interface AdminUserView {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
}

export interface ListUsersQuery {
  limit: number;
  cursor?: string;
  search?: string;
  role?: UserRole;
  isActive?: boolean;
}

export interface UserPage {
  items: readonly AdminUserView[];
  nextCursor: string | null;
}

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  role: UserRole;
}

export interface UpdateUserInput {
  displayName?: string;
  role?: UserRole;
  isActive?: boolean;
}
