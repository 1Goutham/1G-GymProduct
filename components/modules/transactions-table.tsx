"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import { Td, Th } from "@/components/ui/primitives";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { dateShort, inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Transaction } from "@/lib/types";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";

/** Money in and out, newest first; search and 10 per page. */
export function TransactionsTable({ rows }: { rows: Transaction[] }) {
  const [kind, setKind] = useState<"all" | "in" | "out">("all");
  const t = usePaged(
    kind === "all" ? rows : rows.filter((r) => r.kind === kind),
    (r) => `${r.label} ${r.category} ${r.method}`,
  );
  return (
    <>
      <div className="flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-center md:justify-between md:px-6">
        <Tabs value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="in">Money in</TabsTrigger>
            <TabsTrigger value="out">Money out</TabsTrigger>
          </TabsList>
        </Tabs>
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search payments" className="md:w-72" />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Details</Th>
              <Th>Type</Th>
              <Th>Paid by</Th>
              <Th>Date</Th>
              <Th className="text-right">Amount</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id}>
                <Td>
                  <div className="flex items-center gap-3">
                    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full", r.kind === "in" ? "bg-ok-soft text-ok" : "bg-muted text-foreground/80")}>
                      {r.kind === "in" ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
                    </span>
                    <span className="truncate font-medium">{r.label}</span>
                  </div>
                </Td>
                <Td className="text-muted-foreground">{r.category}</Td>
                <Td className="text-muted-foreground">{r.method}</Td>
                <Td className="num text-muted-foreground">{dateShort(r.ts)}</Td>
                <Td className={cn("num text-right font-medium", r.kind === "in" && "text-ok")}>
                  {r.kind === "in" ? "+" : "−"}
                  {inr(r.amount)}
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No payments yet.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="payments" onPage={t.setPage} />
    </>
  );
}
