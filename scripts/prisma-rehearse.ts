import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  runMigrationRehearsal,
  type MigrationDomain,
} from "../lib/config/migration-rehearsal";
import {
  getCmsDatabaseUrl,
  getEventDatabaseUrl,
} from "../lib/config/database";

function redactOutput(value: string): string {
  return value
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[redacted database URL]")
    .replace(/(password\s*[=:]\s*)[^\s,;]+/gi, "$1[redacted]");
}

function runPrismaMigration(domain: MigrationDomain): number {
  const result = spawnSync(
    process.execPath,
    [
      resolve("node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
      `--config=prisma.${domain}.config.ts`,
    ],
    {
      encoding: "utf8",
      env: process.env,
      maxBuffer: 10 * 1024 * 1024,
      stdio: ["inherit", "pipe", "pipe"],
    },
  );

  if (result.stdout) process.stdout.write(redactOutput(result.stdout));
  if (result.stderr) process.stderr.write(redactOutput(result.stderr));
  if (result.error) {
    console.error(`Prisma rehearsal failed to start: ${redactOutput(result.error.message)}`);
    return 1;
  }
  return result.status ?? 1;
}

async function main(): Promise<void> {
  process.exitCode = await runMigrationRehearsal(
    process.argv.slice(2),
    process.env,
    (domain) => {
      if (domain === "cms") getCmsDatabaseUrl();
      else getEventDatabaseUrl();
      return runPrismaMigration(domain);
    },
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof Error ? error.message : "Migration rehearsal guard failed.",
    );
    process.exitCode = 1;
  });
}
