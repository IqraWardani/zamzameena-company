import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Prisma } from "@prisma/client";
import {
  getActiveSalesActivityWhere,
  isActiveSalesTransaction,
} from "../lib/sales/activity-filters";
import {
  buildAttributionCommissionAdjustments,
  calculateSalesCommission,
} from "../lib/sales/commission-calculation";
import { selectSalesTrend } from "../lib/sales/chart-data";
import { formatSalesMemberCode } from "../lib/sales/member-code";
import {
  checkSalesMemberPlacement,
  SALES_POSITION_TARGETS,
  TOTAL_SALES_TARGET,
} from "../lib/sales/hierarchy";
import { calculateSalesTargetAchievement } from "../lib/sales/target-achievement";
import { validateSalesMember } from "../lib/sales/validation";
import {
  ADMIN_SALES_PERSON_SEARCH_MIN_LENGTH,
  ADMIN_SALES_PERSON_SEARCH_LIMIT,
  formatAdminSalesPersonSearchResults,
  normalizeAdminSalesPersonSearch,
} from "../lib/sales/admin-person-search";

function memberForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    position: "sales",
    fullName: "Ada Lovelace",
    phone: "+62 812-3456-7890",
    email: "ada@example.com",
    region: "Makassar",
    supervisorMemberId: "00000000-0000-4000-8000-000000000001",
    joinedAt: "2026-11-20",
    quotaAmount: "50",
    ...overrides,
  })) {
    form.set(key, value);
  }
  return form;
}

test("sales member form validates required data and supervisor hierarchy inputs", () => {
  const valid = validateSalesMember(memberForm());
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal("memberCode" in valid.data, false);
    assert.equal(valid.data.quotaAmount, "50");
  }

  const manualCode = validateSalesMember(memberForm({ memberCode: "MANUAL-001" }));
  assert.equal(manualCode.success, true);
  if (manualCode.success) assert.equal("memberCode" in manualCode.data, false);

  const invalidSupervisor = validateSalesMember(
    memberForm({ position: "arm", supervisorMemberId: "a-parent" }),
  );
  assert.equal(invalidSupervisor.success, false);
  if (!invalidSupervisor.success) {
    assert.ok(invalidSupervisor.fieldErrors.supervisorMemberId);
  }

  const missingName = validateSalesMember(memberForm({ fullName: "" }));
  assert.equal(missingName.success, false);
  if (!missingName.success) assert.ok(missingName.fieldErrors.fullName);

});

test("sales member quota accepts whole nonnegative ticket counts only", () => {
  for (const quotaAmount of ["0", "50"]) {
    assert.equal(validateSalesMember(memberForm({ quotaAmount })).success, true);
  }
  for (const quotaAmount of ["", "-1", "1.5", "1e3"]) {
    const result = validateSalesMember(memberForm({ quotaAmount }));
    assert.equal(result.success, false);
    if (!result.success) assert.ok(result.fieldErrors.quotaAmount);
  }
});

test("member codes use the role prefix and continue numbering without truncation", () => {
  assert.deepEqual(
    [
      formatSalesMemberCode("director", "1"),
      formatSalesMemberCode("arm", "1"),
      formatSalesMemberCode("branch_manager", "1"),
      formatSalesMemberCode("sales", "1"),
    ],
    ["DIR-001", "ARM-001", "KCB-001", "SLS-001"],
  );
  assert.equal(formatSalesMemberCode("sales", "2"), "SLS-002");
  assert.equal(formatSalesMemberCode("sales", "1000"), "SLS-1000");
  assert.throws(() => formatSalesMemberCode("sales", "0"), RangeError);

  const issuedCodes = [
    formatSalesMemberCode("director", "1"),
    formatSalesMemberCode("director", "2"),
    formatSalesMemberCode("arm", "1"),
    formatSalesMemberCode("arm", "2"),
    formatSalesMemberCode("marketing", "1"),
    formatSalesMemberCode("marketing", "2"),
    formatSalesMemberCode("branch_manager", "1"),
    formatSalesMemberCode("branch_manager", "2"),
    formatSalesMemberCode("sales", "1"),
    formatSalesMemberCode("sales", "2"),
  ];
  assert.equal(formatSalesMemberCode("marketing", "1"), "MKT-001");
  assert.equal(new Set(issuedCodes).size, issuedCodes.length);
});

test("a registered global identity can be selected without submitting its editable fields", () => {
  const valid = validateSalesMember(memberForm({
    personId: "00000000-0000-4000-8000-000000000002",
    fullName: "",
    memberCode: "",
    phone: "",
  }));
  assert.equal(valid.success, true);
  if (valid.success) assert.equal(valid.data.personId, "00000000-0000-4000-8000-000000000002");
});

test("admin identity search normalizes bounded queries and requires at least two characters", () => {
  assert.equal(normalizeAdminSalesPersonSearch("  ad  "), "ad");
  assert.equal(normalizeAdminSalesPersonSearch(" a "), "a");
  assert.equal(normalizeAdminSalesPersonSearch("x".repeat(81)).length, 80);
  assert.equal(normalizeAdminSalesPersonSearch(null), "");
  assert.equal(ADMIN_SALES_PERSON_SEARCH_MIN_LENGTH, 2);
});

test("admin identity search returns empty, one, or at most ten minimal identity results", () => {
  assert.deepEqual(formatAdminSalesPersonSearchResults([]), []);
  assert.deepEqual(
    formatAdminSalesPersonSearchResults([
      { id: "person-1", fullName: "Ada Lovelace", memberCode: "P-001" },
    ]),
    [{ id: "person-1", fullName: "Ada Lovelace", memberCode: "P-001" }],
  );

  const manyPeople = Array.from({ length: 15 }, (_, index) => ({
    id: `person-${index}`,
    fullName: `Person ${index}`,
    memberCode: `P-${index}`,
    email: `person-${index}@example.test`,
  }));
  const results = formatAdminSalesPersonSearchResults(manyPeople);

  assert.equal(ADMIN_SALES_PERSON_SEARCH_LIMIT, 10);
  assert.equal(results.length, 10);
  assert.deepEqual(Object.keys(results[0] ?? {}).sort(), ["fullName", "id", "memberCode"]);
});

test("commission is 10% of the normal subtotal and is zero for free orders", () => {
  assert.equal(
    calculateSalesCommission(
      new Prisma.Decimal("500000"),
      new Prisma.Decimal("450000"),
    ).toFixed(2),
    "50000.00",
  );
  assert.equal(
    calculateSalesCommission(
      new Prisma.Decimal("500000"),
      new Prisma.Decimal("0"),
    ).toFixed(2),
    "0.00",
  );
  assert.equal(
    calculateSalesCommission(
      new Prisma.Decimal("0"),
      new Prisma.Decimal("0"),
    ).toFixed(2),
    "0.00",
  );
});

test("referral correction transfers net commission between members without changing its total", () => {
  const entries = [
    {
      salesMemberId: "sales-a",
      invoiceId: "invoice-1",
      currency: "IDR",
      amount: new Prisma.Decimal("10000"),
    },
    {
      salesMemberId: "sales-a",
      invoiceId: "invoice-1",
      currency: "IDR",
      amount: new Prisma.Decimal("-2000"),
    },
    {
      salesMemberId: "sales-b",
      invoiceId: "invoice-2",
      currency: "IDR",
      amount: new Prisma.Decimal("5000"),
    },
  ];
  const adjustments = buildAttributionCommissionAdjustments(entries, "sales-b");

  assert.deepEqual(
    adjustments.map(({ salesMemberId, amount }) => [salesMemberId, amount.toFixed(2)]),
    [["sales-a", "-8000.00"], ["sales-b", "8000.00"]],
  );
  const totalBefore = entries.reduce((sum, entry) => sum.add(entry.amount), new Prisma.Decimal(0));
  const totalAfter = adjustments.reduce((sum, entry) => sum.add(entry.amount), totalBefore);
  assert.equal(totalAfter.toFixed(2), totalBefore.toFixed(2));
});

test("sales trend filters follow current member attribution while all-member totals stay constant", () => {
  const before = [
    { date: "2026-11-20", salesMemberId: "sales-a", tickets: 10 },
    { date: "2026-11-20", salesMemberId: "sales-b", tickets: 5 },
  ];
  const after = [
    { date: "2026-11-20", salesMemberId: "sales-a", tickets: 9 },
    { date: "2026-11-20", salesMemberId: "sales-b", tickets: 6 },
  ];

  assert.deepEqual(selectSalesTrend(before, "sales-a"), [{ date: "2026-11-20", tickets: 10 }]);
  assert.deepEqual(selectSalesTrend(after, "sales-a"), [{ date: "2026-11-20", tickets: 9 }]);
  assert.deepEqual(selectSalesTrend(after, "sales-b"), [{ date: "2026-11-20", tickets: 6 }]);
  assert.deepEqual(selectSalesTrend(after, "all"), [{ date: "2026-11-20", tickets: 15 }]);
});

test("sales activity excludes cancelled registrations and void invoices only", () => {
  assert.equal(isActiveSalesTransaction("cancelled", "pending"), false);
  assert.equal(isActiveSalesTransaction("pending_payment", "void"), false);
  assert.equal(isActiveSalesTransaction("pending_payment", "pending"), true);
  assert.equal(isActiveSalesTransaction("confirmed", "paid"), true);
  assert.equal(isActiveSalesTransaction("pending_payment", null), true);
  assert.deepEqual(getActiveSalesActivityWhere("event-1"), {
    eventId: "event-1",
    status: { not: "cancelled" },
    invoices: { none: { status: "void" } },
  });
});

test("sales statistics and activity queries exclude cancelled registrations and void invoices", async () => {
  const source = await readFile(
    new URL("../components/admin/sales-dashboard-sections.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /registration\.status <> 'cancelled'/);
  assert.match(source, /commission_registration\.status <> 'cancelled'/);
  assert.match(
    source,
    /commission\.invoice_id IS NULL\s+OR commission_invoice\.status <> 'void'/,
  );
  assert.match(
    source,
    /registration:\s*\{\s*is:\s*\{\s*eventId: event\.id,\s*status: \{ not: "cancelled" \}/,
  );
  assert.match(source, /where: getActiveSalesActivityWhere\(event\.id\)/);
});

test("event target achievement handles ordinary, over-quota, and unavailable targets", () => {
  assert.deepEqual(calculateSalesTargetAchievement(650, 1000), {
    percentage: 65,
    progressPercent: 65,
    remaining: 350,
  });
  assert.deepEqual(calculateSalesTargetAchievement(1200, 1000), {
    percentage: 120,
    progressPercent: 100,
    remaining: 0,
  });
  assert.deepEqual(calculateSalesTargetAchievement(12, 0), {
    percentage: null,
    progressPercent: 0,
    remaining: 0,
  });
  assert.deepEqual(calculateSalesTargetAchievement(12, null), {
    percentage: null,
    progressPercent: 0,
    remaining: null,
  });
});

test("new sales hierarchy targets sum to 86 personnel across 5 positions", () => {
  assert.deepEqual(SALES_POSITION_TARGETS, {
    director: 1,
    arm: 5,
    marketing: 5,
    branch_manager: 25,
    sales: 50,
  });
  assert.equal(TOTAL_SALES_TARGET, 86);
});

test("ARM can be registered without a Marketing Director or placed under an active Director", () => {
  const eventId = "00000000-0000-4000-8000-000000000010";
  const directorId = "00000000-0000-4000-8000-000000000011";

  const armWithoutDirectorInput = validateSalesMember(
    memberForm({ position: "arm", supervisorMemberId: "" }),
  );
  assert.equal(armWithoutDirectorInput.success, true);

  const armWithoutDirectorPlacement = checkSalesMemberPlacement({
    eventId,
    position: "arm",
    status: "active",
    supervisor: null,
    supervisorMemberId: null,
    activeCountForPosition: 0,
    activeDirectReportsForSupervisor: 0,
  });
  assert.deepEqual(armWithoutDirectorPlacement, { valid: true });

  const armWithDirectorInput = validateSalesMember(
    memberForm({ position: "arm", supervisorMemberId: directorId }),
  );
  assert.equal(armWithDirectorInput.success, true);

  const armWithDirectorPlacement = checkSalesMemberPlacement({
    eventId,
    position: "arm",
    status: "active",
    supervisor: { id: directorId, eventId, position: "director", status: "active" },
    supervisorMemberId: directorId,
    activeCountForPosition: 1,
    activeDirectReportsForSupervisor: 0,
  });
  assert.deepEqual(armWithDirectorPlacement, { valid: true });
});

test("Marketing is independent without a supervisor and cannot supervise other roles", () => {
  const eventId = "00000000-0000-4000-8000-000000000010";
  const marketingId = "00000000-0000-4000-8000-000000000012";
  const armId = "00000000-0000-4000-8000-000000000013";

  const marketingValid = validateSalesMember(
    memberForm({ position: "marketing", supervisorMemberId: "" }),
  );
  assert.equal(marketingValid.success, true);

  const marketingWithSupervisor = validateSalesMember(
    memberForm({ position: "marketing", supervisorMemberId: armId }),
  );
  assert.equal(marketingWithSupervisor.success, false);
  if (!marketingWithSupervisor.success) {
    assert.ok(marketingWithSupervisor.fieldErrors.supervisorMemberId);
  }

  const marketingAsSupervisorForBm = checkSalesMemberPlacement({
    eventId,
    position: "branch_manager",
    status: "active",
    supervisor: { id: marketingId, eventId, position: "marketing", status: "active" },
    supervisorMemberId: marketingId,
    activeCountForPosition: 0,
    activeDirectReportsForSupervisor: 0,
  });
  assert.equal(marketingAsSupervisorForBm.valid, false);

  const marketingAsSupervisorForSales = checkSalesMemberPlacement({
    eventId,
    position: "sales",
    status: "active",
    supervisor: { id: marketingId, eventId, position: "marketing", status: "active" },
    supervisorMemberId: marketingId,
    activeCountForPosition: 0,
    activeDirectReportsForSupervisor: 0,
  });
  assert.equal(marketingAsSupervisorForSales.valid, false);
});

test("Kepala Cabang requires an ARM and Sales requires a Kepala Cabang from the same event", () => {
  const eventId = "00000000-0000-4000-8000-000000000010";
  const otherEventId = "00000000-0000-4000-8000-000000000099";
  const armId = "00000000-0000-4000-8000-000000000013";
  const bmId = "00000000-0000-4000-8000-000000000014";

  assert.equal(
    validateSalesMember(memberForm({ position: "branch_manager", supervisorMemberId: "" })).success,
    false,
  );
  assert.equal(
    validateSalesMember(memberForm({ position: "sales", supervisorMemberId: "" })).success,
    false,
  );

  assert.deepEqual(
    checkSalesMemberPlacement({
      eventId,
      position: "branch_manager",
      status: "active",
      supervisor: { id: armId, eventId, position: "arm", status: "active" },
      supervisorMemberId: armId,
      activeCountForPosition: 0,
      activeDirectReportsForSupervisor: 0,
    }),
    { valid: true },
  );

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "branch_manager",
      status: "active",
      supervisor: { id: armId, eventId: otherEventId, position: "arm", status: "active" },
      supervisorMemberId: armId,
      activeCountForPosition: 0,
      activeDirectReportsForSupervisor: 0,
    }).valid,
    false,
  );

  assert.deepEqual(
    checkSalesMemberPlacement({
      eventId,
      position: "sales",
      status: "active",
      supervisor: { id: bmId, eventId, position: "branch_manager", status: "active" },
      supervisorMemberId: bmId,
      activeCountForPosition: 0,
      activeDirectReportsForSupervisor: 0,
    }),
    { valid: true },
  );
});

test("position and direct-report limits enforce 1 Director, 5 ARMs, 5 Marketing, 5 BM per ARM, and 2 Sales per BM", () => {
  const eventId = "00000000-0000-4000-8000-000000000010";
  const armId = "00000000-0000-4000-8000-000000000013";
  const bmId = "00000000-0000-4000-8000-000000000014";

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "director",
      status: "active",
      supervisor: null,
      supervisorMemberId: null,
      activeCountForPosition: 1,
      activeDirectReportsForSupervisor: 0,
    }).valid,
    false,
  );

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "arm",
      status: "active",
      supervisor: null,
      supervisorMemberId: null,
      activeCountForPosition: 5,
      activeDirectReportsForSupervisor: 0,
    }).valid,
    false,
  );

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "marketing",
      status: "active",
      supervisor: null,
      supervisorMemberId: null,
      activeCountForPosition: 5,
      activeDirectReportsForSupervisor: 0,
    }).valid,
    false,
  );

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "branch_manager",
      status: "active",
      supervisor: { id: armId, eventId, position: "arm", status: "active" },
      supervisorMemberId: armId,
      activeCountForPosition: 4,
      activeDirectReportsForSupervisor: 5,
    }).valid,
    false,
  );

  assert.equal(
    checkSalesMemberPlacement({
      eventId,
      position: "sales",
      status: "active",
      supervisor: { id: bmId, eventId, position: "branch_manager", status: "active" },
      supervisorMemberId: bmId,
      activeCountForPosition: 10,
      activeDirectReportsForSupervisor: 2,
    }).valid,
    false,
  );
});
