import assert from "node:assert/strict";
import test from "node:test";
import { getTrustedClientIp, hashRateLimitIdentifier } from "../lib/rate-limit/identifiers";
import { createRateLimitPolicies } from "../lib/rate-limit/policies";
import type {
  LoginReservationResult,
  RateLimitBucket,
  RateLimitDecision,
  RateLimitReservation,
  RateLimitStore,
} from "../lib/rate-limit/types";

const WINDOW_MILLISECONDS = 15 * 60 * 1000;
const SECRET = "a-test-secret-with-at-least-32-bytes";

type Entry = {
  count: number;
  pendingCount: number;
  windowStartedAt: Date;
  expiresAt: number;
  blocked: boolean;
};

class SharedMemoryRateLimitStore implements RateLimitStore {
  readonly entries = new Map<string, Entry>();
  now = 1_000_000;

  async reserveLogin(
    buckets: readonly RateLimitBucket[],
    windowMilliseconds: number,
  ): Promise<LoginReservationResult> {
    for (const bucket of buckets) this.ensureWindow(bucket, windowMilliseconds);

    const blocked = buckets.filter((bucket) => {
      const entry = this.entries.get(bucket.key);
      return !entry || entry.count + entry.pendingCount >= bucket.limit;
    });
    if (blocked.length > 0) {
      const shouldAudit = blocked.some((bucket) => {
        const entry = this.entries.get(bucket.key);
        if (!entry || entry.blocked) return false;
        entry.blocked = true;
        return true;
      });
      return { allowed: false, retryAfterSeconds: 1, shouldAudit };
    }

    const reservations = buckets.map((bucket) => {
      const entry = this.entries.get(bucket.key);
      if (!entry) throw new Error("Missing test entry.");
      entry.pendingCount += 1;
      return {
        key: bucket.key,
        limit: bucket.limit,
        windowStartedAt: entry.windowStartedAt,
      };
    });
    return { allowed: true, reservations };
  }

  async finishLogin(
    reservations: readonly RateLimitReservation[],
    failed: boolean,
    windowMilliseconds: number,
  ): Promise<void> {
    for (const reservation of reservations) {
      const entry = this.entries.get(reservation.key);
      if (!entry || entry.windowStartedAt !== reservation.windowStartedAt) {
        if (failed) {
          this.ensureWindow(reservation, windowMilliseconds);
          const replacement = this.entries.get(reservation.key);
          if (replacement) replacement.count += 1;
        }
        continue;
      }
      entry.pendingCount = Math.max(0, entry.pendingCount - 1);
      if (failed) entry.count = Math.min(entry.count + 1, reservation.limit + 1);
    }
  }

  async consume(
    bucket: RateLimitBucket,
    windowMilliseconds: number,
  ): Promise<RateLimitDecision> {
    const entry = this.ensureWindow(bucket, windowMilliseconds);
    entry.count += 1;
    return {
      allowed: entry.count <= bucket.limit,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((entry.expiresAt - this.now) / 1000),
      ),
    };
  }

  private ensureWindow(
    bucket: RateLimitBucket,
    windowMilliseconds: number,
  ): Entry {
    let entry = this.entries.get(bucket.key);
    if (!entry || entry.expiresAt <= this.now) {
      entry = {
        count: 0,
        pendingCount: 0,
        windowStartedAt: new Date(this.now),
        expiresAt: this.now + windowMilliseconds,
        blocked: false,
      };
      this.entries.set(bucket.key, entry);
    }
    return entry;
  }
}

function failureReservations(
  store: RateLimitStore,
  email: string,
  ip = "192.0.2.10",
) {
  const policies = createRateLimitPolicies(store, SECRET);
  return policies.reserveAdminLogin(email, ip).then(async (result) => {
    if (result.allowed) {
      await policies.finishAdminLogin(result.reservations, true);
    }
    return result;
  });
}

test("admin login limits allow exactly eight email and thirty IP failures", async () => {
  const store = new SharedMemoryRateLimitStore();

  for (let attempt = 0; attempt < 8; attempt += 1) {
    assert.equal((await failureReservations(store, "admin@example.com")).allowed, true);
  }
  assert.equal((await failureReservations(store, "admin@example.com")).allowed, false);

  const ipStore = new SharedMemoryRateLimitStore();
  for (let attempt = 0; attempt < 30; attempt += 1) {
    assert.equal(
      (await failureReservations(ipStore, `admin${attempt}@example.com`)).allowed,
      true,
    );
  }
  assert.equal((await failureReservations(ipStore, "another@example.com")).allowed, false);
  assert.equal(
    [...ipStore.entries.keys()].some((key) => key.includes("admin0@example.com")),
    false,
  );
});

test("login and contact limits reset after their fifteen-minute window", async () => {
  const store = new SharedMemoryRateLimitStore();
  const policies = createRateLimitPolicies(store, SECRET);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const result = await policies.reserveAdminLogin("admin@example.com", "192.0.2.11");
    assert.equal(result.allowed, true);
    if (result.allowed) await policies.finishAdminLogin(result.reservations, true);
  }
  const denied = await policies.reserveAdminLogin("admin@example.com", "192.0.2.11");
  assert.equal(denied.allowed, false);

  store.now += WINDOW_MILLISECONDS;
  assert.equal(
    (await policies.reserveAdminLogin("admin@example.com", "192.0.2.11")).allowed,
    true,
  );

  const contactStore = new SharedMemoryRateLimitStore();
  const contactPolicies = createRateLimitPolicies(contactStore, SECRET);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    assert.equal(
      (await contactPolicies.consumeContactRequest("192.0.2.12")).allowed,
      true,
    );
  }
  assert.equal(
    (await contactPolicies.consumeContactRequest("192.0.2.12")).allowed,
    false,
  );
  contactStore.now += WINDOW_MILLISECONDS;
  assert.equal(
    (await contactPolicies.consumeContactRequest("192.0.2.12")).allowed,
    true,
  );
});

test("policy instances share concurrent contact limits through the same store", async () => {
  const store = new SharedMemoryRateLimitStore();
  const firstInstance = createRateLimitPolicies(store, SECRET);
  const secondInstance = createRateLimitPolicies(store, SECRET);

  const results = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      (index % 2 === 0 ? firstInstance : secondInstance).consumeContactRequest(
        "192.0.2.20",
      ),
    ),
  );
  assert.equal(results.filter((result) => result.allowed).length, 5);
  assert.equal(results.filter((result) => !result.allowed).length, 15);
});

test("login reservations prevent concurrent attempts from exceeding email limit", async () => {
  const store = new SharedMemoryRateLimitStore();
  const policies = createRateLimitPolicies(store, SECRET);

  const results = await Promise.all(
    Array.from({ length: 20 }, () =>
      policies.reserveAdminLogin("admin@example.com", "192.0.2.30"),
    ),
  );
  const reservations = results.flatMap((result) =>
    result.allowed ? result.reservations : [],
  );
  assert.equal(results.filter((result) => result.allowed).length, 8);
  assert.equal(reservations.length, 16);

  await Promise.all(
    reservations.map((reservation) =>
      policies.finishAdminLogin([reservation], true),
    ),
  );
  assert.equal(
    (await policies.reserveAdminLogin("admin@example.com", "192.0.2.30")).allowed,
    false,
  );
});

function withNodeEnv<T>(nodeEnv: string, callback: () => T): T {
  const previousNodeEnv = process.env.NODE_ENV;
  Object.defineProperty(process.env, "NODE_ENV", {
    configurable: true,
    enumerable: true,
    value: nodeEnv,
    writable: true,
  });

  try {
    return callback();
  } finally {
    if (previousNodeEnv === undefined) {
      Reflect.deleteProperty(process.env, "NODE_ENV");
    } else {
      Object.defineProperty(process.env, "NODE_ENV", {
        configurable: true,
        enumerable: true,
        value: previousNodeEnv,
        writable: true,
      });
    }
  }
}

function withCmsTestMode<T>(enabled: boolean, callback: () => T): T {
  const previousCmsTestMode = process.env.CMS_TEST_MODE;
  const previousPublicCmsTestMode = process.env.NEXT_PUBLIC_CMS_TEST_MODE;

  if (enabled) {
    process.env.CMS_TEST_MODE = "1";
    process.env.NEXT_PUBLIC_CMS_TEST_MODE = "1";
  } else {
    Reflect.deleteProperty(process.env, "CMS_TEST_MODE");
    Reflect.deleteProperty(process.env, "NEXT_PUBLIC_CMS_TEST_MODE");
  }

  try {
    return callback();
  } finally {
    if (previousCmsTestMode === undefined) {
      Reflect.deleteProperty(process.env, "CMS_TEST_MODE");
    } else {
      process.env.CMS_TEST_MODE = previousCmsTestMode;
    }
    if (previousPublicCmsTestMode === undefined) {
      Reflect.deleteProperty(process.env, "NEXT_PUBLIC_CMS_TEST_MODE");
    } else {
      process.env.NEXT_PUBLIC_CMS_TEST_MODE = previousPublicCmsTestMode;
    }
  }
}

test("development falls back to loopback only when x-real-ip is absent", () => {
  withCmsTestMode(false, () =>
    withNodeEnv("development", () => {
      assert.equal(getTrustedClientIp(new Headers()), "127.0.0.1");
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "192.0.2.1" })),
        "192.0.2.1",
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "not-an-ip" })),
        null,
      );
    }),
  );
});

test("production does not fall back when x-real-ip is absent", () => {
  withCmsTestMode(false, () =>
    withNodeEnv("production", () => {
      assert.equal(getTrustedClientIp(new Headers()), null);
      assert.equal(
        getTrustedClientIp(new Headers({ "x-forwarded-for": "192.0.2.1" })),
        null,
      );
    }),
  );
});

test("CMS-Test development pins trusted IP to loopback and rejects spoofed IPs", () => {
  withCmsTestMode(true, () =>
    withNodeEnv("development", () => {
      assert.equal(getTrustedClientIp(new Headers()), "127.0.0.1");
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "127.0.0.1" })),
        "127.0.0.1",
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "::1" })),
        "127.0.0.1",
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "192.0.2.1" })),
        null,
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "not-an-ip" })),
        null,
      );
    }),
  );
});

test("CMS-Test IP handling does not alter production behavior", () => {
  withCmsTestMode(true, () =>
    withNodeEnv("production", () => {
      assert.equal(getTrustedClientIp(new Headers()), null);
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "192.0.2.1" })),
        "192.0.2.1",
      );
    }),
  );
});

test("trusted client IP rejects malformed real IPs", () => {
  withCmsTestMode(false, () =>
    withNodeEnv("development", () => {
      assert.equal(
        getTrustedClientIp(
          new Headers({
            "x-real-ip": "192.0.2.1, 198.51.100.2",
            "x-forwarded-for": "203.0.113.4",
          }),
        ),
        null,
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "not-an-ip" })),
        null,
      );
      assert.equal(
        getTrustedClientIp(new Headers({ "x-real-ip": "2001:DB8::1" })),
        "2001:db8::1",
      );
    }),
  );
});

test("HMAC identifiers are scoped, non-reversible, and require a strong secret", () => {
  const emailKey = hashRateLimitIdentifier("admin-login-email", "admin@example.com", SECRET);
  const ipKey = hashRateLimitIdentifier("admin-login-ip", "admin@example.com", SECRET);

  assert.match(emailKey, /^[a-f0-9]{64}$/);
  assert.notEqual(emailKey, ipKey);
  assert.equal(emailKey.includes("admin@example.com"), false);
  assert.throws(
    () => hashRateLimitIdentifier("contact-ip", "192.0.2.1", "short"),
    /at least 32 bytes/,
  );
});

test("rate-limit policy fails closed when the shared store fails", async () => {
  const failingStore: RateLimitStore = {
    async reserveLogin() {
      throw new Error("database unavailable");
    },
    async finishLogin() {
      throw new Error("database unavailable");
    },
    async consume() {
      throw new Error("database unavailable");
    },
  };
  const policies = createRateLimitPolicies(failingStore, SECRET);

  await assert.rejects(
    policies.reserveAdminLogin("admin@example.com", "192.0.2.40"),
    /database unavailable/,
  );
  await assert.rejects(
    policies.consumeContactRequest("192.0.2.40"),
    /database unavailable/,
  );
});
