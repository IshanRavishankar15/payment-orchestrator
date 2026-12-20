# Payment Orchestrator

## 1. Project Title & Description

**Payment Orchestrator** is a local, educational full-stack simulation of payment processing workflows, including merchant idempotency, provider routing, durable background jobs, reconciliation, and callback handling. It is not a real payment processor and does not accept real payment credentials or card data.

It uses FastAPI and PostgreSQL for the backend, Next.js for an operations dashboard, and Docker for local setup. All data and provider behavior are simulated.

## 2. Overview & Motivation

Payment systems are interesting because they are rarely as simple as “send a request and get a result.” A request can succeed, fail, time out, arrive twice, or produce a result after the local system has already moved on. I wanted to build an application that would help me understand how payment processing systems work behind the scenes.

From a user’s perspective, the application provides an operations console for creating synthetic payments, running provider scenarios, following transaction timelines, reviewing reconciliation work, and observing callbacks and background jobs. It lets users explore the difference between a confirmed success, a definitive decline, and an uncertain timeout without using real money or providers.

Building it also gave me a practical way to work through backend problems that show up in real transaction systems:

- Retrying or repeating a request without creating an accidental second payment
- Keeping an uncertain timeout from being treated as a confirmed failure
- Making provider callbacks and duplicate events predictable
- Giving background work enough state to resume or recover
- Showing operators where a transaction is and why it moved there

Those details became the focus of the project. The dashboard also makes the behavior visible, so it is possible to follow a payment from creation through processing and, when needed, reconciliation.

---

## 3. Screenshots

![Operations overview](docs/screenshots/overview_page.png)

**Operations Overview**

The live dashboard for payment states, provider activity, recent payments, and durable work.

![Payments page](docs/screenshots/payments_page.png)

**Payments**

Browse, filter, and open payment records and their transaction timelines.

![Scenario simulator](docs/screenshots/scenario_simulator_page.png)

**Scenario Simulator**

Create synthetic payments with a selected provider and deterministic outcome scenario.

![Reconciliation queue](docs/screenshots/reconciliation_page1.png)

**Reconciliation Queue**

Review unresolved `UNKNOWN` payments and the original provider attempts awaiting status checks.

![Reconciliation details](docs/screenshots/reconciliation_page_2.png)

**Reconciliation Details**

Inspect reconciliation retry status, leases, and the evidence available for an unresolved payment.

![Create payment](docs/screenshots/create_payment_page.png)

**Create Payment**

Submit a synthetic payment with merchant, amount, currency, and idempotency details.

![Successful transaction](docs/screenshots/success_transaction.png)

**Successful Transaction**

View the provider attempt, state transition, and persisted evidence for a completed success.

![Failed transaction](docs/screenshots/failed_transaction.png)

**Failed Transaction**

Inspect a definitive decline or provider rejection as a terminal failed payment.

![Callbacks](docs/screenshots/callbacks_page.png)

**Provider Callbacks**

Prepare and send signed callback events and observe how the system records or applies them.

![Guided demo setup](docs/screenshots/guided_demo_page1.png)

**Guided Demo**

Run a sequence that demonstrates success, decline, reconciliation, timeout, and callback behavior.

![Guided demo results](docs/screenshots/guided_demo_page2.png)

**Guided Demo Results**

Follow the outcomes of each demo scenario and open their individual payment timelines.

---

## 4. Key Features

- **Merchant-scoped idempotency** — `(merchant_id, idempotency_key)` is unique; replaying with the same amount/currency returns the existing payment, while a payload mismatch returns `409`.
- **Evidence-backed state machine** — transitions are limited to valid edges and require attempt, reconciliation, provider-status, or signed callback evidence.
- **Terminal-state protection** — `SUCCEEDED` and `FAILED` cannot regress when late or duplicate provider activity arrives.
- **PostgreSQL durable queue** — process and reconciliation jobs use leases, bounded retries, exponential backoff, and `FOR UPDATE SKIP LOCKED`.
- **Provider isolation** — initial routing may select Provider A or Provider B, but an attempt is not rerouted after submission.
- **Safe reconciliation** — lost responses and timeouts remain `UNKNOWN` until status evidence resolves the original provider attempt.
- **Signed callbacks** — provider-specific HMAC-SHA256 verification, provider-scoped event deduplication, and persistent processing results.
- **Operations dashboard** — filtering, pagination, live health, payment timelines, reconciliation, callback tools, and job visibility.
- **Guided demo** — creates fresh synthetic scenarios and demonstrates success, decline, reconciliation, timeout, duplicate callbacks, and contradictory callbacks.
- **Database maintenance tooling** — a bounded, dry-run-first cleanup script for synthetic demo data.

---

## 5. Getting Started

### Requirements

- Docker Desktop with Docker Compose v2
- Git
- PowerShell 5.1+ or `pwsh` for the included demo scripts
- Optional for host development: Python 3.13+, Node.js 22+, npm

### Run locally

```powershell
git clone https://github.com/IshanRavishankar15/payment-orchestrator.git
cd payment-orchestrator

Copy-Item .env.example .env
docker compose up --build -d
docker compose ps
```

Open:

- Dashboard: http://127.0.0.1:3000
- API docs: http://127.0.0.1:8000/docs
- Readiness: http://127.0.0.1:8000/ready

The Compose services publish only to `127.0.0.1`. PostgreSQL data is retained in the `postgres_data` volume.

### Enable local simulation controls

Add three distinct local secrets to `.env`:

```dotenv
SIMULATION_ADMIN_TOKEN=replace-with-random-token
PROVIDER_A_CALLBACK_SECRET=replace-with-random-secret-a
PROVIDER_B_CALLBACK_SECRET=replace-with-random-secret-b
```

Generate values from PowerShell:

```powershell
python -c "import secrets; print(secrets.token_hex(32))"
```

The demo is disabled until `SIMULATION_ADMIN_TOKEN` is configured. Callback endpoints are disabled until the relevant provider callback secret is configured.

Stop the stack with `docker compose down`. Add `-v` only when intentionally deleting all local PostgreSQL data.

---

## 6. Usage Guide

Start by opening the dashboard at http://127.0.0.1:3000. The **Create** page is the easiest place to begin, with a short form for a merchant ID, amount, currency, and idempotency key.

You can also call the API directly:

```powershell
$payment = Invoke-RestMethod `
  -Uri "http://127.0.0.1:8000/payments" `
  -Method POST `
  -ContentType "application/json" `
  -Body (@{
    merchant_id = "demo-merchant"
    amount_minor = 1250
    currency = "USD"
    idempotency_key = "order-001"
  } | ConvertTo-Json)

$payment
Invoke-RestMethod "http://127.0.0.1:8000/payments/$($payment.id)/timeline"
```

The payment starts in `CREATED`. A durable worker moves it to `PROCESSING` and records a provider-specific result.

Repeating the request with the same merchant, key, amount, and currency returns the existing payment. Reusing the key with a different amount or currency returns `409`.

This is the idempotency flow in practice. The `(merchant_id, idempotency_key)` pair gives the system a safe way to recognize a repeated request. It is useful for browser retries or for a client connection dropping after the server already accepted the payment.

### Explore provider behavior

The **Simulator** page can create a payment for Provider A or Provider B with one of five outcomes:

- `SUCCESS`
- `DECLINE`
- `TIMEOUT`
- `SUCCESS_LOST_RESPONSE`
- `TEMPORARY_UNAVAILABLE`

These scenarios show why the system should not treat every provider problem as the same result. A definitive decline becomes `FAILED`, but a timeout becomes `UNKNOWN` and needs reconciliation instead of a guess. The original provider attempt is retained, and an unresolved payment is not rerouted to another provider.

Open a payment from the **Payments** page to find the detailed timeline. It connects the payment state to attempts, transitions, provider evidence, callback events, and reconciliation jobs.

### Check callbacks and reconciliation

On the **Callbacks** page, you can prepare provider callback payloads and send them through the signed callback endpoint. HMAC verification checks the provider secret, and the provider event ID prevents the same event from being processed twice. This matters because callbacks can arrive more than once or conflict with another provider result.

When a timeout or lost response leaves a payment `UNKNOWN`, the **Reconciliation** page shows it in context. Reconciliation checks the original provider reference and uses the retained provider transaction to resolve the result when there is definitive evidence.

The **Durable jobs** page shows pending, processing, completed, and dead jobs, along with retries, leases, and safe error messages. It is the quickest way to see what the separate worker is doing outside the API request.

### Run the guided demo

The **Guided demo** page runs a short sequence across success, decline, reconciliation, timeout, duplicate callbacks, and contradictory callbacks. It creates fresh synthetic payments for the run and links to their timelines.

The PowerShell demo is also available:

```powershell
pwsh -File .\scripts\demo.ps1
```

---

## 7. Tech Stack

| Area     | Technology                                 |
| -------- | ------------------------------------------ |
| API      | Python 3.13, FastAPI, Pydantic             |
| Database | PostgreSQL 17, SQLAlchemy 2, Alembic       |
| Worker   | Python process with PostgreSQL row locking |
| Frontend | Next.js 16, React 19, TypeScript           |
| Runtime  | Docker, Docker Compose                     |
| Testing  | pytest, HTTPX                              |
| CI       | GitHub Actions                             |

---

## 8. System Architecture

```mermaid
flowchart LR
    Browser[Next.js operations console] -->|HTTP| API[FastAPI]
    API -->|SQLAlchemy| DB[(PostgreSQL)]
    Worker[Separate Python worker] -->|claim and complete jobs| DB
    API -->|create intents and jobs| DB
    Worker -->|submit or reconcile| Providers[Simulated providers]
    Providers -->|persisted evidence| DB
    ProviderCallbacks[HMAC callbacks] -->|POST| API
```

### Payment lifecycle

```mermaid
stateDiagram-v2
    [*] --> CREATED
    CREATED --> PROCESSING
    PROCESSING --> SUCCEEDED
    PROCESSING --> FAILED
    PROCESSING --> UNKNOWN
    UNKNOWN --> SUCCEEDED
    UNKNOWN --> FAILED
    SUCCEEDED --> [*]
    FAILED --> [*]
```

Creating a payment, its initial state transition, and its `PROCESSING` job happen in one database transaction. A worker leases the job, executes provider logic outside the lease transaction, and writes the outcome in another transaction.

```text
Browser -> Next.js -> FastAPI -> PostgreSQL
                             ^        ^
                             |        |
                             +-- Python worker -- Simulated providers
```

### Important invariants

| Invariant                                              | Implementation                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------- |
| Idempotency is merchant-scoped                         | Unique constraint on `(merchant_id, idempotency_key)`                  |
| Duplicate payloads cannot silently change an intent    | SHA-256 request fingerprint checked against the existing record        |
| Provider work is not performed inside a DB transaction | Separate claim, provider execution, and outcome-persistence phases     |
| Only one worker owns a live job lease                  | PostgreSQL constraints and `FOR UPDATE SKIP LOCKED`                    |
| Attempts belong to the original payment/provider       | Foreign keys and provider-reference checks                             |
| State transitions require evidence                     | Central transition service plus persisted provider events/transactions |
| Uncertain outcomes are not retried as failures         | Timeout remains `UNKNOWN` and schedules reconciliation                 |

---

## 9. Engineering Decisions & Challenges

### PostgreSQL instead of an external queue

The main problem was coordinating payment records and background work without introducing a separate message broker that would also need to stay consistent. This project uses PostgreSQL for both.

Durable jobs are rows with a status, lease owner, expiry, retry count, and deduplication key. The worker claims one with `FOR UPDATE SKIP LOCKED`, which lets concurrent workers skip jobs already being handled. That keeps the setup small and makes pending, processing, completed, and dead work visible in the database.

It is a practical choice for this local project, but I would not treat it as a production replacement for Kafka or a managed queue at high scale.

### Provider evidence over assumptions

A timeout does not prove that a payment failed. It means the provider result was uncertain, so the application moves the payment to `UNKNOWN` and schedules reconciliation instead of guessing.

Reconciliation queries the original provider reference and only changes the payment state if the stored provider transaction has a definitive success or failure. Keeping the original attempt also prevents the system from silently rerouting an unresolved payment.

Callbacks follow the same rule. A callback is useful only when it is signed, belongs to the right provider, matches an attempt, and agrees with the provider transaction. Otherwise it is stored as duplicate or contradictory evidence rather than changing the payment.

### State and lease recovery

A worker should not hold a job forever if it stops responding. Jobs use short leases, and expired processing leases can be claimed again.

This helps cover the gap between provider submission and job acknowledgement. The attempt and outcome evidence remain in PostgreSQL, so the worker can reconcile or resume the existing attempt instead of starting a second payment attempt.

### Callback races and duplicate events

Provider event IDs are unique within each provider. The callback service records a new event once, returns `DUPLICATE` for the same event ID, and writes a processing result for what it did.

That matters with concurrent callbacks or events arriving after a terminal state. The state machine rejects invalid edges, so terminal payments cannot move backward and late or contradictory evidence stays visible.

One challenge was keeping all of these details consistent: idempotency inserts, state updates, worker claims, callback records, and provider evidence can all happen through separate transactions. PostgreSQL constraints and row locks make the important invariants explicit, instead of relying only on the API layer.

---

## 10. Testing & Reliability

The backend has 40 PostgreSQL-backed tests covering:

- Concurrent idempotency and payload conflicts
- State-machine edges and persisted transition history
- Success, decline, timeout, lost-response, and unavailable-provider outcomes
- Reconciliation retries and `DEAD` jobs
- Worker claim concurrency and expired lease recovery
- Callback signatures, duplicates, races, and contradictory evidence
- Operations summaries and payment timeline queries
- Demo-data cleanup behavior

Tests run against an isolated, randomly named PostgreSQL schema and remove that schema afterward.

```powershell
cd backend
python -m pip install -e ".[test]"
alembic upgrade head
python -m pytest -q
alembic check
```

Frontend checks:

```powershell
cd frontend
npm ci
npm run lint
npm run typecheck
npm run build
```

GitHub Actions validates backend tests and migrations, frontend lint/type/build checks, Compose configuration, and containerized route smoke tests.

---

## 11. What I Learned

Building this project made payment systems feel less like a request/response and more like a record of evidence. It became clearer that local state should change only when the system has enough information to justify it.

I also got more comfortable with database transactions and concurrency. PostgreSQL constraints, row locks, and isolated test schemas showed me where application code should rely on the database to enforce an invariant rather than just checking it in one endpoint.

The worker and state-machine parts made background processing easier to reason about. A timeout, crash, retry, or callback is not just an exception path; it is information that needs to be stored and handled consistently.

The testing side also became more concrete. Besides the successful flow, I tested duplicate requests, expired leases, reconciliation, callback races, terminal states, and migration consistency. That made failure handling a normal part of the implementation instead of an afterthought.

---

## Project Scope

This repository is a local simulation:

- No real payment providers are contacted
- No real payment cards or credentials are accepted
- Docker Compose is for local development and demonstrations
- Ordinary API routes are not production authentication boundaries
- No PCI, hosted-deployment, or financial reliability claim is made

**Developed by Ishan Ravishankar**
