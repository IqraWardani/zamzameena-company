"use client";

import { useEffect, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import styles from "./article-share.module.css";

type ArticleShareProps = {
  articleTitle: string;
  articleUrl: string;
};

type ShareFeedback = {
  type: "success" | "error";
  message: string;
};

function copyWithFallback(value: string): boolean {
  const textarea = document.createElement("textarea");
  const activeElement =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

  textarea.value = value;
  textarea.readOnly = true;
  textarea.tabIndex = -1;
  textarea.setAttribute("aria-hidden", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.width = "1px";
  textarea.style.height = "1px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);

  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
    activeElement?.focus({ preventScroll: true });
  }
}

export function ArticleShare({ articleTitle, articleUrl }: ArticleShareProps) {
  const [feedback, setFeedback] = useState<ShareFeedback | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const timeout = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copyArticleUrl() {
    let copied = false;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(articleUrl);
        copied = true;
      } else {
        copied = copyWithFallback(articleUrl);
      }
    } catch {
      copied = copyWithFallback(articleUrl);
    }

    setFeedback(
      copied
        ? { type: "success", message: "Link artikel berhasil disalin" }
        : {
            type: "error",
            message: "Gagal menyalin link artikel. Silakan coba lagi.",
          },
    );
  }

  const facebookUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(articleUrl)}`;
  const whatsappMessage = `${articleTitle} - ${articleUrl}`;
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappMessage)}`;

  return (
    <div aria-label="Bagikan artikel" className={styles.share} role="group">
      <span className={styles.shareLabel}>Bagikan:</span>
      <div className={styles.shareActions}>
        <a
          className={`${styles.shareButton} ${styles.facebook}`}
          href={facebookUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          <svg
            aria-hidden="true"
            className={styles.facebookIcon}
            viewBox="0 0 24 24"
          >
            <path d="M13.5 21v-8.2h2.8l.4-3.2h-3.2V7.5c0-.9.3-1.5 1.6-1.5h1.7V3.1c-.3 0-1.4-.1-2.6-.1-2.6 0-4.4 1.6-4.4 4.5v2.1H7v3.2h2.8V21h3.7Z" />
          </svg>
          <span>Facebook</span>
        </a>
        <a
          className={`${styles.shareButton} ${styles.whatsapp}`}
          href={whatsappUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          <MessageCircle aria-hidden="true" size={16} strokeWidth={2.2} />
          <span>WhatsApp</span>
        </a>
        <button
          className={`${styles.shareButton} ${styles.copyLink}`}
          onClick={copyArticleUrl}
          type="button"
        >
          {feedback?.type === "success" ? (
            <Check aria-hidden="true" size={16} />
          ) : (
            <Copy aria-hidden="true" size={16} />
          )}
          <span>Salin Link</span>
        </button>
      </div>
      {feedback && (
        <span
          aria-live={feedback.type === "success" ? "polite" : "assertive"}
          className={`${styles.feedback} ${styles[feedback.type]}`}
          role={feedback.type === "success" ? "status" : "alert"}
        >
          {feedback.message}
        </span>
      )}
    </div>
  );
}
