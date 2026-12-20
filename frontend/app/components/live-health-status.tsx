"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { formatStatusLabel } from "./ui";

type Health = {
  status: string;
  api: string;
  database: string;
  worker: string;
};

export function LiveHealthStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  const inFlight = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const response = await fetch("/api/backend/ready", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setHealth({
          status: "not_ready",
          api: body.api ?? "unknown",
          database: body.database ?? "unavailable",
          worker: body.worker ?? "unknown",
        });
        setOffline(true);
        return;
      }
      setHealth(body as Health);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const schedule = () => {
      if (cancelled || document.hidden) return;
      timer = setTimeout(async () => {
        await refresh();
        if (!cancelled) schedule();
      }, 10000);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
      } else {
        timer = setTimeout(async () => {
          await refresh();
          if (!cancelled) schedule();
        }, 0);
      }
    };

    timer = setTimeout(async () => {
      await refresh();
      if (!cancelled) schedule();
    }, 0);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const ready =
    !offline &&
    health?.api === "ready" &&
    health.database === "ready" &&
    health.worker === "ready";

  return (
    <div className={`topbar-status${ready ? "" : " topbar-status-warning"}`} role="status" aria-live="polite">
      <span className={ready ? "live-indicator" : "live-indicator live-indicator-offline"} />
      <span>
        {ready
          ? "API · DB · Worker Ready"
          : offline
                ? "Health Unavailable"
                : health?.database === "ready" && health.worker === "stale"
                  ? "API Ready · Database Ready · Worker Stale"
                  : `API ${formatStatusLabel(health?.api)} · Database ${formatStatusLabel(health?.database)} · Worker ${formatStatusLabel(health?.worker)}`}
      </span>
    </div>
  );
}
