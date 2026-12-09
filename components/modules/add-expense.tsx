"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { addExpense } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SimpleSelect } from "./sheet";
import { inr } from "@/lib/format";

const TYPES = [
  { id: "rent", label: "Rent", hint: "e.g. December rent" },
  { id: "payroll", label: "Salaries", hint: "e.g. Trainer salaries — November" },
  { id: "utilities", label: "Electricity & water", hint: "e.g. EB bill" },
  { id: "marketing", label: "Marketing", hint: "e.g. Instagram ads, flyers" },
  { id: "procurement", label: "Purchases", hint: "e.g. Cleaning supplies, towels" },
  { id: "other_expense", label: "Other", hint: "e.g. Plumber, internet" },
] as const;
type ExpenseType = (typeof TYPES)[number]["id"];

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export function AddExpenseButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus data-icon="inline-start" />
        Add expense
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add an expense</DialogTitle>
            <DialogDescription>Anything paid out other than an equipment service — those are added from Equipment.</DialogDescription>
          </DialogHeader>
          {open && <ExpenseForm onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function ExpenseForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<ExpenseType>("rent");
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"UPI" | "Cash" | "Card" | "Bank">("Cash");
  const [date, setDate] = useState(today());
  const t = TYPES.find((x) => x.id === type)!;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await addExpense({ category: type, label: label.trim() || t.label, amount: Number(amount), method, date });
      if (!r.ok) return setError(r.error);
      toast(`${t.label} · ${inr(r.amount)} added`);
      router.refresh();
      onDone();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <FieldGroup>
        <FieldSet>
          <FieldLegend variant="label">Type</FieldLegend>
          <ToggleGroup type="single" variant="outline" size="sm" value={type} onValueChange={(v) => v && setType(v as ExpenseType)} className="flex-wrap justify-start">
            {TYPES.map((x) => (
              <ToggleGroupItem key={x.id} value={x.id}>
                {x.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </FieldSet>
        <Field>
          <FieldLabel htmlFor="ex-label">What was it for</FieldLabel>
          <Input id="ex-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t.hint} maxLength={200} />
          <FieldDescription>Leave empty to just call it “{t.label}”.</FieldDescription>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field>
            <FieldLabel htmlFor="ex-amount">Amount</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>₹</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput id="ex-amount" type="number" min={1} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus />
            </InputGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="ex-date">Paid on</FieldLabel>
            <Input id="ex-date" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="ex-method">Paid by</FieldLabel>
          <SimpleSelect id="ex-method" value={method} onValueChange={(v) => setMethod(v as typeof method)} options={["Cash", "UPI", "Bank", "Card"].map((m) => ({ value: m, label: m === "Bank" ? "Bank transfer" : m }))} className="w-full" />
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
          Add expense{Number(amount) > 0 ? ` · ${inr(Number(amount))}` : ""}
        </Button>
      </DialogFooter>
    </form>
  );
}
