import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DOMAIN_PATHS = {
  cms: "/api/health/cms",
  event: "/api/health/event",
};

function getDefaultOrigin() {
  const port = Number(process.env.PORT ?? "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("Readiness port is invalid.");
  }
  return `http://127.0.0.1:${port}`;
}

async function request(path, fetchImpl, origin) {
  try {
    return await fetchImpl(new URL(path, origin), {
      signal: AbortSignal.timeout(3_000),
    });
  } catch {
    throw new Error("Application readiness endpoint could not be reached.");
  }
}

async function responseBody(response) {
  try {
    const body = await response.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Expected an object.");
    }
    return body;
  } catch {
    throw new Error("Application readiness endpoint returned invalid JSON.");
  }
}

export async function assertDeploymentReadiness(
  target,
  { fetchImpl = fetch, origin = getDefaultOrigin() } = {},
) {
  if (target === "all") {
    const results = await Promise.allSettled(
      ["cms", "event", "combined"].map((check) =>
        assertDeploymentReadiness(check, { fetchImpl, origin }),
      ),
    );
    if (results.some((result) => result.status === "rejected")) {
      throw new Error("One or more CMS/Event readiness checks failed.");
    }
    return;
  }

  if (target === "cms" || target === "event") {
    const response = await request(DOMAIN_PATHS[target], fetchImpl, origin);
    const body = await responseBody(response);
    if (!response.ok || body.domain !== target || body.status !== "ready") {
      throw new Error(`${target.toUpperCase()} database readiness failed.`);
    }
    return;
  }

  if (target === "combined") {
    const response = await request("/api/health/ready", fetchImpl, origin);
    const body = await responseBody(response);
    if (
      !response.ok ||
      body.status !== "ready" ||
      body.databases?.cms !== "ready" ||
      body.databases?.event !== "ready"
    ) {
      throw new Error("Combined database readiness failed.");
    }
    return;
  }

  if (target === "rollback") {
    const combinedResponse = await request(
      "/api/health/ready",
      fetchImpl,
      origin,
    );
    if (combinedResponse.status !== 404) {
      const body = await responseBody(combinedResponse);
      if (
        !combinedResponse.ok ||
        body.status !== "ready" ||
        body.databases?.cms !== "ready" ||
        body.databases?.event !== "ready"
      ) {
        throw new Error("Previous image database readiness failed.");
      }
      return;
    }

    const legacyResponse = await request("/api/health", fetchImpl, origin);
    const body = await responseBody(legacyResponse);
    if (
      !legacyResponse.ok ||
      body.status !== "ok" ||
      body.database !== "configured"
    ) {
      throw new Error("Previous image legacy runtime configuration is incompatible.");
    }
    return;
  }

  throw new Error("Choose cms, event, combined, all, or rollback readiness.");
}

async function main() {
  const target = process.argv[2];
  if (process.argv.length !== 3) {
    throw new Error("Choose cms, event, combined, all, or rollback readiness.");
  }
  await assertDeploymentReadiness(target);
  console.log(`${target} readiness verified.`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Application readiness failed.",
    );
    process.exitCode = 1;
  });
}
