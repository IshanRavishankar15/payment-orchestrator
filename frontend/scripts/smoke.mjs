const baseUrl = (process.env.SMOKE_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

async function request(path, init) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      ...(init?.body ? { "content-type": "application/json" } : {}),
    },
  });
  const text = await response.text();
  let body;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    throw new Error(`${path} returned HTTP ${response.status}: ${text}`);
  }
  return body;
}

const routes = [
  "/",
  "/payments",
  "/create",
  "/simulator",
  "/reconciliation",
  "/callbacks",
  "/jobs",
  "/demo",
];

for (const route of routes) {
  await request(route);
  console.log(`PASS ${route}`);
}

const summary = await request("/api/backend/operations/summary");
if (!Number.isInteger(summary.total_payments)) {
  throw new Error("Operations summary did not include an integer total_payments value");
}
console.log("PASS /api/backend/operations/summary");

const reconciliation = await request("/api/backend/reconciliation");
if (!Array.isArray(reconciliation.items)) {
  throw new Error("Reconciliation proxy did not return an items array");
}
console.log("PASS /api/backend/reconciliation");

const jobs = await request("/api/backend/jobs");
if (!Array.isArray(jobs.items)) {
  throw new Error("Jobs proxy did not return an items array");
}
console.log("PASS /api/backend/jobs");

const jobsPage = await request("/api/backend/jobs?limit=1&offset=0");
if (!Array.isArray(jobsPage.items) || !Number.isInteger(jobsPage.total)) {
  throw new Error("Jobs pagination contract is invalid");
}
console.log("PASS /api/backend/jobs pagination");

const reconciliationPage = await request("/api/backend/reconciliation?limit=1&offset=0");
if (!Array.isArray(reconciliationPage.items) || !Number.isInteger(reconciliationPage.total)) {
  throw new Error("Reconciliation pagination contract is invalid");
}
console.log("PASS /api/backend/reconciliation pagination");

const health = await request("/api/backend/ready");
if (!["ready", "unavailable"].includes(health.database) ||
    !["ready", "stale", "unavailable"].includes(health.worker)) {
  throw new Error("Readiness contract did not report database and worker health");
}
console.log("PASS /api/backend/ready");

const demo = await request("/api/backend/simulation/demo/run", {
  method: "POST",
  body: "{}",
});
if (!Array.isArray(demo.steps) || demo.steps.length !== 5) {
  throw new Error("Guided demo did not return exactly five steps");
}
if (demo.steps[0]?.state !== "SUCCEEDED" ||
    demo.steps[1]?.state !== "FAILED" ||
    demo.steps[2]?.state !== "SUCCEEDED" ||
    demo.steps[3]?.state !== "UNKNOWN" ||
    demo.steps[4]?.state !== "UNKNOWN" ||
    demo.steps[4]?.payment_id !== demo.steps[3]?.payment_id ||
    !String(demo.steps[4]?.outcome).includes("duplicate") ||
    !String(demo.steps[4]?.outcome).includes("contradictory")) {
  throw new Error("Guided demo returned unexpected persisted states");
}
console.log("PASS /api/backend/simulation/demo/run");
