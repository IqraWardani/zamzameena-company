import { hashRateLimitIdentifier } from "@/lib/rate-limit/identifiers";
import type {
  LoginReservationResult,
  RateLimitDecision,
  RateLimitReservation,
  RateLimitStore,
} from "@/lib/rate-limit/types";

const WINDOW_MILLISECONDS = 15 * 60 * 1000;
const ADMIN_EMAIL_LIMIT = 8;
const ADMIN_IP_LIMIT = 30;
const CONTACT_IP_LIMIT = 5;

export function createRateLimitPolicies(store: RateLimitStore, secret: string) {
  function adminBuckets(email: string, ip: string) {
    return [
      {
        key: hashRateLimitIdentifier("admin-login-email", email, secret),
        limit: ADMIN_EMAIL_LIMIT,
      },
      {
        key: hashRateLimitIdentifier("admin-login-ip", ip, secret),
        limit: ADMIN_IP_LIMIT,
      },
    ];
  }

  return {
    reserveAdminLogin(email: string, ip: string): Promise<LoginReservationResult> {
      return store.reserveLogin(adminBuckets(email, ip), WINDOW_MILLISECONDS);
    },

    finishAdminLogin(
      reservations: readonly RateLimitReservation[],
      failed: boolean,
    ): Promise<void> {
      return store.finishLogin(reservations, failed, WINDOW_MILLISECONDS);
    },

    consumeContactRequest(ip: string): Promise<RateLimitDecision> {
      return store.consume(
        {
          key: hashRateLimitIdentifier("contact-ip", ip, secret),
          limit: CONTACT_IP_LIMIT,
        },
        WINDOW_MILLISECONDS,
      );
    },
  };
}
