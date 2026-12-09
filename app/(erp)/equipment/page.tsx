import { CalendarClock, Dumbbell, OctagonAlert, IndianRupee } from "lucide-react";
import { getEquipment, getFinanceSummary, getVendors } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { EquipmentBoard, type EqRow } from "@/components/modules/equipment-board";
import { TreadmillArt } from "@/components/illustrations";
import { inrShort } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Equipment" };

export default async function EquipmentPage({ searchParams }: { searchParams: Promise<{ service?: string }> }) {
  const sp = await searchParams;
  const [eq, vendors, fin] = await Promise.all([getEquipment(), getVendors(), getFinanceSummary()]);
  const rows: EqRow[] = eq.map((e) => ({
    id: String(e.id),
    tag: e.tag,
    name: e.name,
    category: e.category,
    zone: e.zone || null,
    brand: e.brand || null,
    vendorId: e.vendorId == null ? "" : String(e.vendorId),
    vendor: e.vendor,
    lastService: e.lastService,
    nextService: e.nextService,
    dueInDays: e.dueInDays,
  }));
  const overdue = eq.filter((e) => e.dueInDays != null && e.dueInDays < 0).length;
  const week = eq.filter((e) => e.dueInDays != null && e.dueInDays >= 0 && e.dueInDays <= 7).length;

  return (
    <>
      <PageHeader eyebrow="Equipment" title="Equipment" subtitle="Every machine and when it's next due for service. Press Service after a visit to log it and set the next date." art={<TreadmillArt size={112} />} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Machines" value={eq.length} hint="tracked for service" icon={<Dumbbell className="size-4" />} />
        <Stat label="Overdue" value={overdue} hint="past their service date" icon={<OctagonAlert className="size-4" />} tone={overdue ? "bad" : undefined} />
        <Stat label="Due this week" value={week} hint="next 7 days" icon={<CalendarClock className="size-4" />} tone={week ? "warn" : undefined} />
        <Stat label="Service spend · month" value={inrShort(fin.cur.expenses.maintenance)} hint="logged services" icon={<IndianRupee className="size-4" />} />
      </div>

      <Card pad={false} className="pt-5 md:pt-6">
        <EquipmentBoard rows={rows} vendors={vendors.map((v) => ({ id: v.id, name: v.name }))} serviceFor={sp.service} />
      </Card>
    </>
  );
}
