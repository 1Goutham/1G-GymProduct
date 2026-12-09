"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Command as CommandPrimitive } from "cmdk";
import { ArrowRight, Dumbbell, Receipt, Search, Tags } from "lucide-react";
import { useDebounce } from "react-haiku";
import { globalSearch, type SearchResults } from "@/app/actions";
import { Avatar, Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { useIsMobile } from "@/hooks/use-mobile";
import { dateShort, inr } from "@/lib/format";
import { NAV } from "./nav";

const ACTIONS = [
  { label: "Add a member", href: "/members", hint: "Members" },
  { label: "Renewals due", href: "/members?filter=expiring", hint: "Members" },
  { label: "Log an equipment service", href: "/equipment", hint: "Equipment" },
  { label: "Add an expense", href: "/finance", hint: "Finance" },
  { label: "Collect overdue dues", href: "/finance#dues", hint: "Finance" },
  { label: "Change a price or run an offer", href: "/plans", hint: "Plans" },
  { label: "Unread notifications", href: "/notifications", hint: "Notifications" },
];

const STATUS = { active: ["ok", "Active"], expiring: ["warn", "Renewal due"], expired: ["bad", "Expired"], frozen: ["muted", "Frozen"], none: ["muted", "No plan"] } as const;
const INVOICE = { paid: ["ok", "Paid"], due: ["warn", "Due"], open: ["warn", "Due"], overdue: ["bad", "Overdue"], void: ["muted", "Void"] } as Record<string, readonly ["ok" | "warn" | "bad" | "muted", string]>;

/** Debounced global search; stale answers are dropped. */
function useGlobalSearch(q: string) {
  const term = useDebounce(q.trim(), 200);
  const [data, setData] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    if (term.length < 2) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    globalSearch(term).then((r) => {
      if (n !== seq.current) return;
      setLoading(false);
      setData(r.ok ? r : null);
    });
  }, [term]);
  const settling = q.trim() !== term; // typing faster than the debounce
  return { data: data && data.q === term ? data : null, loading: loading || (settling && q.trim().length >= 2) };
}

/** Grouped results; shared by the topbar dropdown and the phone dialog. */
function Results({ q, data, loading, go }: { q: string; data: SearchResults | null; loading: boolean; go: (href: string) => void }) {
  const t = q.trim().toLowerCase();
  const pages = NAV.filter((n) => !t || n.label.toLowerCase().includes(t) || n.group.toLowerCase().includes(t));
  const actions = ACTIONS.filter((a) => !t || `${a.label} ${a.hint}`.toLowerCase().includes(t));
  const hits = data ? data.members.length + data.trainers.length + data.equipment.length + data.plans.length + data.invoices.length : 0;

  return (
    <>
      {loading && !data && (
        <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
          <Spinner /> Searching…
        </div>
      )}
      {!loading && t.length >= 2 && hits === 0 && pages.length === 0 && actions.length === 0 && <CommandEmpty>No results for “{q.trim()}”.</CommandEmpty>}
      {t.length === 1 && <div className="px-3 py-2 text-xs text-muted-foreground">Type one more letter to search members, trainers, equipment and invoices.</div>}

      {data && data.members.length > 0 && (
        <CommandGroup heading="Members">
          {data.members.map((m) => (
            <CommandItem key={`m${m.id}`} value={`m${m.id}`} onSelect={() => go(`/members/${m.id}`)}>
              <Avatar name={m.name} size={24} src={m.photoUrl} />
              <span className="min-w-0 flex-1 truncate">
                {m.name} <span className="text-muted-foreground">· {m.code} · {m.phone}</span>
              </span>
              <Badge tone={STATUS[m.status][0]}>{STATUS[m.status][1]}</Badge>
            </CommandItem>
          ))}
          {data.members.length >= 5 && (
            <CommandItem value="m-all" onSelect={() => go(`/members?q=${encodeURIComponent(data.q)}`)}>
              <ArrowRight />
              See all members matching “{data.q}”
            </CommandItem>
          )}
        </CommandGroup>
      )}
      {data && data.trainers.length > 0 && (
        <CommandGroup heading="Trainers">
          {data.trainers.map((tr) => (
            <CommandItem key={`t${tr.id}`} value={`t${tr.id}`} onSelect={() => go(`/trainers/${tr.id}`)}>
              <Avatar name={tr.name} size={24} src={tr.photoUrl} />
              <span className="min-w-0 flex-1 truncate">
                {tr.name} <span className="text-muted-foreground">· {tr.role}</span>
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {data && data.equipment.length > 0 && (
        <CommandGroup heading="Equipment">
          {data.equipment.map((e) => (
            <CommandItem key={`e${e.id}`} value={`e${e.id}`} onSelect={() => go(`/equipment?service=${e.id}`)}>
              <Dumbbell />
              <span className="min-w-0 flex-1 truncate">
                {e.name} <span className="text-muted-foreground">· {e.tag}{e.zone ? ` · ${e.zone}` : ""}</span>
              </span>
              {e.nextService && <CommandShortcut>service {dateShort(e.nextService)}</CommandShortcut>}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {data && data.plans.length > 0 && (
        <CommandGroup heading="Plans">
          {data.plans.map((p) => (
            <CommandItem key={`p${p.id}`} value={`p${p.id}`} onSelect={() => go("/plans")}>
              <Tags />
              <span className="min-w-0 flex-1 truncate">
                {p.name} <span className="text-muted-foreground">· {p.months} mo · {inr(p.price)}</span>
              </span>
              {!p.isActive && <Badge tone="muted">Off sale</Badge>}
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {data && data.invoices.length > 0 && (
        <CommandGroup heading="Invoices">
          {data.invoices.map((i) => {
            const s = INVOICE[i.status] ?? INVOICE.due;
            return (
              <CommandItem key={`i${i.id}`} value={`i${i.id}`} onSelect={() => go(`/members/${i.memberId}`)}>
                <Receipt />
                <span className="min-w-0 flex-1 truncate">
                  {i.invoiceNo} <span className="text-muted-foreground">· {i.member} · {inr(i.amount)}</span>
                </span>
                <Badge tone={s[0]}>{s[1]}</Badge>
              </CommandItem>
            );
          })}
        </CommandGroup>
      )}

      {hits > 0 && (pages.length > 0 || actions.length > 0) && <CommandSeparator />}
      {pages.length > 0 && (
        <CommandGroup heading="Pages">
          {pages.map((n) => (
            <CommandItem key={n.href} value={`go ${n.href}`} onSelect={() => go(n.href)}>
              <n.icon />
              {n.label}
              <CommandShortcut>{n.group}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
      {actions.length > 0 && (
        <CommandGroup heading="Actions">
          {actions.map((a) => (
            <CommandItem key={a.label} value={`do ${a.label}`} onSelect={() => go(a.href)}>
              <ArrowRight />
              {a.label}
              <CommandShortcut>{a.hint}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
      )}
    </>
  );
}

/**
 * The topbar's global search. On wider screens it's a real search field with a
 * results dropdown; on phones it's an icon that opens the same search full-screen.
 * ⌘K / Ctrl+K focuses it from anywhere.
 */
export function GlobalSearch() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { data, loading } = useGlobalSearch(q);

  const go = (href: string) => {
    setOpen(false);
    setQ("");
    inputRef.current?.blur();
    router.push(href);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (isMobile) setOpen((o) => !o);
        else {
          inputRef.current?.focus();
          setOpen(true);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobile]);

  if (isMobile) {
    return (
      <>
        <Button variant="outline" size="icon-sm" onClick={() => setOpen(true)} aria-label="Search">
          <Search />
        </Button>
        <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Search members, trainers, equipment, plans and invoices">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Search members, trainers, equipment…" value={q} onValueChange={setQ} />
            <CommandList className="max-h-[60vh]">
              <Results q={q} data={data} loading={loading} go={go} />
            </CommandList>
          </Command>
        </CommandDialog>
      </>
    );
  }

  return (
    <Command shouldFilter={false} loop className="relative w-64 overflow-visible bg-transparent p-0 lg:w-96" onKeyDown={(e) => e.key === "Escape" && (setOpen(false), inputRef.current?.blur())}>
      <div className="flex h-8 items-center gap-2 rounded-lg border bg-background px-2.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <CommandPrimitive.Input
          ref={inputRef}
          value={q}
          onValueChange={(v) => {
            setQ(v);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder="Search members, trainers, equipment…"
          aria-label="Search everything"
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground"
        />
        {loading ? <Spinner className="size-3.5 text-muted-foreground" /> : !q && <Kbd>⌘K</Kbd>}
      </div>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-1.5 w-[min(32rem,calc(100vw-2rem))] overflow-hidden rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg" onMouseDown={(e) => e.preventDefault()}>
          <CommandList className="max-h-[min(28rem,70vh)]">
            <Results q={q} data={data} loading={loading} go={go} />
          </CommandList>
        </div>
      )}
    </Command>
  );
}
