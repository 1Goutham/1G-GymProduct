import { cookies } from "next/headers";
import { Shell } from "@/components/shell/shell";
import { getGym, getMe, getNotifications } from "@/lib/data";

export default async function ErpLayout({ children }: { children: React.ReactNode }) {
  const [me, gym, notes, jar] = await Promise.all([getMe(), getGym(), getNotifications({ status: "unread", size: 15 }), cookies()]);
  return (
    <Shell
      user={{ name: me.name, role: me.role }}
      gym={{ name: gym.name, branch: gym.branch }}
      notes={notes.items.map((n) => ({ id: String(n.id), kind: n.kind, title: n.title, body: n.body, href: n.href, createdAt: n.createdAt, read: false }))}
      unread={notes.unread}
      defaultOpen={jar.get("sidebar_state")?.value !== "false"}>
      {children}
    </Shell>
  );
}
