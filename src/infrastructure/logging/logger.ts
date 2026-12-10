type LogFields = Record<string, unknown>;

type LogLevel = "debug" | "info" | "warn" | "error";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

function configuredLevel(): number {
  const value = (process.env.LOG_LEVEL ?? "info").toLowerCase();
  return LEVEL_ORDER[value as LogLevel] ?? LEVEL_ORDER.info;
}

function write(level: LogLevel, fields: LogFields, message?: string): void {
  if (LEVEL_ORDER[level] < configuredLevel()) {
    return;
  }
  const entry: LogFields = {
    ts: new Date().toISOString(),
    level,
    ...(message === undefined ? {} : { msg: message }),
    ...fields
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  debug: (fields: LogFields, message?: string) => write("debug", fields, message),
  info: (fields: LogFields, message?: string) => write("info", fields, message),
  warn: (fields: LogFields, message?: string) => write("warn", fields, message),
  error: (fields: LogFields, message?: string) => write("error", fields, message)
};
