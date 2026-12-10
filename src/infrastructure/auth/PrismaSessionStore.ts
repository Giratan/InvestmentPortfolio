import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import session from "express-session";
import type { SessionData } from "express-session";

const fallbackSessionLifetimeMs = 30 * 60 * 1000;

interface AuthSessionData extends SessionData {
  userId?: string;
}

export class PrismaSessionStore extends session.Store {
  constructor(private readonly prisma: PrismaClient) {
    super();
  }

  get(sid: string, callback: (error: unknown, session?: SessionData | null) => void): void {
    void this.prisma.session.findUnique({ where: { id: this.hashSessionId(sid) } })
      .then(async (record) => {
        if (!record) {
          callback(null, null);
          return;
        }

        if (record.expiresAt <= new Date()) {
          await this.prisma.session.deleteMany({ where: { id: record.id } });
          callback(null, null);
          return;
        }

        let sessionData: SessionData;
        try {
          sessionData = JSON.parse(record.data) as SessionData;
        } catch {
          await this.prisma.session.deleteMany({ where: { id: record.id } });
          callback(null, null);
          return;
        }
        callback(null, sessionData);
      })
      .catch(callback);
  }

  set(sid: string, sessionData: SessionData, callback?: (error?: unknown) => void): void {
    const data = JSON.stringify(sessionData);
    const expiresAt = this.expiry(sessionData);
    const userId = (sessionData as AuthSessionData).userId ?? null;

    void this.prisma.session.upsert({
      where: { id: this.hashSessionId(sid) },
      create: { id: this.hashSessionId(sid), userId, data, expiresAt },
      update: { userId, data, expiresAt }
    }).then(() => callback?.()).catch((error: unknown) => this.handleStoreError(error, callback));
  }

  touch(sid: string, sessionData: SessionData, callback?: (error?: unknown) => void): void {
    const userId = (sessionData as AuthSessionData).userId ?? null;

    void this.prisma.session.updateMany({
      where: { id: this.hashSessionId(sid) },
      data: { userId, expiresAt: this.expiry(sessionData) }
    }).then(() => callback?.()).catch((error: unknown) => this.handleStoreError(error, callback));
  }

  destroy(sid: string, callback?: (error?: unknown) => void): void {
    void this.prisma.session.deleteMany({ where: { id: this.hashSessionId(sid) } })
      .then(() => callback?.())
      .catch((error: unknown) => this.handleStoreError(error, callback));
  }

  pruneExpired(): Promise<number> {
    return this.prisma.session.deleteMany({
      where: { expiresAt: { lte: new Date() } }
    }).then(({ count }) => count);
  }

  private expiry(sessionData: SessionData): Date {
    return sessionData.cookie.expires
      ?? new Date(Date.now() + (sessionData.cookie.maxAge ?? fallbackSessionLifetimeMs));
  }

  private hashSessionId(sessionId: string): string {
    return createHash("sha256").update(sessionId).digest("hex");
  }

  private handleStoreError(error: unknown, callback?: (error?: unknown) => void): void {
    if (callback) {
      callback(error);
      return;
    }

    this.emit("error", error);
  }
}
