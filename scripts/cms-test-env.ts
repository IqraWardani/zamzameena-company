import { execFile, spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { parse } from "dotenv";
import { setTimeout as delay } from "node:timers/promises";
import {
  assertCmsTestStackStatusIdentity,
  assertCmsTestEnvironment,
  CMS_TEST_DATABASE_FALLBACK_KEYS,
  CMS_TEST_ENV_FILE,
  CMS_TEST_REQUIRED_ENV_KEYS,
  CMS_TEST_STACK_ID,
  CMS_TEST_STACK_VERIFIED_ENV,
  selectCmsTestStackId,
} from "../lib/config/cms-test-environment";

const execFileAsync = promisify(execFile);
const projectRoot = process.cwd();
const mode = process.argv[2];
const prismaArgs = process.argv.slice(3);
const COMMAND_TIMEOUT_MS = 180_000;
const STACK_WAIT_TIMEOUT_MS = 120_000;
const API_WAIT_TIMEOUT_MS = 120_000;
const AUTH_WAIT_TIMEOUT_MS = 120_000;

type JsonRecord = Record<string, unknown>;

type StackStatus = {
  identity: {
    name: string;
    projectRoot: string;
    branchContext?: string;
  };
  runtime: string;
  lifecycle: string | null;
  owner: string;
  services: Array<{
    service: string;
    state: string;
    health: string | null;
  }>;
  endpoints: Record<string, { address: string; port: number }>;
  env: Record<string, string>;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJson(output: string, context: string): JsonRecord {
  try {
    const parsed: unknown = JSON.parse(output);
    if (!isRecord(parsed)) throw new Error("Expected an object.");
    return parsed;
  } catch {
    throw new Error(`Could not read Supabase ${context} output.`);
  }
}

async function runCaptured(
  command: string,
  args: string[],
  timeout = 15_000,
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(command, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        SUPABASE_EXPERIMENTAL_STACK: "1",
      },
      encoding: "utf8",
      timeout,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch {
    throw new Error(`Could not run ${command}. Check that it is installed and available.`);
  }
}

function runQuietly(
  command: string,
  args: string[],
  timeout: number,
): Promise<void> {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        SUPABASE_EXPERIMENTAL_STACK: "1",
      },
      stdio: "ignore",
      windowsHide: true,
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeout);

    child.once("error", () => {
      clearTimeout(timer);
      rejectCommand(new Error(`Could not run ${command}.`));
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        rejectCommand(new Error(`${command} did not finish before the timeout.`));
      } else if (code === 0) {
        resolveCommand();
      } else {
        rejectCommand(new Error(`${command} exited unsuccessfully.`));
      }
    });
  });
}

function runChild(command: string, args: string[]): Promise<number> {
  return new Promise((resolveChild, rejectChild) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      env: {
        ...process.env,
        NODE_ENV: "development",
        NEXT_TELEMETRY_DISABLED: "1",
      },
      stdio: "inherit",
      windowsHide: true,
    });

    const forwardInterrupt = () => child.kill("SIGINT");
    const forwardTermination = () => child.kill("SIGTERM");
    process.on("SIGINT", forwardInterrupt);
    process.on("SIGTERM", forwardTermination);

    child.once("error", () => {
      process.off("SIGINT", forwardInterrupt);
      process.off("SIGTERM", forwardTermination);
      rejectChild(new Error("Could not start the CMS-test command."));
    });
    child.once("close", (code) => {
      process.off("SIGINT", forwardInterrupt);
      process.off("SIGTERM", forwardTermination);
      resolveChild(code ?? 1);
    });
  });
}

function requiredString(
  value: unknown,
  description: string,
  context: string,
): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Supabase ${context} is missing ${description}.`);
  }
  return value;
}

function parseStackStatus(output: string): StackStatus {
  const parsed = parseJson(output, "stack status");
  const identity = isRecord(parsed.identity) ? parsed.identity : {};
  const rawServices = Array.isArray(parsed.services) ? parsed.services : [];
  const rawEndpoints = isRecord(parsed.endpoints) ? parsed.endpoints : {};
  const rawEnv = isRecord(parsed.env) ? parsed.env : {};
  const services = rawServices.flatMap((service) => {
    if (!isRecord(service)) return [];
    return [{
      service: requiredString(service.service, "service name", "stack status"),
      state: requiredString(service.state, "service state", "stack status"),
      health: typeof service.health === "string" ? service.health : null,
    }];
  });
  const endpoints: StackStatus["endpoints"] = {};
  for (const [name, endpoint] of Object.entries(rawEndpoints)) {
    if (!isRecord(endpoint)) continue;
    if (
      typeof endpoint.address === "string" &&
      typeof endpoint.port === "number" &&
      Number.isInteger(endpoint.port)
    ) {
      endpoints[name] = { address: endpoint.address, port: endpoint.port };
    }
  }
  const env = Object.fromEntries(
    Object.entries(rawEnv).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );

  return {
    identity: {
      name: requiredString(identity.name, "stack name", "stack status"),
      projectRoot: requiredString(
        identity.project_root,
        "project root",
        "stack status",
      ),
      ...(typeof identity.branch_context === "string"
        ? { branchContext: identity.branch_context }
        : {}),
    },
    runtime: requiredString(parsed.runtime, "runtime", "stack status"),
    lifecycle: typeof parsed.lifecycle === "string" ? parsed.lifecycle : null,
    owner: requiredString(parsed.owner, "owner state", "stack status"),
    services,
    endpoints,
    env,
  };
}

function assertStackIdentity(status: StackStatus): void {
  assertCmsTestStackStatusIdentity(status, projectRoot);
}

function databaseIsHealthy(status: StackStatus): boolean {
  const database = status.services.find(
    (service) => service.service === "database",
  );
  return (
    status.owner === "reachable" &&
    status.lifecycle === "running" &&
    database?.state === "running" &&
    database.health === "healthy"
  );
}

function getConnectionEnvironment(status: StackStatus): {
  databaseUrl: string;
  apiUrl: string;
  anonKey: string;
  secretKey: string;
} {
  const databaseUrl = requiredString(status.env.DB_URL, "DB_URL", "stack status");
  const apiUrl = requiredString(status.env.API_URL, "API_URL", "stack status");
  const anonKey = requiredString(
    status.env.PUBLISHABLE_KEY || status.env.ANON_KEY,
    "PUBLISHABLE_KEY or ANON_KEY",
    "stack status",
  );
  const secretKey = requiredString(
    status.env.SECRET_KEY || status.env.SERVICE_ROLE_KEY,
    "SECRET_KEY or SERVICE_ROLE_KEY",
    "stack status",
  );
  const dbEndpoint = status.endpoints["database.sql"];
  const apiEndpoint = status.endpoints["auth.http"];

  let database: URL;
  let api: URL;
  try {
    database = new URL(databaseUrl);
    api = new URL(apiUrl);
  } catch {
    throw new Error("Supabase status returned invalid CMS-test endpoints.");
  }

  if (
    !dbEndpoint ||
    !apiEndpoint ||
    database.port !== String(dbEndpoint.port) ||
    api.port !== String(apiEndpoint.port) ||
    database.hostname !== dbEndpoint.address ||
    api.hostname !== apiEndpoint.address
  ) {
    throw new Error("CMS-test endpoint URLs do not match the verified stack.");
  }
  const restEndpoint = status.endpoints["rest.http"];
  if (
    !restEndpoint ||
    api.hostname !== restEndpoint.address ||
    api.port !== String(restEndpoint.port)
  ) {
    throw new Error("CMS-test REST endpoint does not match the verified API target.");
  }

  return { databaseUrl, apiUrl, anonKey, secretKey };
}

async function readStackStatus(stackId: string): Promise<StackStatus> {
  const output = await runCaptured("supabase", [
    "stack",
    "status",
    "--stack",
    stackId,
    "--workdir",
    projectRoot,
    "--output-format",
    "json",
  ]);
  const status = parseStackStatus(output);
  assertStackIdentity(status);
  return status;
}

async function assertSavedDockerStackExists(): Promise<string> {
  const output = await runCaptured("supabase", [
    "stack",
    "list",
    "--workdir",
    projectRoot,
    "--output-format",
    "json",
  ]);
  const parsed = parseJson(output, "stack list");
  const stacks = Array.isArray(parsed.stacks) ? parsed.stacks : [];
  return selectCmsTestStackId(stacks, projectRoot);
}

async function assertDockerAvailable(): Promise<void> {
  try {
    const output = await runCaptured("docker", [
      "info",
      "--format",
      "{{.ServerVersion}}",
    ]);
    if (!output.trim()) throw new Error("Empty Docker response.");
  } catch {
    throw new Error(
      "Docker/OrbStack is unavailable. Start OrbStack, then run npm run dev again.",
    );
  }
}

async function startCmsTestStack(stackId: string): Promise<void> {
  try {
    await runQuietly(
      "supabase",
      [
        "stack",
        "start",
        "--stack",
        stackId,
        "--runtime",
        "docker",
        "--workdir",
        projectRoot,
      ],
      COMMAND_TIMEOUT_MS,
    );
  } catch {
    throw new Error(
      "Supabase could not start the saved CMS-test stack. No reset or volume operation was run.",
    );
  }
}

async function waitForHealthyDatabase(stackId: string): Promise<StackStatus> {
  const deadline = Date.now() + STACK_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const status = await readStackStatus(stackId);
    if (databaseIsHealthy(status)) {
      getConnectionEnvironment(status);
      return status;
    }
    await delay(1_000);
  }
  throw new Error("The CMS-test database did not become healthy before the startup timeout.");
}

async function waitForApi(status: StackStatus): Promise<boolean> {
  const { apiUrl, anonKey } = getConnectionEnvironment(status);
  const endpoint = new URL("/rest/v1/", apiUrl);
  const deadline = Date.now() + API_WAIT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(endpoint, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
        },
        signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel();
      if (response.ok) return true;
    } catch {
      // Supabase's lazy REST service may need several seconds to activate.
    }
    await delay(1_000);
  }
  return false;
}

async function waitForAuth(status: StackStatus): Promise<boolean> {
  const { apiUrl } = getConnectionEnvironment(status);
  const endpoint = new URL("/auth/v1/health", apiUrl);
  const deadline = Date.now() + AUTH_WAIT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(endpoint, {
        signal: AbortSignal.timeout(3_000),
      });
      await response.body?.cancel();
      if (response.status === 200) return true;
    } catch {
      // Supabase Auth may need time to wake from its lazy state.
    }
    await delay(1_000);
  }
  return false;
}

async function ensureCmsTestStack(): Promise<StackStatus> {
  await assertDockerAvailable();
  const stackId = await assertSavedDockerStackExists();

  let status = await readStackStatus(stackId);
  getConnectionEnvironment(status);
  if (!databaseIsHealthy(status)) {
    await startCmsTestStack(stackId);
    status = await waitForHealthyDatabase(stackId);
  } else {
    getConnectionEnvironment(status);
  }

  if (!(await waitForApi(status))) {
    await startCmsTestStack(stackId);
    status = await waitForHealthyDatabase(stackId);
    if (!(await waitForApi(status))) {
      throw new Error("The CMS-test Supabase API did not become ready.");
    }
  }

  if (!(await waitForAuth(status))) {
    throw new Error("The verified CMS-test Supabase Auth endpoint did not become healthy.");
  }

  return status;
}

function loadCmsTestEnvironment(): void {
  const envFilePath = resolve(projectRoot, CMS_TEST_ENV_FILE);
  if (!existsSync(envFilePath)) {
    throw new Error(`Missing required ${CMS_TEST_ENV_FILE}.`);
  }

  const fileEnvironment = parse(readFileSync(envFilePath, "utf8"));
  const allowedKeys = new Set<string>([
    ...CMS_TEST_REQUIRED_ENV_KEYS,
    ...CMS_TEST_DATABASE_FALLBACK_KEYS,
  ]);
  const unexpectedKeys = Object.keys(fileEnvironment).filter(
    (key) => !allowedKeys.has(key),
  );
  if (unexpectedKeys.length > 0) {
    throw new Error(
      `Unsupported variables in ${CMS_TEST_ENV_FILE}: ${unexpectedKeys.join(", ")}.`,
    );
  }

  const missingKeys = CMS_TEST_REQUIRED_ENV_KEYS.filter(
    (key) => !fileEnvironment[key]?.trim(),
  );
  if (missingKeys.length > 0) {
    throw new Error(
      `${CMS_TEST_ENV_FILE} is missing required variables: ${missingKeys.join(", ")}.`,
    );
  }

  const fallbackKeysInFile = CMS_TEST_DATABASE_FALLBACK_KEYS.filter((key) =>
    Object.hasOwn(fileEnvironment, key),
  );
  if (fallbackKeysInFile.length > 0) {
    throw new Error(
      `${CMS_TEST_ENV_FILE} must not define database fallbacks: ${fallbackKeysInFile.join(", ")}.`,
    );
  }

  const inheritedKeys = [
    ...CMS_TEST_REQUIRED_ENV_KEYS,
    ...CMS_TEST_DATABASE_FALLBACK_KEYS,
    CMS_TEST_STACK_VERIFIED_ENV,
  ].filter((key) => process.env[key]?.trim());
  if (inheritedKeys.length > 0) {
    throw new Error(
      `Unset inherited environment variables before using ${CMS_TEST_ENV_FILE}: ${inheritedKeys.join(", ")}.`,
    );
  }

  for (const key of CMS_TEST_REQUIRED_ENV_KEYS) {
    const value = fileEnvironment[key];
    if (!value) {
      throw new Error(`${CMS_TEST_ENV_FILE} contains an empty ${key}.`);
    }
    process.env[key] = value;
  }

  for (const key of CMS_TEST_DATABASE_FALLBACK_KEYS) {
    process.env[key] = "";
  }
  assertCmsTestEnvironment(process.env);
}

function applyStackEnvironment(status: StackStatus): void {
  const connection = getConnectionEnvironment(status);
  process.env.CMS_DATABASE_URL = connection.databaseUrl;
  process.env.CMS_SUPABASE_URL = connection.apiUrl;
  process.env.NEXT_PUBLIC_SUPABASE_URL = connection.apiUrl;
  process.env.CMS_SUPABASE_SECRET_KEY = connection.secretKey;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = connection.anonKey;
  assertCmsTestEnvironment(process.env);
  process.env[CMS_TEST_STACK_VERIFIED_ENV] = CMS_TEST_STACK_ID;
}

function isAllowedPrismaCommand(args: readonly string[]): boolean {
  const allowedCommands = [
    ["cms", "generate"],
    ["cms", "validate"],
    ["cms", "migrate", "status"],
    ["cms", "migrate", "deploy"],
    ["event", "generate"],
    ["event", "validate"],
    ["event", "migrate", "status"],
    ["event", "migrate", "deploy"],
  ];
  return allowedCommands.some(
    (command) =>
      command.length === args.length &&
      command.every((value, index) => args[index] === value),
  );
}

function prismaCommand(args: readonly string[]): string[] {
  const [domain, ...prismaArgs] = args;
  if (domain !== "cms" && domain !== "event") {
    throw new Error("Choose the `cms` or `event` Prisma configuration.");
  }
  return [
    resolve(projectRoot, "node_modules/prisma/build/index.js"),
    ...prismaArgs,
    `--config=prisma.${domain}.config.ts`,
  ];
}

async function main(): Promise<void> {
  if (
    mode !== "dev" &&
    mode !== "prisma" &&
    mode !== "bootstrap-super-admin"
  ) {
    throw new Error(
      "Use this runner with `dev`, an allowlisted Prisma command, or Super Admin bootstrap.",
    );
  }

  if (
    (mode === "dev" && prismaArgs.length > 0) ||
    (mode === "prisma" && !isAllowedPrismaCommand(prismaArgs))
  ) {
    throw new Error(
      "Prisma test commands are limited to generate, validate, migrate status, CMS migrate deploy, and verified local Event migrate deploy.",
    );
  }

  if (mode === "bootstrap-super-admin" && prismaArgs.length > 0) {
    throw new Error(
      "Super Admin bootstrap does not accept additional command arguments.",
    );
  }

  loadCmsTestEnvironment();
  const status = await ensureCmsTestStack();
  applyStackEnvironment(status);

  if (mode === "bootstrap-super-admin") {
    process.exitCode = await runChild(
      process.execPath,
      [
        "--import=tsx",
        resolve(projectRoot, "scripts/bootstrap-super-admin.ts"),
      ],
    );
    return;
  }

  const command = mode === "dev"
    ? [
        resolve(projectRoot, "node_modules/next/dist/bin/next"),
        "dev",
        "--hostname",
        "127.0.0.1",
      ]
    : prismaCommand(prismaArgs);
  process.exitCode = await runChild(process.execPath, command);
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "The CMS-test command failed.",
  );
  process.exitCode = 1;
});
