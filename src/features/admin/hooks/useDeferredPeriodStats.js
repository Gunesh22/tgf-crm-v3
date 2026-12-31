import { useState, useEffect, useRef } from "react";

const pad2 = (n) => String(n).padStart(2, "0");

const getWindowBoundsMs = (startStr, endStr) => {
  if (!startStr || !endStr) return null;
  const [sy, sm, sd] = startStr.slice(0, 10).split("-").map(Number);
  const [ey, em, ed] = endStr.slice(0, 10).split("-").map(Number);
  if (!sy || !sm || !sd || !ey || !em || !ed) return null;
  // Buffer by ±1 day to cover UTC ↔ IST (+05:30) midnight boundary crossings.
  const startMs = new Date(sy, sm - 1, sd - 1, 0, 0, 0, 0).getTime();
  const endMs = new Date(ey, em - 1, ed + 1, 23, 59, 59, 999).getTime();
  return { startMs, endMs };
};

const extractTimestampMs = (val) => {
  if (!val) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof val === "object") {
    if (typeof val.seconds === "number") return val.seconds * 1000;
    if (typeof val._seconds === "number") return val._seconds * 1000;
    if (typeof val.toMillis === "function") return val.toMillis();
    return undefined; // unknown object shape — keep conservatively
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Only trust unambiguous ISO-like strings (YYYY-MM...) with Date.parse;
    // DD/MM/YYYY strings get misparsed as MM/DD/YYYY by Date.parse, so keep them conservatively.
    if (!/^\d{4}-\d{2}/.test(trimmed)) return undefined;
    const t = Date.parse(trimmed);
    return Number.isFinite(t) ? t : undefined;
  }
  return undefined;
};

const isInBufferedWindow = (val, bounds) => {
  const ms = extractTimestampMs(val);
  if (ms === null) return false;
  if (ms === undefined) return true; // unparseable format — keep so zero valid data is dropped
  return ms >= bounds.startMs && ms <= bounds.endMs;
};

const getTouchedMonthsWithBuffer = (bounds) => {
  const months = new Set();
  const s = new Date(bounds.startMs);
  const e = new Date(bounds.endMs);
  let y = s.getFullYear();
  let m = s.getMonth() + 1;
  const endY = e.getFullYear();
  const endM = e.getMonth() + 1;
  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 26) {
    months.add(`${y}-${pad2(m)}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return months;
};

/**
 * Safe pre-filter that narrows contacts to those with any timestamp or monthKey
 * inside [startStr, endStr] (buffered ±1 day for timezone crossings).
 * Unparseable formats are kept conservatively so zero valid records are ever dropped.
 */
export function prefilterLogsForWindow(logs, startStr, endStr) {
  if (!Array.isArray(logs) || logs.length === 0) return [];
  const bounds = getWindowBoundsMs(startStr, endStr);
  if (!bounds) return logs;
  const months = getTouchedMonthsWithBuffer(bounds);

  return logs.filter((c) => {
    if (!c || c._deleted) return false;
    if (c.monthKey && months.has(c.monthKey)) return true;
    if (
      isInBufferedWindow(c.lastCalledAt, bounds) ||
      isInBufferedWindow(c.registeredAt, bounds) ||
      isInBufferedWindow(c.updatedAt, bounds) ||
      isInBufferedWindow(c.createdAt, bounds)
    ) {
      return true;
    }
    if (Array.isArray(c.history) && c.history.length > 0) {
      return c.history.some(
        (h) =>
          h &&
          (isInBufferedWindow(h.timestamp, bounds) ||
            isInBufferedWindow(h.date, bounds) ||
            isInBufferedWindow(h.createdAt, bounds))
      );
    }
    return false;
  });
}

/**
 * Runs previous-period comparison stats asynchronously AFTER the main UI paints.
 * - Cancels stale work immediately when dates/filters change.
 * - Caches results for instant repeat month switches, and clears the cache
 *   whenever `sourceLogs` or `registrations` reference changes so edits never stay stale.
 */
export function useDeferredPeriodStats({
  enabled = true,
  comparisonWindow,
  sourceLogs,
  registrations,
  filterKey,
  computeFn
}) {
  const cacheRef = useRef(new Map());
  const computeRef = useRef(computeFn);
  computeRef.current = computeFn;

  // Invalidate cache whenever upstream data arrays change reference (e.g. after delta sync / edit).
  useEffect(() => {
    cacheRef.current.clear();
  }, [sourceLogs, registrations]);

  const [state, setState] = useState({ prevStats: null, loading: false });

  useEffect(() => {
    if (!enabled || !comparisonWindow || !Array.isArray(sourceLogs) || sourceLogs.length === 0) {
      setState({ prevStats: null, loading: false });
      return;
    }

    const key = [
      comparisonWindow.prevStart,
      comparisonWindow.prevEnd,
      filterKey || ""
    ].join("|");

    if (cacheRef.current.has(key)) {
      setState({ prevStats: cacheRef.current.get(key), loading: false });
      return;
    }

    // Let main KPI cards & charts paint first with zero blocking
    setState({ prevStats: null, loading: true });

    let cancelled = false;
    let idleId = null;
    let timerId = null;

    const runWork = () => {
      if (cancelled) return;
      const candidateLogs = prefilterLogsForWindow(
        sourceLogs,
        comparisonWindow.prevStart,
        comparisonWindow.prevEnd
      );
      const result = computeRef.current(candidateLogs);
      if (cancelled) return;

      if (cacheRef.current.size > 30) {
        const oldestKey = cacheRef.current.keys().next().value;
        cacheRef.current.delete(oldestKey);
      }
      cacheRef.current.set(key, result);
      setState({ prevStats: result, loading: false });
    };

    // Wait until after the KPI count-up animation & initial paint settle before scanning previous month
    timerId = setTimeout(() => {
      if (cancelled) return;
      if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(runWork, { timeout: 600 });
      } else {
        runWork();
      }
    }, 480);

    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
      if (idleId !== null && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }, [
    enabled,
    comparisonWindow?.prevStart,
    comparisonWindow?.prevEnd,
    sourceLogs,
    registrations,
    filterKey
  ]);

  return state;
}
