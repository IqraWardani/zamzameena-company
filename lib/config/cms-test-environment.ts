export const CMS_TEST_ENV_FILE = ".env.cms-test.local";
export const CMS_TEST_STACK_NAME = "zamzameena-company-cms-test";
export const CMS_TEST_STACK_ID =
  "a74c637440cac437bcffa55636a92dc526857a9774b5520fcdd5f4db5135cd29";
export const CMS_TEST_STACK_VERIFIED_ENV = "CMS_TEST_STACK_VERIFIED";
export const CMS_TEST_STORAGE_BUCKET = "zamzameena-company-media-test";
export const CMS_TEST_CMS_DATABASE_NAME = "postgres";
export const CMS_TEST_EVENT_DATABASE_NAME = "event_test";
export const CMS_TEST_DATABASE_ENDPOINT = {
  address: "127.0.0.1",
  port: 20609,
} as const;
export const CMS_TEST_API_ENDPOINT = {
  address: "127.0.0.1",
  port: 29399,
} as const;

export const CMS_TEST_REQUIRED_ENV_KEYS = [
  "CMS_TEST_MODE",
  "CMS_TEST_STACK_NAME",
  "NEXT_PUBLIC_CMS_TEST_MODE",
  "ADMIN_SESSION_SECRET",
  "RATE_LIMIT_HMAC_SECRET",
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

type StackRecord = Record<string, unknown>;

export type CmsTestStackStatusIdentity = {
  identity: {
    name: string;
    projectRoot: string;
  };
  runtime: string;
  endpoints: Record<string, { address: string; port: number }>;
};

function isRecord(value: unknown): value is StackRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function selectCmsTestStackId(
  stacks: readonly unknown[],
  projectRoot: string,
): string {
  const matches = stacks.filter(
    (stack): stack is StackRecord =>
      isRecord(stack) && stack.id === CMS_TEST_STACK_ID,
  );
  if (matches.length !== 1) {
    throw new Error("The verified CMS-test stack ID was not found or is ambiguous.");
  }

  const stack = matches[0];
  if (
    stack.name !== CMS_TEST_STACK_NAME ||
    stack.project_root !== projectRoot ||
    stack.runtime !== "docker"
  ) {
    throw new Error("The verified CMS-test stack identity does not match this repository.");
  }

  return CMS_TEST_STACK_ID;
}

export function assertCmsTestStackStatusIdentity(
  status: CmsTestStackStatusIdentity,
  projectRoot: string,
): void {
  if (
    status.identity.name !== CMS_TEST_STACK_NAME ||
    status.identity.projectRoot !== projectRoot ||
    status.runtime !== "docker"
  ) {
    throw new Error("Supabase status does not identify the verified CMS-test stack.");
  }

  const database = status.endpoints["database.sql"];
  const auth = status.endpoints["auth.http"];
  const rest = status.endpoints["rest.http"];
  if (
    database?.address !== CMS_TEST_DATABASE_ENDPOINT.address ||
    database.port !== CMS_TEST_DATABASE_ENDPOINT.port ||
    auth?.address !== CMS_TEST_API_ENDPOINT.address ||
    auth.port !== CMS_TEST_API_ENDPOINT.port ||
    rest?.address !== CMS_TEST_API_ENDPOINT.address ||
    rest.port !== CMS_TEST_API_ENDPOINT.port
  ) {
    throw new Error("CMS-test Supabase endpoints do not match the verified local stack.");
  }
}

export function assertCmsTestPrismaCommandAllowed(
  domain: "cms" | "event",
  args: readonly string[],
  env: CmsTestEnvironment = process.env,
): void {
  if (
    domain === "event" &&
    args.some(
      (argument, index) =>
        argument === "migrate" && args[index + 1] === "deploy",
    ) &&
    env[CMS_TEST_STACK_VERIFIED_ENV] !== CMS_TEST_STACK_ID
  ) {
    throw new Error(
      "Event migrate deploy requires the verified CMS-test stack.",
    );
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
  if (new TextEncoder().encode(requiredValue("RATE_LIMIT_HMAC_SECRET")).length < 32) {
    throw new Error("RATE_LIMIT_HMAC_SECRET must be at least 32 bytes in the CMS test environment.");
  }
  if (
    requiredValue("RATE_LIMIT_HMAC_SECRET") ===
      requiredValue("ADMIN_SESSION_SECRET") ||
    requiredValue("RATE_LIMIT_HMAC_SECRET") ===
      requiredValue("CMS_SUPABASE_SECRET_KEY") ||
    requiredValue("RATE_LIMIT_HMAC_SECRET") ===
      requiredValue("NEXT_PUBLIC_SUPABASE_ANON_KEY")
  ) {
    throw new Error("RATE_LIMIT_HMAC_SECRET must be unique to CMS-Test.");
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
  const cmsDatabaseName = decodeURIComponent(
    cmsDatabaseUrl.pathname.slice(1),
  );
  const eventDatabaseName = decodeURIComponent(
    eventDatabaseUrl.pathname.slice(1),
  );
  if (cmsDatabaseName !== CMS_TEST_CMS_DATABASE_NAME) {
    throw new Error(
      `CMS_DATABASE_URL must target the existing ${CMS_TEST_CMS_DATABASE_NAME} database in CMS-Test mode.`,
    );
  }
  if (cmsDatabaseName === eventDatabaseName) {
    throw new Error(
      "CMS_DATABASE_URL and EVENT_DATABASE_URL must target separate local databases.",
    );
  }
  if (
    cmsDatabaseUrl.hostname !== eventDatabaseUrl.hostname ||
    cmsDatabaseUrl.port !== eventDatabaseUrl.port
  ) {
    throw new Error(
      "CMS and Event test databases must use the same local PostgreSQL instance.",
    );
  }
  if (eventDatabaseName !== CMS_TEST_EVENT_DATABASE_NAME) {
    throw new Error(
      `EVENT_DATABASE_URL must target ${CMS_TEST_EVENT_DATABASE_NAME} in CMS-Test mode.`,
    );
  }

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
  if (env.CMS_SUPABASE_SECRET_KEY === env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    throw new Error("Supabase server and public keys must be distinct.");
  }
}

export function assertCmsTestEventEnvironment(
  env: CmsTestEnvironment,
): void {
  assertCmsTestEnvironment(env);
}
