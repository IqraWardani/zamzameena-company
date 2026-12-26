# Legacy Event database migration history

This is the immutable migration history already associated with the existing Event
database. It contains historical CMS objects as well as Event SPS changes because
the application originally used one database. Do not delete, rename, rewrite, or
replay these migrations against a populated database.

The Event Prisma config continues to use this directory so the deployed Event
database's recorded migration IDs remain available. New CMS migrations live under
`prisma/cms/migrations`; new Event-only changes are appended here. Legacy CMS
tables and their migration records remain in the Event database as an archive and
are not part of Event runtime queries.

CMS-Test provisions a separate local `event_test` database beside the existing
local CMS database and deploys this entire unchanged history to it, including
legacy CMS migrations 0013 and 0014. Those migrations leave unused CMS media
objects in the Event database; the runtime Event client does not query them. The
verified CMS-Test runner permits this local deployment only after it confirms the
saved stack identity and exact local database target. It never uses the production
Event URL. Never reset, drop, truncate, or recreate an existing database or
volume.

The Event database split migration must still be tested against a disposable clone
with representative schema, data, and `_prisma_migrations` metadata before
production deployment. Do not run `prisma migrate deploy` against production
until that test and the written cutover approval are complete.

Before applying `20261116_0003_standardize_invoice_numbers`, create and verify a full
database backup. The migration preserves every previous invoice number in
`invoices.legacy_invoice_number`, deterministically reassigns current invoice numbers
by registration date, and creates a PostgreSQL sequence for future invoices. It does
not update payment, registration, participant, or event data. The matching rollback
refuses to run if invoices have been created since the migration.

`20261120_0004_sales_management_referrals_commissions` is additive. It does not update
existing registration or invoice rows; historical invoice snapshot columns remain
`NULL` when the original unit price cannot be proven. New invoice writes are guarded
so all snapshot fields are present and immutable. The migration creates event-scoped
sales members, hierarchy constraints, referral attribution, and an append-only
commission ledger. Take and verify a database backup before applying it outside a
disposable local development database.

`20261120_0005_event_scoped_sales_referrals` is additive. It introduces global sales
identities and event memberships, stable event codes, an atomic referral-code
allocator, and a permanent referral-code registry. Existing member identities are
backfilled from their current event membership without changing registration,
invoice, payment, ticket, or commission rows. Only the known SPS event receives an
automatic event code; assign codes explicitly to other existing events before
creating new memberships. Take and verify a database backup before applying this
migration outside a disposable local development database.

`20261120_0006_sales_member_code_sequences` is additive. It creates non-cycling
PostgreSQL sequences for role-prefixed member codes, initializes them from matching
existing codes, and prevents issued global member codes from being changed. It adds
no tables and does not change `SalesMember` relations, referral codes, or existing
member identities. The existing unique index on `sales_persons.member_code` remains
the final duplicate guard. Take and verify a database backup before applying this
migration outside a disposable local development database.

`20261202_0007_sales_marketing_and_optional_director_hierarchy` is additive. It adds
the `'marketing'` value to `sales_member_position`, creates `sales_member_code_mkt_seq`
for `MKT-###` member codes, updates `allocate_sales_referral_code` to allocate
`MKT-<EVENT_CODE>-###` referral codes, and updates `enforce_sales_member_hierarchy()`
so `director` is optional for `arm`, `marketing` is independent (max 5 active per
event, no supervisor and cannot supervise other roles), `branch_manager` requires an
active `arm` (max 5 per ARM), and `sales` requires an active `branch_manager` (max 2
per Kepala Cabang). Existing tables, member IDs, referral codes, and registrations are
preserved untouched. Take and verify a database backup before applying outside a
disposable local development database.

`20261205_0009_sps_transfer_unique_code` adds a nullable 001–999 transfer code to
invoices and a database range check. Its invoice-wide unique index is removed by
the follow-up rotation migration.

`20261206_0010_sps_transfer_code_rotation` backfills transfer-code usage history,
replaces invoice-wide uniqueness with a unique index for currently reserved codes,
and preserves every prior invoice assignment. New, never-used codes are prioritized.
A Paid code is released only after 336 hours from admin verification; Pending,
rejected, cancelled, void, and expired codes remain reserved. Neither migration has been
applied by this code change; apply and test them only in a verified disposable or
staging PostgreSQL database before deployment.

`20261207_0012_invoice_transfer_code_snapshot_amounts` updates the invoice snapshot
check so `amount_due` includes the optional transfer code while preserving the
unit-price, quantity, and subtotal equation. The replacement check is `NOT VALID` to
leave existing invoice rows untouched; PostgreSQL enforces it for subsequent inserts
and updates. Validate existing rows separately after reviewing them in a verified
non-production database.

`20261209_0013_media_articles_category` adds the built-in `Articles` media category
only when an equivalent slug or category name is not already present. It adds no
schema objects and leaves existing categories and article rows unchanged.

`20261218_0014_media_gallery_publication` adds a per-image public-gallery flag with
a `TRUE` default, preserving the previous public behavior for existing gallery
images. New uploads explicitly use the editor's checkbox selection. It does not
change image objects or article content.

`20270116_0015_event_database_split` removes only Event-runtime foreign keys to
the legacy `admin_users` table and creates `event_audit_logs` for new Event audit
records. The legacy `admin_users`, RBAC, CMS, and mixed historical `audit_logs`
tables remain untouched in the Event database as archives. Do not apply this
migration until the Event clone test confirms the expected constraint names,
schema, and rollback procedure.

The split migration is transactional and has SQL preconditions for the Event
runtime tables plus a postcondition that rejects remaining foreign keys from
runtime tables to `admin_users`. These checks do not prove that the live
`_prisma_migrations` history matches this repository. Before rehearsal, restore a
representative Event backup into an isolated clone and compare every migration
name, checksum, completion state, schema object, and relevant row count.

On that clone only, record the Event migration status before and after the
rehearsal. Before applying the split migration, confirm the eight required Event
tables exist and record the foreign keys to `admin_users`. After applying it,
confirm those Event business tables' row counts and primary-key sets are
unchanged, no runtime foreign key still targets `admin_users`, and the new
`event_audit_logs` table has the expected structure. Also run the public
registration, payment, ticket, invitation, sales, and check-in regression
scenarios against disposable data. This rehearsal has not been performed.

There is no automatic rollback SQL for migration 0015. Re-adding detached
constraints may fail if scalar admin IDs have become orphaned, and new
`event_audit_logs` rows must not be discarded or silently merged into the
historical mixed `audit_logs`. Treat the change as forward-only unless a
separately reviewed rollback procedure is proven on the clone.

The `20270116` migration prefix is later than the repository's known
implementation date. It has not been renamed because local files cannot prove
whether an ID was recorded in any external database. Confirm status with the
database owner before finalizing or applying a migration history change.
