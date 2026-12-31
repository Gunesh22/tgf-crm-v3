const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
];

const pad2 = (n) => String(n).padStart(2, "0");

const parseYMD = (ymd) => {
  if (!ymd || typeof ymd !== "string") return null;
  const parts = ymd.slice(0, 10).split("-");
  if (parts.length !== 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
};

const toYMD = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

const getDaysInMonth = (y, m) => new Date(y, m, 0).getDate();

const addDaysYMD = (ymd, deltaDays) => {
  const p = parseYMD(ymd);
  if (!p) return null;
  const dt = new Date(p.y, p.m - 1, p.d);
  dt.setDate(dt.getDate() + deltaDays);
  return toYMD(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
};

const diffDaysInclusive = (startStr, endStr) => {
  const s = parseYMD(startStr);
  const e = parseYMD(endStr);
  if (!s || !e) return 0;
  const sMs = Date.UTC(s.y, s.m - 1, s.d);
  const eMs = Date.UTC(e.y, e.m - 1, e.d);
  return Math.floor((eMs - sMs) / 86400000) + 1;
};

const getPrevMonth = (y, m) => (m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 });

export const formatDateRangeLabel = (startStr, endStr) => {
  const s = parseYMD(startStr);
  const e = parseYMD(endStr);
  if (!s || !e) return "";
  if (s.y === e.y && s.m === e.m) {
    return s.d === e.d
      ? `${SHORT_MONTHS[s.m - 1]} ${s.d}`
      : `${SHORT_MONTHS[s.m - 1]} ${s.d}–${e.d}`;
  }
  return `${SHORT_MONTHS[s.m - 1]} ${s.d}–${SHORT_MONTHS[e.m - 1]} ${e.d}`;
};

/**
 * Computes an apples-to-apples comparison window for a selected [startDate, endDate].
 * - Current month (MTD): Jan 1–today vs Dec 1–same day (clamped to prev month's last day).
 * - Completed past month: Full month vs full previous month.
 * - Custom date range: N selected days vs immediately preceding N days.
 */
export function getComparisonWindow(startDate, endDate, todayStr) {
  const s = parseYMD(startDate);
  const e = parseYMD(endDate);
  const t = parseYMD(todayStr);
  if (!s || !e || !t) return null;
  if (startDate > endDate) return null;

  const sameMonth = s.y === e.y && s.m === e.m;
  const isFirstDay = s.d === 1;
  const monthLastDay = getDaysInMonth(s.y, s.m);
  const isCurrentMonth = sameMonth && s.y === t.y && s.m === t.m;

  // Case 1: Current month (either full-month bounds or MTD up to today)
  if (isCurrentMonth && isFirstDay && e.d >= t.d) {
    const prev = getPrevMonth(s.y, s.m);
    const prevLast = getDaysInMonth(prev.y, prev.m);
    const clampedDay = Math.min(t.d, prevLast);
    const currentStart = toYMD(s.y, s.m, 1);
    const currentEnd = toYMD(s.y, s.m, t.d);
    const prevStart = toYMD(prev.y, prev.m, 1);
    const prevEnd = toYMD(prev.y, prev.m, clampedDay);
    return {
      mode: "mtd",
      currentStart,
      currentEnd,
      prevStart,
      prevEnd,
      currentLabel: formatDateRangeLabel(currentStart, currentEnd),
      prevLabel: formatDateRangeLabel(prevStart, prevEnd),
      shortCompare: "vs last month"
    };
  }

  // Case 2: Full completed past month
  if (sameMonth && isFirstDay && e.d === monthLastDay) {
    const prev = getPrevMonth(s.y, s.m);
    const prevLast = getDaysInMonth(prev.y, prev.m);
    const currentStart = toYMD(s.y, s.m, 1);
    const currentEnd = toYMD(s.y, s.m, monthLastDay);
    const prevStart = toYMD(prev.y, prev.m, 1);
    const prevEnd = toYMD(prev.y, prev.m, prevLast);
    return {
      mode: "month",
      currentStart,
      currentEnd,
      prevStart,
      prevEnd,
      currentLabel: SHORT_MONTHS[s.m - 1] + " " + s.y,
      prevLabel: SHORT_MONTHS[prev.m - 1] + " " + prev.y,
      shortCompare: "vs " + SHORT_MONTHS[prev.m - 1]
    };
  }

  // Case 3: Custom date range — match same number of days immediately preceding
  const len = diffDaysInclusive(startDate, endDate);
  if (len <= 0) return null;
  const prevEnd = addDaysYMD(startDate, -1);
  const prevStart = addDaysYMD(prevEnd, -(len - 1));
  if (!prevStart || !prevEnd) return null;

  return {
    mode: "custom",
    currentStart: startDate,
    currentEnd: endDate,
    prevStart,
    prevEnd,
    currentLabel: formatDateRangeLabel(startDate, endDate),
    prevLabel: formatDateRangeLabel(prevStart, prevEnd),
    shortCompare: `vs prev ${len}d`
  };
}

/**
 * Computes percentage change rounded to 1 decimal place.
 * Returns null if volume is below minCalls or either side is zero.
 */
export function computeTrend(currentVal, prevVal, options = {}) {
  const { minCalls = 10, currentTotalCalls = currentVal } = options;
  const curr = Number(currentVal) || 0;
  const prev = Number(prevVal) || 0;
  const totalCalls = Number(currentTotalCalls) || 0;

  if (totalCalls < minCalls) return null;
  if (curr <= 0 || prev <= 0) return null;

  const rawPct = ((curr - prev) / prev) * 100;
  if (!Number.isFinite(rawPct)) return null;

  const rounded = Math.round(rawPct * 10) / 10;
  const absText = Math.abs(rounded).toFixed(1);
  const direction = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";

  return {
    pct: rounded,
    absText,
    direction,
    currentVal: curr,
    prevVal: prev
  };
}
