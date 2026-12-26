import { isSuperAdminRole } from "@/lib/admin/role-catalog";
import { ADMIN_PRESENCE_ONLINE_WINDOW_MS } from "@/lib/admin/presence-constants";

export {
  ADMIN_PRESENCE_HEARTBEAT_INTERVAL_MS,
  ADMIN_PRESENCE_ONLINE_WINDOW_MS,
} from "@/lib/admin/presence-constants";

export type AdminPresenceState = {
  isOnline: boolean;
  lastActiveAt: string | null;
};

export function canViewAdminPresence(
  roleCodes: readonly string[] | undefined,
): boolean {
  return isSuperAdminRole(roleCodes);
}

export function getAdminPresenceState(
  accountStatus: string,
  activeSessionCount: number,
  lastActiveAt: Date | null,
  now: Date,
): AdminPresenceState {
  const ageMs = lastActiveAt ? now.getTime() - lastActiveAt.getTime() : null;
  return {
    isOnline:
      accountStatus === "active" &&
      activeSessionCount > 0 &&
      ageMs !== null &&
      ageMs >= 0 &&
      ageMs <= ADMIN_PRESENCE_ONLINE_WINDOW_MS,
    lastActiveAt: lastActiveAt?.toISOString() ?? null,
  };
}
