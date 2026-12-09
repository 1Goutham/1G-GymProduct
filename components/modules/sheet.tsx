"use client";

import { Sheet as UISheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Field as UIField, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";

/** Side panel for create / edit flows (shadcn Sheet). */
export function Sheet({ open, onClose, title, subtitle, children, wide }: { open: boolean; onClose: () => void; title: string; subtitle?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <UISheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className={cn("w-full gap-0 overflow-y-auto", wide ? "sm:max-w-xl" : "sm:max-w-md")}>
        <SheetHeader className="border-b">
          <SheetTitle className="text-lg">{title}</SheetTitle>
          <SheetDescription className={cn(!subtitle && "sr-only")}>{subtitle ?? title}</SheetDescription>
        </SheetHeader>
        <div className="p-4">{children}</div>
      </SheetContent>
    </UISheet>
  );
}

/** Labelled control; the label wraps the control so the two are associated. */
export function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <UIField className={className}>
      <FieldLabel className="w-full flex-col items-stretch gap-2">
        <span>{label}</span>
        {children}
      </FieldLabel>
    </UIField>
  );
}

export type Option = { value: string; label: string };

/** shadcn Select with a flat or grouped option list. */
export function SimpleSelect({ id, value, onValueChange, options, groups, placeholder, className, size, "aria-label": ariaLabel }: { id?: string; value: string; onValueChange: (v: string) => void; options?: Option[]; groups?: { label: string; options: Option[] }[]; placeholder?: string; className?: string; size?: "sm" | "default"; "aria-label"?: string }) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger id={id} size={size} className={cn("w-full", className)} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options && (
          <SelectGroup>
            {options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        )}
        {groups?.map((g) => (
          <SelectGroup key={g.label}>
            <SelectLabel>{g.label}</SelectLabel>
            {g.options.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
