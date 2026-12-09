"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Camera, UserPlus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { createMember } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { inr } from "@/lib/format";

export type { SalePlan as PlanOption } from "@/lib/data";
import type { SalePlan as PlanOption } from "@/lib/data";

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const NO_PLAN = "none";
const NO_TRAINER = "none";

/** Register a member at the desk: photo, details, and (optionally) sell and collect a plan. */
export function AddMember({ plans, trainers = [] }: { plans: PlanOption[]; trainers?: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [planId, setPlanId] = useState(plans[0]?.id ?? NO_PLAN);
  const [paid, setPaid] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const router = useRouter();

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const pick = (f: File | undefined) => {
    setErr(null);
    if (!f) return setPreview(null);
    if (!TYPES.includes(f.type)) {
      setErr("Use a JPEG, PNG or WebP photo");
      if (fileRef.current) fileRef.current.value = "";
      return setPreview(null);
    }
    if (f.size > MAX_BYTES) {
      setErr("Photo is over 2 MB — pick a smaller one");
      if (fileRef.current) fileRef.current.value = "";
      return setPreview(null);
    }
    setPreview(URL.createObjectURL(f));
  };
  const clearPhoto = () => {
    if (fileRef.current) fileRef.current.value = "";
    setPreview(null);
  };
  const plan = plans.find((p) => p.id === planId);

  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <UserPlus data-icon="inline-start" />
        Add member
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add a member</DialogTitle>
            <DialogDescription>They get a member number automatically. Add a plan now or later from their page.</DialogDescription>
          </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            if (planId === NO_PLAN) form.delete("planId");
            if (form.get("trainerId") === NO_TRAINER) form.delete("trainerId");
            if (paid) form.set("paid", "on");
            setErr(null);
            start(async () => {
              const r = await createMember(form);
              if (!r.ok) return setErr(r.error);
              toast(`${r.name} added as ${r.code}`);
              setOpen(false);
              clearPhoto();
              router.refresh();
            });
          }}
        >
          <FieldGroup>
            <Field orientation="horizontal">
              <Button type="button" variant="ghost" className="size-20 shrink-0 rounded-full p-0" onClick={() => fileRef.current?.click()} aria-label={preview ? "Change photo" : "Add photo"}>
                <Avatar className="size-20">
                  {preview && <AvatarImage src={preview} alt="" className="object-cover" />}
                  <AvatarFallback>
                    <Camera className="size-6 text-muted-foreground" />
                  </AvatarFallback>
                </Avatar>
              </Button>
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="member-photo">Member photo</FieldLabel>
                <FieldDescription>JPEG, PNG or WebP, up to 2 MB. On a phone or tablet you can take one with the camera.</FieldDescription>
                {preview && (
                  <Button type="button" variant="link" size="sm" className="h-auto w-fit p-0" onClick={clearPhoto}>
                    <X data-icon="inline-start" />
                    Remove photo
                  </Button>
                )}
              </div>
              <input id="member-photo" ref={fileRef} name="photo" type="file" accept={TYPES.join(",")} className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="m-name">Full name</FieldLabel>
                <Input id="m-name" name="name" required maxLength={120} autoComplete="off" />
              </Field>
              <Field>
                <FieldLabel htmlFor="m-phone">Phone</FieldLabel>
                <Input id="m-phone" name="phone" required inputMode="tel" pattern="^\+?[0-9 ()\-]{7,20}$" placeholder="+91 98400 12345" />
              </Field>
              <Field>
                <FieldLabel htmlFor="m-gender">Gender</FieldLabel>
                <Select name="gender" defaultValue="M">
                  <SelectTrigger id="m-gender" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value="M">Male</SelectItem>
                      <SelectItem value="F">Female</SelectItem>
                      <SelectItem value="O">Other</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="m-dob">Date of birth</FieldLabel>
                <Input id="m-dob" name="dob" type="date" />
              </Field>
              <Field>
                <FieldLabel htmlFor="m-trainer">Trainer (optional)</FieldLabel>
                <Select name="trainerId" defaultValue={NO_TRAINER}>
                  <SelectTrigger id="m-trainer" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={NO_TRAINER}>No trainer</SelectItem>
                      {trainers.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="m-email">Email (optional)</FieldLabel>
                <Input id="m-email" name="email" type="email" autoComplete="off" />
              </Field>
            </div>

            <FieldSet className="rounded-xl border bg-[color-mix(in_oklch,var(--muted)_40%,var(--background))] p-4">
              <FieldLegend variant="label">Membership</FieldLegend>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="m-plan">Plan</FieldLabel>
                  <Select name="planId" value={planId} onValueChange={setPlanId}>
                    <SelectTrigger id="m-plan" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {plans.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name} · {inr(p.price)}
                            {p.offer && <span className="text-muted-foreground line-through">{inr(p.regular)}</span>}
                            {p.offer && <span className="text-brand-text">{p.offer}</span>}
                          </SelectItem>
                        ))}
                        <SelectItem value={NO_PLAN}>No plan yet</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field data-disabled={!plan || !paid || undefined}>
                  <FieldLabel htmlFor="m-method">Payment method</FieldLabel>
                  <Select name="method" defaultValue="UPI" disabled={!plan || !paid}>
                    <SelectTrigger id="m-method" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {["UPI", "Cash", "Card", "Bank"].map((m) => (
                          <SelectItem key={m} value={m}>
                            {m}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field orientation="horizontal" data-disabled={!plan || undefined}>
                <Checkbox id="m-paid" checked={paid && !!plan} disabled={!plan} onCheckedChange={(v) => setPaid(v === true)} />
                <FieldLabel htmlFor="m-paid" className="font-normal">
                  Paid now
                </FieldLabel>
              </Field>
              {plan && (
                <FieldDescription>
                  {plan.name} starts today for {plan.months} month{plan.months > 1 ? "s" : ""}. {paid ? `${inr(plan.price)} is recorded as paid.` : "An invoice is raised and shows under dues."}
                </FieldDescription>
              )}
            </FieldSet>

            {err && (
              <Alert variant="destructive">
                <AlertCircle />
                <AlertDescription>{err}</AlertDescription>
              </Alert>
            )}
            <Field orientation="horizontal" className="justify-end">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Spinner data-icon="inline-start" />}
                {pending ? "Saving…" : "Add member"}
              </Button>
            </Field>
          </FieldGroup>
        </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
