export type AdminAccessRevocationBlockReason =
  | "self"
  | "super_admin"
  | "last_super_admin";

export type AdminEditStatusBlockReason =
  | AdminAccessRevocationBlockReason
  | "requires_revocation_flow";

export function canSubmitAdminAccessRevocation(input: {
  confirmed: boolean;
  pending: boolean;
  complete: boolean;
}): boolean {
  return input.confirmed && !input.pending && !input.complete;
}

export function getAdminEditStatusBlockReason(input: {
  actorAdminUserId: string;
  targetAdminUserId: string;
  targetRoleCodes: readonly string[];
  currentStatus: string;
  requestedStatus: string;
  activeSuperAdminCount: number;
}): AdminEditStatusBlockReason | null {
  if (input.currentStatus !== "active" || input.requestedStatus === "active") {
    return null;
  }

  return getAdminAccessRevocationBlockReason(input) ??
    "requires_revocation_flow";
}

export function getAdminAccessRevocationBlockReason(input: {
  actorAdminUserId: string;
  targetAdminUserId: string;
  targetRoleCodes: readonly string[];
  activeSuperAdminCount: number;
}): AdminAccessRevocationBlockReason | null {
  if (input.actorAdminUserId === input.targetAdminUserId) return "self";

  if (input.targetRoleCodes.includes("super_admin")) {
    if (input.activeSuperAdminCount <= 1) return "last_super_admin";
    return "super_admin";
  }

  return null;
}
