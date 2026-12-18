import { PageHeading } from "../components/ui";

export default function CreatePaymentPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="PAYMENT WORKFLOW" title="Create payment" subtitle="Payment creation and idempotency handling are scheduled for Phase 3." />
      <section className="panel placeholder-panel"><strong>Not yet enabled</strong><p>This workflow will be connected to the backend creation contract in the next authorized phase.</p></section>
    </div>
  );
}
