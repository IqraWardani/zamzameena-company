import assert from "node:assert/strict";
import test from "node:test";
import {
  ADMIN_PRESENCE_HEARTBEAT_INTERVAL_MS,
  ADMIN_PRESENCE_ONLINE_WINDOW_MS,
  canViewAdminPresence,
  getAdminPresenceState,
} from "../lib/admin/presence-policy";

const now = new Date("2026-12-23T06:00:00.000Z");

test("presence is online for an active account with a recent session", () => {
  const state = getAdminPresenceState(
    "active",
    1,
    new Date(now.getTime() - 60_000),
    now,
  );

  assert.equal(state.isOnline, true);
});

test("presence goes offline after the two-minute heartbeat window", () => {
  const state = getAdminPresenceState(
    "active",
    1,
    new Date(now.getTime() - ADMIN_PRESENCE_ONLINE_WINDOW_MS - 1),
    now,
  );

  assert.equal(state.isOnline, false);
});

test("closing one of multiple sessions keeps an administrator online", () => {
  const oneSessionRemains = getAdminPresenceState(
    "active",
    1,
    new Date(now.getTime() - 60_000),
    now,
  );
  const noSessionsRemain = getAdminPresenceState(
    "active",
    0,
    new Date(now.getTime() - 60_000),
    now,
  );

  assert.equal(oneSessionRemains.isOnline, true);
  assert.equal(noSessionsRemain.isOnline, false);
});

test("inactive and suspended accounts are never shown online", () => {
  for (const status of ["inactive", "suspended"]) {
    assert.equal(
      getAdminPresenceState(
        status,
        1,
        new Date(now.getTime() - 1_000),
        now,
      ).isOnline,
      false,
    );
  }
});

test("only Super Admin can view other administrators' presence", () => {
  assert.equal(canViewAdminPresence(["super_admin"]), true);
  assert.equal(canViewAdminPresence(["cms_editor"]), false);
  assert.equal(canViewAdminPresence(["event_admin"]), false);
  assert.equal(canViewAdminPresence(undefined), false);
});

test("heartbeat interval is one minute", () => {
  assert.equal(ADMIN_PRESENCE_HEARTBEAT_INTERVAL_MS, 60_000);
});
