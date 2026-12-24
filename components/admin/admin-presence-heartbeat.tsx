"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ADMIN_PRESENCE_HEARTBEAT_INTERVAL_MS } from "@/lib/admin/presence-constants";

const PRESENCE_ENDPOINT = "/api/admin/presence";
const SESSION_ID_PATTERN = /^[a-f0-9]{64}$/;

type PresencePayload = {
  action: "start" | "heartbeat" | "end";
  sessionId?: string;
};

async function createPresenceSession(): Promise<string | null> {
  try {
    const response = await fetch(PRESENCE_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start" } satisfies PresencePayload),
    });
    if (response.status === 401) return null;
    if (!response.ok) throw new Error("Presence session could not be started.");
    const body: unknown = await response.json();
    if (
      typeof body !== "object" ||
      body === null ||
      !("sessionId" in body) ||
      typeof body.sessionId !== "string" ||
      !SESSION_ID_PATTERN.test(body.sessionId)
    ) {
      throw new Error("Presence session response was invalid.");
    }
    return body.sessionId;
  } catch {
    console.error("Admin presence session could not be started.");
    return null;
  }
}

async function sendPresenceAction(
  action: "heartbeat" | "end",
  sessionId: string,
): Promise<number> {
  const response = await fetch(PRESENCE_ENDPOINT, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, sessionId } satisfies PresencePayload),
  });
  return response.status;
}

function dispatchPresenceUpdate(): void {
  window.dispatchEvent(new Event("zas-admin-presence-updated"));
}

export function AdminPresenceHeartbeat() {
  const pathname = usePathname();
  const [sessionId, setSessionId] = useState<string | null>(null);
  const starting = useRef(false);

  useEffect(() => {
    if (pathname === "/admin/login" || sessionId || starting.current) return;
    starting.current = true;
    void createPresenceSession()
      .then((nextSessionId) => {
        if (nextSessionId) {
          setSessionId(nextSessionId);
          dispatchPresenceUpdate();
        }
      })
      .finally(() => {
        starting.current = false;
      });
  }, [pathname, sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    let requestInFlight = false;
    const interval = window.setInterval(() => {
      if (requestInFlight) return;
      requestInFlight = true;
      void sendPresenceAction("heartbeat", sessionId)
        .then(async (status) => {
          if (status === 404) {
            const replacementId = await createPresenceSession();
            setSessionId(replacementId);
            if (replacementId) dispatchPresenceUpdate();
          } else if (status === 401) {
            setSessionId(null);
          } else if (status < 200 || status >= 300) {
            console.error("Admin presence heartbeat was rejected.");
          }
        })
        .catch(() => {
          console.error("Admin presence heartbeat failed.");
        })
        .finally(() => {
          requestInFlight = false;
        });
    }, ADMIN_PRESENCE_HEARTBEAT_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const pendingLogoutForms = new WeakSet<HTMLFormElement>();
    const handleLogout = (event: Event) => {
      const form = event.target;
      if (
        !(form instanceof HTMLFormElement) ||
        !form.hasAttribute("data-admin-logout")
      ) {
        return;
      }
      if (pendingLogoutForms.has(form)) {
        pendingLogoutForms.delete(form);
        return;
      }

      event.preventDefault();
      const submitter = (event as SubmitEvent).submitter;
      void sendPresenceAction("end", sessionId)
        .then((status) => {
          if (status < 200 || status >= 300) {
            console.error("Admin presence session could not be ended before logout.");
          }
        })
        .catch(() => {
          console.error("Admin presence session could not be ended before logout.");
        })
        .finally(() => {
          pendingLogoutForms.add(form);
          if (
            submitter instanceof HTMLButtonElement ||
            submitter instanceof HTMLInputElement
          ) {
            form.requestSubmit(submitter);
          } else {
            form.requestSubmit();
          }
          setSessionId(null);
        });
    };

    document.addEventListener("submit", handleLogout, true);
    return () => document.removeEventListener("submit", handleLogout, true);
  }, [sessionId]);

  return null;
}
