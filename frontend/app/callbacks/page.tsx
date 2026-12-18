import { PageHeading } from "../components/ui";

export default function CallbacksPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="PROVIDER EVIDENCE" title="Callbacks" subtitle="Server-side callback signing and demonstrations are scheduled for Phase 4." />
      <section className="panel placeholder-panel"><strong>Not yet enabled</strong><p>Callback secrets will remain server-side and will not be exposed to browser code.</p></section>
    </div>
  );
}
