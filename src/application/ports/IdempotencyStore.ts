export type IdempotencyBeginResult =
  | { kind: "execute"; recordId: string }
  | { kind: "replay"; statusCode: number; body: unknown }
  | { kind: "in_progress" }
  | { kind: "key_reused" };

export interface IdempotencyStore {
  begin(input: {
    userId: string;
    method: string;
    route: string;
    key: string;
    requestHash: string;
  }): Promise<IdempotencyBeginResult>;
  complete(recordId: string, statusCode: number, body: unknown): Promise<void>;
  abandon(recordId: string): Promise<void>;
}
