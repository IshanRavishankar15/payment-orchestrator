import uuid
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.api.routes import simulation
from app.main import app
from app.providers.base import ProviderScenario
from app.db.session import SessionLocal
from app.models.durable_job import DurableJob
from app.services.durable_jobs import claim_next_job
from app.services.job_execution import execute_claimed_job
from sqlalchemy import select


def _configure_simulation(monkeypatch) -> None:
    monkeypatch.setattr(
        simulation,
        "get_settings",
        lambda: SimpleNamespace(
            simulation_admin_token="phase1-admin",
            provider_a_callback_secret="phase1-provider-a",
            provider_b_callback_secret="phase1-provider-b",
        ),
    )


def _create_simulated_payment(
    scenario: ProviderScenario,
    provider_name: str,
) -> uuid.UUID:
    payload = {
        "merchant_id": f"phase1-{uuid.uuid4()}",
        "amount_minor": 2500,
        "currency": "INR",
        "idempotency_key": f"phase1-key-{uuid.uuid4()}",
        "scenario": scenario.value,
        "provider_name": provider_name,
    }
    with TestClient(app) as client:
        response = client.post(
            "/simulation/payments",
            json=payload,
            headers={"X-Simulation-Admin-Token": "phase1-admin"},
        )
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


def _run_job(job_id: uuid.UUID) -> None:
    worker_id = f"phase1-test-{uuid.uuid4()}"
    claimed = claim_next_job(SessionLocal, worker_id, job_id=job_id)
    assert claimed == job_id
    execute_claimed_job(SessionLocal, job_id, worker_id)


def _process_job(payment_id: uuid.UUID) -> uuid.UUID:
    with SessionLocal() as session:
        job_id = session.scalar(
            select(DurableJob.id).where(
                DurableJob.payment_id == payment_id,
                DurableJob.job_type == "PROCESS_PAYMENT",
            )
        )
    assert job_id is not None
    _run_job(job_id)
    return job_id


def test_payment_list_has_exact_total_sort_and_provider_filter(monkeypatch) -> None:
    _configure_simulation(monkeypatch)
    provider_a_id = _create_simulated_payment(
        ProviderScenario.SUCCESS,
        "provider_a",
    )
    provider_b_id = _create_simulated_payment(
        ProviderScenario.SUCCESS,
        "provider_b",
    )
    _process_job(provider_a_id)
    _process_job(provider_b_id)

    with TestClient(app) as client:
        provider_a = client.get(
            "/payments",
            params={
                "provider_name": "provider_a",
                "sort": "created_at_desc",
                "limit": 10,
                "offset": 0,
            },
        )
        exact = client.get(
            "/payments",
            params={
                "payment_id": str(provider_b_id),
                "limit": 10,
                "offset": 0,
            },
        )

    assert provider_a.status_code == 200
    provider_a_body = provider_a.json()
    assert provider_a_body["total"] >= 1
    assert str(provider_a_id) in {
        item["id"] for item in provider_a_body["items"]
    }
    assert exact.status_code == 200
    assert exact.json()["total"] == 1
    assert exact.json()["items"][0]["id"] == str(provider_b_id)
    assert exact.json()["items"][0]["idempotency_key"]


def test_operations_summary_and_durable_job_contract(monkeypatch) -> None:
    _configure_simulation(monkeypatch)
    payment_id = _create_simulated_payment(
        ProviderScenario.TIMEOUT,
        "provider_a",
    )

    with TestClient(app) as client:
        before_summary = client.get("/operations/summary")
        jobs = client.get("/jobs", params={"payment_id": str(payment_id)})

    assert before_summary.status_code == 200
    summary = before_summary.json()
    assert summary["total_payments"] >= 1
    assert set(("PENDING", "PROCESSING", "COMPLETED", "DEAD")).issubset(
        summary["job_counts"]
    )
    assert jobs.status_code == 200
    assert jobs.json()["total"] == 1
    assert jobs.json()["items"][0]["job_type"] == "PROCESS_PAYMENT"
    assert jobs.json()["items"][0]["provider_name"] == "provider_a"

    process_job_id = _process_job(payment_id)
    with TestClient(app) as client:
        summary = client.get("/operations/summary")
        reconciliation = client.get("/reconciliation")
        process_job = client.get(f"/jobs/{process_job_id}")
        timeline = client.get(f"/payments/{payment_id}/timeline")

    assert summary.status_code == 200
    assert summary.json()["state_counts"]["UNKNOWN"] >= 1
    assert reconciliation.status_code == 200
    reconciliation_body = reconciliation.json()
    assert reconciliation_body["total"] >= 1
    assert any(
        item["payment"]["id"] == str(payment_id)
        for item in reconciliation_body["items"]
    )
    assert process_job.status_code == 200
    assert process_job.json()["status"] == "COMPLETED"
    assert timeline.status_code == 200
    timeline_body = timeline.json()
    assert timeline_body["provider_simulation_evidence"]
    evidence = timeline_body["provider_simulation_evidence"][0]
    assert evidence["scenario"] == "TIMEOUT"
    assert evidence["outcome"] == "UNKNOWN"
    assert timeline_body["reconciliation_jobs"]


def test_major_unit_scenario_creation_and_provider_b_selection(monkeypatch) -> None:
    _configure_simulation(monkeypatch)
    payload = {
        "merchant_id": f"phase4-simulator-{uuid.uuid4()}",
        "amount": "123.45",
        "currency": "USD",
        "idempotency_key": f"phase4-scenario-{uuid.uuid4()}",
        "scenario": "SUCCESS",
        "provider_name": "provider_b",
    }

    with TestClient(app) as client:
        created = client.post(
            "/simulation/payments/major-unit",
            json=payload,
            headers={"X-Simulation-Admin-Token": "phase1-admin"},
        )

    assert created.status_code == 201, created.text
    body = created.json()
    assert body["amount_minor"] == 12345
    assert body["state"] == "CREATED"
    assert body["idempotency_result"] == "CREATED"
    payment_id = uuid.UUID(body["id"])

    with SessionLocal() as session:
        job = session.scalar(
            select(DurableJob).where(DurableJob.payment_id == payment_id)
        )
    assert job is not None
    assert job.provider_name == "provider_b"
    assert job.scenario == "SUCCESS"


def test_reconciliation_rejects_completed_filter(monkeypatch) -> None:
    _configure_simulation(monkeypatch)
    with TestClient(app) as client:
        response = client.get("/reconciliation", params={"status": "COMPLETED"})
    assert response.status_code == 422


def test_guided_demo_runs_persisted_scenarios(monkeypatch) -> None:
    _configure_simulation(monkeypatch)
    with TestClient(app) as client:
        response = client.post(
            "/simulation/demo/run",
            json={},
            headers={"X-Simulation-Admin-Token": "phase1-admin"},
        )

    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body["steps"]) == 5
    assert [step["number"] for step in body["steps"]] == [1, 2, 3, 4, 5]
    assert body["steps"][0]["state"] == "SUCCEEDED"
    assert body["steps"][0]["outcome"] == "SUCCEEDED"
    assert body["steps"][1]["state"] == "FAILED"
    assert body["steps"][1]["outcome"] == "FAILED"
    assert body["steps"][2]["state"] == "SUCCEEDED"
    assert body["steps"][2]["outcome"] == "SUCCEEDED"
    assert body["steps"][3]["state"] == "UNKNOWN"
    assert body["steps"][4]["payment_id"] == body["steps"][3]["payment_id"]
    assert body["steps"][4]["state"] == "UNKNOWN"
    assert "duplicate" in body["steps"][4]["outcome"]
    assert "contradictory" in body["steps"][4]["outcome"]
