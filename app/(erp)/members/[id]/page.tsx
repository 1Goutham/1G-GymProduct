import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Mail, Phone } from "lucide-react";
import { ApiError } from "@/lib/api";
import { getMember, getPlans, relayPhoto, salePlans } from "@/lib/data";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { MemberPlans, type PlanHistoryRow } from "@/components/modules/member-plans";
import { dateShort, inr } from "@/lib/format";

export const dynamic = "force-dynamic";

const STATUS = {
  active: { tone: "ok", label: "Active" },
  expiring: { tone: "warn", label: "Renewal due" },
  expired: { tone: "bad", label: "Expired" },
  frozen: { tone: "muted", label: "Frozen" },
  none: { tone: "muted", label: "No plan" },
} as const;
const GENDER = { M: "Male", F: "Female", O: "Other" } as const;

async function load(id: number) {
  try {
    return await Promise.all([getMember(id), getPlans()]);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const n = Number((await params).id);
  if (!Number.isInteger(n) || n <= 0) return { title: "Member" };
  try {
    return { title: (await getMember(n)).name };
  } catch {
    return { title: "Member" };
  }
}

const addDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [m, plans] = await load(id);

  const invoiceBySub = new Map(m.invoices.filter((i) => i.subscriptionId != null).map((i) => [i.subscriptionId!, i]));
  const history: PlanHistoryRow[] = [...m.subscriptions]
    .sort((a, b) => b.startDate.localeCompare(a.startDate))
    .map((s) => {
      const inv = invoiceBySub.get(s.id);
      return {
        id: String(s.id),
        plan: s.plan,
        start: s.startDate,
        end: s.endDate,
        price: s.price,
        discount: s.discount,
        amount: s.amount,
        state: s.state,
        payment: inv ? (inv.status === "paid" ? "paid" : inv.status === "void" ? "void" : inv.status === "overdue" ? "overdue" : "due") : null,
        invoiceNo: inv?.invoiceNo ?? null,
        note: s.notes,
      };
    });
  const live = m.subscriptions.filter((s) => s.state === "current" || s.state === "upcoming");
  const lastEnd = live.map((s) => s.endDate).sort().at(-1);
  const nextStart = lastEnd ? addDay(lastEnd) : null;
  const cur = m.currentSubscription;
  const daysLeft = m.expires ? Math.ceil((new Date(`${m.expires}T23:59:59+05:30`).getTime() - Date.now()) / 86400000) : null;
  const st = STATUS[m.status];

  const facts = [
    { label: "Current plan", value: cur?.plan ?? "—", hint: cur ? `${dateShort(cur.startDate)} – ${dateShort(cur.endDate)}` : "No running plan" },
    { label: "Expires", value: m.expires ? dateShort(m.expires) : "—", hint: daysLeft == null ? "" : daysLeft >= 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : `${-daysLeft} days ago` },
    { label: "Balance due", value: m.balanceDue > 0 ? inr(m.balanceDue) : "Nil", hint: m.balanceDue > 0 ? "unpaid invoices" : "all paid" },
    { label: "Visits · 30 days", value: String(m.visits30), hint: m.lastVisit ? `last ${dateShort(m.lastVisit)}` : "no visits yet" },
  ];

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3">
        <Link href="/members">
          <ArrowLeft data-icon="inline-start" />
          All members
        </Link>
      </Button>

      <Card className="mb-5">
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar name={m.name} size={72} src={relayPhoto(m.photoUrl)} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-semibold tracking-tight">{m.name}</h1>
                <Badge tone={st.tone} dot>
                  {st.label}
                </Badge>
              </div>
              <div className="num mt-0.5 text-sm text-muted-foreground">
                {m.code} · {GENDER[m.gender]}
                {m.age != null ? ` · ${m.age} yrs` : ""} · joined {dateShort(m.joined)}
              </div>
              <div className="mt-1 text-sm text-muted-foreground">
                Trainer:{" "}
                {m.trainerId && m.trainer ? (
                  <Link href={`/trainers/${m.trainerId}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                    {m.trainer}
                  </Link>
                ) : (
                  "none"
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 md:flex-col md:items-end">
            <Button variant="outline" asChild>
              <a href={`tel:${m.phone.replace(/\s/g, "")}`}>
                <Phone data-icon="inline-start" />
                {m.phone}
              </a>
            </Button>
            {m.email && (
              <Button variant="ghost" asChild>
                <a href={`mailto:${m.email}`}>
                  <Mail data-icon="inline-start" />
                  {m.email}
                </a>
              </Button>
            )}
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          {facts.map((f) => (
            <div key={f.label} className="bg-card p-4">
              <div className="text-xs text-muted-foreground">{f.label}</div>
              <div className="num mt-1 truncate text-xl font-semibold">{f.value}</div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">{f.hint}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Plan history" subtitle="Every plan this member has taken, newest first" pad={false}>
        <MemberPlans
          memberId={String(m.id)}
          memberName={m.name}
          rows={history}
          nextStart={nextStart}
          plans={salePlans(plans)}
        />
      </Card>
    </>
  );
}
