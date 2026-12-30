# Event SPS Prisma schema

The Event Prisma schema is in `../schema.prisma`. The Event Prisma config keeps
using the legacy migration history at `../../migrations` so that existing
`_prisma_migrations` records remain aligned. Do not create a second Event migration
history until a representative clone has validated a baseline/adoption procedure.

The historical CMS tables and mixed audit log stay in the Event database as
read-only archives. New Event audit writes use `event_audit_logs`; the old
`audit_logs` table remains unchanged.
