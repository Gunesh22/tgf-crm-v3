import React from "react";
import { ArrowUp, ArrowDown, Minus } from "lucide-react";

/**
 * Compact, fixed-size percentage comparison badge for KPI cards.
 * Supports an inline shimmer placeholder while deferred background stats compute
 * so primary KPI numbers always paint first with zero layout shift.
 */
export function TrendBadge({ trend, comparisonWindow, loading = false, unit = "" }) {
  if (loading && comparisonWindow) {
    return (
      <span
        className="inline-flex items-center justify-center shrink-0 w-[58px] h-[22px] rounded-md bg-slate-100 border border-slate-200/70 animate-pulse"
        aria-label="Calculating comparison"
        title="Calculating comparison..."
      />
    );
  }

  if (!trend || !comparisonWindow) return null;

  const { direction, absText, currentVal, prevVal } = trend;

  const styles =
    direction === "up"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200/80"
      : direction === "down"
        ? "bg-rose-50 text-rose-700 border-rose-200/80"
        : "bg-slate-100 text-slate-600 border-slate-200/80";

  const Icon =
    direction === "up" ? ArrowUp : direction === "down" ? ArrowDown : Minus;

  const fmt = (v) => `${Number(v).toLocaleString("en-IN")}${unit}`;
  const sign = direction === "up" ? "+" : direction === "down" ? "-" : "";
  const tooltip = `${sign}${absText}% ${comparisonWindow.shortCompare} (${fmt(currentVal)} vs ${fmt(prevVal)} • ${comparisonWindow.currentLabel} vs ${comparisonWindow.prevLabel})`;

  return (
    <span
      className={`inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap tabular-nums text-[11px] font-semibold leading-none h-[22px] px-1.5 rounded-md border transition-opacity duration-200 ${styles}`}
      title={tooltip}
      aria-label={tooltip}
    >
      <Icon className="w-3 h-3 shrink-0" strokeWidth={2.5} />
      <span>{absText}%</span>
    </span>
  );
}
