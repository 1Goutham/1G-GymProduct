import { Users, UserCheck, CalendarClock, UserX } from "lucide-react";
import { getMemberStats, getMembers, getPlans, getTrainers, relayPhoto, salePlans } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { MembersTable, type MemberRow } from "@/components/modules/members-table";
import { AddMember } from "@/components/modules/add-member";
import { DumbbellArt } from "@/components/illustrations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Members" };

const FILTERS = new Set(["all", "active", "expiring", "expired"]); // same ids as the tabs in members-table
const PAGE_SIZE = 10; // every table pages by ten

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ filter?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const filter = sp.filter && FILTERS.has(sp.filter) ? sp.filter : "all";
  const q = (sp.q ?? "").slice(0, 80);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const [ms, list, plans, trainers] = await Promise.all([getMemberStats(), getMembers({ filter, q: q || undefined, page, size: PAGE_SIZE }), getPlans(), getTrainers()]);

  const rows: MemberRow[] = list.items.map((m) => ({
    id: String(m.id),
    code: m.code,
    name: m.name,
    phone: m.phone,
    plan: m.plan,
    status: m.status,
    expires: m.expires,
    balanceDue: m.balanceDue,
    trainer: m.trainer,
    photoUrl: relayPhoto(m.photoUrl),
  }));

  return (
    <>
      <PageHeader
        eyebrow="People"
        title="Members"
        subtitle="Everyone who trains here — their plan, trainer and when it runs out."
        art={<DumbbellArt size={112} />}
        actions={
          <AddMember
            plans={salePlans(plans)}
            trainers={trainers.map((t) => ({ id: t.id, name: t.name }))}
          />
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total members" value={ms.total.toLocaleString("en-IN")} hint={`+${ms.newThisMonth} in the last 30 days`} icon={<Users className="size-4" />} />
        <Stat label="Active" value={ms.active.toLocaleString("en-IN")} hint="with a running plan" icon={<UserCheck className="size-4" />} />
        <Stat label="Renewals due" value={ms.expiring} hint="next 10 days" icon={<CalendarClock className="size-4" />} tone={ms.expiring ? "warn" : undefined} />
        <Stat label="Expired" value={ms.expired} hint="plan has run out" icon={<UserX className="size-4" />} />
      </div>
      <Card pad={false} className="pt-5 md:pt-6">
        <MembersTable key={filter} data={{ rows, total: list.total, page, size: PAGE_SIZE }} filter={filter} q={q} />
      </Card>
    </>
  );
}
