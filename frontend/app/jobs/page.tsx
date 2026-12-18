import { PageHeading } from "../components/ui";

export default function JobsPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="DURABLE WORK" title="Durable jobs" subtitle="The job console is scheduled for Phase 5." />
      <section className="panel placeholder-panel"><strong>Not yet enabled</strong><p>This view will list persisted leases, retries, availability, and safe errors.</p></section>
    </div>
  );
}
