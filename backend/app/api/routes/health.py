import logging

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import engine

logger = logging.getLogger(__name__)
router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "payment-orchestrator-api",
        "api": "ready",
        "database": "unknown",
        "worker": "not_verified",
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
                "worker": "not_verified",
            },
        )
    return {
        "status": "ready",
        "dependency": "database",
        "api": "ready",
        "database": "ready",
        "worker": "not_verified",
    }
