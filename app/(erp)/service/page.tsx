import Link from "next/link";
import { ClipboardCheck, IndianRupee, Receipt, Wrench } from "lucide-react";
import { getFinanceSummary, getServiceHistory } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { ServiceHistory, type ServiceRow } from "@/components/modules/service-history";
import { WrenchArt } from "@/components/illustrations";
import { inr, inrShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Service history" };

export default async function ServicePage() {
  const [history, fin] = await Promise.all([getServiceHistory(), getFinanceSummary()]);
  const rows: ServiceRow[] = history.map((t) => ({
    id: String(t.id),
    date: t.closed ?? t.scheduledFor,
    equipment: t.equipment,
    vendor: t.vendor,
    amount: t.cost,
    nextService: t.nextService,
    notes: t.notes ?? "",
  }));
  const spent = rows.reduce((a, r) => a + r.amount, 0);
  const year = fin.months.reduce((a, m) => a + m.expenses.maintenance, 0);

  return (
    <>
      <PageHeader eyebrow="Equipment" title="Service history" subtitle="Every service done on your equipment — when, by whom, what it cost and when the next one is due." art={<WrenchArt size={112} />} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Services logged" value={rows.length} hint="all time" icon={<ClipboardCheck className="size-4" />} />
        <Stat label="This month" value={inrShort(fin.cur.expenses.maintenance)} hint="service spend" icon={<IndianRupee className="size-4" />} />
        <Stat label="Last 12 months" value={inrShort(year)} hint={`${inrShort(year / 12)} / month avg`} icon={<Receipt className="size-4" />} />
        <Stat label="Average service" value={rows.length ? inr(Math.round(spent / rows.length)) : "—"} hint="per visit" icon={<Wrench className="size-4" />} />
      </div>

      <Card
        title="All services"
        subtitle="Newest first"
        pad={false}
        action={
          <Button variant="outline" size="sm" asChild>
            <Link href="/equipment">Log a service</Link>
          </Button>
        }
      >
        <ServiceHistory rows={rows} />
      </Card>
    </>
  );
}
