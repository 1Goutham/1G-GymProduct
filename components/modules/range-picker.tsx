"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export const RANGES = [
  { id: "1m", label: "1 month" },
  { id: "3m", label: "3 months" },
  { id: "6m", label: "6 months" },
  { id: "12m", label: "12 months" },
  { id: "custom", label: "Custom" },
] as const;

/** 1 / 3 / 6 / 12 months or a custom from–to. Lives in the URL so a view can be shared or bookmarked. */
export function RangePicker({ range, start, end, today }: { range: string; start: string; end: string; today: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startNav] = useTransition();
  const [custom, setCustom] = useState(range === "custom");
  const [from, setFrom] = useState(start);
  const [to, setTo] = useState(end);
  const go = (q: string) => startNav(() => router.push(`${pathname}?${q}`, { scroll: false }));

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={custom ? "custom" : range}
        onValueChange={(v) => {
          if (!v) return;
          if (v === "custom") return setCustom(true);
          setCustom(false);
          go(v === "1m" ? "" : `range=${v}`);
        }}
        className="flex-wrap justify-start">
        {RANGES.map((r) => (
          <ToggleGroupItem key={r.id} value={r.id}>
            {r.id === "custom" && <CalendarRange />}
            {r.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {custom && (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) go(`range=custom&from=${from}&to=${to}`);
          }}>
          <Input type="date" aria-label="From" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} className="h-8 w-40" required />
          <span className="text-sm text-muted-foreground">to</span>
          <Input type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="h-8 w-40" required />
          <Button type="submit" size="sm" disabled={pending || !from || !to || from > to}>
            {pending && <Spinner data-icon="inline-start" />}
            Show
          </Button>
        </form>
      )}
      {pending && !custom && <Spinner className="text-muted-foreground" />}
    </div>
  );
}
