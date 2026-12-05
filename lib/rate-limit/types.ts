export type RateLimitBucket = {
  key: string;
  limit: number;
};

export type RateLimitReservation = {
  key: string;
  limit: number;
  windowStartedAt: Date;
};

export type LoginReservationResult =
  | { allowed: true; reservations: RateLimitReservation[] }
  | {
      allowed: false;
      retryAfterSeconds: number;
      shouldAudit: boolean;
    };

export type RateLimitDecision = {
  allowed: boolean;
  retryAfterSeconds: number;
};

export interface RateLimitStore {
  reserveLogin(
    buckets: readonly RateLimitBucket[],
    windowMilliseconds: number,
  ): Promise<LoginReservationResult>;
  finishLogin(
    reservations: readonly RateLimitReservation[],
    failed: boolean,
    windowMilliseconds: number,
  ): Promise<void>;
  consume(
    bucket: RateLimitBucket,
    windowMilliseconds: number,
  ): Promise<RateLimitDecision>;
}
