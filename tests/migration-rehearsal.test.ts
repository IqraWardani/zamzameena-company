import assert from "node:assert/strict";
import test from "node:test";
import {
  parseMigrationRehearsalArguments,
  runMigrationRehearsal,
  type MigrationRehearsalEnvironment,
} from "../lib/config/migration-rehearsal";
import type {
  TrustedCloneVerifierDependencies,
} from "../lib/config/trusted-clone-verifier";

const CMS_PROJECT = "cmsclone123456789012";
const EVENT_PROJECT = "eventclone1234567890";
const PRODUCTION_PROJECT = "prodclone1234567890";
const STAGING_PROJECT = "stageclone1234567890";
const ENVIRONMENT_ID = "clone-rehearsal-q4";

function databaseUrl(projectRef: string, database = "postgres"): string {
  return `postgresql://rehearsal:fixture@db.${projectRef}.supabase.co:5432/${database}?sslmode=verify-full`;
}

function validRegistry() {
  return {
    version: 1,
    nonProductionOrganizationIds: ["org-clones"],
    denylist: {
      production: [
        {
          provider: "supabase",
          projectRef: PRODUCTION_PROJECT,
          organizationId: "org-production",
        },
      ],
      staging: [
        {
          provider: "supabase",
          projectRef: STAGING_PROJECT,
          organizationId: "org-staging",
        },
      ],
    },
    environments: [
      {
        id: ENVIRONMENT_ID,
        kind: "clone",
        status: "active",
        expiresAt: "2099-12-31T23:59:59.000Z",
        targets: [
          {
            domain: "cms",
            provider: "supabase",
            projectRef: CMS_PROJECT,
            organizationId: "org-clones",
            databaseName: "postgres",
            schema: "public",
            status: "active",
          },
          {
            domain: "event",
            provider: "supabase",
            projectRef: EVENT_PROJECT,
            organizationId: "org-clones",
            databaseName: "postgres",
            schema: "public",
            status: "active",
          },
        ],
      },
    ],
  };
}

function environment(
  cmsProject = CMS_PROJECT,
  eventProject = EVENT_PROJECT,
): MigrationRehearsalEnvironment {
  return {
    CMS_DATABASE_URL: databaseUrl(cmsProject),
    EVENT_DATABASE_URL: databaseUrl(eventProject),
    MIGRATION_CLONE_PROVIDER_TOKEN: "fixture-token-not-a-credential",
  };
}

function dependencies(
  registry: unknown = validRegistry(),
  options: {
    unavailable?: boolean;
    wrongOrganization?: string;
    failedProject?: string;
  } = {},
): TrustedCloneVerifierDependencies {
  return {
    loadRegistry: async () => {
      if (options.unavailable) throw new Error("fixture registry unavailable");
      return registry;
    },
    fetchImpl: async (input) => {
      const projectRef = new URL(String(input)).pathname.split("/").at(-1) ?? "";
      if (options.failedProject === projectRef) {
        return new Response(null, { status: 503 });
      }
      return new Response(
        JSON.stringify({
          id: projectRef,
          organization_id:
            options.wrongOrganization === projectRef
              ? "org-untrusted"
              : "org-clones",
          status: "ACTIVE_HEALTHY",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
    now: () => new Date("2026-12-19T00:00:00.000Z"),
  };
}

const validArgs = [
  "cms",
  "--target=clone",
  `--environment=${ENVIRONMENT_ID}`,
] as const;

test("argument parser accepts only a domain, clone target, and registry environment selector", () => {
  assert.deepEqual(parseMigrationRehearsalArguments(validArgs), {
    domain: "cms",
    target: "clone",
    environmentId: ENVIRONMENT_ID,
  });

  for (const args of [
    ["cms", "--target=local", "--confirm-local"],
    ["cms", "--target=clone", `--approve-clone=${CMS_PROJECT}`],
    ["cms", "--target=clone", `--environment=${ENVIRONMENT_ID}`, "--extra"],
    ["cms", "--target=clone", "--environment=Bad_ID"],
    ["cms", "--target=clone", `--environment=${ENVIRONMENT_ID}`, `--environment=${ENVIRONMENT_ID}`],
    ["unknown-domain", "--target=clone", `--environment=${ENVIRONMENT_ID}`],
  ]) {
    assert.throws(() => parseMigrationRehearsalArguments(args));
  }
});

test("valid registered CMS and Event clones allow the domain migration callback", async () => {
  let migrationCalls = 0;
  const result = await runMigrationRehearsal(
    validArgs,
    environment(),
    (domain) => {
      assert.equal(domain, "cms");
      migrationCalls += 1;
      return 23;
    },
    dependencies(),
  );
  assert.equal(result, 23);
  assert.equal(migrationCalls, 1);
});

test("Event rehearsal invokes only the Event migration callback after both identities verify", async () => {
  let migrationCalls = 0;
  const result = await runMigrationRehearsal(
    ["event", ...validArgs.slice(1)],
    environment(),
    (domain) => {
      assert.equal(domain, "event");
      migrationCalls += 1;
      return 0;
    },
    dependencies(),
  );
  assert.equal(result, 0);
  assert.equal(migrationCalls, 1);
});

test("missing domain database URLs fail before registry lookup or migration", async () => {
  let migrationCalls = 0;
  let registryCalls = 0;
  const verifier = dependencies();
  await assert.rejects(
    runMigrationRehearsal(
      validArgs,
      { CMS_DATABASE_URL: databaseUrl(CMS_PROJECT) },
      () => {
        migrationCalls += 1;
        return 0;
      },
      {
        ...verifier,
        loadRegistry: async () => {
          registryCalls += 1;
          return validRegistry();
        },
      },
    ),
    /EVENT_DATABASE_URL/,
  );
  assert.equal(registryCalls, 0);
  assert.equal(migrationCalls, 0);
});

test("invalid or unverified targets never invoke the Prisma migration callback", async () => {
  const cases: Array<{
    env: MigrationRehearsalEnvironment;
    registry?: unknown;
    options?: Parameters<typeof dependencies>[1];
    expected: RegExp;
  }> = [
    {
      env: environment(PRODUCTION_PROJECT),
      expected: /Production and staging targets are denied/,
    },
    {
      env: environment(STAGING_PROJECT),
      expected: /Production and staging targets are denied/,
    },
    {
      env: environment("unknownclone1234567890"),
      expected: /does not match its registered domain identity/,
    },
    {
      env: environment(),
      options: { unavailable: true },
      expected: /Trusted clone registry is unavailable/,
    },
    {
      env: environment(),
      options: { wrongOrganization: CMS_PROJECT },
      expected: /Provider identity does not match/,
    },
    {
      env: environment(),
      options: { failedProject: EVENT_PROJECT },
      expected: /Trusted provider identity verification failed/,
    },
  ];

  for (const scenario of cases) {
    let migrationCalls = 0;
    await assert.rejects(
      runMigrationRehearsal(
        validArgs,
        scenario.env,
        () => {
          migrationCalls += 1;
          return 0;
        },
        dependencies(scenario.registry ?? validRegistry(), scenario.options),
      ),
      scenario.expected,
    );
    assert.equal(migrationCalls, 0);
  }
});
