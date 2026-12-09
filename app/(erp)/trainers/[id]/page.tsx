import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Phone, Star } from "lucide-react";
import { ApiError } from "@/lib/api";
import { getTrainer, getTrainerClients, relayPhoto } from "@/lib/data";
import { Avatar, Badge, Card } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { TrainerClients } from "@/components/modules/trainer-clients";
import { inr } from "@/lib/format";

export const dynamic = "force-dynamic";

async function load(id: number) {
  try {
    return await Promise.all([getTrainer(id), getTrainerClients(id)]);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const n = Number((await params).id);
  if (!Number.isInteger(n) || n <= 0) return { title: "Trainer" };
  try {
    return { title: (await getTrainer(n)).name };
  } catch {
    return { title: "Trainer" };
  }
}

export default async function TrainerPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const [t, clients] = await load(id);
  const active = clients.filter((c) => c.status === "active" || c.status === "expiring").length;

  const facts = [
    { label: "Clients", value: String(clients.length), hint: `${active} with an active plan` },
    { label: "PT rate", value: t.ptRate ? inr(t.ptRate) : "—", hint: "per session" },
    { label: "Experience", value: t.years ? `${t.years} yrs` : "—", hint: t.role },
    { label: "Rating", value: t.rating ? String(t.rating) : "—", hint: "out of 5" },
  ];

  return (
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3">
        <Link href="/trainers">
          <ArrowLeft data-icon="inline-start" />
          All trainers
        </Link>
      </Button>

      <Card className="mb-5">
        <div className="flex flex-col gap-6 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <Avatar name={t.name} size={64} src={t.photoUrl} />
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-semibold tracking-tight">{t.name}</h1>
              <div className="mt-0.5 text-sm text-muted-foreground">
                {t.role}
                {t.years ? ` · ${t.years} years experience` : ""}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {t.specialties.map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
                {t.specialties.length === 0 && <span className="text-sm text-muted-foreground">No specialties added</span>}
              </div>
            </div>
          </div>
          {t.phone && (
            <Button variant="outline" asChild className="self-start md:self-center">
              <a href={`tel:${t.phone.replace(/\s/g, "")}`}>
                <Phone data-icon="inline-start" />
                {t.phone}
              </a>
            </Button>
          )}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          {facts.map((f) => (
            <div key={f.label} className="bg-card p-4">
              <div className="text-xs text-muted-foreground">{f.label}</div>
              <div className="num mt-1 flex items-center gap-1 text-xl font-semibold">
                {f.label === "Rating" && f.value !== "—" && <Star className="size-4 fill-current text-warning" />}
                {f.value}
              </div>
              <div className="mt-0.5 truncate text-xs text-muted-foreground">{f.hint}</div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Clients" subtitle={`Members ${t.name.split(" ")[0]} trains`} pad={false}>
        <TrainerClients
          trainerId={t.id}
          trainerName={t.name.split(" ")[0]}
          rows={clients.map((c) => ({
            id: String(c.id),
            name: c.name,
            code: c.code,
            phone: c.phone,
            plan: c.plan,
            status: c.status,
            expires: c.expires,
            lastVisit: c.lastVisit,
            photoUrl: relayPhoto(c.photoUrl),
          }))}
        />
      </Card>
    </>
  );
}
