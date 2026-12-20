"""Safe maintenance utility for removing accumulated local demo payments."""

from __future__ import annotations
import argparse
import os
import sys
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Engine


DEFAULT_COUNT = 200
MIN_COUNT = 100
MAX_COUNT = 200


@dataclass(frozen=True)
class CleanupResult:
    selected_count: int
    deleted_counts: dict[str, int]
    remaining_payments: int
    orphan_counts: dict[str, int]


def resolve_database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL") or os.environ.get("DATABASE_URL")
    if not url:
        raise ValueError(
            "DATABASE_URL or TEST_DATABASE_URL must point to the local demo database."
        )
    return url


def validate_count(count: int) -> int:
    if count < MIN_COUNT or count > MAX_COUNT:
        raise ValueError(
            f"--count must be between {MIN_COUNT} and {MAX_COUNT}; received {count}."
        )
    return count


def _count_rows(connection, table: str) -> int:
    allowed = {
        "payment_intents",
        "payment_attempts",
        "state_transitions",
        "provider_events",
        "provider_simulation_transactions",
        "durable_jobs",
    }
    if table not in allowed:
        raise ValueError(f"Unsupported cleanup count table: {table}")
    return int(connection.execute(text(f'Select count(*) FROM "{table}"')).scalar_one())


def run_cleanup(engine: Engine, count: int, apply: bool) -> CleanupResult:
    validate_count(count)
    deleted_counts = {
        "state_transitions": 0,
        "durable_jobs": 0,
        "provider_simulation_transactions": 0,
        "provider_events": 0,
        "payment_attempts": 0,
        "payment_intents": 0,
    }

    context = engine.begin() if apply else engine.connect()
    with context as connection:
        selected = connection.execute(
            text(
                """
                SELECT id
                FROM payment_intents
                ORDER BY created_at ASC, id ASC
                LIMIT :count
                """
            ),
            {"count": count},
        ).scalars().all()
        selected_ids = list(selected)
        selected_refs = []
        if selected_ids:
            selected_refs = connection.execute(
                text(
                    """
                    SELECT DISTINCT provider_reference
                    FROM payment_attempts
                    WHERE payment_id IN :ids
                    AND provider_reference IS NOT NULL
                    """
                ).bindparams(bindparam("ids", expanding=True)),
                {"ids": [str(payment_id) for payment_id in selected_ids]},
            ).scalars().all()
        if not apply:
            orphan_counts = {
                "payment_attempts": 0,
                "durable_jobs": 0,
                "state_transitions": 0,
                "provider_simulation_transactions": 0,
            }
            return CleanupResult(
                selected_count=len(selected_ids),
                deleted_counts=deleted_counts,
                remaining_payments=_count_rows(connection, "payment_intents"),
                orphan_counts=orphan_counts,
            )

        if not selected_ids:
            remaining = _count_rows(connection, "payment_intents")
            return CleanupResult(0, deleted_counts, remaining, {
                "payment_attempts": 0,
                "durable_jobs": 0,
                "state_transitions": 0,
                "provider_simulation_transactions": 0,
                "provider_events": 0,
            })

        result = connection.execute(
            text(
                """
                DELETE FROM state_transitions
            WHERE payment_id IN :ids
                OR attempt_id IN (
                    SELECT id FROM payment_attempts
                WHERE payment_id IN :ids
                )
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["state_transitions"] = result.rowcount

        result = connection.execute(
            text(
                """
                DELETE FROM durable_jobs
                WHERE payment_id IN :ids
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["durable_jobs"] = result.rowcount

        result = connection.execute(
            text(
                """
                DELETE FROM provider_simulation_transactions
                WHERE payment_id IN :ids
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["provider_simulation_transactions"] = result.rowcount

        result = connection.execute(
            text(
                """
                DELETE FROM provider_events
                WHERE (provider_id, payload->>'provider_reference') IN (
                    SELECT pa.provider_id, pa.provider_reference
                    FROM payment_attempts pa
                    WHERE pa.payment_id IN :ids
                      AND pa.provider_reference IS NOT NULL
                )
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["provider_events"] = result.rowcount

        result = connection.execute(
            text(
                """
                DELETE FROM payment_attempts
                WHERE payment_id IN :ids
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["payment_attempts"] = result.rowcount

        result = connection.execute(
            text(
                """
                DELETE FROM payment_intents
                WHERE id IN :ids
                """
            ).bindparams(bindparam("ids", expanding=True)),
            {"ids": [str(payment_id) for payment_id in selected_ids]},
        )
        deleted_counts["payment_intents"] = result.rowcount

        orphan_counts = {
            "payment_attempts": int(connection.execute(
                text("SELECT count(*) FROM payment_attempts pa WHERE NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.id = pa.payment_id)")
            ).scalar_one()),
            "durable_jobs": int(connection.execute(
                text("SELECT count(*) FROM durable_jobs j WHERE NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.id = j.payment_id)")
            ).scalar_one()),
            "state_transitions": int(connection.execute(
                text("SELECT count(*) FROM state_transitions st WHERE NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.id = st.payment_id)")
            ).scalar_one()),
            "provider_simulation_transactions": int(connection.execute(
                text("SELECT count(*) FROM provider_simulation_transactions tx WHERE NOT EXISTS (SELECT 1 FROM payment_intents pi WHERE pi.id = tx.payment_id)")
            ).scalar_one()),
            "provider_events": (
                int(connection.execute(
                    text(
                        """
                        SELECT count(*)
                        FROM provider_events
                        WHERE payload->>'provider_reference' IN :refs
                        """
                    ).bindparams(bindparam("refs", expanding=True)),
                    {"refs": [str(reference) for reference in selected_refs]},
                ).scalar_one())
                if selected_refs
                else 0
            ),
        }
        remaining = _count_rows(connection, "payment_intents")
        return CleanupResult(
            selected_count=len(selected_ids),
            deleted_counts=deleted_counts,
            remaining_payments=remaining,
            orphan_counts=orphan_counts,
        )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--count",
        type=int,
        default=DEFAULT_COUNT,
        help=f"Number of oldest payments to clean (100–200; default {DEFAULT_COUNT}).",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Apply deletion. Without this flag, only a dry run is performed.",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        count = validate_count(args.count)
        database_url = resolve_database_url()
    except ValueError as error:
        print(f"Cleanup refused: {error}", file=sys.stderr)
        return 2

    backend_dir = Path(__file__).resolve().parents[1] / "backend"
    sys.path.insert(0, str(backend_dir))
    from sqlalchemy import create_engine

    engine = create_engine(database_url, pool_pre_ping=True)
    try:
        result = run_cleanup(engine, count, args.apply)
    except Exception as error:
        print(f"Cleanup failed: {error}", file=sys.stderr)
        return 1
    finally:
        engine.dispose()

    mode = "APPLIED" if args.apply else "DRY-RUN"
    print(f"{mode}: selected {result.selected_count} oldest payment(s)")
    print(f"remaining payments: {result.remaining_payments}")
    if args.apply:
        for table, deleted in result.deleted_counts.items():
            print(f"deleted {table}: {deleted}")
        print("orphan verification:")
        for table, orphan_count in result.orphan_counts.items():
            print(f"  {table}: {orphan_count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
