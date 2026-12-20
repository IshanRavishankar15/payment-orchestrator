import { PageHeading } from "../../components/ui";
import { LivePaymentDetail } from "../../components/live-payment-detail";

export const dynamic = "force-dynamic";

export default async function PaymentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from } = await searchParams;
  return (
    <div className="page-container">
      <PageHeading
        eyebrow="PAYMENT DETAIL"
        title="Transaction"
        subtitle={id}
      />
      <LivePaymentDetail id={id} from={from} />
    </div>
  );
}
