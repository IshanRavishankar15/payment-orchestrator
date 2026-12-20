"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const navigation = [
  { href: "/", label: "Overview", short: "01" },
  { href: "/payments", label: "Payments", short: "02" },
  { href: "/create", label: "Create", short: "+" },
  { href: "/simulator", label: "Simulator", short: "03" },
  { href: "/reconciliation", label: "Reconciliation", short: "04" },
  { href: "/callbacks", label: "Callbacks", short: "05" },
  { href: "/jobs", label: "Durable jobs", short: "06" },
  { href: "/demo", label: "Guided demo", short: "07" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const current =
    navigation.find((item) =>
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href)
    )?.label ?? "Operations";

  return (
    <main className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="Payment Orchestrator operations">
          <span className="brand-mark" aria-hidden="true">P</span>
          <span>
            <strong>Payment Orchestrator</strong>
            <small>OPERATIONS CONSOLE</small>
          </span>
        </Link>
        <p className="nav-label">WORKSPACE</p>
        <nav className="nav-list" aria-label="Primary navigation">
          {navigation.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                className={`nav-link${active ? " nav-link-active" : ""}`}
                href={item.href}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav-icon" aria-hidden="true">{item.short}</span>
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-note">
          <span className="live-indicator" />
          <div>
            <strong>Local simulation</strong>
            <small>Synthetic data only</small>
          </div>
        </div>
        <p className="sidebar-footer">No real payments or credentials</p>
      </aside>
      <section className="main-content" id="main-content" tabIndex={-1}>
        <header className="topbar">
          <div className="breadcrumb"><span className="breadcrumb-root">Workspace</span><span>/</span>{current}</div>
          <div className="topbar-status">
            <span className="live-indicator" />
            Live backend data
          </div>
        </header>
        {children}
      </section>
    </main>
  );
}
