import type { CreateInvestorUserInput, StoredAuthUser } from "../auth/AuthTypes.js";
import type {
  AdminUserView,
  CreateUserInput,
  ListUsersQuery,
  UpdateUserInput,
  UserPage
} from "../users/UserAdminTypes.js";

export interface AuthUserRepository {
  createInvestor(input: CreateInvestorUserInput): Promise<StoredAuthUser>;
  createUser(input: CreateUserInput): Promise<StoredAuthUser>;
  findByEmail(email: string): Promise<StoredAuthUser | null>;
  findById(id: string): Promise<StoredAuthUser | null>;
  listUsers(query: ListUsersQuery): Promise<UserPage>;
  updateUser(id: string, input: UpdateUserInput): Promise<AdminUserView | null>;
}
