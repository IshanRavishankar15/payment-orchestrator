"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

export function ReconciliationLiveRefresh() {
  const router = useRouter();
  const inFlight = useRef(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const response = await fetch("/api/backend/reconciliation?limit=50&offset=0", { cache: "no-store" });
      if (!response.ok) {
        setOffline(true);
        return;
      }
      await response.json();
      setOffline(false);
      setLastRefresh(new Date());
      router.refresh();
    } catch {
      setOffline(true);
    } finally {
      inFlight.current = false;
    }
  }, [router]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const schedule = () => {
      if (cancelled || document.hidden) return;
      timer = setTimeout(async () => {
        await refresh();
        if (!cancelled) schedule();
      }, 15000);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (timer) clearTimeout(timer);
      } else {
        void refresh();
        schedule();
      }
    };

    schedule();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  return (
    <span className="overview-refresh-status" role="status" aria-live="polite">
      {offline
        ? "Reconciliation refresh unavailable"
        : lastRefresh
          ? `Reconciliation checked ${lastRefresh.toLocaleTimeString()}`
          : "Reconciliation refreshes every 15 seconds"}
    </span>
  );
}
