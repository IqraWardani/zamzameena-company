export const CMS_TEST_ENV_FILE = ".env.cms-test.local";
export const CMS_TEST_STACK_NAME = "zamzameena-company-cms-test";
export const CMS_TEST_STORAGE_BUCKET = "zamzameena-company-media-test";

export const CMS_TEST_REQUIRED_ENV_KEYS = [
  "CMS_TEST_MODE",
  "CMS_TEST_STACK_NAME",
  "NEXT_PUBLIC_CMS_TEST_MODE",
  "ADMIN_SESSION_SECRET",
  "CMS_DATABASE_URL",
  "EVENT_DATABASE_URL",
  "CMS_SUPABASE_URL",
  "CMS_SUPABASE_SECRET_KEY",
  "CMS_SUPABASE_STORAGE_BUCKET",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
] as const;

export const CMS_TEST_DATABASE_FALLBACK_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "PRODUCTION_DATABASE_URL",
] as const;

export type CmsTestEnvironment = Readonly<
  Record<string, string | undefined>
>;

export function assertCmsTestPrismaCommandAllowed(
  domain: "cms" | "event",
  args: readonly string[],
): void {
  if (
    domain === "event" &&
    args.some(
      (argument, index) =>
        argument === "migrate" && args[index + 1] === "deploy",
    )
  ) {
    throw new Error("Event migrate deploy is disabled in CMS-test mode.");
  }
}

const LOCAL_STACK_PORT_MIN = 20_000;
const LOCAL_STACK_PORT_MAX = 32_767;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

function localEndpoint(
  value: string,
  name: string,
  protocols: readonly string[],
  allowCredentials: boolean,
): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid local URL.`);
  }

  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!protocols.includes(url.protocol) || !LOCAL_HOSTS.has(hostname)) {
    throw new Error(`${name} must target a loopback host.`);
  }

  const port = Number(url.port);
  if (
    !url.port ||
    !Number.isInteger(port) ||
    port < LOCAL_STACK_PORT_MIN ||
    port > LOCAL_STACK_PORT_MAX
  ) {
    throw new Error(`${name} must use an auto-allocated local stack port.`);
  }

  if (
    !allowCredentials &&
    (url.username ||
      url.password ||
      (url.pathname !== "" && url.pathname !== "/") ||
      url.search ||
      url.hash)
  ) {
    throw new Error(`${name} must be a base Supabase API URL.`);
  }

  return url;
}

export function assertLocalSupabaseApiUrl(value: string): void {
  localEndpoint(value, "NEXT_PUBLIC_SUPABASE_URL", ["http:"], false);
}

export function assertCmsTestEnvironment(
  env: CmsTestEnvironment,
): void {
  if (env.CMS_TEST_MODE !== "1" || env.NEXT_PUBLIC_CMS_TEST_MODE !== "1") {
    throw new Error("CMS_TEST_MODE must be set to 1.");
  }
  if (env.CMS_TEST_STACK_NAME !== CMS_TEST_STACK_NAME) {
    throw new Error("CMS_TEST_STACK_NAME does not match the Company test stack.");
  }

  const requiredValue = (
    key: (typeof CMS_TEST_REQUIRED_ENV_KEYS)[number],
  ): string => env[key]?.trim() ?? "";
  const missing = CMS_TEST_REQUIRED_ENV_KEYS.filter(
    (key) => !requiredValue(key),
  );
  if (missing.length > 0) {
    throw new Error(
      `CMS test environment is missing required variables: ${missing.join(", ")}.`,
    );
  }
  if (new TextEncoder().encode(requiredValue("ADMIN_SESSION_SECRET")).length < 32) {
    throw new Error("ADMIN_SESSION_SECRET must be at least 32 bytes in the CMS test environment.");
  }

  const fallbackKeys = CMS_TEST_DATABASE_FALLBACK_KEYS.filter(
    (key) => env[key]?.trim(),
  );
  if (fallbackKeys.length > 0) {
    throw new Error(
      `CMS test environment must not define database fallbacks: ${fallbackKeys.join(", ")}.`,
    );
  }

  if (env.CMS_SUPABASE_STORAGE_BUCKET !== CMS_TEST_STORAGE_BUCKET) {
    throw new Error("CMS_SUPABASE_STORAGE_BUCKET does not match the Company test bucket.");
  }

  const cmsDatabaseUrl = localEndpoint(
    requiredValue("CMS_DATABASE_URL"),
    "CMS_DATABASE_URL",
    ["postgres:", "postgresql:"],
    true,
  );
  const eventDatabaseUrl = localEndpoint(
    requiredValue("EVENT_DATABASE_URL"),
    "EVENT_DATABASE_URL",
    ["postgres:", "postgresql:"],
    true,
  );
  const cmsStorageUrl = localEndpoint(
    requiredValue("CMS_SUPABASE_URL"),
    "CMS_SUPABASE_URL",
    ["http:"],
    false,
  );
  const publicSupabaseUrl = localEndpoint(
    requiredValue("NEXT_PUBLIC_SUPABASE_URL"),
    "NEXT_PUBLIC_SUPABASE_URL",
    ["http:"],
    false,
  );

  if (cmsStorageUrl.origin !== publicSupabaseUrl.origin) {
    throw new Error(
      "CMS_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_URL must target the same local stack.",
    );
  }
  if (cmsDatabaseUrl.port === cmsStorageUrl.port) {
    throw new Error("Database and Supabase API must use separate stack ports.");
  }
  if (
    cmsDatabaseUrl.hostname === eventDatabaseUrl.hostname &&
    decodeURIComponent(cmsDatabaseUrl.pathname.slice(1)) ===
      decodeURIComponent(eventDatabaseUrl.pathname.slice(1))
  ) {
    throw new Error("CMS_DATABASE_URL and EVENT_DATABASE_URL must target separate local databases.");
  }
  if (env.CMS_SUPABASE_SECRET_KEY === env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Supabase server and public keys must be distinct.");
  }
}
