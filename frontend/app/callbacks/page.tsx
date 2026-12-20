"use client";

import Link from "next/link";
import { useState } from "react";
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

  async function loadPayment(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true); setTimeline(null); setError(null); setResult(null);
    try {
      const response = await fetch(`/api/backend/payments/${encodeURIComponent(paymentId)}/timeline`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail?.message ?? "Payment not found.");
      const loaded = body as PaymentTimeline;
      setTimeline(loaded);
      const attempt = loaded.attempts[0];
      if (attempt) {
        setProvider(attempt.provider_name);
        setProviderReference(attempt.provider_reference ?? "");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Payment could not be loaded.");
    } finally { setLoading(false); }
  }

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
        if (refresh.ok) setTimeline(await refresh.json() as PaymentTimeline);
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
  };

  return (
    <div className="page-container">
      <PageHeading eyebrow="PROVIDER EVIDENCE" title="Callbacks" subtitle="Callback payloads and HMAC signatures are created only by trusted server-side code." />
      <div className="detail-grid">
        <form className="panel payment-form" onSubmit={loadPayment}>
          <div className="panel-heading"><div><h2>Select a payment</h2><p>Only eligible processing or unknown payments should receive callbacks</p></div></div>
          <div className="form-grid form-grid-wide">
            <label><span>Payment ID</span><input value={paymentId} onChange={(event) => setPaymentId(event.target.value)} placeholder="Exact payment UUID" required /></label>
          </div>
          <div className="form-actions"><button className="button button-primary" type="submit" disabled={loading}>Load payment evidence</button></div>
        </form>

        <section className="panel scenario-explanation">
          <div className="panel-heading"><div><h2>Callback rules</h2><p>Evidence consistency is enforced by the backend</p></div></div>
          <ul className="behavior-list"><li><strong>Applied</strong><span>Evidence matches the provider transaction and eligible state.</span></li><li><strong>Duplicate</strong><span>The same event ID is processed once.</span></li><li><strong>Contradictory</strong><span>Conflicting evidence cannot override provider evidence or terminal state.</span></li></ul>
        </section>
      </div>

      {timeline ? (
        <section className="panel callback-workspace">
          <div className="panel-heading"><div><h2>Payment {timeline.payment.id.slice(0, 8)}</h2><p>{timeline.payment.merchant_id}</p></div><StatePill state={timeline.payment.state} /></div>
          {evidenceAttempt ? (
            <div className="callback-fields">
              <label><span>Provider</span><select value={provider} disabled><option value="provider_a">provider_a</option><option value="provider_b">provider_b</option></select></label>
              <label><span>Provider reference</span><input value={providerReference} readOnly /></label>
              <label><span>Event ID</span><input value={eventId} onChange={(event) => setEventId(event.target.value)} /></label>
              <label><span>Event type</span><select value={eventType} onChange={(event) => setEventType(event.target.value)}><option value="PAYMENT_SUCCEEDED">PAYMENT_SUCCEEDED</option><option value="PAYMENT_DECLINED">PAYMENT_DECLINED</option></select></label>
            </div>
          ) : null}
          <div className="form-actions">
            <button className="button button-primary" type="button" onClick={submitCallback} disabled={loading || !eligible || !providerReference}>Submit callback</button>
            <button type="button" className="inline-button" onClick={() => setEventId(suggestedEvent())}>Generate a fresh event ID</button>
            {timeline ? <Link className="clear-link" href={`/payments/${timeline.payment.id}`}>Open timeline</Link> : null}
          </div>
          {!eligible ? <p className="notice-copy">This payment is not eligible: callbacks are only meaningful while processing or unknown, and terminal states are protected.</p> : null}
        </section>
      ) : null}
      {result ? <div className="success-banner" role="status"><strong>Callback result: {result.replaceAll("_", " ")}</strong><span>{resultExplanation[result] ?? "The backend persisted the provider event result."}</span></div> : null}
      {error ? <div className="error-banner" role="alert"><strong>Callback operation failed</strong><span>{error}</span></div> : null}
    </div>
  );
}
