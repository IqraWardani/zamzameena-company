"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function SalesMemberDialog({
  children,
  description,
  title,
  triggerLabel,
  triggerClassName = "zas-admin-secondary-button",
}: {
  children: ReactNode;
  description?: string;
  title: string;
  triggerLabel: string;
  triggerClassName?: string;
}) {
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
      <button className={triggerClassName} onClick={() => setIsOpen(true)} type="button">
        {triggerLabel}
      </button>
      {isOpen && (
        <div className="zas-sales-dialog-backdrop" onMouseDown={() => setIsOpen(false)}>
          <section
            aria-describedby={description ? "sales-member-dialog-description" : undefined}
            aria-labelledby="sales-member-dialog-title"
            aria-modal="true"
            className="zas-sales-dialog"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header className="zas-sales-dialog-header">
              <div>
                <h2 id="sales-member-dialog-title">{title}</h2>
                {description && <p id="sales-member-dialog-description">{description}</p>}
              </div>
              <button
                aria-label="Tutup dialog"
                className="zas-sales-dialog-close"
                onClick={() => setIsOpen(false)}
                ref={closeButtonRef}
                type="button"
              >
                Tutup
              </button>
            </header>
            <div className="zas-sales-dialog-content">{children}</div>
          </section>
        </div>
      )}
    </>
  );
}
