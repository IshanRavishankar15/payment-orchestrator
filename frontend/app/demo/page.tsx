import { PageHeading } from "../components/ui";

export default function DemoPage() {
  return (
    <div className="page-container">
      <PageHeading eyebrow="GUIDED WALKTHROUGH" title="Guided demo" subtitle="The end-to-end demonstration is scheduled for Phase 5." />
      <section className="panel placeholder-panel"><strong>Not yet enabled</strong><p>Each step will execute real synthetic backend scenarios and bounded polling.</p></section>
    </div>
  );
}
