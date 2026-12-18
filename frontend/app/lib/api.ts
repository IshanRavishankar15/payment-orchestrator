export type PaymentState =
  | "CREATED"
  | "PROCESSING"
  | "SUCCEEDED"
  | "FAILED"
  | "UNKNOWN";

export type PaymentIntent = {
  id: string;
  merchant_id: string;
  idempotency_key: string;
  amount_minor: number;
  currency: string;
  state: PaymentState;
  created_at: string;
  updated_at: string;
  idempotency_result?: "CREATED" | "REPLAYED" | null;
};

export type PaymentIntentList = {
  items: PaymentIntent[];
  total: number;
  limit: number;
  offset: number;
  sort: string;
};

export type OperationsSummary = {
  total_payments: number;
  state_counts: Record<string, number>;
  terminal_payments: number;
  attention_payments: number;
  provider_counts: Record<string, number>;
  attempt_counts: Record<string, number>;
  reconciliation_counts: Record<string, number>;
  job_counts: Record<string, number>;
  recent_payments: PaymentIntent[];
  recent_transitions: PaymentTransition[];
  reconciliation_activity: ReconciliationJob[];
};

export type PaymentTransition = {
  id: string;
  from_state: PaymentState | null;
  to_state: PaymentState;
  reason: string;
  attempt_id: string | null;
  provider_event_row_id: string | null;
  occurred_at: string;
};

export type ReconciliationJob = {
  id: string;
  attempt_id: string | null;
  payment_id: string;
  provider_name: string;
  scenario: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "DEAD";
  retry_count: number;
  max_retries: number;
  available_at: string;
  lease_owner: string | null;
  lease_expires_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentTimeline = {
  payment: PaymentIntent;
  attempts: {
    id: string;
    provider_name: string;
    attempt_number: number;
    provider_reference: string | null;
    status: string;
    started_at: string;
    finished_at: string | null;
    error_code: string | null;
    error_message: string | null;
    reason: string | null;
  }[];
  transitions: {
    id: string;
    from_state: PaymentState | null;
    to_state: PaymentState;
    reason: string;
    attempt_id: string | null;
    provider_event_row_id: string | null;
    occurred_at: string;
  }[];
  provider_events: {
    id: string;
    provider_name: string;
    provider_event_id: string;
    event_type: string;
    provider_reference: string | null;
    signature_valid: boolean;
    received_at: string;
    processed_at: string | null;
    processing_result: string | null;
  }[];
  provider_simulation_evidence: {
    provider_name: string;
    provider_reference: string;
    scenario: string;
    outcome: string;
    accepted: boolean | null;
    status_query_count: number;
    created_at: string;
    updated_at: string;
  }[];
  reconciliation_jobs: {
    id: string;
    attempt_id: string | null;
    payment_id: string;
    provider_name: string;
    scenario: string;
    status: string;
    retry_count: number;
    max_retries: number;
    available_at: string;
    lease_owner: string | null;
    lease_expires_at: string | null;
    last_error: string | null;
    created_at: string;
    updated_at: string;
  }[];
};

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    path: string,
    public readonly detail?: unknown,
  ) {
    super(
      typeof detail === "object" &&
      detail !== null &&
      "message" in detail &&
      typeof (detail as { message?: unknown }).message === "string"
        ? (detail as { message: string }).message
        : `Backend request ${path} failed with HTTP ${status}.`,
    );
    this.name = "ApiError";
  }
}

export async function fetchApi<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const apiBaseUrl = process.env.API_BASE_URL ?? "http://localhost:8000";
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    cache: "no-store",
  });
  const body = await response.text();
  if (!response.ok) {
    let detail: unknown;
    try {
      detail = body ? JSON.parse(body) : undefined;
      if (
        typeof detail === "object" &&
        detail !== null &&
        "detail" in detail
      ) {
        detail = (detail as { detail: unknown }).detail;
      }
    } catch {
      detail = body || undefined;
    }
    throw new ApiError(response.status, path, detail);
  }
  return (body ? JSON.parse(body) : undefined) as T;
}
