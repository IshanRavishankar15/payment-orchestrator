import Link from "next/link";
import { PageHeading, StatePill, formatAmount, formatDate } from "../components/ui";
import { ApiError, fetchApi, type PaymentIntentList, type PaymentState } from "../lib/api";

export const dynamic = "force-dynamic";

const states: PaymentState[] = ["CREATED", "PROCESSING", "SUCCEEDED", "FAILED", "UNKNOWN"];
const pageSize = 25;

type SearchParams = {
  merchant_id?: string;
  state?: string;
  payment_id?: string;
  provider_name?: string;
  sort?: string;
  offset?: string;
};

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const merchantId = params.merchant_id?.trim().slice(0, 100) ?? "";
  const state = states.includes(params.state as PaymentState)
    ? (params.state as PaymentState)
    : undefined;
  const paymentId = params.payment_id?.trim() ?? "";
  const providerName =
    params.provider_name === "provider_a" || params.provider_name === "provider_b"
      ? params.provider_name
      : undefined;
  const sort = [
    "created_at_desc",
    "created_at_asc",
    "updated_at_desc",
    "updated_at_asc",
  ].includes(params.sort ?? "")
    ? params.sort!
    : "created_at_desc";
  const requestedOffset = Number(params.offset ?? 0);
  const offset =
    Number.isSafeInteger(requestedOffset) && requestedOffset >= 0
      ? requestedOffset
      : 0;

  const query = new URLSearchParams({
    limit: String(pageSize),
    offset: String(offset),
    sort,
  });
  if (merchantId) query.set("merchant_id", merchantId);
  if (state) query.set("state", state);
  if (paymentId) query.set("payment_id", paymentId);
  if (providerName) query.set("provider_name", providerName);

  let data: PaymentIntentList | null = null;
  let error: string | null = null;
  try {
    data = await fetchApi<PaymentIntentList>(`/payments?${query.toString()}`);
  } catch (caught) {
    error =
      caught instanceof ApiError
        ? caught.message
        : "The payment list could not be loaded.";
  }

  const filterQuery = (nextOffset: number) => {
    const next = new URLSearchParams();
    if (merchantId) next.set("merchant_id", merchantId);
    if (state) next.set("state", state);
    if (paymentId) next.set("payment_id", paymentId);
    if (providerName) next.set("provider_name", providerName);
    if (sort !== "created_at_desc") next.set("sort", sort);
    if (nextOffset > 0) next.set("offset", String(nextOffset));
    const serialized = next.toString();
    return serialized ? `/payments?${serialized}` : "/payments";
  };

  const items = data?.items ?? [];
  const totalPages = data ? Math.ceil(data.total / data.limit) : 0;
  const currentPage = data ? Math.floor(data.offset / data.limit) + 1 : 1;

  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PAYMENT EXPLORER"
        title="Payments"
        subtitle="Search, filter, and inspect synthetic payment records."
        action={<Link className="button button-primary" href="/create">Create payment</Link>}
      />

      {error ? (
        <div className="error-banner" role="alert">
          <strong>Could not load payments</strong>
          <span>{error}</span>
        </div>
      ) : null}

      <section className="panel filter-panel" aria-label="Payment filters">
        <form action="/payments" method="get" className="filter-form">
          <label>
            <span>Payment ID</span>
            <input type="search" name="payment_id" placeholder="Exact payment UUID" defaultValue={paymentId} />
          </label>
          <label>
            <span>Merchant ID</span>
            <input type="search" name="merchant_id" placeholder="Merchant" defaultValue={merchantId} />
          </label>
          <label>
            <span>State</span>
            <select name="state" defaultValue={state ?? ""}>
              <option value="">All states</option>
              {states.map((value) => <option value={value} key={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span>Provider</span>
            <select name="provider_name" defaultValue={providerName ?? ""}>
              <option value="">All providers</option>
              <option value="provider_a">provider_a</option>
              <option value="provider_b">provider_b</option>
            </select>
          </label>
          <label>
            <span>Sort</span>
            <select name="sort" defaultValue={sort}>
              <option value="created_at_desc">Newest created</option>
              <option value="created_at_asc">Oldest created</option>
              <option value="updated_at_desc">Recently updated</option>
              <option value="updated_at_asc">Least recently updated</option>
            </select>
          </label>
          <input type="hidden" name="offset" value="0" />
          <button type="submit" className="button button-primary">Apply</button>
          <Link className="clear-link" href="/payments">Clear</Link>
        </form>
      </section>

      <section className="panel table-panel">
        <div className="panel-heading">
          <div>
            <h2>Payment records</h2>
            <p>{data ? `${data.total} matching record${data.total === 1 ? "" : "s"}` : "Records unavailable"}</p>
          </div>
          {data ? <span className="table-count">Page {currentPage}{totalPages ? ` of ${totalPages}` : ""}</span> : null}
        </div>
        {items.length ? (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Merchant</th>
                    <th>Amount</th>
                    <th>State</th>
                    <th>Created</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((payment) => (
                    <tr key={payment.id}>
                      <td><Link className="payment-link" href={`/payments/${payment.id}`}>{payment.id.slice(0, 8)}</Link></td>
                      <td className="merchant-cell">{payment.merchant_id}</td>
                      <td className="amount-cell">{formatAmount(payment.amount_minor, payment.currency)}</td>
                      <td><StatePill state={payment.state} /></td>
                      <td className="date-cell">{formatDate(payment.created_at)}</td>
                      <td className="date-cell">{formatDate(payment.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pagination" aria-label="Payment pages">
              <Link
                className={offset === 0 ? "page-link disabled" : "page-link"}
                aria-disabled={offset === 0}
                href={filterQuery(Math.max(0, offset - pageSize))}
              >
                Previous
              </Link>
              <span>Page {currentPage}</span>
              <Link
                className={items.length < pageSize || offset + pageSize >= (data?.total ?? 0) ? "page-link disabled" : "page-link"}
                aria-disabled={items.length < pageSize || offset + pageSize >= (data?.total ?? 0)}
                href={filterQuery(offset + pageSize)}
              >
                Next
              </Link>
            </nav>
          </>
        ) : (
          <div className="empty-state">
            <strong>No matching payments</strong>
            <p>Adjust the filters or create a new synthetic payment.</p>
          </div>
        )}
      </section>
    </div>
  );
}
