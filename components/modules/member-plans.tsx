"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarPlus } from "lucide-react";
import { sellPlan } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Badge, Td, Th } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { SimpleSelect } from "./sheet";
import { NoRows, Pager, usePaged } from "./table-kit";
import { dateShort, inr } from "@/lib/format";

import type { SalePlan as PlanOption } from "@/lib/data";
export interface PlanHistoryRow {
  id: string;
  plan: string;
  start: string;
  end: string;
  price: number;
  discount: number;
  amount: number;
  state: "upcoming" | "current" | "ended" | "cancelled";
  payment: "paid" | "due" | "overdue" | "void" | null;
  invoiceNo: string | null;
  note: string | null;
}

const STATE = {
  current: { tone: "ok", label: "Current" },
  upcoming: { tone: "info", label: "Upcoming" },
  ended: { tone: "muted", label: "Ended" },
  cancelled: { tone: "bad", label: "Cancelled" },
} as const;
const PAY = {
  paid: { tone: "ok", label: "Paid" },
  due: { tone: "warn", label: "Due" },
  overdue: { tone: "bad", label: "Overdue" },
  void: { tone: "muted", label: "Void" },
} as const;

export function MemberPlans({ memberId, memberName, rows, plans, nextStart }: { memberId: string; memberName: string; rows: PlanHistoryRow[]; plans: PlanOption[]; nextStart: string | null }) {
  const [open, setOpen] = useState(false);
  const t = usePaged(rows, (r) => `${r.plan} ${r.invoiceNo ?? ""}`);
  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pb-4 md:px-6">
        <p className="text-sm text-muted-foreground">
          {rows.length} plan{rows.length === 1 ? "" : "s"} since joining · {inr(rows.filter((r) => r.state !== "cancelled").reduce((a, r) => a + r.amount, 0))} in total
        </p>
        <Button onClick={() => setOpen(true)}>
          <CalendarPlus data-icon="inline-start" />
          Add plan
        </Button>
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Plan</Th>
              <Th>From</Th>
              <Th>To</Th>
              <Th className="text-right">Price</Th>
              <Th className="text-right">Paid amount</Th>
              <Th>Payment</Th>
              <Th>Status</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id}>
                <Td>
                  <div className="font-medium">{r.plan}</div>
                  {r.invoiceNo && <div className="num text-xs text-muted-foreground">{r.invoiceNo}</div>}
                </Td>
                <Td className="num text-muted-foreground">{dateShort(r.start)}</Td>
                <Td className="num text-muted-foreground">{dateShort(r.end)}</Td>
                <Td className="num text-right text-muted-foreground">
                  {inr(r.price)}
                  {r.discount > 0 && <div className="text-xs">−{inr(r.discount)} {r.note ? r.note.split(" — ")[0] : "off"}</div>}
                </Td>
                <Td className="num text-right font-medium">{inr(r.amount)}</Td>
                <Td>{r.payment ? <Badge tone={PAY[r.payment].tone}>{PAY[r.payment].label}</Badge> : <span className="text-muted-foreground">—</span>}</Td>
                <Td>
                  <Badge tone={STATE[r.state].tone} dot>
                    {STATE[r.state].label}
                  </Badge>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows>No plans yet. Use Add plan to sell the first one.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="plans" onPage={t.setPage} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a plan</DialogTitle>
            <DialogDescription>For {memberName}. Prices come from the Plans page, with any running offer applied.</DialogDescription>
          </DialogHeader>
          {open && <SellForm memberId={memberId} plans={plans} nextStart={nextStart} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SellForm({ memberId, plans, nextStart, onDone }: { memberId: string; plans: PlanOption[]; nextStart: string | null; onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [planId, setPlanId] = useState(plans[0]?.id ?? "");
  const [startDate, setStartDate] = useState("");
  const [discount, setDiscount] = useState("");
  const [paid, setPaid] = useState(true);
  const [method, setMethod] = useState<"UPI" | "Cash" | "Card" | "Bank">("UPI");
  const plan = plans.find((p) => p.id === planId);
  const total = Math.max(0, (plan?.price ?? 0) - (Number(discount) || 0));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await sellPlan({ memberId, planId, startDate: startDate || undefined, discount: Number(discount) || 0, paid, method });
      if (!r.ok) return setError(r.error);
      toast(`${r.plan} added · ${dateShort(r.start)} to ${dateShort(r.end)}`);
      router.refresh();
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <FieldSet>
          <FieldLegend variant="label">Plan</FieldLegend>
          <ToggleGroup type="single" variant="outline" value={planId} onValueChange={(v) => v && setPlanId(v)} className="grid w-full grid-cols-2 gap-2 sm:grid-cols-3" spacing={2}>
            {plans.map((p) => (
              <ToggleGroupItem key={p.id} value={p.id} className="h-auto flex-col items-start gap-0.5 px-3 py-2.5 text-left">
                <span className="text-sm font-medium">{p.name}</span>
                <span className="num text-xs text-muted-foreground">
                  {inr(p.price)} · {p.months} mo
                  {p.offer && <span className="ml-1 line-through">{inr(p.regular)}</span>}
                </span>
                {p.offer && (
                  <Badge tone="brand">
                    {p.offer}
                    {p.offerUntil ? ` · till ${dateShort(p.offerUntil)}` : ""}
                  </Badge>
                )}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FieldSet>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="plan-start">Start date</FieldLabel>
            <Input id="plan-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <FieldDescription>{nextStart ? `Leave empty to start ${dateShort(nextStart)}, after the current plan.` : "Leave empty to start today."}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="plan-discount">Discount</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="plan-discount" type="number" min={0} max={plan?.price} placeholder="0" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </InputGroup>
          </Field>
        </div>
        <Field orientation="horizontal">
          <Checkbox id="plan-paid" checked={paid} onCheckedChange={(v) => setPaid(v === true)} />
          <FieldLabel htmlFor="plan-paid" className="font-normal">
            Paid now · <span className="num font-medium">{inr(total)}</span>
          </FieldLabel>
          {paid && <SimpleSelect aria-label="Payment method" value={method} onValueChange={(v) => setMethod(v as typeof method)} options={["UPI", "Cash", "Card", "Bank"].map((m) => ({ value: m, label: m }))} className="ml-auto w-28" size="sm" />}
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
        <Button type="submit" disabled={pending || !plan}>
          {pending && <Spinner data-icon="inline-start" />}
          Add plan · {inr(total)}
        </Button>
      </DialogFooter>
    </form>
  );
}
