import type { NextFunction, Request, Response } from "express";

const SECRET_KEY_PATTERN = /(?:x)?apikey|token|password|passwd|secret|authorization|accesskey|clientkey/i;
const TEXT_SECRET_LABEL_PATTERN = /(^|[\s,;])((?:x[-_\s]?)?api[-_\s]?key|authorization|access[-_\s]?token|refresh[-_\s]?token|auth[-_\s]?token|token|password|passwd|client[-_\s]?secret|secret)(\s*[:=]\s*|\s+)([^\s,;]+)/gi;
const TEXT_AUTHORIZATION_PATTERN = /(^|[\s,;])((?:x[-_\s]?)?authorization)(\s*[:=]\s*)([^\r\n,;]+)/gi;

function isSecretKey(key: string): boolean {
  const normalizedKey = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return SECRET_KEY_PATTERN.test(normalizedKey);
}

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets);
  }
  if (!value || typeof value !== "object") {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      isSecretKey(key) ? "[REDACTED]" : redactSecrets(entry),
    ]),
  );
}

function redactTextSecrets(value: string): string {
  const authorizationRedacted = value.replace(
    TEXT_AUTHORIZATION_PATTERN,
    "$1$2$3[REDACTED]",
  );
  return authorizationRedacted.replace(
    TEXT_SECRET_LABEL_PATTERN,
    "$1$2$3[REDACTED]",
  );
}

function formatValue(value: unknown): string {
  if (value === undefined) {
    return "<none>";
  }
  if (typeof value === "string") {
    return JSON.stringify(redactTextSecrets(value));
  }
  try {
    return JSON.stringify(redactSecrets(value));
  } catch {
    return "[unserializable]";
  }
}

export function logStateChange(
  deviceId: string,
  property: string,
  oldValue: unknown,
  newValue: unknown,
): void {
  console.log(
    `[Mock WyreStorm] state-change ${deviceId} ${property} ${formatValue({ oldValue, newValue })}`,
  );
}

export function loggingMiddleware(req: Request, _res: Response, next: NextFunction): void {
  console.log(
    `[Mock WyreStorm] request ${req.method} ${req.originalUrl} body=${formatValue(req.body)}`,
  );
  next();
}
