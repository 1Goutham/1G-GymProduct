"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useState, useTransition } from "react";
import { useDebounce, useUpdateEffect } from "react-haiku";
import { Avatar, Badge, Td, Th } from "@/components/ui/primitives";
import { dateShort, inr } from "@/lib/format";
import { NoRows, Pager, TableSearch } from "./table-kit";
import { Table, TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export interface MemberRow {
  id: string;
  code: string;
  name: string;
  phone: string;
  plan: string | null;
  status: "active" | "expiring" | "expired" | "frozen" | "none";
  expires: string | null;
  balanceDue: number;
  trainer: string | null;
  photoUrl: string | null;
}

export interface MembersPage {
  rows: MemberRow[];
  total: number;
  page: number;
  size: number;
}

export const MEMBER_FILTERS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "expiring", label: "Renewals due" },
  { id: "expired", label: "Expired" },
] as const;

const STATUS_TONE = { active: "ok", expiring: "warn", expired: "bad", frozen: "muted", none: "muted" } as const;
const STATUS_LABEL = { active: "Active", expiring: "Renewal due", expired: "Expired", frozen: "Frozen", none: "No plan" } as const;

/** Server-paged: filter, search and page live in the URL, the API does the work. */
export function MembersTable({ data, filter, q: initialQ }: { data: MembersPage; filter: string; q: string }) {
  const { rows: list, total, page, size } = data;
  const [q, setQ] = useState(initialQ);
  const [searching, startSearch] = useTransition();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    return s ? `${pathname}?${s}` : pathname;
  };

  // debounced search → URL (resets to page 1); skipped on the first render
  const debouncedQ = useDebounce(q, 300);
  useUpdateEffect(() => {
    startSearch(() => router.replace(href({ q: debouncedQ.trim() || null, page: null }), { scroll: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  return (
    <div>
      <div className="flex flex-col gap-3 px-4 pb-4 md:flex-row md:items-center md:justify-between md:px-6">
        <Tabs value={filter} onValueChange={(v) => router.push(href({ filter: v === "all" ? null : v, page: null }), { scroll: false })} className="max-w-full overflow-x-auto">
          <TabsList>
            {MEMBER_FILTERS.map((f) => (
              <TabsTrigger key={f.id} value={f.id}>
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <TableSearch value={q} onChange={setQ} placeholder="Search name, phone, ID" busy={searching} />
      </div>
      <div className="border-t">
        <Table>
          <TableHeader>
            <TableRow>
              <Th>Member</Th>
              <Th>Phone</Th>
              <Th>Plan</Th>
              <Th>Trainer</Th>
              <Th>Status</Th>
              <Th>Expires</Th>
              <Th className="text-right">Balance due</Th>
              <Th className="w-10">
                <span className="sr-only">Open</span>
              </Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/members/${r.id}`)}>
                <Td>
                  <Link href={`/members/${r.id}`} className="flex items-center gap-2.5 outline-none focus-visible:underline" onClick={(e) => e.stopPropagation()}>
                    <Avatar name={r.name} size={30} src={r.photoUrl} />
                    <span className="min-w-0">
                      <span className="block font-medium">{r.name}</span>
                      <span className="num block text-xs text-muted-foreground">{r.code}</span>
                    </span>
                  </Link>
                </Td>
                <Td className="num text-muted-foreground">{r.phone}</Td>
                <Td className="text-muted-foreground">{r.plan ?? "—"}</Td>
                <Td className="text-muted-foreground">{r.trainer ?? "—"}</Td>
                <Td>
                  <Badge tone={STATUS_TONE[r.status]} dot>
                    {STATUS_LABEL[r.status]}
                  </Badge>
                </Td>
                <Td className="num text-muted-foreground">{r.expires ? dateShort(r.expires) : "—"}</Td>
                <Td className={r.balanceDue > 0 ? "num text-right font-medium text-warning" : "num text-right text-muted-foreground"}>{r.balanceDue > 0 ? inr(r.balanceDue) : "—"}</Td>
                <Td>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </Td>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {list.length === 0 && <NoRows q={initialQ}>No members here yet.</NoRows>}
      </div>
      <Pager page={page} pages={Math.max(1, Math.ceil(total / size))} total={total} size={size} shown={list.length} noun="members" hrefFor={(p) => href({ page: p > 1 ? String(p) : null })} />
    </div>
  );
}
