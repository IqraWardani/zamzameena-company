# CMS and Event SPS database split

## Runtime ownership

```text
Browser
  ├─ CMS pages/actions ── CMS Prisma Client ── CMS_DATABASE_URL ── Supabase CMS
  │                         ├─ CMS Supabase Auth (NEXT_PUBLIC_SUPABASE_*)
  │                         └─ CMS media tables
  └─ Event pages/actions ─ Event Prisma Client ─ EVENT_DATABASE_URL ─ Event SPS
                            └─ Event transactions and outbox
```

CMS tables and authorization data are owned by the CMS client. Event SPS business
tables are owned by the Event client. The databases have no cross-database foreign
keys. Event records retain admin UUIDs as scalar audit/actor identifiers; Event
staff assignment rows are checked against the CMS permission and identity, then
against the Event assignment table. There is no distributed transaction: Event
business writes and their Event audit rows remain in one Event transaction, while
authorization is checked against CMS before entering it. Sensitive Event actions
recheck the current CMS permission and Event assignment immediately before their
Event transaction when there is work between initial request authorization and
the write. Payment review, invitation creation/collection, sales mutations,
registration deletion, and check-in similarly perform their authorization check
immediately before starting the Event transaction.

The authorization result is a snapshot at the completion of that check. A role
or assignment revoked after the check but before the Event transaction commits
can still race with the write: there is no cross-database lock or distributed
transaction that can make CMS authorization and an Event write atomic. Event
business invariants and audit rows remain transactionally enforced in Event.
CMS role assignment/removal rechecks the actor's current permission in a
Serializable CMS transaction.

The Event Prisma client is created lazily on the first Event database access.
CMS-Test requires both `CMS_DATABASE_URL` and `EVENT_DATABASE_URL`: its Event
target must be the `event_test` database on the same verified local PostgreSQL
instance as CMS. CMS login and Event operations use their respective explicit
URLs; the Event client never falls back to `CMS_DATABASE_URL`, a production
Event URL, or another database target.
The Super Admin can switch among Event, CMS, and Admin Management in CMS-Test
and Production. CMS media subpages return to the CMS dashboard; the CMS-Test
database guard ensures Event actions still target only `event_test`.

## Table ownership

| Database | Runtime-owned tables |
| --- | --- |
| CMS | `admin_users`, `roles`, `permissions`, `admin_user_roles`, `role_permissions`, `cms_audit_logs`, `media_categories`, `media_posts`, `media_gallery_images`, `contact_submissions`, `cms_notification_deliveries`, `rate_limit_entries` |
| Event SPS | Events, staff assignments, ticket types, participant profiles/consents, registrations/answers, invoices, payments, tickets, invitation codes/collections, check-ins, sales people/members/referrals/commissions, private documents, Event key visuals, `notification_deliveries`, `event_audit_logs` |

The old Event database may retain its old CMS tables and mixed `audit_logs` as
read-only archives. They are not dropped or queried by the new runtime. Historical
audit rows are not split automatically because their domain cannot be reliably
inferred from actor IDs alone. New CMS audit rows go to `cms_audit_logs`; new Event
audit rows go to `event_audit_logs`.

## Admin identity and access

Supabase Auth for the CMS is selected by `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_ANON_KEY`; these must identify the CMS Auth project, never
the Event project. A successful Auth identity is linked by its UUID to
`admin_users.auth_user_id`. For a legacy CMS row without that UUID, login can link
it once only after Supabase verifies the password and the normalized email matches;
the link is written with an audit event. The existing application JWT subject
remains the CMS `admin_users.id`, preserving the existing cookie and session-secret
contract.

For production, provision the CMS Auth project independently and confirm the
email/password provider, production site URL, recovery redirect URL, password
policy, and the exact `auth_user_id` to `admin_users.id` mapping before enabling
admin sign-in. The public URL and anon key are embedded in browser JavaScript by
Next.js at build time; Docker Compose passes them as build arguments. Build a
separate image for each CMS Auth project, and never pass a service-role key as a
build argument.

CMS roles and permissions remain in CMS. Event assignments store only the CMS
admin UUID as a scalar. Every admin action fails closed if CMS identity/permission
checks or the required Event assignment cannot be verified. No Event transaction
queries CMS tables.

## Migrations and data transfer

The CMS migration history creates the target schema but does not copy data.
`20270116_0002_cms_database_invariants` restores historical email/media checks and
partial media indexes that Prisma schema syntax does not represent. Keep these
custom SQL invariants when changing CMS migrations. The legacy Event migration
directory remains `prisma/migrations` and is still used by the Event Prisma config
so historical migration IDs line up with the current Event database. Do not
rewrite its old combined CMS/Event migrations or replay them against a populated
database.

For local CMS-Test only, the verified stack runner may apply this complete,
unchanged Event migration history to a newly created `event_test` database.
Migrations 0013 and 0014 remain in that history even though they alter legacy
CMS media tables; those objects are not queried by the Event runtime. This local
initialization is not a rehearsal of the production split migration against a
populated database and does not authorize production deployment.

`20270116_0015_event_database_split` drops only Event-runtime foreign keys to the
legacy admin table, leaves actor UUID columns and all business rows unchanged, and
creates `event_audit_logs`. Before applying it to a populated or Production Event
database, compare schema, data, constraints, and `_prisma_migrations` history on
a disposable clone that represents the actual Event database. That clone test
has not been performed; Production deployment is not approved by this
implementation.

#### Event migration rehearsal gates

See the [CMS and Event clone rehearsal preparation runbook](./CLONE_REHEARSAL_PREPARATION.md)
for clone topology, backup/restore, independent identity verification,
reconciliation, Supabase Auth/Storage, and disposable deployment procedures.

The repository cannot reveal the applied migration names, checksums, failed
entries, or schema drift in the running Event database. A database owner must
provide an isolated clone that includes representative data and the original
`_prisma_migrations` table. Do not substitute staging or production.

**Production clone rehearsal remains operationally disabled until protected
infrastructure is provisioned.** Local Docker is not accepted as a rehearsal of
a populated production Event database. The separate CMS-Test initialization
path is restricted to the verified local stack's `event_test` database and does
not substitute for the protected clone rehearsal. Loopback and port numbers
alone cannot prove that a connection terminates at a disposable PostgreSQL
container, because SSH tunnels and port-forwarding can make production appear
local.

Remote Supabase clone verification is implemented in
`lib/config/trusted-clone-verifier.ts`. Before Prisma is invoked, it requires a
root-owned registry at `/etc/zas/migration-clone-registry.json`, a separate
`MIGRATION_CLONE_PROVIDER_TOKEN`, an active non-expired clone environment with
distinct CMS and Event targets, and successful Supabase Management API identity
checks. Production/staging project and organization IDs must be present in the
registry denylist. The registry file, token, projects, and approvals have not
been provisioned or verified here, so the rehearsal commands still fail closed.
A CLI environment name only selects a registry entry; a UUID argument or a
marker row in the database is never identity proof. Do not add a marker to any
database as a workaround.

The `prisma:migrate:cms:rehearse` and `prisma:migrate:event:rehearse` commands
invoke the trusted verifier before the Prisma runner. Registry/API errors,
unknown or ambiguous targets, production/staging targets, identity mismatches,
and inactive/expired clones stop before Prisma. These checks are fixture-tested;
they have not been tested against a real clone or provider account.
The `prisma:cms-test` wrapper allows `event migrate deploy` only after verifying
the saved CMS-Test Docker stack and validating that both database URLs target
the same local PostgreSQL endpoint while Event names `event_test`. It rejects
remote Event URLs and clears inherited database fallbacks before starting the
application or Prisma. Explicit CMS-Test values take precedence; no production
Event URL is used as a fallback. This initialization path is not a production
migration rehearsal.
The official `prisma:migrate:cms:deploy` and
`prisma:migrate:event:deploy` command wiring remains domain-specific. Both Prisma
configurations require both explicit database URLs and reject targets that
resolve to the same database before Prisma runs. The Event configuration also
rejects `migrate deploy` in CMS-test mode, including direct Prisma CLI use outside
the wrapper unless the verified local CMS-Test stack marker is present. The
domain-specific deploy commands do not independently establish a protected
production clone identity and must not be used to bypass the rehearsal gates.

Before enabling the first rehearsal:

1. Provision the protected registry and provider token as described in
   `docs/database/CLONE_REHEARSAL_PREPARATION.md`. Have the database owner and
   infrastructure/security reviewer independently approve the clone identities
   and production/staging denylist.
2. Verify registry ownership/permissions and confirm that CMS/Event URLs use
   the registered projects, expected database, and `sslmode=verify-full`.
   Perform a non-migrating identity check against the disposable projects only.
3. Keep local Docker rehearsal disabled until a separate read-only Docker
   context/container/port-mapping verifier exists and is independently tested.
4. The fixture suite now covers registered clones, production, staging,
   unregistered/mismatched/ambiguous targets, revoked/expired targets, registry
   and provider failures, and proves no migration callback runs on failure.
   These tests do not establish that the real provider registry or clone is
   configured correctly.

Once that verifier exists and the owner has approved an isolated clone, capture
its migration status, table row counts and primary-key sets for Event business
tables, and foreign keys from Event runtime tables to `admin_users`. Apply the
pending migrations on the clone only. Then compare migration history, row
counts, primary-key sets, indexes and constraints; confirm runtime admin foreign
keys are gone and new audit writes target `event_audit_logs`. Exercise disposable
Event registration, payment review, ticket, invitation, sales, and check-in
flows. No rehearsal has been performed.

Migration 0015 has no automatic rollback file. Its detached admin references
may not be safe to re-constrain after identities change, and the new Event audit
rows must be retained. Do not treat restoration of the old application as a
database rollback.

#### CMS row transfer plan

The source is the legacy combined Event database; the target is the separately
provisioned CMS database. Freeze CMS writes for the final copy and preserve the
original source tables as read-only archives. Keep `admin_users.id` byte-for-byte
identical: Event rows retain these UUIDs as scalar references even after their
foreign keys are removed. A new CMS admin UUID would orphan Event staff
assignments and actor attribution.

For durable source rows, transfer in dependency order: `roles`, `permissions`,
`admin_users`, `admin_user_roles`, `role_permissions`, `media_categories`,
`contact_submissions`, `media_posts`, and `media_gallery_images`. Preserve
primary keys, timestamps, role assignments, category IDs, and admin IDs. Copy
`rate_limit_entries` only with an explicit policy: they are transient, and
preserving their meaning also requires preserving the rate-limit HMAC secret;
otherwise freeze login attempts and allow existing windows to expire. Do not
copy password hashes by default; the new login path authenticates against
Supabase Auth.

The legacy unified schema has a mixed `audit_logs` table, not a reliably
domain-labeled CMS audit history. Keep it intact in the Event archive; do not
infer which records belong in `cms_audit_logs`. The target
`cms_notification_deliveries` has no proven legacy CMS source table; keep it
empty unless a source inventory establishes a valid mapping. Do not copy Event
`notification_deliveries` into it.

Verify every copied table by row count, sorted primary-key set, duplicate-key
checks, parent/child reference checks, unique codes/emails/slugs, and sampled
canonical row hashes. Confirm every `admin_user_id` stored in Event scalar
reference columns still resolves to the same CMS admin ID. Review legacy
`password_hash` handling and Auth identity mapping before any transfer. No row
copy tool has been tested; use an owner-reviewed, read-only export and a separate
explicitly approved import against disposable clones first.

Storage objects are not copied by Prisma migrations. Media continues using the
legacy `SUPABASE_*` bucket unless `CMS_STORAGE_CUTOVER_APPROVED=true`; only enable
the CMS bucket after the object copy, checksum verification, access-policy review,
and explicit cutover approval. The Event storage adapter can use explicit
`EVENT_SUPABASE_*` settings without changing legacy object keys.

The repository does not contain production bucket inventories or Storage policy
definitions. `supabase/config.jsonc` describes the local CMS-test bucket only;
it is not evidence about production buckets. Before copy, inventory each bucket,
public/private setting, policy, path, metadata, size, MIME type and the database
references in article cover/gallery fields and article content. Preserve object
paths and metadata, copy without deleting or overwriting source objects, compare
object counts and byte sizes, and verify SHA-256 checksums plus all referenced
paths. ETag alone is not a sufficient checksum. No Storage inventory or copy has
been run.

Before production deployment, document which project and bucket each of
`CMS_SUPABASE_*`, `EVENT_SUPABASE_*`, and legacy `SUPABASE_*` targets. Review the
bucket's public/private setting and every Storage policy against the application's
read, upload, and delete paths; keep service-role keys server-only. CMS media
continues to use the legacy bucket until object transfer, checksum verification,
policy review, and explicit `CMS_STORAGE_CUTOVER_APPROVED=true`. Event Key Visual
storage must remain on the existing Event-compatible bucket until its replacement
is independently provisioned and verified. This implementation performs no Auth
user, database-row, or Storage-object transfer.

## Health and deployment

- `/api/health` is liveness only and does not query a database.
- `/api/health/cms` and `/api/health/event` probe only their respective database.
- `/api/health/ready` reports both domains and verifies that the observed database
  identities are distinct. Do not use this combined endpoint to mark public Event
  pages unhealthy when CMS alone is unavailable.
- The CMS Prisma client requires `CMS_DATABASE_URL`; the Event Prisma client
  requires both `CMS_DATABASE_URL` and `EVENT_DATABASE_URL` to verify that the
  targets are distinct. Full Production configuration validation requires both
  URLs. CMS-Test validation requires both URLs and ensures Event targets the
  separate local `event_test` database on the verified CMS-Test PostgreSQL
  instance. URL parsing is only an early configuration guard;
  `/api/health/ready` must also confirm the actual database identities at
  runtime.
- CMS admin requests fail closed on CMS or required Event authorization failures.
  Public Event routes depend on Event SPS, not CMS health.
- Docker build generates both Prisma clients with local dummy URLs. Prerender/build
  checks must confirm that no production database access is attempted.
- The deployment preflight checks both domain database URLs, the CMS Auth
  project mapping, public Auth build settings, and legacy rollback configuration
  without printing their values. It requires legacy `DATABASE_URL` to identify
  the Event database. The workflow builds under a temporary candidate image tag
  and probes the candidate's CMS and Event health endpoints separately plus
  combined readiness (including distinct database identity) before changing
  the active image. Failed build, configuration, candidate-readiness, or
  rollback-compatibility checks leave the active container and stable image tag
  unchanged.
- Before cutover, the workflow starts the previous image temporarily with the
  current runtime environment on a separate local port. It verifies the previous
  split-aware image's two-database readiness, or the legacy image's configured
  database health contract. The preflight also requires the legacy `DATABASE_URL`
  to identify the Event database and requires the legacy `SUPABASE_*` values used
  by the previous image. The split application's Prisma clients still use only
  `CMS_DATABASE_URL` and `EVENT_DATABASE_URL`; `DATABASE_URL` is retained solely
  for previous-image compatibility, not as a fallback.
- Only after both image checks pass does the workflow promote the candidate tag
  and recreate the active service. After cutover it polls CMS and Event readiness
  separately and combined. If a post-cutover check fails, it restores the prior
  image tag, recreates the service, and verifies the prior image's health
  contract. Recovery failures are reported and exit non-zero.
- The previous image is retained under `zas-web:rollback`; the next deployment
  replaces that single rollback tag with the currently active image.
- This is application-image recovery only: it does not reverse database
  migrations, database writes, Auth changes, or Storage changes. The legacy
  health endpoint reports configuration, not proof of database connectivity;
  actual Event clone rehearsal and database backups remain mandatory. Keep the
  prior image and legacy compatibility variables through the rollback window.
  This pipeline is a deploy gate, not permission to run migrations or perform a
  production cutover.

#### Cutover and rollback gates

1. Back up the legacy combined database and the Event target separately; verify
   both backups by restoring to isolated clones.
2. Provision the CMS database and Auth project independently. Verify the Auth
   user-to-`admin_users.auth_user_id` map, exact admin IDs, session subject,
   cookie contract, and unchanged session secret. No Auth user migration is
   implied by Prisma data transfer.
3. Apply the CMS migrations and rehearse the Event migration on isolated clones.
   The Event production database remains in place and is not copied.
4. Freeze CMS writes, transfer and reconcile rows and objects, then run checksum,
   relation, role/permission, and object-reference verification.
5. Configure both production URLs and CMS Auth/storage settings through the
   approved secret manager. Verify readiness and test public Event and admin
   workflows before enabling new CMS writes or Storage cutover.
6. Monitor CMS and Event health separately, along with registration, payment,
   ticket, invitation, check-in, and media error rates.

Before the new CMS accepts writes, application rollback can restore the old
application and continue using the untouched legacy database; preserve any new
Event audit rows for review. After CMS writes begin, an old application release
will read the legacy CMS tables and miss those new rows. Reconcile or replay CMS
writes, Auth links, Storage changes, and audit records before any rollback. Never
restore an old Event backup over subsequent live Event transactions; prefer a
forward fix or a separately approved data reconciliation. Keep all legacy CMS
tables and mixed audit history in place; archive deletion needs a separate
project and explicit approval.

The migration names `20270116_0001`, `20270116_0002`, and `20270116_0015` are
future-dated relative to the implementation date. They have not been renamed
because repository state cannot establish whether any ID has been recorded
outside this worktree.
