"use client";

import { useMemo } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { inr, inrShort } from "@/lib/format";

const TZ = "Asia/Kolkata";
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: TZ, ...o }).format(new Date(`${iso}T12:00:00+05:30`));
const AXIS = { tickLine: false, axisLine: false, tickMargin: 8, fontSize: 11 } as const;

const flowConfig = {
  in: { label: "Money in", color: "var(--chart-1)" },
  out: { label: "Money out", color: "var(--chart-2)" },
  profit: { label: "Profit", color: "var(--foreground)" },
} satisfies ChartConfig;

/** Money in and out per day / week / month, with profit as a line. */
export function MoneyFlowChart({ series, bucket }: { series: { start: string; end: string; in: number; out: number }[]; bucket: "day" | "week" | "month" }) {
  const rows = useMemo(
    () =>
      series.map((s) => ({
        label: bucket === "month" ? fmt(s.start, { month: "short", year: "2-digit" }) : fmt(s.start, { day: "numeric", month: "short" }),
        range: bucket === "day" ? fmt(s.start, { weekday: "short", day: "numeric", month: "short" }) : `${fmt(s.start, { day: "numeric", month: "short" })} – ${fmt(s.end, { day: "numeric", month: "short", year: "numeric" })}`,
        in: s.in,
        out: s.out,
        profit: s.in - s.out,
      })),
    [series, bucket],
  );
  return (
    <ChartContainer config={flowConfig} className="aspect-auto h-[280px] w-full">
      <ComposedChart data={rows} margin={{ left: 0, right: 4, top: 8, bottom: 0 }} barGap={2} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" {...AXIS} minTickGap={16} />
        <YAxis {...AXIS} width={52} tickFormatter={(v) => inrShort(Number(v))} />
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={<ChartTooltipContent labelFormatter={(_, p) => (p?.[0]?.payload as { range?: string })?.range ?? ""} formatter={(v, n) => <Row label={flowConfig[n as keyof typeof flowConfig]?.label ?? String(n)} value={inr(Number(v))} color={`var(--color-${n})`} />} />}
        />
        <Bar dataKey="in" fill="var(--color-in)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        <Bar dataKey="out" fill="var(--color-out)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        <Line dataKey="profit" type="monotone" stroke="var(--color-profit)" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
      </ComposedChart>
    </ChartContainer>
  );
}

function Row({ label, value, color }: { label: React.ReactNode; value: string; color: string }) {
  return (
    <div className="flex w-full items-center gap-2">
      <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span className="text-muted-foreground">{label}</span>
      <span className="num ml-auto font-medium text-foreground">{value}</span>
    </div>
  );
}

const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--muted-foreground)", "var(--border)"];

/** A donut with a ranked list beside it: where money came from, or where it went. */
export function BreakdownChart({ parts, empty, unit, stacked }: { parts: { key: string; label: string; value: number }[]; empty: string; /** count noun, e.g. "members"; money when left out */ unit?: string; /** donut above the list (narrow cards) */ stacked?: boolean }) {
  const show = (v: number) => (unit ? `${v.toLocaleString("en-IN")} ${unit}` : inr(v));
  const total = parts.reduce((a, p) => a + p.value, 0);
  const config = Object.fromEntries(parts.map((p, i) => [p.key, { label: p.label, color: PALETTE[i % PALETTE.length] }])) satisfies ChartConfig;
  if (!total) return <p className="py-10 text-center text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className={stacked ? "flex flex-col items-center gap-5" : "flex flex-col items-center gap-6 sm:flex-row"}>
      <ChartContainer config={config} className="aspect-square h-[180px] shrink-0">
        <PieChart>
          <ChartTooltip content={<ChartTooltipContent hideLabel formatter={(v, n) => <Row label={config[String(n)]?.label ?? String(n)} value={show(Number(v))} color={`var(--color-${n})`} />} />} />
          <Pie data={parts} dataKey="value" nameKey="key" innerRadius={52} outerRadius={84} paddingAngle={1.5} strokeWidth={0} isAnimationActive={false}>
            {parts.map((p) => (
              <Cell key={p.key} fill={`var(--color-${p.key})`} />
            ))}
          </Pie>
        </PieChart>
      </ChartContainer>
      <ul className="flex w-full min-w-0 flex-col gap-2.5">
        {parts.map((p, i) => (
          <li key={p.key} className="flex items-center gap-2 text-sm">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} />
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
            <span className="num w-10 shrink-0 text-right text-muted-foreground">{Math.round((p.value / total) * 100)}%</span>
            <span className="num shrink-0 text-right font-medium">{show(p.value)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
