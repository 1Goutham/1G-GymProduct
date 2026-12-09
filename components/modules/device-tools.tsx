"use client";

import { useState, useTransition } from "react";
import { useClipboard } from "react-haiku";
import { Copy, Check, Send } from "lucide-react";
import { testPunch } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { Badge, Td, Th } from "@/components/ui/primitives";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";

export function CopyBlock({ code, label }: { code: string; label?: string }) {
  const { copy, copied } = useClipboard({ timeout: 1400 });
  return (
    <div className="relative">
      {label && <div className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</div>}
      <pre className="overflow-x-auto rounded-lg border bg-[color-mix(in_oklch,var(--muted)_50%,var(--background))] p-4 pr-12 font-mono text-xs leading-relaxed">{code}</pre>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="absolute bottom-2 right-2"
        aria-label="Copy"
        onClick={() => copy(code)}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  );
}

export function TestPunch() {
  const [id, setId] = useState("1042");
  const [dir, setDir] = useState<"auto" | "in" | "out">("auto");
  const [pending, start] = useTransition();
  const [last, setLast] = useState<{ name: string; direction: string; verified: boolean; note: string | null } | null>(null);
  const toast = useToast();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await testPunch(id, dir);
          if (!r.ok) return toast(r.error, "warn");
          setLast(r);
          toast(r.verified ? `${r.name} checked ${r.direction}` : `${r.name}: ${r.note ?? "denied"}`, r.verified ? "ok" : "warn");
        });
      }}
    >
      <div className="flex flex-wrap gap-2">
        <Input className="num w-36" value={id} onChange={(e) => setId(e.target.value)} placeholder="User ID / PIN" aria-label="User ID" />
        <ToggleGroup type="single" variant="outline" value={dir} onValueChange={(v) => v && setDir(v as typeof dir)} aria-label="Direction">
          {(["auto", "in", "out"] as const).map((d) => (
            <ToggleGroupItem key={d} value={d} className="px-3 capitalize">
              {d}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Button type="submit" disabled={pending || !id.trim()}>
          {pending ? <Spinner data-icon="inline-start" /> : <Send data-icon="inline-start" />}
          Send punch
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Members are enrolled as 1001–2240, trainers as 9001–9012. Try an ID on an expired plan to see the gate hold.</p>
      {last && (
        <Alert variant={last.verified ? "default" : "destructive"}>
          <AlertDescription className={last.verified ? "text-success" : undefined}>
            {last.name} — {last.verified ? `checked ${last.direction}` : last.note}
          </AlertDescription>
        </Alert>
      )}
    </form>
  );
}

export interface EventRow {
  id: string;
  time: string;
  name: string;
  personType: string;
  terminal: string;
  method: string;
  verified: boolean;
  direction: "in" | "out";
}

/** Latest punches with search and ten-per-page paging. */
export function EventLogTable({ rows }: { rows: EventRow[] }) {
  const t = usePaged(rows, (e) => `${e.name} ${e.personType} ${e.terminal} ${e.method} ${!e.verified ? "denied" : e.direction}`);
  return (
    <>
      <div className="px-4 pb-4 md:px-6">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search person, terminal, method" />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Time</Th>
              <Th>Person</Th>
              <Th>Terminal</Th>
              <Th>Method</Th>
              <Th className="text-right">Result</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((e) => (
              <TableRow key={e.id}>
                <Td className="num text-muted-foreground">{e.time}</Td>
                <Td>
                  <div className="font-medium">{e.name}</div>
                  <div className="text-xs capitalize text-muted-foreground">{e.personType}</div>
                </Td>
                <Td className="text-muted-foreground">{e.terminal}</Td>
                <Td className="capitalize text-muted-foreground">{e.method}</Td>
                <Td className="text-right">
                  <Badge tone={!e.verified ? "bad" : e.direction === "in" ? "ok" : "muted"}>{!e.verified ? "Denied" : e.direction === "in" ? "In" : "Out"}</Badge>
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No punches yet.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="punches" onPage={t.setPage} />
    </>
  );
}
