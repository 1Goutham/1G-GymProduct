import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * The one door to the AATHLYTX API (FastAPI + MySQL, see /backend).
 *
 * Runs only on the server: pages, server actions and route handlers call it with the
 * staff member's token from the httpOnly session cookie, so the token never reaches
 * browser JavaScript.
 */
export const API_URL = (process.env.AATHLYTX_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");
export const SESSION_COOKIE = "ax_session";

/** An answer from the API that the person can act on (400/404/409/422…). */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

export interface ApiInit extends Omit<RequestInit, "body"> {
  query?: Query;
  json?: unknown;
  body?: BodyInit;
}

export function apiUrl(path: string, query?: Query) {
  const url = new URL(`${API_URL}/api/v1${path}`);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  return url;
}

export async function sessionToken() {
  return (await cookies()).get(SESSION_COOKIE)?.value;
}

async function detail(res: Response) {
  try {
    const body = await res.json();
    const d = body?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d.length) return d.map((x: { loc?: unknown[]; msg?: string }) => `${(x.loc ?? []).slice(-1)[0] ?? "field"}: ${x.msg}`).join("; ");
  } catch {}
  return res.statusText || `Request failed (${res.status})`;
}

/** Call the API as the signed-in staff member. Sends them to /login when the session is gone. */
export async function api<T>(path: string, init: ApiInit = {}): Promise<T> {
  const token = await sessionToken();
  if (!token) redirect("/login");
  const { query, json, headers, ...rest } = init;
  const h = new Headers(headers);
  h.set("authorization", `Bearer ${token}`);
  h.set("accept", "application/json");
  if (json !== undefined) h.set("content-type", "application/json");
  const res = await fetch(apiUrl(path, query), {
    ...rest,
    headers: h,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  if (res.status === 401) redirect("/login?expired=1");
  if (!res.ok) throw new ApiError(res.status, await detail(res));
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** For login only: no token yet. */
export async function publicApi<T>(path: string, json: unknown): Promise<T> {
  const res = await fetch(apiUrl(path), { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(json), cache: "no-store" });
  if (!res.ok) throw new ApiError(res.status, await detail(res));
  return (await res.json()) as T;
}
