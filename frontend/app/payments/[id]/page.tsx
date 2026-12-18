import Link from "next/link";
import { PageHeading, StatePill, formatAmount, formatDate } from "../../components/ui";
import { ApiError, fetchApi, type PaymentTimeline } from "../../lib/api";

export const dynamic = "force-dynamic";

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let timeline: PaymentTimeline | null = null;
  let error: string | null = null;
  try {
    timeline = await fetchApi<PaymentTimeline>(
      `/payments/${encodeURIComponent(id)}/timeline`,
    );
  } catch (caught) {
    error =
      caught instanceof ApiError
        ? caught.message
        : "The payment timeline could not be loaded.";
  }

  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PAYMENT DETAIL"
        title="Transaction"
        subtitle={id}
        action={<Link className="button button-secondary" href="/payments">Back to explorer</Link>}
      />
      {error ? (
        <div className="error-banner" role="alert">
          <strong>Payment unavailable</strong>
          <span>{error}</span>
        </div>
      ) : null}
      {timeline ? (
        <>
          <section className="panel detail-summary">
            <div>
              <span className="metric-label">Amount</span>
              <strong>{formatAmount(timeline.payment.amount_minor, timeline.payment.currency)}</strong>
            </div>
            <div><span className="metric-label">Merchant</span><strong>{timeline.payment.merchant_id}</strong></div>
            <div><span className="metric-label">State</span><StatePill state={timeline.payment.state} /></div>
            <div><span className="metric-label">Updated</span><strong>{formatDate(timeline.payment.updated_at)}</strong></div>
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
        </>
      ) : null}
    </div>
  );
}
