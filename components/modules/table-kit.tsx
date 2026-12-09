"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useDebounce, useUpdateEffect } from "react-haiku";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem } from "@/components/ui/pagination";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

/** Every table in the app shows ten rows a page. */
export const PAGE_SIZE = 10;

/** Client-side search + paging for a list already in memory. */
export function usePaged<T>(rows: T[], text: (r: T) => string, size = PAGE_SIZE) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const dq = useDebounce(q, 200);
  useUpdateEffect(() => setPage(1), [dq]);
  const filtered = useMemo(() => {
    const s = dq.trim().toLowerCase();
    return s ? rows.filter((r) => text(r).toLowerCase().includes(s)) : rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, dq]);
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  const cur = Math.min(page, pages);
  return {
    q,
    setQ,
    page: cur,
    setPage,
    pages,
    total: filtered.length,
    size,
    rows: filtered.slice((cur - 1) * size, cur * size),
  };
}

export function TableSearch({ value, onChange, placeholder = "Search", busy, className }: { value: string; onChange: (v: string) => void; placeholder?: string; busy?: boolean; className?: string }) {
  return (
    <InputGroup className={cn("w-full sm:w-64", className)}>
      <InputGroupInput value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} aria-busy={busy} />
      <InputGroupAddon>{busy ? <Spinner /> : <Search />}</InputGroupAddon>
    </InputGroup>
  );
}

function windowed(page: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out: (number | "…")[] = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pages - 1, page + 1);
  if (from > 2) out.push("…");
  for (let i = from; i <= to; i++) out.push(i);
  if (to < pages - 1) out.push("…");
  out.push(pages);
  return out;
}

/** Numbered pager. Give `hrefFor` for URL paging (server data) or `onPage` for client paging. */
export function Pager({ page, pages, total, size = PAGE_SIZE, shown, noun = "rows", onPage, hrefFor, className }: { page: number; pages: number; total: number; size?: number; shown: number; noun?: string; onPage?: (p: number) => void; hrefFor?: (p: number) => string; className?: string }) {
  const first = total ? (page - 1) * size + 1 : 0;
  const PageBtn = ({ p, children, label, active, disabled }: { p: number; children: React.ReactNode; label?: string; active?: boolean; disabled?: boolean }) =>
    hrefFor && !disabled ? (
      <Button variant={active ? "outline" : "ghost"} size={label ? "sm" : "icon-sm"} asChild>
        <Link href={hrefFor(p)} scroll={false} aria-label={label} aria-current={active ? "page" : undefined}>
          {children}
        </Link>
      </Button>
    ) : (
      <Button variant={active ? "outline" : "ghost"} size={label ? "sm" : "icon-sm"} disabled={disabled} aria-label={label} aria-current={active ? "page" : undefined} onClick={() => onPage?.(p)}>
        {children}
      </Button>
    );
  return (
    <div className={cn("flex flex-col items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground sm:flex-row md:px-6", className)}>
      <span className="num">{total ? `${first.toLocaleString("en-IN")}–${(first + shown - 1).toLocaleString("en-IN")} of ${total.toLocaleString("en-IN")} ${noun}` : `No ${noun}`}</span>
      {pages > 1 && (
        <Pagination className="mx-0 w-auto">
          <PaginationContent>
            <PaginationItem>
              <PageBtn p={page - 1} label="Previous page" disabled={page <= 1}>
                <ChevronLeft data-icon="inline-start" />
                Prev
              </PageBtn>
            </PaginationItem>
            {windowed(page, pages).map((p, i) => (
              <PaginationItem key={`${p}-${i}`} className="hidden sm:list-item">
                {p === "…" ? (
                  <PaginationEllipsis />
                ) : (
                  <PageBtn p={p} active={p === page}>
                    <span className="num">{p}</span>
                  </PageBtn>
                )}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PageBtn p={page + 1} label="Next page" disabled={page >= pages}>
                Next
                <ChevronRight data-icon="inline-end" />
              </PageBtn>
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}

/** Row shown when a search or filter leaves nothing. */
export function NoRows({ q, children }: { q?: string; children: React.ReactNode }) {
  return <div className="border-t py-10 text-center text-sm text-muted-foreground">{q?.trim() ? `Nothing matches “${q.trim()}”.` : children}</div>;
}
