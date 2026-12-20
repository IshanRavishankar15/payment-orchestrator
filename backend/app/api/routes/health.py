import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy import select, func
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.session import engine
from app.db.session import SessionLocal
from app.models.worker_heartbeat import WorkerHeartbeat

logger = logging.getLogger(__name__)
router = APIRouter(tags=["health"])


def _worker_status(session: Session) -> str:
    heartbeat = session.scalar(
        select(WorkerHeartbeat.heartbeat_at)
        .order_by(WorkerHeartbeat.heartbeat_at.desc())
        .limit(1)
    )
    if heartbeat is None:
        return "stale"
    age = session.scalar(
        select(func.extract("epoch", func.now() - heartbeat))
    )
    return "ready" if age is not None and age <= 15 else "stale"


@router.get("/health")
def health() -> dict[str, str]:
    database_status = "ready"
    worker_status = "stale"
    try:
        with SessionLocal() as session:
            session.execute(text("SELECT 1"))
            worker_status = _worker_status(session)
    except SQLAlchemyError:
        database_status = "unavailable"
        worker_status = "unavailable"
    return {
        "status": "ok",
        "service": "payment-orchestrator-api",
        "api": "ready",
        "database": database_status,
        "worker": worker_status,
    }


@router.get("/ready", response_model=None)
def readiness() -> JSONResponse | dict[str, str]:
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
    except SQLAlchemyError:
        logger.exception("Database readiness check failed")
        return JSONResponse(
            status_code=503,
            content={
                "status": "not_ready",
                "dependency": "database",
                "api": "ready",
                "database": "unavailable",
                "worker": "unavailable",
            },
        )
    worker_status = "stale"
    try:
        with SessionLocal() as session:
            worker_status = _worker_status(session)
    except SQLAlchemyError:
        worker_status = "unavailable"
    return {
        "status": "ready",
        "dependency": "database",
        "api": "ready",
        "database": "ready",
        "worker": worker_status,
    }
