import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import exists, func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_db
from app.models.durable_job import DurableJob
from app.models.merchant import Merchant
from app.models.payment_attempt import PaymentAttempt
from app.models.payment_intent import PaymentIntent
from app.models.provider import Provider
from app.models.provider_event import ProviderEvent
from app.models.provider_simulation_transaction import ProviderSimulationTransaction
from app.models.state_transition import StateTransition
from app.schemas.payment import (
    PaymentAttemptRead,
    PaymentIntentCreate,
    MajorUnitPaymentCreate,
    PaymentIntentList,
    PaymentIntentRead,
    PaymentState,
    PaymentTimelineRead,
    ProviderSimulationEvidenceRead,
    ProviderEventRead,
    ReconciliationJobRead,
    StateTransitionRead,
)
from app.services.payment_intents import (
    IdempotencyKeyConflict,
    create_payment_intent,
)
from app.services.payment_amounts import (
    CURRENCY_PRECISION,
    InvalidMajorAmount,
    UnsupportedCurrency,
    major_amount_to_minor,
)
from app.schemas.payment import MajorUnitPaymentCreate

router = APIRouter(prefix="/payments", tags=["payments"])


@router.get("/currencies")
def supported_currencies() -> dict[str, dict[str, int]]:
    return {
        currency: {"precision": precision}
        for currency, precision in CURRENCY_PRECISION.items()
    }


@router.post(
    "/major-unit",
    response_model=PaymentIntentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_major_unit_payment(
    payload: MajorUnitPaymentCreate,
    response: Response,
    session: Session = Depends(get_db),
) -> PaymentIntentRead:
    try:
        amount_minor = major_amount_to_minor(payload.amount, payload.currency)
    except UnsupportedCurrency as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "unsupported_currency",
                "message": f"{payload.currency} is not supported.",
            },
        ) from error
    except InvalidMajorAmount as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "invalid_major_amount",
                "message": str(error),
            },
        ) from error

    minor_payload = PaymentIntentCreate(
        merchant_id=payload.merchant_id,
        amount_minor=amount_minor,
        currency=payload.currency,
        idempotency_key=payload.idempotency_key,
    )
    try:
        payment, merchant_id, created = create_payment_intent(
            session,
            minor_payload,
        )
    except IdempotencyKeyConflict as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "idempotency_key_payload_mismatch",
                "message": "This merchant has already used the idempotency key with a different payload.",
            },
        ) from error

    if not created:
        response.status_code = status.HTTP_200_OK
    return _read_model(
        payment,
        merchant_id,
        idempotency_result="CREATED" if created else "REPLAYED",
    )


def _read_model(
    payment: PaymentIntent,
    merchant_id: str,
    idempotency_result: str | None = None,
) -> PaymentIntentRead:
    return PaymentIntentRead(
        id=payment.id,
        merchant_id=merchant_id,
        amount_minor=payment.amount_minor,
        currency=payment.currency,
        idempotency_key=payment.idempotency_key,
        state=payment.current_state,
        created_at=payment.created_at,
        updated_at=payment.updated_at,
        idempotency_result=idempotency_result,
    )


@router.post(
    "",
    response_model=PaymentIntentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_payment(
    payload: PaymentIntentCreate,
    response: Response,
    session: Session = Depends(get_db),
) -> PaymentIntentRead:
    try:
        payment, merchant_id, created = create_payment_intent(session, payload)
    except IdempotencyKeyConflict as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "idempotency_key_payload_mismatch",
                "message": "This merchant has already used the idempotency key with a different payload.",
            },
        ) from error

    if not created:
        response.status_code = status.HTTP_200_OK
    return _read_model(
        payment,
        merchant_id,
        idempotency_result="CREATED" if created else "REPLAYED",
    )


@router.get("", response_model=PaymentIntentList)
def list_payments(
    merchant_id: str | None = Query(default=None, min_length=1, max_length=100),
    state: PaymentState | None = None,
    payment_id: uuid.UUID | None = None,
    provider_name: str | None = Query(default=None, pattern=r"^(provider_a|provider_b)$"),
    sort: str = Query(default="created_at_desc", pattern=r"^(created_at_desc|created_at_asc|updated_at_desc|updated_at_asc)$"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_db),
) -> PaymentIntentList:
    statement = select(PaymentIntent, Merchant.external_id).join(
        Merchant, Merchant.id == PaymentIntent.merchant_id
    )
    count_statement = (
        select(func.count())
        .select_from(PaymentIntent)
        .join(Merchant, Merchant.id == PaymentIntent.merchant_id)
    )
    if merchant_id is not None:
        statement = statement.where(Merchant.external_id == merchant_id.strip())
        count_statement = count_statement.where(
            Merchant.external_id == merchant_id.strip()
        )
    if state is not None:
        statement = statement.where(PaymentIntent.current_state == state.value)
        count_statement = count_statement.where(
            PaymentIntent.current_state == state.value
        )
    if payment_id is not None:
        statement = statement.where(PaymentIntent.id == payment_id)
        count_statement = count_statement.where(PaymentIntent.id == payment_id)
    if provider_name is not None:
        provider_filter = exists(
            select(PaymentAttempt.id).join(
                Provider,
                Provider.id == PaymentAttempt.provider_id,
            ).where(
                PaymentAttempt.payment_id == PaymentIntent.id,
                Provider.name == provider_name,
            )
        )
        statement = statement.where(provider_filter)
        count_statement = count_statement.where(provider_filter)

    sort_columns = {
        "created_at_desc": (PaymentIntent.created_at.desc(), PaymentIntent.id.desc()),
        "created_at_asc": (PaymentIntent.created_at.asc(), PaymentIntent.id.asc()),
        "updated_at_desc": (PaymentIntent.updated_at.desc(), PaymentIntent.id.desc()),
        "updated_at_asc": (PaymentIntent.updated_at.asc(), PaymentIntent.id.asc()),
    }
    statement = statement.order_by(*sort_columns[sort]).limit(limit).offset(offset)

    items = [
        _read_model(payment, external_id)
        for payment, external_id in session.execute(statement).all()
    ]
    total = session.scalar(count_statement) or 0
    return PaymentIntentList(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
        sort=sort,
    )


@router.get("/{payment_id}", response_model=PaymentIntentRead)
def get_payment(
    payment_id: uuid.UUID,
    session: Session = Depends(get_db),
) -> PaymentIntentRead:
    result = session.execute(
        select(PaymentIntent, Merchant.external_id)
        .join(Merchant, Merchant.id == PaymentIntent.merchant_id)
        .where(PaymentIntent.id == payment_id)
    ).one_or_none()
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "payment_not_found",
                "message": "The requested payment intent does not exist.",
            },
        )
    return _read_model(result[0], result[1])


@router.get("/{payment_id}/timeline", response_model=PaymentTimelineRead)
def get_payment_timeline(
    payment_id: uuid.UUID,
    session: Session = Depends(get_db),
) -> PaymentTimelineRead:
    payment_result = session.execute(
        select(PaymentIntent, Merchant.external_id)
        .join(Merchant, Merchant.id == PaymentIntent.merchant_id)
        .where(PaymentIntent.id == payment_id)
    ).one_or_none()
    if payment_result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "payment_not_found",
                "message": "The requested payment intent does not exist.",
            },
        )

    attempts = session.execute(
        select(PaymentAttempt, Provider.name)
        .join(Provider, Provider.id == PaymentAttempt.provider_id)
        .where(PaymentAttempt.payment_id == payment_id)
        .order_by(PaymentAttempt.attempt_number)
    ).all()
    provider_references = [
        attempt.provider_reference
        for attempt, _ in attempts
        if attempt.provider_reference is not None
    ]

    events = []
    if provider_references:
        events = session.execute(
            select(ProviderEvent, Provider.name)
            .join(Provider, Provider.id == ProviderEvent.provider_id)
            .where(
                ProviderEvent.payload["provider_reference"]
                .as_string()
                .in_(provider_references)
            )
            .order_by(ProviderEvent.received_at, ProviderEvent.id)
        ).all()

    transitions = session.scalars(
        select(StateTransition)
        .where(StateTransition.payment_id == payment_id)
        .order_by(StateTransition.occurred_at, StateTransition.id)
    ).all()
    reconciliation_jobs = session.scalars(
        select(DurableJob)
        .where(
            DurableJob.payment_id == payment_id,
            DurableJob.job_type == "RECONCILE_PAYMENT",
        )
        .order_by(DurableJob.created_at, DurableJob.id)
    ).all()

    provider_evidence = session.execute(
        select(ProviderSimulationTransaction, Provider.name)
        .join(Provider, Provider.id == ProviderSimulationTransaction.provider_id)
        .where(ProviderSimulationTransaction.payment_id == payment_id)
        .order_by(
            ProviderSimulationTransaction.created_at,
            ProviderSimulationTransaction.id,
        )
    ).all()

    return PaymentTimelineRead(
        payment=_read_model(payment_result[0], payment_result[1]),
        attempts=[
            PaymentAttemptRead(
                id=attempt.id,
                provider_name=provider_name,
                attempt_number=attempt.attempt_number,
                provider_reference=attempt.provider_reference,
                status=attempt.status,
                started_at=attempt.started_at,
                finished_at=attempt.finished_at,
                error_code=attempt.error_code,
                error_message=attempt.error_message,
                reason=attempt.reason,
            )
            for attempt, provider_name in attempts
        ],
        transitions=[
            StateTransitionRead(
                id=transition.id,
                from_state=transition.from_state,
                to_state=transition.to_state,
                reason=transition.reason,
                attempt_id=transition.attempt_id,
                provider_event_row_id=transition.provider_event_row_id,
                occurred_at=transition.occurred_at,
            )
            for transition in transitions
        ],
        provider_events=[
            ProviderEventRead(
                id=event.id,
                provider_name=provider_name,
                provider_event_id=event.provider_event_id,
                event_type=event.event_type,
                provider_reference=event.payload.get("provider_reference"),
                signature_valid=event.signature_valid,
                received_at=event.received_at,
                processed_at=event.processed_at,
                processing_result=event.processing_result,
            )
            for event, provider_name in events
        ],
        reconciliation_jobs=[
            ReconciliationJobRead(
                id=job.id,
                attempt_id=job.attempt_id,
                payment_id=job.payment_id,
                provider_name=job.provider_name,
                scenario=job.scenario,
                status=job.status,
                retry_count=job.retry_count,
                max_retries=job.max_retries,
                available_at=job.available_at,
                lease_owner=job.lease_owner,
                lease_expires_at=job.lease_expires_at,
                last_error=job.last_error,
                created_at=job.created_at,
                updated_at=job.updated_at,
            )
            for job in reconciliation_jobs
        ],
        provider_simulation_evidence=[
            ProviderSimulationEvidenceRead(
                provider_name=provider_name,
                provider_reference=evidence.provider_reference,
                scenario=evidence.scenario,
                outcome=evidence.outcome,
                accepted=evidence.accepted,
                status_query_count=evidence.status_query_count,
                created_at=evidence.created_at,
                updated_at=evidence.updated_at,
            )
            for evidence, provider_name in provider_evidence
        ],
    )
