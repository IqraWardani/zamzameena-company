"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type FormEvent,
} from "react";
import { getPublicEventPath } from "@/lib/public-events/public";

function subscribeToLocation(): () => void {
  return () => {};
}

function getLocationOrigin(): string {
  return window.location.origin;
}

function getServerOrigin(): string {
  return "";
}

export type ReferralCenterEvent = {
  slug: string;
  name: string;
  subtitle: string;
  registrationStatus: "open" | "upcoming" | "closed";
  ticketCode: string | null;
  keyVisualUrl: string | null;
};

type ReferralSeller = {
  id: string;
  fullName: string;
  position: string;
  region: string;
  referralCode: string;
};

function isReferralSeller(value: unknown): value is ReferralSeller {
  return Boolean(
    value &&
      typeof value === "object" &&
      "id" in value && typeof value.id === "string" &&
      "fullName" in value && typeof value.fullName === "string" &&
      "position" in value && typeof value.position === "string" &&
      "region" in value && typeof value.region === "string" &&
      "referralCode" in value && typeof value.referralCode === "string",
  );
}

function positionLabel(position: string): string {
  switch (position) {
    case "director": return "Direktur Pemasaran";
    case "arm": return "ARM";
    case "marketing": return "Marketing";
    case "branch_manager": return "Kepala Cabang";
    case "sales": return "Sales";
    default: return "Anggota tim referral";
  }
}

function registrationStatusLabel(status: ReferralCenterEvent["registrationStatus"]): string {
  switch (status) {
    case "open": return "Pendaftaran dibuka";
    case "upcoming": return "Segera dibuka";
    case "closed": return "Pendaftaran ditutup";
  }
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback if Clipboard API is restricted.
    }
  }

  if (typeof document === "undefined") return false;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function ReferralLinkSearch({
  eventName,
  eventSlug,
  ticketCode,
}: {
  eventName: string;
  eventSlug: string;
  ticketCode: string | null;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferralSeller[]>([]);
  const [selected, setSelected] = useState<ReferralSeller | null>(null);
  const [message, setMessage] = useState("");
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState("");
  const debounceTimerRef = useRef<number | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const origin = useSyncExternalStore(
    subscribeToLocation,
    getLocationOrigin,
    getServerOrigin,
  );

  const executeSearch = useCallback(
    async (term: string, autoSelect: boolean) => {
      requestControllerRef.current?.abort();
      const controller = new AbortController();
      requestControllerRef.current = controller;

      setSearching(true);
      setSearchError("");

      try {
        const params = new URLSearchParams({ eventSlug, q: term });
        const response = await fetch(`/api/referrals/search?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const payload: unknown = await response.json();
        const members =
          response.ok &&
          payload &&
          typeof payload === "object" &&
          "members" in payload &&
          Array.isArray(payload.members)
            ? payload.members.filter(isReferralSeller)
            : [];

        if (autoSelect && members.length > 0) {
          const normalizedTerm = term.toLowerCase();
          const exactCodeMatch = members.find(
            (member) => member.referralCode.toLowerCase() === normalizedTerm,
          );
          const directMatch = exactCodeMatch ?? (members.length === 1 ? members[0] : null);
          if (directMatch) {
            setSelected(directMatch);
            setQuery(directMatch.fullName);
            setResults([]);
            setHasSearched(true);
            return;
          }
        }

        setResults(members);
        setHasSearched(true);
      } catch {
        if (!controller.signal.aborted) {
          setSearchError("Pencarian belum dapat dilakukan. Silakan coba kembali.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    },
    [eventSlug],
  );

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || selected) return;

    debounceTimerRef.current = window.setTimeout(() => {
      void executeSearch(term, false);
    }, 250);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      requestControllerRef.current?.abort();
    };
  }, [executeSearch, query, selected]);

  function referralUrl(seller: ReferralSeller) {
    return `${origin}${getPublicEventPath(
      eventSlug,
      "order",
      ticketCode ?? undefined,
      seller.referralCode,
    )}`;
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const term = query.trim();
    setMessage("");
    if (term.length < 2) {
      setSelected(null);
      setResults([]);
      setHasSearched(false);
      setSearching(false);
      setSearchError("Masukkan minimal 2 karakter nama atau kode referral.");
      return;
    }

    if (selected) return;
    void executeSearch(term, true);
  }

  const selectedReferralUrl =
    selected && ticketCode && origin
      ? referralUrl(selected)
      : "";
  const shareText = selected
    ? `Halo! Saya ingin mengajak Anda bergabung di ${eventName}.\n\nSilakan lakukan pendaftaran melalui link referral saya berikut:\n\n${selectedReferralUrl}`
    : "";
  const whatsappUrl = selected
    ? `https://wa.me/?text=${encodeURIComponent(shareText)}`
    : "";

  async function copyReferralLink() {
    if (!selectedReferralUrl) return;
    const copied = await copyTextToClipboard(selectedReferralUrl);
    setMessage(
      copied
        ? "Link referral berhasil disalin."
        : "Link tidak dapat disalin. Salin link yang tampil secara manual.",
    );
  }

  async function shareReferralLink() {
    if (!selected || !selectedReferralUrl) return;

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: eventName,
          text: shareText,
          url: selectedReferralUrl,
        });
        setMessage("Link referral berhasil dibagikan.");
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }

    const popup = window.open(whatsappUrl, "_blank", "noopener,noreferrer");
    if (popup) {
      setMessage("Membuka WhatsApp untuk membagikan link referral.");
      return;
    }

    const copied = await copyTextToClipboard(selectedReferralUrl);
    setMessage(
      copied
        ? "Fitur bagikan tidak tersedia di browser ini. Link referral berhasil disalin."
        : "Fitur bagikan tidak tersedia. Salin link yang tampil secara manual.",
    );
  }

  return (
    <div className="zas-referral-search">
      <div className="zas-referral-step-header">
        <h2>LINK PENJUALAN</h2>
        <p>Masukkan nama atau kode referral Anda.</p>
      </div>

      <form className="zas-referral-search-form" onSubmit={handleSearchSubmit}>
        <label htmlFor="referral-seller-search">Nama atau Kode Referral</label>
        <div className="zas-referral-search-controls">
          <input
            autoComplete="off"
            id="referral-seller-search"
            maxLength={80}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setQuery(value);
              setSelected(null);
              setResults([]);
              setSearching(value.trim().length >= 2);
              setMessage("");
              setSearchError("");
              setHasSearched(false);
            }}
            placeholder="Ketik nama PIC atau kode referral"
            value={query}
          />
          <button
            className="zas-referral-search-submit"
            disabled={searching}
            type="submit"
          >
            {searching ? "MENCARI..." : "CARI"}
          </button>
        </div>
      </form>

      {query.trim().length < 2 && !searchError && (
        <p className="zas-referral-help">
          Masukkan minimal 2 karakter nama atau kode referral anggota aktif.
        </p>
      )}
      {results.length > 0 && (
        <ul className="zas-referral-results">
          {results.map((seller) => (
            <li key={seller.id}>
              <button
                onClick={() => {
                  setSelected(seller);
                  setQuery(seller.fullName);
                  setResults([]);
                  setSearching(false);
                  setMessage("");
                  setSearchError("");
                }}
                type="button"
              >
                <strong>{seller.fullName}</strong>
                <span>
                  {positionLabel(seller.position)}
                  {seller.region ? ` · ${seller.region}` : ""}
                  {` · ${seller.referralCode}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {searching && <p className="zas-referral-help" role="status">Mencari PIC / Tim Referral...</p>}
      {searchError && <p className="zas-referral-status is-error" role="alert">{searchError}</p>}
      {query.trim().length >= 2 &&
        hasSearched &&
        !searching &&
        !searchError &&
        !results.length &&
        !selected && (
        <p className="zas-referral-help">Tidak ada anggota aktif yang cocok.</p>
      )}
      {selected && (
        <section className="zas-referral-result" aria-live="polite">
          <p className="zas-referral-result-eyebrow">LINK REFERRAL ANDA</p>
          <dl className="zas-referral-pic-details">
            <div>
              <dt>Nama PIC</dt>
              <dd>
                <strong>{selected.fullName}</strong>
                <span>
                  {positionLabel(selected.position)}
                  {selected.region ? ` · ${selected.region}` : ""}
                </span>
              </dd>
            </div>
            <div>
              <dt>Kode Referral</dt>
              <dd>
                <code>{selected.referralCode}</code>
              </dd>
            </div>
          </dl>
          {ticketCode ? (
            <div className="zas-referral-link-box">
              <label htmlFor="personal-referral-link">LINK PENJUALAN</label>
              <input
                id="personal-referral-link"
                readOnly
                value={selectedReferralUrl}
              />
              <div className="zas-referral-actions">
                <button
                  className="zas-referral-copy-button"
                  onClick={copyReferralLink}
                  type="button"
                >
                  SALIN LINK
                </button>
                <button
                  className="zas-referral-share-button"
                  onClick={shareReferralLink}
                  type="button"
                >
                  BAGIKAN
                </button>
              </div>
            </div>
          ) : (
            <p className="zas-referral-help">
              Akses peserta belum tersedia, jadi link referral untuk halaman registrasi belum dapat dibuat.
            </p>
          )}
        </section>
      )}
      {message && <p className="zas-referral-status" role="status">{message}</p>}
    </div>
  );
}

export function ReferralCenter({ events }: { events: ReferralCenterEvent[] }) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const selectedEvent = events.find((item) => item.slug === selectedSlug) ?? null;

  if (!selectedEvent) {
    return (
      <section aria-labelledby="referral-select-event-title" className="zas-referral-step">
        <div className="zas-referral-step-header">
          <h2 id="referral-select-event-title">PILIH EVENT</h2>
          <p>Pilih event yang ingin Anda promosikan.</p>
        </div>

        <div className="zas-referral-event-grid">
          {events.map((event) => (
            <article
              className={`zas-referral-event-card${event.keyVisualUrl ? " has-kv" : ""}`}
              key={event.slug}
              style={
                event.keyVisualUrl
                  ? ({
                      "--zas-referral-card-kv": `url("${event.keyVisualUrl}")`,
                    } as CSSProperties)
                  : undefined
              }
            >
              <div className="zas-referral-event-card-body">
                <span className={`zas-referral-event-badge is-${event.registrationStatus}`}>
                  {registrationStatusLabel(event.registrationStatus)}
                </span>
                <h3>{event.name}</h3>
                {event.subtitle && (
                  <p className="zas-referral-event-meta">{event.subtitle}</p>
                )}
              </div>
              <button
                className="zas-referral-select-button"
                onClick={() => setSelectedSlug(event.slug)}
                type="button"
              >
                PILIH EVENT
              </button>
            </article>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="zas-referral-active-flow">
      <section aria-label="Event terpilih" className="zas-referral-selected-event">
        <div className="zas-referral-selected-event-info">
          <p className="zas-referral-selected-badge">✓ Event dipilih</p>
          <h2>{selectedEvent.name}</h2>
          {selectedEvent.subtitle && (
            <p className="zas-referral-event-meta">{selectedEvent.subtitle}</p>
          )}
        </div>
        <button
          className="zas-referral-change-button"
          onClick={() => setSelectedSlug(null)}
          type="button"
        >
          GANTI EVENT
        </button>
      </section>

      <ReferralLinkSearch
        eventName={selectedEvent.name}
        eventSlug={selectedEvent.slug}
        key={selectedEvent.slug}
        ticketCode={selectedEvent.ticketCode}
      />
    </div>
  );
}
