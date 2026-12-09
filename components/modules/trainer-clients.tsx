"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useDebounce, useUpdateEffect } from "react-haiku";
import { UserMinus, UserPlus } from "lucide-react";
import { findMembers, setClientTrainer, type MemberHit } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Avatar, Badge, Td, Th } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";
import { dateShort } from "@/lib/format";

export interface ClientRow {
  id: string;
  name: string;
  code: string;
  phone: string;
  plan: string | null;
  status: "active" | "expiring" | "expired" | "frozen" | "none";
  expires: string | null;
  lastVisit: string | null;
  photoUrl: string | null;
}

const STATUS_TONE = { active: "ok", expiring: "warn", expired: "bad", frozen: "muted", none: "muted" } as const;
const STATUS_LABEL = { active: "Active", expiring: "Expiring", expired: "Expired", frozen: "Frozen", none: "No plan" } as const;

export function TrainerClients({ trainerId, trainerName, rows }: { trainerId: string; trainerName: string; rows: ClientRow[] }) {
  const toast = useToast();
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const t = usePaged(rows, (r) => `${r.name} ${r.code} ${r.phone} ${r.plan ?? ""}`);

  const remove = (r: ClientRow) => {
    setBusy(r.id);
    start(async () => {
      const res = await setClientTrainer(r.id, null);
      setBusy(null);
      if (!res.ok) return toast(res.error, "warn");
      toast(`${r.name} removed from ${trainerName}'s clients`);
      router.refresh();
    });
  };

  return (
    <>
      <div className="flex flex-col gap-2 px-4 pb-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search client name, ID, phone" />
        <Button onClick={() => setAdding(true)}>
          <UserPlus data-icon="inline-start" />
          Add client
        </Button>
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Client</Th>
              <Th>Phone</Th>
              <Th>Plan</Th>
              <Th>Status</Th>
              <Th>Expires</Th>
              <Th>Last visit</Th>
              <Th className="text-right">
                <span className="sr-only">Actions</span>
              </Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id}>
                <Td>
                  <Link href={`/members/${r.id}`} className="flex items-center gap-2.5 hover:underline">
                    <Avatar name={r.name} size={30} src={r.photoUrl} />
                    <span className="min-w-0">
                      <span className="block font-medium">{r.name}</span>
                      <span className="num block text-xs text-muted-foreground">{r.code}</span>
                    </span>
                  </Link>
                </Td>
                <Td className="num text-muted-foreground">{r.phone}</Td>
                <Td className="text-muted-foreground">{r.plan ?? "—"}</Td>
                <Td>
                  <Badge tone={STATUS_TONE[r.status]} dot>
                    {STATUS_LABEL[r.status]}
                  </Badge>
                </Td>
                <Td className="num text-muted-foreground">{r.expires ? dateShort(r.expires) : "—"}</Td>
                <Td className="num text-muted-foreground">{r.lastVisit ? dateShort(r.lastVisit) : "—"}</Td>
                <Td className="text-right">
                  <Button variant="ghost" size="sm" disabled={busy === r.id} onClick={() => remove(r)}>
                    {busy === r.id ? <Spinner data-icon="inline-start" /> : <UserMinus data-icon="inline-start" />}
                    Remove
                  </Button>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No clients yet. Use Add client to assign members to {trainerName}.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="clients" onPage={t.setPage} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a client to {trainerName}</DialogTitle>
            <DialogDescription>
              Search your members. New to the gym? <Link href="/members" className="underline underline-offset-4">Add them as a member</Link> first.
            </DialogDescription>
          </DialogHeader>
          {adding && <MemberPicker trainerId={trainerId} trainerName={trainerName} assigned={new Set(rows.map((r) => r.id))} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function MemberPicker({ trainerId, trainerName, assigned }: { trainerId: string; trainerName: string; assigned: Set<string> }) {
  const toast = useToast();
  const router = useRouter();
  const [q, setQ] = useState("");
  const dq = useDebounce(q, 250);
  const [hits, setHits] = useState<MemberHit[]>([]);
  const [searching, startSearch] = useTransition();
  const [added, setAdded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();

  useUpdateEffect(() => {
    startSearch(async () => {
      const r = await findMembers(dq);
      setHits(r.ok ? r.hits : []);
    });
  }, [dq]);

  const add = (m: MemberHit) => {
    setBusy(m.id);
    start(async () => {
      const r = await setClientTrainer(m.id, trainerId);
      setBusy(null);
      if (!r.ok) return toast(r.error, "warn");
      setAdded((s) => new Set(s).add(m.id));
      toast(`${m.name} is now ${trainerName}'s client`);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <TableSearch value={q} onChange={setQ} placeholder="Name, phone or member ID" busy={searching} className="sm:w-full" />
      <div className="flex max-h-80 flex-col overflow-y-auto rounded-lg border">
        {dq.trim().length < 2 ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">Type at least 2 letters to search.</div>
        ) : hits.length === 0 && !searching ? (
          <div className="px-4 py-8 text-center text-sm text-muted-foreground">No members match “{dq.trim()}”.</div>
        ) : (
          hits.map((m) => {
            const mine = assigned.has(m.id) || added.has(m.id);
            return (
              <div key={m.id} className="flex items-center gap-3 border-b px-3 py-2.5 last:border-0">
                <Avatar name={m.name} size={30} src={m.photoUrl} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {m.code} · {m.phone}
                    {m.trainer && !mine ? ` · with ${m.trainer}` : ""}
                  </div>
                </div>
                {mine ? (
                  <Badge tone="ok">Client</Badge>
                ) : (
                  <Button size="sm" variant={m.trainer ? "outline" : "default"} disabled={busy === m.id} onClick={() => add(m)}>
                    {busy === m.id && <Spinner data-icon="inline-start" />}
                    {m.trainer ? "Move here" : "Add"}
                  </Button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
