import { createHmac } from "node:crypto";
import { isIP } from "node:net";

export function hashRateLimitIdentifier(
  scope: string,
  identifier: string,
  secret: string,
): string {
  if (Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("Rate-limit HMAC secret must contain at least 32 bytes.");
  }

  return createHmac("sha256", secret)
    .update(`${scope}\0${identifier}`, "utf8")
    .digest("hex");
}

export function getTrustedClientIp(headers: Headers): string | null {
  const value = headers.get("x-real-ip");
  if (
    process.env.NODE_ENV === "development" &&
    process.env.CMS_TEST_MODE === "1" &&
    process.env.NEXT_PUBLIC_CMS_TEST_MODE === "1"
  ) {
    if (value === null) return "127.0.0.1";
    if (
      value.length > 45 ||
      value !== value.trim() ||
      value.includes(",") ||
      isIP(value) === 0
    ) {
      return null;
    }

    return value === "127.0.0.1" || value.toLowerCase() === "::1"
      ? "127.0.0.1"
      : null;
  }

  if (value === null) {
    return process.env.NODE_ENV === "development" ? "127.0.0.1" : null;
  }

  if (
    value.length > 45 ||
    value !== value.trim() ||
    value.includes(",") ||
    isIP(value) === 0
  ) {
    return null;
  }

  if (isIP(value) === 4) return value;

  try {
    return new URL(`http://[${value}]/`).hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
}
