"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeading, StatePill } from "../components/ui";
import type { PaymentTimeline } from "../lib/api";

function suggestedEvent() {
  const bytes = new Uint32Array(3);
  crypto.getRandomValues(bytes);
  return `event-${Array.from(bytes, (value) => value.toString(16).padStart(8, "0")).join("")}`;
}

export default function CallbacksPage() {
  const [paymentId, setPaymentId] = useState("");
  const [timeline, setTimeline] = useState<PaymentTimeline | null>(null);
  const [providerReference, setProviderReference] = useState("");
  const [provider, setProvider] = useState("provider_a");
  const [eventId, setEventId] = useState(() => suggestedEvent());
  const [eventType, setEventType] = useState("PAYMENT_SUCCEEDED");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eligiblePayments, setEligiblePayments] = useState<PaymentTimeline["payment"][]>([]);
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/backend/payments?state=PROCESSING&limit=25&sort=updated_at_desc", { cache: "no-store" }).then((response) => response.ok ? response.json() : null),
      fetch("/api/backend/payments?state=UNKNOWN&limit=25&sort=updated_at_desc", { cache: "no-store" }).then((response) => response.ok ? response.json() : null),
    ]).then(([processing, unknown]) => {
      const items = [
        ...(processing?.items ?? []),
        ...(unknown?.items ?? []),
      ] as PaymentTimeline["payment"][];
      setEligiblePayments(Array.from(new Map(items.map((payment) => [payment.id, payment])).values()));
    }).catch(() => setEligiblePayments([]));
  }, []);

  async function loadPaymentId(id: string) {
    const selectedId = id.trim();
    if (!selectedId) {
      setError("Enter a valid payment UUID.");
      return;
    }
    setLoading(true); setTimeline(null); setError(null); setResult(null);
    try {
      const response = await fetch(`/api/backend/payments/${encodeURIComponent(selectedId)}/timeline`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail?.message ?? "Payment not found.");
      const loaded = body as PaymentTimeline;
      setTimeline(loaded);
      setLastRefreshed(new Date());
      const attempt = loaded.attempts[0];
      if (attempt) {
        setProvider(attempt.provider_name);
        setProviderReference(attempt.provider_reference ?? "");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Payment could not be loaded.");
    } finally { setLoading(false); }
  }

  async function loadPayment(event: React.FormEvent) {
    event.preventDefault();
    await loadPaymentId(paymentId);
  }

  useEffect(() => {
    const preselected = new URLSearchParams(window.location.search).get("payment_id");
    if (preselected) {
      queueMicrotask(() => {
        setPaymentId(preselected);
        void loadPaymentId(preselected);
      });
    }
  }, []);

  async function submitCallback() {
    setLoading(true); setError(null); setResult(null);
    try {
      const response = await fetch("/api/backend/simulation/callbacks/demo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider_name: provider, provider_reference: providerReference, event_id: eventId, event_type: eventType }),
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail?.message ?? "Callback could not be processed.");
      setResult(body.status);
      if (timeline) {
        const refresh = await fetch(`/api/backend/payments/${encodeURIComponent(timeline.payment.id)}/timeline`, { cache: "no-store" });
        if (refresh.ok) {
          setTimeline(await refresh.json() as PaymentTimeline);
          setLastRefreshed(new Date());
        } else {
          setError("The callback was processed, but the refreshed timeline is temporarily unavailable.");
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Callback could not be processed.");
    } finally { setLoading(false); }
  }

  const eligible = timeline?.payment.state === "PROCESSING" || timeline?.payment.state === "UNKNOWN";
  const evidenceAttempt = timeline?.attempts[0];
  const resultExplanation: Record<string, string> = {
    applied_succeeded: "The callback matched provider evidence and confirmed success.",
    applied_failed: "The callback matched provider evidence and confirmed failure.",
    duplicate: "The provider event ID was already processed; no state change occurred.",
    contradictory: "The callback conflicts with provider evidence and cannot change the payment.",
    late_event_ignored: "The callback arrived after the payment became terminal.",
    already_terminal: "The payment is already terminal and is protected from callback changes.",
    invalid_payment_state: "The callback was received outside a state eligible for callback evidence.",
    missing_provider_reference: "No provider attempt matches the supplied reference.",
  };

  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PROVIDER EVIDENCE"
        title="Callbacks"
        subtitle="Safely test how a payment provider reports success or decline evidence."
      />
      <section className="panel beginner-guide">
        <div className="panel-heading">
          <div>
            <h2>How to demonstrate a callback</h2>
            <p>Choose a payment, send one provider event, then compare the result with the timeline.</p>
          </div>
        </div>
        <ol className="guided-workflow">
          <li><span>1</span><div><strong>Choose an eligible payment</strong><p>Pick a payment with the PROCESSING or UNKNOWN state, or enter its exact payment ID.</p></div></li>
          <li><span>2</span><div><strong>Review the provider evidence</strong><p>The provider and provider reference come from the selected payment. They cannot be replaced in this demo.</p></div></li>
          <li><span>3</span><div><strong>Send and check the event</strong><p>Submit success or decline evidence. Reuse the event ID to demonstrate duplicate handling, or change it to test conflicting evidence.</p></div></li>
        </ol>
      </section>
      <div className="detail-grid">
        <form className="panel payment-form" onSubmit={loadPayment}>
          <div className="panel-heading"><div><h2>1. Select a payment</h2><p>Callbacks are useful only before a payment reaches a terminal state.</p></div></div>
          <div className="form-grid form-grid-wide">
            {eligiblePayments.length ? (
              <label>
                <span>Recent eligible payment</span>
                <select
                  value=""
                  onChange={(event) => {
                    const id = event.target.value;
                    if (id) {
                      setPaymentId(id);
                      void loadPaymentId(id);
                    }
                  }}
                >
                  <option value="">Choose processing or unknown payment</option>
                  {eligiblePayments.map((payment) => (
                    <option value={payment.id} key={payment.id}>
                      {payment.id.slice(0, 8)} · {payment.state} · {payment.merchant_id}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label><span>Payment ID</span><input value={paymentId} onChange={(event) => setPaymentId(event.target.value)} placeholder="Exact payment UUID" required /></label>
          </div>
          <div className="form-actions"><button className="button button-primary" type="submit" disabled={loading}>Load payment evidence</button></div>
        </form>

        <section className="panel scenario-explanation">
          <div className="panel-heading"><div><h2>What happens next</h2><p>The system records the result and protects the payment from unsafe changes.</p></div></div>
          <ul className="behavior-list">
            <li><strong>Eligible</strong><span>PROCESSING and UNKNOWN payments can receive callback evidence.</span></li>
            <li><strong>Applied</strong><span>A matching event can confirm success or decline.</span></li>
            <li><strong>Duplicate or contradictory</strong><span>The event is recorded safely and the payment state is not incorrectly changed.</span></li>
          </ul>
        </section>
      </div>

      {timeline ? (
        <section className="panel callback-workspace">
          <div className="panel-heading"><div><h2>2. Send callback evidence</h2><p>Payment {timeline.payment.id.slice(0, 8)} · {timeline.payment.merchant_id}</p></div><StatePill state={timeline.payment.state} /></div>
          {evidenceAttempt ? (
            <div className="callback-fields">
              <label><span>Provider</span><select value={provider} disabled><option value="provider_a">provider_a</option><option value="provider_b">provider_b</option></select></label>
              <label><span>Provider reference</span><input value={providerReference} readOnly /></label>
              <label><span>Event ID</span><input value={eventId} onChange={(event) => setEventId(event.target.value)} /></label>
              <label><span>Event type</span><select value={eventType} onChange={(event) => setEventType(event.target.value)}><option value="PAYMENT_SUCCEEDED">PAYMENT_SUCCEEDED</option><option value="PAYMENT_DECLINED">PAYMENT_DECLINED</option></select></label>
            </div>
          ) : null}
          <div className="callback-action-bar">
            <div className="callback-primary-actions">
              <button className="button button-primary" type="button" onClick={submitCallback} disabled={loading || !eligible || !providerReference}>
                {loading ? "Submitting…" : "Submit callback"}
              </button>
              <button type="button" className="button button-secondary" onClick={() => setEventId(suggestedEvent())}>
                Generate fresh event ID
              </button>
            </div>
            <div className="callback-secondary-actions">
              <button type="button" className="inline-button" onClick={() => void loadPaymentId(timeline.payment.id)} disabled={loading}>Refresh evidence</button>
              <Link className="clear-link" href={`/payments/${timeline.payment.id}?from=callbacks`}>Open transaction timeline</Link>
            </div>
          </div>
          {lastRefreshed ? <p className="notice-copy" role="status">Evidence refreshed {lastRefreshed.toLocaleTimeString()}.</p> : null}
          {!eligible ? <p className="notice-copy">This payment is not eligible: callbacks are only meaningful while processing or unknown, and terminal states are protected.</p> : null}
        </section>
      ) : null}
      {result ? <div className="success-banner" role="status"><strong>Callback result: {result.replaceAll("_", " ")}</strong><span>{resultExplanation[result] ?? "The backend persisted the provider event result."}</span></div> : null}
      {error ? <div className="error-banner" role="alert"><strong>Callback operation failed</strong><span>{error}</span></div> : null}
    </div>
  );
}
