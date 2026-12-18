import { PageHeading } from "../../components/ui";
import { LivePaymentDetail } from "../../components/live-payment-detail";

export const dynamic = "force-dynamic";

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PAYMENT DETAIL"
        title="Transaction"
        subtitle={id}
      />
      <LivePaymentDetail id={id} />
    </div>
  );
}
