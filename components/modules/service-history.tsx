"use client";

import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { Td, Th } from "@/components/ui/primitives";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";
import { dateShort, inr } from "@/lib/format";

export interface ServiceRow {
  id: string;
  date: string;
  equipment: string;
  vendor: string | null;
  amount: number;
  nextService: string | null;
  notes: string;
}

/** Every completed service, newest first, ten to a page. */
export function ServiceHistory({ rows }: { rows: ServiceRow[] }) {
  const t = usePaged(rows, (r) => `${r.equipment} ${r.vendor ?? ""} ${r.notes}`);
  return (
    <>
      <div className="px-4 pb-4 md:px-6">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search machine, vendor, notes" />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Date</Th>
              <Th>Machine</Th>
              <Th>Vendor</Th>
              <Th>Work done</Th>
              <Th className="text-right">Amount</Th>
              <Th>Next service</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => (
              <TableRow key={r.id}>
                <Td className="num text-muted-foreground">{dateShort(r.date)}</Td>
                <Td className="font-medium">{r.equipment}</Td>
                <Td className="text-muted-foreground">{r.vendor ?? "—"}</Td>
                <Td className="max-w-72 text-muted-foreground">
                  <span className="line-clamp-2">{r.notes || "—"}</span>
                </Td>
                <Td className="num text-right font-medium">{inr(r.amount)}</Td>
                <Td className="num text-muted-foreground">{r.nextService ? dateShort(r.nextService) : "—"}</Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>No services logged yet. Log one from Equipment.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="services" onPage={t.setPage} />
    </>
  );
}
