import Link from "next/link";
import { PageHeading, StatePill, formatAmount, formatDate } from "./components/ui";
import { ApiError, fetchApi, type OperationsSummary } from "./lib/api";
import { OverviewLiveRefresh } from "./components/overview-live-refresh";

export const dynamic = "force-dynamic";

async function loadSummary(): Promise<{
  data: OperationsSummary | null;
  error: string | null;
}> {
  try {
    return { data: await fetchApi<OperationsSummary>("/operations/summary"), error: null };
  } catch (error) {
    return {
      data: null,
      error:
        error instanceof ApiError
          ? error.message
          : "The operations API could not be reached.",
    };
  }
}

export default async function OverviewPage() {
  const result = await loadSummary();
  const data = result.data;

  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PAYMENT OPERATIONS"
        title="Operations overview"
        subtitle="Live synthetic payment activity, provider outcomes, and durable work."
        action={
          <div className="heading-actions">
            <Link className="button button-secondary" href="/payments">View payments</Link>
            <Link className="button button-primary" href="/create">Create payment</Link>
          </div>
        }
      />

      <div className="overview-refresh-row"><OverviewLiveRefresh /></div>

      {result.error ? (
        <div className="error-banner" role="alert">
          <strong>Backend unavailable</strong>
          <span>{result.error}</span>
        </div>
      ) : null}

      {data ? (
        <>
          <section className="metrics-grid" aria-label="Payment operations metrics">
            <article className="metric-card">
              <span className="metric-label">Total payments</span>
              <strong>{data.total_payments}</strong>
              <small>Across all states</small>
              <span className="metric-accent" aria-hidden="true" />
            </article>
            <article className="metric-card metric-success">
              <span className="metric-label">Succeeded</span>
              <strong>{data.state_counts.SUCCEEDED ?? 0}</strong>
              <small>Terminal success</small>
              <span className="metric-accent" aria-hidden="true" />
            </article>
            <article className="metric-card metric-attention">
              <span className="metric-label">Needs attention</span>
              <strong>{data.attention_payments}</strong>
              <small>Failed or unknown</small>
              <span className="metric-accent" aria-hidden="true" />
            </article>
            <article className="metric-card metric-processing">
              <span className="metric-label">Processing</span>
              <strong>{data.state_counts.PROCESSING ?? 0}</strong>
              <small>Active provider work</small>
              <span className="metric-accent" aria-hidden="true" />
            </article>
            <article className="metric-card">
              <span className="metric-label">Terminal</span>
              <strong>{data.terminal_payments}</strong>
              <small>Succeeded or failed</small>
              <span className="metric-accent" aria-hidden="true" />
            </article>
          </section>

          <div className="overview-grid">
            <section className="panel state-panel">
              <div className="panel-heading">
                <div>
                  <h2>Payment states</h2>
                  <p>Authoritative aggregate distribution</p>
                </div>
              </div>
              <div className="state-distribution">
                {["CREATED", "PROCESSING", "SUCCEEDED", "FAILED", "UNKNOWN"].map((state) => (
                  <div className="state-row" key={state}>
                    <StatePill state={state} />
                    <div className="state-row-value">
                      <span className={`state-bar state-bar-${state.toLowerCase()}`} style={{ width: `${data.total_payments ? Math.max(4, ((data.state_counts[state] ?? 0) / data.total_payments) * 100) : 0}%` }} />
                      <strong>{data.state_counts[state] ?? 0}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel state-panel">
              <div className="panel-heading">
                <div>
                  <h2>Durable work</h2>
                  <p>Job queue state totals</p>
                </div>
                <Link className="text-link" href="/jobs">Inspect jobs</Link>
              </div>
              <div className="state-distribution">
                {["PENDING", "PROCESSING", "COMPLETED", "DEAD"].map((status) => (
                  <div className="state-row" key={status}>
                    <span className={`job-pill job-${status.toLowerCase()}`}>{status}</span>
                    <strong>{data.job_counts[status] ?? 0}</strong>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="panel provider-panel">
            <div className="panel-heading">
              <div>
                <h2>Provider activity</h2>
                <p>Attempt distribution across simulated providers</p>
              </div>
              <Link className="text-link" href="/simulator">Run scenario</Link>
            </div>
            <div className="provider-grid">
              {["provider_a", "provider_b"].map((provider) => {
                const count = data.provider_counts[provider] ?? 0;
                const total = Object.values(data.provider_counts).reduce((sum, value) => sum + value, 0);
                const percentage = total ? Math.round((count / total) * 100) : 0;
                return (
                  <div className="provider-row" key={provider}>
                    <div className="provider-heading">
                      <span className="provider-mark">{provider === "provider_a" ? "A" : "B"}</span>
                      <div><strong>{provider}</strong><small>{count} attempts</small></div>
                      <b>{percentage}%</b>
                    </div>
                    <div className="progress-track" aria-label={`${provider} ${percentage}% of attempts`}>
                      <span style={{ width: `${percentage}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="panel table-panel">
            <div className="panel-heading">
              <div>
                <h2>Recent payments</h2>
                <p>Most recently updated synthetic payments</p>
              </div>
              <Link className="text-link" href="/payments">Open explorer</Link>
            </div>
            {data.recent_payments.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Merchant</th>
                      <th>Amount</th>
                      <th>State</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recent_payments.map((payment) => (
                      <tr key={payment.id}>
                        <td>
                          <Link className="payment-link" href={`/payments/${payment.id}`}>
                            {payment.id.slice(0, 8)}
                          </Link>
                        </td>
                        <td className="merchant-cell">{payment.merchant_id}</td>
                        <td className="amount-cell">{formatAmount(payment.amount_minor, payment.currency)}</td>
                        <td><StatePill state={payment.state} /></td>
                        <td className="date-cell">{formatDate(payment.updated_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state"><strong>No payments yet</strong><p>Create the first synthetic payment to begin.</p></div>
            )}
          </section>

          <section className="panel table-panel">
            <div className="panel-heading">
              <div>
                <h2>Reconciliation activity</h2>
                <p>Recent durable reconciliation jobs</p>
              </div>
              <Link className="text-link" href="/reconciliation">View reconciliation</Link>
            </div>
            {data.reconciliation_activity.length ? (
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Payment</th><th>Provider</th><th>Status</th><th>Retry</th><th>Available</th></tr></thead>
                  <tbody>
                    {data.reconciliation_activity.slice(0, 8).map((job) => (
                      <tr key={job.id}>
                        <td><Link className="payment-link" href={`/payments/${job.payment_id}`}>{job.payment_id.slice(0, 8)}</Link></td>
                        <td>{job.provider_name}</td>
                        <td><span className={`job-pill job-${job.status.toLowerCase()}`}>{job.status}</span></td>
                        <td>{job.retry_count}/{job.max_retries}</td>
                        <td className="date-cell">{formatDate(job.available_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state"><strong>No reconciliation activity</strong><p>Unknown outcomes will appear here.</p></div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
