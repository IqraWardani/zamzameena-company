import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const REQUIRED_DEPLOYMENT_VARIABLES = [
  "CMS_DATABASE_URL",
  "EVENT_DATABASE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "DATABASE_URL",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_STORAGE_BUCKET",
];

export function missingDeploymentVariables(environment) {
  return REQUIRED_DEPLOYMENT_VARIABLES.filter(
    (name) => !environment[name]?.trim(),
  );
}

function databaseTarget(value, name) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must identify a PostgreSQL database.`);
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2
  ) {
    throw new Error(`${name} must identify a PostgreSQL database.`);
  }

  const hostname = url.hostname.toLowerCase();
  const directProjectRef = /^db\.([^.]+)\.supabase\.co$/.exec(hostname)?.[1];
  const username = decodeURIComponent(url.username);
  const poolerProjectRef =
    hostname.endsWith(".pooler.supabase.com") && username.includes(".")
      ? username.split(".").at(-1) || null
      : null;

  return {
    hostname,
    port: url.port || "5432",
    database: decodeURIComponent(url.pathname.slice(1)),
    projectRef: directProjectRef ?? poolerProjectRef,
  };
}

function assertRollbackDatabaseTarget(environment) {
  const legacy = databaseTarget(environment.DATABASE_URL, "DATABASE_URL");
  const event = databaseTarget(
    environment.EVENT_DATABASE_URL,
    "EVENT_DATABASE_URL",
  );
  const sameDatabase =
    legacy.database === event.database &&
    ((legacy.hostname === event.hostname && legacy.port === event.port) ||
      (legacy.projectRef !== null &&
        legacy.projectRef === event.projectRef));

  if (!sameDatabase) {
    throw new Error(
      "DATABASE_URL must identify the Event database for previous-image rollback.",
    );
  }
}

function assertProductionAuthUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid HTTPS URL.");
  }
}

function supabaseProjectRef(value) {
  const hostname = new URL(value).hostname.toLowerCase();
  return /^([^.]+)\.supabase\.co$/.exec(hostname)?.[1] ?? null;
}

function assertCmsAuthProjectMapping(environment) {
  const authProject = supabaseProjectRef(environment.NEXT_PUBLIC_SUPABASE_URL);
  const cmsProject = databaseTarget(
    environment.CMS_DATABASE_URL,
    "CMS_DATABASE_URL",
  ).projectRef;
  const eventProject = databaseTarget(
    environment.EVENT_DATABASE_URL,
    "EVENT_DATABASE_URL",
  ).projectRef;

  if (authProject && cmsProject && authProject !== cmsProject) {
    throw new Error(
      "CMS Auth URL and CMS_DATABASE_URL must identify the CMS project.",
    );
  }
  if (authProject && eventProject && authProject === eventProject) {
    throw new Error("CMS Auth URL must not identify the Event database project.");
  }
}

function assertStorageConfiguration(environment) {
  const cmsStorageVariables = [
    "CMS_SUPABASE_URL",
    "CMS_SUPABASE_SECRET_KEY",
    "CMS_SUPABASE_STORAGE_BUCKET",
  ];
  const eventStorageVariables = [
    "EVENT_SUPABASE_URL",
    "EVENT_SUPABASE_SECRET_KEY",
    "EVENT_SUPABASE_STORAGE_BUCKET",
  ];

  if (environment.CMS_STORAGE_CUTOVER_APPROVED === "true") {
    const missingCmsStorage = cmsStorageVariables.filter(
      (name) => !environment[name]?.trim(),
    );
    if (missingCmsStorage.length > 0) {
      throw new Error(
        `CMS Storage cutover requires: ${missingCmsStorage.join(", ")}.`,
      );
    }
  }

  if (eventStorageVariables.some((name) => environment[name] !== undefined)) {
    const missingEventStorage = eventStorageVariables.filter(
      (name) => !environment[name]?.trim(),
    );
    if (missingEventStorage.length > 0) {
      throw new Error(
        `Event Storage configuration is incomplete: ${missingEventStorage.join(", ")}.`,
      );
    }
  }
}

export function assertDeploymentConfiguration(environment) {
  const missing = missingDeploymentVariables(environment);
  if (missing.length > 0) {
    throw new Error(
      `Missing required deployment configuration: ${missing.join(", ")}`,
    );
  }

  if (
    environment.CMS_TEST_MODE !== undefined ||
    environment.NEXT_PUBLIC_CMS_TEST_MODE?.trim()
  ) {
    throw new Error("CMS test mode must not be enabled for production deployment.");
  }

  assertProductionAuthUrl(environment.NEXT_PUBLIC_SUPABASE_URL);
  assertRollbackDatabaseTarget(environment);
  assertCmsAuthProjectMapping(environment);
  assertStorageConfiguration(environment);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    assertDeploymentConfiguration(process.env);
    console.log("Deployment configuration and previous-image compatibility are valid.");
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Deployment configuration preflight failed.",
    );
    process.exitCode = 1;
  }
}
