import { Bell, CalendarClock, Receipt, Wrench } from "lucide-react";
import { getNotifications, type NoteKind } from "@/lib/data";
import { Card, PageHeader, Stat } from "@/components/ui/primitives";
import { NotificationsList } from "@/components/modules/notifications-list";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notifications" };

const STATUSES = new Set(["unread", "read", "all"]);
const KINDS = new Set(["service", "renewal", "dues", "offer"]);
const PAGE_SIZE = 10;

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ status?: string; kind?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const status = (sp.status && STATUSES.has(sp.status) ? sp.status : "unread") as "unread" | "read" | "all";
  const kind = sp.kind && KINDS.has(sp.kind) ? (sp.kind as NoteKind) : undefined;
  const q = (sp.q ?? "").slice(0, 80);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const [list, svc, ren, dues] = await Promise.all([
    getNotifications({ status, kind, q: q || undefined, page, size: PAGE_SIZE }),
    getNotifications({ status: "unread", kind: "service", size: 1 }),
    getNotifications({ status: "unread", kind: "renewal", size: 1 }),
    getNotifications({ status: "unread", kind: "dues", size: 1 }),
  ]);

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Notifications"
        subtitle="Service due, plans ending, unpaid dues and offers ending. Open one and it's marked read. Ones that get handled — a machine serviced, a plan renewed, a bill paid — clear on their own."
      />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Unread" value={list.unread} hint="still need you" icon={<Bell className="size-4" />} tone={list.unread ? "warn" : undefined} />
        <Stat label="Service" value={svc.total} hint="machines due within 7 days" icon={<Wrench className="size-4" />} />
        <Stat label="Renewals" value={ren.total} hint="plans ending in 3 days" icon={<CalendarClock className="size-4" />} />
        <Stat label="Unpaid dues" value={dues.total} hint="invoices past due" icon={<Receipt className="size-4" />} />
      </div>
      <Card title="All notifications" subtitle="Newest first" pad={false}>
        <NotificationsList
          notes={list.items.map((n) => ({ id: String(n.id), kind: n.kind, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: !!n.readAt }))}
          total={list.total}
          page={page}
          size={PAGE_SIZE}
          status={status}
          kind={kind ?? "all"}
          q={q}
          unread={list.unread}
        />
      </Card>
    </>
  );
}
