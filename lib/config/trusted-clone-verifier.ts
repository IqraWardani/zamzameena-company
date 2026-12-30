import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { dirname } from "node:path";
import type { MigrationDomain } from "./migration-rehearsal";

const REGISTRY_PATH = "/etc/zas/migration-clone-registry.json";
const PROJECT_REF_PATTERN = /^[a-z0-9]{8,40}$/;
const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/;
const ENVIRONMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;
const SUPABASE_PROJECT_API = "https://api.supabase.com/v1/projects/";
const PROVIDER_TIMEOUT_MS = 5_000;

type JsonRecord = Record<string, unknown>;

type RegistryResource = {
  provider: "supabase";
  projectRef: string;
  organizationId: string;
};

type RegistryTarget = RegistryResource & {
  domain: MigrationDomain;
  databaseName: string;
  schema: "public";
  status: "active" | "revoked";
};

type RegistryEnvironment = {
  id: string;
  kind: "clone";
  status: "active" | "revoked";
  expiresAt: string;
  targets: RegistryTarget[];
};

type TrustedCloneRegistry = {
  version: 1;
  nonProductionOrganizationIds: string[];
  denylist: {
    production: RegistryResource[];
    staging: RegistryResource[];
  };
  environments: RegistryEnvironment[];
};

export type TrustedCloneVerificationInput = {
  environmentId: string;
  cmsDatabaseUrl: string;
  eventDatabaseUrl: string;
  managementToken: string | undefined;
};

export type TrustedCloneVerifierDependencies = {
  loadRegistry?: () => Promise<unknown>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: JsonRecord, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  return (
    actual.length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function requiredString(
  value: unknown,
  pattern: RegExp,
  context: string,
): string {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`Trusted clone registry has invalid ${context}.`);
  }
  return value;
}

function parseResource(value: unknown): RegistryResource {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["provider", "projectRef", "organizationId"]) ||
    value.provider !== "supabase"
  ) {
    throw new Error("Trusted clone registry has an invalid resource entry.");
  }
  return {
    provider: "supabase",
    projectRef: requiredString(
      value.projectRef,
      PROJECT_REF_PATTERN,
      "project reference",
    ),
    organizationId: requiredString(
      value.organizationId,
      SAFE_ID_PATTERN,
      "organization identifier",
    ),
  };
}

function parseTarget(value: unknown): RegistryTarget {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "domain",
      "provider",
      "projectRef",
      "organizationId",
      "databaseName",
      "schema",
      "status",
    ]) ||
    (value.domain !== "cms" && value.domain !== "event") ||
    value.provider !== "supabase" ||
    (value.status !== "active" && value.status !== "revoked") ||
    value.schema !== "public"
  ) {
    throw new Error("Trusted clone registry has an invalid target entry.");
  }
  const resource = parseResource({
    provider: value.provider,
    projectRef: value.projectRef,
    organizationId: value.organizationId,
  });
  return {
    ...resource,
    domain: value.domain,
    databaseName: requiredString(
      value.databaseName,
      /^[a-zA-Z_][a-zA-Z0-9_$-]{0,62}$/,
      "database name",
    ),
    schema: "public",
    status: value.status,
  };
}

function parseEnvironment(value: unknown): RegistryEnvironment {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["id", "kind", "status", "expiresAt", "targets"]) ||
    value.kind !== "clone" ||
    (value.status !== "active" && value.status !== "revoked") ||
    typeof value.expiresAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.expiresAt) ||
    !Array.isArray(value.targets)
  ) {
    throw new Error("Trusted clone registry has an invalid environment entry.");
  }
  const expiresAt = new Date(value.expiresAt);
  if (
    !Number.isFinite(expiresAt.getTime()) ||
    expiresAt.toISOString() !== value.expiresAt
  ) {
    throw new Error("Trusted clone registry has an invalid expiry.");
  }
  return {
    id: requiredString(
      value.id,
      ENVIRONMENT_ID_PATTERN,
      "environment identifier",
    ),
    kind: "clone",
    status: value.status,
    expiresAt: value.expiresAt,
    targets: value.targets.map(parseTarget),
  };
}

function parseRegistry(value: unknown): TrustedCloneRegistry {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      "version",
      "nonProductionOrganizationIds",
      "denylist",
      "environments",
    ]) ||
    value.version !== 1 ||
    !Array.isArray(value.nonProductionOrganizationIds) ||
    !isRecord(value.denylist) ||
    !hasExactKeys(value.denylist, ["production", "staging"]) ||
    !Array.isArray(value.denylist.production) ||
    !Array.isArray(value.denylist.staging) ||
    !Array.isArray(value.environments)
  ) {
    throw new Error("Trusted clone registry is invalid.");
  }

  const nonProductionOrganizationIds =
    value.nonProductionOrganizationIds.map((organizationId) =>
      requiredString(
        organizationId,
        SAFE_ID_PATTERN,
        "non-production organization identifier",
      ),
    );
  const production = value.denylist.production.map(parseResource);
  const staging = value.denylist.staging.map(parseResource);
  const environments = value.environments.map(parseEnvironment);
  const protectedResources = [...production, ...staging];
  const protectedProjectRefs = protectedResources.map(
    (resource) => resource.projectRef,
  );
  const protectedOrganizationIds = protectedResources.map(
    (resource) => resource.organizationId,
  );
  const environmentIds = environments.map((environment) => environment.id);
  const cloneProjectRefs = environments.flatMap((environment) =>
    environment.targets.map((target) => target.projectRef),
  );

  if (
    nonProductionOrganizationIds.length === 0 ||
    production.length === 0 ||
    staging.length === 0 ||
    environments.length === 0 ||
    new Set(nonProductionOrganizationIds).size !==
      nonProductionOrganizationIds.length ||
    new Set(protectedProjectRefs).size !== protectedProjectRefs.length ||
    new Set(environmentIds).size !== environmentIds.length ||
    new Set(cloneProjectRefs).size !== cloneProjectRefs.length ||
    nonProductionOrganizationIds.some((organizationId) =>
      protectedOrganizationIds.includes(organizationId),
    ) ||
    cloneProjectRefs.some((projectRef) =>
      protectedProjectRefs.includes(projectRef),
    )
  ) {
    throw new Error("Trusted clone registry is incomplete or ambiguous.");
  }

  return {
    version: 1,
    nonProductionOrganizationIds,
    denylist: { production, staging },
    environments,
  };
}

function readProtectedRegistry(): unknown {
  if (process.platform !== "linux") {
    throw new Error("Trusted clone registry is unavailable.");
  }

  let descriptor: number | undefined;
  try {
    const directory = lstatSync(dirname(REGISTRY_PATH));
    if (
      !directory.isDirectory() ||
      directory.isSymbolicLink() ||
      directory.uid !== 0 ||
      (directory.mode & 0o022) !== 0
    ) {
      throw new Error("Untrusted registry directory.");
    }

    descriptor = openSync(
      REGISTRY_PATH,
      fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW,
    );
    const file = fstatSync(descriptor);
    if (
      !file.isFile() ||
      file.uid !== 0 ||
      (file.mode & 0o027) !== 0 ||
      (file.mode & 0o400) === 0 ||
      (file.mode & 0o111) !== 0
    ) {
      throw new Error("Untrusted registry file.");
    }
    return JSON.parse(readFileSync(descriptor, "utf8")) as unknown;
  } catch {
    throw new Error("Trusted clone registry is unavailable or invalid.");
  } finally {
    if (descriptor !== undefined) closeSync(descriptor);
  }
}

function parseDatabaseTarget(value: string): {
  projectRef: string;
  databaseName: string;
} {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Clone database target is invalid.");
  }

  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    !url.username ||
    !url.password ||
    url.searchParams.size !== 1 ||
    url.searchParams.getAll("sslmode").length !== 1 ||
    url.searchParams.get("sslmode") !== "verify-full" ||
    url.hash
  ) {
    throw new Error("Clone database target is not an approved TLS target.");
  }

  const hostname = url.hostname.toLowerCase();
  const directProjectRef = /^db\.([a-z0-9]+)\.supabase\.co$/.exec(hostname)?.[1];
  const isPooler = /^[a-z0-9-]+\.pooler\.supabase\.com$/.test(hostname);
  const poolerProjectRef = isPooler
    ? decodeURIComponent(url.username).split(".").at(-1)
    : undefined;
  const projectRef = directProjectRef ?? poolerProjectRef;
  const port = url.port || "5432";
  if (
    !projectRef ||
    !PROJECT_REF_PATTERN.test(projectRef) ||
    (directProjectRef && port !== "5432") ||
    (isPooler && !["5432", "6543"].includes(port))
  ) {
    throw new Error("Clone database target is not a supported Supabase endpoint.");
  }

  const databaseName = decodeURIComponent(url.pathname.slice(1));
  if (!databaseName) {
    throw new Error("Clone database target does not identify a database.");
  }
  return { projectRef, databaseName };
}

async function getProviderProject(
  projectRef: string,
  managementToken: string,
  fetchImpl: typeof fetch,
): Promise<{ projectRef: string; organizationId: string; status: string }> {
  let response: Response;
  try {
    response = await fetchImpl(
      `${SUPABASE_PROJECT_API}${encodeURIComponent(projectRef)}`,
      {
        headers: { Authorization: `Bearer ${managementToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      },
    );
  } catch {
    throw new Error("Trusted provider identity verification is unavailable.");
  }
  if (!response.ok) {
    throw new Error("Trusted provider identity verification failed.");
  }

  let project: unknown;
  try {
    project = await response.json();
  } catch {
    throw new Error("Trusted provider identity response is invalid.");
  }
  if (!isRecord(project)) {
    throw new Error("Trusted provider identity response is invalid.");
  }
  const id = typeof project.id === "string" ? project.id : "";
  const organizationId =
    typeof project.organization_id === "string"
      ? project.organization_id
      : "";
  const status = typeof project.status === "string" ? project.status : "";
  if (!id || !organizationId || !status) {
    throw new Error("Trusted provider identity response is incomplete.");
  }
  return { projectRef: id, organizationId, status };
}

function isDenied(
  resource: RegistryResource,
  denylist: TrustedCloneRegistry["denylist"],
): boolean {
  return [...denylist.production, ...denylist.staging].some(
    (denied) =>
      denied.projectRef === resource.projectRef ||
      denied.organizationId === resource.organizationId,
  );
}

export async function verifyTrustedCloneEnvironment(
  input: TrustedCloneVerificationInput,
  dependencies: TrustedCloneVerifierDependencies = {},
): Promise<void> {
  if (!ENVIRONMENT_ID_PATTERN.test(input.environmentId)) {
    throw new Error("A registered clone environment must be selected.");
  }
  const managementToken = input.managementToken?.trim();
  if (!managementToken) {
    throw new Error("Trusted provider identity credentials are unavailable.");
  }

  let rawRegistry: unknown;
  try {
    rawRegistry = await (dependencies.loadRegistry ?? readProtectedRegistry)();
  } catch {
    throw new Error("Trusted clone registry is unavailable or invalid.");
  }
  const registry = parseRegistry(rawRegistry);
  const environments = registry.environments.filter(
    (environment) => environment.id === input.environmentId,
  );
  if (environments.length !== 1) {
    throw new Error("Clone environment is missing or ambiguous in the registry.");
  }

  const environment = environments[0];
  const now = dependencies.now?.() ?? new Date();
  if (
    environment.kind !== "clone" ||
    environment.status !== "active" ||
    new Date(environment.expiresAt).getTime() <= now.getTime()
  ) {
    throw new Error("Clone environment is not active.");
  }

  const targetsByDomain = {
    cms: environment.targets.filter((target) => target.domain === "cms"),
    event: environment.targets.filter((target) => target.domain === "event"),
  };
  if (
    targetsByDomain.cms.length !== 1 ||
    targetsByDomain.event.length !== 1 ||
    environment.targets.length !== 2
  ) {
    throw new Error("Clone environment targets are missing or ambiguous.");
  }
  const targets = [
    {
      target: targetsByDomain.cms[0],
      value: input.cmsDatabaseUrl,
    },
    {
      target: targetsByDomain.event[0],
      value: input.eventDatabaseUrl,
    },
  ];
  const projectRefs = new Set<string>();

  for (const { target, value } of targets) {
    if (
      target.provider !== "supabase" ||
      target.status !== "active" ||
      !registry.nonProductionOrganizationIds.includes(target.organizationId)
    ) {
      throw new Error("Clone target is not registered as active non-production.");
    }

    const actual = parseDatabaseTarget(value);
    if (isDenied({ ...target, projectRef: actual.projectRef }, registry.denylist)) {
      throw new Error("Production and staging targets are denied.");
    }
    if (
      actual.projectRef !== target.projectRef ||
      actual.databaseName !== target.databaseName
    ) {
      throw new Error("Database target does not match its registered domain identity.");
    }
    if (isDenied(target, registry.denylist)) {
      throw new Error("Production and staging targets are denied.");
    }
    if (projectRefs.has(actual.projectRef)) {
      throw new Error("CMS and Event clone targets must be distinct.");
    }
    projectRefs.add(actual.projectRef);
  }

  const fetchImpl = dependencies.fetchImpl ?? fetch;
  for (const { target } of targets) {
    const project = await getProviderProject(
      target.projectRef,
      managementToken,
      fetchImpl,
    );
    if (
      project.projectRef !== target.projectRef ||
      project.organizationId !== target.organizationId ||
      project.status !== "ACTIVE_HEALTHY" ||
      !registry.nonProductionOrganizationIds.includes(project.organizationId) ||
      isDenied(
        {
          provider: "supabase",
          projectRef: project.projectRef,
          organizationId: project.organizationId,
        },
        registry.denylist,
      )
    ) {
      throw new Error("Provider identity does not match the approved clone registry.");
    }
  }
}
