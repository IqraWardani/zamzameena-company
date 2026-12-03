import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ReferralCenter,
  type ReferralCenterEvent,
} from "@/components/referral-link-search";
import {
  getPublishedEventBySlug,
  listPublishedEvents,
  type PublicEvent,
} from "@/lib/public-events/data";

export const dynamic = "force-dynamic";

type ReferralLinkPageProps = {
  params: Promise<{ slug: string }>;
};

function formatEventSubtitle(event: PublicEvent): string {
  const dateLabel = new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: event.timezone,
  }).format(event.startsAt);
  const location = event.venueName?.trim() || event.venueAddress?.trim() || "";
  return [location, dateLabel].filter(Boolean).join(" • ");
}

function toReferralCenterEvent(event: PublicEvent): ReferralCenterEvent {
  return {
    slug: event.slug,
    name: event.name,
    subtitle: formatEventSubtitle(event),
    registrationStatus: event.registrationStatus,
    ticketCode: event.ticketTypes[0]?.code ?? null,
    keyVisualUrl: event.keyVisualUrl,
  };
}

export async function generateMetadata({
  params,
}: ReferralLinkPageProps): Promise<Metadata> {
  const { slug } = await params;
  const event = await getPublishedEventBySlug(slug);
  return {
    title: event
      ? "Zamzameena Referral Center | Link Referral Penjualan"
      : "Event tidak ditemukan",
    description: "Temukan dan bagikan link referral Anda untuk event ZAMZAMEENA.",
  };
}

export default async function EventSalesLinkPage({ params }: ReferralLinkPageProps) {
  const { slug } = await params;
  const currentEvent = await getPublishedEventBySlug(slug);
  if (!currentEvent) notFound();

  const publishedEvents = await listPublishedEvents();
  const detailedEvents = await Promise.all(
    publishedEvents.map(async (event) => {
      if (event.slug === currentEvent.slug) return currentEvent;
      return (await getPublishedEventBySlug(event.slug)) ?? event;
    }),
  );

  const referralEvents = (
    detailedEvents.length > 0 ? detailedEvents : [currentEvent]
  ).map(toReferralCenterEvent);

  return (
    <main className="zas-referral-page" id="main-content" lang="id">
      <div className="zas-referral-shell">
        <Link className="zas-referral-back-link" href="/event">
          ← Kembali ke Event &amp; Program
        </Link>
        <header className="zas-referral-hero">
          <p className="zas-referral-eyebrow">ZAMZAMEENA AINSA SYNERGY</p>
          <h1>ZAMZAMEENA REFERRAL CENTER</h1>
          <p>
            Temukan dan bagikan link referral Anda untuk event ZAMZAMEENA.
          </p>
        </header>
        <section className="zas-referral-card" aria-label="Zamzameena Referral Center">
          <ReferralCenter events={referralEvents} />
        </section>
      </div>
    </main>
  );
}
