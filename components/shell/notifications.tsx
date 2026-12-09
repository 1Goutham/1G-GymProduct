"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Bell, CalendarClock, CheckCheck, Receipt, Tags, Wrench, type LucideIcon } from "lucide-react";
import { readAllNotifications, readNotification } from "@/app/actions";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ago } from "@/lib/format";
import type { NoteKind } from "@/lib/data";

export interface Note {
  id: string;
  kind: NoteKind;
  title: string;
  body: string | null;
  href: string;
  createdAt: string;
  read: boolean;
}

export const NOTE_KIND: Record<NoteKind, { icon: LucideIcon; label: string }> = {
  service: { icon: Wrench, label: "Service" },
  renewal: { icon: CalendarClock, label: "Renewals" },
  dues: { icon: Receipt, label: "Dues" },
  offer: { icon: Tags, label: "Offers" },
};

/** Opens a notification: it is marked read (and leaves the bell), then its page opens. */
export function useOpenNote() {
  const router = useRouter();
  const [, start] = useTransition();
  return (n: Pick<Note, "id" | "href" | "read">, onOpened?: () => void) => {
    onOpened?.();
    router.push(n.href);
    if (!n.read) start(async () => void (await readNotification(n.id)));
  };
}

/** The topbar bell: unread notifications only. */
export function NotificationBell({ notes, unread }: { notes: Note[]; unread: number }) {
  const open = useOpenNote();
  const [, start] = useTransition();
  // hide opened ones at once; the server's list takes over on the next render
  const [gone, setGone] = useState<Set<string>>(new Set());
  useEffect(() => setGone(new Set()), [notes]);
  const shown = notes.filter((n) => !gone.has(n.id));
  const count = Math.max(0, unread - gone.size);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon-sm" className="relative" aria-label={count ? `${count} unread notifications` : "No new notifications"}>
          <Bell />
          {count > 0 && (
            <span className="num absolute -right-1.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-white">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          Notifications
          {count > 0 && (
            <Button
              variant="ghost"
              size="xs"
              onClick={(e) => {
                e.preventDefault();
                setGone(new Set(notes.map((n) => n.id)));
                start(async () => void (await readAllNotifications()));
              }}>
              <CheckCheck data-icon="inline-start" />
              Mark all read
            </Button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {shown.length === 0 ? (
          <div className="px-2 py-8 text-center text-sm text-muted-foreground">You&apos;re all caught up.</div>
        ) : (
          <DropdownMenuGroup className="max-h-96 overflow-y-auto">
            {shown.map((n) => {
              const K = NOTE_KIND[n.kind];
              return (
                <DropdownMenuItem key={n.id} className="items-start gap-3 py-2" onSelect={() => open(n, () => setGone((g) => new Set(g).add(n.id)))}>
                  <K.icon className="mt-0.5" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">{n.title}</span>
                    {n.body && <span className="truncate text-xs text-muted-foreground">{n.body}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">{ago(n.createdAt)}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuGroup>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/notifications">
            <ArrowRight />
            See all notifications
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
