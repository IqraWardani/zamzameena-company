import { Suspense } from "react";
import { Prisma } from "@prisma/client";
import Link from "next/link";
import {
  ReferralCopyButtons,
  SalesMemberActions,
} from "@/components/admin/sales-member-actions";
import { SalesAttributionForm } from "@/components/admin/sales-attribution-form";
import {
  SalesMemberForm,
  type SalesMemberFormValues,
} from "@/components/admin/sales-member-form";
import { SalesMemberDialog } from "@/components/admin/sales-member-dialog";
import { ClientSalesCharts } from "@/components/admin/client-sales-charts";
import { eventPrisma as prisma } from "@/lib/db/event";
import { isSalesPosition } from "@/lib/sales/hierarchy";
import { SALES_POSITION_LABELS, type SalesPosition } from "@/lib/sales/labels";
import { calculateSalesTargetAchievement } from "@/lib/sales/target-achievement";
import { saveSalesMember } from "@/lib/sales/actions";
import {
  getActiveSalesActivityWhere,
  isActiveSalesTransaction,
} from "@/lib/sales/activity-filters";

export type SalesPageSearchParams = {
  eventId?: string;
  q?: string;
  position?: string;
  supervisorId?: string;
  region?: string;
  status?: string;
  page?: string;
};

type SalesEvent = {
  id: string;
  name: string;
  slug: string;
  eventCode: string | null;
  timezone: string;
};

type SalesSupervisor = {
  id: string;
  fullName: string;
  position: SalesPosition;
  activeDirectReports?: number;
};

type SalesPerformanceRow = {
  sales_member_id: string;
  member_name: string;
  position: SalesPosition;
  status: "active" | "inactive";
  paid_orders: bigint;
  paid_tickets: bigint;
  commission_net: Prisma.Decimal;
};

type SalesTrendRow = {
  sale_date: string;
  sales_member_id: string | null;
  paid_tickets: number;
};

const PAGE_SIZE = 25;
const MAX_PAGE_NUMBER = 10_000;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function loadSalesPerformanceRows(eventId: string): Promise<SalesPerformanceRow[]> {
  return prisma.$queryRaw<SalesPerformanceRow[]>(Prisma.sql`
    SELECT
      member.id AS sales_member_id,
      person.full_name AS member_name,
      member.position,
      member.status,
      COUNT(DISTINCT registration.id) FILTER (
        WHERE invoice.status = 'paid' AND invoice.paid_at IS NOT NULL
      ) AS paid_orders,
      COALESCE(SUM(invoice.quantity) FILTER (
        WHERE invoice.status = 'paid' AND invoice.paid_at IS NOT NULL
      ), 0) AS paid_tickets,
      COALESCE(commission.total, 0)::numeric(14, 2) AS commission_net
    FROM sales_members AS member
    INNER JOIN sales_persons AS person ON person.id = member.person_id
    LEFT JOIN registrations AS registration
      ON registration.seller_member_id = member.id
      AND registration.status <> 'cancelled'
    LEFT JOIN invoices AS invoice ON invoice.registration_id = registration.id
    LEFT JOIN (
      SELECT commission.sales_member_id, SUM(commission.amount) AS total
      FROM sales_commissions AS commission
      INNER JOIN registrations AS commission_registration
        ON commission_registration.id = commission.registration_id
      LEFT JOIN invoices AS commission_invoice
        ON commission_invoice.id = commission.invoice_id
      WHERE commission_registration.status <> 'cancelled'
        AND (
          commission.invoice_id IS NULL
          OR commission_invoice.status <> 'void'
        )
      GROUP BY commission.sales_member_id
    ) AS commission ON commission.sales_member_id = member.id
    WHERE member.event_id = ${eventId}::uuid
    GROUP BY
      member.id,
      person.full_name,
      member.position,
      member.status,
      commission.total
  `);
}

function getPaymentBadge(
  registrationStatus: string,
  invoiceStatus: string | null,
  attributionCorrected = false,
) {
  if (registrationStatus === "confirmed" || invoiceStatus === "paid") {
    const isPaid = invoiceStatus === "paid";
    return {
      label: isPaid ? "PAID" : "CONFIRMED",
      className: isPaid
        ? `is-paid is-status-centered${attributionCorrected ? " is-attribution-corrected" : ""}`
        : "is-paid",
    };
  }

  if (registrationStatus === "payment_submitted" || invoiceStatus === "payment_submitted") {
    return { label: "PENDING", className: "is-pending" };
  }

  if (registrationStatus === "payment_rejected" || invoiceStatus === "rejected") {
    return { label: "REJECTED", className: "is-unpaid" };
  }

  if (invoiceStatus === "pending" || registrationStatus === "pending_payment") {
    return { label: "UNPAID", className: "is-unpaid is-status-centered" };
  }

  if (invoiceStatus === "void" || invoiceStatus === "expired") {
    return { label: invoiceStatus.toUpperCase(), className: "is-free" };
  }

  if (registrationStatus === "cancelled" || registrationStatus === "expired") {
    return { label: registrationStatus.toUpperCase(), className: "is-free" };
  }

  return { label: "NO INVOICE", className: "is-free" };
}

function formatIdr(amount: Prisma.Decimal | string | number): string {
  const value = typeof amount === "number" ? amount : Number(amount.toString());
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(value);
}

function formValues(member: {
  personId: string;
  position: SalesPosition;
  fullName: string;
  memberCode: string;
  phone: string;
  email: string | null;
  region: string;
  supervisorMemberId: string | null;
  joinedAt: Date;
  referralCode: string;
  quotaAmount: Prisma.Decimal;
}): SalesMemberFormValues {
  return {
    personId: member.personId,
    position: member.position,
    fullName: member.fullName,
    memberCode: member.memberCode,
    phone: member.phone,
    email: member.email,
    region: member.region,
    supervisorMemberId: member.supervisorMemberId,
    joinedAt: member.joinedAt.toISOString().slice(0, 10),
    referralCode: member.referralCode,
    quotaAmount: member.quotaAmount.toString(),
  };
}

function getMembersPageHref(
  eventId: string,
  query: SalesPageSearchParams,
  status: "active" | "inactive",
  page: number,
): string {
  const params = new URLSearchParams({ eventId, status, page: String(page) });
  for (const key of ["q", "position", "supervisorId", "region"] as const) {
    const value = query[key]?.trim();
    if (value) params.set(key, value);
  }
  return `/admin/sales?${params.toString()}`;
}

export function SalesDashboardSections({
  event,
  query,
  canManage,
  supervisors,
}: {
  event: SalesEvent;
  query: SalesPageSearchParams;
  canManage: boolean;
  supervisors: SalesSupervisor[];
}) {
  const performanceRowsPromise = loadSalesPerformanceRows(event.id);
  return (
    <>
      <Suspense fallback={<SalesSectionLoading label="statistik dan target penjualan" />}>
        <SalesStatisticsSection event={event} performanceRowsPromise={performanceRowsPromise} />
      </Suspense>
      <Suspense fallback={<SalesSectionLoading label="daftar anggota" />}>
        <SalesMemberSection
          canManage={canManage}
          event={event}
          performanceRowsPromise={performanceRowsPromise}
          query={query}
          supervisors={supervisors}
        />
      </Suspense>
      <Suspense fallback={<SalesSectionLoading label="transaksi dan ledger komisi" />}>
        <SalesActivitySections canManage={canManage} event={event} />
      </Suspense>
    </>
  );
}

function SalesSectionLoading({ label }: { label: string }) {
  return (
    <section aria-busy="true" className="zas-admin-card zas-admin-wide-card">
      <p role="status">Memuat {label}…</p>
    </section>
  );
}

async function SalesStatisticsSection({
  event,
  performanceRowsPromise,
}: {
  event: SalesEvent;
  performanceRowsPromise: Promise<SalesPerformanceRow[]>;
}) {
  const [performanceRows, trendRows, eventTicketCapacities, paidTicketAggregate] =
    await Promise.all([
      performanceRowsPromise,
      prisma.$queryRaw<SalesTrendRow[]>(Prisma.sql`
        SELECT
          TO_CHAR(
            DATE_TRUNC('day', invoice.paid_at AT TIME ZONE ${event.timezone}),
            'YYYY-MM-DD'
          ) AS sale_date,
          registration.seller_member_id AS sales_member_id,
          COALESCE(SUM(invoice.quantity), 0)::int AS paid_tickets
        FROM invoices AS invoice
        INNER JOIN registrations AS registration
          ON registration.id = invoice.registration_id
        WHERE registration.event_id = ${event.id}::uuid
          AND registration.status <> 'cancelled'
          AND invoice.status = 'paid'
          AND invoice.paid_at IS NOT NULL
        GROUP BY registration.seller_member_id, sale_date
        ORDER BY sale_date ASC, sales_member_id ASC
      `),
      prisma.ticketType.findMany({
        where: { eventId: event.id },
        select: { capacity: true },
      }),
      prisma.invoice.aggregate({
        where: {
          status: "paid",
          paidAt: { not: null },
          registration: {
            is: { eventId: event.id, status: { not: "cancelled" } },
          },
        },
        _sum: { quantity: true },
      }),
    ]);

  const hasUnlimitedTicketType = eventTicketCapacities.some(
    ({ capacity }) => capacity === null,
  );
  const eventQuota = eventTicketCapacities.length > 0 && !hasUnlimitedTicketType
    ? eventTicketCapacities.reduce((total, { capacity }) => total + (capacity ?? 0), 0)
    : null;
  const paidTickets = paidTicketAggregate._sum.quantity ?? 0;
  const targetAchievement = calculateSalesTargetAchievement(paidTickets, eventQuota);
  const formatTicketCount = (count: number) => new Intl.NumberFormat("id-ID").format(count);
  const performers = performanceRows.map((member) => ({
    id: member.sales_member_id,
    name: member.member_name ?? "Tanpa Nama",
    position: member.position,
    tickets: Number(member.paid_tickets) || 0,
  }));
  const safeTimezone = (() => {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: event.timezone });
      return event.timezone;
    } catch {
      return "Asia/Jakarta";
    }
  })();
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  return (
    <>
      <section
        aria-labelledby="sales-target-achievement-title"
        className="zas-admin-card zas-admin-wide-card zas-sales-target-achievement"
      >
        <div className="zas-sales-target-heading">
          <div>
            <h2 id="sales-target-achievement-title">Sales Target Achievement</h2>
            <p>{event.name}</p>
          </div>
          <strong>
            {targetAchievement.percentage === null
              ? "—"
              : `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(targetAchievement.percentage)}%`}
          </strong>
        </div>
        <div
          aria-label="Pencapaian target penjualan tiket"
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={targetAchievement.progressPercent}
          aria-valuetext={targetAchievement.percentage === null
            ? "Target tidak tersedia atau tanpa batas"
            : `${targetAchievement.percentage.toFixed(1)}% tercapai`}
          className="zas-sales-target-progress"
          role="progressbar"
        >
          <span style={{ width: `${targetAchievement.progressPercent}%` }} />
        </div>
        <div className="zas-sales-target-metrics">
          <div>
            <span>Terjual (PAID)</span>
            <strong>{formatTicketCount(paidTickets)} tiket</strong>
          </div>
          <div>
            <span>Total kuota tiket</span>
            <strong>
              {hasUnlimitedTicketType
                ? "Tanpa batas"
                : eventTicketCapacities.length === 0
                  ? "Belum ditentukan"
                  : `${formatTicketCount(eventQuota ?? 0)} tiket`}
            </strong>
          </div>
          <div>
            <span>Sisa target</span>
            <strong>
              {targetAchievement.remaining === null
                ? "—"
                : `${formatTicketCount(targetAchievement.remaining)} tiket`}
            </strong>
          </div>
        </div>
      </section>

      <ClientSalesCharts
        performers={performers}
        today={today}
        trend={trendRows.map((row) => ({
          date: String(row.sale_date || ""),
          salesMemberId: row.sales_member_id,
          tickets: Number(row.paid_tickets) || 0,
        }))}
      />
    </>
  );
}

async function SalesMemberSection({
  canManage,
  event,
  performanceRowsPromise,
  query,
  supervisors,
}: {
  canManage: boolean;
  event: SalesEvent;
  performanceRowsPromise: Promise<SalesPerformanceRow[]>;
  query: SalesPageSearchParams;
  supervisors: SalesSupervisor[];
}) {
  const positionFilter = isSalesPosition(query.position)
    ? query.position
    : undefined;
  const statusFilter: "active" | "inactive" =
    query.status === "inactive" ? "inactive" : "active";
  const supervisorFilter = UUID_PATTERN.test(query.supervisorId ?? "")
    ? query.supervisorId
    : undefined;
  const search = query.q?.trim().slice(0, 100);
  const region = query.region?.trim().slice(0, 160);
  const memberWhere: Prisma.SalesMemberWhereInput = {
    eventId: event.id,
    ...(positionFilter ? { position: positionFilter } : {}),
    status: statusFilter,
    ...(supervisorFilter ? { supervisorMemberId: supervisorFilter } : {}),
    ...(region ? { region: { contains: region, mode: "insensitive" as const } } : {}),
    ...(search
      ? {
          OR: [
            { person: { is: { fullName: { contains: search, mode: "insensitive" as const } } } },
            { person: { is: { memberCode: { contains: search, mode: "insensitive" as const } } } },
          ],
        }
      : {}),
  };
  const pageNumber = Number.isSafeInteger(Number(query.page)) && Number(query.page) > 0
    ? Math.min(Number(query.page), MAX_PAGE_NUMBER)
    : 1;
  const memberRowsPromise = prisma.salesMember.findMany({
    where: memberWhere,
    select: {
      id: true,
      personId: true,
      position: true,
      person: {
        select: { fullName: true, memberCode: true, phone: true, email: true },
      },
      region: true,
      status: true,
      joinedAt: true,
      referralCode: true,
      quotaAmount: true,
      supervisorMemberId: true,
      supervisor: {
        select: {
          id: true,
          position: true,
          person: { select: { fullName: true } },
        },
      },
    },
    orderBy: [
      { position: "asc" },
      { person: { fullName: "asc" } },
      { id: "asc" },
    ],
    skip: (pageNumber - 1) * PAGE_SIZE,
    take: PAGE_SIZE + 1,
  });
  const [memberRows, performanceRows] = await Promise.all([
    memberRowsPromise,
    performanceRowsPromise,
  ]);
  const members = memberRows.slice(0, PAGE_SIZE);
  const hasMoreMembers =
    memberRows.length > PAGE_SIZE && pageNumber < MAX_PAGE_NUMBER;
  const performance = new Map(
    performanceRows.map((row) => [row.sales_member_id, row]),
  );
  const pageHref = (page: number) => getMembersPageHref(event.id, query, statusFilter, page);

  return (
    <section className="zas-admin-card zas-admin-wide-card">
      <h2>Struktur Penjualan</h2>
      <form action="/admin/sales" className="zas-sales-filter-form">
        <input name="eventId" type="hidden" value={event.id} />
        <label>
          Cari nama atau kode
          <input defaultValue={query.q ?? ""} maxLength={100} name="q" />
        </label>
        <label>
          Jabatan
          <select defaultValue={positionFilter ?? ""} name="position">
            <option value="">Semua jabatan</option>
            <option value="director">Direktur Pemasaran</option>
            <option value="arm">ARM</option>
            <option value="marketing">Marketing</option>
            <option value="branch_manager">Kepala Cabang</option>
            <option value="sales">Sales</option>
          </select>
        </label>
        <label>
          Atasan
          <select defaultValue={supervisorFilter ?? ""} name="supervisorId">
            <option value="">Semua atasan</option>
            {supervisors
              .filter((supervisor) => supervisor.position !== "marketing" && supervisor.position !== "sales")
              .map((supervisor) => (
                <option key={supervisor.id} value={supervisor.id}>{supervisor.fullName}</option>
              ))}
          </select>
        </label>
        <label>
          Wilayah
          <input defaultValue={query.region ?? ""} maxLength={160} name="region" />
        </label>
        <label>
          Status
          <select defaultValue={statusFilter} name="status">
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>
        </label>
        <div className="zas-sales-filter-actions">
          <button className="zas-admin-primary-link" type="submit">Terapkan filter</button>
          <Link className="zas-admin-secondary-button" href={`/admin/sales?eventId=${event.id}`}>Reset filter</Link>
        </div>
      </form>
      {members.length === 0 ? (
        <p className="zas-sales-empty">Belum ada anggota yang cocok dengan filter ini.</p>
      ) : (
        <div className={`zas-admin-table-wrap${members.length > 10 ? " zas-data-list-scroll" : ""}`}>
          <table aria-label="Struktur anggota penjualan" className="zas-admin-table zas-sales-table">
            <thead>
              <tr>
                <th>Nama / kode</th>
                <th>Jabatan</th>
                <th>Atasan langsung</th>
                <th>Wilayah kerja</th>
                <th>Kuota Penjualan</th>
                <th>Status</th>
                <th>Performa</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => {
                const stats = performance.get(member.id);
                const paidTickets = stats?.paid_tickets ?? BigInt(0);
                const percent = member.quotaAmount.isZero()
                  ? 0
                  : Math.min(
                      100,
                      new Prisma.Decimal(paidTickets.toString())
                        .div(member.quotaAmount)
                        .mul(100)
                        .toNumber(),
                    );
                const referralUrl =
                  `/events/${event.slug}/register?ref=${encodeURIComponent(member.referralCode)}`;
                const editAction = saveSalesMember.bind(null, event.id, member.id);
                return (
                  <tr key={member.id}>
                    <td>
                      <strong>{member.person.fullName}</strong>
                      <span className="zas-admin-table-secondary">{member.person.memberCode}</span>
                    </td>
                    <td>
                      <span>{SALES_POSITION_LABELS[member.position]}</span>
                    </td>
                    <td>
                      <span className="zas-admin-table-secondary">
                        {member.supervisor?.person.fullName ??
                          (member.position === "director"
                            ? "Puncak Struktur"
                            : member.position === "marketing"
                              ? "Independen (Tanpa Atasan)"
                              : "Langsung di bawah Admin")}
                      </span>
                    </td>
                    <td>{member.region}</td>
                    <td>
                      <strong>{member.quotaAmount.toString()} tiket</strong>
                    </td>
                    <td>
                      <span className={`zas-admin-status is-${member.status}`}>{member.status === "active" ? "Aktif" : "Nonaktif"}</span>
                    </td>
                    <td>
                      {paidTickets.toString()} tiket
                      <span className="zas-admin-table-secondary">
                        {Number(stats?.paid_orders ?? BigInt(0))} order · {percent.toFixed(0)}% target · komisi {formatIdr(stats?.commission_net ?? new Prisma.Decimal(0))}
                      </span>
                    </td>
                    <td>
                      <div className="zas-sales-row-actions">
                        <SalesMemberDialog
                          description="Informasi kontak, referral, dan pengaturan status anggota."
                          title={member.person.fullName}
                          triggerLabel="Detail"
                        >
                          <dl className="zas-sales-member-info">
                            <div><dt>Telepon</dt><dd>{member.person.phone}</dd></div>
                            <div><dt>Email</dt><dd>{member.person.email ?? "—"}</dd></div>
                            <div><dt>Bergabung</dt><dd>{member.joinedAt.toLocaleDateString("id-ID", { timeZone: "UTC" })}</dd></div>
                            <div><dt>Kuota penjualan</dt><dd>{member.quotaAmount.toString()} tiket</dd></div>
                          </dl>
                          <section className="zas-sales-dialog-section">
                            <h3>Referral</h3>
                            <ReferralCopyButtons code={member.referralCode} link={referralUrl} />
                          </section>
                          {canManage && (
                            <section className="zas-sales-dialog-section">
                              <h3>Status anggota</h3>
                              <SalesMemberActions
                                active={member.status === "active"}
                                eventId={event.id}
                                memberId={member.id}
                                memberName={member.person.fullName}
                              />
                            </section>
                          )}
                        </SalesMemberDialog>
                        {canManage && (
                          <SalesMemberDialog
                            description="Perbarui data anggota tanpa mengubah riwayat penjualan dan referral."
                            title={`Edit ${member.person.fullName}`}
                            triggerLabel="Edit"
                          >
                            <SalesMemberForm
                              action={editAction}
                              eventCode={event.eventCode}
                              eventId={event.id}
                              formId={`sales-member-${member.id}`}
                              supervisors={supervisors}
                              values={formValues({
                                personId: member.personId,
                                position: member.position,
                                fullName: member.person.fullName,
                                memberCode: member.person.memberCode,
                                phone: member.person.phone,
                                email: member.person.email,
                                region: member.region,
                                supervisorMemberId: member.supervisorMemberId,
                                joinedAt: member.joinedAt,
                                referralCode: member.referralCode,
                                quotaAmount: member.quotaAmount,
                              })}
                            />
                          </SalesMemberDialog>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {(pageNumber > 1 || hasMoreMembers) && (
        <nav aria-label="Halaman daftar anggota" className="zas-sales-pagination">
          <span>Halaman {pageNumber}</span>
          <div>
            {pageNumber > 1 && (
              <Link className="zas-admin-secondary-button" href={pageHref(pageNumber - 1)}>
                Sebelumnya
              </Link>
            )}
            {hasMoreMembers && (
              <Link className="zas-admin-secondary-button" href={pageHref(pageNumber + 1)}>
                Berikutnya
              </Link>
            )}
          </div>
        </nav>
      )}
    </section>
  );
}

async function SalesActivitySections({
  canManage,
  event,
}: {
  canManage: boolean;
  event: SalesEvent;
}) {
  const [registrationRows, ledger] = await Promise.all([
    prisma.registration.findMany({
      where: getActiveSalesActivityWhere(event.id),
      select: {
        id: true,
        registrationNumber: true,
        status: true,
        registeredAt: true,
        referralCodeSnapshot: true,
        participantProfile: { select: { fullName: true } },
        salesMember: {
          select: { person: { select: { fullName: true, memberCode: true } } },
        },
        ticketType: { select: { name: true } },
        invoices: {
          select: { amountDue: true, status: true },
          orderBy: [{ issuedAt: "desc" }],
          take: 1,
        },
        salesCommissions: { select: { amount: true } },
      },
      orderBy: [{ registeredAt: "desc" }, { id: "desc" }],
      take: 30,
    }),
    prisma.salesCommission.findMany({
      where: { salesMember: { eventId: event.id } },
      select: {
        id: true,
        entryType: true,
        amount: true,
        currency: true,
        note: true,
        createdAt: true,
        salesMember: {
          select: { person: { select: { fullName: true, memberCode: true } } },
        },
        registration: { select: { registrationNumber: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
    }),
  ]);
  const registrations = registrationRows.filter((registration) =>
    isActiveSalesTransaction(
      registration.status,
      registration.invoices[0]?.status ?? null,
    ),
  );
  const correctedRegistrationRows = registrations.length
    ? await prisma.auditLog.findMany({
      where: {
        eventId: event.id,
        entityType: "registration",
        action: "sales_attribution_corrected",
        entityId: { in: registrations.map(({ id }) => id) },
      },
      select: { entityId: true },
    })
    : [];
  const correctedRegistrationIds = new Set(
    correctedRegistrationRows
      .map(({ entityId }) => entityId)
      .filter((entityId): entityId is string => entityId !== null),
  );

  return (
    <>
      <section className="zas-admin-card zas-admin-wide-card">
        <h2>Atribusi dan Transaksi Terbaru</h2>
        <p>Referral tersimpan pada registrasi dan tidak berubah jika kode anggota diperbarui. Koreksi Admin dicatat pada audit log.</p>
        <div className={`zas-admin-table-wrap${registrations.length > 10 ? " zas-data-list-scroll" : ""}`}>
          <table aria-label="Atribusi dan transaksi terbaru" className="zas-admin-table zas-sales-table">
            <thead>
              <tr>
                <th>Peserta / registrasi</th>
                <th>Tiket dan pembayaran</th>
                <th>Penjual / kode referral</th>
                <th>Nilai transaksi</th>
                <th>Komisi tercatat</th>
                {canManage && <th>Koreksi atribusi</th>}
              </tr>
            </thead>
            <tbody>
              {registrations.map((registration) => {
                const paymentBadge = getPaymentBadge(
                  registration.status,
                  registration.invoices[0]?.status ?? null,
                  correctedRegistrationIds.has(registration.id),
                );
                return (
                  <tr key={registration.id}>
                    <td>
                      <strong>{registration.participantProfile.fullName}</strong>
                      <span className="zas-admin-table-secondary">
                        {registration.registrationNumber} · {registration.registeredAt.toLocaleString(
                          "id-ID",
                          { timeZone: "Asia/Jakarta" },
                        )}
                      </span>
                    </td>
                    <td>
                      {registration.ticketType.name}
                      <span className={`zas-admin-payment-badge ${paymentBadge.className}`}>
                        {paymentBadge.label}
                      </span>
                    </td>
                    <td>
                      {registration.salesMember?.person.fullName ?? "Tanpa referral"}
                      <span className="zas-admin-table-secondary">
                        {registration.referralCodeSnapshot ?? "—"}
                      </span>
                    </td>
                    <td>
                      {registration.invoices[0] ? (
                        <>
                          <strong>{formatIdr(registration.invoices[0].amountDue)}</strong>
                          <span className="zas-admin-table-secondary">
                            {registration.invoices[0].status.replaceAll("_", " ")}
                          </span>
                        </>
                      ) : "Gratis / belum ada invoice"}
                    </td>
                    <td>
                      {formatIdr(registration.salesCommissions.reduce(
                        (total, entry) => total.add(entry.amount),
                        new Prisma.Decimal(0),
                      ))}
                    </td>
                    {canManage && (
                      <td>
                        <SalesAttributionForm
                          currentReferralCode={registration.referralCodeSnapshot}
                          eventId={event.id}
                          registrationId={registration.id}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
              {registrations.length === 0 && (
                <tr><td colSpan={canManage ? 6 : 5}>Belum ada registrasi pada event ini.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="zas-admin-card zas-admin-wide-card">
        <h2>Ledger Komisi</h2>
        <p>Entri earned dibuat setelah pembayaran disetujui. Entri adjustment menyimpan koreksi tanpa menghapus riwayat.</p>
        <div className={`zas-admin-table-wrap${ledger.length > 10 ? " zas-data-list-scroll" : ""}`}>
          <table className="zas-admin-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Penjual</th>
                <th>Registrasi</th>
                <th>Jenis</th>
                <th>Nominal</th>
                <th>Catatan</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((entry) => (
                <tr key={entry.id}>
                  <td>{entry.createdAt.toLocaleString("id-ID", { timeZone: "UTC" })}</td>
                  <td>
                    {entry.salesMember.person.fullName}
                    <span className="zas-admin-table-secondary">{entry.salesMember.person.memberCode}</span>
                  </td>
                  <td>{entry.registration.registrationNumber}</td>
                  <td>{entry.entryType}</td>
                  <td>{formatIdr(entry.amount)} {entry.currency.trim()}</td>
                  <td>{entry.note ?? "—"}</td>
                </tr>
              ))}
              {ledger.length === 0 && <tr><td colSpan={6}>Belum ada komisi tercatat.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
