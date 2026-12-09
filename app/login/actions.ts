"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { API_URL, ApiError, SESSION_COOKIE, publicApi } from "@/lib/api";

export interface LoginState {
  error?: string;
  email?: string;
}

/** Only same-site paths; never bounce to another origin after login. */
function safeNext(v: FormDataEntryValue | null) {
  const s = typeof v === "string" ? v : "";
  return s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/login") ? s : "/";
}

export async function login(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password.", email };
  try {
    const r = await publicApi<{ accessToken: string; expiresIn: number }>("/auth/login", { email, password });
    (await cookies()).set(SESSION_COOKIE, r.accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: r.expiresIn,
    });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.status === 401 ? "Wrong email or password." : e.message, email };
    return { error: `Can't reach the AATHLYTX API at ${API_URL}. Start the backend and try again.`, email };
  }
  redirect(safeNext(form.get("next")));
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
