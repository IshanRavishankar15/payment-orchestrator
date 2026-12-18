import Link from "next/link";
import { PageHeading, StatePill, formatAmount, formatDate } from "../components/ui";
import { ApiError, fetchApi } from "../lib/api";

export const dynamic = "force-dynamic";

type ReconciliationRow = {
  payment: { id: string; merchant_id: string; amount_minor: number; currency: string; state: string };
  attempt: { id: string; provider_name: string; provider_reference: string | null; status: string; error_message: string | null };
  job: { id: string; status: string; retry_count: number; max_retries: number; available_at: string; lease_owner: string | null; lease_expires_at: string | null; last_error: string | null; updated_at: string };
};

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; offset?: string }>;
}) {
  const params = await searchParams;
  const status = ["PENDING","PROCESSING","COMPLETED","DEAD"].includes(params.status ?? "") ? params.status : undefined;
  const offset = Number.isSafeInteger(Number(params.offset ?? 0)) ? Number(params.offset ?? 0) : 0;
  const query = new URLSearchParams({ limit: "50", offset: String(Math.max(0, offset)) });
  if (status) query.set("status", status);
  let data: { items: ReconciliationRow[]; total: number; limit: number; offset: number } | null = null;
  let error: string | null = null;
  try { data = await fetchApi(`/reconciliation?${query.toString()}`); }
  catch (caught) { error = caught instanceof ApiError ? caught.message : "Reconciliation records could not be loaded."; }

  return (
    <div className="page-container">
      <PageHeading eyebrow="RECOVERY OPERATIONS" title="Reconciliation" subtitle="Investigate unknown outcomes without unsafe provider rerouting." />
      <section className="panel info-banner">
        <strong>UNKNOWN is not failure</strong>
        <p>Reconciliation rechecks the original provider attempt. Definitive evidence determines the result; exhausted work can enter DEAD.</p>
      </section>
      {error ? <div className="error-banner" role="alert"><strong>Could not load reconciliation</strong><span>{error}</span></div> : null}
      <section className="panel filter-panel">
        <form action="/reconciliation" method="get" className="filter-form">
          <label><span>Job status</span><select name="status" defaultValue={status ?? ""}><option value="">All statuses</option>{["PENDING","PROCESSING","COMPLETED","DEAD"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <button className="button button-primary" type="submit">Apply</button>
          <Link className="clear-link" href="/reconciliation">Clear</Link>
        </form>
      </section>
      <section className="panel table-panel">
        <div className="panel-heading"><div><h2>Unknown payments</h2><p>{data ? `${data.total} reconciliation record${data.total === 1 ? "" : "s"}` : "Records unavailable"}</p></div></div>
        {data?.items.length ? (
          <div className="table-scroll"><table><thead><tr><th>Payment</th><th>Provider</th><th>Amount</th><th>Status</th><th>Retries</th><th>Next execution</th><th>Lease</th></tr></thead><tbody>
            {data.items.map((row) => (
              <tr key={row.job.id}>
                <td><Link className="payment-link" href={`/payments/${row.payment.id}`}>{row.payment.id.slice(0,8)}</Link></td>
                <td><strong>{row.attempt.provider_name}</strong><br /><small>{row.attempt.provider_reference ?? "No reference"}</small></td>
                <td>{formatAmount(row.payment.amount_minor, row.payment.currency)}</td>
                <td><StatePill state={row.job.status} /></td>
                <td>{row.job.retry_count}/{row.job.max_retries}</td>
                <td>{formatDate(row.job.available_at)}</td>
                <td>{row.job.lease_owner ? `${row.job.lease_owner} · ${formatDate(row.job.lease_expires_at ?? row.job.updated_at)}` : "No active lease"}</td>
              </tr>
            ))}
          </tbody></table></div>
        ) : <div className="empty-state"><strong>No unresolved reconciliation work</strong><p>UNKNOWN payments with associated jobs will appear here.</p></div>}
      </section>
    </div>
  );
}
