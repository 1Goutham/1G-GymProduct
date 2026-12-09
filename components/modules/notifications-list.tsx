"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { useDebounce, useUpdateEffect } from "react-haiku";
import { CheckCheck, ChevronRight } from "lucide-react";
import { readAllNotifications } from "@/app/actions";
import { useToast } from "@/components/shell/shell";
import { NOTE_KIND, useOpenNote, type Note } from "@/components/shell/notifications";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Spinner } from "@/components/ui/spinner";
import { ago } from "@/lib/format";
import { cn } from "@/lib/utils";
import { NoRows, Pager, TableSearch } from "./table-kit";

/** Server-paged like the members table: status, kind, search and page live in the URL. */
export function NotificationsList({ notes, total, page, size, status, kind, q: initialQ, unread }: { notes: Note[]; total: number; page: number; size: number; status: string; kind: string; q: string; unread: number }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const open = useOpenNote();
  const [q, setQ] = useState(initialQ);
  const [searching, startSearch] = useTransition();
  const [marking, startMark] = useTransition();

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    const s = p.toString();
    return s ? `${pathname}?${s}` : pathname;
  };
  const debouncedQ = useDebounce(q, 300);
  useUpdateEffect(() => {
    startSearch(() => router.replace(href({ q: debouncedQ.trim() || null, page: null }), { scroll: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQ]);

  const markAll = () =>
    startMark(async () => {
      const r = await readAllNotifications();
      if (!r.ok) return toast(r.error, "warn");
      toast(r.marked ? `${r.marked} marked as read` : "Nothing unread");
      router.refresh();
    });

  return (
    <div>
      <div className="flex flex-col gap-3 px-4 pb-4 md:px-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <Tabs value={status} onValueChange={(v) => router.push(href({ status: v === "unread" ? null : v, page: null }), { scroll: false })}>
            <TabsList>
              <TabsTrigger value="unread">Unread{unread ? ` · ${unread}` : ""}</TabsTrigger>
              <TabsTrigger value="read">Read</TabsTrigger>
              <TabsTrigger value="all">All</TabsTrigger>
            </TabsList>
          </Tabs>
          <div className="flex items-center gap-2">
            <TableSearch value={q} onChange={setQ} placeholder="Search notifications" busy={searching} className="md:w-72" />
            <Button variant="outline" onClick={markAll} disabled={marking || unread === 0}>
              {marking ? <Spinner data-icon="inline-start" /> : <CheckCheck data-icon="inline-start" />}
              Mark all read
            </Button>
          </div>
        </div>
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => router.push(href({ kind: v && v !== "all" ? v : null, page: null }), { scroll: false })} className="flex-wrap justify-start">
          <ToggleGroupItem value="all">Everything</ToggleGroupItem>
          {Object.entries(NOTE_KIND).map(([k, K]) => (
            <ToggleGroupItem key={k} value={k}>
              <K.icon />
              {K.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <ul className="border-t">
        {notes.map((n) => {
          const K = NOTE_KIND[n.kind];
          return (
            <li key={n.id} className="border-b last:border-b-0">
              <button type="button" onClick={() => open(n, () => router.refresh())} className={cn("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted md:px-6", n.read && "text-muted-foreground")}>
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", n.read ? "bg-muted" : "bg-primary text-primary-foreground")}>
                  <K.icon className="size-4" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className={cn("truncate text-sm", !n.read && "font-medium text-foreground")}>{n.title}</span>
                  {n.body && <span className="truncate text-xs text-muted-foreground">{n.body}</span>}
                </span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                  {K.label} · {ago(n.createdAt)}
                </span>
                {!n.read && <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          );
        })}
      </ul>
      {total === 0 && <NoRows q={q}>{status === "unread" ? "You're all caught up — nothing new." : "No notifications here."}</NoRows>}
      <Pager page={page} pages={Math.max(1, Math.ceil(total / size))} total={total} size={size} shown={notes.length} noun="notifications" hrefFor={(p) => href({ page: p > 1 ? String(p) : null })} />
    </div>
  );
}
