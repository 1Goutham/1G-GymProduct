"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus, X } from "lucide-react";
import { createTrainer } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Avatar, Badge, Td, Th } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";
import { PhotoPicker } from "./photo-picker";
import { inr } from "@/lib/format";

export interface TrainerRow {
  id: string;
  name: string;
  role: string;
  years: number;
  phone: string | null;
  specialties: string[];
  clients: number;
  ptRate: number;
  photoUrl: string | null;
}

/** The page-header button and its pop-up form. */
export function AddTrainerButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        Add trainer
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add trainer</DialogTitle>
            <DialogDescription>Only the name is required.</DialogDescription>
          </DialogHeader>
          {open && <AddTrainerForm onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function TrainersTable({ rows }: { rows: TrainerRow[] }) {
  const router = useRouter();
  const t = usePaged(rows, (r) => `${r.name} ${r.role} ${r.phone ?? ""} ${r.specialties.join(" ")}`);
  return (
    <>
      <div className="px-4 pb-4 md:px-6">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search name, phone, specialty" />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Trainer</Th>
              <Th>Phone</Th>
              <Th>Specialties</Th>
              <Th className="text-right">Clients</Th>
              <Th className="text-right">PT rate</Th>
              <Th className="w-10">
                <span className="sr-only">Open</span>
              </Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/trainers/${r.id}`)}>
                <Td>
                  <Link href={`/trainers/${r.id}`} className="flex items-center gap-2.5 outline-none focus-visible:underline" onClick={(e) => e.stopPropagation()}>
                    <Avatar name={r.name} size={32} src={r.photoUrl} />
                    <span className="min-w-0">
                      <span className="block font-medium">{r.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {r.role}
                        {r.years ? ` · ${r.years} yrs` : ""}
                      </span>
                    </span>
                  </Link>
                </Td>
                <Td className="num text-muted-foreground">{r.phone ?? "—"}</Td>
                <Td>
                  <div className="flex max-w-72 flex-wrap gap-1">
                    {r.specialties.slice(0, 3).map((x) => (
                      <Badge key={x}>{x}</Badge>
                    ))}
                    {r.specialties.length > 3 && <Badge>+{r.specialties.length - 3}</Badge>}
                    {r.specialties.length === 0 && <span className="text-muted-foreground">—</span>}
                  </div>
                </Td>
                <Td className="num text-right font-medium">{r.clients}</Td>
                <Td className="num text-right text-muted-foreground">{r.ptRate ? inr(r.ptRate) : "—"}</Td>
                <Td>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No trainers yet — use Add trainer above.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="trainers" onPage={t.setPage} />
    </>
  );
}

function AddTrainerForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [specialty, setSpecialty] = useState("");
  const [specialties, setSpecialties] = useState<string[]>([]);

  const addSpecialty = () => {
    const v = specialty.trim().replace(/,$/, "");
    if (v && !specialties.some((s) => s.toLowerCase() === v.toLowerCase())) setSpecialties([...specialties, v]);
    setSpecialty("");
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    form.delete("specialty-input");
    for (const s of specialty.trim() ? [...specialties, specialty.trim()] : specialties) form.append("specialty", s);
    start(async () => {
      const r = await createTrainer(form);
      if (!r.ok) return setError(r.error);
      if (r.photoError) toast(`${r.name} added, but the photo wasn't saved: ${r.photoError}`, "warn");
      else toast(`${r.name} added`);
      onDone();
      router.push(`/trainers/${r.id}`);
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <PhotoPicker id="tr-photo" label="Trainer photo" />
        <Field>
          <FieldLabel htmlFor="tr-name">Name</FieldLabel>
          <Input id="tr-name" name="name" required autoFocus maxLength={120} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="tr-phone">Phone</FieldLabel>
            <Input id="tr-phone" name="phone" type="tel" inputMode="tel" maxLength={20} />
          </Field>
          <Field>
            <FieldLabel htmlFor="tr-role">Role</FieldLabel>
            <Input id="tr-role" name="role" defaultValue="Trainer" maxLength={60} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="tr-spec">Specialties</FieldLabel>
          <Input
            id="tr-spec"
            name="specialty-input"
            value={specialty}
            placeholder="e.g. Strength, Fat loss"
            onChange={(e) => (e.target.value.endsWith(",") ? (setSpecialty(e.target.value), addSpecialty()) : setSpecialty(e.target.value))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addSpecialty();
              }
            }}
            onBlur={addSpecialty}
          />
          {specialties.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {specialties.map((s) => (
                <Button key={s} type="button" size="xs" variant="secondary" onClick={() => setSpecialties(specialties.filter((x) => x !== s))} aria-label={`Remove ${s}`}>
                  {s}
                  <X data-icon="inline-end" />
                </Button>
              ))}
            </div>
          )}
          <FieldDescription>Press Enter or comma after each one.</FieldDescription>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="tr-years">Experience (years)</FieldLabel>
            <Input id="tr-years" name="years" type="number" min={0} max={60} />
          </Field>
          <Field>
            <FieldLabel htmlFor="tr-rate">PT rate per session</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="tr-rate" name="ptRate" type="number" min={0} />
            </InputGroup>
          </Field>
        </div>
      </FieldGroup>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Spinner data-icon="inline-start" />}
          Add trainer
        </Button>
      </DialogFooter>
    </form>
  );
}
