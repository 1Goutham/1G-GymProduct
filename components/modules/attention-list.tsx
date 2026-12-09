"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { NOTE_KIND, useOpenNote, type Note } from "@/components/shell/notifications";
import { ago } from "@/lib/format";

/** Unread notifications on the dashboard; opening one marks it read, like the bell. */
export function AttentionList({ notes }: { notes: Note[] }) {
  const open = useOpenNote();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const shown = notes.filter((n) => !gone.has(n.id));
  if (!shown.length) return <p className="py-8 text-center text-sm text-muted-foreground">All caught up — nothing needs you right now.</p>;
  return (
    <ul className="-mx-2 flex flex-col">
      {shown.map((n) => {
        const K = NOTE_KIND[n.kind];
        return (
          <li key={n.id}>
            <button type="button" onClick={() => open(n, () => setGone((g) => new Set(g).add(n.id)))} className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-muted">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-foreground/80">
                <K.icon className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{n.title}</span>
                {n.body && <span className="truncate text-xs text-muted-foreground">{n.body}</span>}
              </span>
              <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{ago(n.createdAt)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
