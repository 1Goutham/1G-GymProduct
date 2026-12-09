"use client";

import { useId, useMemo, useState } from "react";
import { Area, AreaChart as RArea, Bar, BarChart as RBar, CartesianGrid, Cell, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { cn } from "@/lib/utils";
import { inrShort } from "@/lib/format";

/** Formatters are named so Server Components can pass them across the boundary. */
export type Fmt = "int" | "inr";
const FORMATS: Record<Fmt, (v: number) => string> = { int: (v) => String(Math.round(v)), inr: inrShort };

/* Area + bar charts use shadcn/ui Chart (Recharts); ring, spark, heatmap and
 * share bar are tiny hand-drawn SVGs. Colours are theme tokens throughout. */

export function Legend({ items, className }: { items: { label: string; color: string; dashed?: boolean }[]; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}>
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.dashed ? (
            <svg width="14" height="4" aria-hidden>
              <line x1="0" y1="2" x2="14" y2="2" stroke={i.color} strokeWidth="2" strokeDasharray="3 2" strokeLinecap="round" />
            </svg>
          ) : (
            <span className="inline-block size-2 rounded-full" style={{ background: i.color }} />
          )}
          {i.label}
        </span>
      ))}
    </div>
  );
}

const AXIS = { tickLine: false, axisLine: false, tickMargin: 8, fontSize: 11 } as const;

/* ── Area: actual + forecast (shadcn chart / Recharts) ───────────────────── */
export function AreaChart({
  data,
  height = 220,
  max,
  format: fmt = "int",
  capacity,
  nowIndex,
}: {
  data: { label: string; actual: number | null; forecast?: number }[];
  height?: number;
  max?: number;
  format?: Fmt;
  capacity?: number;
  nowIndex?: number;
}) {
  const format = FORMATS[fmt];
  const id = useId().replace(/:/g, "");
  const config = {
    actual: { label: "Actual", color: "var(--chart-1)" },
    forecast: { label: "Forecast", color: "var(--muted-foreground)" },
  } satisfies ChartConfig;
  const now = nowIndex != null && nowIndex >= 0 ? data[nowIndex] : undefined;
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <RArea data={data} margin={{ left: 0, right: 8, top: 12, bottom: 0 }} accessibilityLayer>
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-actual)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-actual)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" {...AXIS} minTickGap={24} />
        <YAxis {...AXIS} width={34} tickFormatter={(v) => format(v)} domain={[0, max ?? "auto"]} allowDecimals={false} />
        <ChartTooltip cursor={{ strokeDasharray: "3 3" }} content={<ChartTooltipContent indicator="line" formatter={(v, n) => <TipRow name={config[n as keyof typeof config]?.label ?? String(n)} value={format(Number(v))} color={`var(--color-${n})`} dashed={n === "forecast"} />} />} />
        {capacity != null && <ReferenceLine y={capacity} stroke="var(--destructive)" strokeOpacity={0.6} strokeDasharray="2 4" label={{ value: `Capacity ${capacity}`, position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" }} />}
        {data.some((d) => d.forecast != null) && <Area dataKey="forecast" type="monotone" stroke="var(--color-forecast)" strokeOpacity={0.7} strokeDasharray="4 4" strokeWidth={1.5} fill="none" dot={false} activeDot={false} isAnimationActive={false} />}
        <Area dataKey="actual" type="monotone" stroke="var(--color-actual)" strokeWidth={2} fill={`url(#fill-${id})`} connectNulls={false} dot={false} isAnimationActive={false} />
        {now?.actual != null && <ReferenceDot x={now.label} y={now.actual} r={4} fill="var(--color-actual)" stroke="var(--card)" strokeWidth={2} />}
      </RArea>
    </ChartContainer>
  );
}

function TipRow({ name, value, color, dashed }: { name: string; value: string; color: string; dashed?: boolean }) {
  return (
    <div className="flex w-full items-center gap-2">
      <span className={cn("size-2.5 shrink-0 rounded-[2px]", dashed && "border border-dashed bg-transparent")} style={dashed ? { borderColor: color } : { background: color }} />
      <span className="text-muted-foreground">{name}</span>
      <span className="num ml-auto pl-4 font-medium text-foreground">{value}</span>
    </div>
  );
}

/* ── Bars (grouped) ──────────────────────────────────────────────────────── */
export function BarChart({
  data,
  series,
  height = 220,
  format: fmt = "int",
  highlightLast,
}: {
  data: { label: string; values: Record<string, number> }[];
  series: { key: string; label: string; color: string }[];
  height?: number;
  format?: Fmt;
  highlightLast?: boolean;
}) {
  const format = FORMATS[fmt];
  const config = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }])) satisfies ChartConfig;
  const rows = useMemo(() => data.map((d) => ({ label: d.label, ...d.values })), [data]);
  return (
    <ChartContainer config={config} className="aspect-auto w-full" style={{ height }}>
      <RBar data={rows} margin={{ left: 0, right: 4, top: 8, bottom: 0 }} barGap={2} accessibilityLayer>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" {...AXIS} />
        <YAxis {...AXIS} width={46} tickFormatter={(v) => format(v)} />
        <ChartTooltip cursor={{ fill: "var(--muted)", opacity: 0.5 }} content={<ChartTooltipContent formatter={(v, n) => <TipRow name={config[String(n)]?.label ?? String(n)} value={format(Number(v))} color={`var(--color-${n})`} />} />} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} fill={`var(--color-${s.key})`} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false}>
            {highlightLast && rows.map((_, i) => <Cell key={i} fillOpacity={i === rows.length - 1 ? 1 : 0.55} />)}
          </Bar>
        ))}
      </RBar>
    </ChartContainer>
  );
}

/* ── Ring gauge ──────────────────────────────────────────────────────────── */
export function Ring({ value, max, size = 168, stroke = 14, children, color = "var(--s1)" }: { value: number; max: number; size?: number; stroke?: number; children?: React.ReactNode; color?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, value / max));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * p} ${c}`}
          style={{ transition: "stroke-dasharray 1.2s var(--ease-out-expo), stroke .4s" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/* ── Sparkline ───────────────────────────────────────────────────────────── */
export function Spark({ values, width = 96, height = 28, color = "var(--s1)" }: { values: number[]; width?: number; height?: number; color?: string }) {
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * (width - 4) + 2, height - 3 - ((v - min) / Math.max(1, max - min)) * (height - 6)]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg width={width} height={height} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      {last && <circle cx={last[0]} cy={last[1]} r="2.5" fill={color} />}
    </svg>
  );
}

/* ── Heatmap (sequential, one hue) ───────────────────────────────────────── */
export function Heatmap({ rows, cols, values, format = (v) => `${Math.round(v * 100)}%` }: { rows: string[]; cols: string[]; values: number[][]; format?: (v: number) => string }) {
  const [hover, setHover] = useState<{ r: number; c: number } | null>(null);
  const steps = [8, 22, 40, 62, 86];
  const shade = (v: number) => {
    const i = Math.min(steps.length - 1, Math.floor(v * steps.length));
    return `color-mix(in srgb, var(--s1) ${steps[i]}%, var(--muted))`;
  };
  return (
    <div className="relative w-full">
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: `34px repeat(${cols.length}, minmax(0, 1fr))` }} onMouseLeave={() => setHover(null)}>
        {rows.map((row, r) => (
          <Row key={row} label={row}>
            {cols.map((c, ci) => (
              <div
                key={c}
                onMouseEnter={() => setHover({ r, c: ci })}
                className={cn("h-6 rounded-[5px] transition-transform duration-200", hover?.r === r && hover?.c === ci && "scale-110 ring-2 ring-[var(--card)]")}
                style={{ background: shade(values[r][ci]) }}
                title={`${row} ${c}: ${format(values[r][ci])}`}
              />
            ))}
          </Row>
        ))}
        <div />
        {cols.map((c, i) => (
          <div key={c} className="pt-1 text-center text-[10px] text-muted-foreground/70">
            {i % 3 === 0 ? c : ""}
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
        <span>{hover ? `${rows[hover.r]} · ${cols[hover.c]} — ${format(values[hover.r][hover.c])} of capacity` : "Hover a cell for detail"}</span>
        <span className="inline-flex items-center gap-1">
          Quiet
          {steps.map((s) => (
            <span key={s} className="inline-block h-2.5 w-4 rounded-[3px]" style={{ background: `color-mix(in srgb, var(--s1) ${s}%, var(--muted))` }} />
          ))}
          Packed
        </span>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <div className="flex items-center text-[11px] font-medium text-muted-foreground">{label}</div>
      {children}
    </>
  );
}

/* ── Stacked horizontal share bar ───────────────────────────────────────── */
export function ShareBar({ parts, format: fmt = "int" }: { parts: { label: string; value: number; color: string }[]; format?: Fmt }) {
  const format = FORMATS[fmt];
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const [hover, setHover] = useState<number | null>(null);
  const sorted = useMemo(() => parts, [parts]);
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full" onMouseLeave={() => setHover(null)}>
        {sorted.map((p, i) => (
          <div
            key={p.label}
            onMouseEnter={() => setHover(i)}
            className="h-full transition-opacity first:rounded-l-full last:rounded-r-full"
            style={{ width: `${(p.value / total) * 100}%`, background: p.color, opacity: hover == null || hover === i ? 1 : 0.4 }}
          />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5">
        {sorted.map((p, i) => (
          <div key={p.label} className={cn("flex items-center gap-2 text-xs transition-opacity", hover != null && hover !== i && "opacity-50")}>
            <span className="size-2 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="truncate text-foreground/80">{p.label}</span>
            <span className="num ml-auto text-foreground">{format(p.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
