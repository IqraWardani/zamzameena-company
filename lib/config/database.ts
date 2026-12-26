import {
  assertCmsTestEnvironment,
  assertCmsTestEventEnvironment,
} from "./cms-test-environment";

type DatabaseTarget = {
  hostname: string;
  port: string;
  database: string;
  supabaseProjectRef: string | null;
};

type DatabaseEnvironment = Readonly<Record<string, string | undefined>>;

export type DatabaseServerIdentity = {
  database: string;
  address: string | null;
  port: number;
};

function requiredDatabaseUrl(
  env: DatabaseEnvironment,
  name: "CMS_DATABASE_URL" | "EVENT_DATABASE_URL",
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required database configuration: ${name}.`);
  }
  return name === "EVENT_DATABASE_URL"
    ? normalizeEventDatabaseUrl(value)
    : value;
}

function getCmsDatabaseUrlFromEnvironment(env: DatabaseEnvironment): string {
  if (env.CMS_TEST_MODE !== undefined) {
    assertCmsTestEnvironment(env);
  }

  return requiredDatabaseUrl(env, "CMS_DATABASE_URL");
}

function getEventDatabaseUrlFromEnvironment(env: DatabaseEnvironment): string {
  if (env.CMS_TEST_MODE !== undefined) {
    assertCmsTestEventEnvironment(env);
  }

  const cms = requiredDatabaseUrl(env, "CMS_DATABASE_URL");
  const event = requiredDatabaseUrl(env, "EVENT_DATABASE_URL");
  assertDistinctDatabaseTargets(cms, event);
  return event;
}

function normalizeEventDatabaseUrl(value: string): string {
  let normalized = value;
  if (normalized.includes("pooler.supabase.com:5432")) {
    normalized = normalized.replace(
      "pooler.supabase.com:5432",
      "pooler.supabase.com:6543",
    );
  }
  if (
    normalized.includes("pooler.supabase.com") &&
    !normalized.includes("uselibpqcompat=")
  ) {
    const separator = normalized.includes("?") ? "&" : "?";
    normalized = `${normalized}${separator}uselibpqcompat=true`;
  }
  return normalized;
}

function getDatabaseTarget(value: string, name: string): DatabaseTarget {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL connection URL.`);
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2
  ) {
    throw new Error(`${name} must identify a PostgreSQL database target.`);
  }

  const hostname = url.hostname.toLowerCase();
  const directSupabaseProjectRef = /^db\.([^.]+)\.supabase\.co$/.exec(hostname)?.[1];
  const poolerUsername = decodeURIComponent(url.username);
  const poolerSupabaseProjectRef =
    hostname.endsWith(".pooler.supabase.com") && poolerUsername.includes(".")
      ? poolerUsername.split(".").at(-1) || null
      : null;

  return {
    hostname,
    port: url.port || "5432",
    database: decodeURIComponent(url.pathname.slice(1)),
    supabaseProjectRef: directSupabaseProjectRef ?? poolerSupabaseProjectRef,
  };
}

export function assertDistinctDatabaseTargets(
  cmsDatabaseUrl: string,
  eventDatabaseUrl: string,
): void {
  const cms = getDatabaseTarget(cmsDatabaseUrl, "CMS_DATABASE_URL");
  const event = getDatabaseTarget(eventDatabaseUrl, "EVENT_DATABASE_URL");
  const sameSupabaseProject =
    cms.supabaseProjectRef !== null &&
    event.supabaseProjectRef !== null &&
    cms.supabaseProjectRef === event.supabaseProjectRef;
  const cmsUsesSupabasePooler = cms.hostname.endsWith(".pooler.supabase.com");
  const eventUsesSupabasePooler = event.hostname.endsWith(".pooler.supabase.com");
  const sameDirectTarget =
    !cmsUsesSupabasePooler &&
    !eventUsesSupabasePooler &&
    cms.hostname === event.hostname &&
    cms.port === event.port &&
    cms.database === event.database;
  const samePoolerTarget =
    cms.hostname === event.hostname &&
    cmsUsesSupabasePooler &&
    eventUsesSupabasePooler &&
    cms.database === event.database &&
    (sameSupabaseProject ||
      cms.supabaseProjectRef === null ||
      event.supabaseProjectRef === null);

  if (sameSupabaseProject || sameDirectTarget || samePoolerTarget) {
    throw new Error(
      "CMS_DATABASE_URL and EVENT_DATABASE_URL must identify separate database targets.",
    );
  }
}

export function assertDistinctDatabaseServerIdentities(
  cms: DatabaseServerIdentity,
  event: DatabaseServerIdentity,
): void {
  if (
    cms.database === event.database &&
    cms.address === event.address &&
    cms.port === event.port
  ) {
    throw new Error("CMS and Event database health checks resolved to the same target.");
  }
}

export function getCmsDatabaseUrl(): string {
  return getCmsDatabaseUrlFromEnvironment(process.env);
}

export function getEventDatabaseUrl(): string {
  return getEventDatabaseUrlFromEnvironment(process.env);
}

export function assertDatabaseEnvironment(
  env: DatabaseEnvironment = process.env,
): void {
  const cms = getCmsDatabaseUrlFromEnvironment(env);
  const event = requiredDatabaseUrl(env, "EVENT_DATABASE_URL");
  assertDistinctDatabaseTargets(cms, event);
}
