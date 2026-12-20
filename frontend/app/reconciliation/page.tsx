import Link from "next/link";
import { PageHeading, StatePill, formatAmount, formatDate } from "../components/ui";
import { ApiError, fetchApi } from "../lib/api";
import { ReconciliationLiveRefresh } from "../components/reconciliation-live-refresh";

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
  const status = ["PENDING","PROCESSING","DEAD"].includes(params.status ?? "") ? params.status : undefined;
  const offset = Number.isSafeInteger(Number(params.offset ?? 0)) ? Number(params.offset ?? 0) : 0;
  const query = new URLSearchParams({ limit: "50", offset: String(Math.max(0, offset)) });
  if (status) query.set("status", status);
  let data: { items: ReconciliationRow[]; total: number; limit: number; offset: number } | null = null;
  let error: string | null = null;
  try { data = await fetchApi(`/reconciliation?${query.toString()}`); }
  catch (caught) { error = caught instanceof ApiError ? caught.message : "Reconciliation records could not be loaded."; }

  const filterQuery = (nextOffset: number) => {
    const next = new URLSearchParams();
    if (status) next.set("status", status);
    if (nextOffset > 0) next.set("offset", String(nextOffset));
    const serialized = next.toString();
    return serialized ? `/reconciliation?${serialized}` : "/reconciliation";
  };
  const pageSize = data?.limit ?? 50;
  const currentPage = data ? Math.floor(data.offset / pageSize) + 1 : 1;
  const totalPages = data ? Math.ceil(data.total / pageSize) : 0;

  return (
    <div className="page-container">
      <PageHeading eyebrow="RECOVERY OPERATIONS" title="Reconciliation" subtitle="Investigate unknown outcomes without unsafe provider rerouting." />
      <div className="overview-refresh-row"><ReconciliationLiveRefresh /></div>
      <section className="panel beginner-guide reconciliation-guide">
        <div className="panel-heading">
          <div>
            <h2>What reconciliation does</h2>
            <p>It checks whether the original provider request eventually resolved, without guessing or sending the payment elsewhere.</p>
          </div>
        </div>
        <ol className="guided-workflow reconciliation-workflow">
          <li><span>1</span><div><strong>Start with UNKNOWN</strong><p>This means the provider result was uncertain, not that the payment definitely failed.</p></div></li>
          <li><span>2</span><div><strong>Check the original attempt</strong><p>The worker asks the original provider for status. It does not retry by changing providers.</p></div></li>
          <li><span>3</span><div><strong>Resolve or wait</strong><p>A definitive result confirms success or failure. DEAD means retries ended and the payment should remain UNKNOWN until clearer evidence arrives.</p></div></li>
        </ol>
        <aside className="reconciliation-dead-explanation" role="note">
          <strong>Why do most transactions show DEAD?</strong>
          <p>Timeout-style provider scenarios often remain uncertain after the reconciliation worker uses all of its bounded retries. <strong>DEAD is a recovery-exhausted status for the job, not a payment failure.</strong> The payment stays <strong>UNKNOWN</strong> unless a callback or another provider check supplies definitive evidence.</p>
        </aside>
      </section>
      {error ? <div className="error-banner" role="alert"><strong>Could not load reconciliation</strong><span>{error}</span></div> : null}
      <section className="panel filter-panel">
        <div className="panel-heading"><div><h2>Choose what to explore</h2><p>PENDING is waiting, PROCESSING is currently leased, and DEAD has exhausted bounded retries.</p></div></div>
        <form action="/reconciliation" method="get" className="filter-form">
          <label><span>Job status</span><select name="status" defaultValue={status ?? ""}><option value="">All statuses</option>{["PENDING","PROCESSING","DEAD"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <button className="button button-primary" type="submit">Apply</button>
          <Link className="clear-link" href="/reconciliation">Clear</Link>
        </form>
      </section>
      <section className="panel table-panel">
        <div className="panel-heading"><div><h2>Payments needing reconciliation</h2><p>{data ? `${data.total} active record${data.total === 1 ? "" : "s"} · Open a payment to inspect its evidence and original attempt` : "Records unavailable"}</p></div></div>
        {data?.items.length ? (
          <div className="table-scroll"><table><thead><tr><th>Payment</th><th>Provider</th><th>Amount</th><th>Status</th><th>Retries</th><th>Next execution</th><th>Lease</th></tr></thead><tbody>
            {data.items.map((row) => (
              <tr key={row.job.id}>
                <td><Link className="payment-link" href={`/payments/${row.payment.id}?from=reconciliation`}>{row.payment.id.slice(0,8)}</Link></td>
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
        {data ? (
          <nav className="pagination" aria-label="Reconciliation pages">
            <Link
              className={offset === 0 ? "page-link disabled" : "page-link"}
              aria-disabled={offset === 0}
              href={filterQuery(Math.max(0, offset - pageSize))}
            >Previous</Link>
            <span>{totalPages ? `Page ${currentPage} of ${totalPages}` : "Page 1"}</span>
            <Link
              className={offset + pageSize >= data.total ? "page-link disabled" : "page-link"}
              aria-disabled={offset + pageSize >= data.total}
              href={filterQuery(offset + pageSize)}
            >Next</Link>
          </nav>
        ) : null}
      </section>
    </div>
  );
}
