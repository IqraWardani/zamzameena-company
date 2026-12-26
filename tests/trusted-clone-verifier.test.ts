import assert from "node:assert/strict";
import test from "node:test";
import {
  verifyTrustedCloneEnvironment,
  type TrustedCloneVerificationInput,
  type TrustedCloneVerifierDependencies,
} from "../lib/config/trusted-clone-verifier";

const CMS_PROJECT = "cmsclone123456789012";
const EVENT_PROJECT = "eventclone1234567890";
const PRODUCTION_PROJECT = "prodclone1234567890";
const STAGING_PROJECT = "stageclone1234567890";
const ENVIRONMENT_ID = "clone-rehearsal-q4";

function databaseUrl(projectRef: string, database = "postgres"): string {
  return `postgresql://rehearsal:fixture@db.${projectRef}.supabase.co:5432/${database}?sslmode=verify-full`;
}

function input(
  cmsProject = CMS_PROJECT,
  eventProject = EVENT_PROJECT,
): TrustedCloneVerificationInput {
  return {
    environmentId: ENVIRONMENT_ID,
    cmsDatabaseUrl: databaseUrl(cmsProject),
    eventDatabaseUrl: databaseUrl(eventProject),
    managementToken: "fixture-token-not-a-credential",
  };
}

function registry() {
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

function dependencies(
  registryValue: unknown = registry(),
  options: {
    unavailable?: boolean;
    wrongOrganization?: string;
    wrongProjectId?: string;
    failedProject?: string;
  } = {},
): TrustedCloneVerifierDependencies & { providerCalls: string[] } {
  const providerCalls: string[] = [];
  return {
    providerCalls,
    loadRegistry: async () => {
      if (options.unavailable) throw new Error("fixture registry unavailable");
      return registryValue;
    },
    fetchImpl: async (request) => {
      const projectRef = new URL(String(request)).pathname.split("/").at(-1) ?? "";
      providerCalls.push(projectRef);
      if (options.failedProject === projectRef) {
        return new Response(null, { status: 503 });
      }
      return new Response(
        JSON.stringify({
          id: options.wrongProjectId === projectRef ? "different-project" : projectRef,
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

test("accepts only the two registered, active Supabase clones after control-plane verification", async () => {
  const deps = dependencies();
  await verifyTrustedCloneEnvironment(input(), deps);
  assert.deepEqual(deps.providerCalls, [CMS_PROJECT, EVENT_PROJECT]);
});

test("accepts a registered Supabase pooler identity and rejects a database-name mismatch", async () => {
  const deps = dependencies();
  await verifyTrustedCloneEnvironment(
    {
      ...input(),
      eventDatabaseUrl: `postgresql://postgres.${EVENT_PROJECT}:fixture@aws-0-region.pooler.supabase.com:6543/postgres?sslmode=verify-full`,
    },
    deps,
  );
  assert.deepEqual(deps.providerCalls, [CMS_PROJECT, EVENT_PROJECT]);

  const mismatch = dependencies();
  await assert.rejects(
    verifyTrustedCloneEnvironment(
      {
        ...input(),
        cmsDatabaseUrl: databaseUrl(CMS_PROJECT, "other_database"),
      },
      mismatch,
    ),
    /does not match its registered domain identity/,
  );
  assert.deepEqual(mismatch.providerCalls, []);
});

test("denies production and staging project identities before provider lookup", async () => {
  for (const projectRef of [PRODUCTION_PROJECT, STAGING_PROJECT]) {
    const deps = dependencies();
    await assert.rejects(
      verifyTrustedCloneEnvironment(input(projectRef), deps),
      /Production and staging targets are denied/,
    );
    assert.deepEqual(deps.providerCalls, []);
  }
});

test("denies a project that is not registered for the selected domain", async () => {
  const deps = dependencies();
  await assert.rejects(
    verifyTrustedCloneEnvironment(input("unlistedclone12345678"), deps),
    /does not match its registered domain identity/,
  );
  assert.deepEqual(deps.providerCalls, []);
});

test("denies provider identity or organization mismatches", async () => {
  const deps = dependencies(registry(), {
    wrongOrganization: CMS_PROJECT,
  });
  await assert.rejects(
    verifyTrustedCloneEnvironment(input(), deps),
    /Provider identity does not match/,
  );
  assert.deepEqual(deps.providerCalls, [CMS_PROJECT]);

  const wrongProject = dependencies(registry(), {
    wrongProjectId: CMS_PROJECT,
  });
  await assert.rejects(
    verifyTrustedCloneEnvironment(input(), wrongProject),
    /Provider identity does not match/,
  );
  assert.deepEqual(wrongProject.providerCalls, [CMS_PROJECT]);
});

test("fails closed when the protected registry is unavailable", async () => {
  const deps = dependencies(registry(), { unavailable: true });
  await assert.rejects(
    verifyTrustedCloneEnvironment(input(), deps),
    /Trusted clone registry is unavailable/,
  );
  assert.deepEqual(deps.providerCalls, []);
});

test("rejects ambiguous targets, revoked clones, and expired environments", async () => {
  const ambiguous = registry();
  ambiguous.environments[0].targets.push(ambiguous.environments[0].targets[0]);
  const revoked = registry();
  revoked.environments[0].targets[0].status = "revoked";
  const revokedEnvironment = registry();
  revokedEnvironment.environments[0].status = "revoked";
  const expired = registry();
  expired.environments[0].expiresAt = "2026-12-18T00:00:00.000Z";

  for (const [invalidRegistry, error] of [
    [ambiguous, /ambiguous/],
    [revoked, /not registered as active non-production/],
    [revokedEnvironment, /Clone environment is not active/],
    [expired, /Clone environment is not active/],
  ] as const) {
    const deps = dependencies(invalidRegistry);
    await assert.rejects(
      verifyTrustedCloneEnvironment(input(), deps),
      error,
    );
    assert.deepEqual(deps.providerCalls, []);
  }
});

test("rejects an unavailable provider verifier and non-verified TLS targets", async () => {
  const failedProvider = dependencies(registry(), {
    failedProject: CMS_PROJECT,
  });
  await assert.rejects(
    verifyTrustedCloneEnvironment(input(), failedProvider),
    /Trusted provider identity verification failed/,
  );
  assert.deepEqual(failedProvider.providerCalls, [CMS_PROJECT]);

  const insecure = dependencies();
  await assert.rejects(
    verifyTrustedCloneEnvironment(
      {
        ...input(),
        cmsDatabaseUrl: databaseUrl(CMS_PROJECT).replace(
          "sslmode=verify-full",
          "sslmode=require",
        ),
      },
      insecure,
    ),
    /not an approved TLS target/,
  );
  assert.deepEqual(insecure.providerCalls, []);
});
