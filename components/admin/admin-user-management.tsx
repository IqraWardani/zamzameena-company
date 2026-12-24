"use client";

import Link from "next/link";
import { Ban, EllipsisVertical, UserPlus } from "lucide-react";
import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  createAdminUser,
  revokeAdminUserAccess,
  restoreAdminUserAccess,
  resetAdminPassword,
  updateAdminUser,
} from "@/app/admin/users/actions";
import {
  getAdminRoleLabel,
  getAdminRoleLabels,
} from "@/lib/admin/admin-role-labels";
import { canSubmitAdminAccessRevocation } from "@/lib/admin/admin-access-revocation-policy";

type AdminUserRow = {
  id: string;
  email: string;
  fullName: string;
  status: string;
  createdAt: string;
  lastLoginAt: string | null;
  presence: {
    isOnline: boolean;
    lastActiveAt: string | null;
  };
  roleCodes: string[];
  eventAssignments: Array<{ id: string; name: string }>;
};

type AdminPresenceStatus = {
  adminUserId: string;
  isOnline: boolean;
  lastActiveAt: string | null;
};

type EventOption = {
  id: string;
  name: string;
  status: string;
};

type ActionState = {
  message?: string;
  error?: string;
};

const INITIAL_ACTION_STATE: ActionState = {};
const MANAGED_ROLES = new Set(["super_admin", "cms_editor", "event_admin"]);

function formatDate(value: string | null): string {
  if (!value) return "Belum pernah login";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Makassar",
  }).format(new Date(value));
}

function formatLastActive(value: string | null): string {
  if (!value) return "Belum ada aktivitas";
  const seconds = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 1000),
  );
  if (seconds < 60) return "Terakhir aktif baru saja";

  const formatter = new Intl.RelativeTimeFormat("id-ID", { numeric: "auto" });
  if (seconds < 60 * 60) {
    return `Terakhir aktif ${formatter.format(-Math.floor(seconds / 60), "minute")}`;
  }
  if (seconds < 24 * 60 * 60) {
    return `Terakhir aktif ${formatter.format(-Math.floor(seconds / 3600), "hour")}`;
  }
  return `Terakhir aktif ${formatter.format(-Math.floor(seconds / 86400), "day")}`;
}

function isAdminPresenceStatus(value: unknown): value is AdminPresenceStatus {
  if (typeof value !== "object" || value === null) return false;
  if (!("adminUserId" in value) || typeof value.adminUserId !== "string") return false;
  if (!("isOnline" in value) || typeof value.isOnline !== "boolean") return false;
  return (
    "lastActiveAt" in value &&
    (typeof value.lastActiveAt === "string" || value.lastActiveAt === null)
  );
}

function isAdminPresenceResponse(
  value: unknown,
): value is { statuses: AdminPresenceStatus[] } {
  return (
    typeof value === "object" &&
    value !== null &&
    "statuses" in value &&
    Array.isArray(value.statuses) &&
    value.statuses.every(isAdminPresenceStatus)
  );
}

function AdminPresenceCell({
  presence,
}: {
  presence: AdminUserRow["presence"];
}) {
  return (
    <>
      <span
        className={`zas-admin-presence-status ${presence.isOnline ? "is-online" : "is-offline"}`}
      >
        <span aria-hidden="true" className="zas-admin-presence-dot" />
        {presence.isOnline ? "Online" : "Offline"}
      </span>
      {!presence.isOnline && (
        <span className="zas-admin-table-secondary">
          {formatLastActive(presence.lastActiveAt)}
        </span>
      )}
    </>
  );
}

function ActionMessage({ state }: { state: ActionState }) {
  if (state.error) {
    return <p className="zas-admin-form-error" role="alert">{state.error}</p>;
  }
  if (state.message) {
    return <p className="zas-admin-form-success" role="status">{state.message}</p>;
  }
  return null;
}

function EventAssignmentFields({
  events,
  selectedIds,
  disabled,
}: {
  events: EventOption[];
  selectedIds?: readonly string[];
  disabled: boolean;
}) {
  if (events.length === 0) {
    return (
      <p className="zas-admin-table-secondary">
        Belum ada Event yang dapat ditugaskan.
      </p>
    );
  }

  return (
    <fieldset
      className="zas-admin-user-event-fieldset"
      disabled={disabled}
    >
      <legend>Penugasan Event</legend>
      <p>Pilih Event yang dapat dikelola administrator ini.</p>
      <div className="zas-admin-user-event-options">
        {events.map((event) => (
          <label className="zas-admin-user-event-option" key={event.id}>
            <input
              defaultChecked={selectedIds?.includes(event.id) ?? false}
              name="eventIds"
              type="checkbox"
              value={event.id}
            />
            <span>{event.name}</span>
            <span className="zas-admin-table-secondary">{event.status}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function CreateAdminForm({ events }: { events: EventOption[] }) {
  const [roleCode, setRoleCode] = useState("cms_editor");
  const [state, formAction, pending] = useActionState(
    createAdminUser,
    INITIAL_ACTION_STATE,
  );

  return (
    <form action={formAction} className="zas-admin-user-form">
      <div className="zas-admin-user-fields">
        <div className="zas-media-form-field">
          <label htmlFor="new-admin-name">Nama lengkap</label>
          <input
            autoComplete="name"
            id="new-admin-name"
            maxLength={160}
            name="fullName"
            required
          />
        </div>
        <div className="zas-media-form-field">
          <label htmlFor="new-admin-email">Email</label>
          <input
            autoComplete="email"
            id="new-admin-email"
            maxLength={320}
            name="email"
            required
            type="email"
          />
        </div>
        <div className="zas-media-form-field">
          <label htmlFor="new-admin-role">Role</label>
          <select
            id="new-admin-role"
            name="roleCode"
            onChange={(event) => setRoleCode(event.target.value)}
            value={roleCode}
          >
            <option value="cms_editor">CMS Editor</option>
            <option value="event_admin">Event Admin</option>
          </select>
        </div>
        <div className="zas-media-form-field">
          <label htmlFor="new-admin-status">Status akun</label>
          <select defaultValue="active" id="new-admin-status" name="status">
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
      </div>
      {roleCode === "event_admin" && (
        <EventAssignmentFields events={events} disabled={false} />
      )}
      <ActionMessage state={state} />
      <div className="zas-admin-user-form-actions">
        <button
          className="zas-admin-primary-button"
          disabled={pending}
          type="submit"
        >
          {pending ? "Mengirim undangan..." : "Undang Administrator"}
        </button>
      </div>
      <p className="zas-admin-table-secondary">
        Administrator akan mengatur password sendiri melalui undangan Supabase Auth.
      </p>
    </form>
  );
}

export function AdminCreateAdminDialog({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  return (
    <>
      <button
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="zas-admin-add-admin-button"
        onClick={() => setIsOpen(true)}
        type="button"
      >
        <UserPlus aria-hidden="true" size={16} strokeWidth={2} />
        Tambah Admin
      </button>
      {isOpen && (
        <div
          aria-labelledby="admin-create-title"
          aria-modal="true"
          className="zas-admin-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsOpen(false);
          }}
          role="dialog"
        >
          <section className="zas-admin-dialog zas-admin-user-create-dialog">
            <header>
              <div>
                <p className="zas-admin-eyebrow">UNDANG ADMINISTRATOR</p>
                <h2 id="admin-create-title">Tambah Admin</h2>
              </div>
              <button
                aria-label="Tutup dialog"
                className="zas-whatsapp-close"
                onClick={() => setIsOpen(false)}
                ref={closeButtonRef}
                type="button"
              >
                ×
              </button>
            </header>
            <div className="zas-admin-user-create-card">{children}</div>
          </section>
        </div>
      )}
    </>
  );
}

function EditAdminForm({
  user,
  events,
}: {
  user: AdminUserRow;
  events: EventOption[];
}) {
  const currentRole = user.roleCodes.find(
    (roleCode) => roleCode === "cms_editor" || roleCode === "event_admin",
  );
  const isSuperAdmin = user.roleCodes.includes("super_admin");
  const hasLegacyRole = user.roleCodes.some(
    (roleCode) => !MANAGED_ROLES.has(roleCode),
  );
  const [roleCode, setRoleCode] = useState(currentRole ?? "");
  const [state, formAction, pending] = useActionState(
    updateAdminUser.bind(null, user.id),
    INITIAL_ACTION_STATE,
  );
  const isRoleLocked = isSuperAdmin || hasLegacyRole;
  const assignedEventIds = user.eventAssignments.map(({ id }) => id);
  const formId = `admin-user-form-${user.id}`;
  const formRef = useRef<HTMLFormElement>(null);
  const confirmedSubmit = useRef(false);
  const [confirmation, setConfirmation] = useState("");

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (confirmedSubmit.current) {
      confirmedSubmit.current = false;
      return;
    }

    const formData = new FormData(event.currentTarget);
    const nextStatus = formData.get("status");
    const nextRole = formData.get("roleCode");
    const isDeactivation =
      user.status === "active" && nextStatus !== "active";
    const isRoleChange =
      typeof nextRole === "string" &&
      nextRole !== (currentRole ?? "");
    if (isDeactivation || isRoleChange) {
      event.preventDefault();
      setConfirmation(
        isDeactivation
          ? `Konfirmasi perubahan status ${user.fullName} menjadi ${String(nextStatus)}.`
          : `Konfirmasi perubahan role ${user.fullName} menjadi ${String(nextRole)}.`,
      );
    }
  }

  function confirmSensitiveChange() {
    confirmedSubmit.current = true;
    setConfirmation("");
    formRef.current?.requestSubmit();
  }

  return (
    <>
    <form
      action={formAction}
      className="zas-admin-user-form"
      id={formId}
      onSubmit={handleSubmit}
      ref={formRef}
    >
      <div className="zas-admin-user-fields">
        <div className="zas-media-form-field">
          <label htmlFor={`admin-name-${user.id}`}>Nama lengkap</label>
          <input
            autoComplete="name"
            defaultValue={user.fullName}
            id={`admin-name-${user.id}`}
            maxLength={160}
            name="fullName"
            required
          />
        </div>
        <div className="zas-media-form-field">
          <label htmlFor={`admin-email-${user.id}`}>Email</label>
          <input
            autoComplete="email"
            defaultValue={user.email}
            id={`admin-email-${user.id}`}
            maxLength={320}
            name="email"
            required
            type="email"
          />
        </div>
        <div className="zas-media-form-field">
          <label htmlFor={`admin-role-${user.id}`}>Role utama</label>
          {isRoleLocked ? (
            <input
              disabled
              id={`admin-role-${user.id}`}
              value={
                user.roleCodes.map(getAdminRoleLabel).join(", ") ||
                "Belum ditetapkan"
              }
            />
          ) : (
            <select
              id={`admin-role-${user.id}`}
              name="roleCode"
              onChange={(event) => setRoleCode(event.target.value)}
              value={roleCode}
            >
              {!roleCode && <option disabled value="">Pilih role</option>}
              <option value="cms_editor">CMS Editor</option>
              <option value="event_admin">Event Admin</option>
            </select>
          )}
        </div>
        <div className="zas-media-form-field">
          <label htmlFor={`admin-status-${user.id}`}>Status akun</label>
          <select
            defaultValue={user.status}
            id={`admin-status-${user.id}`}
            name="status"
          >
            <option value={user.status}>
              {user.status === "active"
                ? "Active"
                : user.status === "inactive"
                  ? "Inactive"
                  : "Suspended"}
            </option>
            {user.status !== "active" && (
              <option value="active">Active</option>
            )}
          </select>
        </div>
      </div>
      {!isSuperAdmin && (roleCode === "event_admin" || currentRole === "event_admin") && (
        <>
          <input name="eventAssignmentsProvided" type="hidden" value="1" />
          <EventAssignmentFields
            events={events}
            selectedIds={assignedEventIds}
            disabled={false}
          />
        </>
      )}
      {hasLegacyRole && (
        <p className="zas-admin-table-secondary">
          Role legacy dipertahankan dan tidak dapat dipetakan dari halaman ini.
        </p>
      )}
      {isSuperAdmin && (
        <p className="zas-admin-table-secondary">
          Role Super Admin hanya dapat diubah melalui prosedur keamanan khusus.
        </p>
      )}
      <ActionMessage state={state} />
    </form>
    <div className="zas-admin-user-editor-actions">
      <button
        className="zas-admin-user-editor-button is-save"
        disabled={pending}
        form={formId}
        type="submit"
      >
        {pending ? "Menyimpan..." : "Simpan Perubahan"}
      </button>
      <Link
        className="zas-admin-user-editor-button is-history"
        href={`/admin/users/${user.id}`}
      >
        Riwayat Aktivitas
      </Link>
      <ResetPasswordForm userId={user.id} />
    </div>
    {confirmation && (
      <div className="zas-admin-dialog-backdrop">
        <section
          aria-labelledby={`admin-confirm-title-${user.id}`}
          aria-modal="true"
          className="zas-admin-dialog"
          role="dialog"
        >
          <header>
            <div>
              <p className="zas-admin-eyebrow">KONFIRMASI KEAMANAN</p>
              <h2 id={`admin-confirm-title-${user.id}`}>Konfirmasi perubahan</h2>
            </div>
          </header>
          <p>{confirmation}</p>
          <footer className="zas-admin-user-form-actions">
            <button
              className="zas-admin-secondary-button"
              onClick={() => setConfirmation("")}
              type="button"
            >
              Batal
            </button>
            <button
              className="zas-admin-primary-button"
              onClick={confirmSensitiveChange}
              type="button"
            >
              Konfirmasi
            </button>
          </footer>
        </section>
      </div>
    )}
    </>
  );
}

function ResetPasswordForm({ userId }: { userId: string }) {
  const [state, formAction, pending] = useActionState(
    resetAdminPassword.bind(null, userId),
    INITIAL_ACTION_STATE,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const confirmedSubmit = useRef(false);
  const [confirmationOpen, setConfirmationOpen] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (confirmedSubmit.current) {
      confirmedSubmit.current = false;
      return;
    }
    event.preventDefault();
    setConfirmationOpen(true);
  }

  function confirmReset() {
    confirmedSubmit.current = true;
    setConfirmationOpen(false);
    formRef.current?.requestSubmit();
  }

  return (
    <>
      <form
        action={formAction}
        className="zas-admin-user-reset-form"
        onSubmit={handleSubmit}
        ref={formRef}
      >
        <button
          className="zas-admin-user-editor-button is-reset"
          disabled={pending}
          type="submit"
        >
          {pending ? "Mengirim..." : "Kirim Reset Password"}
        </button>
        <ActionMessage state={state} />
      </form>
      {confirmationOpen && (
        <div className="zas-admin-dialog-backdrop">
          <section
            aria-labelledby={`admin-reset-confirm-title-${userId}`}
            aria-modal="true"
            className="zas-admin-dialog"
            role="dialog"
          >
            <header>
              <div>
                <p className="zas-admin-eyebrow">KONFIRMASI KEAMANAN</p>
                <h2 id={`admin-reset-confirm-title-${userId}`}>
                  Kirim tautan reset password?
                </h2>
              </div>
            </header>
            <p>Supabase Auth akan mengirim tautan reset ke email akun ini.</p>
            <footer className="zas-admin-user-form-actions">
              <button
                className="zas-admin-secondary-button"
                onClick={() => setConfirmationOpen(false)}
                type="button"
              >
                Batal
              </button>
              <button
                className="zas-admin-primary-button"
                onClick={confirmReset}
                type="button"
              >
                Konfirmasi
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

function AdminUserActions({
  actorAdminUserId,
  user,
  events,
}: {
  actorAdminUserId: string;
  user: AdminUserRow;
  events: EventOption[];
}) {
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [isRevocationOpen, setIsRevocationOpen] = useState(false);
  const [isRestorationOpen, setIsRestorationOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isManageOpen && !isRevocationOpen && !isRestorationOpen) return;
    if (isManageOpen) closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isRestorationOpen) setIsRestorationOpen(false);
      else if (isRevocationOpen) setIsRevocationOpen(false);
      else setIsManageOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isManageOpen, isRevocationOpen, isRestorationOpen]);

  const isSelf = user.id === actorAdminUserId;
  const isSuperAdmin = user.roleCodes.includes("super_admin");
  const revokeDisabled = user.status !== "active" || isSelf || isSuperAdmin;

  return (
    <>
      <div className="zas-admin-user-actions">
        <button
          aria-label="Kelola Administrator"
          aria-expanded={isManageOpen}
          aria-haspopup="dialog"
          className="zas-admin-user-icon-button is-manage"
          onClick={() => setIsManageOpen(true)}
          title="Kelola Administrator"
          type="button"
        >
          <EllipsisVertical aria-hidden="true" size={20} strokeWidth={2} />
        </button>
        <button
          aria-label="Cabut Akses"
          aria-expanded={isRevocationOpen}
          aria-haspopup="dialog"
          className="zas-admin-user-icon-button is-revoke"
          disabled={revokeDisabled}
          onClick={() => setIsRevocationOpen(true)}
          title="Cabut Akses"
          type="button"
        >
          <Ban aria-hidden="true" size={20} strokeWidth={2} />
        </button>
        {user.status === "suspended" && (
          <button
            aria-expanded={isRestorationOpen}
            aria-haspopup="dialog"
            className="zas-admin-secondary-button"
            onClick={() => setIsRestorationOpen(true)}
            type="button"
          >
            Pulihkan Akses
          </button>
        )}
      </div>
      {isManageOpen && (
        <div
          aria-labelledby={`admin-manage-title-${user.id}`}
          aria-modal="true"
          className="zas-admin-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsManageOpen(false);
          }}
          role="dialog"
        >
          <section className="zas-admin-dialog zas-admin-user-manage-dialog">
            <header>
              <div>
                <p className="zas-admin-user-manage-account-name">
                  {user.fullName}
                </p>
                <h2 id={`admin-manage-title-${user.id}`}>
                  Kelola Administrator
                </h2>
              </div>
              <button
                aria-label="Tutup dialog"
                className="zas-whatsapp-close"
                onClick={() => setIsManageOpen(false)}
                ref={closeButtonRef}
                type="button"
              >
                ×
              </button>
            </header>
            <EditAdminForm events={events} user={user} />
          </section>
        </div>
      )}
      {isRevocationOpen && (
        <div
          aria-labelledby={`admin-revoke-title-${user.id}`}
          aria-modal="true"
          className="zas-admin-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsRevocationOpen(false);
            }
          }}
          role="dialog"
        >
          <section className="zas-admin-dialog zas-admin-user-revoke-dialog">
            <header>
              <div>
                <p className="zas-admin-eyebrow">KONFIRMASI AKSES</p>
                <h2 id={`admin-revoke-title-${user.id}`}>
                  Cabut Akses Administrator
                </h2>
              </div>
              <button
                aria-label="Tutup dialog"
                className="zas-whatsapp-close"
                onClick={() => setIsRevocationOpen(false)}
                type="button"
              >
                ×
              </button>
            </header>
            <RevokeAdminAccessForm
              onCancel={() => setIsRevocationOpen(false)}
              user={user}
            />
          </section>
        </div>
      )}
      {isRestorationOpen && (
        <div
          aria-labelledby={`admin-restore-title-${user.id}`}
          aria-modal="true"
          className="zas-admin-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setIsRestorationOpen(false);
            }
          }}
          role="dialog"
        >
          <section className="zas-admin-dialog zas-admin-user-revoke-dialog">
            <header>
              <div>
                <p className="zas-admin-eyebrow">PEMULIHAN AKSES</p>
                <h2 id={`admin-restore-title-${user.id}`}>
                  Pulihkan Akses Administrator
                </h2>
              </div>
              <button
                aria-label="Tutup dialog"
                className="zas-whatsapp-close"
                onClick={() => setIsRestorationOpen(false)}
                type="button"
              >
                ×
              </button>
            </header>
            <RestoreAdminAccessForm
              onCancel={() => setIsRestorationOpen(false)}
              user={user}
            />
          </section>
        </div>
      )}
    </>
  );
}

function RevokeAdminAccessForm({
  onCancel,
  user,
}: {
  onCancel: () => void;
  user: AdminUserRow;
}) {
  const [state, formAction, pending] = useActionState(
    revokeAdminUserAccess.bind(null, user.id),
    INITIAL_ACTION_STATE,
  );
  const [confirmed, setConfirmed] = useState(false);
  const isComplete = Boolean(state.message);

  return (
    <form action={formAction} className="zas-admin-user-revoke-form">
      <div className="zas-admin-user-revoke-identity">
        <strong>{user.fullName}</strong>
        <span>{user.email}</span>
      </div>
      <p>
        Tindakan ini menangguhkan akses aplikasi. Akun Auth, role, assignment
        Event, dan riwayat administrator tetap tersimpan.
      </p>
      <label className="zas-admin-confirm-checkbox">
        <input
          name="confirmation"
          onChange={(event) => setConfirmed(event.currentTarget.checked)}
          required
          type="checkbox"
          value="confirmed"
        />
        Saya memahami pencabutan akses menangguhkan akun tanpa menghapus akun
        Auth atau data administrator.
      </label>
      <ActionMessage state={state} />
      <footer className="zas-admin-user-form-actions">
        <button
          className="zas-admin-secondary-button"
          onClick={onCancel}
          type="button"
        >
          Batal
        </button>
        <button
          className="zas-admin-danger-button"
          disabled={!canSubmitAdminAccessRevocation({
            confirmed,
            pending,
            complete: isComplete,
          })}
          type="submit"
        >
          {pending
            ? "Mencabut akses..."
            : isComplete
              ? "Akses dicabut"
              : "Cabut Akses"}
        </button>
      </footer>
    </form>
  );
}

function RestoreAdminAccessForm({
  onCancel,
  user,
}: {
  onCancel: () => void;
  user: AdminUserRow;
}) {
  const [state, formAction, pending] = useActionState(
    restoreAdminUserAccess.bind(null, user.id),
    INITIAL_ACTION_STATE,
  );
  const [confirmed, setConfirmed] = useState(false);
  const isComplete = Boolean(state.message);

  return (
    <form action={formAction} className="zas-admin-user-revoke-form">
      <div className="zas-admin-user-revoke-identity">
        <strong>{user.fullName}</strong>
        <span>{user.email}</span>
      </div>
      <p>
        Pemulihan mengaktifkan kembali akses akun. Role, assignment Event, dan
        riwayat administrator tetap dipertahankan.
      </p>
      <label className="zas-admin-confirm-checkbox">
        <input
          name="confirmation"
          onChange={(event) => setConfirmed(event.currentTarget.checked)}
          required
          type="checkbox"
          value="confirmed"
        />
        Saya memahami tindakan ini mengaktifkan kembali akses administrator.
      </label>
      <ActionMessage state={state} />
      <footer className="zas-admin-user-form-actions">
        <button
          className="zas-admin-secondary-button"
          onClick={onCancel}
          type="button"
        >
          Batal
        </button>
        <button
          className="zas-admin-primary-button"
          disabled={!confirmed || pending || isComplete}
          type="submit"
        >
          {pending
            ? "Memulihkan akses..."
            : isComplete
              ? "Akses dipulihkan"
              : "Pulihkan Akses"}
        </button>
      </footer>
    </form>
  );
}

export function AdminUserManagement({
  actorAdminUserId,
  users,
  events,
}: {
  actorAdminUserId: string;
  users: AdminUserRow[];
  events: EventOption[];
}) {
  const [presenceByAdminId, setPresenceByAdminId] = useState<
    Record<string, AdminUserRow["presence"]>
  >(() => Object.fromEntries(users.map((user) => [user.id, user.presence])));
  const [presenceError, setPresenceError] = useState(false);

  useEffect(() => {
    let mounted = true;
    let requestInFlight = false;
    const refreshPresence = async () => {
      if (requestInFlight) return;
      requestInFlight = true;
      try {
        const response = await fetch("/api/admin/presence", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (!response.ok) throw new Error("Presence status request failed.");
        const payload: unknown = await response.json();
        if (!isAdminPresenceResponse(payload)) {
          throw new Error("Presence status response was invalid.");
        }
        if (mounted) {
          setPresenceByAdminId(
            Object.fromEntries(
              payload.statuses.map(({ adminUserId, ...presence }) => [
                adminUserId,
                presence,
              ]),
            ),
          );
          setPresenceError(false);
        }
      } catch {
        if (mounted) setPresenceError(true);
        console.error("Admin presence statuses could not be refreshed.");
      } finally {
        requestInFlight = false;
      }
    };

    const handlePresenceUpdate = () => {
      void refreshPresence();
    };
    void refreshPresence();
    window.addEventListener("zas-admin-presence-updated", handlePresenceUpdate);
    const interval = window.setInterval(() => void refreshPresence(), 60_000);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener("zas-admin-presence-updated", handlePresenceUpdate);
    };
  }, []);

  return (
    <>
      <section
        aria-label="Daftar administrator"
        className="zas-admin-card zas-admin-wide-card"
      >
        {presenceError && (
          <p className="zas-admin-presence-error" role="status">
            Status online administrator tidak dapat diperbarui.
          </p>
        )}
        {users.length === 0 ? (
          <p>Belum ada administrator yang cocok dengan filter.</p>
        ) : (
          <div className="zas-admin-table-wrap">
            <table className="zas-admin-table zas-admin-users-table">
              <thead>
                <tr>
                  <th scope="col">Administrator</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status Online</th>
                  <th scope="col">Status</th>
                  <th scope="col">Dibuat</th>
                  <th scope="col">Terakhir login</th>
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.fullName}</strong>
                      <span className="zas-admin-table-secondary">{user.email}</span>
                    </td>
                    <td>
                      {user.roleCodes.length > 0
                        ? getAdminRoleLabels(user.roleCodes).join(", ")
                        : "Belum ada role"}
                      {user.eventAssignments.length > 0 && (
                        <span className="zas-admin-table-secondary">
                          {user.eventAssignments.length} Event ditugaskan
                        </span>
                      )}
                    </td>
                    <td>
                      <AdminPresenceCell
                        presence={presenceByAdminId[user.id] ?? user.presence}
                      />
                    </td>
                    <td>
                      <span className={`zas-admin-status is-${user.status}`}>
                        {user.status}
                      </span>
                    </td>
                    <td>{formatDate(user.createdAt)}</td>
                    <td>{formatDate(user.lastLoginAt)}</td>
                    <td>
                      <AdminUserActions
                        actorAdminUserId={actorAdminUserId}
                        events={events}
                        user={user}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
