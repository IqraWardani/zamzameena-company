import { SALES_POSITION_LABELS, type SalesPosition } from "@/lib/sales/labels";

export type SalesPositionRule = {
  allowedSupervisor: SalesPosition | null;
  supervisorRequired: boolean;
  maxActivePerEvent: number;
  maxReportsPerSupervisor: number | null;
  referralPrefix: string;
};

export const SALES_POSITION_TARGETS: Record<SalesPosition, number> = {
  director: 1,
  arm: 5,
  marketing: 5,
  branch_manager: 25,
  sales: 50,
};

export const TOTAL_SALES_TARGET = Object.values(SALES_POSITION_TARGETS).reduce(
  (sum, target) => sum + target,
  0,
);

export const SALES_POSITION_RULES: Record<SalesPosition, SalesPositionRule> = {
  director: {
    allowedSupervisor: null,
    supervisorRequired: false,
    maxActivePerEvent: SALES_POSITION_TARGETS.director,
    maxReportsPerSupervisor: null,
    referralPrefix: "DIR",
  },
  arm: {
    allowedSupervisor: "director",
    supervisorRequired: false,
    maxActivePerEvent: SALES_POSITION_TARGETS.arm,
    maxReportsPerSupervisor: null,
    referralPrefix: "ARM",
  },
  marketing: {
    allowedSupervisor: null,
    supervisorRequired: false,
    maxActivePerEvent: SALES_POSITION_TARGETS.marketing,
    maxReportsPerSupervisor: null,
    referralPrefix: "MKT",
  },
  branch_manager: {
    allowedSupervisor: "arm",
    supervisorRequired: true,
    maxActivePerEvent: SALES_POSITION_TARGETS.branch_manager,
    maxReportsPerSupervisor: 5,
    referralPrefix: "KCB",
  },
  sales: {
    allowedSupervisor: "branch_manager",
    supervisorRequired: true,
    maxActivePerEvent: SALES_POSITION_TARGETS.sales,
    maxReportsPerSupervisor: 2,
    referralPrefix: "SLS",
  },
};

export function isSalesPosition(value: unknown): value is SalesPosition {
  return typeof value === "string" && Object.hasOwn(SALES_POSITION_LABELS, value);
}

export function getAllowedSupervisorPosition(
  position: SalesPosition,
): SalesPosition | null {
  return SALES_POSITION_RULES[position].allowedSupervisor;
}

export function isSupervisorRequired(position: SalesPosition): boolean {
  return SALES_POSITION_RULES[position].supervisorRequired;
}

export function getMaxReportsPerSupervisor(position: SalesPosition): number | null {
  return SALES_POSITION_RULES[position].maxReportsPerSupervisor;
}

export function getMaxActiveMembersForPosition(position: SalesPosition): number {
  return SALES_POSITION_RULES[position].maxActivePerEvent;
}

export type SalesPlacementCheckInput = {
  eventId: string;
  position: SalesPosition;
  status: "active" | "inactive";
  supervisor: {
    id: string;
    eventId: string;
    position: SalesPosition;
    status: "active" | "inactive";
  } | null;
  supervisorMemberId: string | null;
  activeCountForPosition: number;
  activeDirectReportsForSupervisor: number;
};

export type SalesPlacementCheckResult =
  | { valid: true }
  | { valid: false; error: string };

/**
 * Validates organizational hierarchy, event scoping, and active headcount caps
 * for a sales member placement or reactivation.
 */
export function checkSalesMemberPlacement(
  input: SalesPlacementCheckInput,
): SalesPlacementCheckResult {
  const rule = SALES_POSITION_RULES[input.position];

  if (rule.allowedSupervisor === null) {
    if (input.supervisorMemberId !== null) {
      return {
        valid: false,
        error:
          input.position === "marketing"
            ? "Marketing adalah jabatan independen dan tidak boleh memiliki atasan."
            : "Direktur Pemasaran tidak memiliki atasan pada struktur penjualan.",
      };
    }
  } else if (rule.supervisorRequired && !input.supervisorMemberId) {
    return {
      valid: false,
      error: `Pilih atasan aktif (${SALES_POSITION_LABELS[rule.allowedSupervisor]}) sesuai hierarki.`,
    };
  }

  if (input.supervisorMemberId !== null) {
    if (
      !input.supervisor ||
      input.supervisor.eventId !== input.eventId ||
      input.supervisor.position !== rule.allowedSupervisor
    ) {
      return {
        valid: false,
        error:
          input.supervisor?.position === "marketing"
            ? "Marketing tidak dapat dijadikan atasan jabatan lain."
            : "Pilih atasan aktif dari event yang sama dengan jabatan yang sesuai.",
      };
    }

    if (input.status === "active" && input.supervisor.status !== "active") {
      return {
        valid: false,
        error: "Atasan langsung harus berstatus aktif.",
      };
    }
  }

  if (input.status === "active") {
    if (input.activeCountForPosition >= rule.maxActivePerEvent) {
      return {
        valid: false,
        error: `Maksimal ${rule.maxActivePerEvent} ${SALES_POSITION_LABELS[input.position]} aktif per event telah tercapai.`,
      };
    }

    if (
      rule.maxReportsPerSupervisor !== null &&
      input.supervisorMemberId !== null &&
      input.activeDirectReportsForSupervisor >= rule.maxReportsPerSupervisor
    ) {
      return {
        valid: false,
        error: `Atasan yang dipilih sudah mencapai batas maksimal ${rule.maxReportsPerSupervisor} ${SALES_POSITION_LABELS[input.position]} aktif.`,
      };
    }
  }

  return { valid: true };
}
