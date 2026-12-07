"use client";

import { useState } from "react";
import { deleteUnpaidRegistration } from "@/app/admin/payments/actions";
import { usePreservedActionState } from "@/components/admin/use-preserved-action-state";

export function DeleteRegistrationButton({
  registrationId,
  participantName,
  registrationNumber,
  returnTo,
}: {
  registrationId: string;
  participantName: string;
  registrationNumber: string;
  returnTo: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const action = deleteUnpaidRegistration.bind(null, registrationId);
  const { state, formAction, pending, formRef, handleSubmit } =
    usePreservedActionState(action, {});

  return (
    <>
      <button
        aria-label={`Hapus registrasi ${registrationNumber}`}
        className="zas-admin-danger-button zas-admin-small-button"
        onClick={() => setIsOpen(true)}
        title="Hapus registrasi"
        type="button"
      >
        <svg
          aria-hidden="true"
          fill="none"
          height="16"
          viewBox="0 0 24 24"
          width="16"
        >
          <path
            d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
          />
        </svg>
      </button>
      {isOpen && (
        <div
          aria-labelledby={`delete-registration-title-${registrationId}`}
          aria-modal="true"
          className="zas-admin-dialog-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setIsOpen(false);
          }}
          role="dialog"
        >
          <section className="zas-admin-dialog">
            <header>
              <div>
                <p className="zas-admin-eyebrow">PENGHAPUSAN REGISTRASI</p>
                <h2 id={`delete-registration-title-${registrationId}`}>
                  Hapus Registrasi Ini?
                </h2>
              </div>
              <button
                aria-label="Tutup konfirmasi penghapusan"
                className="zas-whatsapp-close"
                onClick={() => setIsOpen(false)}
                type="button"
              >
                ×
              </button>
            </header>
            <dl className="zas-admin-details">
              <div><dt>Nama peserta</dt><dd>{participantName}</dd></div>
              <div><dt>Nomor registrasi</dt><dd>{registrationNumber}</dd></div>
              <div><dt>Status pembayaran</dt><dd>Unpaid</dd></div>
            </dl>
            <p className="zas-registration-privacy">
              Tindakan ini tidak dapat dibatalkan. Registrasi dan tagihan akan dinonaktifkan;
              histori invoice dan kode transfer tetap disimpan.
            </p>
            <form
              action={formAction}
              className="zas-payment-review-form zas-payment-review-dialog-form"
              onSubmit={handleSubmit}
              ref={formRef}
            >
              <input name="returnTo" type="hidden" value={returnTo} />
              {state.error && (
                <p className="zas-registration-error" role="alert">
                  {state.error}
                </p>
              )}
              <footer>
                <button
                  className="zas-admin-secondary-button"
                  disabled={pending}
                  onClick={() => setIsOpen(false)}
                  type="button"
                >
                  Batal
                </button>
                <button
                  className="zas-admin-danger-button"
                  disabled={pending}
                  type="submit"
                >
                  {pending ? "Menghapus..." : "Ya, Hapus"}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </>
  );
}
