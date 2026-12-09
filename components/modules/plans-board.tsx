"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BadgePercent, Pencil, Plus } from "lucide-react";
import { savePlan, setPlanOnSale } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Badge, Td, Th } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";
import { dateShort, inr } from "@/lib/format";

export interface PlanRow {
  id: string;
  name: string;
  months: number;
  price: number;
  isActive: boolean;
  offerPrice: number | null;
  offerLabel: string | null;
  offerUntil: string | null;
  offerActive: boolean;
  members: number;
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const duration = (m: number) => (m === 12 ? "1 year" : m % 12 === 0 ? `${m / 12} years` : `${m} month${m > 1 ? "s" : ""}`);

/** "Add plan" in the page header. */
export function AddPlanButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        Add plan
      </Button>
      <PlanDialog plan={null} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function PlansBoard({ rows }: { rows: PlanRow[] }) {
  const toast = useToast();
  const router = useRouter();
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, start] = useTransition();
  const t = usePaged(rows, (r) => `${r.name} ${r.offerLabel ?? ""}`);

  const toggle = (r: PlanRow, on: boolean) => {
    setBusy(r.id);
    start(async () => {
      const res = await setPlanOnSale(r.id, on);
      setBusy(null);
      if (!res.ok) return toast(res.error, "warn");
      toast(on ? `${res.name} is on sale` : `${res.name} taken off sale — existing members keep it`);
      router.refresh();
    });
  };

  return (
    <>
      <div className="px-4 pb-4 md:px-6">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search plans or offers" />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Plan</Th>
              <Th className="text-right">Regular price</Th>
              <Th>Offer</Th>
              <Th className="text-right">Price today</Th>
              <Th className="text-right">Members on it</Th>
              <Th>On sale</Th>
              <Th className="text-right">
                <span className="sr-only">Actions</span>
              </Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id} className={r.isActive ? undefined : "text-muted-foreground"}>
                <Td>
                  <div className="font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{duration(r.months)}</div>
                </Td>
                <Td className={r.offerActive ? "num text-right text-muted-foreground line-through" : "num text-right"}>{inr(r.price)}</Td>
                <Td>
                  {r.offerPrice != null ? (
                    <div className="flex flex-col gap-0.5">
                      <Badge tone={r.offerActive ? "brand" : "muted"}>
                        <BadgePercent className="size-3" />
                        {r.offerLabel || "Offer"} · {inr(r.offerPrice)}
                      </Badge>
                      <span className="text-xs text-muted-foreground">{r.offerActive ? (r.offerUntil ? `until ${dateShort(r.offerUntil)}` : "until you end it") : `ended ${r.offerUntil ? dateShort(r.offerUntil) : ""}`}</span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </Td>
                <Td className="num text-right font-medium">{inr(r.offerActive && r.offerPrice != null ? r.offerPrice : r.price)}</Td>
                <Td className="num text-right">{r.members.toLocaleString("en-IN")}</Td>
                <Td>
                  <Switch checked={r.isActive} disabled={busy === r.id} onCheckedChange={(v) => toggle(r, v)} aria-label={`${r.name} on sale`} />
                </Td>
                <Td className="text-right">
                  <Button variant="outline" size="sm" onClick={() => setEditing(r)}>
                    <Pencil data-icon="inline-start" />
                    Edit
                  </Button>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No plans yet — use Add plan above.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="plans" onPage={t.setPage} />
      <PlanDialog plan={editing} open={!!editing} onClose={() => setEditing(null)} />
    </>
  );
}

function PlanDialog({ plan, open, onClose }: { plan: PlanRow | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{plan ? `Edit ${plan.name}` : "Add plan"}</DialogTitle>
          <DialogDescription>Changes apply to new sales. Members keep the price they paid.</DialogDescription>
        </DialogHeader>
        {open && <PlanForm key={plan?.id ?? "new"} plan={plan} onDone={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function PlanForm({ plan, onDone }: { plan: PlanRow | null; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(plan?.name ?? "");
  const [months, setMonths] = useState(String(plan?.months ?? 1));
  const [price, setPrice] = useState(plan ? String(plan.price) : "");
  const [onSale, setOnSale] = useState(plan?.isActive ?? true);
  const [offerOn, setOfferOn] = useState(!!plan?.offerActive);
  const [offerPrice, setOfferPrice] = useState(plan?.offerActive && plan.offerPrice != null ? String(plan.offerPrice) : "");
  const [offerLabel, setOfferLabel] = useState(plan?.offerActive ? (plan.offerLabel ?? "") : "");
  const [offerUntil, setOfferUntil] = useState(plan?.offerActive ? (plan.offerUntil ?? "") : "");
  const saving = Number(price) - Number(offerPrice);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await savePlan({
        id: plan?.id,
        name,
        durationMonths: Number(months),
        price: Number(price),
        isActive: onSale,
        offer: offerOn ? { price: Number(offerPrice), label: offerLabel || undefined, until: offerUntil || undefined } : null,
      });
      if (!r.ok) return setError(r.error);
      toast(plan ? `${r.name} updated` : `${r.name} added`);
      router.refresh();
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="pl-name">Plan name</FieldLabel>
          <Input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quarterly" required maxLength={80} autoFocus={!plan} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="pl-months">Duration (months)</FieldLabel>
            <Input id="pl-months" type="number" min={1} max={36} value={months} onChange={(e) => setMonths(e.target.value)} required />
          </Field>
          <Field>
            <FieldLabel htmlFor="pl-price">Regular price</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="pl-price" type="number" min={1} value={price} onChange={(e) => setPrice(e.target.value)} required />
            </InputGroup>
          </Field>
        </div>

        <FieldSet className="rounded-xl border p-4">
          <Field orientation="horizontal">
            <FieldLegend variant="label" className="mb-0 flex-1">
              Run an offer
            </FieldLegend>
            <Switch checked={offerOn} onCheckedChange={setOfferOn} aria-label="Run an offer" />
          </Field>
          {offerOn && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="pl-offer">Offer price</FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>
                      <InputGroupText>₹</InputGroupText>
                    </InputGroupAddon>
                    <InputGroupInput id="pl-offer" type="number" min={1} value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} required />
                  </InputGroup>
                </Field>
                <Field>
                  <FieldLabel htmlFor="pl-until">Ends on</FieldLabel>
                  <Input id="pl-until" type="date" min={today()} value={offerUntil} onChange={(e) => setOfferUntil(e.target.value)} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="pl-label">Offer name</FieldLabel>
                <Input id="pl-label" value={offerLabel} onChange={(e) => setOfferLabel(e.target.value)} placeholder="e.g. New Year offer" maxLength={60} />
                <FieldDescription>
                  {offerPrice && saving > 0 ? `Members save ${inr(saving)}. ` : ""}
                  {offerUntil ? "The regular price returns the day after it ends." : "Leave the end date empty to run it until you switch it off."}
                </FieldDescription>
              </Field>
            </>
          )}
        </FieldSet>

        {plan && (
          <Field orientation="horizontal">
            <FieldLabel htmlFor="pl-sale" className="flex-1 font-normal">
              On sale
              <span className="block text-xs text-muted-foreground">Turn off to stop selling it. Members already on it aren&apos;t affected.</span>
            </FieldLabel>
            <Switch id="pl-sale" checked={onSale} onCheckedChange={setOnSale} />
          </Field>
        )}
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
          {plan ? "Save changes" : "Add plan"}
        </Button>
      </DialogFooter>
    </form>
  );
}
