export function getSessionSecret(value: unknown = process.env.SESSION_SECRET): string {
  if (
    typeof value !== "string"
    || Buffer.byteLength(value, "utf8") < 32
    || value.startsWith("replace-")
  ) {
    throw new Error("SESSION_SECRET must be a non-placeholder value of at least 32 bytes.");
  }

  return value;
}
