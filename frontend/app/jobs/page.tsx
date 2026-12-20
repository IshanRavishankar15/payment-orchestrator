import Link from "next/link";
import { PageHeading, StatePill, formatDate, formatStatusLabel } from "../components/ui";
import { ApiError, fetchApi, type ReconciliationJob } from "../lib/api";

export const dynamic = "force-dynamic";

type Job = ReconciliationJob & { job_type: string };
type JobList = { items: Job[]; total: number; limit: number; offset: number };

export default async function JobsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; job_type?: string; provider_name?: string; offset?: string }>;
}) {
  const params = await searchParams;
  const status = ["PENDING","PROCESSING","COMPLETED","DEAD"].includes(params.status ?? "") ? params.status : undefined;
  const jobType = ["PROCESS_PAYMENT","RECONCILE_PAYMENT"].includes(params.job_type ?? "") ? params.job_type : undefined;
  const providerName = ["provider_a","provider_b"].includes(params.provider_name ?? "") ? params.provider_name : undefined;
  const offsetValue = Number(params.offset ?? 0);
  const offset = Number.isSafeInteger(offsetValue) && offsetValue >= 0 ? offsetValue : 0;
  const query = new URLSearchParams({ limit: "50", offset: String(offset) });
  if (status) query.set("status", status);
  if (jobType) query.set("job_type", jobType);
  if (providerName) query.set("provider_name", providerName);

  let data: JobList | null = null;
  let error: string | null = null;
  let health: { status: string; database: string; worker: string } | null = null;
  try {
    data = await fetchApi<JobList>(`/jobs?${query.toString()}`);
    health = await fetchApi<{ status: string; database: string; worker: string }>("/ready");
  } catch (caught) {
    error = caught instanceof ApiError ? caught.message : "Durable jobs could not be loaded.";
  }

  const filterQuery = (nextOffset: number) => {
    const next = new URLSearchParams();
    if (status) next.set("status", status);
    if (jobType) next.set("job_type", jobType);
    if (providerName) next.set("provider_name", providerName);
    if (nextOffset > 0) next.set("offset", String(nextOffset));
    const serialized = next.toString();
    return serialized ? `/jobs?${serialized}` : "/jobs";
  };
  const pageSize = data?.limit ?? 50;
  const currentPage = data ? Math.floor(data.offset / pageSize) + 1 : 1;
  const totalPages = data ? Math.ceil(data.total / pageSize) : 0;

  return (
    <div className="page-container">
      <PageHeading eyebrow="DURABLE WORK" title="Durable jobs" subtitle="Inspect persisted work, retries, leases, availability, and safe errors." />
      <div className="metrics-grid">
        <div className="metric-card"><span className="metric-label">API</span><strong>{health ? "Ready" : "Unknown"}</strong><small>Readiness endpoint</small></div>
        <div className="metric-card"><span className="metric-label">Database</span><strong>{formatStatusLabel(health?.database)}</strong><small>Verified dependency</small></div>
        <div className="metric-card"><span className="metric-label">Worker</span><strong>{formatStatusLabel(health?.worker)}</strong><small>Heartbeat verification</small></div>
        <div className="metric-card"><span className="metric-label">Matching jobs</span><strong>{data?.total ?? 0}</strong><small>Across active filters</small></div>
        <div className="metric-card"><span className="metric-label">Page size</span><strong>{data?.limit ?? 50}</strong><small>Stable pagination</small></div>
      </div>
      {error ? <div className="error-banner" role="alert"><strong>Could not load durable work</strong><span>{error}</span></div> : null}
      <section className="panel filter-panel">
        <form action="/jobs" method="get" className="filter-form">
          <label><span>Status</span><select name="status" defaultValue={status ?? ""}><option value="">All statuses</option>{["PENDING","PROCESSING","COMPLETED","DEAD"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label><span>Job type</span><select name="job_type" defaultValue={jobType ?? ""}><option value="">All types</option><option value="PROCESS_PAYMENT">PROCESS_PAYMENT</option><option value="RECONCILE_PAYMENT">RECONCILE_PAYMENT</option></select></label>
          <label><span>Provider</span><select name="provider_name" defaultValue={providerName ?? ""}><option value="">All providers</option><option value="provider_a">provider_a</option><option value="provider_b">provider_b</option></select></label>
          <button className="button button-primary" type="submit">Apply</button>
          <Link className="clear-link" href="/jobs">Clear</Link>
        </form>
      </section>
      <section className="panel table-panel">
        <div className="panel-heading"><div><h2>Persisted durable work</h2><p>PENDING waits for availability; PROCESSING holds a lease; COMPLETED and DEAD are terminal job outcomes.</p></div></div>
        {data?.items.length ? (
          <div className="table-scroll"><table><thead><tr><th>Job</th><th>Type</th><th>Payment</th><th>Provider</th><th>Status</th><th>Retries</th><th>Available</th><th>Lease</th><th>Last error</th></tr></thead><tbody>
            {data.items.map((job) => (
              <tr key={job.id}>
                <td className="merchant-cell">{job.id.slice(0,8)}</td>
                <td>{job.job_type}</td>
                <td><Link className="payment-link" href={`/payments/${job.payment_id}?from=jobs`}>{job.payment_id.slice(0,8)}</Link></td>
                <td>{job.provider_name}</td>
                <td><StatePill state={job.status} /></td>
                <td>{job.retry_count}/{job.max_retries}</td>
                <td>{formatDate(job.available_at)}</td>
                <td>{job.lease_owner ? `${job.lease_owner.slice(0,18)}${job.lease_owner.length > 18 ? "…" : ""}${job.lease_expires_at ? ` · ${formatDate(job.lease_expires_at)}` : ""}` : "No active lease"}</td>
                <td className="merchant-cell">{job.last_error ?? "—"}</td>
              </tr>
            ))}
          </tbody></table></div>
        ) : <div className="empty-state"><strong>No matching durable jobs</strong><p>Create or reconcile a synthetic payment to produce work.</p></div>}
        {data ? (
          <nav className="pagination" aria-label="Durable job pages">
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
