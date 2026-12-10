import "express-session";
import type { AuthenticatedUser } from "../application/auth/AuthTypes.js";

declare module "express-session" {
  interface SessionData {
    userId?: string;
    authenticatedAt?: number;
    csrfToken?: string;
  }
}

declare global {
  namespace Express {
    interface Request {
      authenticatedUser?: AuthenticatedUser;
      requestId?: string;
    }
  }
}
