"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cmsPrisma as prisma } from "@/lib/db/cms";
import { logAdminAudit } from "@/lib/admin/audit";
import {
  adminSessionCookie,
  createAdminSessionToken,
  readAdminSessionToken,
} from "@/lib/admin/session";
import {
  ADMIN_SESSION_REVOCATION_ACTION,
  getAdminSessionRevocationRevision,
} from "@/lib/admin/session-revocation";
import { getTrustedClientIp } from "@/lib/rate-limit/identifiers";
import { getRateLimitPolicies } from "@/lib/rate-limit/service";
import type {
  LoginReservationResult,
  RateLimitReservation,
} from "@/lib/rate-limit/types";
import { createSupabaseServerClient } from "@/lib/supabase/server-client";

export type LoginFormState = {
  error?: string;
};

const GENERIC_LOGIN_ERROR = "Sign-in failed. Check your credentials or try again later.";

async function finishLoginRateLimitReservation(
  policies: ReturnType<typeof getRateLimitPolicies>,
  reservations: readonly RateLimitReservation[],
  failed: boolean,
): Promise<boolean> {
  try {
    await policies.finishAdminLogin(reservations, failed);
    return true;
  } catch {
    console.error("Admin login rate-limit state could not be updated.");
    return false;
  }
}

export async function login(
  _previousState: LoginFormState,
  formData: FormData,
): Promise<LoginFormState> {
  const rawEmail = formData.get("email");
  const password = formData.get("password");
  if (
    typeof rawEmail !== "string" ||
    typeof password !== "string" ||
    rawEmail.length > 320 ||
    password.length === 0 ||
    password.length > 256
  ) {
    return { error: GENERIC_LOGIN_ERROR };
  }

  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: GENERIC_LOGIN_ERROR };
  }

  const requestHeaders = await headers();
  const clientIp = getTrustedClientIp(requestHeaders);
  if (!clientIp) {
    console.error("Admin login was rejected because trusted proxy IP is unavailable.");
    return { error: GENERIC_LOGIN_ERROR };
  }

  let rateLimitPolicies: ReturnType<typeof getRateLimitPolicies>;
  let reservationResult: LoginReservationResult;
  try {
    rateLimitPolicies = getRateLimitPolicies();
    reservationResult = await rateLimitPolicies.reserveAdminLogin(email, clientIp);
  } catch {
    console.error("Admin login rate limiting is unavailable.");
    return { error: GENERIC_LOGIN_ERROR };
  }

  if (!reservationResult.allowed) {
    if (reservationResult.shouldAudit) {
      await logAdminAudit({
        action: "login_rate_limited",
        entityType: "admin_user",
        metadata: { reason: "rate_limit" },
      });
    }
    return { error: GENERIC_LOGIN_ERROR };
  }
  const { reservations } = reservationResult;

  let authenticatedUser: { id: string; email: string };
  try {
    const { data, error } = await createSupabaseServerClient().auth.signInWithPassword({
      email,
      password,
    });
    if (error) {
      const authenticationFailed = [400, 401, 403].includes(error.status ?? 0);
      const finalized = await finishLoginRateLimitReservation(
        rateLimitPolicies,
        reservations,
        authenticationFailed,
      );
      if (!authenticationFailed) {
        console.error("Supabase Auth could not process an admin sign-in request.");
        return { error: "Sign-in is temporarily unavailable. Please try again later." };
      }
      if (!finalized) return { error: GENERIC_LOGIN_ERROR };
      await logAdminAudit({
        action: "login_failed",
        entityType: "admin_user",
        metadata: { reason: "invalid_credentials" },
      });
      return { error: GENERIC_LOGIN_ERROR };
    }
    if (!data.user?.id || !data.user.email) {
      await finishLoginRateLimitReservation(
        rateLimitPolicies,
        reservations,
        false,
      );
      console.error("Supabase Auth returned an admin identity without an email.");
      return { error: GENERIC_LOGIN_ERROR };
    }
    if (
      !(await finishLoginRateLimitReservation(
        rateLimitPolicies,
        reservations,
        false,
      ))
    ) {
      return { error: GENERIC_LOGIN_ERROR };
    }
    authenticatedUser = {
      id: data.user.id,
      email: data.user.email.trim().toLowerCase(),
    };
  } catch (error) {
    await finishLoginRateLimitReservation(
      rateLimitPolicies,
      reservations,
      false,
    );
    console.error(
      "Supabase Auth admin sign-in failed.",
      error instanceof Error ? error.message : "Unknown error",
    );
    return { error: "Sign-in is temporarily unavailable. Please try again later." };
  }

  const adminUserSelect = {
    id: true,
    email: true,
    authUserId: true,
    status: true,
    userRoles: { select: { role: { select: { code: true } } } },
  } as const;
  let adminUser = await prisma.adminUser.findUnique({
    where: { authUserId: authenticatedUser.id },
    select: adminUserSelect,
  });
  let needsAuthIdentityLink = false;
  if (!adminUser) {
    const emailCandidates = await prisma.adminUser.findMany({
      where: {
        email: authenticatedUser.email,
        authUserId: null,
      },
      select: adminUserSelect,
      take: 2,
    });
    if (emailCandidates.length === 1) {
      adminUser = emailCandidates[0];
      needsAuthIdentityLink = true;
    }
  }

  if (
    !adminUser ||
    adminUser.status !== "active" ||
    adminUser.userRoles.length === 0 ||
    adminUser.email.trim().toLowerCase() !== authenticatedUser.email
  ) {
    await logAdminAudit({
      action: "login_failed",
      entityType: "admin_user",
      entityId: adminUser?.id,
      metadata: { reason: "invalid_credentials" },
    });
    return { error: GENERIC_LOGIN_ERROR };
  }

  await prisma.$transaction(async (transaction) => {
    const updated = await transaction.adminUser.updateMany({
      where: {
        id: adminUser.id,
        status: "active",
        authUserId: needsAuthIdentityLink ? null : authenticatedUser.id,
      },
      data: {
        lastLoginAt: new Date(),
        ...(needsAuthIdentityLink ? { authUserId: authenticatedUser.id } : {}),
      },
    });
    if (updated.count !== 1) {
      throw new Error("Admin account status changed during login.");
    }

    await transaction.auditLog.create({
      data: {
        actorAdminUserId: adminUser.id,
        action: "login_succeeded",
        entityType: "admin_user",
        entityId: adminUser.id,
        metadata: {},
      },
    });
    if (needsAuthIdentityLink) {
      await transaction.auditLog.create({
        data: {
          actorAdminUserId: adminUser.id,
          action: "supabase_auth_identity_linked",
          entityType: "admin_user",
          entityId: adminUser.id,
          metadata: { provider: "supabase_auth" },
        },
      });
    }
  });

  const sessionRevision =
    await getAdminSessionRevocationRevision(adminUser.id);
  const token = await createAdminSessionToken(adminUser.id, sessionRevision);
  const cookieStore = await cookies();
  cookieStore.set(adminSessionCookie.name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.legacyPath,
    maxAge: 0,
  });
  cookieStore.set(adminSessionCookie.name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.path,
    maxAge: adminSessionCookie.durationSeconds,
  });
  redirect("/admin/portal");
}

export async function logout(): Promise<never> {
  const cookieStore = await cookies();
  const token = cookieStore.get(adminSessionCookie.name)?.value;
  cookieStore.set(adminSessionCookie.name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.legacyPath,
    maxAge: 0,
  });
  cookieStore.set(adminSessionCookie.name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.path,
    maxAge: 0,
  });

  const claims = token ? await readAdminSessionToken(token) : null;
  await logAdminAudit({
    action: "logout",
    entityType: "admin_user",
    actorAdminUserId: claims?.adminUserId,
    entityId: claims?.adminUserId,
    metadata: {},
  });

  redirect("/admin/login");
}

export async function revokeAdminSessionsForPasswordReset(
  accessToken: string,
): Promise<void> {
  if (typeof accessToken !== "string" || accessToken.length > 8192) {
    throw new Error("The password recovery identity could not be verified.");
  }

  const { data, error } = await createSupabaseServerClient().auth.getUser(
    accessToken,
  );
  if (error || !data.user?.id) {
    throw new Error("The password recovery identity could not be verified.");
  }

  const adminUser = await prisma.adminUser.findUnique({
    where: { authUserId: data.user.id },
    select: { id: true },
  });
  if (adminUser) {
    await prisma.auditLog.create({
      data: {
        actorAdminUserId: adminUser.id,
        action: ADMIN_SESSION_REVOCATION_ACTION,
        entityType: "admin_user",
        entityId: adminUser.id,
        metadata: { source: "password_recovery" },
      },
    });
  }

  const cookieStore = await cookies();
  cookieStore.set(adminSessionCookie.name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.legacyPath,
    maxAge: 0,
  });
  cookieStore.set(adminSessionCookie.name, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: adminSessionCookie.path,
    maxAge: 0,
  });
}
