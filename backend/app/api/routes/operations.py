import uuid
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.dependencies import get_db
from app.models.durable_job import DurableJob
from app.models.merchant import Merchant
from app.models.payment_attempt import PaymentAttempt
from app.models.payment_intent import PaymentIntent
from app.models.provider import Provider
from app.models.state_transition import StateTransition
from app.schemas.payment import (
    DurableJobList,
    DurableJobRead,
    OperationsSummary,
    PaymentAttemptRead,
    PaymentIntentRead,
    PaymentState,
    ReconciliationJobRead,
    ReconciliationList,
    ReconciliationPaymentRead,
    StateTransitionRead,
)

router = APIRouter(tags=["operations"])


def _payment_read(
    payment: PaymentIntent,
    merchant_id: str,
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
    )


def _job_read(job: DurableJob) -> DurableJobRead:
    return DurableJobRead(
        id=job.id,
        job_type=job.job_type,
        payment_id=job.payment_id,
        attempt_id=job.attempt_id,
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


def _reconciliation_job_read(job: DurableJob) -> ReconciliationJobRead:
    return ReconciliationJobRead(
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


@router.get("/operations/summary", response_model=OperationsSummary)
def operations_summary(session: Session = Depends(get_db)) -> OperationsSummary:
    state_counts = {
        state.value: 0
        for state in PaymentState
    }
    for state, count in session.execute(
        select(PaymentIntent.current_state, func.count())
        .select_from(PaymentIntent)
        .group_by(PaymentIntent.current_state)
    ).all():
        state_counts[state] = count

    total_payments = session.scalar(
        select(func.count()).select_from(PaymentIntent)
    ) or 0
    terminal_payments = sum(
        state_counts[state]
        for state in ("SUCCEEDED", "FAILED")
    )
    attention_payments = state_counts["UNKNOWN"] + state_counts["FAILED"]

    provider_counts = {
        provider_name: count
        for provider_name, count in session.execute(
            select(Provider.name, func.count(PaymentAttempt.id))
            .join(PaymentAttempt, PaymentAttempt.provider_id == Provider.id)
            .group_by(Provider.name)
        ).all()
    }
    attempt_counts = {
        attempt_status: count
        for attempt_status, count in session.execute(
            select(PaymentAttempt.status, func.count())
            .select_from(PaymentAttempt)
            .group_by(PaymentAttempt.status)
        ).all()
    }

    reconciliation_counts = {
        job_status: 0
        for job_status in ("PENDING", "PROCESSING", "COMPLETED", "DEAD")
    }
    for job_status, count in session.execute(
        select(DurableJob.status, func.count())
        .where(DurableJob.job_type == "RECONCILE_PAYMENT")
        .group_by(DurableJob.status)
    ).all():
        reconciliation_counts[job_status] = count

    job_counts = {
        job_status: 0
        for job_status in ("PENDING", "PROCESSING", "COMPLETED", "DEAD")
    }
    for job_status, count in session.execute(
        select(DurableJob.status, func.count())
        .select_from(DurableJob)
        .group_by(DurableJob.status)
    ).all():
        job_counts[job_status] = count

    recent_rows = session.execute(
        select(PaymentIntent, Merchant.external_id)
        .join(Merchant, Merchant.id == PaymentIntent.merchant_id)
        .order_by(PaymentIntent.updated_at.desc(), PaymentIntent.id.desc())
        .limit(5)
    ).all()
    recent_payments = [
        _payment_read(payment, merchant_id)
        for payment, merchant_id in recent_rows
    ]

    recent_transitions = [
        StateTransitionRead(
            id=transition.id,
            from_state=transition.from_state,
            to_state=transition.to_state,
            reason=transition.reason,
            attempt_id=transition.attempt_id,
            provider_event_row_id=transition.provider_event_row_id,
            occurred_at=transition.occurred_at,
        )
        for transition in session.scalars(
            select(StateTransition)
            .order_by(StateTransition.occurred_at.desc(), StateTransition.id.desc())
            .limit(10)
        ).all()
    ]

    reconciliation_activity = [
        _reconciliation_job_read(job)
        for job in session.scalars(
            select(DurableJob)
            .where(DurableJob.job_type == "RECONCILE_PAYMENT")
            .order_by(DurableJob.updated_at.desc(), DurableJob.id.desc())
            .limit(10)
        ).all()
    ]

    return OperationsSummary(
        total_payments=total_payments,
        state_counts=state_counts,
        terminal_payments=terminal_payments,
        attention_payments=attention_payments,
        provider_counts=provider_counts,
        attempt_counts=attempt_counts,
        reconciliation_counts=reconciliation_counts,
        job_counts=job_counts,
        recent_payments=recent_payments,
        recent_transitions=recent_transitions,
        reconciliation_activity=reconciliation_activity,
    )


@router.get("/jobs", response_model=DurableJobList)
def list_jobs(
    status: Literal["PENDING", "PROCESSING", "COMPLETED", "DEAD"] | None = None,
    job_type: Literal["PROCESS_PAYMENT", "RECONCILE_PAYMENT"] | None = None,
    provider_name: Literal["provider_a", "provider_b"] | None = None,
    payment_id: uuid.UUID | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_db),
) -> DurableJobList:
    statement = select(DurableJob)
    count_statement = select(func.count()).select_from(DurableJob)
    if status is not None:
        statement = statement.where(DurableJob.status == status)
        count_statement = count_statement.where(DurableJob.status == status)
    if job_type is not None:
        statement = statement.where(DurableJob.job_type == job_type)
        count_statement = count_statement.where(DurableJob.job_type == job_type)
    if provider_name is not None:
        statement = statement.where(DurableJob.provider_name == provider_name)
        count_statement = count_statement.where(
            DurableJob.provider_name == provider_name
        )
    if payment_id is not None:
        statement = statement.where(DurableJob.payment_id == payment_id)
        count_statement = count_statement.where(DurableJob.payment_id == payment_id)

    statement = statement.order_by(
        DurableJob.available_at.desc(),
        DurableJob.created_at.desc(),
        DurableJob.id.desc(),
    ).limit(limit).offset(offset)
    items = [_job_read(job) for job in session.scalars(statement).all()]
    total = session.scalar(count_statement) or 0
    return DurableJobList(items=items, total=total, limit=limit, offset=offset)


@router.get("/jobs/{job_id}", response_model=DurableJobRead)
def get_job(job_id: uuid.UUID, session: Session = Depends(get_db)) -> DurableJobRead:
    job = session.get(DurableJob, job_id)
    if job is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "durable_job_not_found",
                "message": "The requested durable job does not exist.",
            },
        )
    return _job_read(job)


@router.get("/reconciliation", response_model=ReconciliationList)
def reconciliation_list(
    status: Literal["PENDING", "PROCESSING", "COMPLETED", "DEAD"] | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    session: Session = Depends(get_db),
) -> ReconciliationList:
    statement = (
        select(PaymentIntent, Merchant.external_id, PaymentAttempt, DurableJob)
        .join(Merchant, Merchant.id == PaymentIntent.merchant_id)
        .join(DurableJob, DurableJob.payment_id == PaymentIntent.id)
        .join(PaymentAttempt, PaymentAttempt.id == DurableJob.attempt_id)
        .where(
            PaymentIntent.current_state == PaymentState.UNKNOWN.value,
            DurableJob.job_type == "RECONCILE_PAYMENT",
        )
    )
    count_statement = (
        select(func.count())
        .select_from(PaymentIntent)
        .join(DurableJob, DurableJob.payment_id == PaymentIntent.id)
        .where(
            PaymentIntent.current_state == PaymentState.UNKNOWN.value,
            DurableJob.job_type == "RECONCILE_PAYMENT",
        )
    )
    if status is not None:
        statement = statement.where(DurableJob.status == status)
        count_statement = count_statement.where(DurableJob.status == status)

    statement = statement.order_by(
        PaymentIntent.updated_at.desc(),
        PaymentIntent.id.desc(),
        DurableJob.id.desc(),
    ).limit(limit).offset(offset)

    items: list[ReconciliationPaymentRead] = []
    for payment, merchant_id, attempt, job in session.execute(statement).all():
        provider_name = session.scalar(
            select(Provider.name).where(Provider.id == attempt.provider_id)
        )
        if provider_name is None:
            continue
        items.append(
            ReconciliationPaymentRead(
                payment=_payment_read(payment, merchant_id),
                attempt=PaymentAttemptRead(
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
                ),
                job=_reconciliation_job_read(job),
            )
        )
    total = session.scalar(count_statement) or 0
    return ReconciliationList(
        items=items,
        total=total,
        limit=limit,
        offset=offset,
    )
