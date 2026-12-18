import uuid
from decimal import Decimal
from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.providers.base import ProviderScenario


MerchantIdentifier = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)
]
IdempotencyKey = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
]
CurrencyCode = Annotated[
    str, StringConstraints(pattern=r"^[A-Z]{3}$", min_length=3, max_length=3)
]


class PaymentState(StrEnum):
    CREATED = "CREATED"
    PROCESSING = "PROCESSING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    UNKNOWN = "UNKNOWN"


class PaymentIntentCreate(BaseModel):
    merchant_id: MerchantIdentifier
    amount_minor: Annotated[int, Field(gt=0, le=2_147_483_647)]
    currency: CurrencyCode
    idempotency_key: IdempotencyKey


class MajorUnitPaymentCreate(BaseModel):
    merchant_id: MerchantIdentifier
    amount: Decimal = Field(gt=0)
    currency: CurrencyCode
    idempotency_key: IdempotencyKey


class SimulationPaymentCreate(PaymentIntentCreate):
    scenario: ProviderScenario = ProviderScenario.SUCCESS
    provider_name: Annotated[
        str, StringConstraints(pattern=r"^(provider_a|provider_b)$")
    ] = "provider_a"


class MajorUnitSimulationCreate(MajorUnitPaymentCreate):
    scenario: ProviderScenario = ProviderScenario.SUCCESS
    provider_name: Annotated[
        str, StringConstraints(pattern=r"^(provider_a|provider_b)$")
    ] = "provider_a"


class ProviderCallback(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider_event_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
    ]
    event_type: Annotated[
        str, StringConstraints(pattern=r"^(PAYMENT_SUCCEEDED|PAYMENT_DECLINED)$")
    ]
    provider_reference: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
    ]


class ProviderCallbackDemo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    provider_name: Literal["provider_a", "provider_b"]
    provider_reference: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
    ]
    event_id: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
    ]
    event_type: Literal["PAYMENT_SUCCEEDED", "PAYMENT_DECLINED"]


class PaymentIntentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    merchant_id: str
    amount_minor: int
    currency: str
    idempotency_key: str
    state: PaymentState
    created_at: datetime
    updated_at: datetime
    idempotency_result: Literal["CREATED", "REPLAYED"] | None = None


class PaymentIntentList(BaseModel):
    items: list[PaymentIntentRead]
    total: int
    limit: int
    offset: int
    sort: str


class PaymentAttemptRead(BaseModel):
    id: uuid.UUID
    provider_name: str
    attempt_number: int
    provider_reference: str | None
    status: str
    started_at: datetime
    finished_at: datetime | None
    error_code: str | None
    error_message: str | None
    reason: str | None


class StateTransitionRead(BaseModel):
    id: uuid.UUID
    from_state: PaymentState | None
    to_state: PaymentState
    reason: str
    attempt_id: uuid.UUID | None
    provider_event_row_id: uuid.UUID | None
    occurred_at: datetime


class ProviderEventRead(BaseModel):
    id: uuid.UUID
    provider_name: str
    provider_event_id: str
    event_type: str
    provider_reference: str | None
    signature_valid: bool
    received_at: datetime
    processed_at: datetime | None
    processing_result: str | None


class ReconciliationJobRead(BaseModel):
    id: uuid.UUID
    attempt_id: uuid.UUID | None
    payment_id: uuid.UUID
    provider_name: str
    scenario: str
    status: str
    retry_count: int
    max_retries: int
    available_at: datetime
    lease_owner: str | None
    lease_expires_at: datetime | None
    last_error: str | None
    created_at: datetime
    updated_at: datetime


class ProviderSimulationEvidenceRead(BaseModel):
    provider_name: str
    provider_reference: str
    scenario: str
    outcome: str
    accepted: bool | None
    status_query_count: int
    created_at: datetime
    updated_at: datetime


class DurableJobRead(ReconciliationJobRead):
    job_type: str


class DurableJobList(BaseModel):
    items: list[DurableJobRead]
    total: int
    limit: int
    offset: int


class ReconciliationPaymentRead(BaseModel):
    payment: PaymentIntentRead
    attempt: PaymentAttemptRead
    job: ReconciliationJobRead


class ReconciliationList(BaseModel):
    items: list[ReconciliationPaymentRead]
    total: int
    limit: int
    offset: int


class OperationsSummary(BaseModel):
    total_payments: int
    state_counts: dict[str, int]
    terminal_payments: int
    attention_payments: int
    provider_counts: dict[str, int]
    attempt_counts: dict[str, int]
    reconciliation_counts: dict[str, int]
    job_counts: dict[str, int]
    recent_payments: list[PaymentIntentRead]
    recent_transitions: list[StateTransitionRead]
    reconciliation_activity: list[ReconciliationJobRead]


class PaymentTimelineRead(BaseModel):
    payment: PaymentIntentRead
    attempts: list[PaymentAttemptRead]
    transitions: list[StateTransitionRead]
    provider_events: list[ProviderEventRead]
    reconciliation_jobs: list[ReconciliationJobRead]
    provider_simulation_evidence: list[ProviderSimulationEvidenceRead]


class GuidedDemoStep(BaseModel):
    number: int
    title: str
    scenario: str | None = None
    payment_id: uuid.UUID | None = None
    state: str | None = None
    outcome: str
    explanation: str


class GuidedDemoRead(BaseModel):
    steps: list[GuidedDemoStep]
