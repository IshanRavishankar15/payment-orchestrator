import { PageHeading } from "../components/ui";
import { CreatePaymentForm } from "../components/create-payment-form";

export default function CreatePaymentPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="PAYMENT WORKFLOW" title="Create payment" subtitle="Submit an exact synthetic major-unit amount and demonstrate merchant-scoped idempotency." />
      <CreatePaymentForm />
    </div>
  );
}
