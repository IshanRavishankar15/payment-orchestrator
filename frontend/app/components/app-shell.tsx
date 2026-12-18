"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const navigation = [
  { href: "/", label: "Operations", short: "OV" },
  { href: "/payments", label: "Payments", short: "PY" },
  { href: "/create", label: "Create payment", short: "+" },
  { href: "/simulator", label: "Simulator", short: "SI" },
  { href: "/reconciliation", label: "Reconciliation", short: "RC" },
  { href: "/callbacks", label: "Callbacks", short: "CB" },
  { href: "/jobs", label: "Durable jobs", short: "JB" },
  { href: "/demo", label: "Guided demo", short: "GD" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <main className="app-shell">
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
      <section className="main-content">
        <header className="topbar">
          <div className="breadcrumb">Workspace <span>/</span> Operations console</div>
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
