"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHeading, StatePill } from "../components/ui";
import type { PaymentIntent } from "../lib/api";

const scenarios = [
  { value: "SUCCESS", name: "Confirmed success", outcome: "Definitive", behavior: "The provider accepts the request and confirms success immediately.", reconcile: "No", callback: "Optional; a matching success callback is consistent." },
  { value: "DECLINE", name: "Definitive decline", outcome: "Definitive", behavior: "The provider returns a final decline.", reconcile: "No", callback: "Optional; a matching decline callback is consistent." },
  { value: "TIMEOUT", name: "Timeout", outcome: "Uncertain", behavior: "The response is lost. The payment becomes UNKNOWN while reconciliation investigates.", reconcile: "Yes", callback: "Applicable only if it matches the original attempt." },
  { value: "SUCCESS_LOST_RESPONSE", name: "Lost response, success", outcome: "Initially uncertain", behavior: "The provider accepts and will succeed, but reconciliation or evidence must confirm it.", reconcile: "Yes", callback: "Applicable; reconciliation status query is also used." },
  { value: "TEMPORARY_UNAVAILABLE", name: "Temporary unavailable", outcome: "Definitive non-acceptance", behavior: "The provider does not accept the request and the payment becomes FAILED.", reconcile: "No", callback: "No synthetic callback is applicable." },
];

function suggestedKey() {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return `scenario-${Array.from(bytes, (value) => value.toString(16).padStart(8, "0")).join("")}`;
}

function minorPreview(amount: string, currency: string) {
  const precision: Record<string, number> = {
    USD: 2, EUR: 2, GBP: 2, INR: 2, JPY: 0, KWD: 3,
  };
  const digits = precision[currency] ?? 2;
  const match = amount.trim().match(/^(\d+)(?:\.(\d*))?$/);
  if (!match) return "Enter a valid major-unit amount";
  const fraction = (match[2] ?? "").replace(/0+$/, "");
  if (fraction.length > digits) return `${currency} allows ${digits} decimal place${digits === 1 ? "" : "s"} maximum`;
  const padded = fraction.padEnd(digits, "0");
  const minor = (BigInt(match[1]) * (BigInt(10) ** BigInt(digits)) + (padded ? BigInt(padded) : BigInt(0))).toString();
  return `${minor} minor units`;
}

export default function SimulatorPage() {
  const [merchantId, setMerchantId] = useState("scenario-merchant");
  const [amount, setAmount] = useState("25.00");
  const [currency, setCurrency] = useState("USD");
  const [idempotencyKey, setIdempotencyKey] = useState(() => suggestedKey());
  const [provider, setProvider] = useState("provider_a");
  const [scenario, setScenario] = useState("SUCCESS");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PaymentIntent | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setResult(null);
    setError(null);
    try {
      const response = await fetch("/api/backend/simulation/payments/major-unit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchant_id: merchantId,
          amount,
          currency,
          idempotency_key: idempotencyKey,
          provider_name: provider,
          scenario,
        }),
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) {
        const detail = body.detail ?? body;
        setError(detail.message ?? "The scenario could not be executed.");
        return;
      }
      setResult(body as PaymentIntent);
    } catch {
      setError("The backend API is unavailable.");
    } finally {
      setSubmitting(false);
    }
  }

  const selected = scenarios.find((item) => item.value === scenario)!;

  return (
    <div className="page-container">
      <PageHeading eyebrow="PROVIDER SCENARIOS" title="Scenario simulator" subtitle="Execute deterministic synthetic outcomes and inspect persisted evidence." />
      <div className="detail-grid">
        <form className="panel payment-form" onSubmit={submit}>
          <div className="panel-heading"><div><h2>Scenario request</h2><p>Provider selection is explicit</p></div></div>
          <div className="form-grid">
            <label><span>Merchant ID</span><input value={merchantId} onChange={(event) => setMerchantId(event.target.value)} required /></label>
            <label><span>Amount</span><input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" pattern={currency === "JPY" ? "^\\d+$" : currency === "KWD" ? "^\\d+(\\.\\d{1,3})?$" : "^\\d+(\\.\\d{1,2})?$"} required /><small>{minorPreview(amount, currency)}</small></label>
            <label><span>Currency</span><select value={currency} onChange={(event) => { setCurrency(event.target.value); if (event.target.value === "JPY") setAmount((current) => current.split(".")[0] || "25"); }}>{["USD","EUR","GBP","INR","JPY","KWD"].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label><span>Provider</span><select value={provider} onChange={(event) => setProvider(event.target.value)}><option value="provider_a">provider_a</option><option value="provider_b">provider_b</option></select></label>
            <label><span>Scenario</span><select value={scenario} onChange={(event) => setScenario(event.target.value)}>{scenarios.map((item) => <option value={item.value} key={item.value}>{item.name}</option>)}</select></label>
            <label><span>Idempotency key</span><input value={idempotencyKey} onChange={(event) => setIdempotencyKey(event.target.value)} required /><button type="button" className="inline-button" onClick={() => setIdempotencyKey(suggestedKey())}>Generate fresh key</button></label>
          </div>
          <div className="form-actions"><button className="button button-primary" type="submit" disabled={submitting}>{submitting ? "Executing…" : "Execute scenario"}</button></div>
        </form>

        <aside className="panel scenario-explanation">
          <div className="panel-heading"><div><h2>{selected.name}</h2><p>{selected.outcome}</p></div></div>
          <p>{selected.behavior}</p>
          <dl className="fact-list"><div><dt>Reconciliation</dt><dd>{selected.reconcile}</dd></div><div><dt>Callback evidence</dt><dd>{selected.callback}</dd></div></dl>
        </aside>
      </div>

      {(result || error) ? (
        <section className={`panel create-result${error ? " create-result-error" : ""}`} role="status">
          {error ? <><strong>Scenario request failed</strong><p>{error}</p></> : result ? (
            <>
              <div><strong>{result.idempotency_result === "REPLAYED" ? "Existing payment replayed" : "Scenario payment created"}</strong><p>{result.merchant_id} · {result.currency} {result.amount_minor} minor units</p></div>
              <div><StatePill state={result.state} /></div>
              <Link className="button button-primary" href={`/payments/${result.id}?from=simulator`}>Observe payment timeline</Link>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
