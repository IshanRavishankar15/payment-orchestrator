"use client";

import { useState } from "react";
import Link from "next/link";

type CreateResult = {
  id: string;
  merchant_id: string;
  amount_minor: number;
  currency: string;
  state: string;
  idempotency_result?: "CREATED" | "REPLAYED" | null;
};

const precision: Record<string, number> = {
  USD: 2,
  EUR: 2,
  GBP: 2,
  INR: 2,
  JPY: 0,
  KWD: 3,
};

function suggestedKey() {
  const bytes = new Uint32Array(4);
  crypto.getRandomValues(bytes);
  return `payment-${Array.from(bytes, (value) => value.toString(16).padStart(8, "0")).join("")}`;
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

export function CreatePaymentForm() {
  const [merchantId, setMerchantId] = useState("demo-merchant");
  const [amount, setAmount] = useState("25.00");
  const [currency, setCurrency] = useState("USD");
  const [idempotencyKey, setIdempotencyKey] = useState(() => suggestedKey());
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<CreateResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setResult(null);
    setError(null);
    try {
      const response = await fetch("/api/backend/payments/major-unit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          merchant_id: merchantId,
          amount,
          currency,
          idempotency_key: idempotencyKey,
        }),
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) {
        const detail = body.detail ?? body;
        setError(detail.message ?? "The payment could not be created.");
        return;
      }
      setResult(body as CreateResult);
    } catch {
      setError("The backend API is unavailable.");
    } finally {
      setSubmitting(false);
    }
  }

  const exactMinorHint =
    currency === "JPY"
      ? "JPY uses 0 decimal places."
      : `${currency} uses ${precision[currency]} decimal place${precision[currency] === 1 ? "" : "s"}.`;

  return (
    <div className="create-grid">
      <form className="panel payment-form" onSubmit={submit}>
        <div className="panel-heading">
          <div>
            <h2>Payment details</h2>
            <p>Major-unit amount with exact currency conversion</p>
          </div>
        </div>
        <div className="form-grid">
          <label>
            <span>Merchant ID</span>
            <input
              value={merchantId}
              onChange={(event) => setMerchantId(event.target.value)}
              minLength={1}
              maxLength={100}
              required
            />
          </label>
          <label>
            <span>Currency</span>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {Object.keys(precision).map((value) => (
                <option value={value} key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            <span>Amount</span>
            <input
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="decimal"
              placeholder={currency === "JPY" ? "100" : "25.00"}
              pattern={
                currency === "JPY"
                  ? "^\\d+$"
                  : currency === "KWD"
                    ? "^\\d+(\\.\\d{1,3})?$"
                    : "^\\d+(\\.\\d{1,2})?$"
              }
              required
            />
            <small>{exactMinorHint}</small>
            <small className="conversion-preview" aria-live="polite">{minorPreview(amount, currency)}</small>
          </label>
          <label>
            <span>Idempotency key</span>
            <input
              value={idempotencyKey}
              onChange={(event) => setIdempotencyKey(event.target.value)}
              minLength={1}
              maxLength={255}
              required
            />
            <button
              type="button"
              className="inline-button"
              onClick={() => setIdempotencyKey(suggestedKey())}
            >
              Generate a fresh key
            </button>
          </label>
        </div>
        <div className="form-actions">
          <button className="button button-primary" type="submit" disabled={submitting}>
            {submitting ? "Creating…" : "Create synthetic payment"}
          </button>
        </div>
      </form>

      <aside className="panel idempotency-guide">
        <div className="panel-heading">
          <div>
            <h2>Idempotency behavior</h2>
            <p>Merchant-scoped and payload-sensitive</p>
          </div>
        </div>
        <ol className="behavior-list">
          <li><strong>New key</strong><span>Creates a new payment and process job.</span></li>
          <li><strong>Same merchant, key, and payload</strong><span>Replays the existing payment ID.</span></li>
          <li><strong>Same key, different amount/currency</strong><span>Returns HTTP 409 conflict.</span></li>
          <li><strong>Same key under another merchant</strong><span>Creates an independent payment.</span></li>
        </ol>
      </aside>

      {(result || error) ? (
        <section className={`panel create-result${error ? " create-result-error" : ""}`} role="status">
          {error ? (
            <>
              <strong>Request conflict or validation error</strong>
              <p>{error}</p>
            </>
          ) : result ? (
            <>
              <strong>{result.idempotency_result === "REPLAYED" ? "Existing payment replayed" : "Payment created"}</strong>
              <p>
                {result.merchant_id} · {result.currency} {result.amount_minor} minor units · {result.state}
              </p>
              <Link className="button button-primary" href={`/payments/${result.id}`}>
                View payment timeline
              </Link>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
