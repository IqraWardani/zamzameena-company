"use client";

import { useEffect, useRef, useState, type FormEvent, type ChangeEvent } from "react";
import { type PublicRegistrationFormState, submitPublicRegistration } from "@/app/events/[eventSlug]/register/actions";
import { FormFieldLabel } from "@/components/form-field-label";
import { PaymentAccountCard } from "@/components/payment-account-card";
import { contactInfo } from "@/lib/contact-info";
import { formatPrice as formatLocalizedPrice } from "@/lib/format-price";
import { SALES_POSITION_LABELS, type SalesPosition } from "@/lib/sales/labels";

type OrderTicket = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  priceAmount: string;
  currency: string;
};

type ParticipantValues = {
  fullName: string;
  email: string;
  phone: string;
  domicileAddress: string;
  identityAddress: string;
  city: string;
  businessComment: string;
};

type ReferralCandidate = {
  id: string;
  fullName: string;
  position: SalesPosition;
  referralCode: string;
};

type ReferralIdentity = {
  memberId: string;
  fullName: string;
  position: SalesPosition;
  referralCode: string;
};

type RegistrationWindowStatus = "open" | "upcoming" | "closed";

type ReferralSearchResponse = {
  members: ReferralCandidate[];
  registrationStatus?: RegistrationWindowStatus;
};

type ReferralValidationResult =
  | { kind: "valid"; identity: ReferralIdentity }
  | { kind: "invalid" }
  | { kind: "registration-unavailable"; status: "upcoming" | "closed" }
  | { kind: "service-error" };

const PAYMENT_FLOW_STEPS = [
  {
    number: "01",
    title: "Registrasi",
    description: "Isi form dan terima invoice.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <rect x="5" y="3" width="14" height="18" rx="2" />
        <path d="M9 8h6M9 12h6M9 16h3" />
      </svg>
    ),
  },
  {
    number: "02",
    title: "Transfer",
    description: "Bayar sesuai nominal invoice.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <path d="M4 8h15m0 0-3-3m3 3-3 3M20 16H5m0 0 3 3m-3-3 3-3" />
      </svg>
    ),
  },
  {
    number: "03",
    title: "Kirim Bukti",
    description: "Kirim bukti transfer melalui WhatsApp resmi admin.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H6l-3 2 1-4a7.5 7.5 0 1 1 16-5.5Z" />
        <path d="m8 12 2.5 2.5L16 9" />
      </svg>
    ),
  },
  {
    number: "04",
    title: "Verifikasi",
    description: "Admin memeriksa pembayaran.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <path d="m12 3 7 3v5c0 4.5-3 7.7-7 10-4-2.3-7-5.5-7-10V6l7-3Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
  {
    number: "05",
    title: "Status PAID",
    description: "Status PAID diberikan setelah pembayaran disetujui admin.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 2.5 2.5L16 9" />
      </svg>
    ),
  },
  {
    number: "06",
    title: "Ambil Undangan",
    description: "Ambil undangan fisik saat acara dengan membawa KTP asli.",
    icon: (
      <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <circle cx="9" cy="11" r="2" />
        <path d="M6 16c.8-1.6 4.2-1.6 5 0m3-4h4m-4 3h4" />
      </svg>
    ),
  },
] as const;

const EMPTY_VALUES: ParticipantValues = {
  fullName: "",
  email: "",
  phone: "",
  domicileAddress: "",
  identityAddress: "",
  city: "",
  businessComment: "",
};

function isSalesPosition(value: unknown): value is SalesPosition {
  return typeof value === "string" && Object.hasOwn(SALES_POSITION_LABELS, value);
}

function isReferralCandidate(value: unknown): value is ReferralCandidate {
  return typeof value === "object" && value !== null && "id" in value && typeof value.id === "string" && "fullName" in value && typeof value.fullName === "string" && "position" in value && isSalesPosition(value.position) && "referralCode" in value && typeof value.referralCode === "string";
}

function isRegistrationWindowStatus(value: unknown): value is RegistrationWindowStatus {
  return value === "open" || value === "upcoming" || value === "closed";
}

function isReferralSearchResponse(value: unknown): value is ReferralSearchResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "members" in value &&
    Array.isArray(value.members) &&
    value.members.every(isReferralCandidate) &&
    (!("registrationStatus" in value) ||
      isRegistrationWindowStatus(value.registrationStatus))
  );
}

function isReferralIdentity(value: unknown): value is ReferralIdentity {
  return (
    typeof value === "object" &&
    value !== null &&
    "valid" in value &&
    value.valid === true &&
    "memberId" in value &&
    typeof value.memberId === "string" &&
    "referralCode" in value &&
    typeof value.referralCode === "string" &&
    "fullName" in value &&
    typeof value.fullName === "string" &&
    "position" in value &&
    isSalesPosition(value.position)
  );
}

async function fetchReferralIdentity(
  eventSlug: string,
  code: string,
  signal?: AbortSignal,
): Promise<ReferralValidationResult> {
  const params = new URLSearchParams({ eventSlug, code });
  const response = await fetch(`/api/referrals/validate?${params.toString()}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
  if (response.status >= 500) return { kind: "service-error" };
  const result: unknown = await response.json();
  if (
    typeof result === "object" &&
    result !== null &&
    "registrationStatus" in result &&
    (result.registrationStatus === "upcoming" ||
      result.registrationStatus === "closed")
  ) {
    return {
      kind: "registration-unavailable",
      status: result.registrationStatus,
    };
  }
  if (!response.ok) {
    if (
      response.status === 400 &&
      typeof result === "object" &&
      result !== null &&
      "valid" in result &&
      result.valid === false
    ) {
      return { kind: "invalid" };
    }
    return { kind: "service-error" };
  }
  if (isReferralIdentity(result)) return { kind: "valid", identity: result };
  if (
    typeof result === "object" &&
    result !== null &&
    "valid" in result &&
    result.valid === false
  ) {
    return { kind: "invalid" };
  }
  return { kind: "service-error" };
}

function registrationWindowMessage(status: "upcoming" | "closed"): string {
  return status === "upcoming"
    ? "Pendaftaran event belum dibuka. Referral dapat digunakan setelah pendaftaran dibuka."
    : "Pendaftaran event sudah ditutup. Referral tidak dapat digunakan untuk order ini.";
}

function invalidReferralMessage(): string {
  return "Kode referral tidak terdaftar atau pemiliknya tidak aktif untuk event ini. Periksa kembali kodenya.";
}

function referralServiceErrorMessage(): string {
  return "Layanan validasi referral sedang mengalami gangguan. Silakan coba lagi.";
}

function referralPositionLabel(position: SalesPosition): string {
  return position === "arm" ? `ARM · ${SALES_POSITION_LABELS.arm}` : SALES_POSITION_LABELS[position];
}

function formatPrice(amount: string, currency: string): string {
  return formatLocalizedPrice(amount, currency, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatInvoiceDate(value: string | undefined): string {
  if (!value) return "Diterbitkan setelah registrasi berhasil";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Tanggal tidak tersedia";
  return new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Makassar",
  }).format(date);
}

export function EventOrderForm({ eventSlug, eventName, ticket, backHref, initialReferralCode }: { eventSlug: string; eventName: string; ticket: OrderTicket; backHref: string; initialReferralCode: string }) {
  const action = submitPublicRegistration.bind(null, eventSlug);
  const [state, setState] = useState<PublicRegistrationFormState>({});
  const [pending, setPending] = useState(false);
  const [values, setValues] = useState(EMPTY_VALUES);
  const [agreedToPrivacy, setAgreedToPrivacy] = useState(false);
  const [referralMethod, setReferralMethod] = useState<"seller" | "code">(initialReferralCode ? "code" : "seller");
  const [sellerQuery, setSellerQuery] = useState("");
  const [sellerCandidates, setSellerCandidates] = useState<ReferralCandidate[]>([]);
  const [selectedSeller, setSelectedSeller] = useState<ReferralCandidate | null>(null);
  const [sellerSearchPending, setSellerSearchPending] = useState(false);
  const [sellerSearchError, setSellerSearchError] = useState("");
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [validatedReferral, setValidatedReferral] = useState<ReferralIdentity | null>(null);
  const [referralValidationPending, setReferralValidationPending] = useState(Boolean(initialReferralCode));
  const [referralError, setReferralError] = useState("");
  const [smartSearchHasSearched, setSmartSearchHasSearched] = useState(false);
  const [smartSearchRetryKey, setSmartSearchRetryKey] = useState(0);
  const submissionInProgress = useRef(false);
  const sellerSearchSequence = useRef(0);
  const referralValidationSequence = useRef(0);
  const initialReferralOverridden = useRef(false);
  const usesSmartReferralSearch = eventSlug === "synergy-preneur-summit-2027";
  const price = formatPrice(ticket.priceAmount, ticket.currency);
  const isFree = Number(ticket.priceAmount) === 0;

  useEffect(() => {
    if (!initialReferralCode) return;

    const controller = new AbortController();
    void fetchReferralIdentity(eventSlug, initialReferralCode, controller.signal)
      .then((result) => {
        if (initialReferralOverridden.current) return;
        if (result.kind === "valid") {
          setValidatedReferral(result.identity);
        } else if (result.kind === "service-error") {
          if (usesSmartReferralSearch) {
            setSellerSearchError(referralServiceErrorMessage());
          } else {
            setReferralError(referralServiceErrorMessage());
          }
        } else if (result.kind === "registration-unavailable") {
          setReferralError(registrationWindowMessage(result.status));
        } else {
          setReferralError(invalidReferralMessage());
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && !initialReferralOverridden.current) {
          if (usesSmartReferralSearch) {
            setSellerSearchError(referralServiceErrorMessage());
          } else {
            setReferralError(referralServiceErrorMessage());
          }
        }
      })
      .finally(() => {
        if (
          !controller.signal.aborted &&
          !initialReferralOverridden.current
        ) {
          setReferralValidationPending(false);
        }
      });

    return () => controller.abort();
  }, [eventSlug, initialReferralCode, usesSmartReferralSearch]);

  useEffect(() => {
    if (!usesSmartReferralSearch) return;

    const query = referralCode.trim();
    if (
      query.length < 2 ||
      selectedSeller ||
      (initialReferralCode && !initialReferralOverridden.current) ||
      (validatedReferral &&
        validatedReferral.referralCode.toUpperCase() === query.toUpperCase())
    ) {
      return;
    }

    const sequence = ++sellerSearchSequence.current;
    const timer = window.setTimeout(() => {
      void (async () => {
        setSellerSearchPending(true);
        setSellerSearchError("");
        setReferralError("");

        try {
          const params = new URLSearchParams({ eventSlug, q: query });
          const response = await fetch(`/api/referrals/search?${params.toString()}`, {
            cache: "no-store",
            headers: { Accept: "application/json" },
          });
          if (!response.ok) {
            throw new Error("Pencarian PIC / Tim Referral tidak dapat dilakukan.");
          }
          const result: unknown = await response.json();
          if (!isReferralSearchResponse(result)) {
            throw new Error("Data hasil pencarian referral tidak dapat dibaca.");
          }
          if (sequence !== sellerSearchSequence.current) return;
          if (
            result.registrationStatus === "upcoming" ||
            result.registrationStatus === "closed"
          ) {
            setSellerCandidates([]);
            setReferralError(
              registrationWindowMessage(result.registrationStatus),
            );
            setSmartSearchHasSearched(true);
            return;
          }

          const members = result.members;
          const exactCodeMatch = members.find(
            (member) => member.referralCode.toUpperCase() === query.toUpperCase(),
          );
          const mayBeCode = /[-_0-9]/.test(query);
          if (exactCodeMatch || (mayBeCode && members.length === 0)) {
            setReferralValidationPending(true);
            try {
              const identity = await fetchReferralIdentity(
                eventSlug,
                exactCodeMatch?.referralCode ?? query.toUpperCase(),
              );
              if (sequence !== sellerSearchSequence.current) return;
              if (identity.kind === "valid") {
                setValidatedReferral(identity.identity);
                setSellerCandidates([]);
              } else if (identity.kind === "registration-unavailable") {
                setReferralError(
                  registrationWindowMessage(identity.status),
                );
                setSellerCandidates([]);
              } else if (identity.kind === "service-error") {
                setSellerSearchError(referralServiceErrorMessage());
                setSellerCandidates([]);
              } else if (exactCodeMatch || members.length === 0) {
                setReferralError(invalidReferralMessage());
                setSellerCandidates([]);
              } else {
                setSellerCandidates(members);
              }
            } catch {
              if (sequence === sellerSearchSequence.current) {
                setSellerSearchError(referralServiceErrorMessage());
                setSellerCandidates([]);
              }
            } finally {
              if (sequence === sellerSearchSequence.current) {
                setReferralValidationPending(false);
              }
            }
          } else {
            setSellerCandidates(members);
          }
          if (sequence === sellerSearchSequence.current) {
            setSmartSearchHasSearched(true);
          }
        } catch {
          if (sequence === sellerSearchSequence.current) {
            setSellerCandidates([]);
            setSellerSearchError("Pencarian PIC / Tim Referral atau kode referral belum dapat dilakukan. Periksa koneksi lalu coba kembali.");
            setSmartSearchHasSearched(true);
          }
        } finally {
          if (sequence === sellerSearchSequence.current) {
            setSellerSearchPending(false);
          }
        }
      })();
    }, 300);

    return () => {
      window.clearTimeout(timer);
      if (sequence === sellerSearchSequence.current) {
        sellerSearchSequence.current += 1;
      }
    };
  }, [
    eventSlug,
    initialReferralCode,
    referralCode,
    selectedSeller,
    smartSearchRetryKey,
    usesSmartReferralSearch,
    validatedReferral,
  ]);

  function updateValue(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { name, value } = event.currentTarget;
    setValues((current) => ({ ...current, [name]: value }));
  }

  function changeReferralMethod(method: "seller" | "code") {
    sellerSearchSequence.current += 1;
    referralValidationSequence.current += 1;
    initialReferralOverridden.current = true;
    setReferralMethod(method);
    setSellerQuery("");
    setSellerCandidates([]);
    setSelectedSeller(null);
    setSellerSearchPending(false);
    setSellerSearchError("");
    setReferralCode("");
    setValidatedReferral(null);
    setReferralValidationPending(false);
    setReferralError("");
  }

  async function searchSellers(query: string) {
    setSellerQuery(query);
    setSelectedSeller(null);
    setSellerSearchError("");
    const sequence = ++sellerSearchSequence.current;
    const normalizedQuery = query.trim();
    if (normalizedQuery.length < 2) {
      setSellerCandidates([]);
      setSellerSearchPending(false);
      return;
    }

    setSellerSearchPending(true);
    try {
      const params = new URLSearchParams({
        eventSlug,
        q: normalizedQuery,
      });
      const response = await fetch(`/api/referrals/search?${params.toString()}`, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error("Pencarian anggota referral tidak dapat dilakukan.");
      }
      const result: unknown = await response.json();
      if (!isReferralSearchResponse(result)) {
        throw new Error("Data anggota referral tidak dapat dibaca.");
      }
      if (sequence === sellerSearchSequence.current) {
        setSellerCandidates(result.members);
      }
    } catch {
      if (sequence === sellerSearchSequence.current) {
        setSellerCandidates([]);
        setSellerSearchError("Daftar anggota belum dapat dimuat. Periksa koneksi lalu coba kembali.");
      }
    } finally {
      if (sequence === sellerSearchSequence.current) {
        setSellerSearchPending(false);
      }
    }
  }

  async function validateReferralCode() {
    const normalizedCode = referralCode.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,39}$/.test(normalizedCode)) {
      setValidatedReferral(null);
      setReferralError("Masukkan kode referral yang terdiri dari 3–40 huruf, angka, atau tanda hubung.");
      return;
    }

    const sequence = ++referralValidationSequence.current;
    setReferralValidationPending(true);
    setReferralError("");
    setSellerSearchError("");
    try {
      const result = await fetchReferralIdentity(eventSlug, normalizedCode);
      if (sequence !== referralValidationSequence.current) return;
      if (result.kind === "valid") {
        setValidatedReferral(result.identity);
      } else if (result.kind === "registration-unavailable") {
        setValidatedReferral(null);
        setReferralError(registrationWindowMessage(result.status));
      } else if (result.kind === "service-error") {
        if (usesSmartReferralSearch) {
          setSellerSearchError(referralServiceErrorMessage());
        } else {
          setReferralError(referralServiceErrorMessage());
        }
      } else {
        setValidatedReferral(null);
        setReferralError(invalidReferralMessage());
      }
    } catch {
      if (sequence === referralValidationSequence.current) {
        if (usesSmartReferralSearch) {
          setSellerSearchError(referralServiceErrorMessage());
        } else {
          setReferralError(referralServiceErrorMessage());
        }
      }
    } finally {
      if (sequence === referralValidationSequence.current) {
        setReferralValidationPending(false);
      }
    }
  }

  function retrySmartReferralLookup() {
    setSellerSearchError("");
    setReferralError("");
    setSmartSearchHasSearched(false);
    if (initialReferralCode && !initialReferralOverridden.current) {
      void validateReferralCode();
      return;
    }
    setSmartSearchRetryKey((current) => current + 1);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInProgress.current) return;
    if (usesSmartReferralSearch) {
      const hasSelectedSeller = Boolean(selectedSeller);
      const hasValidatedCode =
        Boolean(validatedReferral) &&
        validatedReferral?.referralCode.toUpperCase() === referralCode.trim().toUpperCase();
      if (!hasSelectedSeller && !hasValidatedCode) {
        setReferralError("Pilih PIC / Tim Referral dari hasil pencarian atau masukkan kode referral yang valid sebelum melanjutkan.");
        return;
      }
    } else {
      if (referralMethod === "seller" && !selectedSeller) {
        setReferralError("Pilih nama PIC / Tim Referral aktif yang mereferensikan Anda.");
        return;
      }
      if (referralMethod === "code" && (!validatedReferral || validatedReferral.referralCode.toUpperCase() !== referralCode.trim().toUpperCase())) {
        setReferralError("Gunakan kode referral yang valid sebelum melanjutkan.");
        return;
      }
    }
    submissionInProgress.current = true;
    setPending(true);
    try {
      const result = await action(state, new FormData(event.currentTarget));
      setState(result);
    } catch {
      setState({
        error: "Koneksi terputus sebelum registrasi terkonfirmasi. Data Anda tetap tersedia; periksa koneksi lalu coba kembali.",
      });
    } finally {
      submissionInProgress.current = false;
      setPending(false);
    }
  }

  return (
    <div className="zas-event-order-layout">
      <div className="zas-event-order-participant-column">
        <section aria-labelledby="order-form-heading" className="zas-event-order-form-card">
          <p className="zas-event-eyebrow">DATA PESERTA</p>
          <h2 id="order-form-heading">{state.registrationNumber ? "Registrasi berhasil dibuat" : "Lengkapi informasi"}</h2>
          {state.registrationNumber ? (
            <div className="zas-event-order-success" role="status" aria-live="polite">
              <p>Nomor registrasi</p>
              <strong>{state.registrationNumber}</strong>
              {state.invoiceNumber && (
                <>
                  <p>Nomor invoice</p>
                  <strong>{state.invoiceNumber}</strong>
                  {state.emailNotice && <p className="zas-event-order-warning">{state.emailNotice}</p>}
                  {state.emailSent && <p>Email invoice berhasil dikirim ke alamat yang didaftarkan.</p>}
                  <div className="zas-event-order-actions">
                    {state.invoiceId && (
                      <a className="zas-event-button" href={`/participant/invoices/${state.invoiceId}/download`}>
                        Download Invoice <span aria-hidden="true">↓</span>
                      </a>
                    )}
                    <a
                      className="zas-event-order-whatsapp"
                      href={`${contactInfo.socials.whatsapp}?text=${encodeURIComponent(`Halo Admin ZAS, saya ${values.fullName}. Saya sudah melakukan pendaftaran ${ticket.name} untuk ${eventName}. Nomor invoice ${state.invoiceNumber}. Saya akan mengirim bukti transfer melalui WhatsApp ini untuk verifikasi manual.`)}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Kirim Bukti Transfer
                    </a>
                  </div>
                </>
              )}
              {!state.invoiceNumber && <p>Undangan khusus dikonfirmasi tanpa invoice atau pembayaran.</p>}
              <p>Status pembayaran hanya dapat berubah menjadi PAID setelah verifikasi manual oleh admin.</p>
            </div>
          ) : (
            <>
              <p className="zas-event-order-disclaimer">Invoice bernomor unik dibuat oleh server setelah registrasi berhasil. Nomor invoice tidak dapat dipilih atau diubah oleh peserta.</p>
              <form
                className={`zas-event-order-form${usesSmartReferralSearch ? " zas-event-order-form-sps" : ""}`}
                onSubmit={handleSubmit}
              >
                {state.error && (
                  <p className="zas-event-form-error" role="alert">
                    {state.error}
                  </p>
                )}
                <input name="ticketTypeId" type="hidden" value={ticket.id} />
                <div className="zas-event-form-field">
                  <FormFieldLabel htmlFor="event-order-name" required>
                    Nama lengkap
                  </FormFieldLabel>
                  <input autoComplete="name" id="event-order-name" maxLength={160} name="fullName" onChange={updateValue} required value={values.fullName} />
                </div>
                <div className="zas-event-form-field">
                  <FormFieldLabel htmlFor="event-order-email" required>
                    Email
                  </FormFieldLabel>
                  <input autoComplete="email" id="event-order-email" maxLength={320} name="email" onChange={updateValue} required type="email" value={values.email} />
                </div>
                <div className="zas-event-form-field">
                  <FormFieldLabel htmlFor="event-order-phone" required>
                    Nomor telepon
                  </FormFieldLabel>
                  <input autoComplete="tel" id="event-order-phone" maxLength={40} name="phone" onChange={updateValue} required type="tel" value={values.phone} />
                </div>
                <div className="zas-event-form-field">
                  <label htmlFor="event-order-domicile-address">Alamat Domisili</label>
                  <input autoComplete="street-address" id="event-order-domicile-address" maxLength={2000} name="domicileAddress" onChange={updateValue} placeholder="Masukkan alamat domisili saat ini." value={values.domicileAddress} />
                </div>
                <div className="zas-event-form-field">
                  <label htmlFor="event-order-identity-address">Alamat Tempat Tinggal (sesuai KTP)</label>
                  <input autoComplete="street-address" id="event-order-identity-address" maxLength={2000} name="identityAddress" onChange={updateValue} placeholder="Masukkan alamat lengkap sesuai KTP." value={values.identityAddress} />
                </div>
                <div className="zas-event-form-field">
                  <label htmlFor="event-order-city">Kota</label>
                  <input autoComplete="address-level2" id="event-order-city" maxLength={120} name="city" onChange={updateValue} value={values.city} />
                </div>
                <section aria-labelledby="event-order-referral-heading" className="zas-event-referral-section">
                  <div className="zas-event-referral-heading">
                    <h3 id="event-order-referral-heading">
                      {usesSmartReferralSearch ? (
                        <>
                          Informasi Referral<span aria-hidden="true" style={{ color: "#ffb4a9", fontWeight: 700 }}>*</span>
                        </>
                      ) : "Informasi Referral"}
                    </h3>
                    <p>
                      {usesSmartReferralSearch
                        ? "Cari PIC / Tim Referral atau validasi kode referral untuk mengidentifikasi sumber referral Anda."
                        : "Pilih salah satu cara untuk mengidentifikasi PIC / Tim Referral yang mereferensikan Anda."}
                    </p>
                  </div>
                  {usesSmartReferralSearch ? (
                    <div className="zas-event-referral-panel">
                      <input
                        aria-labelledby="event-order-referral-heading"
                        aria-describedby="event-order-referral-help"
                        aria-required="true"
                        autoComplete="off"
                        id="event-order-referral-search"
                        maxLength={80}
                        onChange={(event) => {
                          initialReferralOverridden.current = true;
                          sellerSearchSequence.current += 1;
                          referralValidationSequence.current += 1;
                          setReferralCode(event.currentTarget.value);
                          setSellerCandidates([]);
                          setSelectedSeller(null);
                          setSellerSearchPending(false);
                          setSellerSearchError("");
                          setValidatedReferral(null);
                          setReferralValidationPending(false);
                          setReferralError("");
                          setSmartSearchHasSearched(false);
                        }}
                        placeholder="Masukkan nama PIC, Tim Referral, atau Kode Referral"
                        value={referralCode}
                      />
                      <p className="zas-event-referral-feedback" id="event-order-referral-help">
                        Contoh: Ahmad atau ARM-SPS-001
                      </p>
                      {(sellerSearchPending || referralValidationPending) && (
                        <p className="zas-event-referral-feedback" role="status">
                          {referralValidationPending ? "Memeriksa kode referral..." : "Mencari PIC / Tim Referral..."}
                        </p>
                      )}
                      {sellerSearchError && (
                        <p className="zas-event-referral-error" role="alert">
                          {sellerSearchError}
                        </p>
                      )}
                      {sellerSearchError && (
                        <button
                          className="zas-event-referral-use"
                          onClick={retrySmartReferralLookup}
                          type="button"
                        >
                          Coba lagi
                        </button>
                      )}
                      {sellerCandidates.length > 0 && !selectedSeller && !validatedReferral && (
                        <ul aria-label="Hasil pencarian PIC / Tim Referral" className="zas-event-referral-options">
                          {sellerCandidates.map((member) => (
                            <li key={member.id}>
                              <button
                                onClick={() => {
                                  sellerSearchSequence.current += 1;
                                  setReferralCode(member.fullName);
                                  setSelectedSeller(member);
                                  setSellerCandidates([]);
                                  setSellerSearchPending(false);
                                  setSellerSearchError("");
                                  setReferralError("");
                                }}
                                type="button"
                              >
                                <strong>{member.fullName}</strong>
                                <span>
                                  {referralPositionLabel(member.position)} · {member.referralCode}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      {smartSearchHasSearched &&
                        !sellerSearchPending &&
                        !sellerSearchError &&
                        !referralError &&
                        sellerCandidates.length === 0 &&
                        !selectedSeller &&
                        !validatedReferral && (
                          <p className="zas-event-referral-feedback">
                            Tidak ditemukan PIC / Tim Referral atau kode referral yang cocok. Periksa kembali ejaan atau kodenya.
                          </p>
                        )}
                      {selectedSeller && (
                        <p className="zas-event-referral-confirmation" role="status">
                          <strong>{selectedSeller.fullName}</strong>
                          <span>
                            {referralPositionLabel(selectedSeller.position)} · {selectedSeller.referralCode}
                          </span>
                        </p>
                      )}
                      {validatedReferral && (
                        <p className="zas-event-referral-confirmation" role="status">
                          <strong>Kode valid · {validatedReferral.fullName}</strong>
                          <span>
                            {referralPositionLabel(validatedReferral.position)} · {validatedReferral.referralCode}
                          </span>
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <div aria-label="Metode referral" className="zas-event-referral-methods">
                        <button aria-pressed={referralMethod === "seller"} className={referralMethod === "seller" ? "is-selected" : ""} onClick={() => changeReferralMethod("seller")} type="button">
                          Pilih Nama PIC / Tim Referral
                        </button>
                        <button aria-pressed={referralMethod === "code"} className={referralMethod === "code" ? "is-selected" : ""} onClick={() => changeReferralMethod("code")} type="button">
                          Gunakan Kode Referral
                        </button>
                      </div>
                      {referralMethod === "seller" ? (
                        <div className="zas-event-referral-panel">
                          <label htmlFor="event-order-seller-search">Cari nama PIC / Tim Referral</label>
                          <input autoComplete="off" id="event-order-seller-search" maxLength={80} onChange={(event) => void searchSellers(event.currentTarget.value)} placeholder="Ketik minimal 2 karakter nama PIC / Tim Referral" value={sellerQuery} />
                          {sellerSearchPending && (
                            <p className="zas-event-referral-feedback" role="status">
                              Mencari anggota aktif...
                            </p>
                          )}
                          {sellerSearchError && (
                            <p className="zas-event-referral-error" role="alert">
                              {sellerSearchError}
                            </p>
                          )}
                          {sellerCandidates.length > 0 && !selectedSeller && (
                            <ul aria-label="Daftar anggota aktif" className="zas-event-referral-options">
                              {sellerCandidates.map((member) => (
                                <li key={member.id}>
                                  <button
                                    onClick={() => {
                                      sellerSearchSequence.current += 1;
                                      setSelectedSeller(member);
                                      setSellerCandidates([]);
                                      setReferralError("");
                                    }}
                                    type="button"
                                  >
                                    <strong>{member.fullName}</strong>
                                    <span>{referralPositionLabel(member.position)}</span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          {!sellerSearchPending && !sellerSearchError && sellerQuery.trim().length >= 2 && sellerCandidates.length === 0 && !selectedSeller && (
                            <p className="zas-event-referral-feedback">Tidak ditemukan anggota aktif yang dapat menerima referral.</p>
                          )}
                          {selectedSeller && (
                            <p className="zas-event-referral-confirmation" role="status">
                              <strong>{selectedSeller.fullName}</strong>
                              <span>{referralPositionLabel(selectedSeller.position)}</span>
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="zas-event-referral-panel">
                          <label htmlFor="event-order-referral-code">Kode referral</label>
                          <div className="zas-event-referral-code-row">
                            <input
                              autoComplete="off"
                              id="event-order-referral-code"
                              maxLength={40}
                              onChange={(event) => {
                                initialReferralOverridden.current = true;
                                referralValidationSequence.current += 1;
                                setReferralCode(event.currentTarget.value);
                                setValidatedReferral(null);
                                setReferralValidationPending(false);
                                setReferralError("");
                              }}
                              placeholder="Contoh: ARM-SPS-001"
                              value={referralCode}
                            />
                            <button className="zas-event-referral-use" disabled={referralValidationPending} onClick={() => void validateReferralCode()} type="button">
                              {referralValidationPending ? "Memeriksa..." : "Gunakan"}
                            </button>
                          </div>
                          {validatedReferral && (
                            <p className="zas-event-referral-confirmation" role="status">
                              <strong>Kode valid · {validatedReferral.fullName}</strong>
                              <span>
                                {referralPositionLabel(validatedReferral.position)} · {validatedReferral.referralCode}
                              </span>
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}
                  {referralError && (
                    <p className="zas-event-referral-error" role="alert">
                      {referralError}
                    </p>
                  )}
                  {!usesSmartReferralSearch && (
                    <p className="zas-event-referral-note">
                      Referral diperlukan untuk pendaftaran saat ini. Pilih nama PIC / Tim Referral atau gunakan satu kode referral.
                    </p>
                  )}
                </section>
                {usesSmartReferralSearch ? (
                  <input
                    name="salesMemberId"
                    type="hidden"
                    value={selectedSeller?.id ?? validatedReferral?.memberId ?? ""}
                  />
                ) : (
                  <>
                    {referralMethod === "seller" && <input name="salesMemberId" type="hidden" value={selectedSeller?.id ?? ""} />}
                    {referralMethod === "code" && <input name="referralCode" type="hidden" value={referralCode} />}
                  </>
                )}
                <div className="zas-event-form-field zas-event-form-business-comment">
                  <label htmlFor="event-order-business-comment">Komentar tentang Bisnis</label>
                  <textarea
                    id="event-order-business-comment"
                    maxLength={2000}
                    name="businessComment"
                    onChange={updateValue}
                    placeholder="Ceritakan tentang bisnis Anda, bidang usaha, peluang kolaborasi, atau pendapat Anda tentang Zamzameena..."
                    rows={4}
                    value={values.businessComment}
                  />
                </div>
                <div className="zas-registration-honeypot" aria-hidden="true">
                  <label htmlFor="event-order-website">Leave this field empty</label>
                  <input autoComplete="off" id="event-order-website" name="website" tabIndex={-1} />
                </div>
                <p className="zas-event-privacy-note">Data digunakan untuk mengelola pendaftaran dan pencocokan identitas saat acara. Peserta cukup membawa KTP asli saat hadir.</p>
                <label className="zas-event-order-consent" htmlFor="event-order-consent">
                  <input checked={agreedToPrivacy} id="event-order-consent" name="agreedToPrivacy" onChange={(event) => setAgreedToPrivacy(event.currentTarget.checked)} required type="checkbox" />
                  <span>Saya menyetujui penggunaan data untuk administrasi pendaftaran event.</span>
                </label>
                <button className="zas-event-button" disabled={pending} type="submit">
                  {pending ? "Memproses registrasi..." : isFree ? "Konfirmasi Kehadiran" : "Registrasi"}
                  <span aria-hidden="true">↗</span>
                </button>
              </form>

              {!usesSmartReferralSearch && (
                <div className="zas-event-order-flow">
                  <p className="zas-event-eyebrow">ALUR PEMBAYARAN</p>
                  <ol>
                    {["Lakukan registrasi dan terima invoice", "Transfer sesuai invoice", "Kirim bukti transfer via WhatsApp resmi", "Verifikasi pembayaran oleh admin", "Status PAID setelah disetujui admin", "Ambil undangan fisik saat acara"].map(
                      (step) => (
                        <li key={step}>{step}</li>
                      ),
                    )}
                  </ol>
                </div>
              )}
              {!isFree && (
                <p className="zas-event-privacy-note">
                  Bukti transfer dikirim melalui WhatsApp resmi admin. Tidak perlu mengirim foto KTP; peserta cukup membawa KTP asli saat menghadiri acara. Status PAID hanya diberikan setelah verifikasi manual admin.
                </p>
              )}
            </>
          )}
        </section>
        <PaymentAccountCard />
        {usesSmartReferralSearch && state.registrationNumber && state.invoiceNumber && (
          <section aria-labelledby="zas-event-payment-steps-heading" className="zas-event-payment-steps">
            <h3 id="zas-event-payment-steps-heading">ALUR PEMBAYARAN</h3>
            <ol>
              {PAYMENT_FLOW_STEPS.map((step) => (
                <li key={step.number}>
                  <span className="zas-event-payment-step-icon">{step.icon}</span>
                  <div className="zas-event-payment-step-content">
                    <div className="zas-event-payment-step-heading">
                      <span className="zas-event-payment-step-number">{step.number}</span>
                      <strong>{step.title}</strong>
                    </div>
                    <p>{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>

      <aside aria-label="Preview invoice" className="zas-event-order-summary zas-invoice-preview">
        <div className="zas-invoice-preview-header">
          <p className="zas-invoice-brand">ZAMZAMEENA AINSA SYNERGY</p>
          <h2>INVOICE</h2>
        </div>
        <div className="zas-invoice-number">
          <span>Invoice Number</span>
          <strong>{state.invoiceNumber ?? "Dibuat setelah registrasi berhasil"}</strong>
        </div>
        <dl className="zas-invoice-details">
          <div>
            <dt>Issue Date</dt>
            <dd>{formatInvoiceDate(state.invoicePreview?.issuedAt)}</dd>
          </div>
          <div>
            <dt>Nama peserta</dt>
            <dd>{(state.invoicePreview?.participantName ?? values.fullName) || "Menunggu data peserta"}</dd>
          </div>
          <div>
            <dt>Email peserta</dt>
            <dd>{(state.invoicePreview?.participantEmail ?? values.email) || "Menunggu data peserta"}</dd>
          </div>
          <div>
            <dt>Nama event</dt>
            <dd>{state.invoicePreview?.eventName ?? eventName}</dd>
          </div>
          <div>
            <dt>Pilihan paket</dt>
            <dd>{state.invoicePreview?.ticketName ?? ticket.name}</dd>
          </div>
          {state.registrationNumber && (
            <div>
              <dt>Nomor registrasi</dt>
              <dd>{state.registrationNumber}</dd>
            </div>
          )}
        </dl>
        <div className="zas-invoice-amount">
          <span>Harga setelah diskon</span>
          <strong>{state.invoicePreview ? formatPrice(state.invoicePreview.discountedAmount, state.invoicePreview.currency) : price}</strong>
        </div>
        {state.invoiceId &&
          state.invoicePreview?.transferCode !== null &&
          state.invoicePreview?.transferCode !== undefined && (
            <div className="zas-invoice-amount">
              <span>Kode unik transfer</span>
              <strong>{String(state.invoicePreview.transferCode).padStart(3, "0")}</strong>
            </div>
          )}
        <div className="zas-invoice-total">
          <span>Total transfer</span>
          <strong>
            {state.invoicePreview
              ? formatPrice(state.invoicePreview.amountDue, state.invoicePreview.currency)
              : state.invoiceId
                ? "Tersedia di invoice resmi"
                : price}
          </strong>
        </div>
        {state.invoiceId && (
          <p className="zas-invoice-note" role="note">
            Pastikan nominal transfer sama persis dengan total transfer pada invoice.
          </p>
        )}
        <div className="zas-invoice-payment-status">
          <span>Status pembayaran</span>
          <strong className={state.invoicePreview?.status === "paid" ? "is-paid" : ""}>{state.invoicePreview?.status === "paid" ? "PAID" : state.invoiceNumber ? "UNPAID" : "Belum diterbitkan"}</strong>
        </div>
        {state.invoiceId && (
          <a className="zas-invoice-download" href={`/participant/invoices/${state.invoiceId}/download`}>
            Unduh Invoice PDF <span aria-hidden="true">↓</span>
          </a>
        )}
        {!state.invoiceId && <p className="zas-invoice-note">Pratinjau ini mengikuti data form. Invoice resmi dan nomor invoice diterbitkan oleh backend setelah registrasi berhasil.</p>}
        <a className="zas-invoice-back-link" href={backHref}>
          Kembali ke akses peserta
        </a>
      </aside>
    </div>
  );
}
