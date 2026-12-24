import "server-only";

import { headers } from "next/headers";

export async function getAdminRecoveryRedirectUrl(): Promise<string> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const host = requestHeaders.get("host");
  if (!origin || !host) {
    throw new Error("Admin recovery redirect origin is unavailable.");
  }

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error("Admin recovery redirect origin is invalid.");
  }
  if (
    url.host !== host ||
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    (process.env.NODE_ENV === "production" && url.protocol !== "https:")
  ) {
    throw new Error("Admin recovery redirect origin is not allowed.");
  }

  return new URL("/update-password", url.origin).toString();
}
