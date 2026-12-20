"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatAmount, formatDate, StatePill } from "./ui";
import type { PaymentTimeline } from "../lib/api";

function activeWork(timeline: PaymentTimeline | null) {
  if (!timeline) return true;
  if (["CREATED", "PROCESSING"].includes(timeline.payment.state)) return true;
  if (timeline.payment.state === "UNKNOWN") {
    return timeline.reconciliation_jobs.some((job) =>
      ["PENDING", "PROCESSING"].includes(job.status),
    );
  }
  return false;
}

const returnDestinations: Record<string, { href: string; label: string }> = {
  payments: { href: "/payments", label: "Back to payments" },
  reconciliation: { href: "/reconciliation", label: "Back to reconciliation" },
  callbacks: { href: "/callbacks", label: "Back to callbacks" },
  jobs: { href: "/jobs", label: "Back to durable jobs" },
  simulator: { href: "/simulator", label: "Back to scenario simulator" },
  demo: { href: "/demo", label: "Back to guided demo" },
};

export function LivePaymentDetail({ id, from }: { id: string; from?: string }) {
  const [timeline, setTimeline] = useState<PaymentTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [polling, setPolling] = useState(true);
  const inFlight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollingAllowed = useRef(true);

  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const response = await fetch(`/api/backend/payments/${encodeURIComponent(id)}/timeline`, {
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) {
        const detail = body.detail ?? body;
        setError(detail.message ?? "The payment timeline could not be loaded.");
      } else {
        setTimeline(body as PaymentTimeline);
        setError(null);
        setLastUpdated(new Date());
      }
    } catch {
      setError("Live update temporarily unavailable; showing the last confirmed data.");
    } finally {
      setLoading(false);
      inFlight.current = false;
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;

    const schedule = () => {
      if (cancelled || document.hidden || !pollingAllowed.current) return;
      timer.current = setTimeout(async () => {
        await refresh();
        if (!cancelled) schedule();
      }, 1000);
    };

    timer.current = setTimeout(() => {
      refresh().finally(() => {
        if (!cancelled) schedule();
      });
    }, 0);

    const onVisibility = () => {
      if (document.hidden) {
        if (timer.current) clearTimeout(timer.current);
        setPolling(false);
      } else {
        setPolling(true);
        refresh();
        schedule();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  useEffect(() => {
    if (timeline && !activeWork(timeline)) {
      pollingAllowed.current = false;
      if (timer.current) clearTimeout(timer.current);
    } else if (timeline) {
      pollingAllowed.current = true;
    }
  }, [timeline]);

  const returnDestination =
    from && returnDestinations[from]
      ? returnDestinations[from]
      : { href: "/payments", label: "Back to payments" };

  return (
    <div className="live-detail">
      <div className="polling-bar" role="status" aria-live="polite">
        <Link className="timeline-return-link" href={returnDestination.href} aria-label={returnDestination.label}>
          ← {returnDestination.label}
        </Link>
        <span className={polling && activeWork(timeline) && !error ? "live-indicator" : "live-indicator live-indicator-offline"} />
        <span>{polling && activeWork(timeline) ? "Polling live payment data" : "Polling stopped"}</span>
        <span>{lastUpdated ? `Last updated ${lastUpdated.toLocaleTimeString()}` : "Awaiting first update"}</span>
        <button type="button" className="inline-button" onClick={refresh}>Refresh now</button>
      </div>
      {error ? (
        <div className="error-banner" role="alert">
          <strong>{timeline ? "Stale or temporary data" : "Payment unavailable"}</strong>
          <span>{error}</span>
        </div>
      ) : null}
      {loading && !timeline ? (
        <section className="panel placeholder-panel"><strong>Loading payment timeline…</strong></section>
      ) : timeline ? (
        <>
          <section className="panel detail-summary">
            <div>
              <span className="metric-label">Amount</span>
              <strong>{formatAmount(timeline.payment.amount_minor, timeline.payment.currency)}</strong>
            </div>
            <div><span className="metric-label">Merchant</span><strong>{timeline.payment.merchant_id}</strong></div>
            <div><span className="metric-label">State</span><StatePill state={timeline.payment.state} /></div>
            <div><span className="metric-label">Updated</span><strong>{formatDate(timeline.payment.updated_at)}</strong></div>
            <div><span className="metric-label">Currency</span><strong>{timeline.payment.currency}</strong></div>
            <div><span className="metric-label">Idempotency key</span><strong>{timeline.payment.idempotency_key}</strong></div>
          </section>

          <section className={`panel state-explanation state-explanation-${timeline.payment.state.toLowerCase()}`}>
            <strong>
              {timeline.payment.state === "SUCCEEDED" ? "Outcome confirmed" :
               timeline.payment.state === "FAILED" ? "Definitive failure" :
               timeline.payment.state === "UNKNOWN" ? "Outcome unresolved" :
               timeline.payment.state === "PROCESSING" ? "Provider processing" :
               "Payment created"}
            </strong>
            <p>
              {timeline.payment.state === "SUCCEEDED" ? "The provider or reconciliation evidence has confirmed a successful outcome." :
               timeline.payment.state === "FAILED" ? "Definitive provider evidence shows that the payment was declined or not accepted." :
               timeline.payment.state === "UNKNOWN" ? "The original provider response was uncertain. Reconciliation investigates only the original attempt." :
               timeline.payment.state === "PROCESSING" ? "The durable worker is executing or awaiting the provider attempt." :
               "The payment intent exists and awaits durable provider processing."}
            </p>
          </section>

          <div className="detail-grid">
            <section className="panel">
              <div className="panel-heading"><div><h2>State timeline</h2><p>Persisted state transitions</p></div></div>
              {timeline.transitions.length ? (
                <ol className="timeline">
                  {timeline.transitions.map((transition) => (
                    <li key={transition.id}>
                      <span className={`timeline-marker marker-${transition.to_state.toLowerCase()}`} />
                      <div className="timeline-content">
                        <div className="timeline-state"><strong>{transition.to_state}</strong><time>{formatDate(transition.occurred_at)}</time></div>
                        <p>{transition.reason}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : <div className="empty-state"><strong>No transitions</strong></div>}
            </section>

            <section className="panel">
              <div className="panel-heading"><div><h2>Provider attempts</h2><p>Evidence-backed attempt history</p></div></div>
              {timeline.attempts.length ? (
                <div className="activity-list">
                  {timeline.attempts.map((attempt) => (
                    <article className="activity-card" key={attempt.id}>
                      <div className="activity-heading"><strong>{attempt.provider_name}</strong><StatePill state={attempt.status} /></div>
                      <p>{attempt.provider_reference ?? "No provider reference"}</p>
                      {attempt.error_message ? <small className="error-copy">{attempt.error_message}</small> : null}
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><strong>No attempts</strong></div>}
            </section>
          </div>

          <div className="detail-grid">
            <section className="panel">
              <div className="panel-heading"><div><h2>Provider events</h2><p>Authenticated callback evidence</p></div></div>
              {timeline.provider_events.length ? (
                <div className="activity-list">
                  {timeline.provider_events.map((event) => (
                    <article className="activity-card" key={event.id}>
                      <div className="activity-heading"><strong>{event.event_type}</strong><span>{event.processing_result ?? "Received"}</span></div>
                      <p>{event.provider_name} · {event.provider_reference ?? "No reference"}</p>
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><strong>No provider events</strong></div>}
            </section>

            <section className="panel">
              <div className="panel-heading"><div><h2>Reconciliation</h2><p>Durable recovery work</p></div></div>
              {timeline.reconciliation_jobs.length ? (
                <div className="activity-list">
                  {timeline.reconciliation_jobs.map((job) => (
                    <article className="activity-card" key={job.id}>
                      <div className="activity-heading"><strong>{job.status}</strong><span>{job.retry_count}/{job.max_retries} retries</span></div>
                      <p>Next: {formatDate(job.available_at)}</p>
                      {job.last_error ? <small className="error-copy">{job.last_error}</small> : null}
                    </article>
                  ))}
                </div>
              ) : <div className="empty-state"><strong>No reconciliation scheduled</strong></div>}
            </section>
          </div>

          <section className="panel">
            <div className="panel-heading"><div><h2>Provider simulation evidence</h2><p>Persisted synthetic provider transaction record</p></div></div>
            {timeline.provider_simulation_evidence.length ? (
              <div className="activity-list evidence-list">
                {timeline.provider_simulation_evidence.map((evidence) => (
                  <article className="activity-card" key={evidence.provider_reference}>
                    <div className="activity-heading">
                      <strong>{evidence.provider_name}</strong>
                      <span className={`state-pill state-${evidence.outcome.toLowerCase()}`}>{evidence.outcome}</span>
                    </div>
                    <p>{evidence.provider_reference} · Scenario {evidence.scenario}</p>
                    <small>{evidence.accepted === null ? "Acceptance state: not reported" : `Accepted: ${evidence.accepted ? "yes" : "no"}`} · Status queries: {evidence.status_query_count}</small>
                  </article>
                ))}
              </div>
            ) : <div className="empty-state"><strong>No provider transaction evidence</strong></div>}
          </section>
        </>
      ) : null}
    </div>
  );
}
