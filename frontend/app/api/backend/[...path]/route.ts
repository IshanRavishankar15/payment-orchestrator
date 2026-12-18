import { NextRequest, NextResponse } from "next/server";

function apiBaseUrl() {
  return process.env.API_BASE_URL ?? "http://localhost:8000";
}

async function proxy(
  request: NextRequest,
  pathSegments: string[],
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
) {
  const search = request.nextUrl.search;
  const url = `${apiBaseUrl()}/${pathSegments.map(encodeURIComponent).join("/")}${search}`;
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (process.env.SIMULATION_ADMIN_TOKEN) {
    headers.set("x-simulation-admin-token", process.env.SIMULATION_ADMIN_TOKEN);
  }

  let body: string | undefined;
  if (!["GET", "DELETE"].includes(method)) {
    body = await request.text();
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body,
      cache: "no-store",
    });
    const responseBody = await response.text();
    return new NextResponse(responseBody || null, {
      status: response.status,
      headers: {
        "content-type": response.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        code: "backend_unavailable",
        message: "The backend API is unavailable.",
      },
      { status: 503 },
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxy(request, path, "GET");
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  return proxy(request, path, "POST");
}
