import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as XLSX from "xlsx";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import {
  ArrowLeft,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  Maximize2,
  Minimize2,
  Pencil,
  PhoneCall,
  RefreshCw,
  Save,
  Search,
  Settings,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { MultiSelect } from "../../../components/ui/MultiSelect";

const CHART_COLORS = ["#10b981", "#6366f1", "#f59e0b", "#3b82f6", "#ec4899", "#14b8a6", "#ef4444"];
const TEJSEVAK_REPORT_CACHE_KEY = "tgf_crm_tejsevak_report_cache_v1";
const TEJSEVAK_IDB_NAME = "tgf_crm_tejsevak_db";
const TEJSEVAK_IDB_STORE = "report_cache";
const TEJSEVAK_IDB_KEY = "report_v1";
let hasAutoSyncedThisSession = false;

function openReportIdb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("No IndexedDB"));
      return;
    }
    const req = indexedDB.open(TEJSEVAK_IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TEJSEVAK_IDB_STORE)) {
        db.createObjectStore(TEJSEVAK_IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readIdbReportCache() {
  try {
    const db = await openReportIdb();
    const val = await new Promise((resolve) => {
      const tx = db.transaction(TEJSEVAK_IDB_STORE, "readonly");
      const req = tx.objectStore(TEJSEVAK_IDB_STORE).get(TEJSEVAK_IDB_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    if (val && Array.isArray(val.rows)) {
      return { lastSyncedAt: val.lastSyncedAt || "", rows: val.rows };
    }
  } catch {}
  try {
    const raw = localStorage.getItem(TEJSEVAK_REPORT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.rows)) {
      return { lastSyncedAt: parsed.lastSyncedAt || "", rows: parsed.rows };
    }
  } catch {}
  return null;
}

async function writeIdbReportCache(payload) {
  try {
    const db = await openReportIdb();
    await new Promise((resolve) => {
      const tx = db.transaction(TEJSEVAK_IDB_STORE, "readwrite");
      tx.objectStore(TEJSEVAK_IDB_STORE).put(payload, TEJSEVAK_IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
  try {
    localStorage.setItem(TEJSEVAK_REPORT_CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

function mergeReportRows(existingRows, incomingRows, deletedIds = []) {
  const delSet = new Set(deletedIds);
  const byId = new Map();
  for (const r of existingRows) {
    if (!delSet.has(r.id)) byId.set(r.id, r);
  }
  for (const r of incomingRows) {
    if (!delSet.has(r.id)) byId.set(r.id, r);
  }
  return Array.from(byId.values()).sort((a, b) =>
    String(b.date || "").localeCompare(String(a.date || ""))
  );
}

function resolveTejSevakAdminUrl() {
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host === "localhost" || host === "127.0.0.1" || /^192\.168\./.test(host)) {
      return `${window.location.protocol}//${host}:5173/?embed=admin`;
    }
  }
  return "https://tejsevak.vercel.app/?embed=admin";
}

function formatShortDate(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function getCurrentMonthRange() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const y = now.getFullYear();
  const m = pad(now.getMonth() + 1);
  const lastDay = new Date(y, now.getMonth() + 1, 0).getDate();
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${pad(lastDay)}` };
}

export default function TejSevakTab() {
  const [subTab, setSubTab] = useState("kpi");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshCooldown, setRefreshCooldown] = useState(0);
  const lastSyncedAtRef = useRef("");
  const rowsRef = useRef([]);
  const fetchingRef = useRef(false);
  const [search, setSearch] = useState("");
  const [selectedAttenders, setSelectedAttenders] = useState([]);
  const [selectedCallTypes, setSelectedCallTypes] = useState([]);
  const [selectedCalledFors, setSelectedCalledFors] = useState([]);
  const [selectedCallingLists, setSelectedCallingLists] = useState([]);
  const [selectedLeadOrigins, setSelectedLeadOrigins] = useState([]);
  const [selectedOutcomes, setSelectedOutcomes] = useState([]);
  const [selectedFuStatuses, setSelectedFuStatuses] = useState([]);
  const [dateFrom, setDateFrom] = useState(() => getCurrentMonthRange().from);
  const [dateTo, setDateTo] = useState(() => getCurrentMonthRange().to);
  const [datePreset, setDatePreset] = useState("month");
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [inspectModal, setInspectModal] = useState(null);

  useEffect(() => {
    if (!isSheetExpanded && !inspectModal) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (inspectModal) {
        setInspectModal(null);
      } else if (isSheetExpanded) {
        setIsSheetExpanded(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isSheetExpanded, inspectModal]);

  const openInspectList = (title, subtitle, items) => {
    setInspectModal({
      title,
      subtitle,
      items: Array.isArray(items) ? items : [],
      activeItem: null,
    });
  };

  const openInspectItem = (row) => {
    const fullName = `${row.firstName || ""} ${row.lastName || ""}`.trim() || row.phoneNumber || "Call Entry";
    setInspectModal({
      title: `Call Entry — ${fullName}`,
      subtitle: `${row.attenderName || "TejSevak"} • ${formatShortDate(row.date)} • ${row.callType || "Call"}`,
      items: [row],
      activeItem: row,
    });
  };

  const adminUrl = resolveTejSevakAdminUrl();

  useEffect(() => {
    if (refreshCooldown <= 0) return;
    const timer = setTimeout(() => {
      setRefreshCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearTimeout(timer);
  }, [refreshCooldown]);

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const fetchReport = async (manual = false, sinceOverride) => {
    if (fetchingRef.current) return;
    if (manual && refreshCooldown > 0) return;
    if (manual) setRefreshCooldown(10);
    fetchingRef.current = true;
    setLoading(true);
    try {
      const since = sinceOverride !== undefined ? sinceOverride : lastSyncedAtRef.current;
      const url = since
        ? `/api/tejsevak?action=report&since=${encodeURIComponent(since)}`
        : "/api/tejsevak?action=report";
      const res = await fetch(url, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && Array.isArray(data.rows)) {
          const nextRows = data.incremental
            ? mergeReportRows(rowsRef.current, data.rows, data.deletedIds || [])
            : data.rows;
          const nextSyncedAt = data.serverTime || new Date().toISOString();
          lastSyncedAtRef.current = nextSyncedAt;
          rowsRef.current = nextRows;
          setRows(nextRows);
          void writeIdbReportCache({ lastSyncedAt: nextSyncedAt, rows: nextRows });
        }
      }
    } catch {
    } finally {
      fetchingRef.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const cached = await readIdbReportCache();
      if (cancelled) return;
      if (cached && cached.rows.length > 0) {
        rowsRef.current = cached.rows;
        lastSyncedAtRef.current = cached.lastSyncedAt || "";
        setRows(cached.rows);
      }
      if (!hasAutoSyncedThisSession) {
        hasAutoSyncedThisSession = true;
        await fetchReport(false, cached?.lastSyncedAt || "");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filterOptions = useMemo(() => {
    const uniq = (arr) =>
      Array.from(new Set(arr.map((v) => String(v || "").trim()).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      );
    return {
      attenders: uniq(rows.map((r) => r.attenderName)),
      callTypes: uniq(rows.map((r) => r.callType)),
      calledFors: uniq(rows.map((r) => r.calledFor)),
      callingLists: uniq(rows.map((r) => r.callingList)),
      leadOrigins: uniq(rows.map((r) => r.leadOrigin)),
      outcomes: uniq(rows.map((r) => r.outcome)),
      fuStatuses: ["Upcoming", "Overdue", "Done", "No Follow-up"],
    };
  }, [rows]);

  const applyDatePreset = (preset) => {
    setDatePreset(preset);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    if (preset === "today") {
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (preset === "month") {
      const monthStart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
      const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      setDateFrom(monthStart);
      setDateTo(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(lastDay)}`);
    } else {
      setDateFrom("");
      setDateTo("");
    }
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
      selectedAttenders.length ||
      selectedCallTypes.length ||
      selectedCalledFors.length ||
      selectedCallingLists.length ||
      selectedLeadOrigins.length ||
      selectedOutcomes.length ||
      selectedFuStatuses.length ||
      dateFrom ||
      dateTo
  );

  const clearAllFilters = () => {
    setSearch("");
    setSelectedAttenders([]);
    setSelectedCallTypes([]);
    setSelectedCalledFors([]);
    setSelectedCallingLists([]);
    setSelectedLeadOrigins([]);
    setSelectedOutcomes([]);
    setSelectedFuStatuses([]);
    setDateFrom("");
    setDateTo("");
    setDatePreset("all");
  };

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (selectedAttenders.length > 0 && !selectedAttenders.includes(r.attenderName)) return false;
      if (selectedCallTypes.length > 0 && !selectedCallTypes.includes(r.callType)) return false;
      if (selectedCalledFors.length > 0 && !selectedCalledFors.includes(r.calledFor)) return false;
      if (selectedCallingLists.length > 0 && !selectedCallingLists.includes(r.callingList)) return false;
      if (selectedLeadOrigins.length > 0 && !selectedLeadOrigins.includes(r.leadOrigin)) return false;
      if (selectedOutcomes.length > 0 && !selectedOutcomes.includes(r.outcome)) return false;
      if (selectedFuStatuses.length > 0) {
        const fuVal = r.followUpStatus || "No Follow-up";
        if (!selectedFuStatuses.includes(fuVal)) return false;
      }
      if (dateFrom || dateTo) {
        const dKey = r.date ? String(r.date).slice(0, 10) : "";
        if (dateFrom && (!dKey || dKey < dateFrom)) return false;
        if (dateTo && (!dKey || dKey > dateTo)) return false;
      }
      if (!q) return true;
      return (
        `${r.firstName} ${r.lastName}`.toLowerCase().includes(q) ||
        String(r.phoneNumber || "").toLowerCase().includes(q) ||
        String(r.callingList || "").toLowerCase().includes(q) ||
        String(r.calledFor || "").toLowerCase().includes(q) ||
        String(r.notes || "").toLowerCase().includes(q)
      );
    });
  }, [
    rows,
    search,
    selectedAttenders,
    selectedCallTypes,
    selectedCalledFors,
    selectedCallingLists,
    selectedLeadOrigins,
    selectedOutcomes,
    selectedFuStatuses,
    dateFrom,
    dateTo,
  ]);

  const metrics = useMemo(() => {
    let sales = 0;
    let reminder = 0;
    let fuDone = 0;
    let fuPending = 0;
    const byAttender = new Map();
    const byOutcome = new Map();

    for (const r of filteredRows) {
      const isReminder = String(r.callType).toLowerCase().includes("reminder");
      if (isReminder) reminder += 1;
      else sales += 1;

      if (r.followUpStatus === "Done") fuDone += 1;
      else if (r.followUpStatus === "Overdue" || r.followUpStatus === "Upcoming") fuPending += 1;

      const att = r.attenderName || "Unassigned";
      const curAtt = byAttender.get(att) || {
        name: att,
        total: 0,
        Sales: 0,
        Reminder: 0,
        upcoming: 0,
        overdue: 0,
        done: 0,
        noFollowUp: 0,
      };
      curAtt.total += 1;
      if (isReminder) curAtt.Reminder += 1;
      else curAtt.Sales += 1;
      if (r.followUpStatus === "Upcoming") curAtt.upcoming += 1;
      else if (r.followUpStatus === "Overdue") curAtt.overdue += 1;
      else if (r.followUpStatus === "Done") curAtt.done += 1;
      else curAtt.noFollowUp += 1;
      byAttender.set(att, curAtt);

      const out = r.outcome || "Unset";
      byOutcome.set(out, (byOutcome.get(out) || 0) + 1);
    }

    const attenderSummary = Array.from(byAttender.values()).sort((a, b) => b.total - a.total);

    return {
      total: filteredRows.length,
      sales,
      reminder,
      fuDone,
      fuPending,
      attenderSummary,
      attenderChart: attenderSummary.slice(0, 10),
      outcomeChart: Array.from(byOutcome.entries())
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 7),
    };
  }, [filteredRows]);

  const handleAdminUpdateEntry = async (entryId, patch) => {
    const res = await fetch("/api/tejsevak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "updateEntry", entryId, patch }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "Failed to update entry");
    }
    const todayKey = new Date().toISOString().slice(0, 10);
    const hasFu = Boolean(patch.callbackDate || patch.callbackTime || patch.outcome === "Next Time");
    const fuDone = patch.followUpDone === "Yes";
    const fuStatus = !hasFu ? "" : fuDone ? "Done" : patch.callbackDate && patch.callbackDate < todayKey ? "Overdue" : "Upcoming";

    const updateRowsList = (list) =>
      list.map((r) => (r.id === entryId ? { ...r, ...patch, followUpStatus: fuStatus } : r));

    setRows((prev) => {
      const next = updateRowsList(prev);
      void writeIdbReportCache({ lastSyncedAt: lastSyncedAtRef.current, rows: next });
      return next;
    });
    setInspectModal((prev) => {
      if (!prev) return null;
      const nextItems = updateRowsList(prev.items || []);
      const nextActive = prev.activeItem?.id === entryId ? { ...prev.activeItem, ...patch, followUpStatus: fuStatus } : prev.activeItem;
      return { ...prev, items: nextItems, activeItem: nextActive };
    });
  };

  const handleAdminDeleteEntry = async (entryId) => {
    const res = await fetch("/api/tejsevak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "deleteEntry", entryId, deletedBy: "Admin" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || "Failed to delete entry");
    }
    setRows((prev) => {
      const next = prev.filter((r) => r.id !== entryId);
      void writeIdbReportCache({ lastSyncedAt: lastSyncedAtRef.current, rows: next });
      return next;
    });
    setInspectModal((prev) => {
      if (!prev) return null;
      const nextItems = (prev.items || []).filter((r) => r.id !== entryId);
      if (nextItems.length === 0) return null;
      return { ...prev, items: nextItems, activeItem: null };
    });
  };

  const handleExportExcel = () => {
    const kpiSheetRows = metrics.attenderSummary.map((a) => ({
      "TejSevak Name": a.name,
      "Total Calls": a.total,
      "Sales Calls": a.Sales,
      "Reminder Calls": a.Reminder,
      Upcoming: a.upcoming,
      Overdue: a.overdue,
      "Follow-up Done": a.done,
      "No Follow-up": a.noFollowUp,
    }));
    const sheetRows = filteredRows.map((r) => ({
      "Attender Name": r.attenderName,
      Date: formatShortDate(r.date),
      "Call Type": r.callType,
      "First Name": r.firstName,
      "Last Name": r.lastName,
      "Phone Number": r.phoneNumber,
      City: r.city,
      State: r.state,
      "Called For": r.calledFor,
      "Calling List": r.callingList,
      "Lead Origin": r.leadOrigin,
      "Call Outcome": r.outcome,
      "Follow-up Date": r.callbackDate,
      "Follow-up Time": r.callbackTime,
      "Follow-up Done": r.followUpDone,
      "Follow-up Status": r.followUpStatus,
      Notes: r.notes,
    }));
    const wb = XLSX.utils.book_new();
    const kpiWs = XLSX.utils.json_to_sheet(kpiSheetRows);
    const logsWs = XLSX.utils.json_to_sheet(sheetRows);
    XLSX.utils.book_append_sheet(wb, kpiWs, "KPI Summary");
    XLSX.utils.book_append_sheet(wb, logsWs, "Call Logs");
    XLSX.writeFile(wb, `TejSevak_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <PhoneCall size={17} />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">TejSevak Workspace</h2>
            <p className="text-xs text-slate-500">
              KPI summary, Excel call logs &amp; TejSevak Admin controls
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setSubTab("kpi")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                subTab === "kpi"
                  ? "bg-white text-emerald-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <BarChart3 size={14} />
              <span>KPI Summary</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("sheet")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                subTab === "sheet"
                  ? "bg-white text-emerald-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileSpreadsheet size={14} />
              <span>Excel Sheet</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab("admin")}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition ${
                subTab === "admin"
                  ? "bg-white text-emerald-700 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Settings size={14} />
              <span>TejSevak Admin</span>
            </button>
          </div>
        </div>
      </div>

      {subTab !== "admin" && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <MultiSelect
              placeholder="TejSevaks"
              allLabel="All TejSevaks"
              options={filterOptions.attenders}
              selected={selectedAttenders}
              onChange={setSelectedAttenders}
            />
            <MultiSelect
              placeholder="Call Type"
              allLabel="All Call Types"
              options={filterOptions.callTypes}
              selected={selectedCallTypes}
              onChange={setSelectedCallTypes}
            />
            <MultiSelect
              placeholder="Called For"
              allLabel="All Called For"
              options={filterOptions.calledFors}
              selected={selectedCalledFors}
              onChange={setSelectedCalledFors}
            />
            <MultiSelect
              placeholder="Calling List"
              allLabel="All Calling Lists"
              options={filterOptions.callingLists}
              selected={selectedCallingLists}
              onChange={setSelectedCallingLists}
            />
            <MultiSelect
              placeholder="Lead Origin"
              allLabel="All Lead Origins"
              options={filterOptions.leadOrigins}
              selected={selectedLeadOrigins}
              onChange={setSelectedLeadOrigins}
            />
            <MultiSelect
              placeholder="Call Outcome"
              allLabel="All Outcomes"
              options={filterOptions.outcomes}
              selected={selectedOutcomes}
              onChange={setSelectedOutcomes}
            />
            <MultiSelect
              placeholder="Follow-up Status"
              allLabel="All Statuses"
              options={filterOptions.fuStatuses}
              selected={selectedFuStatuses}
              onChange={setSelectedFuStatuses}
            />
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                DATE RANGE:
              </span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setDatePreset("custom");
                }}
                className="h-[32px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setDatePreset("custom");
                }}
                className="h-[32px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={() => applyDatePreset("today")}
                className={`h-[32px] px-3 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                  datePreset === "today"
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("month")}
                className={`h-[32px] px-3 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                  datePreset === "month"
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                This Month
              </button>
              <button
                type="button"
                onClick={() => applyDatePreset("all")}
                className={`h-[32px] px-3 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                  datePreset === "all"
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
              >
                All
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="text-xs font-medium text-slate-500 tabular-nums">
                {filteredRows.length} of {rows.length} entries
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="h-[30px] px-2.5 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Clear Filters
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === "admin" ? (
        <div className="flex flex-col h-[calc(100vh-210px)] min-h-[540px] bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
          <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              Live TejSevak Admin (Scripts, Accounts &amp; Dropdown Options)
            </span>
            <a
              href={adminUrl.replace("?embed=admin", "")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700"
            >
              <span>Open Full Screen</span>
              <ExternalLink size={12} />
            </a>
          </div>
          <iframe
            title="TejSevak Admin"
            src={adminUrl}
            className="w-full flex-1 border-0 bg-[#F4F8F5]"
          />
        </div>
      ) : subTab === "kpi" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={loading || refreshCooldown > 0}
              onClick={() => void fetchReport(true)}
              className="h-[34px] px-3 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw size={13} className={loading ? "animate-spin text-emerald-700" : ""} />
              <span>{refreshCooldown > 0 ? `Refresh (${refreshCooldown}s)` : "Refresh"}</span>
            </button>
            <button
              type="button"
              disabled={filteredRows.length === 0}
              onClick={handleExportExcel}
              className="h-[34px] px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Download size={13} />
              <span>Export KPI &amp; Logs</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <button
              type="button"
              onClick={() => openInspectList("Total Calls", "All filtered TejSevak call entries", filteredRows)}
              className="text-left bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl p-3.5 shadow-2xs transition cursor-pointer"
            >
              <p className="text-[11px] font-semibold text-slate-500 uppercase">Total Calls</p>
              <p className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">{metrics.total}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                openInspectList(
                  "Sales Calls",
                  "Filtered TejSevak sales call entries",
                  filteredRows.filter((r) => !String(r.callType).toLowerCase().includes("reminder"))
                )
              }
              className="text-left bg-white hover:bg-emerald-50/50 border border-slate-200 hover:border-emerald-300 rounded-xl p-3.5 shadow-2xs transition cursor-pointer"
            >
              <p className="text-[11px] font-semibold text-emerald-700 uppercase">Sales Calls</p>
              <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{metrics.sales}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                openInspectList(
                  "Reminder Calls",
                  "Filtered TejSevak reminder call entries",
                  filteredRows.filter((r) => String(r.callType).toLowerCase().includes("reminder"))
                )
              }
              className="text-left bg-white hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-300 rounded-xl p-3.5 shadow-2xs transition cursor-pointer"
            >
              <p className="text-[11px] font-semibold text-indigo-700 uppercase">Reminder Calls</p>
              <p className="text-2xl font-bold text-indigo-700 mt-1 tabular-nums">{metrics.reminder}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                openInspectList(
                  "Follow-up Pending",
                  "Upcoming and Overdue follow-up calls",
                  filteredRows.filter((r) => r.followUpStatus === "Upcoming" || r.followUpStatus === "Overdue")
                )
              }
              className="text-left bg-white hover:bg-amber-50/50 border border-slate-200 hover:border-amber-300 rounded-xl p-3.5 shadow-2xs transition cursor-pointer"
            >
              <p className="text-[11px] font-semibold text-amber-700 uppercase">Follow-up Pending</p>
              <p className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{metrics.fuPending}</p>
            </button>
            <button
              type="button"
              onClick={() =>
                openInspectList(
                  "Follow-up Done",
                  "Completed follow-up calls",
                  filteredRows.filter((r) => r.followUpStatus === "Done")
                )
              }
              className="text-left bg-white hover:bg-teal-50/50 border border-slate-200 hover:border-teal-300 rounded-xl p-3.5 shadow-2xs transition cursor-pointer col-span-2 sm:col-span-1"
            >
              <p className="text-[11px] font-semibold text-teal-700 uppercase">Follow-up Done</p>
              <p className="text-2xl font-bold text-teal-700 mt-1 tabular-nums">{metrics.fuDone}</p>
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users size={15} className="text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-800">TejSevak Performance KPI</h3>
              </div>
              <span className="text-xs text-slate-500">
                {metrics.attenderSummary.length} TejSevaks
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                  <tr>
                    <th className="px-3.5 py-2.5 font-bold border-r border-slate-200">TejSevak Name</th>
                    <th className="px-3.5 py-2.5 font-bold text-right border-r border-slate-200">Total Calls</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-emerald-700 border-r border-slate-200">Sales Calls</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-indigo-700 border-r border-slate-200">Reminder Calls</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-amber-700 border-r border-slate-200">Upcoming</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-red-700 border-r border-slate-200">Overdue</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-teal-700 border-r border-slate-200">Done</th>
                    <th className="px-3.5 py-2.5 font-bold text-right text-slate-600">No Follow-up</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {metrics.attenderSummary.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No TejSevak call data yet
                      </td>
                    </tr>
                  ) : (
                    <>
                      {metrics.attenderSummary.map((a) => {
                        const attenderRows = filteredRows.filter(
                          (r) => (r.attenderName || "Unassigned") === a.name
                        );
                        return (
                        <tr key={a.name} className="hover:bg-slate-50">
                          <td
                            onClick={() => openInspectList(`${a.name} — All Calls`, `All ${a.total} calls by ${a.name}`, attenderRows)}
                            className="px-3.5 py-2.5 font-semibold text-slate-900 border-r border-slate-100 cursor-pointer hover:underline"
                          >
                            {a.name}
                          </td>
                          <td
                            onClick={() => openInspectList(`${a.name} — Total Calls`, `${a.total} total calls`, attenderRows)}
                            className="px-3.5 py-2.5 text-right font-bold text-slate-900 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-slate-100"
                          >
                            {a.total}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — Sales Calls`,
                                `${a.Sales} sales calls`,
                                attenderRows.filter((r) => !String(r.callType).toLowerCase().includes("reminder"))
                              )
                            }
                            className="px-3.5 py-2.5 text-right font-semibold text-emerald-700 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-emerald-50"
                          >
                            {a.Sales}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — Reminder Calls`,
                                `${a.Reminder} reminder calls`,
                                attenderRows.filter((r) => String(r.callType).toLowerCase().includes("reminder"))
                              )
                            }
                            className="px-3.5 py-2.5 text-right font-semibold text-indigo-700 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-indigo-50"
                          >
                            {a.Reminder}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — Upcoming Follow-ups`,
                                `${a.upcoming} upcoming follow-up calls`,
                                attenderRows.filter((r) => r.followUpStatus === "Upcoming")
                              )
                            }
                            className="px-3.5 py-2.5 text-right font-semibold text-amber-700 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-amber-50"
                          >
                            {a.upcoming}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — Overdue Follow-ups`,
                                `${a.overdue} overdue follow-up calls`,
                                attenderRows.filter((r) => r.followUpStatus === "Overdue")
                              )
                            }
                            className="px-3.5 py-2.5 text-right font-semibold text-red-700 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-red-50"
                          >
                            {a.overdue}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — Follow-up Done`,
                                `${a.done} completed follow-up calls`,
                                attenderRows.filter((r) => r.followUpStatus === "Done")
                              )
                            }
                            className="px-3.5 py-2.5 text-right font-semibold text-teal-700 tabular-nums border-r border-slate-100 cursor-pointer hover:bg-teal-50"
                          >
                            {a.done}
                          </td>
                          <td
                            onClick={() =>
                              openInspectList(
                                `${a.name} — No Follow-up`,
                                `${a.noFollowUp} calls without follow-up`,
                                attenderRows.filter(
                                  (r) =>
                                    r.followUpStatus !== "Upcoming" &&
                                    r.followUpStatus !== "Overdue" &&
                                    r.followUpStatus !== "Done"
                                )
                              )
                            }
                            className="px-3.5 py-2.5 text-right text-slate-600 tabular-nums cursor-pointer hover:bg-slate-100"
                          >
                            {a.noFollowUp}
                          </td>
                        </tr>
                        );
                      })}
                      <tr className="bg-slate-100 font-bold border-t-2 border-slate-200">
                        <td
                          onClick={() => openInspectList("All TejSevaks — Total Calls", "All filtered call entries", filteredRows)}
                          className="px-3.5 py-2.5 text-slate-900 border-r border-slate-200 cursor-pointer hover:underline"
                        >
                          Total
                        </td>
                        <td
                          onClick={() => openInspectList("Total Calls", `${metrics.total} total calls`, filteredRows)}
                          className="px-3.5 py-2.5 text-right text-slate-900 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-slate-200/70"
                        >
                          {metrics.total}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total Sales Calls",
                              `${metrics.sales} sales calls`,
                              filteredRows.filter((r) => !String(r.callType).toLowerCase().includes("reminder"))
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-emerald-700 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-emerald-100/70"
                        >
                          {metrics.sales}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total Reminder Calls",
                              `${metrics.reminder} reminder calls`,
                              filteredRows.filter((r) => String(r.callType).toLowerCase().includes("reminder"))
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-indigo-700 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-indigo-100/70"
                        >
                          {metrics.reminder}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total Upcoming Follow-ups",
                              "All upcoming follow-up calls",
                              filteredRows.filter((r) => r.followUpStatus === "Upcoming")
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-amber-700 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-amber-100/70"
                        >
                          {metrics.attenderSummary.reduce((s, a) => s + a.upcoming, 0)}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total Overdue Follow-ups",
                              "All overdue follow-up calls",
                              filteredRows.filter((r) => r.followUpStatus === "Overdue")
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-red-700 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-red-100/70"
                        >
                          {metrics.attenderSummary.reduce((s, a) => s + a.overdue, 0)}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total Follow-up Done",
                              "All completed follow-up calls",
                              filteredRows.filter((r) => r.followUpStatus === "Done")
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-teal-700 tabular-nums border-r border-slate-200 cursor-pointer hover:bg-teal-100/70"
                        >
                          {metrics.fuDone}
                        </td>
                        <td
                          onClick={() =>
                            openInspectList(
                              "Total No Follow-up",
                              "All calls without follow-up",
                              filteredRows.filter(
                                (r) =>
                                  r.followUpStatus !== "Upcoming" &&
                                  r.followUpStatus !== "Overdue" &&
                                  r.followUpStatus !== "Done"
                              )
                            )
                          }
                          className="px-3.5 py-2.5 text-right text-slate-700 tabular-nums cursor-pointer hover:bg-slate-200/70"
                        >
                          {metrics.attenderSummary.reduce((s, a) => s + a.noFollowUp, 0)}
                        </td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <div className="flex items-center gap-2 mb-3">
                <Users size={15} className="text-emerald-700" />
                <h3 className="text-sm font-bold text-slate-800">Calls by TejSevak</h3>
              </div>
              {metrics.attenderChart.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
                  No TejSevak call data yet
                </div>
              ) : (
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.attenderChart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar
                        dataKey="Sales"
                        stackId="a"
                        fill="#10b981"
                        radius={[0, 0, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data) => {
                          const attName = data?.name || data?.payload?.name;
                          if (!attName) return;
                          openInspectList(
                            `${attName} — Sales Calls`,
                            `Sales calls logged by ${attName}`,
                            filteredRows.filter(
                              (r) =>
                                (r.attenderName || "Unassigned") === attName &&
                                !String(r.callType).toLowerCase().includes("reminder")
                            )
                          );
                        }}
                      />
                      <Bar
                        dataKey="Reminder"
                        stackId="a"
                        fill="#6366f1"
                        radius={[4, 4, 0, 0]}
                        className="cursor-pointer"
                        onClick={(data) => {
                          const attName = data?.name || data?.payload?.name;
                          if (!attName) return;
                          openInspectList(
                            `${attName} — Reminder Calls`,
                            `Reminder calls logged by ${attName}`,
                            filteredRows.filter(
                              (r) =>
                                (r.attenderName || "Unassigned") === attName &&
                                String(r.callType).toLowerCase().includes("reminder")
                            )
                          );
                        }}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
              <div className="flex items-center gap-2 mb-3">
                <BarChart3 size={15} className="text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-800">Call Outcomes</h3>
              </div>
              {metrics.outcomeChart.length === 0 ? (
                <div className="h-[220px] flex items-center justify-center text-xs text-slate-400">
                  No outcome data yet
                </div>
              ) : (
                <div className="h-[220px] flex items-center gap-3">
                  <div className="flex-1 h-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={metrics.outcomeChart}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={45}
                          outerRadius={78}
                          paddingAngle={2}
                          className="cursor-pointer"
                          onClick={(entry) => {
                            const outcomeName = entry?.name || entry?.payload?.name;
                            if (!outcomeName) return;
                            openInspectList(
                              `Call Outcome — ${outcomeName}`,
                              `${entry?.value || 0} calls with outcome "${outcomeName}"`,
                              filteredRows.filter((r) => (r.outcome || "Unspecified") === outcomeName)
                            );
                          }}
                        >
                          {metrics.outcomeChart.map((_, i) => (
                            <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="w-[140px] space-y-1.5 text-xs">
                    {metrics.outcomeChart.map((item, i) => (
                      <button
                        type="button"
                        key={item.name}
                        onClick={() =>
                          openInspectList(
                            `Call Outcome — ${item.name}`,
                            `${item.value} calls with outcome "${item.name}"`,
                            filteredRows.filter((r) => (r.outcome || "Unspecified") === item.name)
                          )
                        }
                        className="w-full flex items-center justify-between gap-1.5 hover:bg-slate-100 rounded px-1 py-0.5 cursor-pointer text-left"
                      >
                        <span className="flex items-center gap-1.5 truncate text-slate-700">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                          />
                          <span className="truncate">{item.name}</span>
                        </span>
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {item.value}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">

          <div
            className={
              isSheetExpanded
                ? "fixed inset-3 z-50 bg-white border border-slate-300 rounded-xl shadow-2xl flex flex-col overflow-hidden"
                : "bg-white border border-slate-200 rounded-xl shadow-2xs flex flex-col h-[calc(100vh-145px)] min-h-[520px] overflow-hidden"
            }
          >
            <div className="p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
                <div className="relative flex-1 min-w-[200px] max-w-[320px]">
                  <Search size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search name, phone, calling list, notes..."
                    className="w-full h-[34px] pl-8 pr-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-800"
                  />
                </div>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="h-[34px] px-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={loading || refreshCooldown > 0}
                  onClick={() => void fetchReport(true)}
                  className="h-[34px] px-3 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <RefreshCw size={13} className={loading ? "animate-spin text-emerald-700" : ""} />
                  <span>{refreshCooldown > 0 ? `Refresh (${refreshCooldown}s)` : "Refresh"}</span>
                </button>
                <button
                  type="button"
                  disabled={filteredRows.length === 0}
                  onClick={handleExportExcel}
                  className="h-[34px] px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                >
                  <Download size={13} />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsSheetExpanded((prev) => !prev)}
                  title={isSheetExpanded ? "Exit full screen" : "Enlarge Excel sheet"}
                  className="h-[34px] px-2.5 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSheetExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  <span>{isSheetExpanded ? "Shrink" : "Enlarge"}</span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-700 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    {[
                      "Attender Name",
                      "Date",
                      "Call Type",
                      "First Name",
                      "Last Name",
                      "Phone Number",
                      "City",
                      "State",
                      "Called For",
                      "Calling List",
                      "Lead Origin",
                      "Call Outcome",
                      "Follow-up Date",
                      "Follow-up Time",
                      "Follow-up Done",
                      "Follow-up Status",
                      "Notes",
                    ].map((h) => (
                      <th
                        key={h}
                        className="px-3 py-2.5 font-bold whitespace-nowrap border-r border-slate-200 last:border-r-0"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredRows.length === 0 ? (
                    <tr>
                      <td colSpan={17} className="px-4 py-10 text-center text-slate-400">
                        No TejSevak call entries match your filters.
                      </td>
                    </tr>
                  ) : (
                    filteredRows.map((r) => {
                      const rowTint =
                        r.followUpStatus === "Done"
                          ? "bg-emerald-100/75 hover:bg-emerald-100"
                          : r.followUpStatus === "Overdue"
                            ? "bg-red-100/75 hover:bg-red-100"
                            : r.followUpStatus === "Upcoming"
                              ? "bg-amber-100/75 hover:bg-amber-100"
                              : "bg-white hover:bg-slate-50";
                      return (
                      <tr
                        key={r.id}
                        onClick={() => openInspectItem(r)}
                        title="Click to inspect call details"
                        className={`${rowTint} transition-colors cursor-pointer`}
                      >
                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap border-r border-slate-100">
                          {r.attenderName || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-600 whitespace-nowrap tabular-nums border-r border-slate-100">
                          {formatShortDate(r.date)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap border-r border-slate-100">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                              String(r.callType).includes("Reminder")
                                ? "bg-indigo-50 text-indigo-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {r.callType}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap border-r border-slate-100">
                          {r.firstName || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap border-r border-slate-100">
                          {r.lastName || "—"}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap tabular-nums border-r border-slate-100">
                          {r.phoneNumber || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.city || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.state || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.calledFor || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.callingList || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.leadOrigin || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap border-r border-slate-100">
                          {r.outcome || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap tabular-nums border-r border-slate-100">
                          {r.callbackDate || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.callbackTime || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.followUpDone || "—"}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap border-r border-slate-100">
                          {r.followUpStatus ? (
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                r.followUpStatus === "Done"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : r.followUpStatus === "Overdue"
                                    ? "bg-red-100 text-red-700"
                                    : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {r.followUpStatus}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 max-w-[240px] truncate" title={r.notes}>
                          {r.notes || "—"}
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {inspectModal && (
        <TejSevakInspectDialog
          modal={inspectModal}
          onClose={() => setInspectModal(null)}
          onSelectItem={(item) =>
            setInspectModal((prev) => (prev ? { ...prev, activeItem: item } : null))
          }
          onBackToList={() =>
            setInspectModal((prev) => (prev ? { ...prev, activeItem: null } : null))
          }
          onUpdateEntry={handleAdminUpdateEntry}
          onDeleteEntry={handleAdminDeleteEntry}
        />
      )}
    </div>
  );
}

function TejSevakInspectDialog({
  modal,
  onClose,
  onSelectItem,
  onBackToList,
  onUpdateEntry,
  onDeleteEntry,
}) {
  const [query, setQuery] = useState("");
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState("");

  const items = modal?.items || [];
  const activeItem = modal?.activeItem || null;

  useEffect(() => {
    setIsEditing(false);
    setConfirmDelete(false);
    setActionError("");
    setEditDraft(activeItem ? { ...activeItem } : null);
  }, [activeItem?.id]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((r) =>
      `${r.firstName || ""} ${r.lastName || ""} ${r.phoneNumber || ""} ${r.attenderName || ""} ${r.callingList || ""} ${r.calledFor || ""} ${r.outcome || ""} ${r.notes || ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [items, query]);

  const handleExportInspected = () => {
    const exportRows = visibleItems.map((r) => ({
      "Attender Name": r.attenderName,
      Date: formatShortDate(r.date),
      "Call Type": r.callType,
      "First Name": r.firstName,
      "Last Name": r.lastName,
      "Phone Number": r.phoneNumber,
      City: r.city,
      State: r.state,
      "Called For": r.calledFor,
      "Calling List": r.callingList,
      "Lead Origin": r.leadOrigin,
      "Call Outcome": r.outcome,
      "Follow-up Date": r.callbackDate,
      "Follow-up Time": r.callbackTime,
      "Follow-up Done": r.followUpDone,
      "Follow-up Status": r.followUpStatus,
      Notes: r.notes,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportRows);
    XLSX.utils.book_append_sheet(wb, ws, "Inspected Calls");
    XLSX.writeFile(wb, `TejSevak_Inspect_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleCopyPhone = async (phone) => {
    if (!phone) return;
    try {
      await navigator.clipboard.writeText(String(phone));
      setCopiedPhone(true);
      setTimeout(() => setCopiedPhone(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {activeItem && items.length > 1 && (
              <button
                type="button"
                onClick={onBackToList}
                className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer shrink-0"
                title="Back to list"
              >
                <ArrowLeft size={15} />
              </button>
            )}
            <div className="min-w-0">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2 truncate">
                <Eye size={16} className="text-emerald-700 shrink-0" />
                <span className="truncate">{modal.title}</span>
                {!activeItem && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                    {visibleItems.length}
                  </span>
                )}
              </h3>
              {modal.subtitle && (
                <p className="text-xs text-slate-500 mt-0.5 truncate">{modal.subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeItem && !isEditing && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditDraft({ ...activeItem });
                    setIsEditing(true);
                    setConfirmDelete(false);
                    setActionError("");
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Pencil size={13} />
                  <span>Edit</span>
                </button>
                {confirmDelete ? (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={async () => {
                        setSaving(true);
                        setActionError("");
                        try {
                          await onDeleteEntry(activeItem.id);
                        } catch (err) {
                          setActionError(err?.message || "Delete failed");
                        } finally {
                          setSaving(false);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {saving ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={13} />
                    <span>Delete</span>
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer shrink-0"
              title="Close dialog"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {actionError && (
          <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 font-medium">
            {actionError}
          </div>
        )}

        {activeItem && isEditing && editDraft ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              setActionError("");
              try {
                await onUpdateEntry(activeItem.id, editDraft);
                setIsEditing(false);
              } catch (err) {
                setActionError(err?.message || "Save failed");
              } finally {
                setSaving(false);
              }
            }}
            className="p-5 overflow-y-auto space-y-4 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {[
                { key: "attenderName", label: "TejSevak Name" },
                { key: "callType", label: "Call Type", options: ["Sales Call", "Reminder Call", "Sales Follow-up", "Reminder Follow-up"] },
                { key: "firstName", label: "First Name" },
                { key: "lastName", label: "Last Name" },
                { key: "phoneNumber", label: "Phone Number" },
                { key: "city", label: "City" },
                { key: "state", label: "State" },
                { key: "calledFor", label: "Called For" },
                { key: "callingList", label: "Calling List" },
                { key: "leadOrigin", label: "Lead Origin" },
                { key: "outcome", label: "Call Outcome" },
                { key: "callbackDate", label: "Follow-up Date", type: "date" },
                { key: "callbackTime", label: "Follow-up Time" },
                { key: "followUpDone", label: "Follow-up Done", options: ["", "No", "Yes"] },
              ].map((f) => (
                <div key={f.key} className="space-y-1">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {f.label}
                  </label>
                  {f.options ? (
                    <select
                      value={editDraft[f.key] || ""}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="w-full h-[34px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900"
                    >
                      {f.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt || "—"}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type || "text"}
                      value={editDraft[f.key] || ""}
                      onChange={(e) => setEditDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="w-full h-[34px] px-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Notes
              </label>
              <textarea
                rows={3}
                value={editDraft.notes || ""}
                onChange={(e) => setEditDraft((prev) => ({ ...prev, notes: e.target.value }))}
                className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="h-[34px] px-3 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-[34px] px-3.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Save size={13} />
                <span>{saving ? "Saving..." : "Save Changes"}</span>
              </button>
            </div>
          </form>
        ) : activeItem ? (
          <div className="p-5 overflow-y-auto space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {[
                { label: "TejSevak Name", value: activeItem.attenderName || "—" },
                { label: "Call Date", value: formatShortDate(activeItem.date) },
                { label: "Call Type", value: activeItem.callType || "—" },
                { label: "First Name", value: activeItem.firstName || "—" },
                { label: "Last Name", value: activeItem.lastName || "—" },
                {
                  label: "Phone Number",
                  value: activeItem.phoneNumber || "—",
                  phone: activeItem.phoneNumber,
                },
                { label: "City", value: activeItem.city || "—" },
                { label: "State", value: activeItem.state || "—" },
                { label: "Called For", value: activeItem.calledFor || "—" },
                { label: "Calling List", value: activeItem.callingList || "—" },
                { label: "Lead Origin", value: activeItem.leadOrigin || "—" },
                { label: "Call Outcome", value: activeItem.outcome || "—" },
                { label: "Follow-up Date", value: activeItem.callbackDate || "—" },
                { label: "Follow-up Time", value: activeItem.callbackTime || "—" },
                { label: "Follow-up Done", value: activeItem.followUpDone || "—" },
                { label: "Follow-up Status", value: activeItem.followUpStatus || "No Follow-up" },
              ].map((field) => (
                <div
                  key={field.label}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5"
                >
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {field.label}
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="font-semibold text-slate-900 break-words">{field.value}</p>
                    {field.phone && (
                      <button
                        type="button"
                        onClick={() => void handleCopyPhone(field.phone)}
                        className="px-2 py-1 rounded-md bg-white border border-slate-200 text-slate-600 hover:text-emerald-700 hover:border-emerald-300 inline-flex items-center gap-1 text-[11px] font-semibold cursor-pointer shrink-0"
                        title="Copy phone number"
                      >
                        {copiedPhone ? <Check size={12} className="text-emerald-700" /> : <Copy size={12} />}
                        <span>{copiedPhone ? "Copied" : "Copy"}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Notes</p>
              <p className="mt-1.5 text-slate-800 whitespace-pre-wrap leading-relaxed">
                {activeItem.notes || "No notes recorded."}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="px-4 py-2.5 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="relative flex-1 min-w-[200px] max-w-[340px]">
                <Search size={14} className="text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search inside inspected calls..."
                  className="w-full h-[34px] pl-8 pr-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800"
                />
              </div>
              <button
                type="button"
                disabled={visibleItems.length === 0}
                onClick={handleExportInspected}
                className="h-[34px] px-3 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                <Download size={13} />
                <span>Export Excel</span>
              </button>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-100 text-slate-700 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    {[
                      "Attender",
                      "Date",
                      "Call Type",
                      "Name",
                      "Phone",
                      "Called For",
                      "Calling List",
                      "Outcome",
                      "Follow-up",
                      "Notes",
                    ].map((h) => (
                      <th key={h} className="px-3 py-2 font-bold whitespace-nowrap border-r border-slate-200 last:border-r-0">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {visibleItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-10 text-center text-slate-400">
                        No matching call entries.
                      </td>
                    </tr>
                  ) : (
                    visibleItems.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => onSelectItem(r)}
                        title="Click to view full call details"
                        className="hover:bg-slate-50 cursor-pointer transition-colors"
                      >
                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap border-r border-slate-100">
                          {r.attenderName || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-600 whitespace-nowrap tabular-nums border-r border-slate-100">
                          {formatShortDate(r.date)}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap border-r border-slate-100">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                              String(r.callType).includes("Reminder")
                                ? "bg-indigo-50 text-indigo-700"
                                : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {r.callType}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap border-r border-slate-100">
                          {`${r.firstName || ""} ${r.lastName || ""}`.trim() || "—"}
                        </td>
                        <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap tabular-nums border-r border-slate-100">
                          {r.phoneNumber || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.city || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.state || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.calledFor || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-700 whitespace-nowrap border-r border-slate-100">
                          {r.callingList || "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap border-r border-slate-100">
                          {r.outcome || "—"}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap border-r border-slate-100">
                          {r.followUpStatus ? (
                            <span
                              className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                                r.followUpStatus === "Done"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : r.followUpStatus === "Overdue"
                                    ? "bg-red-100 text-red-700"
                                    : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {r.followUpStatus}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600 max-w-[200px] truncate">
                          {r.notes || "—"}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
