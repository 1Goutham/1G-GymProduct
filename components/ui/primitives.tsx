/* App-level building blocks, composed from shadcn/ui (+ the Aceternity glow).
 * Screens import these so the whole product shares one rhythm. */
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/format";
import { Card as UICard, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge as UIBadge } from "@/components/ui/badge";
import { Avatar as UIAvatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { Empty as UIEmpty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { TableCell, TableHead } from "@/components/ui/table";
import { GlowingEffect } from "@/components/ui/glowing-effect";

export { Kbd } from "@/components/ui/kbd";

export function PageHeader({ eyebrow, title, subtitle, actions, art }: { eyebrow?: string; title: string; subtitle?: React.ReactNode; actions?: React.ReactNode; art?: React.ReactNode }) {
  return (
    <header className="mb-6 flex animate-rise flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="flex items-end gap-5">
        {art && <div className="hidden shrink-0 opacity-90 sm:block">{art}</div>}
        <div className="flex flex-col gap-1.5">
          {eyebrow && (
            <UIBadge variant="outline" className="text-muted-foreground">
              {eyebrow}
            </UIBadge>
          )}
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
          {subtitle && <p className="max-w-2xl text-sm text-muted-foreground md:text-[15px]">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** Card with an optional header. `pad={false}` lets tables run edge to edge. */
export function Card({ children, className, title, subtitle, action, pad = true }: { children: React.ReactNode; className?: string; title?: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; pad?: boolean }) {
  return (
    <UICard className={cn("min-w-0 animate-rise", !pad && "pb-0", className)}>
      {(title || action) && (
        <CardHeader>
          {title && <CardTitle className="text-base">{title}</CardTitle>}
          {subtitle && <CardDescription>{subtitle}</CardDescription>}
          {action && <CardAction>{action}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={cn("min-w-0", !pad && "px-0")}>{children}</CardContent>
    </UICard>
  );
}

/** KPI tile: Aceternity glowing border that follows the pointer. */
export function Stat({ label, value, delta, deltaLabel, hint, icon, tone }: { label: string; value: React.ReactNode; delta?: number; deltaLabel?: string; hint?: React.ReactNode; icon?: React.ReactNode; tone?: "ok" | "warn" | "bad" }) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className="relative min-w-0 animate-rise rounded-xl">
      <GlowingEffect spread={36} glow proximity={56} inactiveZone={0.05} borderWidth={1.5} disabled={false} />
      <UICard className="relative h-full justify-between gap-3">
        <CardHeader>
          <CardDescription>{label}</CardDescription>
          {icon && (
            <CardAction>
              <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground [&>svg]:size-4">{icon}</span>
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <div className={cn("num text-3xl font-semibold leading-none tracking-tight", tone === "bad" && "text-destructive", tone === "warn" && "text-warning", tone === "ok" && "text-success")}>{value}</div>
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            {delta != null && (
              <UIBadge variant={up ? "success" : "destructive"}>
                {up ? <ArrowUpRight data-icon="inline-start" /> : <ArrowDownRight data-icon="inline-start" />}
                {Math.abs(delta * 100).toFixed(1)}%
              </UIBadge>
            )}
            {deltaLabel && <span>{deltaLabel}</span>}
            {hint && <span className="truncate">{hint}</span>}
          </div>
        </CardContent>
      </UICard>
    </div>
  );
}

const TONE_VARIANT = { ok: "success", warn: "warning", bad: "destructive", info: "info", brand: "brand", muted: "secondary" } as const;

export function Badge({ children, tone = "muted", className, dot }: { children: React.ReactNode; tone?: keyof typeof TONE_VARIANT; className?: string; dot?: boolean }) {
  return (
    <UIBadge variant={TONE_VARIANT[tone]} className={className}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </UIBadge>
  );
}

export function Avatar({ name, size = 32, ring, src }: { name: string; hue?: number; size?: number; ring?: boolean; src?: string | null }) {
  return (
    <UIAvatar className={cn("shrink-0", ring && "ring-2 ring-card")} style={{ width: size, height: size }}>
      {/* lazy: a page of 50 members only fetches the faces scrolled into view */}
      {src && <AvatarImage src={src} alt="" loading="lazy" decoding="async" className="object-cover" />}
      <AvatarFallback style={{ fontSize: Math.max(10, size * 0.36) }}>{initials(name)}</AvatarFallback>
    </UIAvatar>
  );
}

/** Progress whose colour reflects load: calm → warning → destructive. */
export function Meter({ value, className, color, height = 6 }: { value: number; className?: string; color?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, value));
  const c = color ?? (v > 0.85 ? "var(--destructive)" : v > 0.65 ? "var(--warning)" : "var(--chart-1)");
  return <Progress value={v * 100} className={cn("[&>[data-slot=progress-indicator]]:bg-(--meter)", className)} style={{ height, ["--meter" as string]: c }} />;
}

export function LinkRow({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <Link href={href} className={cn("group -mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-accent", className)}>
      {children}
      <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function Empty({ art, title, body, action }: { art?: React.ReactNode; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <UIEmpty>
      <EmptyHeader>
        {art && <EmptyMedia>{art}</EmptyMedia>}
        <EmptyTitle>{title}</EmptyTitle>
        {body && <EmptyDescription>{body}</EmptyDescription>}
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </UIEmpty>
  );
}

export function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <TableHead className={cn("text-xs text-muted-foreground first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6", className)}>{children}</TableHead>;
}
export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <TableCell className={cn("first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6", className)}>{children}</TableCell>;
}
