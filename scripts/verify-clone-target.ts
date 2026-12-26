import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyTrustedCloneEnvironment } from "../lib/config/trusted-clone-verifier";

const ENVIRONMENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,62}$/;

async function main(): Promise<void> {
  const [option] = process.argv.slice(2);
  if (
    process.argv.length !== 3 ||
    !option?.startsWith("--environment=") ||
    !ENVIRONMENT_ID_PATTERN.test(option.slice("--environment=".length))
  ) {
    throw new Error("Provide exactly one registered --environment selector.");
  }

  await verifyTrustedCloneEnvironment({
    environmentId: option.slice("--environment=".length),
    cmsDatabaseUrl: process.env.CMS_DATABASE_URL ?? "",
    eventDatabaseUrl: process.env.EVENT_DATABASE_URL ?? "",
    managementToken: process.env.MIGRATION_CLONE_PROVIDER_TOKEN,
  });
  console.log("CMS and Event clone identities verified.");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof Error
        ? error.message
        : "Clone identity verification failed.",
    );
    process.exitCode = 1;
  });
}
