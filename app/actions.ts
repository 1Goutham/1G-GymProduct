"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { api, ApiError } from "@/lib/api";
import type { ApiEquipment, ApiInvoice, ApiMemberRow, ApiPlan, ApiTicket } from "@/lib/data";

/*
 * Every write goes to the AATHLYTX API, which owns the rules (gate, billing, stock,
 * ledger). An answer the person can act on — a clash, a bad transition, a duplicate
 * phone — comes back as `{ error }` for a toast; anything else is a real failure.
 */
export type Result<T extends object = object> = (T & { ok: true }) | { ok: false; error: string };

async function attempt<T extends object>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ...(await run()), ok: true };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, error: e.message };
    if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => i.message).join("; ") };
    throw e; // includes redirect() to /login on an expired session
  }
}

function refresh(...paths: string[]) {
  for (const p of ["/", ...paths]) revalidatePath(p);
}

const id = (v: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, "Unknown record");
  return n;
};

/* ── Equipment & service ────────────────────────────────────────────────── */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

const EquipmentInput = z.object({
  name: z.string().trim().min(2, "Name the machine").max(120),
  category: z.enum(["Cardio", "Strength", "Free weights", "Functional", "Facility"]),
  zone: z.string().trim().max(30).optional(),
  brand: z.string().trim().max(80).optional(),
  model: z.string().trim().max(80).optional(),
  purchasedOn: isoDate.optional(),
  cost: z.number().min(0).max(1e9).optional(),
  nextServiceOn: isoDate.optional(),
});

export async function createEquipment(input: z.input<typeof EquipmentInput>) {
  return attempt(async () => {
    const v = EquipmentInput.parse(input);
    const e = await api<ApiEquipment>("/equipment", {
      method: "POST",
      json: { ...v, zone: v.zone || undefined, brand: v.brand || undefined, model: v.model || undefined },
    });
    refresh("/equipment");
    return { name: e.name, tag: e.tag };
  });
}

const ServiceInput = z
  .object({
    equipmentId: z.string(),
    amount: z.number({ error: "Enter the amount" }).min(0, "Amount can't be negative").max(1e8),
    vendorId: z.string().optional(),
    vendorName: z.string().trim().max(120).optional(),
    servicedOn: isoDate,
    nextServiceOn: isoDate,
    notes: z.string().trim().max(400).optional(),
  })
  .refine((v) => v.vendorId || v.vendorName, { message: "Pick or name the vendor" })
  .refine((v) => v.nextServiceOn > v.servicedOn, { message: "Next service must be after the service date" });

/** Log a completed service: resets the machine's clock, books the cost, sets the next date. */
export async function logService(input: z.input<typeof ServiceInput>) {
  return attempt(async () => {
    const v = ServiceInput.parse(input);
    const t = await api<ApiTicket>(`/equipment/${id(v.equipmentId)}/service`, {
      method: "POST",
      json: {
        amount: v.amount,
        vendorId: v.vendorId ? id(v.vendorId) : undefined,
        vendorName: v.vendorId ? undefined : v.vendorName,
        servicedOn: v.servicedOn,
        nextServiceOn: v.nextServiceOn,
        notes: v.notes || undefined,
      },
    });
    refresh("/equipment", "/service", "/finance");
    return { equipment: t.equipment, next: t.nextService };
  });
}

/* ── Expenses ───────────────────────────────────────────────────────────── */

const EXPENSE_TYPES = ["rent", "payroll", "utilities", "marketing", "procurement", "other_expense"] as const;
const ExpenseInput = z.object({
  category: z.enum(EXPENSE_TYPES),
  label: z.string().trim().min(2, "Say what it was for").max(200),
  amount: z.number({ error: "Enter the amount" }).positive("Enter the amount").max(1e8),
  method: z.enum(["UPI", "Cash", "Card", "Bank"]).default("Cash"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
});

/** Money out that isn't an equipment service: rent, salaries, electricity, anything else. */
export async function addExpense(input: z.input<typeof ExpenseInput>) {
  return attempt(async () => {
    const v = ExpenseInput.parse(input);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    if (v.date > today) throw new ApiError(400, "The date can't be in the future");
    await api("/expenses", { method: "POST", json: { category: v.category, label: v.label, amount: v.amount, method: v.method, ts: `${v.date}T12:00:00` } });
    refresh("/finance");
    return { amount: v.amount };
  });
}

/* ── Notifications ──────────────────────────────────────────────────────── */

/** Opening a notification marks it read, so it leaves the bell. */
export async function readNotification(noteId: string) {
  return attempt(async () => {
    await api(`/notifications/${id(noteId)}/read`, { method: "POST" });
    revalidatePath("/", "layout");
    return {};
  });
}

export async function readAllNotifications() {
  return attempt(async () => {
    const r = await api<{ marked: number }>("/notifications/read-all", { method: "POST" });
    revalidatePath("/", "layout");
    return r;
  });
}

/* ── Plans & offers ─────────────────────────────────────────────────────── */

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const PlanInput = z
  .object({
    id: z.string().optional(),
    name: z.string().trim().min(2, "Name the plan").max(80),
    durationMonths: z.number({ error: "Enter the duration" }).int().min(1, "At least 1 month").max(36),
    price: z.number({ error: "Enter the price" }).positive("Enter the price").max(1e7),
    isActive: z.boolean().default(true),
    offer: z
      .object({
        price: z.number({ error: "Enter the offer price" }).positive("Enter the offer price"),
        label: z.string().trim().max(60).optional(),
        until: isoDay.optional(),
      })
      .nullable(),
  })
  .refine((v) => !v.offer || v.offer.price < v.price, { message: "The offer price must be lower than the regular price" });

/** Create or edit a plan; `offer: null` ends any running offer. Owner only (the API checks). */
export async function savePlan(input: z.input<typeof PlanInput>) {
  return attempt(async () => {
    const v = PlanInput.parse(input);
    const offer = v.offer ? { offerPrice: v.offer.price, offerLabel: v.offer.label || null, offerUntil: v.offer.until || null } : { offerPrice: null };
    const body = { name: v.name, durationMonths: v.durationMonths, price: v.price, ...offer };
    const p = v.id
      ? await api<ApiPlan>(`/plans/${id(v.id)}`, { method: "PATCH", json: { ...body, isActive: v.isActive } })
      : await api<ApiPlan>("/plans", { method: "POST", json: v.offer ? body : { name: v.name, durationMonths: v.durationMonths, price: v.price } });
    refresh("/plans", "/members");
    return { name: p.name };
  });
}

export async function setPlanOnSale(planId: string, isActive: boolean) {
  return attempt(async () => {
    const p = await api<ApiPlan>(`/plans/${id(planId)}`, { method: "PATCH", json: { isActive } });
    refresh("/plans", "/members");
    return { name: p.name };
  });
}

/* ── Finance ────────────────────────────────────────────────────────────── */

/** Record the full outstanding balance as paid (UPI). */
export async function markInvoicePaid(invoiceId: string) {
  return attempt(async () => {
    const inv = await api<ApiInvoice>(`/invoices/${id(invoiceId)}/payments`, { method: "POST", json: { method: "UPI" } });
    refresh("/finance", "/members");
    return { no: inv.invoiceNo };
  });
}

export async function sendReminders(invoiceIds: string[]) {
  return attempt(async () => {
    if (!invoiceIds.length) return { n: 0 };
    const r = await api<{ count: number }>("/invoices/remind", { method: "POST", json: { invoiceIds: invoiceIds.map(id), channel: "whatsapp" } });
    refresh("/finance");
    return { n: r.count };
  });
}

/* ── Members & trainers ─────────────────────────────────────────────────── */

const PHOTO_MAX = 2 * 1024 * 1024;

/**
 * New member, optionally with a plan sold and paid on the spot and a photo.
 * The photo travels as multipart to the API, which stores it as a BLOB.
 */
export async function createMember(form: FormData) {
  return attempt(async () => {
    const s = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const planId = s("planId");
    const data = {
      name: s("name"),
      phone: s("phone"),
      gender: s("gender"),
      dob: s("dob"),
      email: s("email"),
      goal: s("goal"),
      trainerId: s("trainerId") ? Number(s("trainerId")) : undefined,
      ...(planId
        ? { subscription: { planId: Number(planId), ...(s("paid") === "on" ? { payment: { method: s("method") ?? "UPI" } } : {}) } }
        : {}),
    };
    const photo = form.get("photo");
    const hasPhoto = photo instanceof File && photo.size > 0;
    if (hasPhoto && photo.size > PHOTO_MAX) throw new ApiError(413, "Photo is over 2 MB — pick a smaller one");
    let created: { member: ApiMemberRow };
    if (hasPhoto) {
      const body = new FormData();
      body.set("data", JSON.stringify(data));
      body.set("photo", photo, photo.name || "photo");
      created = await api("/members/with-photo", { method: "POST", body });
    } else {
      created = await api("/members", { method: "POST", json: data });
    }
    refresh("/members", "/finance");
    return { code: created.member.code, name: created.member.name };
  });
}

/* ── Trainers & their clients ───────────────────────────────────────────── */

const TrainerInput = z.object({
  name: z.string().trim().min(2, "Enter the trainer's name").max(120),
  phone: z.string().trim().max(20).optional(),
  role: z.string().trim().min(1).max(60).default("Trainer"),
  specialties: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  years: z.number().int().min(0).max(60).default(0),
  ptRate: z.number().min(0).max(1e6).optional(),
});

/** New trainer from the pop-up form (FormData, so a photo can ride along). */
export async function createTrainer(form: FormData) {
  return attempt(async () => {
    const str = (k: string) => {
      const v = form.get(k);
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const v = TrainerInput.parse({
      name: str("name") ?? "",
      phone: str("phone"),
      role: str("role"),
      specialties: form.getAll("specialty").filter((x): x is string => typeof x === "string" && !!x.trim()),
      years: str("years") ? Number(str("years")) : 0,
      ptRate: str("ptRate") ? Number(str("ptRate")) : undefined,
    });
    const photo = form.get("photo");
    const hasPhoto = photo instanceof File && photo.size > 0;
    if (hasPhoto && photo.size > PHOTO_MAX) throw new ApiError(413, "Photo is over 2 MB — pick a smaller one");
    const t = await api<{ id: number; name: string }>("/trainers", { method: "POST", json: { ...v, phone: v.phone || undefined } });
    let photoError: string | null = null;
    if (hasPhoto) {
      const body = new FormData();
      body.set("photo", photo, photo.name || "photo");
      try {
        await api(`/trainers/${t.id}/photo`, { method: "PUT", body });
      } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        photoError = e.message; // the trainer exists; say why the photo didn't stick
      }
    }
    refresh("/trainers");
    return { id: String(t.id), name: t.name, photoError };
  });
}

const PlanSale = z.object({
  memberId: z.string(),
  planId: z.string().min(1, "Pick a plan"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  discount: z.number().min(0).max(1e6).default(0),
  paid: z.boolean(),
  method: z.enum(["UPI", "Cash", "Card", "Bank"]).default("UPI"),
});

/** Add a plan to a member (new or renewal). Without a start date it follows the current one. */
export async function sellPlan(input: z.input<typeof PlanSale>) {
  return attempt(async () => {
    const v = PlanSale.parse(input);
    const sale = await api<{ subscription: { plan: string; startDate: string; endDate: string }; invoice: { invoiceNo: string } }>(`/members/${id(v.memberId)}/subscriptions`, {
      method: "POST",
      json: { planId: id(v.planId), startDate: v.startDate, discount: v.discount, payment: v.paid ? { method: v.method } : undefined },
    });
    refresh("/members", "/finance");
    revalidatePath(`/members/${v.memberId}`);
    return { plan: sale.subscription.plan, start: sale.subscription.startDate, end: sale.subscription.endDate, invoice: sale.invoice.invoiceNo };
  });
}

export interface MemberHit {
  id: string;
  name: string;
  code: string;
  phone: string;
  trainer: string | null;
  photoUrl: string | null;
}

/** Search members to add as a trainer's client (name, phone or member ID). */
export async function findMembers(q: string) {
  return attempt(async () => {
    const term = q.trim();
    if (term.length < 2) return { hits: [] as MemberHit[] };
    const page = await api<{ items: ApiMemberRow[] }>("/members", { query: { q: term, size: 8 } });
    return { hits: page.items.map((m) => ({ id: String(m.id), name: m.name, code: m.code, phone: m.phone, trainer: m.trainer, photoUrl: m.photoUrl ? m.photoUrl.replace(/^\/api\/v1\//, "/api/") : null })) };
  });
}

export interface SearchResults {
  q: string;
  members: { id: number; name: string; code: string; phone: string; status: "active" | "expiring" | "expired" | "frozen" | "none"; photoUrl: string | null }[];
  trainers: { id: number; name: string; role: string; phone: string | null; photoUrl: string | null }[];
  equipment: { id: number; name: string; tag: string; zone: string | null; nextService: string | null }[];
  plans: { id: number; name: string; months: number; price: number; isActive: boolean }[];
  invoices: { id: number; invoiceNo: string; memberId: number; member: string; amount: number; status: string }[];
}

/** The topbar's global search: one API call across members, trainers, equipment, plans and invoices. */
export async function globalSearch(q: string) {
  return attempt(async () => {
    const term = q.trim().slice(0, 80);
    const empty: SearchResults = { q: term, members: [], trainers: [], equipment: [], plans: [], invoices: [] };
    if (term.length < 2) return empty;
    const r = await api<SearchResults>("/search", { query: { q: term, limit: 5 } });
    const relay = (u: string | null) => (u ? u.replace(/^\/api\/v1\//, "/api/") : null);
    return {
      ...r,
      members: r.members.map((m) => ({ ...m, photoUrl: relay(m.photoUrl) })),
      trainers: r.trainers.map((t) => ({ ...t, photoUrl: relay(t.photoUrl) })),
      plans: r.plans.map((p) => ({ ...p, price: Number(p.price) })),
      invoices: r.invoices.map((i) => ({ ...i, amount: Number(i.amount) })),
    };
  });
}

/** Put a member under a trainer, or take them off (trainerId null). */
export async function setClientTrainer(memberId: string, trainerId: string | null) {
  return attempt(async () => {
    await api(`/members/${id(memberId)}`, { method: "PATCH", json: { trainerId: trainerId ? id(trainerId) : null } });
    refresh("/trainers", "/members");
    if (trainerId) revalidatePath(`/trainers/${trainerId}`);
    return {};
  });
}

/* ── Devices ────────────────────────────────────────────────────────────── */

/** Send a test punch through the same pipeline real terminals use. */
export async function testPunch(userId: string, direction: "in" | "out" | "auto") {
  return attempt(async () => {
    const r = await api<{ name: string; direction: "in" | "out"; verified: boolean; note: string | null }>("/devices/test-punch", {
      method: "POST",
      json: { userId: userId.trim(), direction, method: "face" },
    });
    refresh("/devices");
    return r;
  });
}
