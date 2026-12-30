import assert from "node:assert/strict";
import test from "node:test";
import { assertDeploymentReadiness } from "../scripts/deployment-readiness.mjs";

function makeResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => body,
  };
}

test("checks CMS and Event readiness through their separate endpoints", async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    requests.push(url.pathname);
    const domain = url.pathname.endsWith("/cms") ? "cms" : "event";
    return makeResponse(200, { domain, status: "ready" });
  };

  await assertDeploymentReadiness("cms", {
    fetchImpl,
    origin: "http://candidate:3000",
  });
  await assertDeploymentReadiness("event", {
    fetchImpl,
    origin: "http://candidate:3000",
  });

  assert.deepEqual(requests, ["/api/health/cms", "/api/health/event"]);
});

test("candidate readiness probes CMS and Event separately and checks combined identity", async () => {
  const requests = [];
  await assertDeploymentReadiness("all", {
    fetchImpl: async (url) => {
      requests.push(url.pathname);
      if (url.pathname === "/api/health/cms") {
        return makeResponse(200, { domain: "cms", status: "ready" });
      }
      if (url.pathname === "/api/health/event") {
        return makeResponse(200, { domain: "event", status: "ready" });
      }
      return makeResponse(200, {
        status: "ready",
        databases: { cms: "ready", event: "ready" },
      });
    },
    origin: "http://candidate:3000",
  });
  assert.deepEqual(requests.sort(), [
    "/api/health/cms",
    "/api/health/event",
    "/api/health/ready",
  ]);
});

test("fails the separate domain probe when its database is not ready", async () => {
  await assert.rejects(
    assertDeploymentReadiness("event", {
      fetchImpl: async () =>
        makeResponse(503, { domain: "event", status: "unavailable" }),
      origin: "http://candidate:3000",
    }),
    /EVENT database readiness failed/,
  );
});

test("combined readiness rejects identical database targets", async () => {
  await assert.rejects(
    assertDeploymentReadiness("combined", {
      fetchImpl: async () =>
        makeResponse(503, {
          status: "degraded",
          databases: { cms: "same_target", event: "same_target" },
        }),
      origin: "http://candidate:3000",
    }),
    /Combined database readiness failed/,
  );
});

test("rollback compatibility accepts a previous split image with both databases ready", async () => {
  const requests = [];
  await assertDeploymentReadiness("rollback", {
    fetchImpl: async (url) => {
      requests.push(url.pathname);
      return makeResponse(200, {
        status: "ready",
        databases: { cms: "ready", event: "ready" },
      });
    },
    origin: "http://rollback:3001",
  });
  assert.deepEqual(requests, ["/api/health/ready"]);
});

test("rollback compatibility uses the legacy configured-database check when split readiness is absent", async () => {
  const requests = [];
  await assertDeploymentReadiness("rollback", {
    fetchImpl: async (url) => {
      requests.push(url.pathname);
      if (url.pathname === "/api/health/ready") {
        return makeResponse(404, {});
      }
      return makeResponse(200, { status: "ok", database: "configured" });
    },
    origin: "http://rollback:3001",
  });
  assert.deepEqual(requests, ["/api/health/ready", "/api/health"]);
});

test("rollback compatibility rejects a legacy image without its database config contract", async () => {
  await assert.rejects(
    assertDeploymentReadiness("rollback", {
      fetchImpl: async (url) =>
        url.pathname === "/api/health/ready"
          ? makeResponse(404, {})
          : makeResponse(200, { status: "alive" }),
      origin: "http://rollback:3001",
    }),
    /legacy runtime configuration is incompatible/,
  );
});
