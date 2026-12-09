import Link from "next/link";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Bell, CalendarClock, ChevronRight, Receipt, Users, Wallet, Wrench } from "lucide-react";
import { getFinanceRange, getFinanceSummary, getGym, getMemberStats, getMembers, getNotifications, getPlans, getServiceDue, getTrainers, getTransactions, monthRevenue, relayPhoto, salePlans } from "@/lib/data";
import { Avatar, Badge, Card, Stat } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Spotlight } from "@/components/ui/spotlight-new";
import { Legend } from "@/components/charts/charts";
import { BreakdownChart, MoneyFlowChart } from "@/components/charts/finance-charts";
import { AttentionList } from "@/components/modules/attention-list";
import { AddMember } from "@/components/modules/add-member";
import { GymEmblem } from "@/components/brand/logo";
import { dateLong, dateShort, inr, inrShort, local } from "@/lib/format";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Dashboard" };

const GOLD = (a: number, b: number) => `radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(41, 75%, 72%, ${a}) 0, hsla(41, 64%, 58%, ${b}) 50%, transparent 80%)`;

function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Button variant="ghost" size="sm" asChild>
      <Link href={href}>
        {children}
        <ArrowRight data-icon="inline-end" />
      </Link>
    </Button>
  );
}

const daysLeft = (iso: string, today: string) => Math.round((new Date(`${iso}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
const whenText = (n: number) => (n < 0 ? `${-n}d overdue` : n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** Six whole calendar months ending this month. */
function sixMonths(today: string) {
  const s = new Date(`${today}T00:00:00Z`);
  s.setUTCDate(1);
  s.setUTCMonth(s.getUTCMonth() - 5);
  return { start: s.toISOString().slice(0, 10), end: today };
}

export default async function Dashboard() {
  const now = Date.now();
  const today = new Date(now).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const six = sixMonths(today);
  const [gym, fin, ms, due, notes, renewals, trainers, plans, flow, payments] = await Promise.all([
    getGym(),
    getFinanceSummary(),
    getMemberStats(),
    getServiceDue(),
    getNotifications({ status: "unread", size: 6 }),
    getMembers({ filter: "expiring", size: 6 }),
    getTrainers(),
    getPlans(),
    getFinanceRange(six.start, six.end),
    getTransactions(6),
  ]);
  const l = local(now);
  const greeting = l.hour < 12 ? "Good morning" : l.hour < 17 ? "Good afternoon" : "Good evening";
  const overdueMachines = due.filter((e) => (e.dueInDays ?? 0) < 0).length;
  const moneyIn = monthRevenue(fin.cur);
  const lastIn = monthRevenue(fin.prev);
  const team = [...trainers].sort((a, b) => b.clients - a.clients).slice(0, 5);
  const planMix = ms.planMix.filter((p) => p.count > 0).map((p) => ({ key: p.code, label: p.name, value: p.count }));
  const onPlans = planMix.reduce((a, p) => a + p.value, 0);

  return (
    <>
      {/* ── Greeting ─────────────────────────────────────────────────────── */}
      <section className="relative mb-5 animate-rise overflow-hidden rounded-2xl border bg-card p-6 md:p-8">
        <Spotlight gradientFirst={GOLD(0.09, 0.03)} gradientSecond={GOLD(0.06, 0.02)} gradientThird={GOLD(0.04, 0.015)} translateY={-300} height={1100} />
        <div className="relative z-10 flex items-center gap-6">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground">
              {dateLong(now)} · {gym.name}, {gym.branch}
            </div>
            <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight md:text-4xl">{greeting}.</h1>
            <p className="mt-2 max-w-xl text-muted-foreground">
              {notes.unread ? (
                <>
                  <span className="font-medium text-foreground">{notes.unread} things</span> need you
                </>
              ) : (
                "Nothing needs you"
              )}
              {" · "}
              <span className="font-medium text-foreground">{ms.expiring}</span> renewals due · <span className="font-medium text-foreground">{due.length}</span> machines due for service
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <AddMember plans={salePlans(plans)} trainers={trainers.map((t) => ({ id: t.id, name: t.name }))} />
              <Button variant="outline" asChild>
                <Link href="/equipment">
                  <Wrench data-icon="inline-start" />
                  Log a service
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/notifications">
                  <Bell data-icon="inline-start" />
                  Notifications
                </Link>
              </Button>
            </div>
          </div>
          <GymEmblem size={168} className="hidden shrink-0 rounded-2xl md:block" />
        </div>
      </section>

      {/* ── Key numbers ──────────────────────────────────────────────────── */}
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Active members" value={ms.active.toLocaleString("en-IN")} hint={`+${ms.newThisMonth} joined in 30 days`} icon={<Users className="size-4" />} />
        <Stat label="Renewals due" value={ms.expiring} hint={`${ms.expired} expired, not renewed`} icon={<CalendarClock className="size-4" />} tone={ms.expiring ? "warn" : undefined} />
        <Stat label="Money in · this month" value={inrShort(moneyIn)} hint={`so far · last month ${inrShort(lastIn)} in total`} icon={<Wallet className="size-4" />} />
        <Stat label="Dues pending" value={inrShort(fin.overdueTotal + fin.dueTotal)} hint={`${fin.overdueCount} overdue invoices`} icon={<Receipt className="size-4" />} tone={fin.overdueTotal ? "warn" : undefined} />
      </div>

      {/* ── Charts ───────────────────────────────────────────────────────── */}
      <div className="mb-5 grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card
          title="Money in vs money out"
          subtitle={`Last 6 months · profit ${inrShort(flow.totals.profit)}`}
          action={
            <div className="flex items-center gap-3">
              <Legend
                className="hidden sm:flex"
                items={[
                  { label: "In", color: "var(--chart-1)" },
                  { label: "Out", color: "var(--chart-2)" },
                  { label: "Profit", color: "var(--foreground)", dashed: true },
                ]}
              />
              <More href="/finance?range=6m">Finance</More>
            </div>
          }>
          <MoneyFlowChart series={flow.series} bucket={flow.bucket} />
        </Card>
        <Card title="Members by plan" subtitle={`${onPlans.toLocaleString("en-IN")} on a running plan`} action={<More href="/plans">Plans</More>}>
          <BreakdownChart parts={planMix} empty="No members on a plan yet." unit="members" stacked />
        </Card>
      </div>

      {/* ── To do ────────────────────────────────────────────────────────── */}
      <div className="mb-5 grid gap-5 lg:grid-cols-3">
        <Card title="Needs attention" subtitle={notes.unread ? `${notes.unread} unread` : "Unread notifications"} action={<More href="/notifications">All</More>}>
          <AttentionList notes={notes.items.map((n) => ({ id: String(n.id), kind: n.kind, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: false }))} />
        </Card>

        <Card title="Renewals due" subtitle="Plans ending soonest" action={<More href="/members?filter=expiring">All</More>}>
          {renewals.items.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No plans ending soon.</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {renewals.items.map((m) => {
                const n = m.expires ? daysLeft(m.expires, today) : null;
                return (
                  <li key={m.id}>
                    <Link href={`/members/${m.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted">
                      <Avatar name={m.name} size={32} src={relayPhoto(m.photoUrl)} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-medium">{m.name}</span>
                        <span className="truncate text-xs text-muted-foreground">
                          {m.plan ?? "No plan"} · {m.phone}
                        </span>
                      </span>
                      {n != null && <Badge tone={n <= 1 ? "bad" : "warn"}>{whenText(n)}</Badge>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Service due" subtitle={overdueMachines ? `${overdueMachines} overdue · next 7 days` : "Next 7 days"} action={<More href="/equipment">Equipment</More>}>
          {due.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No machine needs service this week.</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {due.slice(0, 6).map((e) => (
                <li key={e.id}>
                  <Link href={`/equipment?service=${e.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted">
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground/80">
                      <Wrench className="size-4" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{e.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{e.nextService ? `due ${dateShort(e.nextService)}` : e.tag}</span>
                    </span>
                    <Badge tone={(e.dueInDays ?? 0) < 0 ? "bad" : "warn"}>{whenText(e.dueInDays ?? 0)}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* ── Team & money ─────────────────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Trainers" subtitle="Clients each trainer looks after" action={<More href="/trainers">All trainers</More>}>
          {team.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No trainers yet.</p>
          ) : (
            <ul className="-mx-2 flex flex-col">
              {team.map((t) => (
                <li key={t.id}>
                  <Link href={`/trainers/${t.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-muted">
                    <Avatar name={t.name} size={32} src={t.photoUrl} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium">{t.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{t.specialties.slice(0, 3).join(" · ") || t.role}</span>
                    </span>
                    <Badge tone="muted">
                      <span className="num">{t.clients}</span> clients
                    </Badge>
                    <ChevronRight className="size-4 text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Recent payments" subtitle="Money in and out, newest first" action={<More href="/finance">Finance</More>}>
          {payments.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="flex flex-col">
              {payments.map((p) => (
                <li key={p.id} className="flex items-center gap-3 border-b py-2.5 last:border-0">
                  <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", p.kind === "in" ? "bg-ok-soft text-ok" : "bg-muted text-foreground/80")}>
                    {p.kind === "in" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm">{p.label}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {p.category} · {p.method} · {dateShort(p.ts)}
                    </span>
                  </span>
                  <span className={cn("num text-sm font-medium", p.kind === "in" && "text-ok")}>
                    {p.kind === "in" ? "+" : "−"}
                    {inr(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
