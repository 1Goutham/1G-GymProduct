import { apiUrl, sessionToken } from "@/lib/api";

export const dynamic = "force-dynamic";

/**
 * Trainer photos, relayed from the API (an <img> can't send the bearer token).
 * The URL carries ?v=<hash>, so the browser may cache it for good: a new photo is a new URL.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response(null, { status: 404 });
  const token = await sessionToken();
  if (!token) return new Response(null, { status: 401 });
  const v = new URL(req.url).searchParams.get("v") ?? undefined;
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  const inm = req.headers.get("if-none-match");
  if (inm) headers["if-none-match"] = inm;
  const res = await fetch(apiUrl(`/trainers/${id}/photo`, { v }), { headers, cache: "no-store" });
  const out = new Headers();
  for (const h of ["content-type", "content-length", "etag", "cache-control"]) {
    const val = res.headers.get(h);
    if (val) out.set(h, val);
  }
  // private: the photo is personal data; it must not sit in shared caches
  out.set("cache-control", v ? "private, max-age=31536000, immutable" : "private, no-cache");
  return new Response(res.status === 200 ? res.body : null, { status: res.status, headers: out });
}
