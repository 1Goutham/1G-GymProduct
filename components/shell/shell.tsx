"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext } from "react";
import { useTheme } from "next-themes";
import { toast as sonner } from "sonner";
import { ChevronsUpDown, LogOut, Monitor, Moon, Sun } from "lucide-react";
import { NAV, NAV_GROUPS, isActive } from "./nav";
import { NotificationBell, type Note } from "./notifications";
import { GlobalSearch } from "./global-search";
import { GymEmblem } from "@/components/brand/logo";
import { logout } from "@/app/login/actions";
import { initials } from "@/lib/format";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface ShellUser {
  name: string;
  role: string;
}
export interface ShellGym {
  name: string;
  branch: string;
}
/** A machine whose service is overdue or due within the week (header bell). */
const ROLE_LABEL: Record<string, string> = { owner: "Owner", manager: "Manager", frontdesk: "Front desk", trainer: "Trainer" };

/* ── Toasts: the existing useToast() API, rendered by Sonner ─────────────── */
type Tone = "ok" | "warn";
const notify = (text: string, tone: Tone = "ok") => (tone === "ok" ? sonner.success(text) : sonner.warning(text));
const ToastCtx = createContext<(text: string, tone?: Tone) => void>(notify);
export const useToast = () => useContext(ToastCtx);


const GROUPS = NAV_GROUPS;

function AppSidebar({ user, gym }: { user: ShellUser; gym: ShellGym }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  return (
    <Sidebar collapsible="icon" variant="sidebar">
      <SidebarHeader className="border-b">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" asChild tooltip={gym.name}>
              <Link href="/" onClick={() => setOpenMobile(false)}>
                <GymEmblem size={32} className="ring-1 ring-sidebar-border" />
                <span className="grid flex-1 gap-1 text-left leading-none">
                  <span className="truncate text-sm font-semibold tracking-tight text-brand-text">{gym.name}</span>
                  <span className="truncate text-xs text-muted-foreground">{gym.branch}</span>
                </span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {GROUPS.map((g) => (
          <SidebarGroup key={g}>
            <SidebarGroupLabel>{g}</SidebarGroupLabel>
            <SidebarMenu>
              {NAV.filter((n) => n.group === g).map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton asChild isActive={isActive(pathname, item.href)} tooltip={item.label}>
                    <Link href={item.href} onClick={() => setOpenMobile(false)}>
                      <item.icon />
                      <span>{item.label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="border-t">
        <UserMenu user={user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const { isMobile } = useSidebar();
  const { theme, setTheme } = useTheme();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg">{initials(user.name)}</AvatarFallback>
              </Avatar>
              <span className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">{ROLE_LABEL[user.role] ?? user.role}</span>
              </span>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
            <DropdownMenuLabel className="font-normal">
              <div className="grid text-sm leading-tight">
                <span className="truncate font-medium">{user.name}</span>
                <span className="truncate text-xs text-muted-foreground">{ROLE_LABEL[user.role] ?? user.role}</span>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">Theme</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="dark">
                <Moon />
                Dark
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                <Sun />
                Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system">
                <Monitor />
                System
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <form action={logout}>
                <DropdownMenuItem asChild>
                  <button type="submit" className="w-full">
                    <LogOut />
                    Sign out
                  </button>
                </DropdownMenuItem>
              </form>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function Header({ notes, unread }: { notes: Note[]; unread: number }) {
  const pathname = usePathname();
  const here = NAV.find((n) => isActive(pathname, n.href));
  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4 md:rounded-t-xl">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <span className="hidden text-muted-foreground sm:inline">{here?.group}</span>
        <span className="hidden text-muted-foreground sm:inline">/</span>
        <span className="truncate font-medium">{here?.label ?? "AATHLYTX"}</span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <GlobalSearch />
        <NotificationBell notes={notes} unread={unread} />
      </div>
    </header>
  );
}

/* ── Shell ───────────────────────────────────────────────────────────────── */
export function Shell({ children, user, gym, notes = [], unread = 0, defaultOpen = true }: { children: React.ReactNode; user: ShellUser; gym: ShellGym; notes?: Note[]; unread?: number; defaultOpen?: boolean }) {

  const toast = useCallback(notify, []);

  return (
    <ToastCtx.Provider value={toast}>
      <SidebarProvider defaultOpen={defaultOpen}>
          <AppSidebar user={user} gym={gym} />
          <SidebarInset className="relative overflow-x-clip">
                        <Header notes={notes} unread={unread} />
            <div className="relative mx-auto w-full max-w-[1400px] px-4 pb-20 pt-6 sm:px-6 lg:px-8">{children}</div>
          </SidebarInset>
      </SidebarProvider>
    </ToastCtx.Provider>
  );
}
