import { PageHeading } from "../components/ui";

export default function SimulatorPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="PROVIDER SCENARIOS" title="Scenario simulator" subtitle="Deterministic provider execution is scheduled for Phase 4." />
      <section className="panel placeholder-panel"><strong>Not yet enabled</strong><p>Provider scenarios and persisted evidence will be exposed in a later phase.</p></section>
    </div>
  );
}
