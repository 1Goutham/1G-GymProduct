import { ArrowDownLeft, ArrowUpRight, Receipt, Wallet } from "lucide-react";
import { getFinanceRange, getFinanceSummary, getOpenInvoices, getTransactions } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { Legend } from "@/components/charts/charts";
import { BreakdownChart, MoneyFlowChart } from "@/components/charts/finance-charts";
import { DuesTable, type DueRow } from "@/components/modules/dues-table";
import { TransactionsTable } from "@/components/modules/transactions-table";
import { AddExpenseButton } from "@/components/modules/add-expense";
import { RangePicker } from "@/components/modules/range-picker";
import { CoinsArt } from "@/components/illustrations";
import { dateShort, inr } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Finance" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** 1m and 3m are rolling (by day / by week); 6m and 12m are whole calendar months (by month). */
function resolveRange(sp: { range?: string; from?: string; to?: string }) {
  const today = todayIST();
  const t = new Date(`${today}T00:00:00Z`);
  if (sp.range === "custom" && sp.from && sp.to && ISO.test(sp.from) && ISO.test(sp.to) && sp.from <= sp.to) {
    return { range: "custom", start: sp.from, end: sp.to > today ? today : sp.to, today };
  }
  const months = { "3m": 3, "6m": 6, "12m": 12 }[sp.range ?? ""] ?? 1;
  const s = new Date(t);
  if (months >= 6) {
    s.setUTCDate(1);
    s.setUTCMonth(s.getUTCMonth() - (months - 1));
  } else {
    s.setUTCMonth(s.getUTCMonth() - months);
    s.setUTCDate(s.getUTCDate() + 1);
  }
  return { range: months === 1 ? "1m" : `${months}m`, start: iso(s), end: today, today };
}

const change = (cur: number, prev: number) => (prev > 0 ? cur / prev - 1 : undefined);

export default async function FinancePage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const now = Date.now();
  const r = resolveRange(await searchParams);
  const [f, open, fr, transactions] = await Promise.all([getFinanceSummary(), getOpenInvoices(), getFinanceRange(r.start, r.end), getTransactions(200, { start: r.start, end: r.end })]);
  const { totals: t, previous: p } = fr;
  const fromPlans = fr.byCategory.in.find((c) => c.key === "memberships")?.value ?? 0;
  const services = fr.byCategory.out.find((c) => c.key === "maintenance")?.value ?? 0;
  const vsLabel = `vs ${dateShort(p.start)} – ${dateShort(p.end)}`;
  const dues: DueRow[] = open.items.map((i) => ({
    id: String(i.id),
    no: i.invoiceNo,
    member: i.member,
    phone: i.phone,
    description: i.description,
    amount: i.balance,
    due: i.due,
    status: i.status === "overdue" ? "overdue" : "due",
  }));
  const by = { day: "per day", week: "per week", month: "per month" }[fr.bucket];

  return (
    <>
      <PageHeader
        eyebrow="Accounts"
        title="Finance"
        subtitle="Money in is plan payments — new members and renewals. Money out is equipment services plus the expenses you add here."
        art={<CoinsArt size={112} />}
        actions={<AddExpenseButton />}
      />

      <div className="mb-5 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
        <RangePicker key={`${r.range}-${r.start}-${r.end}`} range={r.range} start={r.start} end={r.end} today={r.today} />
        <p className="text-sm text-muted-foreground">
          Showing <span className="num font-medium text-foreground">{dateShort(r.start)} – {dateShort(r.end)}</span>
        </p>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Money in" value={inr(t.in)} delta={change(t.in, p.in)} deltaLabel={vsLabel} hint={t.in > fromPlans ? `${inr(fromPlans)} from plans` : "from plans"} icon={<ArrowDownLeft className="size-4" />} />
        <Stat label="Money out" value={inr(t.out)} delta={change(t.out, p.out)} deltaLabel={vsLabel} hint={`${inr(services)} on services`} icon={<ArrowUpRight className="size-4" />} />
        <Stat label="Profit" value={inr(t.profit)} delta={p.profit > 0 ? change(t.profit, p.profit) : undefined} deltaLabel={vsLabel} hint="money in minus money out" icon={<Wallet className="size-4" />} tone={t.profit < 0 ? "bad" : undefined} />
        <Stat label="Dues pending" value={inr(f.overdueTotal + f.dueTotal)} hint={`${f.overdueCount} overdue · as of today`} icon={<Receipt className="size-4" />} tone={f.overdueTotal ? "warn" : undefined} />
      </div>

      <Card
        title="Money in vs money out"
        subtitle={`${by[0].toUpperCase()}${by.slice(1)} · ${t.count.toLocaleString("en-IN")} payments`}
        action={
          <Legend
            items={[
              { label: "Money in", color: "var(--chart-1)" },
              { label: "Money out", color: "var(--chart-2)" },
              { label: "Profit", color: "var(--foreground)", dashed: true },
            ]}
          />
        }
        className="mb-5">
        <MoneyFlowChart series={fr.series} bucket={fr.bucket} />
      </Card>

      <div className="mb-5 grid gap-5 lg:grid-cols-2">
        <Card title="Where money came from" subtitle={inr(t.in)}>
          <BreakdownChart parts={fr.byCategory.in} empty="No money in for these dates." />
        </Card>
        <Card title="Where money went" subtitle={inr(t.out)}>
          <BreakdownChart parts={fr.byCategory.out} empty="No money out for these dates." />
        </Card>
      </div>

      <section id="dues" className="mb-5 min-w-0 animate-rise scroll-mt-20 rounded-xl bg-card pt-5 text-card-foreground ring-1 ring-foreground/10 md:pt-6">
        <DuesTable rows={dues} now={now} total={open.total} />
      </section>

      <Card title="Payments" subtitle={t.count > transactions.length ? `Latest ${transactions.length} of ${t.count.toLocaleString("en-IN")} in these dates` : "Plan payments in, services and expenses out — newest first"} pad={false}>
        <TransactionsTable rows={transactions} />
      </Card>
    </>
  );
}
