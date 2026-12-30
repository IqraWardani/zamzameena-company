import { createHash, randomBytes } from "node:crypto";
import { getAdminSession } from "@/lib/admin/authorization";
import {
  ADMIN_PRESENCE_ONLINE_WINDOW_MS,
  canViewAdminPresence,
  getAdminPresenceState,
} from "@/lib/admin/presence-policy";
import { cmsPrisma } from "@/lib/db/cms";

const SESSION_ID_PATTERN = /^[a-f0-9]{64}$/;
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

type PresenceAction =
  | { action: "start" }
  | { action: "heartbeat" | "end"; sessionId: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsePresenceAction(value: unknown): PresenceAction | null {
  if (!isRecord(value)) return null;
  if (value.action === "start") return { action: "start" };
  if (
    (value.action === "heartbeat" || value.action === "end") &&
    typeof value.sessionId === "string" &&
    SESSION_ID_PATTERN.test(value.sessionId)
  ) {
    return { action: value.action, sessionId: value.sessionId };
  }
  return null;
}

function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin === new URL(request.url).origin;
}

function hashSessionId(sessionId: string): string {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

export async function GET(): Promise<Response> {
  const session = await getAdminSession();
  if (!session) {
    return Response.json({ error: "Unauthenticated." }, {
      status: 401,
      headers: NO_STORE_HEADERS,
    });
  }
  if (!canViewAdminPresence(session.roleCodes)) {
    return Response.json({ error: "Forbidden." }, {
      status: 403,
      headers: NO_STORE_HEADERS,
    });
  }

  const now = new Date();
  const cutoff = new Date(now.getTime() - ADMIN_PRESENCE_ONLINE_WINDOW_MS);
  const users = await cmsPrisma.adminUser.findMany({
    select: {
      id: true,
      status: true,
      lastActiveAt: true,
      presenceSessions: {
        where: {
          expiresAt: { gt: now },
          lastHeartbeatAt: { gte: cutoff, lte: now },
        },
        select: { sessionHash: true },
        take: 1,
      },
    },
  });

  return Response.json({
    statuses: users.map((user) => ({
      adminUserId: user.id,
      ...getAdminPresenceState(
        user.status,
        user.presenceSessions.length,
        user.lastActiveAt,
        now,
      ),
    })),
  }, { headers: NO_STORE_HEADERS });
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return Response.json({ error: "Forbidden." }, {
      status: 403,
      headers: NO_STORE_HEADERS,
    });
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > 1024) {
    return Response.json({ error: "Request body is too large." }, {
      status: 413,
      headers: NO_STORE_HEADERS,
    });
  }

  const session = await getAdminSession();
  if (!session) {
    return Response.json({ error: "Unauthenticated." }, {
      status: 401,
      headers: NO_STORE_HEADERS,
    });
  }

  let action: PresenceAction | null = null;
  try {
    action = parsePresenceAction(await request.json());
  } catch {
    action = null;
  }
  if (!action) {
    return Response.json({ error: "Invalid presence request." }, {
      status: 400,
      headers: NO_STORE_HEADERS,
    });
  }

  const parsedAction = action;
  const presenceSessionId =
    parsedAction.action === "start"
      ? randomBytes(32).toString("hex")
      : parsedAction.sessionId;
  const hashedSessionId = hashSessionId(presenceSessionId);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + ADMIN_PRESENCE_ONLINE_WINDOW_MS,
  );

  try {
    const outcome = await cmsPrisma.$transaction(async (transaction) => {
      const activeAdmin = await transaction.adminUser.findFirst({
        where: { id: session.id, status: "active" },
        select: { id: true },
      });
      if (!activeAdmin) return "inactive" as const;

      if (parsedAction.action === "start") {
        await transaction.adminPresenceSession.create({
          data: {
            adminUserId: session.id,
            sessionHash: hashedSessionId,
            lastHeartbeatAt: now,
            expiresAt,
          },
        });
      } else if (parsedAction.action === "heartbeat") {
        const updated = await transaction.adminPresenceSession.updateMany({
          where: {
            adminUserId: session.id,
            sessionHash: hashedSessionId,
          },
          data: { lastHeartbeatAt: now, expiresAt },
        });
        if (updated.count === 0) return "missing" as const;
      } else {
        await transaction.adminPresenceSession.deleteMany({
          where: {
            adminUserId: session.id,
            sessionHash: hashedSessionId,
          },
        });
      }

      if (parsedAction.action !== "end") {
        await transaction.adminUser.update({
          where: { id: session.id },
          data: { lastActiveAt: now },
        });
      }
      await transaction.adminPresenceSession.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      return "ok" as const;
    });

    if (outcome === "inactive") {
      return Response.json({ error: "Unauthenticated." }, {
        status: 401,
        headers: NO_STORE_HEADERS,
      });
    }
    if (outcome === "missing") {
      return Response.json({ error: "Presence session not found." }, {
        status: 404,
        headers: NO_STORE_HEADERS,
      });
    }
    return Response.json(
      parsedAction.action === "start"
        ? { sessionId: presenceSessionId }
        : { ok: true },
      { headers: NO_STORE_HEADERS },
    );
  } catch {
    console.error("Admin presence update failed.");
    return Response.json({ error: "Presence update failed." }, {
      status: 500,
      headers: NO_STORE_HEADERS,
    });
  }
}
