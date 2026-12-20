"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function OverviewLiveRefresh() {
  const inFlight = useRef(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const router = useRouter();

  const refresh = useCallback(async () => {
    if (inFlight.current || document.hidden) return;
    inFlight.current = true;
    try {
      const response = await fetch("/api/backend/operations/summary", { cache: "no-store" });
      if (!response.ok) return;
      await response.json();
      setLastRefresh(new Date());
      router.refresh();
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
      {lastRefresh ? `Overview checked ${lastRefresh.toLocaleTimeString()}` : "Overview refreshes every 15 seconds"}
    </span>
  );
}
