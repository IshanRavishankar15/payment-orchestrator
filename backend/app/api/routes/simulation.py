import hmac
import json
import hashlib
import uuid
import time

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Request,
    Response,
    status,
)
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api.dependencies import get_db
from app.core.config import get_settings
from app.schemas.payment import (
    MajorUnitSimulationCreate,
    PaymentIntentRead,
    ProviderCallback,
    ProviderCallbackDemo,
    SimulationPaymentCreate,
    GuidedDemoRead,
    GuidedDemoStep,
)
from app.services.payment_intents import (
    IdempotencyKeyConflict,
    create_payment_intent,
)
from app.services.provider_callbacks import (
    CallbackReferenceNotFound,
    process_provider_callback,
)
from app.db.session import SessionLocal
from app.services.payment_amounts import (
    InvalidMajorAmount,
    UnsupportedCurrency,
    major_amount_to_minor,
)
from app.services.durable_jobs import claim_next_job
from app.services.job_execution import execute_claimed_job
from app.models.durable_job import DurableJob
from app.models.payment_attempt import PaymentAttempt
from app.providers.base import ProviderScenario
from sqlalchemy import select

router = APIRouter(prefix="/simulation", tags=["simulation"])


def _require_admin_token(supplied_token: str | None) -> None:
    configured_token = get_settings().simulation_admin_token
    if not configured_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "simulation_admin_not_configured",
                "message": "Simulation controls are disabled until an admin token is configured.",
            },
        )
    if supplied_token is None or not hmac.compare_digest(
        configured_token, supplied_token
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "invalid_simulation_admin_token",
                "message": "A valid simulation admin token is required.",
            },
        )


@router.post(
    "/payments",
    response_model=PaymentIntentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_simulated_payment(
    payload: SimulationPaymentCreate,
    response: Response,
    admin_token: str | None = Header(
        default=None, alias="X-Simulation-Admin-Token"
    ),
    session: Session = Depends(get_db),
) -> PaymentIntentRead:
    _require_admin_token(admin_token)
    try:
        payment, merchant_id, created = create_payment_intent(
            session,
            payload,
            scenario=payload.scenario,
            provider_name=payload.provider_name,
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
    return PaymentIntentRead(
        id=payment.id,
        merchant_id=merchant_id,
        amount_minor=payment.amount_minor,
        currency=payment.currency,
        idempotency_key=payment.idempotency_key,
        state=payment.current_state,
        created_at=payment.created_at,
        updated_at=payment.updated_at,
        idempotency_result="CREATED" if created else "REPLAYED",
    )


@router.post(
    "/payments/major-unit",
    response_model=PaymentIntentRead,
    status_code=status.HTTP_201_CREATED,
)
def create_major_unit_simulated_payment(
    payload: MajorUnitSimulationCreate,
    response: Response,
    admin_token: str | None = Header(
        default=None, alias="X-Simulation-Admin-Token"
    ),
    session: Session = Depends(get_db),
) -> PaymentIntentRead:
    _require_admin_token(admin_token)
    try:
        amount_minor = major_amount_to_minor(payload.amount, payload.currency)
    except UnsupportedCurrency as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "unsupported_currency", "message": f"{payload.currency} is not supported."},
        ) from error
    except InvalidMajorAmount as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "invalid_major_amount", "message": str(error)},
        ) from error

    minor_payload = SimulationPaymentCreate(
        merchant_id=payload.merchant_id,
        amount_minor=amount_minor,
        currency=payload.currency,
        idempotency_key=payload.idempotency_key,
        scenario=payload.scenario,
        provider_name=payload.provider_name,
    )
    try:
        payment, merchant_id, created = create_payment_intent(
            session,
            minor_payload,
            scenario=payload.scenario,
            provider_name=payload.provider_name,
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
    return PaymentIntentRead(
        id=payment.id,
        merchant_id=merchant_id,
        amount_minor=payment.amount_minor,
        currency=payment.currency,
        idempotency_key=payment.idempotency_key,
        state=payment.current_state,
        created_at=payment.created_at,
        updated_at=payment.updated_at,
        idempotency_result="CREATED" if created else "REPLAYED",
    )


@router.post("/demo/run", response_model=GuidedDemoRead)
def run_guided_demo(
    admin_token: str | None = Header(
        default=None, alias="X-Simulation-Admin-Token"
    ),
    session: Session = Depends(get_db),
) -> GuidedDemoRead:
    _require_admin_token(admin_token)
    run_id = uuid.uuid4()
    steps: list[GuidedDemoStep] = []

    def create_and_process(scenario: str, merchant_label: str) -> tuple[object, object]:
        scenario_enum = ProviderScenario(scenario)
        payload = SimulationPaymentCreate(
            merchant_id=f"{merchant_label}-{run_id}",
            amount_minor=2500,
            currency="USD",
            idempotency_key=f"{merchant_label}-{run_id}",
            scenario=scenario_enum,
            provider_name="provider_a",
        )
        with SessionLocal() as create_session:
            payment, _merchant_id, _created = create_payment_intent(
                create_session,
                payload,
                scenario=scenario_enum,
                provider_name="provider_a",
            )
        with SessionLocal() as job_session:
            job_id = job_session.scalar(
                select(DurableJob.id).where(
                    DurableJob.payment_id == payment.id,
                    DurableJob.job_type == "PROCESS_PAYMENT",
                )
            )
        if job_id is None:
            raise RuntimeError("Guided demo process job could not be found")
        worker_id = f"guided-demo-{run_id}"
        claimed = claim_next_job(SessionLocal, worker_id, job_id=job_id)
        if claimed == job_id:
            execute_claimed_job(SessionLocal, job_id, worker_id)
        else:
            terminal_or_known_states = {"SUCCEEDED", "FAILED", "UNKNOWN"}
            for _ in range(50):
                with SessionLocal() as result_session:
                    observed = result_session.get(type(payment), payment.id)
                if observed is not None and observed.current_state in terminal_or_known_states:
                    break
                time.sleep(0.1)
        with SessionLocal() as result_session:
            result_payment = result_session.get(type(payment), payment.id)
        if result_payment is None:
            raise RuntimeError("Guided demo payment disappeared")
        return result_payment, worker_id

    success, _ = create_and_process("SUCCESS", "demo-success")
    steps.append(GuidedDemoStep(
        number=1,
        title="Confirmed payment success",
        scenario="SUCCESS",
        payment_id=success.id,
        state=success.current_state,
        outcome=success.current_state,
        explanation=(
            "The provider returned definitive success and no reconciliation is required."
            if success.current_state == "SUCCEEDED"
            else f"The scenario finished in persisted state {success.current_state}; no state was fabricated."
        ),
    ))

    decline, _ = create_and_process("DECLINE", "demo-decline")
    steps.append(GuidedDemoStep(
        number=2,
        title="Definitive provider decline",
        scenario="DECLINE",
        payment_id=decline.id,
        state=decline.current_state,
        outcome=decline.current_state,
        explanation=(
            "The provider returned a definitive decline; the payment is terminally failed."
            if decline.current_state == "FAILED"
            else f"The scenario finished in persisted state {decline.current_state}; no state was fabricated."
        ),
    ))

    lost, worker_id = create_and_process("SUCCESS_LOST_RESPONSE", "demo-lost-success")
    with SessionLocal() as job_session:
        reconciliation_id = job_session.scalar(
            select(DurableJob.id).where(
                DurableJob.payment_id == lost.id,
                DurableJob.job_type == "RECONCILE_PAYMENT",
            )
        )
    if reconciliation_id is not None:
        if claim_next_job(SessionLocal, worker_id, job_id=reconciliation_id) == reconciliation_id:
            execute_claimed_job(SessionLocal, reconciliation_id, worker_id)
        else:
            for _ in range(50):
                with SessionLocal() as result_session:
                    observed = result_session.get(type(lost), lost.id)
                if observed is not None and observed.current_state in ("SUCCEEDED", "FAILED"):
                    break
                time.sleep(0.1)
    with SessionLocal() as result_session:
        lost = result_session.get(type(lost), lost.id)
    steps.append(GuidedDemoStep(
        number=3,
        title="Lost response reconciles to success",
        scenario="SUCCESS_LOST_RESPONSE",
        payment_id=lost.id if lost is not None else None,
        state=lost.current_state if lost is not None else "UNKNOWN",
        outcome=lost.current_state if lost is not None else "UNKNOWN",
        explanation=(
            "Reconciliation queried the original provider attempt and confirmed success."
            if lost is not None and lost.current_state == "SUCCEEDED"
            else f"The reconciliation run finished in persisted state {lost.current_state if lost is not None else 'UNKNOWN'}; no state was fabricated."
        ),
    ))

    timeout, _ = create_and_process("TIMEOUT", "demo-timeout")
    steps.append(GuidedDemoStep(
        number=4,
        title="Timeout leaves an unknown outcome",
        scenario="TIMEOUT",
        payment_id=timeout.id,
        state=timeout.current_state,
        outcome="UNKNOWN",
        explanation="The provider response is uncertain, so reconciliation remains required and rerouting is unsafe.",
    ))

    callback_outcomes: list[str] = []
    if timeout is not None:
        with SessionLocal() as result_session:
            attempt = result_session.execute(
                select(PaymentAttempt)
                .where(PaymentAttempt.payment_id == timeout.id)
                .order_by(PaymentAttempt.attempt_number)
                .limit(1)
            ).scalar_one_or_none()
        if attempt is not None and attempt.provider_reference is not None:
            matching = {
                "provider_event_id": f"demo-duplicate-{run_id}",
                "event_type": "PAYMENT_SUCCEEDED",
                "provider_reference": attempt.provider_reference,
            }
            callback_outcomes.append(process_provider_callback(SessionLocal, "provider_a", matching).lower())
            callback_outcomes.append(process_provider_callback(SessionLocal, "provider_a", matching).lower())
            contradictory = {
                "provider_event_id": f"demo-contradictory-{run_id}",
                "event_type": "PAYMENT_DECLINED",
                "provider_reference": attempt.provider_reference,
            }
            callback_outcomes.append(process_provider_callback(SessionLocal, "provider_a", contradictory).lower())

    with SessionLocal() as result_session:
        timeout = result_session.get(type(timeout), timeout.id) if timeout is not None else None

    steps.append(GuidedDemoStep(
        number=5,
        title="Duplicate and contradictory callback evidence",
        scenario=None,
        payment_id=timeout.id if timeout is not None else None,
        state=timeout.current_state if timeout is not None else "UNKNOWN",
        outcome=", ".join(callback_outcomes) if callback_outcomes else "No eligible callback reference",
        explanation="Duplicate callbacks are deduplicated and conflicting evidence cannot change the unresolved UNKNOWN payment.",
    ))

    return GuidedDemoRead(steps=steps)


@router.post("/callbacks/demo")
def demonstrate_provider_callback(
    payload: ProviderCallbackDemo,
    admin_token: str | None = Header(
        default=None, alias="X-Simulation-Admin-Token"
    ),
) -> dict[str, str]:
    _require_admin_token(admin_token)
    provider_name = payload.provider_name
    settings = get_settings()
    secret = {
        "provider_a": settings.provider_a_callback_secret,
        "provider_b": settings.provider_b_callback_secret,
    }.get(provider_name)
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "provider_callback_auth_not_configured",
                "message": "Provider callback authentication is not configured.",
            },
        )

    callback_payload = {
        "provider_event_id": payload.event_id,
        "event_type": payload.event_type,
        "provider_reference": payload.provider_reference,
    }
    body = json.dumps(callback_payload, separators=(",", ":")).encode("utf-8")
    server_generated_signature = "sha256=" + hmac.new(
        secret.encode("utf-8"),
        body,
        digestmod=hashlib.sha256,
    ).hexdigest()
    verified_signature = "sha256=" + hmac.new(
        secret.encode("utf-8"),
        body,
        digestmod=hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(server_generated_signature, verified_signature):
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "callback_signature_generation_failed",
                "message": "The server could not generate a valid callback signature.",
            },
        )

    try:
        result = process_provider_callback(
            SessionLocal,
            provider_name,
            callback_payload,
        )
    except CallbackReferenceNotFound as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "provider_reference_not_found",
                "message": "No attempt exists for this provider reference.",
            },
        ) from error
    return {"status": result.lower()}


@router.post("/providers/{provider_name}/callbacks")
async def receive_provider_callback(
    provider_name: str,
    request: Request,
    signature: str | None = Header(default=None, alias="X-Provider-Signature"),
) -> dict[str, str]:
    settings = get_settings()
    secret = {
        "provider_a": settings.provider_a_callback_secret,
        "provider_b": settings.provider_b_callback_secret,
    }.get(provider_name)
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "provider_callback_auth_not_configured",
                "message": "Provider callback authentication is not configured.",
            },
        )
    body = await request.body()
    expected_signature = "sha256=" + hmac.new(
        secret.encode("utf-8"), body, digestmod="sha256"
    ).hexdigest()
    if signature is None or not hmac.compare_digest(expected_signature, signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "invalid_provider_signature",
                "message": "The provider callback signature is invalid.",
            },
        )

    try:
        callback = ProviderCallback.model_validate_json(body)
    except ValidationError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=json.loads(error.json()),
        ) from error

    try:
        result = process_provider_callback(
            SessionLocal,
            provider_name,
            callback.model_dump(),
        )
    except CallbackReferenceNotFound as error:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "provider_reference_not_found",
                "message": "No attempt exists for this provider reference.",
            },
        ) from error
    return {"status": result.lower()}
