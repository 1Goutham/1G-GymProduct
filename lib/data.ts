import "server-only";
import { cache } from "react";
import { api } from "@/lib/api";
import type { ActivityItem, BiometricEvent, Device, FinanceMonth, GymConfig, LiveSnapshot, Session, Trainer, Transaction, Vendor } from "@/lib/types";

/*
 * Read side of the app: typed calls to the API and small adapters into the shapes the
 * screens already use. Loaders are wrapped in React `cache`, so a page and the
 * insight engine asking for the same thing in one render share one request.
 */

/* ── API shapes (only the fields the UI reads) ──────────────────────────── */

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
  hasMore: boolean;
}
export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
  size: number;
}

export interface StaffUser {
  id: number;
  name: string;
  email: string;
  role: "owner" | "manager" | "frontdesk" | "trainer";
}

export interface ApiPlan {
  id: number;
  code: string;
  name: string;
  durationMonths: number;
  price: number;
  isActive: boolean;
  offerPrice: number | null;
  offerLabel: string | null;
  offerUntil: string | null;
  offerActive: boolean;
  /** what a sale today costs before any manual discount */
  effectivePrice: number;
  activeMembers: number;
}

export type MemberStatus = "active" | "expiring" | "expired" | "frozen" | "none";

export interface ApiMemberRow {
  id: number;
  code: string;
  biometricId: string;
  name: string;
  phone: string;
  gender: "F" | "M" | "O";
  goal: string | null;
  plan: string | null;
  planId: number | null;
  status: MemberStatus;
  accountStatus: "active" | "cancelled";
  expires: string | null;
  joined: string;
  visits30: number;
  lastVisit: string | null;
  churnRisk: number;
  balanceDue: number;
  trainerId: number | null;
  trainer: string | null;
  inside: boolean;
  hasPhoto: boolean;
  photoUrl: string | null;
}

export interface MemberStats {
  total: number;
  active: number;
  byStatus: Record<MemberStatus, number>;
  expiring: number;
  expired: number;
  frozen: number;
  atRisk: number;
  newThisMonth: number;
  avgVisits: number;
  planMix: { id: number; code: string; name: string; months: number; price: number; count: number }[];
}

interface ApiTrainer extends Omit<Trainer, "id"> {
  id: number;
}
interface ApiSession {
  id: number;
  trainerId: number;
  memberId: number | null;
  title: string;
  kind: Session["kind"];
  start: number;
  minutes: number;
  zone: string | null;
  capacity: number | null;
  booked: number | null;
}
interface ApiDevice extends Omit<Device, "id" | "source"> {
  id: number;
  source: string;
}
interface ApiEvent extends Omit<BiometricEvent, "id" | "deviceId" | "note"> {
  id: number;
  deviceId: number | null;
  deviceName: string | null;
  note: string | null;
}
interface ApiLive extends Omit<LiveSnapshot, "events" | "devices" | "trainers"> {
  events: ApiEvent[];
  devices: ApiDevice[];
  trainers: (Omit<LiveSnapshot["trainers"][number], "id"> & { id: number })[];
}

export interface ApiEquipment {
  id: number;
  tag: string;
  name: string;
  category: "Cardio" | "Strength" | "Free weights" | "Functional" | "Facility";
  brand: string;
  model: string;
  zone: string;
  purchased: string;
  cost: number;
  warrantyUntil: string | null;
  usageHours: number;
  hoursSinceService: number;
  serviceIntervalHours: number;
  lastService: string | null;
  status: "operational" | "attention" | "down";
  vendorId: number | null;
  vendor: string | null;
  health: number;
  risk14: number;
  serviceDue: number;
  ageYears: number;
  inWarranty: boolean;
  reason: string;
  openFaults: ApiFault[];
  /** yyyy-mm-dd set when the last service was logged */
  nextService: string | null;
  /** days until nextService; negative when overdue */
  dueInDays: number | null;
}
export interface ApiFault {
  id: number;
  equipmentId: number;
  reportedBy: string;
  role: "member" | "trainer" | "staff" | "ai";
  issue: string;
  severity: "low" | "medium" | "high";
  createdAt: string;
  status: "open" | "in-service" | "resolved";
  ticketId: number | null;
}
export interface ApiTicket {
  id: number;
  code: string;
  equipmentId: number;
  equipment: string;
  vendorId: number | null;
  vendor: string | null;
  type: "preventive" | "breakdown" | "amc";
  status: "scheduled" | "in-progress" | "awaiting-parts" | "completed";
  opened: string;
  scheduledFor: string;
  closed: string | null;
  cost: number;
  notes: string | null;
  nextService: string | null;
  slaHours: number;
}
interface ApiVendor extends Omit<Vendor, "id"> {
  id: number;
}
export interface ApiInvoice {
  id: number;
  invoiceNo: string;
  subscriptionId: number | null;
  memberId: number;
  member: string;
  phone: string;
  description: string;
  category: string;
  amount: number;
  amountPaid: number;
  balance: number;
  issued: string;
  due: string;
  status: "due" | "overdue" | "paid" | "void";
}
export interface FinanceSummary {
  months: FinanceMonth[];
  cur: FinanceMonth;
  prev: FinanceMonth;
  curRev: number;
  prevRev: number;
  projected: number;
  projectedExp: number;
  projectedProfit: number;
  prevProfit: number;
  ttmRev: number;
  ttmExp: number;
  margin: number;
  mrr: number;
  arpu: number;
  overdueCount: number;
  overdueTotal: number;
  dueCount: number;
  dueTotal: number;
  gst: { output: number; input: number };
}
interface ApiTransaction extends Omit<Transaction, "id"> {
  id: number;
}
interface ApiActivity extends Omit<ActivityItem, "id"> {
  id: number;
}

/* ── Adapters ───────────────────────────────────────────────────────────── */

const SOURCE: Record<string, Device["source"]> = { adms: "adms", webhook: "webhook", seed: "simulator", manual: "manual" };

export function toDevice(d: ApiDevice): Device {
  return { ...d, id: String(d.id), source: SOURCE[d.source] ?? "manual" };
}

export function toEvent(e: ApiEvent): BiometricEvent {
  return {
    id: String(e.id),
    ts: e.ts,
    deviceId: e.deviceId == null ? "api" : String(e.deviceId),
    personId: e.personId,
    personType: e.personType,
    name: e.name,
    direction: e.direction,
    method: e.method,
    verified: e.verified,
    note: e.note ?? undefined,
  };
}

export function toLive(s: ApiLive): LiveSnapshot {
  return {
    ...s,
    events: s.events.map(toEvent),
    devices: s.devices.map(toDevice),
    trainers: s.trainers.map((t) => ({ ...t, id: String(t.id) })),
  };
}

/** The API's photo URL → this app's authenticated relay (an <img> can't send the token). */
export const relayPhoto = (url: string | null | undefined) => (url ? url.replace(/^\/api\/v1\//, "/api/") : null);
const toTrainer = (t: ApiTrainer): Trainer => ({ ...t, id: String(t.id), photoUrl: relayPhoto(t.photoUrl) });
const toSession = (x: ApiSession): Session => ({
  id: String(x.id),
  trainerId: String(x.trainerId),
  title: x.title,
  kind: x.kind,
  start: x.start,
  minutes: x.minutes,
  memberId: x.memberId == null ? null : String(x.memberId),
  zone: x.zone ?? "strength",
  capacity: x.capacity ?? undefined,
  booked: x.booked ?? undefined,
});
const toVendor = (v: ApiVendor): Vendor => ({ ...v, id: String(v.id) });

const CATEGORY_LABEL: Record<string, string> = {
  memberships: "Memberships",
  pt: "Personal training",
  retail: "Retail",
  other_income: "Other income",
  payroll: "Salaries",
  rent: "Rent",
  utilities: "Electricity & water",
  maintenance: "Equipment service",
  marketing: "Marketing",
  procurement: "Purchases",
  other_expense: "Other expense",
};

/* ── Loaders ────────────────────────────────────────────────────────────── */

export const getMe = cache(() => api<StaffUser>("/auth/me"));
export const getGym = cache(() => api<GymConfig>("/gym"));
export const getPlans = cache(() => api<ApiPlan[]>("/plans"));
/** A plan as the member forms offer it: today's price (offer applied) and the regular one. */
export interface SalePlan {
  id: string;
  name: string;
  months: number;
  price: number;
  regular: number;
  offer: string | null;
  offerUntil: string | null;
}
export const salePlans = (plans: ApiPlan[]): SalePlan[] =>
  plans
    .filter((p) => p.isActive)
    .map((p) => ({
      id: String(p.id),
      name: p.name,
      months: p.durationMonths,
      price: p.effectivePrice,
      regular: p.price,
      offer: p.offerActive ? p.offerLabel || "Offer" : null,
      offerUntil: p.offerActive ? p.offerUntil : null,
    }));

/** Every plan, including ones taken off sale (the Plans page). */
export const getAllPlans = cache(() => api<ApiPlan[]>("/plans", { query: { include_inactive: true } }));

export const getLive = cache(async () => toLive(await api<ApiLive>("/live")));
export const getLiveRaw = (lite = false) => api<ApiLive>("/live", { query: { lite: lite || undefined } });

export const getMemberStats = cache(() => api<MemberStats>("/members/stats"));

export interface ApiSubscription {
  id: number;
  planId: number;
  plan: string;
  startDate: string;
  endDate: string;
  price: number;
  discount: number;
  amount: number;
  frozenDays: number;
  state: "upcoming" | "current" | "ended" | "cancelled";
  cancelledAt: string | null;
  cancelReason: string | null;
  notes: string | null;
}
export interface ApiMemberDetail extends ApiMemberRow {
  email: string | null;
  dob: string | null;
  age: number | null;
  address: string | null;
  emergencyContact: string | null;
  notes: string | null;
  currentSubscription: ApiSubscription | null;
  subscriptions: ApiSubscription[];
  invoices: ApiInvoice[];
  canEnter: boolean;
  gateNote: string | null;
}
export const getMember = cache((id: number) => api<ApiMemberDetail>(`/members/${id}`));

export interface MemberQuery {
  filter?: string;
  q?: string;
  page?: number;
  size?: number;
}
export function getMembers({ filter = "all", q, page = 1, size = 50 }: MemberQuery) {
  return api<Page<ApiMemberRow>>("/members", { query: { filter, q, page, size } });
}

export const getTrainers = cache(async () => (await api<ApiTrainer[]>("/trainers")).map(toTrainer));
export const getTrainer = cache(async (id: number) => toTrainer(await api<ApiTrainer>(`/trainers/${id}`)));
/** Members assigned to a trainer (a small gym's whole client list fits one page). */
export const getTrainerClients = cache(async (trainerId: number) => (await api<Page<ApiMemberRow>>("/members", { query: { trainer_id: trainerId, size: 200, sort: "name" } })).items);
export const getSessionsToday = cache(async () => (await api<ApiSession[]>("/sessions")).map(toSession));

export const getEquipment = cache(() => api<ApiEquipment[]>("/equipment"));
export const getOpenFaults = cache(async () => (await api<Page<ApiFault>>("/faults", { query: { status: "open", size: 200 } })).items);
/** Overdue machines and those due within a week — the header bell and dashboard. */
export const getServiceDue = cache(() => api<ApiEquipment[]>("/equipment/due"));

export type NoteKind = "service" | "renewal" | "dues" | "offer";
export interface ApiNotification {
  id: number;
  kind: NoteKind;
  title: string;
  body: string | null;
  href: string;
  createdAt: string;
  readAt: string | null;
}
export interface NotificationPage extends Page<ApiNotification> {
  unread: number;
}
/** Lists notifications (the API brings them up to date first). */
export const getNotifications = cache((opts: { status?: "unread" | "read" | "all"; kind?: NoteKind; q?: string; page?: number; size?: number } = {}) =>
  api<NotificationPage>("/notifications", { query: { status: opts.status ?? "unread", kind: opts.kind, q: opts.q, page: opts.page ?? 1, size: opts.size ?? 10 } }),
);
/** Completed services, newest first (the Service page). */
export const getServiceHistory = cache(async () => (await api<Page<ApiTicket>>("/tickets", { query: { status: "completed", size: 200 } })).items);
export const getVendors = cache(async () => (await api<ApiVendor[]>("/vendors")).map(toVendor));

export const getFinanceSummary = cache(() => api<FinanceSummary>("/finance/summary"));

/** Money in/out for a span of days (YYYY-MM-DD, inclusive), with a time series and the period before. */
export interface FinanceRange {
  start: string;
  end: string;
  bucket: "day" | "week" | "month";
  totals: { in: number; out: number; profit: number; count: number };
  previous: { start: string; end: string; in: number; out: number; profit: number };
  byCategory: { in: { key: string; label: string; value: number }[]; out: { key: string; label: string; value: number }[] };
  series: { start: string; end: string; in: number; out: number }[];
}
type Num = number | string;
export const getFinanceRange = cache(async (start: string, end: string): Promise<FinanceRange> => {
  const r = await api<{
    start: string;
    end: string;
    bucket: FinanceRange["bucket"];
    totals: Record<"in" | "out" | "profit" | "count", Num>;
    previous: { start: string; end: string; in: Num; out: Num; profit: Num };
    byCategory: { in: Record<string, Num>; out: Record<string, Num> };
    series: { start: string; end: string; in: Num; out: Num }[];
  }>("/finance/range", { query: { start, end } });
  const cats = (o: Record<string, Num>) =>
    Object.entries(o)
      .map(([key, v]) => ({ key, label: CATEGORY_LABEL[key] ?? key, value: Number(v) }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value);
  return {
    start: r.start,
    end: r.end,
    bucket: r.bucket,
    totals: { in: Number(r.totals.in), out: Number(r.totals.out), profit: Number(r.totals.profit), count: Number(r.totals.count) },
    previous: { start: r.previous.start, end: r.previous.end, in: Number(r.previous.in), out: Number(r.previous.out), profit: Number(r.previous.profit) },
    byCategory: { in: cats(r.byCategory.in), out: cats(r.byCategory.out) },
    series: r.series.map((x) => ({ start: x.start, end: x.end, in: Number(x.in), out: Number(x.out) })),
  };
});
export const getOpenInvoices = cache(() => api<Page<ApiInvoice>>("/invoices", { query: { status: "open", size: 200 } }));
export async function getTransactions(size = 8, range?: { start: string; end: string }): Promise<Transaction[]> {
  const page = await api<CursorPage<ApiTransaction>>("/transactions", { query: { size, ...range } });
  return page.items.map((t) => ({ ...t, id: String(t.id), category: CATEGORY_LABEL[t.category] ?? t.category }));
}
export async function getActivity(size = 6): Promise<ActivityItem[]> {
  const page = await api<CursorPage<ApiActivity>>("/activity", { query: { size } });
  return page.items.map((a) => ({ ...a, id: String(a.id) }));
}
export const getDevices = cache(async () => (await api<ApiDevice[]>("/devices")).map(toDevice));

/* ── Small derived values ───────────────────────────────────────────────── */

export function monthRevenue(m: FinanceMonth) {
  const r = m.revenue;
  return r.memberships + r.pt + r.retail + r.other;
}
export function monthExpense(m: FinanceMonth) {
  const e = m.expenses;
  return e.payroll + e.rent + e.utilities + e.maintenance + e.marketing + e.procurement + e.other;
}
