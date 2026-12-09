import {
  LayoutGrid,
  Users,
  Dumbbell,
  Wrench,
  Wallet,
  Tags,
  Bell,
  UserRound,
  type LucideIcon,
} from "lucide-react";

export const NAV_GROUPS = ["Overview", "People", "Equipment", "Accounts"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  key: string;
  group: NavGroup;
}

export const NAV: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutGrid, key: "t", group: "Overview" },
  { href: "/notifications", label: "Notifications", icon: Bell, key: "n", group: "Overview" },
  { href: "/members", label: "Members", icon: Users, key: "m", group: "People" },
  { href: "/trainers", label: "Trainers", icon: UserRound, key: "r", group: "People" },
  { href: "/equipment", label: "Equipment", icon: Dumbbell, key: "e", group: "Equipment" },
  { href: "/service", label: "Service history", icon: Wrench, key: "s", group: "Equipment" },
  { href: "/plans", label: "Plans & offers", icon: Tags, key: "p", group: "Accounts" },
  { href: "/finance", label: "Finance", icon: Wallet, key: "f", group: "Accounts" },
];

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}
