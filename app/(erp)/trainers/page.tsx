import { IndianRupee, UserRound, Users } from "lucide-react";
import { getTrainers } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { AddTrainerButton, TrainersTable } from "@/components/modules/trainers-table";
import { CoachArt } from "@/components/illustrations";
import { inr } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Trainers" };

export default async function TrainersPage() {
  const trainers = await getTrainers();
  const clients = trainers.reduce((a, t) => a + t.clients, 0);
  const rated = trainers.filter((t) => t.ptRate > 0);
  return (
    <>
      <PageHeader eyebrow="People" title="Trainers" subtitle="Your coaching team and the clients each one looks after. Open a trainer to see their details and manage their clients." art={<CoachArt size={112} />} actions={<AddTrainerButton />} />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-3">
        <Stat label="Trainers" value={trainers.length} hint="on the team" icon={<UserRound className="size-4" />} />
        <Stat label="Clients assigned" value={clients} hint={trainers.length ? `${Math.round(clients / trainers.length)} per trainer on average` : "—"} icon={<Users className="size-4" />} />
        <Stat label="Average PT rate" value={rated.length ? inr(Math.round(rated.reduce((a, t) => a + t.ptRate, 0) / rated.length)) : "—"} hint="per session" icon={<IndianRupee className="size-4" />} />
      </div>
      <Card title="Team" subtitle="Click a trainer to see their clients" pad={false}>
        <TrainersTable
          rows={trainers.map((t) => ({ id: t.id, name: t.name, role: t.role, years: t.years, phone: t.phone, specialties: t.specialties, clients: t.clients, ptRate: t.ptRate, photoUrl: t.photoUrl }))}
        />
      </Card>
    </>
  );
}
