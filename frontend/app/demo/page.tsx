"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHeading, StatePill } from "../components/ui";

type Step = {
  number: number;
  title: string;
  scenario: string | null;
  payment_id: string | null;
  state: string | null;
  outcome: string;
  explanation: string;
};

export default function DemoPage() {
  const [steps, setSteps] = useState<Step[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  async function runDemo() {
    if (running) return;
    setRunning(true); setError(null); setCompleted(false); setSteps([]);
    try {
      const response = await fetch("/api/backend/simulation/demo/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.detail?.message ?? "The guided demo could not complete.");
      setSteps(body.steps as Step[]);
      setCompleted(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The guided demo could not complete.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="page-container">
      <PageHeading eyebrow="GUIDED WALKTHROUGH" title="Guided demo" subtitle="Run a bounded, backend-driven sequence across success, decline, reconciliation, timeout, and callbacks." action={<button className="button button-primary" type="button" onClick={runDemo} disabled={running}>{running ? "Running five steps…" : steps.length ? "Restart demo" : "Run guided demo"}</button>} />
      {error ? <div className="error-banner" role="alert"><strong>Demo stopped safely</strong><span>{error}</span></div> : null}
      {completed ? <div className="success-banner" role="status"><strong>All five demo steps completed</strong><span>No payment state was fabricated; every result came from persisted provider or callback evidence.</span></div> : null}
      {steps.length ? (
        <ol className="demo-steps">
          {steps.map((step) => (
            <li className="panel demo-step" key={step.number}>
              <div className="demo-step-number">{step.number}</div>
              <div className="demo-step-content">
                <div className="demo-step-heading"><div><h2>{step.title}</h2>{step.scenario ? <p>Scenario: {step.scenario}</p> : <p>Callback evidence</p>}</div>{step.state ? <StatePill state={step.state} /> : null}</div>
                <p>{step.explanation}</p>
                <div className="demo-step-footer"><strong>Observed: {step.outcome}</strong>{step.payment_id ? <Link className="button button-primary" href={`/payments/${step.payment_id}?from=demo`} target="_blank" rel="noopener noreferrer">View timeline</Link> : null}</div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <section className="panel placeholder-panel"><strong>Ready to demonstrate the workflow</strong><p>The run creates fresh merchant and idempotency values for each scenario. It uses bounded direct execution and persisted evidence; it does not force state transitions.</p></section>
      )}
    </div>
  );
}
