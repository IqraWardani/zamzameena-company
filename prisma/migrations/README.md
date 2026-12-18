# Database migration folder

This folder is reserved for additive migration files generated for the ZAS Event schema.

Important constraints for this project:
- The SQL migration is the source of truth; Prisma schema changes must match it.
- Do not execute destructive commands such as drop, reset, truncate, or seed.
- Keep all local development credentials in `.env.local`, never in source control.
- The final source-of-truth schema remains in `docs/database/ZAS_EVENT_SCHEMA_V1.sql`.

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
