"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useUpdateEffect } from "react-haiku";
import { Plus, Wrench } from "lucide-react";
import { createEquipment, logService } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Badge, Td, Th } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { SimpleSelect } from "./sheet";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";
import { dateShort } from "@/lib/format";

export interface EqRow {
  id: string;
  tag: string;
  name: string;
  category: string;
  zone: string | null;
  brand: string | null;
  vendorId: string;
  vendor: string | null;
  lastService: string | null;
  nextService: string | null;
  dueInDays: number | null;
}
export interface VendorOption {
  id: string;
  name: string;
}

const CATEGORIES = ["Cardio", "Strength", "Free weights", "Functional", "Facility"] as const;
const NEW_VENDOR = "__new";

/* yyyy-mm-dd in gym-local time, and month arithmetic on it */
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
function plusMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}

export function DueBadge({ days }: { days: number | null }) {
  if (days == null) return <Badge tone="muted">Not set</Badge>;
  if (days < 0) return <Badge tone="bad">Overdue {-days}d</Badge>;
  if (days === 0) return <Badge tone="warn">Due today</Badge>;
  if (days <= 7) return <Badge tone="warn">In {days} day{days > 1 ? "s" : ""}</Badge>;
  return <Badge tone="ok">In {days} days</Badge>;
}

type Filter = "all" | "due" | "overdue";

export function EquipmentBoard({ rows, vendors, serviceFor }: { rows: EqRow[]; vendors: VendorOption[]; serviceFor?: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [servicing, setServicing] = useState<EqRow | null>(() => rows.find((r) => r.id === serviceFor) ?? null);
  const [adding, setAdding] = useState(false);

  const list = useMemo(() => {
    const sorted = [...rows].sort((a, b) => (a.dueInDays ?? 9999) - (b.dueInDays ?? 9999) || a.name.localeCompare(b.name));
    if (filter === "overdue") return sorted.filter((r) => r.dueInDays != null && r.dueInDays < 0);
    if (filter === "due") return sorted.filter((r) => r.dueInDays != null && r.dueInDays <= 7);
    return sorted;
  }, [rows, filter]);
  const t = usePaged(list, (r) => `${r.name} ${r.tag} ${r.category} ${r.zone ?? ""} ${r.brand ?? ""} ${r.vendor ?? ""}`);
  useUpdateEffect(() => t.setPage(1), [filter]);

  const overdue = rows.filter((r) => r.dueInDays != null && r.dueInDays < 0).length;
  const due = rows.filter((r) => r.dueInDays != null && r.dueInDays <= 7).length;

  return (
    <>
      <div className="flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-center md:justify-between md:px-6">
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList>
            <TabsTrigger value="all">All · {rows.length}</TabsTrigger>
            <TabsTrigger value="due">Due this week · {due}</TabsTrigger>
            <TabsTrigger value="overdue">Overdue · {overdue}</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex items-center gap-2">
          <TableSearch value={t.q} onChange={t.setQ} placeholder="Search machine, tag, zone" />
          <Button onClick={() => setAdding(true)}>
            <Plus data-icon="inline-start" />
            Add equipment
          </Button>
        </div>
      </div>

      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Machine</Th>
              <Th>Category</Th>
              <Th>Zone</Th>
              <Th>Last service</Th>
              <Th>Next service</Th>
              <Th>Vendor</Th>
              <Th className="text-right">
                <span className="sr-only">Actions</span>
              </Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id}>
                <Td>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {r.tag}
                    {r.brand ? ` · ${r.brand}` : ""}
                  </div>
                </Td>
                <Td className="text-muted-foreground">{r.category}</Td>
                <Td className="text-muted-foreground">{r.zone ?? "—"}</Td>
                <Td className="num text-muted-foreground">{r.lastService ? dateShort(r.lastService) : "—"}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <span className="num">{r.nextService ? dateShort(r.nextService) : "—"}</span>
                    <DueBadge days={r.dueInDays} />
                  </div>
                </Td>
                <Td className="text-muted-foreground">{r.vendor ?? "—"}</Td>
                <Td className="text-right">
                  <Button size="sm" variant={r.dueInDays != null && r.dueInDays <= 7 ? "default" : "outline"} onClick={() => setServicing(r)}>
                    <Wrench data-icon="inline-start" />
                    Service
                  </Button>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>{filter === "all" ? "No equipment yet — add your first machine." : "Nothing due. Nice."}</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="machines" onPage={t.setPage} />

      <ServiceDialog row={servicing} vendors={vendors} onClose={() => setServicing(null)} />
      <AddEquipmentDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

/* ── Service form ────────────────────────────────────────────────────────── */

function ServiceDialog({ row, vendors, onClose }: { row: EqRow | null; vendors: VendorOption[]; onClose: () => void }) {
  return (
    <Dialog open={!!row} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Log a service</DialogTitle>
          <DialogDescription>{row ? `${row.name} · ${row.tag}` : ""}</DialogDescription>
        </DialogHeader>
        {row && <ServiceForm key={row.id} row={row} vendors={vendors} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function ServiceForm({ row, vendors, onDone }: { row: EqRow; vendors: VendorOption[]; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [servicedOn, setServicedOn] = useState(today);
  const [amount, setAmount] = useState("");
  const [vendorId, setVendorId] = useState(row.vendorId || (vendors[0]?.id ?? NEW_VENDOR));
  const [vendorName, setVendorName] = useState("");
  const [nextOn, setNextOn] = useState(() => plusMonths(today(), 3));
  const [notes, setNotes] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await logService({
        equipmentId: row.id,
        amount: amount === "" ? Number.NaN : Number(amount),
        vendorId: vendorId === NEW_VENDOR ? undefined : vendorId,
        vendorName: vendorId === NEW_VENDOR ? vendorName : undefined,
        servicedOn,
        nextServiceOn: nextOn,
        notes,
      });
      if (!r.ok) return setError(r.error);
      toast(`${r.equipment} serviced · next on ${r.next ? dateShort(r.next) : nextOn}`);
      router.refresh();
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="svc-date">Service date</FieldLabel>
            <Input id="svc-date" type="date" value={servicedOn} max={today()} onChange={(e) => setServicedOn(e.target.value)} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="svc-amount">Service amount</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="svc-amount" type="number" inputMode="decimal" min={0} step="1" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </InputGroup>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="svc-vendor">Service vendor</FieldLabel>
          <SimpleSelect
            id="svc-vendor"
            value={vendorId}
            onValueChange={setVendorId}
            groups={[
              { label: "Vendors", options: vendors.map((v) => ({ value: v.id, label: v.name })) },
              { label: "Other", options: [{ value: NEW_VENDOR, label: "New vendor…" }] },
            ]}
          />
          {vendorId === NEW_VENDOR && <Input aria-label="New vendor name" placeholder="Vendor name" value={vendorName} onChange={(e) => setVendorName(e.target.value)} required autoFocus />}
        </Field>
        <Field>
          <FieldLabel htmlFor="svc-next">Next service date</FieldLabel>
          <Input id="svc-next" type="date" value={nextOn} min={plusMonths(servicedOn, 0)} onChange={(e) => setNextOn(e.target.value)} required />
          <div className="flex flex-wrap gap-1.5">
            {[1, 3, 6, 12].map((m) => {
              const d = plusMonths(servicedOn, m);
              return (
                <Button key={m} type="button" size="xs" variant={nextOn === d ? "secondary" : "outline"} onClick={() => setNextOn(d)}>
                  {m === 12 ? "1 year" : `${m} month${m > 1 ? "s" : ""}`}
                </Button>
              );
            })}
          </div>
          <FieldDescription>You&apos;ll get a reminder in the app when this date is near.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="svc-notes">Notes (optional)</FieldLabel>
          <Textarea id="svc-notes" rows={2} placeholder="What was done" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={400} />
        </Field>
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
          Save service
        </Button>
      </DialogFooter>
    </form>
  );
}

/* ── Add equipment ───────────────────────────────────────────────────────── */

function AddEquipmentDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add equipment</DialogTitle>
          <DialogDescription>A tag is generated from the name.</DialogDescription>
        </DialogHeader>
        {open && <AddForm onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Strength");
  const [zone, setZone] = useState("");
  const [brand, setBrand] = useState("");
  const [purchasedOn, setPurchasedOn] = useState(today);
  const [cost, setCost] = useState("");
  const [nextOn, setNextOn] = useState(() => plusMonths(today(), 3));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await createEquipment({ name, category, zone, brand, purchasedOn, cost: cost === "" ? undefined : Number(cost), nextServiceOn: nextOn });
      if (!r.ok) return setError(r.error);
      toast(`${r.name} added (${r.tag})`);
      router.refresh();
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="eq-name">Name</FieldLabel>
          <Input id="eq-name" placeholder="e.g. Treadmill 7" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="eq-cat">Category</FieldLabel>
            <SimpleSelect id="eq-cat" value={category} onValueChange={(v) => setCategory(v as typeof category)} options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          </Field>
          <Field>
            <FieldLabel htmlFor="eq-zone">Zone (optional)</FieldLabel>
            <Input id="eq-zone" placeholder="Cardio deck" value={zone} onChange={(e) => setZone(e.target.value)} maxLength={30} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="eq-brand">Brand (optional)</FieldLabel>
            <Input id="eq-brand" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
          </Field>
          <Field>
            <FieldLabel htmlFor="eq-cost">Cost (optional)</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="eq-cost" type="number" inputMode="decimal" min={0} value={cost} onChange={(e) => setCost(e.target.value)} />
            </InputGroup>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="eq-bought">Purchase date</FieldLabel>
            <Input id="eq-bought" type="date" value={purchasedOn} max={today()} onChange={(e) => setPurchasedOn(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="eq-next">First service</FieldLabel>
            <Input id="eq-next" type="date" value={nextOn} onChange={(e) => setNextOn(e.target.value)} required />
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
          Add equipment
        </Button>
      </DialogFooter>
    </form>
  );
}
