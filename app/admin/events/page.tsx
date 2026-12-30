import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { logout } from "@/app/admin/actions";
import { AdminSharedDashboard } from "@/components/admin/admin-shared-dashboard";
import { EVENT_PERMISSIONS } from "@/lib/admin/event-validation";
import { requireAdminPermission } from "@/lib/admin/authorization";
import { eventPrisma as prisma } from "@/lib/db/event";
import { getAdminEventAssignmentFilter } from "@/lib/admin/event-scope";

export default async function AdminEventsPage() {
  const { session, decision } = await requireAdminPermission(
    EVENT_PERMISSIONS.read,
    "/admin/events",
  );
  if (!session) redirect("/admin/login");
  if (!decision.allowed) redirect("/admin/access-denied");

  const events = await prisma.event.findMany({
    where: getAdminEventAssignmentFilter(session),
    select: {
      id: true,
      slug: true,
      name: true,
      startsAt: true,
      timezone: true,
      status: true,
      keyVisuals: {
        where: { isActive: true, deletedAt: null },
        select: { url: true },
        take: 1,
      },
      _count: { select: { ticketTypes: true, registrations: true } },
    },
    orderBy: [{ startsAt: "desc" }, { name: "asc" }],
  });

  return (
    <main className="zas-admin-page">
      <header className="zas-admin-header">
        <div>
          <p className="zas-admin-eyebrow">ZAS EVENT ADMINISTRATION</p>
          <h1>Events</h1>
          <p>
            {session.roleCodes.includes("super_admin")
              ? "Showing all events."
              : "Showing only events assigned to your account."}
          </p>
        </div>
        <div className="zas-admin-header-actions">
          {session.permissions.includes(EVENT_PERMISSIONS.create) && (
            <Link className="zas-admin-primary-link" href="/admin/events/new">Create event</Link>
          )}
          <form action={logout} data-admin-logout="">
            <button className="zas-admin-logout" type="submit">Sign out</button>
          </form>
        </div>
      </header>

      <AdminSharedDashboard session={session} />

      {events.length === 0 ? (
        <section className="zas-admin-card">
          <h2>No assigned events</h2>
          <p>Events appear here after an authorized administrator assigns them to your account.</p>
        </section>
      ) : (
        <section aria-label="Daftar event" className="zas-admin-event-list">
          {events.map((event) => (
            <article className="zas-admin-event-card" key={event.id}>
              <div className="zas-admin-event-summary">
                      {event.keyVisuals[0] &&
                      (event.status === "published" ||
                        session.permissions.includes(EVENT_PERMISSIONS.update)) ? (
                        <Image
                          alt={`Key Visual ${event.name}`}
                          className="zas-admin-event-thumbnail"
                          height={48}
                          src={session.permissions.includes(EVENT_PERMISSIONS.update)
                            ? `/admin/events/${event.id}/key-visual/image`
                            : event.keyVisuals[0].url}
                          unoptimized
                          width={80}
                        />
                      ) : (
                        <span
                          aria-label={event.keyVisuals[0]
                            ? `Pratinjau Key Visual ${event.name} tidak tersedia untuk akun ini`
                            : `Belum ada Key Visual untuk ${event.name}`}
                          className="zas-admin-event-thumbnail is-empty"
                        >
                          {event.keyVisuals[0] ? "Preview" : "No KV"}
                        </span>
                      )}
                      <div>
                        <strong>{event.name}</strong>
                        <span className="zas-admin-table-secondary">/{event.slug}</span>
                      </div>
              </div>
              <dl className="zas-admin-event-meta">
                <div><dt>Mulai</dt><dd>{event.startsAt.toLocaleString("id-ID", { timeZone: event.timezone })}</dd></div>
                <div><dt>Status</dt><dd><span className={`zas-admin-status is-${event.status}`}>{event.status}</span></dd></div>
                <div><dt>Jenis tiket</dt><dd>{event._count.ticketTypes}</dd></div>
                <div><dt>Pendaftar</dt><dd>{event._count.registrations}</dd></div>
              </dl>
              <div className="zas-admin-event-actions">
                <Link className="zas-admin-primary-link" href={`/admin/events/${event.id}`}>Buka event</Link>
                {session.permissions.includes(EVENT_PERMISSIONS.update) && (
                  event.status === "draft" ? (
                          <Link
                            className="zas-admin-secondary-button"
                            href={`/admin/events/${event.id}/edit`}
                          >
                            Edit
                          </Link>
                        ) : (
                          <button
                            aria-label={`Edit ${event.name} (available for draft events only)`}
                            className="zas-admin-secondary-button zas-admin-disabled-action"
                            disabled
                            title="Only draft events can be edited."
                            type="button"
                          >
                            Edit
                          </button>
                  )
                )}
              </div>
            </article>
          ))}
        </section>
      )}
    </main>
  );
}
