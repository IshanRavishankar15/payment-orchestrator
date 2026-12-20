import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.db.session import SessionLocal
from app.models.merchant import Merchant
from app.models.payment_intent import PaymentIntent


def _find_cleanup_script() -> Path:
    candidates = [
        Path("/scripts/cleanup_demo_data.py"),
        Path(__file__).resolve().parents[2] / "scripts" / "cleanup_demo_data.py",
    ]
    for parent in Path(__file__).resolve().parents:
        candidates.append(parent / "scripts" / "cleanup_demo_data.py")
    for path in candidates:
        if path.exists():
            return path
    raise FileNotFoundError("cleanup_demo_data.py could not be located")


SCRIPT_PATH = _find_cleanup_script()
SPEC = importlib.util.spec_from_file_location("cleanup_demo_data", SCRIPT_PATH)
assert SPEC and SPEC.loader
cleanup_module = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = cleanup_module
SPEC.loader.exec_module(cleanup_module)


def test_cleanup_count_bounds() -> None:
    assert cleanup_module.validate_count(100) == 100
    assert cleanup_module.validate_count(200) == 200
    with pytest.raises(ValueError):
        cleanup_module.validate_count(99)
    with pytest.raises(ValueError):
        cleanup_module.validate_count(201)


def test_cleanup_dry_run_and_apply_preserve_unrelated_payment() -> None:
    engine = SessionLocal().get_bind()
    with SessionLocal() as session, session.begin():
        merchant = Merchant(external_id="cleanup-test")
        session.add(merchant)
        session.flush()
        base = datetime.now(timezone.utc)
        payments = []
        for index in range(101):
            payments.append(PaymentIntent(
                merchant_id=merchant.id,
                amount_minor=100,
                currency="USD",
                idempotency_key=f"cleanup-{index}",
                request_fingerprint="cleanup",
                current_state="SUCCEEDED",
                created_at=base - timedelta(minutes=101 - index),
            ))
        session.add_all(payments)

    dry_result = cleanup_module.run_cleanup(engine, 100, apply=False)
    assert dry_result.selected_count == 100
    assert dry_result.remaining_payments == 101

    applied = cleanup_module.run_cleanup(engine, 100, apply=True)
    assert applied.selected_count == 100
    assert applied.deleted_counts["payment_intents"] == 100
    assert applied.remaining_payments == 1
    assert all(count == 0 for count in applied.orphan_counts.values())

    with SessionLocal() as session, session.begin():
        remaining = session.query(PaymentIntent).all()
        assert len(remaining) == 1
        assert remaining[0].idempotency_key == "cleanup-100"
        remaining_id = remaining[0].id
        remaining_merchant_id = remaining[0].merchant_id
        if remaining_id is not None:
            session.query(PaymentIntent).filter(PaymentIntent.id == remaining_id).delete()
            session.query(Merchant).filter(Merchant.id == remaining_merchant_id).delete()
