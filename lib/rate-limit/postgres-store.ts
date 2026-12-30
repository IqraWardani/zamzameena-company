import "server-only";

import { Prisma } from "@/generated/cms";
import { cmsPrisma as prisma } from "@/lib/db/cms";
import type {
  LoginReservationResult,
  RateLimitBucket,
  RateLimitDecision,
  RateLimitReservation,
  RateLimitStore,
} from "@/lib/rate-limit/types";

type RateLimitRow = {
  key: string;
  count: number;
  pendingCount: number;
  windowStartedAt: Date;
  retryAfterSeconds: number;
};

async function cleanupExpiredEntries(
  transaction: Prisma.TransactionClient,
): Promise<void> {
  await transaction.$executeRaw(Prisma.sql`
    WITH cleanup_lock AS MATERIALIZED (
      SELECT pg_try_advisory_xact_lock(
        hashtextextended('zamzameena:rate-limit-cleanup', 0::bigint)
      ) AS acquired
    ),
    expired AS MATERIALIZED (
      SELECT entry.key
      FROM public.rate_limit_entries AS entry
      WHERE entry.expires_at <= statement_timestamp()
        AND (SELECT acquired FROM cleanup_lock)
      ORDER BY entry.expires_at
      LIMIT 100
      FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.rate_limit_entries AS entry
    USING expired
    WHERE entry.key = expired.key
  `);
}

async function ensureActiveWindow(
  transaction: Prisma.TransactionClient,
  key: string,
  windowMilliseconds: number,
): Promise<void> {
  await transaction.$executeRaw(Prisma.sql`
    WITH request_clock AS MATERIALIZED (
      SELECT statement_timestamp() AS now
    )
    INSERT INTO public.rate_limit_entries (
      key,
      count,
      pending_count,
      window_started_at,
      expires_at,
      blocked_at,
      created_at,
      updated_at
    )
    SELECT
      ${key},
      0,
      0,
      request_clock.now,
      request_clock.now + (${windowMilliseconds}::double precision * INTERVAL '1 millisecond'),
      NULL,
      request_clock.now,
      request_clock.now
    FROM request_clock
    ON CONFLICT (key) DO UPDATE
    SET
      count = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 0
        ELSE rate_limit_entries.count
      END,
      pending_count = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 0
        ELSE rate_limit_entries.pending_count
      END,
      window_started_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.window_started_at
        ELSE rate_limit_entries.window_started_at
      END,
      expires_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.expires_at
        ELSE rate_limit_entries.expires_at
      END,
      blocked_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN NULL
        ELSE rate_limit_entries.blocked_at
      END,
      updated_at = EXCLUDED.updated_at
  `);
}

async function incrementFailureAfterWindowExpiry(
  transaction: Prisma.TransactionClient,
  bucket: RateLimitBucket,
  windowMilliseconds: number,
): Promise<void> {
  await transaction.$executeRaw(Prisma.sql`
    WITH request_clock AS MATERIALIZED (
      SELECT statement_timestamp() AS now
    )
    INSERT INTO public.rate_limit_entries (
      key,
      count,
      pending_count,
      window_started_at,
      expires_at,
      blocked_at,
      created_at,
      updated_at
    )
    SELECT
      ${bucket.key},
      1,
      0,
      request_clock.now,
      request_clock.now + (${windowMilliseconds}::double precision * INTERVAL '1 millisecond'),
      NULL,
      request_clock.now,
      request_clock.now
    FROM request_clock
    ON CONFLICT (key) DO UPDATE
    SET
      count = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 1
        ELSE LEAST(rate_limit_entries.count + 1, ${bucket.limit + 1})
      END,
      pending_count = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 0
        ELSE rate_limit_entries.pending_count
      END,
      window_started_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.window_started_at
        ELSE rate_limit_entries.window_started_at
      END,
      expires_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.expires_at
        ELSE rate_limit_entries.expires_at
      END,
      blocked_at = CASE
        WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN NULL
        ELSE rate_limit_entries.blocked_at
      END,
      updated_at = EXCLUDED.updated_at
  `);
}

export const postgresRateLimitStore: RateLimitStore = {
  async reserveLogin(
    buckets,
    windowMilliseconds,
  ): Promise<LoginReservationResult> {
    const orderedBuckets = [...buckets].sort((left, right) =>
      left.key.localeCompare(right.key),
    );

    return prisma.$transaction(async (transaction) => {
      await cleanupExpiredEntries(transaction);
      for (const bucket of orderedBuckets) {
        await ensureActiveWindow(transaction, bucket.key, windowMilliseconds);
      }

      const rows = await transaction.$queryRaw<RateLimitRow[]>(Prisma.sql`
        SELECT
          entry.key,
          entry.count,
          entry.pending_count AS "pendingCount",
          entry.window_started_at AS "windowStartedAt",
          GREATEST(
            1,
            CEIL(EXTRACT(EPOCH FROM (entry.expires_at - statement_timestamp())))
          )::integer AS "retryAfterSeconds"
        FROM public.rate_limit_entries AS entry
        WHERE entry.key IN (${Prisma.join(orderedBuckets.map(({ key }) => key))})
        ORDER BY entry.key
        FOR UPDATE
      `);

      if (rows.length !== orderedBuckets.length) {
        throw new Error("Rate-limit bucket state is incomplete.");
      }

      const rowByKey = new Map(rows.map((row) => [row.key, row]));
      const blockedBuckets = orderedBuckets.filter((bucket) => {
        const row = rowByKey.get(bucket.key);
        return !row || row.count + row.pendingCount >= bucket.limit;
      });

      if (blockedBuckets.length > 0) {
        let shouldAudit = false;
        for (const bucket of blockedBuckets) {
          const updated = await transaction.$executeRaw(Prisma.sql`
            UPDATE public.rate_limit_entries
            SET blocked_at = statement_timestamp(),
                updated_at = statement_timestamp()
            WHERE key = ${bucket.key}
              AND blocked_at IS NULL
          `);
          shouldAudit ||= updated > 0;
        }

        return {
          allowed: false,
          retryAfterSeconds: Math.max(
            ...blockedBuckets.map(
              (bucket) => rowByKey.get(bucket.key)?.retryAfterSeconds ?? 1,
            ),
          ),
          shouldAudit,
        };
      }

      const reservations: RateLimitReservation[] = [];
      for (const bucket of orderedBuckets) {
        const row = rowByKey.get(bucket.key);
        if (!row) throw new Error("Rate-limit bucket state is incomplete.");
        const updated = await transaction.$executeRaw(Prisma.sql`
          UPDATE public.rate_limit_entries
          SET pending_count = pending_count + 1,
              updated_at = statement_timestamp()
          WHERE key = ${bucket.key}
        `);
        if (updated !== 1) {
          throw new Error("Rate-limit login reservation could not be recorded.");
        }
        reservations.push({
          key: bucket.key,
          limit: bucket.limit,
          windowStartedAt: row.windowStartedAt,
        });
      }

      return { allowed: true, reservations };
    });
  },

  async finishLogin(
    reservations,
    failed,
    windowMilliseconds,
  ): Promise<void> {
    const orderedReservations = [...reservations].sort((left, right) =>
      left.key.localeCompare(right.key),
    );

    await prisma.$transaction(async (transaction) => {
      await cleanupExpiredEntries(transaction);
      for (const reservation of orderedReservations) {
        if (!failed) {
          await transaction.$executeRaw(Prisma.sql`
            UPDATE public.rate_limit_entries
            SET pending_count = GREATEST(pending_count - 1, 0),
                updated_at = statement_timestamp()
            WHERE key = ${reservation.key}
              AND window_started_at = ${reservation.windowStartedAt}
              AND expires_at > statement_timestamp()
          `);
          continue;
        }

        const updated = await transaction.$executeRaw(Prisma.sql`
          UPDATE public.rate_limit_entries
          SET count = LEAST(count + 1, ${reservation.limit + 1}),
              pending_count = GREATEST(pending_count - 1, 0),
              updated_at = statement_timestamp()
          WHERE key = ${reservation.key}
            AND window_started_at = ${reservation.windowStartedAt}
            AND expires_at > statement_timestamp()
        `);

        if (updated === 0) {
          await incrementFailureAfterWindowExpiry(
            transaction,
            reservation,
            windowMilliseconds,
          );
        }
      }
    });
  },

  async consume(bucket, windowMilliseconds): Promise<RateLimitDecision> {
    return prisma.$transaction(async (transaction) => {
      await cleanupExpiredEntries(transaction);
      const rows = await transaction.$queryRaw<
        Array<{ count: number; retryAfterSeconds: number }>
      >(Prisma.sql`
        WITH request_clock AS MATERIALIZED (
          SELECT statement_timestamp() AS now
        )
        INSERT INTO public.rate_limit_entries (
          key,
          count,
          pending_count,
          window_started_at,
          expires_at,
          blocked_at,
          created_at,
          updated_at
        )
        SELECT
          ${bucket.key},
          1,
          0,
          request_clock.now,
          request_clock.now + (${windowMilliseconds}::double precision * INTERVAL '1 millisecond'),
          NULL,
          request_clock.now,
          request_clock.now
        FROM request_clock
        ON CONFLICT (key) DO UPDATE
        SET
          count = CASE
            WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 1
            ELSE LEAST(rate_limit_entries.count + 1, ${bucket.limit + 1})
          END,
          pending_count = CASE
            WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN 0
            ELSE rate_limit_entries.pending_count
          END,
          window_started_at = CASE
            WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.window_started_at
            ELSE rate_limit_entries.window_started_at
          END,
          expires_at = CASE
            WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN EXCLUDED.expires_at
            ELSE rate_limit_entries.expires_at
          END,
          blocked_at = CASE
            WHEN rate_limit_entries.expires_at <= EXCLUDED.window_started_at THEN NULL
            ELSE rate_limit_entries.blocked_at
          END,
          updated_at = EXCLUDED.updated_at
        RETURNING
          count,
          GREATEST(
            1,
            CEIL(EXTRACT(EPOCH FROM (expires_at - statement_timestamp())))
          )::integer AS "retryAfterSeconds"
      `);

      const row = rows[0];
      if (!row) throw new Error("Contact rate-limit state is unavailable.");
      return {
        allowed: row.count <= bucket.limit,
        retryAfterSeconds: row.retryAfterSeconds,
      };
    });
  },
};
