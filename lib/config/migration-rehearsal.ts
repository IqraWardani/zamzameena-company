import { assertDatabaseEnvironment } from "@/lib/config/database";
import {
  verifyTrustedCloneEnvironment,
  type TrustedCloneVerifierDependencies,
} from "@/lib/config/trusted-clone-verifier";

const ENVIRONMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;

export type MigrationDomain = "cms" | "event";

export type MigrationRehearsalOptions = {
  domain: MigrationDomain;
  target: "clone";
  environmentId: string;
};

export type MigrationRehearsalEnvironment = Readonly<
  Record<string, string | undefined>
>;

export function parseMigrationRehearsalArguments(
  args: readonly string[],
): MigrationRehearsalOptions {
  const [domainValue, ...options] = args;
  if (domainValue !== "cms" && domainValue !== "event") {
    throw new Error("Choose the `cms` or `event` rehearsal target.");
  }
  if (options.length !== 2 || new Set(options).size !== options.length) {
    throw new Error("Invalid or duplicate migration rehearsal options.");
  }

  const targetOption = options.find((option) => option.startsWith("--target="));
  const environmentOption = options.find((option) =>
    option.startsWith("--environment="),
  );
  const environmentId = environmentOption?.slice("--environment=".length);
  if (
    targetOption === "--target=clone" &&
    environmentId &&
    ENVIRONMENT_ID_PATTERN.test(environmentId)
  ) {
    return { domain: domainValue, target: "clone", environmentId };
  }

  throw new Error(
    "Use exactly --target=clone --environment=<registered-environment>.",
  );
}

export async function runMigrationRehearsal(
  args: readonly string[],
  environment: MigrationRehearsalEnvironment,
  runMigration: (domain: MigrationDomain) => number | Promise<number>,
  verifierDependencies?: TrustedCloneVerifierDependencies,
): Promise<number> {
  const options = parseMigrationRehearsalArguments(args);
  assertDatabaseEnvironment(environment);

  await verifyTrustedCloneEnvironment(
    {
      environmentId: options.environmentId,
      cmsDatabaseUrl: environment.CMS_DATABASE_URL ?? "",
      eventDatabaseUrl: environment.EVENT_DATABASE_URL ?? "",
      managementToken: environment.MIGRATION_CLONE_PROVIDER_TOKEN,
    },
    verifierDependencies,
  );

  return runMigration(options.domain);
}
