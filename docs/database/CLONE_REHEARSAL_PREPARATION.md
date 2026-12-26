# CMS and Event clone rehearsal preparation

## Status and scope

This is an operations runbook for preparing isolated database and application
clones. It does not authorize or perform a production/staging connection, backup,
restore, data copy, migration, rehearsal, deployment, or cutover.

**Current gate: rehearsal remains operationally disabled.** A remote Supabase
verifier is implemented: it reads a root-owned registry outside the repository,
checks the selected CMS and Event project references against that registry and
the production/staging denylist, then verifies each project through the
authenticated Supabase Management API before Prisma can run. Local Docker
rehearsal is still unsupported. The protected registry, provider credential,
clone projects, and infrastructure review have not been provisioned or verified
in this environment, so rehearsal must remain blocked. The
`--environment=<id>` argument only selects a registry entry; it is not proof.
The old `--approve-clone` UUID and database-local markers are not accepted as
identity evidence. Do not substitute either official `prisma:migrate:*:deploy`
command.

The migration IDs `20270116_0001`, `20270116_0002`, and `20270116_0015` are
future-dated relative to the current date (2026-12-19). Do not rename or reorder
them until the database owner has verified the applied migration history outside
this repository.

## Clone topology

Create separate, disposable resources for each purpose. Never use a production
or staging project as a rehearsal target.

| Resource | Source and purpose | Rehearsal target |
| --- | --- | --- |
| Event migration clone | Point-in-time copy of the current Event SPS database, including all Event business data and its original `public._prisma_migrations` history. Used to rehearse the Event migration and run Event regressions. | Dedicated non-production Event PostgreSQL project/database. |
| CMS source clone | Read-only copy of the legacy combined database from the same approved snapshot used for CMS extraction. Retains the legacy CMS rows, original admin UUIDs, and mixed historical `audit_logs`. | Separate source-only clone; no migrations or test writes. |
| CMS target clone | Fresh database matching the planned CMS production engine, extensions, and schema settings. Apply CMS migrations here, then rehearse the approved CMS data import. | Dedicated non-production CMS project/database, separate from both Event clones and CMS production. |
| CMS Auth rehearsal project | Separate Supabase Auth project for testing sign-in and recovery without production users or credentials. | Non-production Auth project paired with the CMS target clone. |
| CMS and Event Storage rehearsal buckets | Isolated buckets for disposable objects and policy tests. | Non-production projects/buckets only; never point the rehearsal app at production buckets. |
| Application rehearsal host | Separate VPS/VM/network and deployment credentials. | Disposable host with its own Compose project, container names, image tags, and environment file. |

The current data-transfer design identifies the legacy combined Event database as
the CMS row source. The database owner must confirm that this is still the
authoritative source before creating backups. Restore that source separately as
the CMS source clone and, where required, as the Event migration clone; do not
run the Event migration on the CMS source clone.

Keep the Event clone and CMS target physically and logically separate. Do not
add cross-database foreign keys. Event rows keep admin IDs as scalar UUIDs;
preserving each `admin_users.id` exactly is required for Event actor and staff
references.

## Infrastructure and access prerequisites

- Database-owner approval for the source snapshot time, clone purpose, data
  handling, retention/expiry, access list, and destruction process.
- Separate clone project/database identities for CMS source, CMS target, and
  Event target. Record provider, organization/account, project/resource ID,
  database name, region, PostgreSQL major version, extensions, schemas, and
  intended domain in a protected inventory.
- A non-production provider organization/account or an equivalently isolated
  project boundary. Network policy must prevent the rehearsal host from reaching
  production and staging database endpoints.
- A protected provider control-plane credential with read-only scope where
  supported for identity verification; a separate, least-privilege database
  credential for each clone; and separately scoped Supabase Auth/Storage
  credentials. Store credentials in
  the approved secret manager or protected CI environment. Never place values in
  URLs pasted into tickets, shell history, CI logs, or this runbook.
- A trusted registry, controlled outside the database target and outside the
  caller-supplied database URL. It must identify approved CMS and Event clone
  resources and independently maintained production/staging resource IDs.
  Changes to the registry and rehearsal approval require authorized reviewers.
- A tested backup/restore toolchain compatible with the source PostgreSQL major
  version, required extensions, collation/encoding, timezone, and provider
  restrictions. For Supabase, prefer provider-supported backup/PITR restoration
  into a **new project**; do not restore over an existing project.
- Encrypted, access-controlled backup artifact storage with a short retention
  period and a separate checksum/manifest record. A logical dump may contain
  personal and payment-related data; restrict it as if it were the source.
- Disposable CMS Auth users, recovery URLs, site URL, bucket names, and policies.
  The build-time CMS Auth URL and anon key must identify the rehearsal CMS Auth
  project. Never use service-role keys as build arguments.
- A rehearsal operator and independent approver available to verify the target
  inventory and inspect the resulting evidence.

## Trusted registry: creation, approval, and revocation

The verifier reads only this fixed path on its Linux migration host:
`/etc/zas/migration-clone-registry.json`. It does not accept a registry path or
registry contents from a command-line flag or from the database URL. The file
and `/etc/zas` directory must be non-symlinks owned by root and not writable by
group/other; the file must not be world-accessible. A practical deployment is a
root-owned `0750` directory and root-owned `0640` file, readable only by the
restricted migration operator group. Do not run Prisma as root just to read the
registry.

The registry contains identifiers and policy only, never connection URLs,
passwords, tokens, or service-role keys. Its version 1 structure is:

```json
{
  "version": 1,
  "nonProductionOrganizationIds": ["<approved-clone-org-id>"],
  "denylist": {
    "production": [
      {
        "provider": "supabase",
        "projectRef": "<production-project-ref>",
        "organizationId": "<production-org-id>"
      }
    ],
    "staging": [
      {
        "provider": "supabase",
        "projectRef": "<staging-project-ref>",
        "organizationId": "<staging-org-id>"
      }
    ]
  },
  "environments": [
    {
      "id": "<unique-lowercase-environment-id>",
      "kind": "clone",
      "status": "active",
      "expiresAt": "<ISO-8601-expiry>",
      "targets": [
        {
          "domain": "cms",
          "provider": "supabase",
          "projectRef": "<cms-clone-project-ref>",
          "organizationId": "<approved-clone-org-id>",
          "databaseName": "postgres",
          "schema": "public",
          "status": "active"
        },
        {
          "domain": "event",
          "provider": "supabase",
          "projectRef": "<event-clone-project-ref>",
          "organizationId": "<approved-clone-org-id>",
          "databaseName": "postgres",
          "schema": "public",
          "status": "active"
        }
      ]
    }
  ]
}
```

This is a format example, not a usable registry. Replace placeholders only with
values independently obtained from the Supabase control plane. Keep CMS and
Event project references distinct. Each environment must resolve to exactly one
CMS target and one Event target, both in an allowlisted non-production
organization. Every production and staging project/org must remain in its
respective denylist. Do not reuse project references across clone environments.

### Approval and installation

1. The database owner records the source snapshot, domain, data classification,
   intended clone purpose, and expiry.
2. The infrastructure/security owner provisions the separate CMS and Event
   clone projects, confirms their organization/project IDs in the Supabase
   control plane, and verifies they are not production or staging resources.
3. A second authorized reviewer who did not prepare the entry checks the
   source-to-clone mapping, both domain identities, organization allowlist,
   denylist entries, and expiry. The database owner and infrastructure/security
   owner must both approve; the preparer cannot self-approve both roles.
4. Install the reviewed file atomically through the host's root-controlled
   configuration-management process. Set ownership and permissions as above;
   never copy it into the repository or a database. Keep the change record and
   prior registry revision in the approved audit system.
5. Supply `MIGRATION_CLONE_PROVIDER_TOKEN` from the protected secret manager to
   the restricted migration process. It is used only for the hard-coded
   Supabase Management API project lookup. Use a read-only token/scope where
   supported. Do not put it in the registry file, print it, or reuse a
   service-role key.
6. Supply the selected environment ID and both domain database URLs through
   protected runtime configuration. The environment ID only selects a registry
   record. The verifier accepts only direct Supabase database endpoints or
   Supabase pooler endpoints with the registered project reference, expected
   database name, and `sslmode=verify-full`; it rejects arbitrary hosts,
   loopback/tunnel endpoints, URL `options` overrides, and mismatches.
7. Before enabling rehearsal, run the fixture tests and the read-only
   `npm run prisma:clone:verify -- --environment=<registered-environment>`
   command using only disposable project URLs. This command checks the registry
   and provider API and does not connect to either database or invoke Prisma.
   Confirm the API reports the exact project and organization IDs and healthy
   status. Never test this by pointing at production or staging.

### Revocation

- For normal expiry, set the environment and both target statuses to `revoked`
  or let `expiresAt` pass; the verifier rejects inactive/expired entries. Retain
  the revocation record in the controlled change history.
- For an emergency, revoke the provider token and clone database credentials,
  mark the environment/targets revoked, remove the host's runtime access, and
  destroy the clone through the approved provider process. Confirm a subsequent
  guard invocation is rejected before Prisma.
- Do not recycle a project reference into a new environment. Provision a new
  project identity and require a new two-person approval. Keep the independent
  production/staging denylist intact and update it only through the same
  reviewed control process.

## Backup and restore method

### Preferred: provider-native point-in-time clone

1. Select one approved snapshot/PITR point for the source database. Record its
   provider snapshot/backup ID and timestamp in the protected rehearsal record.
2. Restore to a **new, separately identified clone resource**. Do not restore
   into production, staging, or a previously used clone.
3. Use a provider-supported full restore when the clone must retain provider
   database metadata and extensions. For Supabase-managed databases, follow the
   provider procedure for managed schemas and services; do not assume that a
   generic PostgreSQL restore correctly provisions Supabase Auth or Storage.
4. Verify PostgreSQL version, extensions, schema inventory, table inventory,
   sequences, constraints, indexes, and `_prisma_migrations` before rehearsal.

### Alternative: approved logical archive

Use only after the DBA confirms the application schemas and required extension
dependencies. The Prisma models currently use the `public` schema; confirm that
no additional application schema is required before restricting a dump to
`public`. Include `public._prisma_migrations`.

Use a protected libpq service definition and passfile or the approved secret
manager integration; put only a service alias in the command line. Do not put a
connection URL or password in shell history or logs. Example shape:

```sh
umask 077
mkdir -p "$BACKUP_DIR"
pg_dump --format=custom --no-owner --no-acl \
  --schema=public \
  --file="$BACKUP_DIR/event-source.dump" \
  --dbname='service=event_source'
pg_restore --list "$BACKUP_DIR/event-source.dump" > "$BACKUP_DIR/event-source.contents"
sha256sum "$BACKUP_DIR/event-source.dump" > "$BACKUP_DIR/event-source.dump.sha256"
```

On macOS, use `shasum -a 256` if `sha256sum` is unavailable.

Use an equivalent separately named CMS source service for the CMS source
snapshot. A logical archive is not a substitute for provider-native recovery
when provider-managed schemas or extensions are required. If the schema
inventory is broader than `public`, use the DBA-approved schema list; do not
silently omit objects.

Restore only into a newly provisioned, empty clone. Do not use `--clean`, reset,
truncate, or seed against an existing database. Abort and provision a fresh
clone if restore fails; retain the failed-clone evidence, then destroy that
disposable resource through the approved provider process. Confirm that the
archive contains schema definitions, table data, UUID values, sequences,
constraints, indexes, functions/triggers as applicable, and all original
`_prisma_migrations` rows and checksums. `--no-owner --no-acl` intentionally
avoids restoring source ownership/ACLs; recreate only the approved clone roles
and grants separately and record that difference.

For Supabase projects, treat Auth users and Storage objects as separate services,
not as ordinary application-table restore. Provision isolated Auth and Storage
resources and follow their supported export/import/copy process separately.

## Target-identity verifier contract

The implemented verifier proves the Supabase project identity using a protected
root-owned registry and the authenticated provider control plane, both outside
the target database. The selected database URL is only a locator to compare; it
is never accepted as identity proof by itself. The database is not contacted
until the registry and provider project checks succeed.

### Remote provider-backed target

1. Obtain the database URL from protected runtime configuration. Never print or
   persist it in logs. Extract only the Supabase project reference and database
   name; reject unknown providers and unsupported endpoints. Require
   `sslmode=verify-full`.
2. Load `/etc/zas/migration-clone-registry.json` only if its fixed parent/file
   are root-owned, non-symlinks, and not group/world writable. Require an exact
   environment ID and one target for each domain. The environment must be
   active, unexpired, and `kind: clone`; CMS and Event project refs must be
   distinct and the registry must have non-empty production and staging
   denylists. Do not accept a registry path or clone UUID from the caller.
3. Query the hard-coded `https://api.supabase.com/v1/projects/<project-ref>`
   endpoint with `MIGRATION_CLONE_PROVIDER_TOKEN`. Require the returned project
   ID, organization ID, and `ACTIVE_HEALTHY` status to match the registry and
   the allowlisted non-production organization. The URL's provider/project
   reference and database name must also match the registered values, and
   `sslmode=verify-full` is mandatory. The verifier performs this provider
   lookup before a database connection; it does not claim that a database-local
   marker or SQL response proves project identity. It does not issue a SQL
   identity probe: the configured database name is checked against the
   registry, while the Prisma schemas are fixed to `public`. If an additional
   live database/schema probe becomes a requirement, implement it only after
   provider identity validation and before migration, with clone-only tests.
4. Compare the resolved resource against the approved clone allowlist and
   independently controlled production/staging deny lists. Require an exact
   clone allowlist match, a verified non-production ownership boundary, and no
   production/staging match. Reject missing metadata, ambiguous mappings,
   expired approval, API errors, inconsistent endpoint/project IDs, or an
   unavailable identity service.
5. The verifier—not a user-supplied flag—gates the Prisma rehearsal process.
   The environment selector is not authorization. The verifier itself emits
   only generic success/failure and does not persist an audit record. The
   operator must record domain, resource ID, snapshot ID, approval/run ID,
   verifier version, and decision in the approved evidence system without
   recording URLs, credentials, or row data. A provider ID or environment
   variable passed in the same request as the URL is not an independent
   allowlist.

For Supabase, the verifier supports direct database endpoints whose host embeds
the project reference and pooler endpoints whose database username embeds it.
It then compares that reference against both the registry and authenticated
Supabase Control Plane response. Production/staging project references and
organizations are explicitly denied. If the provider API does not return enough
information to prove the mapping or non-production ownership, fail closed; do
not substitute hostname heuristics or a marker row.

### Local Docker target

If local rehearsal is later supported, require a read-only verifier connected to
a local-only Docker context. It must independently prove all of the following
before migration:

- The Docker context is local; `DOCKER_HOST`, a remote context, SSH transport,
  port forwarding, and tunnels are rejected.
- The running/healthy PostgreSQL container has the expected Compose project,
  service, immutable labels, and image identity/digest from the protected
  rehearsal manifest.
- Docker's actual published-port mapping points to that exact container and
  service; loopback and port number alone are never evidence.
- The target database and schema reported by a read-only probe match the
  manifest. The database name, schema, service, and container identities are
  independently expected values.
- Missing Docker, missing/duplicate labels, unhealthy state, unexpected
  mappings, database/schema mismatch, or any verification error stops before
  Prisma is started.

## Baseline and reconciliation checklist

Capture a signed or access-controlled manifest **before** migration or data
transfer. Compare source and clone using read-only queries and local comparison
tools; do not print row data or secrets. Counts alone are insufficient.

### Schema and migration history

- [ ] Record PostgreSQL version, encoding, collation, timezone, extensions,
  schemas, sequences, functions, triggers, constraints, indexes, and ownership/
  grant differences.
- [ ] Compare the complete `_prisma_migrations` history: migration name,
  checksum, started/finished timestamps, rolled-back timestamp, applied-step
  count, and logs/status. Reject failed, unfinished, missing, duplicate, or
  checksum-mismatched entries unless the database owner has explicitly explained
  and approved the discrepancy.
- [ ] For Event, confirm the clone's applied migration IDs match the actual
  source history before rehearsing `20270116_0015_event_database_split`.
  Historical IDs/checksums are immutable; resolve the future-dated migration
  prefix with the owner before changing any file or history.
- [ ] For CMS, record whether the target clone is intentionally empty or has an
  existing CMS migration history. A new empty target must receive both CMS
  migrations in order; an existing target must be compared to its recorded
  history, not treated as empty.

### Row counts, primary keys, and checksums

- [ ] Record row counts and sorted primary-key sets for every table represented
  by `prisma/event/schema.prisma` and `prisma/cms/schema.prisma`, plus the
  legacy CMS tables in the Event source. At minimum include the eight Event
  migration precondition tables: `events`, `event_staff_assignments`,
  `event_key_visuals`, `payments`, `sales_commissions`, `private_documents`,
  `invitation_collections`, and `check_ins`.
- [ ] For CMS data transfer, record counts and primary-key sets for
  `admin_users`, `roles`, `permissions`, `admin_user_roles`,
  `role_permissions`, `media_categories`, `media_posts`,
  `media_gallery_images`, `contact_submissions`, and applicable audit/
  notification tables.
- [ ] For Event, include participant profiles/consents, registrations/answers,
  invoices, payments, tickets, invitations/collections, check-ins, event staff,
  sales/referral/commission records, private documents, key visuals, and
  notifications. Use the actual table names from the Event schema and source
  catalog; do not omit tables because they are not in the migration precondition
  list.
- [ ] Compare sorted primary-key sets, not just totals; check duplicate keys,
  unique email/slug/code constraints, and same-row counts.
- [ ] Hash canonical, deterministically ordered row exports per table using
  primary-key order and a fixed UTC/encoding policy. Compare source/clone hashes
  for unchanged tables. Explicitly document any intentional column transforms
  or excluded transient data before calculating expected hashes.
- [ ] Hash each backup artifact with SHA-256 and verify it after transfer and
  before restore. A dump-file hash proves artifact integrity, not database
  equivalence; retain separate table-level evidence.
- [ ] Check sequences against maximum IDs and expected next values. Verify
  constraints/index definitions, including CMS partial indexes and checks, and
  Event foreign keys before/after migration.

### UUIDs and cross-domain references

- [ ] Assert every CMS `admin_users.id` is unchanged through the CMS copy.
  Preserve role, permission, and category IDs and all join-table references.
- [ ] Extract sorted distinct non-null Event actor/admin UUIDs and compare them
  offline against the CMS clone's `admin_users.id` set. Include references in
  `events`, `event_staff_assignments` (`admin_user_id` and
  `assigned_by_admin_user_id`), `event_key_visuals`, `payments`,
  `sales_commissions`, `private_documents`, `invitation_collections`,
  `check_ins`, and Event audit rows where present. Require zero unexplained
  missing IDs. Do not attempt a cross-database SQL join or add a foreign key.
- [ ] Verify `admin_user_roles.admin_user_id` resolves to CMS
  `admin_users.id`, and `role_permissions` references resolve within CMS.
- [ ] Verify `admin_users.auth_user_id` mappings against the isolated CMS Auth
  project. Do not assume database restore also creates Auth users or that a new
  Auth user will retain a prior UUID. Use only a separately approved,
  supported identity transfer or disposable test accounts and an explicit
  mapping. Preserve `admin_users.id` regardless.
- [ ] For Event migration 0015, prove business row counts and primary-key sets
  are unchanged. Confirm the expected admin foreign keys are removed only from
  the listed runtime tables, no runtime FK still targets legacy `admin_users`,
  and the new `event_audit_logs` schema is correct.
- [ ] Keep legacy mixed `audit_logs` intact in the Event archive. Do not infer
  CMS/Event ownership from actor UUIDs or copy the mixed history into either
  new audit table without an independently approved mapping.
- [ ] Handle `rate_limit_entries` explicitly: copy only if the matching HMAC
  secret and window semantics are deliberately retained; otherwise expect it to
  be omitted and allow old windows to expire. Do not copy password hashes by
  default. Keep `cms_notification_deliveries` empty unless a verified source
  mapping exists.

### Supabase Auth and Storage

- [ ] CMS Auth URL and public anon key point to the rehearsal CMS Auth project;
  Event must not be used as the CMS Auth project. Use only disposable users,
  site/redirect URLs, and recovery flows.
- [ ] Confirm email/password provider settings, password/recovery behavior,
  session subject and cookie contract, and `auth_user_id` mapping for the
  approved test accounts. Keep service-role credentials server-only.
- [ ] Inventory CMS, Event, and legacy buckets separately: project, bucket,
  public/private status, policies, object paths, metadata, size, MIME type, and
  database references. The local `supabase/config.jsonc` is not evidence of
  production policy.
- [ ] Use separate rehearsal buckets and credentials. Test read/upload/delete
  permissions against disposable objects. Never let the rehearsal app use a
  production bucket. No Storage object copy is implied by a database restore or
  Prisma migration.
- [ ] Compare object counts, byte totals, referenced paths, and SHA-256 content
  checksums if object-copy rehearsal is in scope. ETag alone is insufficient.
  Keep the legacy bucket selected until copy, policy review, checksum checks,
  and explicit approval are complete.

## Migration rehearsal sequence

Do not begin this sequence until the remote verifier's root-owned registry and
provider credential are installed, the real clone identities have been
independently checked by authorized reviewers, and the database owner has
approved the clone inventory and backup. Local Docker rehearsal is not
implemented.

1. Create fresh, separately named Event, CMS-source, and CMS-target clones from
   approved snapshots. Give each a domain-specific identity and separate
   credentials. Verify the clones using the protected registry and independent
   provider/Docker verifier; stop on any mismatch.
2. Capture and verify the baseline manifest: schema/migration history, row
   counts, primary-key sets, scalar UUID exports, canonical hashes, sequence
   state, and Storage/Auth inventories.
3. On the CMS target clone only, rehearse CMS migrations in order. Compare
   resulting schema, checks, partial indexes, migration history, and target
   state against the expected manifest. A new empty CMS target should have no
   unexplained prior migration records.
4. On the Event clone only, record migration status, compare every existing
   migration name/checksum/state with the restored source, and rehearse the
   pending Event split migration. Do not repair or baseline history by guessing.
   Verify that prior migration entries are unchanged, the intended new entry
   succeeded once, Event data/UUID invariants hold, and only intended
   constraints/audit schema changed.
5. Rehearse CMS row export/import from the read-only CMS source clone to the
   migrated CMS target clone in dependency order. Use the documented order:
   `roles`, `permissions`, `admin_users`, `admin_user_roles`,
   `role_permissions`, `media_categories`, `contact_submissions`,
   `media_posts`, and `media_gallery_images`. Record decisions for rate limits,
   password hashes, audit history, and notification rows. Never mutate the
   source clone.
6. Re-run all counts, key sets, checksums, uniqueness and scalar UUID checks.
   Require owner sign-off for every deliberate difference. Preserve the Event
   legacy archive and all source snapshots.
7. Test admin authentication and CMS media only against the rehearsal Auth and
   Storage projects. Test Event registration, payment review, invoice,
   ticketing, invitation, sales, check-in, and audit behavior against Event
   clone data. Confirm public Event routes continue to operate independently of
   CMS availability.
8. Retain the test logs, sanitized manifests, backup hashes, migration status,
   query results, and approver decisions. Destroy/recreate disposable targets
   through the provider process after evidence is captured; do not use
   `prisma migrate reset` as cleanup.

The rehearsal commands now require `--target=clone
--environment=<registered-environment>` and invoke the verifier before Prisma.
They still fail closed when the registry file, provider token, clone identity,
or provider API check is unavailable. The separate
`npm run prisma:clone:verify -- --environment=<registered-environment>` command
is a provider/registry check only; it does not connect to PostgreSQL. Do not invoke
`prisma:migrate:cms:deploy` or `prisma:migrate:event:deploy` as a substitute,
and do not treat a successful `prisma migrate status` or schema validation as
proof that migration rehearsal is safe. The verifier and Prisma runner execute
in one process so the target cannot be switched through a separate pre-check.

## Disposable candidate deployment and rollback test

The existing deployment workflow uses fixed `/opt/zas` paths, container name
`zas-web`, and stable/rollback image tags. Do not point it at production and do
not run it on a shared host for this rehearsal. Use a separate disposable host
with an isolated Compose project and its own protected deployment environment,
or first implement and review a safely parameterized workflow for that host.

1. Configure the disposable app with the verified CMS and Event clone URLs,
   CMS Auth rehearsal public settings, and rehearsal-only server Storage
   credentials. If the preflight requires legacy rollback variables, those must
   also identify only the Event rehearsal resources. Check all domain/project
   mappings without logging values.
2. Build the candidate image on that host or in the approved CI build path.
   Record its immutable image digest. Confirm failure to build or preflight
   leaves the disposable active container and stable tag unchanged.
3. Start the candidate without replacing the active disposable container.
   Verify `/api/health/cms`, `/api/health/event`, and `/api/health/ready`
   independently. Confirm the combined endpoint proves distinct database
   identities. A failed CMS probe, Event probe, identity check, or candidate
   cleanup must prevent cutover.
4. Exercise the disposable application workflows listed above. Record
   registration/payment/ticket/check-in test IDs and verify their writes and
   audit rows only in the clones.
5. Test the previous image under the exact candidate runtime configuration
   before cutover. Confirm it can reach only the intended clones and document
   any legacy health contract limitations.
6. In the disposable environment only, trigger a controlled post-cutover
   readiness failure and verify the workflow restores the previous **image**,
   checks its compatible health contract, and exits non-zero if recovery fails.
   Also verify failed candidate build/preflight/readiness leaves the active
   disposable image untouched.
7. Explicitly record that image rollback does not roll back migrations, Auth,
   Storage, or data writes. Test database recovery only by restoring disposable
   snapshots or applying a separately approved forward fix; never infer that
   image recovery is database rollback.
8. Retain sanitized logs, image digests, readiness results, and recovery
   evidence. Do not promote the disposable image or its configuration directly
   to production without the separate production change approval.

## Go/no-go record before production

Production deployment remains **NO-GO** until all items below have named owners
and evidence:

- [ ] Root-owned registry, provider credential, and approved clone entries are
  installed; actual provider identity checks prove exact clone identity while
  rejecting production/staging targets and failing closed.
- [ ] The database owner confirms migration history/checksums and resolves the
  future-dated migration IDs without an unverified rename.
- [ ] CMS and Event clone rehearsals, data-copy reconciliation, UUID checks,
  Auth/Storage tests, and Event business-flow regressions pass.
- [ ] Verified backups and tested restore paths exist for both source domains;
  restore points and recovery decision owners are recorded.
- [ ] Disposable candidate readiness, failure-before-cutover, and image
  recovery tests pass on an isolated host. Database rollback is not assumed.
- [ ] CMS Auth/Storage project and bucket mapping, policies, admin identity
  mapping, secrets, and legacy compatibility settings are approved.
- [ ] The production change window, write-freeze/copy procedure, monitoring,
  rollback limits, and post-cutover reconciliation owners are approved.

Until then, keep production and staging untouched and keep both rehearsal
commands fail-closed.

## One operational order

1. Assign the database owner, security approver, operator, and evidence reviewer.
   Approve source snapshot points, data handling, clone expiry, and an isolated
   network/host.
2. Provision distinct Event, CMS-source, CMS-target, Auth, and Storage
   rehearsal resources. Record resource identities in the protected registry
   and confirm production/staging identities are excluded.
3. Take/identify approved backups for each source domain; record snapshot IDs,
   timestamps, artifact hashes, and retention. Restore only into new disposable
   resources.
4. Verify PostgreSQL/schema compatibility, extension inventory,
   `_prisma_migrations` history, and backup integrity. Any unexplained mismatch
   is a stop condition.
5. Run `npm run prisma:clone:verify -- --environment=<registered-environment>`
   against disposable URLs and confirm the exact allowlisted CMS and Event
   project identities through the provider control plane. **This is the current
   blocking step:** protected registry entries and provider credentials are not
   provisioned here, so stop; do not invoke Prisma or continue by manual
   confirmation.
6. After the verifier's infrastructure configuration has been reviewed, capture baseline row
   counts, primary-key sets, scalar UUID sets, canonical hashes, sequence state,
   and Auth/Storage inventories.
7. Rehearse CMS migrations on the CMS target clone and Event migration on the
   Event clone through the verifier-integrated launcher. Verify all schema,
   migration-history, data, and UUID invariants before any application test.
8. Rehearse CMS row export/import from the CMS source clone, then test Auth and
   Storage only with their disposable projects/buckets. Re-run reconciliation.
9. On a separate disposable application host, test candidate readiness,
   Event/CMS business flows, fail-before-cutover behavior, prior-image
   compatibility, and post-cutover image recovery. Record that database
   rollback is separate and unproven unless separately tested.
10. Collect owner/approver sign-off for every checklist and evidence artifact.
    Only then schedule the separate production change process, with fresh
    backups, production-specific identity checks, an approved write-freeze/data
    transfer plan, monitoring, and rollback decision owners.
