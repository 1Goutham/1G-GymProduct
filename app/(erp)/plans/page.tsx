import { BadgePercent, Tags, Users } from "lucide-react";
import { getAllPlans } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { AddPlanButton, PlansBoard } from "@/components/modules/plans-board";
import { CoinsArt } from "@/components/illustrations";

export const dynamic = "force-dynamic";
export const metadata = { title: "Plans & offers" };

export default async function PlansPage() {
  const plans = await getAllPlans();
  const onSale = plans.filter((p) => p.isActive);
  const offers = onSale.filter((p) => p.offerActive);
  const members = plans.reduce((a, p) => a + p.activeMembers, 0);
  return (
    <>
      <PageHeader
        eyebrow="Accounts"
        title="Plans & offers"
        subtitle="Membership plans and prices. Run an offer for a limited time — new sales use the offer price, and the regular price comes back on its own when it ends."
        art={<CoinsArt size={112} />}
        actions={<AddPlanButton />}
      />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Plans on sale" value={onSale.length} hint={`${plans.length - onSale.length} off sale`} icon={<Tags className="size-4" />} />
        <Stat label="Offers running" value={offers.length} hint={offers.map((o) => o.offerLabel || o.name).join(", ") || "none right now"} icon={<BadgePercent className="size-4" />} />
        <Stat label="Members on a plan" value={members.toLocaleString("en-IN")} hint="with a running plan today" icon={<Users className="size-4" />} />
      </div>
      <Card title="All plans" subtitle="Click Edit to change a price or start an offer" pad={false}>
        <PlansBoard
          rows={plans.map((p) => ({
            id: String(p.id),
            name: p.name,
            months: p.durationMonths,
            price: p.price,
            isActive: p.isActive,
            offerPrice: p.offerPrice,
            offerLabel: p.offerLabel,
            offerUntil: p.offerUntil,
            offerActive: p.offerActive,
            members: p.activeMembers,
          }))}
        />
      </Card>
    </>
  );
}
