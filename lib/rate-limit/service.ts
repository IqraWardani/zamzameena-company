import "server-only";

import { createRateLimitPolicies } from "@/lib/rate-limit/policies";
import { postgresRateLimitStore } from "@/lib/rate-limit/postgres-store";

function getHmacSecret(): string {
  const secret = process.env.RATE_LIMIT_HMAC_SECRET;
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("RATE_LIMIT_HMAC_SECRET must be configured with at least 32 bytes.");
  }
  return secret;
}

export function getRateLimitPolicies() {
  return createRateLimitPolicies(postgresRateLimitStore, getHmacSecret());
}
