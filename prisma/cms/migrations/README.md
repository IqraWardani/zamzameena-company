# CMS database migrations

This migration history is independent from the legacy Event migration history in
`prisma/migrations`. The initial CMS migration creates the CMS schema only; it does
not copy existing rows or Storage objects from the legacy Event database.

`20270116_0002_cms_database_invariants` restores database checks and partial media
indexes that were expressed in the historical SQL migration but are not represented
by Prisma schema attributes. Keep these SQL invariants when changing the schema.
The partial indexes support the active non-deleted media queries, including
published/category/featured filters in `lib/media/queries.ts`.
The initial migration was left unchanged to avoid changing its checksum while its
application status cannot be independently established.

Before any CMS production cutover, define and test the data-copy procedure for
admin identities/RBAC, media, and contacts. `cms_notification_deliveries` is a
new target table; its historical source, if any, has not been verified and must
not be assumed. Preserve the legacy Event tables as read-only archives. Do not
switch media uploads to the new CMS bucket until object copying, checksum
verification, and explicit cutover approval are complete.

The CMS migration IDs `20270116_0001` and `20270116_0002` currently use a future
date relative to the repository's known implementation date. Do not rename or
reorder them until the migration application status has been confirmed by the
database owner. The migration status cannot be established from this repository
alone.

Never run migrations against production from this repository without a verified
backup, a tested clone, and a separately approved deployment window.
