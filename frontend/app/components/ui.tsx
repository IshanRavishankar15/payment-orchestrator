export function StatePill({ state }: { state: string }) {
  return (
    <span className={`state-pill state-${state.toLowerCase().replaceAll("_", "-")}`}>
      {state}
    </span>
  );
}

export function formatAmount(amountMinor: number, currency: string): string {
  const precision: Record<string, number> = {
    JPY: 0,
    KWD: 3,
  };
  const digits = precision[currency] ?? 2;
  const divisor = 10 ** digits;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amountMinor / divisor);
  } catch {
    return `${currency} ${(amountMinor / divisor).toFixed(digits)}`;
  }
}

export function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function formatStatusLabel(value: string | null | undefined): string {
  switch (value?.toLowerCase()) {
    case "ready":
      return "Ready";
    case "stale":
      return "Stale";
    case "unavailable":
      return "Unavailable";
    case "unknown":
      return "Unknown";
    default:
      return "Unknown";
  }
}

export function PageHeading({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      {action}
    </div>
  );
}
