"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Send, Check } from "lucide-react";
import { Avatar, Badge, Td, Th } from "@/components/ui/primitives";
import { markInvoicePaid, sendReminders } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { daysUntil, inr } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { NoRows, Pager, TableSearch, usePaged } from "./table-kit";

export interface DueRow {
  id: string;
  no: string;
  member: string;
  phone: string;
  description: string;
  amount: number;
  due: string;
  status: "due" | "overdue";
}

export function DuesTable({ rows, now, total }: { rows: DueRow[]; now: number; total?: number }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const t = usePaged(rows, (r) => `${r.member} ${r.phone} ${r.no} ${r.description}`);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-4 md:px-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">Dues & collections</h2>
          <p className="text-sm text-muted-foreground">{(total ?? rows.length).toLocaleString("en-IN")} unpaid invoices{total && total > rows.length ? ` (oldest ${rows.length} shown)` : ""} · {inr(rows.reduce((a, r) => a + r.amount, 0))}</p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
        <TableSearch value={t.q} onChange={t.setQ} placeholder="Search member, phone, invoice" />
        <Button
          size="sm"
          disabled={pending || rows.length === 0}
          onClick={() =>
            start(async () => {
              const r = await sendReminders(rows.map((x) => x.id));
              if (!r.ok) return toast(r.error, "warn");
              toast(`WhatsApp reminders queued for ${r.n} invoices`);
              router.refresh();
            })
          }
        >
          <Send data-icon="inline-start" />
          Remind all
        </Button>
        </div>
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Member</Th>
              <Th>Invoice</Th>
              <Th>Status</Th>
              <Th className="text-right">Amount</Th>
              <Th className="text-right">Action</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {t.rows.map((r) => {
              const d = daysUntil(r.due, now);
              return (
                <TableRow key={r.id}>
                  <Td>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={r.member} size={28} />
                      <div>
                        <div className="font-medium">{r.member}</div>
                        <div className="text-xs text-muted-foreground">{r.phone}</div>
                      </div>
                    </div>
                  </Td>
                  <Td>
                    <div className="text-foreground/80">{r.description}</div>
                    <div className="num text-xs text-muted-foreground">{r.no}</div>
                  </Td>
                  <Td>
                    <Badge tone={r.status === "overdue" ? "bad" : "warn"} dot>
                      {r.status === "overdue" ? `${-d}d overdue` : d === 0 ? "Due today" : `Due in ${d}d`}
                    </Badge>
                  </Td>
                  <Td className="num text-right font-medium">{inr(r.amount)}</Td>
                  <Td className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      onClick={() =>
                        start(async () => {
                          const res = await markInvoicePaid(r.id);
                          if (!res.ok) return toast(res.error, "warn");
                          toast(`${r.no} marked paid`);
                          router.refresh();
                        })
                      }
                    >
                      <Check data-icon="inline-start" />
                      Paid
                    </Button>
                  </Td>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        {t.total === 0 && <NoRows q={t.q}>All dues collected. Nice.</NoRows>}
      </div>
      <Pager page={t.page} pages={t.pages} total={t.total} shown={t.rows.length} noun="invoices" onPage={t.setPage} />
    </>
  );
}
