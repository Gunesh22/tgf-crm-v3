import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { toast } from "react-hot-toast";
import { BarChart3, Download, Loader2, Search, X, ChevronDown, Check, Eye } from "lucide-react";
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from "recharts";
import { COLORS, createStyledWorkbook, downloadStyledWorkbook, appendSectionSheet, CONNECTED_STATUSES, NOT_CONNECTED_STATUSES, parseTimestamp, getCanonicalStatus, getCanonicalStage, renderVal, isStageNurtureInterested, isStageRegisteredWon, getLocalDateStr, getCanonicalPhysicalCalls, getCanonicalRegistrations, getCanonicalStage6People, getContactPhone, getContactKhoji, formatDateTimeNoSeconds, getContactLeadOrigin, getContactSource, sanitizeSource } from "../utils.jsx";
import { getComparisonWindow, computeTrend } from "../utils/periodComparison.js";
import { useDeferredPeriodStats } from "../hooks/useDeferredPeriodStats.js";
import { TrendBadge } from "./TrendBadge.jsx";
import { AnimatedNumber } from "./AnimatedNumber.jsx";
import { groupRegistrationsTogether, getRegistrationUniqueKey } from "../../../utils/registrationEngine.js";
import { GroupMemberBadge, GroupViaLabel, getGroupRowClass } from "../../../components/ui/GroupMemberBadge.jsx";
import { isKhojiAffirmative, isKhojiNegative, resolveLeadOriginOptions, resolveCurrentSourceOptions } from "../../attender/utils.js";
import { fetchAPI } from "../../../lib/db.js";
import { useAuth } from "../../../context/AuthContext";
import { getAllPresets } from "../../../utils/presetEngine.js";
import { PresetBarWidget } from "./PresetBarWidget.jsx";
import { PresetSummaryCards } from "./PresetSummaryCards.jsx";
import { PresetBuilderModal } from "./PresetBuilderModal.jsx";
import { InspectModal } from "./inspect-modal";
import { MultiSelect } from "../../../components/ui/MultiSelect";

// ── Main Dashboard ─────────────────────────────────────────────────────────
export default function DashboardTab({
  programs,
  attenders,
  settingsOptions = { statusOptions: [], sourceOptions: [], calledForOptions: [] },
  callLogs = [],
  allCallLogs,
  registrations = [],
  callLogsLoading = false,
  secondsAgo = 0,
  nextFetchIn = 45,
  lastSyncedAt,
  selectedMonth,
  setSelectedMonth
}) {
  const { user } = useAuth();
  const todayStr = getLocalDateStr();

  const [isExporting, setIsExporting] = useState(false);
  const [selectedProgramIds, setSelectedProgramIds] = useState([]); // empty = ALL
  const [selectedAttenderIds, setSelectedAttenderIds] = useState([]); // empty = ALL
  const [selectedLeadOrigins, setSelectedLeadOrigins] = useState([]);
  const [selectedSources, setSelectedSources] = useState([]);
  const [selectedCalledFors, setSelectedCalledFors] = useState([]);
  const [selectedStatuses, setSelectedStatuses] = useState([]);
  const [selectedCallTypes, setSelectedCallTypes] = useState([]);
  const [selectedKhojiStatuses, setSelectedKhojiStatuses] = useState([]);
  const [sourceDimension, setSourceDimension] = useState("currentSource"); // "currentSource" | "leadOrigin"
  const currentMonthFirstDay = `${todayStr.slice(0, 7)}-01`;
  const currentMonthLastDay = (() => {
    const now = new Date();
    const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return `${todayStr.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`;
  })();

  const getMonthBounds = (mKey) => {
    if (!mKey || mKey === 'ALL') return null;
    const [yrStr, mnStr] = mKey.split('-');
    const yr = parseInt(yrStr, 10);
    const mn = parseInt(mnStr, 10);
    if (isNaN(yr) || isNaN(mn)) return null;
    const start = `${yr}-${String(mn).padStart(2, '0')}-01`;
    const lastDay = new Date(yr, mn, 0).getDate();
    const end = `${yr}-${String(mn).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { start, end };
  };

  const initialBounds = (selectedMonth && selectedMonth !== 'ALL' && getMonthBounds(selectedMonth)) || { start: currentMonthFirstDay, end: currentMonthLastDay };

  const [dateFrom, setDateFrom] = useState(initialBounds.start);
  const [dateTo, setDateTo] = useState(initialBounds.end);

  // Sync dateFrom and dateTo when parent selectedMonth changes
  useEffect(() => {
    if (!selectedMonth || selectedMonth === 'ALL') return;
    const bounds = getMonthBounds(selectedMonth);
    if (bounds && (dateFrom.slice(0, 7) !== selectedMonth || dateTo.slice(0, 7) !== selectedMonth)) {
      setDateFrom(bounds.start);
      setDateTo(bounds.end);
    }
  }, [selectedMonth]);

  // Sync parent selectedMonth when user changes dateFrom or dateTo
  useEffect(() => {
    if (!setSelectedMonth || !dateFrom || !dateTo) return;
    const sM = dateFrom.slice(0, 7);
    const eM = dateTo.slice(0, 7);
    const target = sM === eM ? sM : 'ALL';
    if (selectedMonth !== target) {
      setSelectedMonth(target);
    }
  }, [dateFrom, dateTo, selectedMonth, setSelectedMonth]);
  const [conversionSearch, setConversionSearch] = useState("");
  const [convPage, setConvPage] = useState(1);
  const [selectedAttenderDetails, setSelectedAttenderDetails] = useState(null);
  const [attenderModalSearch, setAttenderModalSearch] = useState("");
  const [selectedOperatorDetails, setSelectedOperatorDetails] = useState(null);
  const [operatorModalSearch, setOperatorModalSearch] = useState("");

  useEffect(() => {
    if (!selectedAttenderDetails && !selectedOperatorDetails) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setSelectedAttenderDetails(null);
        setSelectedOperatorDetails(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedAttenderDetails, selectedOperatorDetails]);

  const [inspectModal, setInspectModal] = useState(null); // { title: string, subtitle: string, items: Array, type: string, defaultFilter?: string }
  const [serverStats, setServerStats] = useState(null);

  // Dynamic Preset Engine State
  const [presets, setPresets] = useState(() => getAllPresets());
  const [activePresetId, setActivePresetId] = useState(null);
  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const [presetToEdit, setPresetToEdit] = useState(null);

  const activePreset = useMemo(() => {
    return presets.find(p => p.id === activePresetId) || null;
  }, [presets, activePresetId]);

  useEffect(() => {
    if (!user || user.role !== 'admin') return;
    let isCancelled = false;
    const fetchServerStats = async () => {
      try {
        const monthVal = dateFrom ? dateFrom.slice(0, 7) : 'ALL';
        const progParam = selectedProgramIds.length === 1 ? selectedProgramIds[0] : '';
        const attParam = selectedAttenderIds.length === 1 ? selectedAttenderIds[0] : '';
        const queryParams = new URLSearchParams();
        if (monthVal && monthVal !== 'ALL') queryParams.append('month', monthVal);
        if (progParam) queryParams.append('programId', progParam);
        if (attParam) queryParams.append('attenderId', attParam);
        
        const data = await fetchAPI(`/api/admin/stats?${queryParams.toString()}`);
        if (!isCancelled && data && data.success && data.stats) {
          setServerStats(data.stats);
        }
      } catch (e) {
        if (e?.message?.includes("Unauthorized") || e?.message?.includes("401")) {
          console.log("[DashboardTab] Stats auth required");
        } else {
          console.warn("[DashboardTab] Server stats fetch error:", e);
        }
      }
    };
    fetchServerStats();
    return () => { isCancelled = true; };
  }, [user, dateFrom, selectedProgramIds, selectedAttenderIds]);


  const callTypeOptions = useMemo(() => [
    { value: "incoming", label: "Incoming" },
    { value: "outgoing", label: "Outgoing" }
  ], []);

  const khojiStatusOptions = useMemo(() => [
    { value: "Yes", label: "Yes (Khoji)" },
    { value: "No", label: "No (New)" },
    { value: "Dew drop khoji", label: "Dew drop khoji" }
  ], []);

  const EXCLUDED_ATTENDER_NAMES = ["admin", "super admin", "administrator", "agent"];

  const programOptions = useMemo(() => {
    const map = new Map();

    (programs || []).forEach(p => {
      const val = String(p.id || p._id || p.key || p.name || "").trim();
      const label = String(p.name || val).trim();
      if (val) map.set(val, { value: val, label });
    });

    (callLogs || []).forEach(c => {
      if (Array.isArray(c.tags)) {
        c.tags.forEach(t => {
          const tagStr = String(t || "").trim();
          if (tagStr && !map.has(tagStr)) {
            map.set(tagStr, { value: tagStr, label: tagStr });
          }
        });
      }
      if (c.Tags) {
        String(c.Tags).split(",").forEach(t => {
          const tagStr = t.trim();
          if (tagStr && !map.has(tagStr)) {
            map.set(tagStr, { value: tagStr, label: tagStr });
          }
        });
      }
      if (c.programName) {
        const pn = String(c.programName).trim();
        if (pn && !map.has(pn)) map.set(pn, { value: pn, label: pn });
      }
      if (c.programId) {
        const pid = String(c.programId).trim();
        if (pid && !map.has(pid)) map.set(pid, { value: pid, label: pid });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [programs, callLogs]);
  const attenderOptions = attenders
    .filter(a => a.role !== 'admin' && !EXCLUDED_ATTENDER_NAMES.includes((a.name || "").toLowerCase().trim()))
    .map(a => ({ value: a.id || a._id, label: a.name }));

  const leadOriginOptions = useMemo(() => {
    const origins = new Set();
    const configOpts = resolveLeadOriginOptions(settingsOptions);
    (configOpts || []).forEach(s => {
      const sanitized = sanitizeSource(s, "");
      if (sanitized) origins.add(sanitized);
    });
    callLogs.forEach(log => {
      const val = sanitizeSource(getContactLeadOrigin(log), "");
      if (val) origins.add(val);
    });
    return Array.from(origins).sort().map(s => ({ value: s, label: s }));
  }, [callLogs, settingsOptions]);

  const sourceOptions = useMemo(() => {
    const sources = new Set();
    const configOpts = resolveCurrentSourceOptions(settingsOptions);
    (configOpts || []).forEach(s => {
      const sanitized = sanitizeSource(s, "");
      if (sanitized) sources.add(sanitized);
    });
    callLogs.forEach(log => {
      const val = sanitizeSource(getContactSource(log) || log.currentSource || log.source, "");
      if (val) sources.add(val);
    });
    return Array.from(sources).sort().map(s => ({ value: s, label: s }));
  }, [callLogs, settingsOptions]);

  const calledForOptions = useMemo(() => {
    const values = new Set();
    (settingsOptions?.calledForOptions || []).forEach(opt => {
      if (opt) {
        String(opt).split(",").map(s => s.trim()).filter(Boolean).forEach(v => values.add(v));
      }
    });
    callLogs.forEach(log => {
      const key = Object.keys(log).find(k => ["called for", "called_for", "calledfor"].includes(k.toLowerCase()));
      const val = key ? String(log[key] || "").trim() : "";
      if (val) {
        val.split(",").map(s => s.trim()).filter(Boolean).forEach(v => values.add(v));
      }
    });
    return Array.from(values).sort().map(s => ({ value: s, label: s }));
  }, [callLogs, settingsOptions]);

  const statusOptions = useMemo(() => {
    const statuses = new Set(settingsOptions?.statusOptions || []);
    callLogs.forEach(log => {
      if (log.attenderStates) {
        Object.values(log.attenderStates).forEach(state => {
          if (state.status) statuses.add(state.status);
          if (state.history) {
            state.history.forEach(h => {
              if (h.status) statuses.add(h.status);
            });
          }
        });
      }
      if (log.status) statuses.add(log.status);
      if (log.history) {
        log.history.forEach(h => {
          if (h.status) statuses.add(h.status);
        });
      }
    });
    return Array.from(statuses).sort().map(s => ({ value: s, label: s }));
  }, [callLogs, settingsOptions]);

  // Per-contact WeakMap cache so switching Dec ↔ Nov ↔ ALL never re-flattens unchanged contacts.
  const flattenedContactCacheRef = useRef(new WeakMap());

  const flattenedLogs = useMemo(() => {
    const cache = flattenedContactCacheRef.current;
    const list = [];
    for (let li = 0; li < callLogs.length; li++) {
      const log = callLogs[li];
      if (!log || log._deleted) continue;

      const cached = cache.get(log);
      if (cached) {
        for (let ci = 0; ci < cached.length; ci++) list.push(cached[ci]);
        continue;
      }

      const contactRows = [];
      const keys = Object.keys(log);
      let nameKey, phoneKey, phoneFallbackKey, sourceKey, calledForKey, khojiKey, feedbackKey;
      for (let ki = 0; ki < keys.length; ki++) {
        const k = keys[ki];
        const lk = k.toLowerCase();
        if (!nameKey && (lk === "name" || lk === "lead name" || lk === "caller name" || lk === "lead")) nameKey = k;
        if (!phoneKey && (lk === "phone" || lk === "mobile" || lk === "whatsapp" || lk === "phone number" || lk === "whatsapp number" || lk === "whatsappno")) phoneKey = k;
        if (!phoneFallbackKey && (lk.includes("phone") || lk.includes("mobile") || lk.includes("whatsapp"))) phoneFallbackKey = k;
        if (!sourceKey && (lk === "source" || lk === "sourse" || lk === "source of information" || lk === "source of informiton")) sourceKey = k;
        if (!calledForKey && (lk === "called for" || lk === "called_for" || lk === "calledfor")) calledForKey = k;
        if (!khojiKey && (lk === "khoji" || lk === "khoji yes or no" || lk === "khoji yes or no (have you done maha asmani)" || lk === "have you done maha asmani" || lk === "maha asmani" || lk === "mahaasmani" || lk === "have you done mahaasmani")) khojiKey = k;
        if (!feedbackKey && (lk === "prog. feedback" || lk === "feedback" || lk === "user feedback" || lk === "program feedback")) feedbackKey = k;
      }
      if (!phoneKey) phoneKey = phoneFallbackKey;

      const contactName = nameKey ? log[nameKey] : "Unknown";
      const contactPhone = phoneKey ? log[phoneKey] : "";
      const sourceVal = sourceKey ? String(log[sourceKey] || "").trim() : "";
      const calledForVal = calledForKey ? String(log[calledForKey] || "").trim() : "";
      const khojiVal = log.Khoji || (khojiKey ? String(log[khojiKey] || "").trim() : "");
      const feedbackVal = feedbackKey ? String(log[feedbackKey] || "").trim() : "";
      const baseCreatedAt = parseTimestamp(log.createdAt);

      const getAttemptDate = (val) => parseTimestamp(val);

      const hasTopHistory = Array.isArray(log.history) && log.history.length > 0;
      const hasAttenderStates = log.attenderStates && typeof log.attenderStates === "object" && Object.keys(log.attenderStates).length > 0;
      const seenCallKeys = new Set();

      // 1. Extract ALL physical call events directly from contact.history (Canonical call count)
      if (hasTopHistory) {
        log.history.forEach((h, index) => {
          const canonicalStatus = getCanonicalStatus(h.status || "Pending");
          const attemptDate = getAttemptDate(h.timestamp || h.date || h.createdAt) || baseCreatedAt;
          const attId = h.attenderId || log.attenderId || "legacy";
          const attName = h.attenderName || log.attenderName || "Legacy Attender";
          const callKey = `${log.id}_h_${index}`;

          if (!seenCallKeys.has(callKey)) {
            seenCallKeys.add(callKey);
            const isQuery = canonicalStatus === "Query" || String(h.callPurpose || h.purpose || "").toUpperCase() === "QUERY";
            const isReminder = canonicalStatus === "Reminder Given" || String(h.callPurpose || h.purpose || "").toUpperCase() === "REMINDER";
            const resolvedCallPurpose = isQuery ? "QUERY" : (isReminder ? "REMINDER" : "SALES");
            contactRows.push({
              ...log,
              id: `${log.id}_h_${index}`,
              contactId: log.id,
              Name: contactName,
              Phone: contactPhone,
              programId: log.programId,
              programName: log.programName || "Unknown Program",
              tags: log.tags || [],
              attenderId: attId,
              attenderName: attName,
              status: canonicalStatus,
              pipelineStage: h.pipelineStage || h.stage || log.pipelineStage || "",
              callPurpose: resolvedCallPurpose,
              purpose: resolvedCallPurpose,
              remark: h.remark || "",
              callType: h.callType || h.callDirection || log.callType || log.callDirection || "outgoing",
              callDirection: h.callDirection || h.callType || log.callDirection || log.callType || "outgoing",
              history: log.history || [],
              callbackDate: log.callbackDate || null,
              createdAt: baseCreatedAt || attemptDate,
              timestamp: attemptDate || new Date(),
              updatedAt: attemptDate || new Date(),
              source: h.source || log.Source || log.source || sourceVal,
              calledFor: h.calledFor || log["Called For"] || log.calledFor || calledForVal,
              feedback: feedbackVal,
              Khoji: khojiVal,
              isHistory: true,
              dataEntryOperatorId: h.dataEntryOperatorId || log.dataEntryOperatorId || null,
              dataEntryOperatorName: h.dataEntryOperatorName || h.enteredBy || log.dataEntryOperatorName || log.enteredBy || null
            });
          }
        });
      }

      // 2. Extract fallback attender state status/remarks ONLY when no corresponding call exists in log.history
      if (hasAttenderStates) {
        Object.entries(log.attenderStates).forEach(([attId, state]) => {
          if (!state) return;
          const stateAttName = state.attenderName || "Unknown";
          const stateHasHistory = Array.isArray(state.history) && state.history.length > 0;

          // Check if this attender already has physical call(s) in log.history
          const attenderHasHistoryInLog = hasTopHistory && log.history.some(h => {
            const hAttId = h.attenderId || h.callAttenderId;
            if (hAttId && attId && String(hAttId) === String(attId)) return true;
            if (h.attenderName && stateAttName && h.attenderName.toLowerCase().trim() === stateAttName.toLowerCase().trim()) return true;
            return false;
          });

          if (!attenderHasHistoryInLog && !stateHasHistory && (state.lastCalledAt || (state.status && state.status !== "Pending") || state.remark)) {
            const canonicalStatus = getCanonicalStatus(state.status || "Pending");
            const attemptDate = getAttemptDate(state.lastCalledAt) || baseCreatedAt;
            const callDir = state.callType || state.callDirection || log.callType || log.callDirection || "outgoing";
            const isStateQuery = canonicalStatus === "Query" || String(state.callPurpose || state.purpose || "").toUpperCase() === "QUERY";
            const isStateReminder = canonicalStatus === "Reminder Given" || String(state.callPurpose || state.purpose || "").toUpperCase() === "REMINDER";
            const stateCallPurpose = isStateQuery ? "QUERY" : (isStateReminder ? "REMINDER" : "SALES");

            contactRows.push({
              ...log,
              id: `${log.id}_${attId}_latest`,
              contactId: log.id,
              Name: contactName,
              Phone: contactPhone,
              programId: log.programId,
              programName: log.programName || "Unknown Program",
              tags: log.tags || [],
              attenderId: attId,
              attenderName: stateAttName,
              status: canonicalStatus,
              pipelineStage: state.pipelineStage || state.stage || log.pipelineStage || "",
              callPurpose: stateCallPurpose,
              purpose: stateCallPurpose,
              remark: state.remark || "",
              callType: callDir,
              callDirection: callDir,
              history: [],
              callbackDate: state.callbackDate || null,
              createdAt: baseCreatedAt || attemptDate,
              timestamp: attemptDate || new Date(),
              updatedAt: attemptDate || new Date(),
              source: state.Source || state.source || sourceVal,
              calledFor: state["Called For"] || state.calledFor || calledForVal,
              feedback: feedbackVal,
              Khoji: khojiVal,
              isHistory: false
            });
          }
        });
      } else if (!hasTopHistory) {
        if (log.lastCalledAt || (log.status && log.status !== "Pending") || log.remark) {
          const canonicalStatus = getCanonicalStatus(log.status || "Pending");
          const attemptDate = getAttemptDate(log.lastCalledAt) || baseCreatedAt;
          contactRows.push({
            ...log,
            id: `${log.id}_legacy_latest`,
            contactId: log.id,
            Name: contactName,
            Phone: contactPhone,
            programId: log.programId,
            programName: log.programName || "Unknown Program",
            tags: log.tags || [],
            attenderId: log.attenderId || "legacy",
            attenderName: log.attenderName || "Legacy Attender",
            status: canonicalStatus,
            pipelineStage: log.pipelineStage || "",
            remark: log.remark || "",
            callType: log.callType || log.callDirection || "outgoing",
            callDirection: log.callDirection || log.callType || "outgoing",
            history: [],
            callbackDate: log.callbackDate || null,
            createdAt: baseCreatedAt || attemptDate,
            timestamp: attemptDate || new Date(),
            updatedAt: attemptDate || new Date(),
            source: log.Source || log.source || sourceVal,
            calledFor: log["Called For"] || log.calledFor || calledForVal,
            feedback: feedbackVal,
            Khoji: khojiVal,
            isHistory: false
          });
        }
      }

      cache.set(log, contactRows);
      for (let ci = 0; ci < contactRows.length; ci++) list.push(contactRows[ci]);
    }

    return list;
  }, [callLogs]);

  const filteredLogs = useMemo(() => {
    const res = flattenedLogs.filter(log => {
      // Multi-tag filter with robust fallback
      if (selectedProgramIds.length > 0) {
        const selectedNames = selectedProgramIds.map(id => {
          const p = programs.find(x => x.id === id);
          return p ? p.name : id;
        });
        const contactTags = Array.isArray(log.tags) ? log.tags : [];
        const matchesId = selectedProgramIds.includes(log.programId);
        const matchesName = selectedNames.includes(log.programId) || 
                            selectedNames.includes(log.programName) ||
                            contactTags.some(t => selectedNames.includes(t) || selectedProgramIds.includes(t));

        if (!matchesId && !matchesName) return false;
      }

      // Multi-attender filter
      if (selectedAttenderIds.length > 0) {
        const matchesId = log.attenderId && selectedAttenderIds.includes(log.attenderId);
        const selectedAttenderNames = selectedAttenderIds.map(id => {
          const a = attenders.find(x => x.id === id || x._id === id);
          return a ? a.name.toLowerCase().trim() : "";
        }).filter(Boolean);
        const matchesName = selectedAttenderNames.includes((log.attenderName || "").toLowerCase().trim());
        if (!matchesId && !matchesName) return false;
      }

      // Lead Origin filter
      if (selectedLeadOrigins.length > 0) {
        const leadOriginVal = getContactLeadOrigin(log);
        if (!selectedLeadOrigins.includes(leadOriginVal)) return false;
      }

      // Source filter
      if (selectedSources.length > 0 && !selectedSources.includes(log.source || "")) return false;

      // Called For filter
      if (selectedCalledFors.length > 0) {
        const logCalledFors = String(log.calledFor || "").split(",").map(x => x.trim()).filter(Boolean);
        if (!logCalledFors.some(cf => selectedCalledFors.includes(cf))) return false;
      }

      // Status filter
      if (selectedStatuses.length > 0) {
        const logSt = String(log.status || "Pending").trim().toLowerCase();
        if (!selectedStatuses.some(st => String(st).trim().toLowerCase() === logSt)) return false;
      }

      // Call Type filter
      if (selectedCallTypes.length > 0) {
        const cType = (log.callType || log.callDirection || "outgoing").toLowerCase();
        const matches = selectedCallTypes.some(t => {
          if (t === "incoming") return cType.startsWith("incoming");
          if (t === "outgoing") return cType.startsWith("outgoing");
          return false;
        });
        if (!matches) return false;
      }

      // Khoji Status filter
      if (selectedKhojiStatuses.length > 0) {
        const val = log.Khoji;
        const affirmative = isKhojiAffirmative(val);
        const isDew = String(val || "").toLowerCase().includes("dew d") || String(val || "").toLowerCase().includes("dewdrop");
        const isNo = isKhojiNegative(val) || !val;

        let match = false;
        if (selectedKhojiStatuses.includes("Yes") && affirmative && !isDew) match = true;
        if (selectedKhojiStatuses.includes("No") && isNo) match = true;
        if (selectedKhojiStatuses.includes("Dew drop khoji") && isDew) match = true;

        if (!match) return false;
      }

      // Date range based on canonical event timestamp with fallbacks
      const logDate = parseTimestamp(log.timestamp) || parseTimestamp(log.lastCalledAt) || parseTimestamp(log.createdAt);
      if (!logDate || isNaN(logDate.getTime())) return false;
      const logDateStr = getLocalDateStr(logDate);
      if (dateFrom && logDateStr < dateFrom) return false;
      if (dateTo && logDateStr > dateTo) return false;

      return true;
    });
    return res;
  }, [flattenedLogs, selectedProgramIds, selectedAttenderIds, selectedSources, selectedLeadOrigins, selectedCalledFors, selectedStatuses, selectedCallTypes, selectedKhojiStatuses, dateFrom, dateTo, programs, attenders]);

  // O(1) contact lookup maps to avoid O(registrations * callLogs) scans on date switches
  const callLogLookups = useMemo(() => {
    const byId = new Map();
    const byPhone = new Map();
    if (Array.isArray(callLogs)) {
      for (let i = 0; i < callLogs.length; i++) {
        const x = callLogs[i];
        if (!x) continue;
        const id = x.id ?? x._id;
        if (id != null && !byId.has(String(id))) byId.set(String(id), x);
        if (x.Phone && !byPhone.has(x.Phone)) byPhone.set(x.Phone, x);
      }
    }
    return { byId, byPhone };
  }, [callLogs]);

  // Helper to extract the true registration event date (ignoring updatedAt modifications)
  const getTrueRegistrationDate = (reg) => {
    if (!reg) return null;
    if (reg.evidence?.timestamp) return reg.evidence.timestamp;
    if (reg.registeredAt && typeof reg.registeredAt !== 'object') return reg.registeredAt;
    const contactId = reg.contactId || reg.leadId || reg.id;
    if (contactId) {
      const c = callLogLookups.byId.get(String(contactId)) || (reg.phone ? callLogLookups.byPhone.get(reg.phone) : null);
      if (c && Array.isArray(c.history)) {
        const hMatch = c.history.find(h => {
          const s = String(h.status || h.callStatus || '').toLowerCase();
          return s.includes('reg.done') || s.includes('registered') || s.includes('won');
        });
        if (hMatch?.timestamp || hMatch?.date) return hMatch.timestamp || hMatch.date;
      }
    }
    if (reg.createdAt) return reg.createdAt;
    return reg.timestamp || reg.date || null;
  };

  // Cache canonical registrations per (date range + filters); cleared whenever upstream arrays change.
  const regListCacheRef = useRef({ regs: null, logs: null, map: new Map() });

  // CANONICAL REGISTRATION DERIVATIONS (SINGLE SOURCE OF TRUTH)
  const programRegistrationsList = useMemo(() => {
    const cache = regListCacheRef.current;
    if (cache.regs !== registrations || cache.logs !== callLogs) {
      cache.regs = registrations;
      cache.logs = callLogs;
      cache.map.clear();
    }
    const key = [
      dateFrom || "",
      dateTo || "",
      selectedAttenderIds.join(","),
      selectedProgramIds.join(","),
      selectedSources.join(","),
      selectedLeadOrigins.join(","),
      selectedCalledFors.join(",")
    ].join("|");

    if (cache.map.has(key)) return cache.map.get(key);

    const result = getCanonicalRegistrations(registrations, callLogs, {
      startDate: dateFrom,
      endDate: dateTo,
      selectedAttenderIds,
      selectedProgramIds,
      selectedSources,
      selectedLeadOrigins,
      selectedCalledFors
    });
    if (cache.map.size > 40) {
      const oldest = cache.map.keys().next().value;
      cache.map.delete(oldest);
    }
    cache.map.set(key, result);
    return result;
  }, [registrations, callLogs, dateFrom, dateTo, selectedAttenderIds, selectedProgramIds, selectedSources, selectedLeadOrigins, selectedCalledFors]);


  const attenderStats = useMemo(() => {
    const map = {};
    const EXCLUDED_ATTENDER_NAMES = ["admin", "super admin", "administrator", "agent"];

    filteredLogs.forEach(log => {
      if (!log.isHistory) return;
      const rawName = (log.attenderName || "").trim() || "Unknown Attender";
      const normName = rawName.toLowerCase();
      // Skip admin and test entries
      if (EXCLUDED_ATTENDER_NAMES.includes(normName)) return;

      // Match with official attenders list if available
      const foundAttender = (attenders || []).find(a => (a.name || "").toLowerCase().trim() === normName);
      if (foundAttender && (foundAttender.role === "admin" || foundAttender.role === "data_entry" || EXCLUDED_ATTENDER_NAMES.includes((foundAttender.name || "").toLowerCase().trim()))) return;

      const canonicalName = foundAttender ? foundAttender.name : rawName;
      const canonicalId = foundAttender ? foundAttender.id : (log.attenderId && log.attenderId !== "unknown" && log.attenderId !== "legacy" ? log.attenderId : normName);

      if (canonicalId === "admin" || EXCLUDED_ATTENDER_NAMES.includes(canonicalName.toLowerCase().trim())) return;

      // Use canonicalId as map key to prevent same attender appearing twice
      const key = canonicalId;
      if (!map[key]) {
        map[key] = { id: canonicalId, name: canonicalName, total: 0, outgoing: 0, incoming: 0, interested: 0, regDone: 0, pending: 0 };
      }
      const s = map[key];
      s.total++;
      const cType = (log.callType || log.callDirection || "").toLowerCase();
      if (cType.startsWith("in")) s.incoming++; else s.outgoing++;

      const normStatus = getCanonicalStatus(log.status);
      if (normStatus === "Interested") s.interested++;
      if (!normStatus || normStatus === "Pending") s.pending++;
    });

    // Populate canonical registrations per attender from programRegistrationsList (Single Source of Truth)
    programRegistrationsList.forEach(reg => {
      // Primary credit to Lead Owner
      const rawOwnerName = (reg.leadOwnerName || reg.attenderName || reg.attender || reg.assignedTo || "").trim() || "Unknown Attender";
      const normOwnerName = rawOwnerName.toLowerCase();
      if (!EXCLUDED_ATTENDER_NAMES.includes(normOwnerName)) {
        const foundAttender = (attenders || []).find(a =>
          (a.name || "").toLowerCase().trim() === normOwnerName ||
          (a.id && reg.leadOwnerId && String(a.id) === String(reg.leadOwnerId)) ||
          (a.id && reg.attenderId && String(a.id) === String(reg.attenderId))
        );
        const canonicalName = foundAttender ? foundAttender.name : rawOwnerName;
        const canonicalId = foundAttender ? foundAttender.id : (reg.leadOwnerId || reg.attenderId && reg.attenderId !== "unknown" && reg.attenderId !== "legacy" ? reg.leadOwnerId || reg.attenderId : normOwnerName);

        if (canonicalId !== "admin" && !EXCLUDED_ATTENDER_NAMES.includes(canonicalName.toLowerCase().trim())) {
          const key = canonicalId;
          if (!map[key]) {
            map[key] = { id: canonicalId, name: canonicalName, total: 0, outgoing: 0, incoming: 0, interested: 0, regDone: 0, teamAssists: 0, pending: 0 };
          }
          map[key].regDone++;
        }
      }

      // Converter gets team assist credit
      if (reg.isSharedConversion && (reg.convertingAttenderName || reg.convertedBy)) {
        const convRawName = String(reg.convertingAttenderName || reg.convertedBy).trim();
        const convNorm = convRawName.toLowerCase();
        if (!EXCLUDED_ATTENDER_NAMES.includes(convNorm)) {
          const foundConv = (attenders || []).find(a =>
            (a.name || "").toLowerCase().trim() === convNorm ||
            (a.id && reg.convertingAttenderId && String(a.id) === String(reg.convertingAttenderId))
          );
          const convCanonicalName = foundConv ? foundConv.name : convRawName;
          const convCanonicalId = foundConv ? foundConv.id : (reg.convertingAttenderId || convNorm);
          if (convCanonicalId !== "admin" && !EXCLUDED_ATTENDER_NAMES.includes(convCanonicalName.toLowerCase().trim())) {
            const convKey = convCanonicalId;
            if (!map[convKey]) {
              map[convKey] = { id: convCanonicalId, name: convCanonicalName, total: 0, outgoing: 0, incoming: 0, interested: 0, regDone: 0, teamAssists: 0, pending: 0 };
            }
            map[convKey].teamAssists = (map[convKey].teamAssists || 0) + 1;
          }
        }
      }
    });

    // Final merge: collapse any duplicate name variants (e.g. legacy ID vs official ID for same person)
    const byName = {};
    Object.values(map).forEach(entry => {
      const nameKey = entry.name.toLowerCase().trim();
      if (EXCLUDED_ATTENDER_NAMES.includes(nameKey)) return;
      if (!byName[nameKey]) {
        byName[nameKey] = { ...entry };
      } else {
        const ex = byName[nameKey];
        ex.total += entry.total;
        ex.outgoing += entry.outgoing;
        ex.incoming += entry.incoming;
        ex.interested += entry.interested;
        ex.regDone += entry.regDone;
        ex.teamAssists = (ex.teamAssists || 0) + (entry.teamAssists || 0);
        ex.pending += entry.pending;
      }
    });

    return Object.values(byName).sort((a, b) => b.total - a.total || b.regDone - a.regDone);
  }, [filteredLogs, attenders, programRegistrationsList]);

  const attenderTotals = useMemo(() => {
    return attenderStats.reduce((acc, a) => {
      acc.total += Number(a.total) || 0;
      acc.outgoing += Number(a.outgoing) || 0;
      acc.incoming += Number(a.incoming) || 0;
      acc.interested += Number(a.interested) || 0;
      acc.regDone += Number(a.regDone) || 0;
      acc.pending += Number(a.pending) || 0;
      return acc;
    }, { total: 0, outgoing: 0, incoming: 0, interested: 0, regDone: 0, pending: 0 });
  }, [attenderStats]);

  // ── Data Entry Operator Breakdown (Counts distinct call/entry events by operator) ──
  const dataEntryStats = useMemo(() => {
    const operatorMap = {};

    // 1. Initialize all registered data_entry operators
    (attenders || []).forEach(a => {
      if (a.role === "data_entry") {
        const canonicalId = a.id || a._id;
        operatorMap[canonicalId] = {
          id: canonicalId,
          name: a.name,
          totalEntries: 0,
          regDone: 0,
          assignedAttenders: Array.isArray(a.assignedAttenders) ? a.assignedAttenders : []
        };
      }
    });

    // 2. Count actual entry events from filteredLogs (isHistory === true to count distinct call events, not duplicate contact docs)
    filteredLogs.forEach(log => {
      if (!log.isHistory) return;
      const opId = log.dataEntryOperatorId;
      const opName = (log.dataEntryOperatorName || log.enteredBy || "").trim();

      if (!opId && !opName) return;

      // Find matching operator by ID or Name
      let matchedKey = Object.keys(operatorMap).find(k => {
        if (opId && String(k).toLowerCase() === String(opId).toLowerCase()) return true;
        if (opName && operatorMap[k].name.toLowerCase() === opName.toLowerCase()) return true;
        return false;
      });

      if (!matchedKey) {
        // Operator might be inactive or created earlier
        matchedKey = opId || opName;
        operatorMap[matchedKey] = {
          id: matchedKey,
          name: opName || opId,
          totalEntries: 0,
          regDone: 0,
          assignedAttenders: []
        };
      }

      operatorMap[matchedKey].totalEntries++;
      const normStatus = getCanonicalStatus(log.status);
      if (normStatus === "Reg.Done") {
        operatorMap[matchedKey].regDone++;
      }
    });

    return Object.values(operatorMap).sort((a, b) => b.totalEntries - a.totalEntries || b.regDone - a.regDone);
  }, [filteredLogs, attenders]);

  const dataEntryTotals = useMemo(() => {
    return dataEntryStats.reduce((acc, op) => {
      acc.totalEntries += Number(op.totalEntries) || 0;
      acc.regDone += Number(op.regDone) || 0;
      return acc;
    }, { totalEntries: 0, regDone: 0 });
  }, [dataEntryStats]);

  const attenderModalLeads = useMemo(() => {
    if (!selectedAttenderDetails) return [];
    const targetObj = typeof selectedAttenderDetails === "object" ? selectedAttenderDetails : { id: null, name: selectedAttenderDetails };
    const targetId = targetObj.id ? String(targetObj.id).trim().toLowerCase() : "";
    const targetName = (targetObj.name || "").toLowerCase().trim();

    const isMatch = (attName, attId) => {
      const aN = (attName || "").toLowerCase().trim();
      const aI = attId ? String(attId).toLowerCase().trim() : "";
      if (targetName && aN === targetName) return true;
      if (targetId && targetId !== "unknown" && targetId !== "legacy" && aI === targetId) return true;
      return false;
    };

    const leads = filteredLogs.filter(log => {
      if (isMatch(log.attenderName, log.attenderId)) return true;
      if (isMatch(log.leadOwnerName, log.leadOwner)) return true;
      return false;
    });

    // Also inject canonical registrations owned by this attender that might have been converted by another team member (or group members)
    programRegistrationsList.forEach(reg => {
      if (isMatch(reg.leadOwnerName, reg.leadOwnerId) || isMatch(reg.attenderName, reg.attenderId)) {
        const regLeadId = reg.contactId || reg.phone || reg.name;
        const cf = (reg.calledFor || reg.programName || "").toLowerCase().trim();
        const exists = !reg.isGroupMember && leads.some(l => {
          const lLeadId = l.contactId || l.Phone || l.Name;
          const lCf = (l.calledFor || l.programName || "").toLowerCase().trim();
          return lLeadId === regLeadId && lCf === cf;
        });
        if (!exists) {
          leads.push({
            id: reg.id,
            contactId: reg.contactId,
            Name: reg.contactName || reg.name,
            Phone: reg.contactPhone || reg.phone,
            isGroupMember: Boolean(reg.isGroupMember),
            primaryContactName: reg.primaryContactName || "",
            status: "Reg.Done",
            calledFor: reg.calledFor,
            programName: reg.programName,
            attenderName: reg.leadOwnerName,
            attenderId: reg.leadOwnerId,
            convertedBy: reg.convertedBy,
            leadOwnerName: reg.leadOwnerName,
            isSharedConversion: reg.isSharedConversion,
            remark: reg.isSharedConversion ? `Registered by ${reg.convertedBy} on your behalf` : (reg.remark || "Reg.Done"),
            timestamp: reg.registeredAt || reg.timestamp,
            callType: reg.callType || "outgoing"
          });
        }
      }
    });

    const seenRegs = new Set();
    const deduplicatedLeads = leads.filter(l => {
      if (getCanonicalStatus(l.status) === "Reg.Done") {
        const regKey = getRegistrationUniqueKey(l);
        if (seenRegs.has(regKey)) return false;
        seenRegs.add(regKey);
      }
      return true;
    });

    const orderedLeads = groupRegistrationsTogether(deduplicatedLeads);
    if (!attenderModalSearch.trim()) return orderedLeads;
    const q = attenderModalSearch.toLowerCase();
    return orderedLeads.filter(l =>
      (l.Name || "").toLowerCase().includes(q) ||
      (l.Phone || "").toLowerCase().includes(q) ||
      (l.status || "").toLowerCase().includes(q) ||
      (l.remark || "").toLowerCase().includes(q)
    );
  }, [filteredLogs, selectedAttenderDetails, attenderModalSearch, programRegistrationsList]);

  const operatorModalLeads = useMemo(() => {
    if (!selectedOperatorDetails) return [];
    const targetObj = typeof selectedOperatorDetails === "object" ? selectedOperatorDetails : { id: null, name: selectedOperatorDetails };
    const targetId = targetObj.id ? String(targetObj.id).trim().toLowerCase() : "";
    const targetName = (targetObj.name || "").toLowerCase().trim();

    const isMatch = (log) => {
      if (!log.isHistory) return false;
      const opId = log.dataEntryOperatorId ? String(log.dataEntryOperatorId).toLowerCase().trim() : "";
      const opName = (log.dataEntryOperatorName || log.enteredBy || "").toLowerCase().trim();
      if (!opId && !opName) return false;

      if (targetId && opId && targetId === opId) return true;
      if (targetName && opName && targetName === opName) return true;
      if (targetId && opName && targetId === opName) return true;
      if (targetName && opId && targetName === opId) return true;
      return false;
    };

    const leads = filteredLogs.filter(isMatch);

    if (!operatorModalSearch.trim()) return leads;
    const q = operatorModalSearch.toLowerCase();
    return leads.filter(l =>
      (l.Name || "").toLowerCase().includes(q) ||
      (l.Phone || "").toLowerCase().includes(q) ||
      (l.status || "").toLowerCase().includes(q) ||
      (l.attenderName || "").toLowerCase().includes(q) ||
      (l.remark || "").toLowerCase().includes(q)
    );
  }, [filteredLogs, selectedOperatorDetails, operatorModalSearch]);

  const outcomeData = useMemo(() => {
    const map = {};
    filteredLogs.forEach(l => {
      if (!l.isHistory) return;
      const canonical = getCanonicalStatus(l.status) || "Pending";
      map[canonical] = (map[canonical] || 0) + 1;
    });

    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [filteredLogs]);

  // Reuse already-computed programRegistrationsList instead of running getCanonicalRegistrations a second time
  const registeredPeopleList = useMemo(() => {
    const seenContacts = new Set();
    const list = [];
    for (let i = 0; i < programRegistrationsList.length; i++) {
      const reg = programRegistrationsList[i];
      if (!seenContacts.has(reg.contactId)) {
        seenContacts.add(reg.contactId);
        list.push(reg);
      }
    }
    if (!dateFrom && !dateTo) return list;
    return list.filter(person => {
      const rawDate = getTrueRegistrationDate(person);
      if (!rawDate) return false;
      const parsed = parseTimestamp(rawDate);
      if (!parsed || isNaN(parsed.getTime())) return false;
      const localStr = getLocalDateStr(parsed);
      return (!dateFrom || localStr >= dateFrom) && (!dateTo || localStr <= dateTo);
    });
  }, [programRegistrationsList, callLogLookups, dateFrom, dateTo]);

  const stage6PeopleList = useMemo(() => {
    return getCanonicalStage6People(callLogs, {
      startDate: dateFrom,
      endDate: dateTo
    });
  }, [callLogs, dateFrom, dateTo]);

  const conversionsList = programRegistrationsList;

  const isDataLoading = Boolean(
    callLogsLoading ||
    (selectedMonth && selectedMonth !== 'ALL' && dateFrom && dateFrom.slice(0, 7) !== selectedMonth)
  );

  const totalPhysicalCalls = useMemo(() => {
    return filteredLogs.filter(l => l.isHistory).length;
  }, [filteredLogs]);

  const physicalCallsList = useMemo(() => {
    return filteredLogs.filter(l => l.isHistory).map((l, idx) => {
      const ts = parseTimestamp(l.timestamp || l.createdAt || l.updatedAt);
      return {
        ...l,
        id: l.id || `call_${idx}`,
        name: renderVal(l.Name || l.contactName || l.name, "Unknown"),
        phone: renderVal(getContactPhone(l) || l.Phone || l.phone, "—"),
        city: renderVal(l.city || l.City, "—"),
        khoji: renderVal(l.Khoji || l.khoji, "—"),
        calledFor: renderVal(l.calledFor || l.programName, "—"),
        attender: renderVal(l.attenderName || l.assignedTo, "Unassigned"),
        status: renderVal(getCanonicalStatus(l.status) || l.status, "Pending"),
        dateTime: formatDateTimeNoSeconds(ts),
        timestamp: ts,
        remark: renderVal(l.remark, "—")
      };
    });
  }, [filteredLogs]);

  const getAttenderPhysicalCalls = (att) => {
    const targetName = String(att?.name || "").toLowerCase().trim();
    const targetId = att?.id ? String(att.id).toLowerCase().trim() : "";
    return physicalCallsList.filter(log => {
      const rawName = (log.attenderName || "").trim() || "Unknown Attender";
      const normName = rawName.toLowerCase();
      const foundAttender = (attenders || []).find(a => (a.name || "").toLowerCase().trim() === normName);
      const canonicalName = (foundAttender ? foundAttender.name : rawName).toLowerCase().trim();
      const canonicalId = String(foundAttender ? foundAttender.id : (log.attenderId && log.attenderId !== "unknown" && log.attenderId !== "legacy" ? log.attenderId : normName)).toLowerCase().trim();
      if (targetName && canonicalName === targetName) return true;
      if (targetId && targetId !== "unknown" && targetId !== "legacy" && canonicalId === targetId) return true;
      return false;
    });
  };

  const getAttenderRegs = (att) => {
    const targetName = String(att?.name || "").toLowerCase().trim();
    const targetId = att?.id ? String(att.id).toLowerCase().trim() : "";
    return programRegistrationsList.filter(reg => {
      const rawOwnerName = (reg.leadOwnerName || reg.attenderName || reg.attender || reg.assignedTo || "").trim() || "Unknown Attender";
      const normOwnerName = rawOwnerName.toLowerCase();
      const foundAttender = (attenders || []).find(a =>
        (a.name || "").toLowerCase().trim() === normOwnerName ||
        (a.id && reg.leadOwnerId && String(a.id) === String(reg.leadOwnerId)) ||
        (a.id && reg.attenderId && String(a.id) === String(reg.attenderId))
      );
      const canonicalName = (foundAttender ? foundAttender.name : rawOwnerName).toLowerCase().trim();
      const canonicalId = String(foundAttender ? foundAttender.id : (reg.leadOwnerId || (reg.attenderId && reg.attenderId !== "unknown" && reg.attenderId !== "legacy" ? reg.attenderId : normOwnerName))).toLowerCase().trim();
      if (targetName && canonicalName === targetName) return true;
      if (targetId && canonicalId === targetId) return true;
      return false;
    });
  };

  const getOperatorEntries = (op) => {
    const targetId = op?.id ? String(op.id).toLowerCase().trim() : "";
    const targetName = String(op?.name || "").toLowerCase().trim();
    return physicalCallsList.filter(log => {
      const opId = log.dataEntryOperatorId ? String(log.dataEntryOperatorId).toLowerCase().trim() : "";
      const opName = (log.dataEntryOperatorName || log.enteredBy || "").toLowerCase().trim();
      if (!opId && !opName) return false;
      if (targetId && opId && targetId === opId) return true;
      if (targetName && opName && targetName === opName) return true;
      if (targetId && opName && targetId === opName) return true;
      if (targetName && opId && targetName === opId) return true;
      return false;
    });
  };

  const openDashboardInspect = (title, subtitle, items, type = "interested_calls", extra = {}) => {
    setInspectModal({
      title,
      subtitle,
      type,
      items: Array.isArray(items) ? items : [],
      ...extra
    });
  };

  const totalInterestedCalls = useMemo(() => {
    return filteredLogs.filter(l => l.isHistory && getCanonicalStatus(l.status) === "Interested").length;
  }, [filteredLogs]);

  // Apples-to-apples previous period comparison (MTD vs same days last month, or full month vs prev month)
  const comparisonWindow = useMemo(() => {
    if (selectedMonth === "ALL") return null;
    return getComparisonWindow(dateFrom, dateTo, todayStr);
  }, [selectedMonth, dateFrom, dateTo, todayStr]);

  const trendFilterKey = useMemo(() => JSON.stringify([
    selectedAttenderIds,
    selectedProgramIds,
    selectedSources,
    selectedLeadOrigins,
    selectedCalledFors,
    selectedStatuses,
    selectedCallTypes,
    selectedKhojiStatuses
  ]), [
    selectedAttenderIds,
    selectedProgramIds,
    selectedSources,
    selectedLeadOrigins,
    selectedCalledFors,
    selectedStatuses,
    selectedCallTypes,
    selectedKhojiStatuses
  ]);

  const sourceLogsForTrends = allCallLogs && allCallLogs.length > 0 ? allCallLogs : callLogs;

  const { prevStats: prevKpiStats, loading: trendsLoading } = useDeferredPeriodStats({
    enabled: Boolean(comparisonWindow) && !isDataLoading && totalPhysicalCalls >= 10,
    comparisonWindow,
    sourceLogs: sourceLogsForTrends,
    registrations,
    filterKey: trendFilterKey,
    computeFn: (candidateLogs) => {
      const prevCalls = getCanonicalPhysicalCalls(candidateLogs, {
        startDate: comparisonWindow.prevStart,
        endDate: comparisonWindow.prevEnd,
        selectedAttenderIds,
        selectedProgramIds,
        selectedSources,
        selectedLeadOrigins,
        selectedCalledFors,
        selectedStatuses,
        selectedCallTypes,
        selectedKhojiStatuses
      });
      const prevRegs = getCanonicalRegistrations(registrations, candidateLogs, {
        startDate: comparisonWindow.prevStart,
        endDate: comparisonWindow.prevEnd,
        selectedAttenderIds,
        selectedProgramIds,
        selectedSources,
        selectedLeadOrigins,
        selectedCalledFors
      });
      const prevInterestedCount = prevCalls.filter(c => getCanonicalStatus(c.status) === "Interested").length;
      return {
        calls: prevCalls.length,
        registrations: prevRegs.length,
        interested: prevInterestedCount
      };
    }
  });

  const kpiTrends = useMemo(() => {
    if (!comparisonWindow || !prevKpiStats) {
      return { calls: null, registrations: null, interested: null };
    }
    const opts = { minCalls: 10, currentTotalCalls: totalPhysicalCalls };
    return {
      calls: computeTrend(totalPhysicalCalls, prevKpiStats.calls, opts),
      registrations: computeTrend(programRegistrationsList.length, prevKpiStats.registrations, opts),
      interested: computeTrend(totalInterestedCalls, prevKpiStats.interested, opts)
    };
  }, [comparisonWindow, prevKpiStats, totalPhysicalCalls, programRegistrationsList.length, totalInterestedCalls]);

  const interestedPeopleList = useMemo(() => {
    const map = new Map();
    filteredLogs.forEach(l => {
      const contactDoc = (callLogs || []).find(c => {
        const cId = String(c.id || c._id || "");
        const lId = String(l.contactId || "");
        if (cId && lId && cId === lId) return true;
        const cPhone = getContactPhone(c);
        const lPhone = getContactPhone(l);
        return cPhone && lPhone && cPhone === lPhone;
      });
      const targetObj = contactDoc || l;
      const key = String((contactDoc && (contactDoc.id || contactDoc._id)) || getContactPhone(targetObj) || targetObj.phone || targetObj.Phone || targetObj.name || targetObj.Name || "").trim();
      if (!key || map.has(key)) return;

      if (isStageNurtureInterested(targetObj)) {
        map.set(key, {
          id: key,
          name: renderVal(targetObj.Name || targetObj.contactName || targetObj.name || l.Name, "Unknown"),
          phone: renderVal(getContactPhone(targetObj) || targetObj.Phone || targetObj.contactPhone || targetObj.phone || targetObj.mobile || l.Phone, "—"),
          city: renderVal(targetObj.city || targetObj.City || l.city, "—"),
          khoji: renderVal(targetObj.Khoji || targetObj.khoji || l.Khoji, "—"),
          calledFor: renderVal(targetObj.calledFor || targetObj.called_for || l.calledFor || l.programName, "—"),
          attender: renderVal(targetObj.attenderName || l.attenderName || targetObj.assignedTo, "Unassigned"),
          status: renderVal(getCanonicalStage(targetObj), "4. Nurture / Interested"),
          stage: "4. Nurture / Interested",
          updatedAt: targetObj.updatedAt || targetObj.lastCalledAt || l.timestamp
        });
      }
    });
    return Array.from(map.values());
  }, [filteredLogs, callLogs]);

  const interestedCallsList = useMemo(() => {
    return filteredLogs
      .filter(l => l.isHistory && getCanonicalStatus(l.status) === "Interested")
      .map((l, idx) => {
        const ts = parseTimestamp(l.timestamp || l.createdAt || l.updatedAt);
        const dateTimeStr = formatDateTimeNoSeconds(ts);

        return {
          id: l.id || `int_call_${idx}`,
          name: renderVal(l.Name || l.contactName || l.name, "Unknown"),
          phone: renderVal(getContactPhone(l) || l.Phone || l.phone, "—"),
          city: renderVal(l.city || l.City, "—"),
          khoji: renderVal(l.Khoji || l.khoji, "—"),
          calledFor: renderVal(l.calledFor || l.programName, "—"),
          attender: renderVal(l.attenderName || l.assignedTo, "Unassigned"),
          status: renderVal(l.status, "Interested"),
          dateTime: dateTimeStr,
          timestamp: ts,
          remark: renderVal(l.remark, "—")
        };
      })
      .sort((a, b) => (b.timestamp ? b.timestamp.getTime() : 0) - (a.timestamp ? a.timestamp.getTime() : 0));
  }, [filteredLogs]);

  const callPurposeData = useMemo(() => {
    const counts = { SALES: 0, QUERY: 0, REMINDER: 0 };
    filteredLogs.forEach(l => {
      if (!l.isHistory) return;
      const p = String(l.purpose || l.callPurpose || "SALES").toUpperCase();
      if (counts[p] !== undefined) counts[p]++;
      else counts.SALES++;
    });
    return [
      { name: "Sales Calls", value: counts.SALES, fill: "#6366f1" },
      { name: "Query Calls", value: counts.QUERY, fill: "#f59e0b" },
      { name: "Reminder Calls", value: counts.REMINDER, fill: "#0284c7" }
    ].filter(d => d.value > 0);
  }, [filteredLogs]);

  const callbackComplianceMetrics = useMemo(() => {
    let totalScheduled = 0;
    let completed = 0;
    let overdue = 0;
    let upcoming = 0;

    const allItems = [];
    const completedItems = [];
    const overdueItems = [];
    const upcomingItems = [];

    const todayStr = getLocalDateStr(new Date());

    filteredLogs.forEach((l, idx) => {
      let cbDateRaw = l.callbackDate || l.callback_date;
      let matchedState = null;
      if (!cbDateRaw && l.attenderStates) {
        Object.values(l.attenderStates).forEach(st => {
          if (st?.callbackDate) {
            cbDateRaw = st.callbackDate;
            matchedState = st;
          }
        });
      }
      if (!cbDateRaw) return;

      const cbStatus = String(matchedState?.callbackStatus || l.callbackStatus || l.callback_status || "").toLowerCase().trim();
      const isCompleted = cbStatus === "completed" || cbStatus === "done" || cbStatus === "called";
      const isCancelled = cbStatus === "cancelled";

      if (isCancelled) return;

      totalScheduled++;

      const parsedCb = parseTimestamp(cbDateRaw);
      const cbDateStr = parsedCb ? getLocalDateStr(parsedCb) : "";

      let category = "upcoming";
      let statusLabel = "Upcoming";

      if (isCompleted) {
        completed++;
        category = "completed";
        statusLabel = "Completed";
      } else if (cbDateStr && cbDateStr < todayStr) {
        overdue++;
        category = "overdue";
        statusLabel = "Overdue";
      } else {
        upcoming++;
        category = "upcoming";
        statusLabel = "Upcoming";
      }

      const cbTimeRaw = matchedState?.callbackTime || l.callbackTime || "";
      let dateTimeFormatted = parsedCb ? formatDateTimeNoSeconds(parsedCb) : (String(cbDateRaw) || "—");
      if (cbTimeRaw && dateTimeFormatted !== "—" && !dateTimeFormatted.includes(":")) {
        dateTimeFormatted += ` (${cbTimeRaw})`;
      }

      const item = {
        id: l.id || `cb_${idx}`,
        name: renderVal(l.Name || l.contactName || l.name, "Unknown"),
        phone: renderVal(getContactPhone(l) || l.Phone || l.phone, "—"),
        city: renderVal(l.city || l.City, "—"),
        khoji: renderVal(l.Khoji || l.khoji, "—"),
        calledFor: renderVal(matchedState?.program || matchedState?.calledFor || l.calledFor || l.programName, "—"),
        callType: l.callType || l.callDirection || "outgoing",
        attender: renderVal(matchedState?.attenderName || l.attenderName || l.assignedTo, "Unassigned"),
        status: statusLabel,
        dateTime: dateTimeFormatted,
        timestamp: parsedCb,
        dateStr: cbDateStr,
        remark: renderVal(matchedState?.callbackRemark || matchedState?.remark || l.callbackRemark || l.callbackNote || l.remark || l.comment, "—"),
        category
      };

      allItems.push(item);
      if (category === "completed") {
        completedItems.push(item);
      } else if (category === "overdue") {
        overdueItems.push(item);
      } else {
        upcomingItems.push(item);
      }
    });

    const evaluated = completed + overdue;
    const complianceRate = evaluated > 0 ? Math.round((completed / evaluated) * 100) : 100;

    const sortByDateDesc = (a, b) => {
      const ta = a.timestamp ? a.timestamp.getTime() : 0;
      const tb = b.timestamp ? b.timestamp.getTime() : 0;
      return tb - ta;
    };
    const sortByDateAsc = (a, b) => {
      const ta = a.timestamp ? a.timestamp.getTime() : 0;
      const tb = b.timestamp ? b.timestamp.getTime() : 0;
      return ta - tb;
    };

    allItems.sort(sortByDateDesc);
    completedItems.sort(sortByDateDesc);
    overdueItems.sort(sortByDateDesc);
    upcomingItems.sort(sortByDateAsc);

    return {
      totalScheduled,
      completed,
      overdue,
      upcoming,
      complianceRate,
      allItems,
      completedItems,
      overdueItems,
      upcomingItems
    };
  }, [filteredLogs]);

  const objectionReasonData = useMemo(() => {
    const map = {};
    filteredLogs.forEach(l => {
      const cStat = String(getCanonicalStatus(l.status) || l.status || "").trim().toLowerCase();
      if (cStat === "not interested" || l.objectionReason) {
        const reason = l.objectionReason || l["Reason for Not Interested"] || "Unspecified";
        map[reason] = (map[reason] || 0) + 1;
      }
    });
    return Object.entries(map).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [filteredLogs]);

  const searchedConversions = useMemo(() => {
    if (!conversionSearch.trim()) return conversionsList;
    const term = conversionSearch.toLowerCase();
    return conversionsList.filter(c => {
      return (
        (c.Name || "").toLowerCase().includes(term) ||
        (c.Phone || "").toLowerCase().includes(term) ||
        (c.programName || "").toLowerCase().includes(term) ||
        (c.attenderName || "").toLowerCase().includes(term) ||
        (c.leadOwnerName || "").toLowerCase().includes(term) ||
        (c.convertedBy || "").toLowerCase().includes(term) ||
        (c.source || "").toLowerCase().includes(term) ||
        (c.calledFor || "").toLowerCase().includes(term) ||
        (c.feedback || "").toLowerCase().includes(term) ||
        (c.remark || "").toLowerCase().includes(term)
      );
    });
  }, [conversionsList, conversionSearch]);

  const convPerPage = 10;
  const totalConvPages = Math.ceil(searchedConversions.length / convPerPage) || 1;
  const paginatedConversions = useMemo(() => {
    const start = (convPage - 1) * convPerPage;
    return searchedConversions.slice(start, start + convPerPage);
  }, [searchedConversions, convPage]);

  useEffect(() => {
    setConvPage(1);
  }, [conversionSearch]);

  const handleExport = async () => {
    if (isExporting) return;
    if (filteredLogs.length === 0 && programRegistrationsList.length === 0) {
      toast.error("No data to export.");
      return;
    }
    setIsExporting(true);
    try {
      await new Promise(r => setTimeout(r, 0));
      const wb = await createStyledWorkbook();

      // 1. KPI Summary
      const summaryRows = [
        { "Metric": "Date Range", "Value": `${dateFrom || "All"} to ${dateTo || "All"}` },
        { "Metric": "Source analysis", "Value": sourceDimension === "leadOrigin" ? "Lead Origin" : "Current Source" },
        { "Metric": "Total Calls", "Value": totalPhysicalCalls },
        { "Metric": "Total Filtered Activities", "Value": filteredLogs.length },
        { "Metric": "Total Registrations", "Value": programRegistrationsList.length },
        { "Metric": "Interested Calls", "Value": totalInterestedCalls }
      ];
      appendSectionSheet(wb, "KPI Summary", "Analytics Dashboard — KPI Summary", summaryRows);

      // 2. Call Outcomes Distribution (Event Count)
      const outcomeTotal = outcomeData.reduce((s, item) => s + item.value, 0);
      const outcomeRows = outcomeData.map(item => ({
        "Outcome": renderVal(item.name),
        "Count": item.value,
        "Percentage (%)": outcomeTotal ? `${((item.value / outcomeTotal) * 100).toFixed(1)}%` : "0.0%"
      }));
      appendSectionSheet(wb, "Call Outcomes Distribution", "Call Outcomes Distribution (Event Count)", outcomeRows);

      // 3. Call Purpose Breakdown
      const purposeTotal = callPurposeData.reduce((s, item) => s + item.value, 0);
      const purposeRows = callPurposeData.map(item => ({
        "Call Purpose": item.name,
        "Count": item.value,
        "Percentage (%)": purposeTotal ? `${((item.value / purposeTotal) * 100).toFixed(1)}%` : "0.0%"
      }));
      appendSectionSheet(wb, "Call Purpose Breakdown", "Call Purpose Breakdown", purposeRows);

      // 4. Callback Compliance & Follow-ups (Summary + Scheduled Leads)
      const cbSummaryRows = [
        { "Metric": "On-Time Compliance Rate", "Value": `${callbackComplianceMetrics.complianceRate}%` },
        { "Metric": "Total Scheduled Callbacks", "Value": callbackComplianceMetrics.totalScheduled },
        { "Metric": "Completed", "Value": callbackComplianceMetrics.completed },
        { "Metric": "Overdue", "Value": callbackComplianceMetrics.overdue },
        { "Metric": "Upcoming", "Value": callbackComplianceMetrics.upcoming }
      ];
      appendSectionSheet(wb, "Callback Compliance Summary", "Callback Compliance & Follow-ups (Summary)", cbSummaryRows);

      const cbLeadRows = (callbackComplianceMetrics.allItems || []).map(item => ({
        "Name": item.name,
        "Phone": item.phone,
        "City": item.city,
        "Khoji": item.khoji,
        "Called For": item.calledFor,
        "Call Type": item.callType,
        "Attender": item.attender,
        "Status": item.status,
        "Scheduled Date & Time": item.dateTime,
        "Remark": item.remark
      }));
      appendSectionSheet(wb, "Callback Compliance Leads", "Callback Compliance & Follow-ups (Scheduled Callbacks)", cbLeadRows);

      // 5. Objection Reasons
      const objRows = objectionReasonData.map(item => ({
        "Objection Reason": item.name,
        "Count": item.value
      }));
      appendSectionSheet(wb, "Objection Reasons", "Objection Reasons", objRows);

      // 6. Per Attender Breakdown (also covers Calls by Attender)
      const attRows = attenderStats.map(a => ({
        "Attender": renderVal(a.name),
        "Total Calls": a.total,
        "Outgoing": a.outgoing,
        "Incoming": a.incoming,
        "Interested Calls": a.interested,
        "Reg.Done": a.regDone,
        "Pending": a.pending,
        "Progress (%)": a.total ? `${Math.round(((a.total - a.pending) / a.total) * 100)}%` : "0%"
      }));
      if (attRows.length > 0) {
        attRows.push({
          "Attender": "Total",
          "Total Calls": attenderTotals.total,
          "Outgoing": attenderTotals.outgoing,
          "Incoming": attenderTotals.incoming,
          "Interested Calls": attenderTotals.interested,
          "Reg.Done": attenderTotals.regDone,
          "Pending": attenderTotals.pending,
          "Progress (%)": attenderTotals.total ? `${Math.round(((attenderTotals.total - attenderTotals.pending) / attenderTotals.total) * 100)}%` : "0%"
        });
      }
      appendSectionSheet(wb, "Per Attender Breakdown", "Per Attender Breakdown", attRows);

      // 7. Per Data Entry Operator Breakdown
      const opRows = dataEntryStats.map(op => ({
        "Operator Name": op.name,
        "Total Entries Logged": op.totalEntries,
        "Reg.Done Entries": op.regDone
      }));
      if (opRows.length > 0) {
        opRows.push({
          "Operator Name": "Total",
          "Total Entries Logged": dataEntryTotals.totalEntries,
          "Reg.Done Entries": dataEntryTotals.regDone
        });
      }
      appendSectionSheet(wb, "Data Entry Operator Breakdown", "Per Data Entry Operator Breakdown", opRows);

      // 8. Interested Calls
      const intRows = interestedCallsList.map(item => ({
        "Name": item.name,
        "Phone": item.phone,
        "City": item.city,
        "Khoji": item.khoji,
        "Called For": item.calledFor,
        "Attender": item.attender,
        "Status": item.status,
        "Date & Time": item.dateTime,
        "Remark": item.remark
      }));
      appendSectionSheet(wb, "Interested Calls", "Interested Calls — Logged Activities", intRows);

      // 9. Registered & Converted Leads
      const regRows = conversionsList.map(c => {
        const dateVal = parseTimestamp(c.timestamp || c.registeredAt || c.lastCalledAt || c.createdAt);
        const dateStr = dateVal ? dateVal.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
        const attenderName = renderVal(c.attenderName || c.attender, "Unassigned");
        const rawType = String(c.callType || c.callDirection || c.type || c.direction || "").toLowerCase().trim();
        const isInc = rawType === "incoming" || rawType === "in" || rawType.includes("incoming") || rawType.includes("inbound");

        return {
          "Name": renderVal(c.contactName || c.name || c.Name, "Unknown"),
          "Phone": getContactPhone(c) || renderVal(c.contactPhone || c.phone || c.Phone || c.Mobile || c.mobile || c.normalizedMobile, "—"),
          "City": renderVal(c.contactCity || c.city, "—"),
          "Khoji Type": getContactKhoji(c),
          "Registration Type": c.isGroupMember ? "Group Member" : "Primary",
          "Primary Contact": c.isGroupMember ? (c.primaryContactName || "") : "",
          "Lead Owner": c.leadOwnerName || attenderName,
          "Shared Conversion": c.isSharedConversion ? "Shared" : "Direct",
          "Converted By": c.convertedBy || c.convertingAttenderName || (c.isSharedConversion ? "Team" : attenderName),
          "Program": renderVal(c.programName || c.calledFor, "—"),
          "Tags": Array.isArray(c.tags) ? c.tags.join(", ") : "",
          "Call Type": isInc ? "Incoming (Inc)" : "Outgoing (Out)",
          "Lead Origin": sanitizeSource(getContactLeadOrigin(c), "Unspecified"),
          "Current Source": sanitizeSource(c.source || c.Source, "Unspecified"),
          "Called For": renderVal(c.calledFor || c.programName, "—"),
          "Date & Time": dateStr,
          "Remarks": renderVal(c.remark || c.Remark, "—")
        };
      });
      appendSectionSheet(wb, "Registered & Converted Leads", "Registered & Converted Leads", regRows);

      // 10. Filtered Call Logs
      const logRows = filteredLogs.map(log => {
        const ts = parseTimestamp(log.timestamp || log.lastCalledAt || log.updatedAt || log.createdAt);
        const cbTs = log.callbackDate ? parseTimestamp(log.callbackDate) : null;
        return {
          "Date": ts ? getLocalDateStr(ts) : "",
          "Time": ts ? ts.toLocaleTimeString("en-IN") : "",
          "Name": renderVal(log.Name || log.contactName || log.name, "Unknown"),
          "Phone": getContactPhone(log) || renderVal(log.Phone || log.phone || log.Mobile || log.mobile, ""),
          "City": renderVal(log.city || log.City, ""),
          "Khoji Type": renderVal(log.Khoji || log.khoji, ""),
          "Called For": renderVal(log.calledFor || log["Called For"] || log.programName, ""),
          "Lead Origin": sanitizeSource(getContactLeadOrigin(log), "Unspecified"),
          "Current Source": sanitizeSource(getContactSource(log) || log.source || log.Source, "Unspecified"),
          "Call Purpose": String(log.purpose || log.callPurpose || "SALES").toUpperCase(),
          "Call Type": log.callType || log.callDirection || "",
          "Status": log.status || "Pending",
          "Pipeline Stage": getCanonicalStage(log),
          "Attender": renderVal(log.attenderName || log.assignedTo, "Unassigned"),
          "Callback Date": cbTs && !isNaN(cbTs.getTime()) ? getLocalDateStr(cbTs) : "",
          "Remark": log.remark || ""
        };
      });
      appendSectionSheet(wb, "Filtered Call Logs", "Filtered Call Logs", logRows);

      await downloadStyledWorkbook(wb, `Dashboard_Report_${todayStr}.xlsx`);
      toast.success("Dashboard workbook downloaded!");
    } catch (err) {
      console.error("Dashboard export failed:", err);
      toast.error("Failed to export workbook.");
    } finally {
      setIsExporting(false);
    }
  };

  const timeAgo = (ts) => {
    const diff = Date.now() - new Date(ts).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  };

  const activeFilters = selectedLeadOrigins.length + selectedProgramIds.length + selectedAttenderIds.length + selectedSources.length + selectedCalledFors.length + selectedStatuses.length + selectedCallTypes.length + selectedKhojiStatuses.length;

  return (
    <div className="space-y-6 max-w-[1400px] mx-auto">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 tracking-tight">Analytics Dashboard</h2>
          <p className="text-xs text-slate-500 mt-0.5">Call performance analytics and team metrics.</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {/* Source Analysis Segmented Control */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider px-2">Source analysis:</span>
            <button
              type="button"
              onClick={() => setSourceDimension("currentSource")}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                sourceDimension === "currentSource"
                  ? "bg-white text-indigo-600 shadow-2xs border border-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Current Source
            </button>
            <button
              type="button"
              onClick={() => setSourceDimension("leadOrigin")}
              className={`px-2.5 py-1 text-xs font-bold rounded-md transition-all cursor-pointer ${
                sourceDimension === "leadOrigin"
                  ? "bg-white text-indigo-600 shadow-2xs border border-slate-200"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Lead Origin
            </button>
          </div>

          <button
            onClick={handleExport}
            disabled={isExporting || (filteredLogs.length === 0 && programRegistrationsList.length === 0)}
            className="flex items-center gap-1.5 h-8 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-xs rounded-md transition-colors disabled:opacity-50 cursor-pointer shadow-2xs"
          >
            {isExporting ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
            {isExporting ? "Exporting..." : "Export Excel Workbook"}
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 shadow-2xs space-y-3">
        {/* Dropdowns grid */}
        <div className="flex flex-wrap items-center gap-2">
          <MultiSelect
            options={leadOriginOptions}
            selected={selectedLeadOrigins}
            onChange={setSelectedLeadOrigins}
            placeholder="Lead Origin"
            allLabel="All Lead Origins"
          />

          <MultiSelect
            options={sourceOptions}
            selected={selectedSources}
            onChange={setSelectedSources}
            placeholder="Current Source"
            allLabel="All Current Sources"
          />

          <MultiSelect
            options={programOptions}
            selected={selectedProgramIds}
            onChange={setSelectedProgramIds}
            placeholder="Tags"
            allLabel="All Tags"
          />

          <MultiSelect
            options={attenderOptions}
            selected={selectedAttenderIds}
            onChange={setSelectedAttenderIds}
            placeholder="Attenders"
            allLabel="All Attenders"
          />

          <MultiSelect
            options={calledForOptions}
            selected={selectedCalledFors}
            onChange={setSelectedCalledFors}
            placeholder="Called For"
            allLabel="All Called For"
          />

          <MultiSelect
            options={callTypeOptions}
            selected={selectedCallTypes}
            onChange={setSelectedCallTypes}
            placeholder="Call Type"
            allLabel="All Call Types"
          />

          <MultiSelect
            options={khojiStatusOptions}
            selected={selectedKhojiStatuses}
            onChange={setSelectedKhojiStatuses}
            placeholder="Khoji Status"
            allLabel="All Khoji Statuses"
          />
        </div>

        {/* Date range toolbar & Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">Date Range:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={e => setDateFrom(e.target.value)}
              className="h-8 px-2.5 bg-white border border-slate-200 rounded-md text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
            <span className="text-slate-400 text-xs font-medium">→</span>
            <input
              type="date"
              value={dateTo}
              onChange={e => setDateTo(e.target.value)}
              className="h-8 px-2.5 bg-white border border-slate-200 rounded-md text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />

            {(() => {
              const todayObj = new Date();
              const todayStr = `${todayObj.getFullYear()}-${String(todayObj.getMonth() + 1).padStart(2, "0")}-${String(todayObj.getDate()).padStart(2, "0")}`;
              const isTodaySelected = dateFrom === todayStr && dateTo === todayStr;

              const yr = todayObj.getFullYear();
              const mn = todayObj.getMonth();
              const firstDayStr = `${yr}-${String(mn + 1).padStart(2, "0")}-01`;
              const lastDay = new Date(yr, mn + 1, 0).getDate();
              const lastDayStr = `${yr}-${String(mn + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
              const isThisMonthSelected = dateFrom === firstDayStr && dateTo === lastDayStr;

              return (
                <div className="flex items-center gap-1 ml-1">
                  <button
                    onClick={() => { setDateFrom(todayStr); setDateTo(todayStr); }}
                    className={`h-8 px-2.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      isTodaySelected
                        ? "bg-indigo-600 border-indigo-600 text-white"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    Today
                  </button>
                  <button
                    onClick={() => { setDateFrom(firstDayStr); setDateTo(lastDayStr); }}
                    className={`h-8 px-2.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      isThisMonthSelected
                        ? "bg-indigo-600 border-indigo-600 text-white"
                        : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    This Month
                  </button>
                </div>
              );
            })()}
          </div>

          <div className="flex items-center gap-2">
            {isDataLoading ? (
              <span className="text-xs text-indigo-600 font-semibold animate-pulse">Syncing calls...</span>
            ) : (
              <span className="text-xs text-slate-500 font-medium">{filteredLogs.length} total activities ({totalPhysicalCalls} physical calls)</span>
            )}

            {activeFilters > 0 && (
              <button
                onClick={() => {
                  setSelectedLeadOrigins([]);
                  setSelectedProgramIds([]);
                  setSelectedAttenderIds([]);
                  setSelectedSources([]);
                  setSelectedCalledFors([]);
                  setSelectedStatuses([]);
                  setSelectedCallTypes([]);
                  setSelectedKhojiStatuses([]);
                  setDateFrom(currentMonthFirstDay);
                  setDateTo(currentMonthLastDay);
                }}
                className="flex items-center gap-1 h-8 px-2.5 bg-rose-50 text-rose-600 border border-rose-200 rounded-md text-xs font-medium hover:bg-rose-100 transition-colors cursor-pointer"
              >
                <X size={12} /> Clear filters
                <span className="bg-rose-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] font-bold">{activeFilters}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          {
            label: "Total Calls",
            value: totalPhysicalCalls,
            trend: kpiTrends.calls,
            sub: "Physical call events (contact.history)",
            inspectable: true,
            onClickInspect: () => openDashboardInspect(
              "Total Calls — Physical Call Events",
              `All ${physicalCallsList.length} physical call events in the selected period`,
              physicalCallsList,
              "interested_calls"
            )
          },
          { 
            label: "Total Registrations", 
            value: programRegistrationsList.length, 
            trend: kpiTrends.registrations,
            color: "text-emerald-600", 
            sub: "Total program registrations by registration ID", 
            inspectable: true,
            onClickInspect: () => {
              setInspectModal({
                title: "Program Registrations — By Registration ID",
                subtitle: "Total program registrations tracked by unique registration ID",
                type: "registered_programs",
                items: programRegistrationsList
              });
            }
          },
          { 
            label: "Interested Calls", 
            value: totalInterestedCalls, 
            trend: kpiTrends.interested,
            color: "text-amber-600", 
            sub: "Calls logged with Interested outcome", 
            inspectable: true,
            onClickInspect: () => {
              setInspectModal({
                title: "Interested Calls — Logged Activities",
                subtitle: "Every call logged with Interested outcome (with Date & Time)",
                type: "interested_calls",
                items: interestedCallsList
              });
            }
          },
        ].map(s => (
          <div
            key={s.label}
            role="button"
            tabIndex={0}
            onClick={s.onClickInspect}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); s.onClickInspect?.(); } }}
            className="bg-white hover:bg-slate-50/80 p-3.5 rounded-lg border border-slate-200 hover:border-indigo-300 shadow-2xs flex flex-col justify-between transition-all cursor-pointer group"
            title={`Click to inspect ${s.label}`}
          >
            <div>
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-slate-500 group-hover:text-indigo-700 uppercase tracking-wider transition-colors">{s.label}</p>
                {s.inspectable && (
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); s.onClickInspect?.(); }}
                    className="px-2 py-0.5 bg-emerald-50 group-hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                    title={`Inspect ${s.label}`}
                  >
                    <Eye size={12} /> Inspect
                  </button>
                )}
              </div>
              {isDataLoading ? (
                <div className="h-8 w-24 bg-slate-200 animate-pulse rounded-md mt-1" />
              ) : (
                <div className="flex items-center gap-2 mt-1 min-w-0 flex-wrap">
                  <p className={`text-2xl font-bold ${s.color || "text-slate-900"} tabular-nums leading-tight`}>
                    <AnimatedNumber value={s.value} />
                  </p>
                  <TrendBadge trend={s.trend} comparisonWindow={comparisonWindow} loading={trendsLoading} />
                </div>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-3">Call Outcomes Distribution (Event Count)</h3>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 h-[220px]">
            <div className="w-full sm:w-1/2 h-[200px]">
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie
                    data={outcomeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={75}
                    innerRadius={45}
                    paddingAngle={2}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const outcomeName = entry?.name || entry?.payload?.name;
                      if (!outcomeName) return;
                      openDashboardInspect(
                        `Call Outcome — ${outcomeName}`,
                        `${entry?.value || 0} physical calls with outcome "${outcomeName}"`,
                        physicalCallsList.filter(l => (getCanonicalStatus(l.status) || "Pending") === outcomeName),
                        "interested_calls"
                      );
                    }}
                  >
                    {outcomeData.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} className="focus:outline-none cursor-pointer" />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "none", borderRadius: "6px", color: "#fff", fontSize: "12px" }}
                    itemStyle={{ color: "#fff" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-full sm:w-1/2 grid grid-cols-1 gap-y-1.5 text-xs font-medium text-slate-600 self-center max-h-[190px] overflow-y-auto pr-1">
              {(() => {
                const total = outcomeData.reduce((sum, item) => sum + item.value, 0);
                return outcomeData.map((item, i) => (
                  <button
                    type="button"
                    key={item.name}
                    onClick={() => openDashboardInspect(
                      `Call Outcome — ${renderVal(item.name)}`,
                      `${item.value} physical calls with outcome "${renderVal(item.name)}"`,
                      physicalCallsList.filter(l => (getCanonicalStatus(l.status) || "Pending") === item.name),
                      "interested_calls"
                    )}
                    className="w-full flex items-center justify-between py-1 px-1.5 rounded hover:bg-slate-100 border-b border-slate-100 last:border-0 min-w-0 cursor-pointer text-left transition-colors"
                    title={`Click to inspect ${renderVal(item.name)} calls`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: COLORS[i % COLORS.length] }} />
                      <span className="truncate text-slate-700" title={renderVal(item.name)}>{renderVal(item.name)}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 ml-1">
                      <span className="text-slate-900 font-semibold tabular-nums">{item.value}</span>
                      <span className="text-slate-400 text-[10px] tabular-nums">({total ? ((item.value / total) * 100).toFixed(0) : 0}%)</span>
                    </div>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>

        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-3">Calls by Attender</h3>
          <div className="w-full min-h-[220px]">
            <ResponsiveContainer width="100%" height={220} minWidth={0} minHeight={180}>
              <BarChart data={attenderStats} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#64748b" }} />
                <YAxis dataKey="name" type="category" width={85} tick={{ fontSize: 11, fill: "#334155" }} />
                <Tooltip contentStyle={{ background: "#0f172a", border: "none", borderRadius: "6px", color: "#fff", fontSize: "12px" }} />
                <Bar
                  dataKey="total"
                  fill="#6366f1"
                  radius={[0, 4, 4, 0]}
                  className="cursor-pointer"
                  onClick={(data) => {
                    const att = data?.payload || data;
                    if (!att?.name) return;
                    const calls = getAttenderPhysicalCalls(att);
                    openDashboardInspect(
                      `${renderVal(att.name)} — Total Calls`,
                      `${calls.length} physical calls by ${renderVal(att.name)}`,
                      calls,
                      "interested_calls"
                    );
                  }}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 2: Call Purpose & Objection Reasons Analytics */}
      <div className="grid md:grid-cols-2 gap-4">
        {/* Call Purpose Split */}
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs">
          <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-3 flex items-center justify-between">
            <span>Call Purpose Breakdown</span>
            <span className="text-[10px] text-slate-400 font-normal">Sales vs Query vs Reminder</span>
          </h3>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 h-[200px]">
            <div className="w-full sm:w-1/2 h-[180px]">
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie
                    data={callPurposeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={65}
                    innerRadius={35}
                    paddingAngle={2}
                    className="cursor-pointer"
                    onClick={(entry) => {
                      const pName = entry?.name || entry?.payload?.name;
                      if (!pName) return;
                      const key = pName.toLowerCase().includes("query") ? "QUERY" : pName.toLowerCase().includes("reminder") ? "REMINDER" : "SALES";
                      const items = physicalCallsList.filter(l => {
                        const p = String(l.purpose || l.callPurpose || "SALES").toUpperCase();
                        return key === "SALES" ? (p !== "QUERY" && p !== "REMINDER") : p === key;
                      });
                      openDashboardInspect(
                        `Call Purpose — ${pName}`,
                        `${items.length} ${pName.toLowerCase()} in the selected period`,
                        items,
                        "interested_calls"
                      );
                    }}
                  >
                    {callPurposeData.map((entry, i) => (
                      <Cell key={i} fill={entry.fill} className="focus:outline-none cursor-pointer" />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: "#0f172a", border: "none", borderRadius: "6px", color: "#fff", fontSize: "12px" }}
                    itemStyle={{ color: "#fff" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-full sm:w-1/2 grid grid-cols-1 gap-y-2 text-xs font-medium text-slate-600 self-center">
              {(() => {
                const total = callPurposeData.reduce((sum, item) => sum + item.value, 0);
                return callPurposeData.map((item) => (
                  <button
                    type="button"
                    key={item.name}
                    onClick={() => {
                      const key = item.name.toLowerCase().includes("query") ? "QUERY" : item.name.toLowerCase().includes("reminder") ? "REMINDER" : "SALES";
                      const items = physicalCallsList.filter(l => {
                        const p = String(l.purpose || l.callPurpose || "SALES").toUpperCase();
                        return key === "SALES" ? (p !== "QUERY" && p !== "REMINDER") : p === key;
                      });
                      openDashboardInspect(
                        `Call Purpose — ${item.name}`,
                        `${items.length} ${item.name.toLowerCase()} in the selected period`,
                        items,
                        "interested_calls"
                      );
                    }}
                    className="w-full flex items-center justify-between py-1 px-1.5 rounded hover:bg-slate-100 border-b border-slate-100 last:border-0 cursor-pointer text-left transition-colors"
                    title={`Click to inspect ${item.name}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.fill }} />
                      <span className="text-slate-700 font-medium">{item.name}</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-slate-900 font-bold tabular-nums">{item.value}</span>
                      <span className="text-slate-400 text-[10px] tabular-nums">({total ? ((item.value / total) * 100).toFixed(0) : 0}%)</span>
                    </div>
                  </button>
                ));
              })()}
            </div>
          </div>
        </div>

        {/* Callback Compliance & Overdue Follow-ups */}
        <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-2xs flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2 flex items-center justify-between">
              <span>Callback Compliance & Follow-ups</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-slate-400 font-normal hidden sm:inline">Attender Follow-up Rate</span>
                <button
                  type="button"
                  onClick={() => {
                    setInspectModal({
                      title: "Scheduled Callbacks — All Follow-up Leads",
                      subtitle: `All scheduled callbacks in the selected period (${callbackComplianceMetrics.totalScheduled} total)`,
                      type: "callbacks",
                      items: callbackComplianceMetrics.allItems,
                      defaultFilter: "all"
                    });
                  }}
                  className="px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                  title="Inspect all scheduled callbacks"
                >
                  <Eye size={12} /> Inspect
                </button>
              </div>
            </h3>

            {/* Compliance KPI Banner */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setInspectModal({
                  title: "Scheduled Callbacks — All Follow-up Leads",
                  subtitle: `All scheduled callbacks in the selected period (${callbackComplianceMetrics.totalScheduled} total)`,
                  type: "callbacks",
                  items: callbackComplianceMetrics.allItems,
                  defaultFilter: "all"
                });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setInspectModal({
                    title: "Scheduled Callbacks — All Follow-up Leads",
                    subtitle: `All scheduled callbacks in the selected period (${callbackComplianceMetrics.totalScheduled} total)`,
                    type: "callbacks",
                    items: callbackComplianceMetrics.allItems,
                    defaultFilter: "all"
                  });
                }
              }}
              className="flex items-center justify-between bg-slate-50 hover:bg-slate-100/80 p-2.5 rounded-md border border-slate-100 hover:border-slate-300 mb-3 cursor-pointer transition-colors"
              title="Click to inspect all scheduled callbacks"
            >
              <div>
                <p className="text-[10px] uppercase font-bold text-slate-400">On-Time Compliance</p>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className={`text-2xl font-bold tabular-nums ${
                    callbackComplianceMetrics.complianceRate >= 80 ? "text-emerald-600" :
                    callbackComplianceMetrics.complianceRate >= 50 ? "text-amber-600" : "text-rose-600"
                  }`}>
                    {callbackComplianceMetrics.complianceRate}%
                  </span>
                  <span className="text-xs font-medium text-slate-500">Rate</span>
                </div>
              </div>
              <div className="text-right">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setInspectModal({
                      title: callbackComplianceMetrics.overdue > 0 ? "Overdue Callbacks — Follow-up Leads" : "Scheduled Callbacks — All Follow-up Leads",
                      subtitle: callbackComplianceMetrics.overdue > 0
                        ? `Follow-ups past their scheduled callback date (${callbackComplianceMetrics.overdue} leads)`
                        : `All scheduled callbacks (${callbackComplianceMetrics.totalScheduled} total)`,
                      type: "callbacks",
                      items: callbackComplianceMetrics.allItems,
                      defaultFilter: callbackComplianceMetrics.overdue > 0 ? "overdue" : "all"
                    });
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer hover:opacity-85 transition-opacity ${
                    callbackComplianceMetrics.overdue > 0 ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-700"
                  }`}
                >
                  {callbackComplianceMetrics.overdue > 0 ? `${callbackComplianceMetrics.overdue} Overdue` : "All Callbacks Up-to-Date"}
                </button>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1 mb-3">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                <span>Completed vs Overdue Progress</span>
                <button
                  type="button"
                  onClick={() => setInspectModal({
                    title: "Completed Callbacks — Follow-up Leads",
                    subtitle: `${callbackComplianceMetrics.completed} of ${callbackComplianceMetrics.totalScheduled} scheduled callbacks completed`,
                    type: "callbacks",
                    items: callbackComplianceMetrics.allItems,
                    defaultFilter: "completed"
                  })}
                  className="hover:text-indigo-600 hover:underline cursor-pointer tabular-nums"
                >
                  {callbackComplianceMetrics.completed} / {callbackComplianceMetrics.totalScheduled} Callbacks
                </button>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
                {callbackComplianceMetrics.totalScheduled > 0 ? (
                  <>
                    <div
                      onClick={() => setInspectModal({
                        title: "Completed Callbacks — Follow-up Leads",
                        subtitle: `${callbackComplianceMetrics.completed} completed follow-ups`,
                        type: "callbacks",
                        items: callbackComplianceMetrics.allItems,
                        defaultFilter: "completed"
                      })}
                      className="h-full bg-emerald-500 hover:bg-emerald-600 transition-all duration-300 cursor-pointer"
                      style={{ width: `${(callbackComplianceMetrics.completed / callbackComplianceMetrics.totalScheduled) * 100}%` }}
                      title={`Completed: ${callbackComplianceMetrics.completed} (click to inspect)`}
                    />
                    <div
                      onClick={() => setInspectModal({
                        title: "Overdue Callbacks — Follow-up Leads",
                        subtitle: `${callbackComplianceMetrics.overdue} overdue follow-ups`,
                        type: "callbacks",
                        items: callbackComplianceMetrics.allItems,
                        defaultFilter: "overdue"
                      })}
                      className="h-full bg-rose-500 hover:bg-rose-600 transition-all duration-300 cursor-pointer"
                      style={{ width: `${(callbackComplianceMetrics.overdue / callbackComplianceMetrics.totalScheduled) * 100}%` }}
                      title={`Overdue: ${callbackComplianceMetrics.overdue} (click to inspect)`}
                    />
                    <div
                      onClick={() => setInspectModal({
                        title: "Upcoming Callbacks — Follow-up Leads",
                        subtitle: `${callbackComplianceMetrics.upcoming} upcoming follow-ups`,
                        type: "callbacks",
                        items: callbackComplianceMetrics.allItems,
                        defaultFilter: "upcoming"
                      })}
                      className="h-full bg-sky-400 hover:bg-sky-500 transition-all duration-300 cursor-pointer"
                      style={{ width: `${(callbackComplianceMetrics.upcoming / callbackComplianceMetrics.totalScheduled) * 100}%` }}
                      title={`Scheduled/Upcoming: ${callbackComplianceMetrics.upcoming} (click to inspect)`}
                    />
                  </>
                ) : (
                  <div className="h-full bg-slate-200 w-full" />
                )}
              </div>
            </div>

            {/* 3 Metric Pill Grid */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  setInspectModal({
                    title: "Completed Callbacks — Follow-up Leads",
                    subtitle: `Follow-ups that were successfully called or completed (${callbackComplianceMetrics.completed} leads)`,
                    type: "callbacks",
                    items: callbackComplianceMetrics.allItems,
                    defaultFilter: "completed"
                  });
                }}
                className="bg-emerald-50/60 hover:bg-emerald-100/80 border border-emerald-100 hover:border-emerald-300 p-2 rounded text-center transition-all cursor-pointer group"
                title="Click to inspect completed callbacks"
              >
                <div className="flex items-center justify-center gap-1">
                  <p className="text-[10px] text-emerald-700 font-medium">Completed</p>
                  <Eye size={10} className="text-emerald-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <p className="text-base font-bold text-emerald-800 mt-0.5">{callbackComplianceMetrics.completed}</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInspectModal({
                    title: "Overdue Callbacks — Follow-up Leads",
                    subtitle: `Follow-ups past their scheduled callback date (${callbackComplianceMetrics.overdue} leads)`,
                    type: "callbacks",
                    items: callbackComplianceMetrics.allItems,
                    defaultFilter: "overdue"
                  });
                }}
                className="bg-rose-50/60 hover:bg-rose-100/80 border border-rose-100 hover:border-rose-300 p-2 rounded text-center transition-all cursor-pointer group"
                title="Click to inspect overdue callbacks"
              >
                <div className="flex items-center justify-center gap-1">
                  <p className="text-[10px] text-rose-700 font-medium">Overdue</p>
                  <Eye size={10} className="text-rose-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <p className="text-base font-bold text-rose-800 mt-0.5">{callbackComplianceMetrics.overdue}</p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInspectModal({
                    title: "Upcoming Callbacks — Follow-up Leads",
                    subtitle: `Follow-ups scheduled for today or future dates (${callbackComplianceMetrics.upcoming} leads)`,
                    type: "callbacks",
                    items: callbackComplianceMetrics.allItems,
                    defaultFilter: "upcoming"
                  });
                }}
                className="bg-sky-50/60 hover:bg-sky-100/80 border border-sky-100 hover:border-sky-300 p-2 rounded text-center transition-all cursor-pointer group"
                title="Click to inspect upcoming callbacks"
              >
                <div className="flex items-center justify-center gap-1">
                  <p className="text-[10px] text-sky-700 font-medium">Upcoming</p>
                  <Eye size={10} className="text-sky-600 opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <p className="text-base font-bold text-sky-800 mt-0.5">{callbackComplianceMetrics.upcoming}</p>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Attender Breakdown Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">Per Attender Breakdown</h3>
            <p className="text-xs text-slate-500 mt-0.5">Click any attender row to inspect the exact leads & calls being counted.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                {["Attender", "Total Calls", "Outgoing", "Incoming", "Interested Calls", "Reg.Done", "Pending", "Progress"].map(h => (
                  <th key={h} className="px-3.5 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {attenderStats.map((a, i) => {
                const openAttCalls = (label, filterFn) => {
                  const calls = getAttenderPhysicalCalls(a);
                  const subset = filterFn ? calls.filter(filterFn) : calls;
                  openDashboardInspect(`${renderVal(a.name)} — ${label}`, `${subset.length} matching records`, subset, "interested_calls");
                };
                return (
                <tr 
                  key={`${a.id || a.name}_${i}`} 
                  className="hover:bg-slate-50 transition-colors group"
                >
                  <td
                    onClick={() => openAttCalls("All Calls", null)}
                    className="px-3.5 py-2.5 font-semibold text-slate-900 hover:text-indigo-600 hover:underline cursor-pointer flex items-center gap-1.5"
                    title="Click to inspect all calls by this attender"
                  >
                    {renderVal(a.name)}
                    <Eye size={11} className="text-slate-300 group-hover:text-indigo-500 transition-colors" />
                  </td>
                  <td
                    onClick={() => openAttCalls("Total Calls", null)}
                    className="px-3.5 py-2.5 font-bold text-slate-900 tabular-nums cursor-pointer hover:bg-slate-100"
                    title="Click to inspect total calls"
                  >
                    {a.total}
                  </td>
                  <td
                    onClick={() => openAttCalls("Outgoing Calls", l => !(l.callType || l.callDirection || "").toLowerCase().startsWith("in"))}
                    className="px-3.5 py-2.5 text-slate-700 tabular-nums cursor-pointer hover:bg-indigo-50"
                    title="Click to inspect outgoing calls"
                  >
                    {a.outgoing}
                  </td>
                  <td
                    onClick={() => openAttCalls("Incoming Calls", l => (l.callType || l.callDirection || "").toLowerCase().startsWith("in"))}
                    className="px-3.5 py-2.5 text-slate-700 tabular-nums cursor-pointer hover:bg-emerald-50"
                    title="Click to inspect incoming calls"
                  >
                    {a.incoming}
                  </td>
                  <td
                    onClick={() => openAttCalls("Interested Calls", l => getCanonicalStatus(l.status) === "Interested")}
                    className="px-3.5 py-2.5 text-amber-600 font-semibold tabular-nums cursor-pointer hover:bg-amber-50"
                    title="Click to inspect interested calls"
                  >
                    {a.interested}
                  </td>
                  <td
                    onClick={() => {
                      const regs = getAttenderRegs(a);
                      openDashboardInspect(`${renderVal(a.name)} — Reg.Done`, `${regs.length} registrations`, regs, "registered_programs");
                    }}
                    className="px-3.5 py-2.5 text-emerald-600 font-semibold tabular-nums cursor-pointer hover:bg-emerald-50"
                    title="Click to inspect registrations"
                  >
                    {a.regDone}
                  </td>
                  <td
                    onClick={() => openAttCalls("Pending Calls", l => { const s = getCanonicalStatus(l.status); return !s || s === "Pending"; })}
                    className="px-3.5 py-2.5 text-slate-500 tabular-nums cursor-pointer hover:bg-slate-100"
                    title="Click to inspect pending calls"
                  >
                    {a.pending}
                  </td>
                  <td
                    onClick={() => openAttCalls("Completed Progress Calls", l => { const s = getCanonicalStatus(l.status); return Boolean(s) && s !== "Pending"; })}
                    className="px-3.5 py-2.5 cursor-pointer hover:bg-indigo-50/50"
                    title="Click to inspect non-pending calls"
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden min-w-[70px]">
                        <div className="h-full bg-indigo-500 rounded-full transition-all duration-300"
                          style={{ width: `${a.total ? Math.round(((a.total - a.pending) / a.total) * 100) : 0}%` }} />
                      </div>
                      <span className="text-[11px] font-semibold text-slate-500 whitespace-nowrap tabular-nums">
                        {a.total ? Math.round(((a.total - a.pending) / a.total) * 100) : 0}%
                      </span>
                    </div>
                  </td>
                </tr>
                );
              })}
              {attenderStats.length === 0 && (
                <tr><td colSpan={8} className="py-8 text-center text-slate-400 font-medium">No data for this selection.</td></tr>
              )}
            </tbody>
            {attenderStats.length > 0 && (
              <tfoot className="bg-slate-100/90 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td
                    onClick={() => openDashboardInspect("All Attenders — Total Calls", `${physicalCallsList.length} physical calls`, physicalCallsList, "interested_calls")}
                    className="px-3.5 py-3 uppercase tracking-wider text-[11px] font-extrabold text-slate-900 cursor-pointer hover:underline"
                  >
                    Total
                  </td>
                  <td
                    onClick={() => openDashboardInspect("All Attenders — Total Calls", `${physicalCallsList.length} physical calls`, physicalCallsList, "interested_calls")}
                    className="px-3.5 py-3 font-extrabold text-slate-900 tabular-nums cursor-pointer hover:bg-slate-200/70"
                  >
                    {attenderTotals.total}
                  </td>
                  <td
                    onClick={() => {
                      const items = physicalCallsList.filter(l => !(l.callType || l.callDirection || "").toLowerCase().startsWith("in"));
                      openDashboardInspect("All Attenders — Outgoing Calls", `${items.length} outgoing calls`, items, "interested_calls");
                    }}
                    className="px-3.5 py-3 text-slate-800 tabular-nums cursor-pointer hover:bg-indigo-100/70"
                  >
                    {attenderTotals.outgoing}
                  </td>
                  <td
                    onClick={() => {
                      const items = physicalCallsList.filter(l => (l.callType || l.callDirection || "").toLowerCase().startsWith("in"));
                      openDashboardInspect("All Attenders — Incoming Calls", `${items.length} incoming calls`, items, "interested_calls");
                    }}
                    className="px-3.5 py-3 text-slate-800 tabular-nums cursor-pointer hover:bg-emerald-100/70"
                  >
                    {attenderTotals.incoming}
                  </td>
                  <td
                    onClick={() => openDashboardInspect("All Attenders — Interested Calls", `${interestedCallsList.length} interested calls`, interestedCallsList, "interested_calls")}
                    className="px-3.5 py-3 text-amber-700 font-bold tabular-nums cursor-pointer hover:bg-amber-100/70"
                  >
                    {attenderTotals.interested}
                  </td>
                  <td
                    onClick={() => openDashboardInspect("All Attenders — Reg.Done", `${programRegistrationsList.length} registrations`, programRegistrationsList, "registered_programs")}
                    className="px-3.5 py-3 text-emerald-700 font-extrabold tabular-nums cursor-pointer hover:bg-emerald-100/70"
                  >
                    {attenderTotals.regDone}
                  </td>
                  <td
                    onClick={() => {
                      const items = physicalCallsList.filter(l => { const s = getCanonicalStatus(l.status); return !s || s === "Pending"; });
                      openDashboardInspect("All Attenders — Pending Calls", `${items.length} pending calls`, items, "interested_calls");
                    }}
                    className="px-3.5 py-3 text-slate-600 tabular-nums cursor-pointer hover:bg-slate-200/70"
                  >
                    {attenderTotals.pending}
                  </td>
                  <td
                    onClick={() => {
                      const items = physicalCallsList.filter(l => { const s = getCanonicalStatus(l.status); return Boolean(s) && s !== "Pending"; });
                      openDashboardInspect("All Attenders — Completed Progress Calls", `${items.length} non-pending calls`, items, "interested_calls");
                    }}
                    className="px-3.5 py-3 cursor-pointer hover:bg-indigo-100/60"
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden min-w-[70px]">
                        <div
                          className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                          style={{ width: `${attenderTotals.total ? Math.round(((attenderTotals.total - attenderTotals.pending) / attenderTotals.total) * 100) : 0}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-extrabold text-slate-900 whitespace-nowrap tabular-nums">
                        {attenderTotals.total ? Math.round(((attenderTotals.total - attenderTotals.pending) / attenderTotals.total) * 100) : 0}%
                      </span>
                    </div>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Data Entry Operator Breakdown Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">Per Data Entry Operator Breakdown</h3>
            <p className="text-xs text-slate-500 mt-0.5">Calls and entries logged by data entry operators on behalf of callers. Click any operator row to inspect exact entries.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Operator Name</th>
                <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Total Entries Logged</th>
                <th className="px-3.5 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wider">Reg.Done Entries</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {dataEntryStats.map((op, i) => {
                const openOpEntries = (label, filterFn) => {
                  const entries = getOperatorEntries(op);
                  const subset = filterFn ? entries.filter(filterFn) : entries;
                  openDashboardInspect(`${op.name} — ${label}`, `${subset.length} entries logged by ${op.name}`, subset, "interested_calls");
                };
                return (
                <tr 
                  key={`${op.id || op.name}_${i}`} 
                  className="hover:bg-slate-50 transition-colors group"
                >
                  <td
                    onClick={() => openOpEntries("All Entries", null)}
                    className="px-3.5 py-2.5 font-semibold text-slate-900 hover:text-indigo-600 hover:underline cursor-pointer flex items-center gap-1.5"
                    title="Click to inspect all entries logged by this operator"
                  >
                    {op.name}
                    <Eye size={11} className="text-slate-300 group-hover:text-indigo-500 transition-colors" />
                  </td>
                  <td
                    onClick={() => openOpEntries("Total Entries Logged", null)}
                    className="px-3.5 py-2.5 font-bold text-slate-900 tabular-nums cursor-pointer hover:bg-slate-100"
                    title="Click to inspect total entries"
                  >
                    {op.totalEntries}
                  </td>
                  <td
                    onClick={() => openOpEntries("Reg.Done Entries", l => getCanonicalStatus(l.status) === "Reg.Done")}
                    className="px-3.5 py-2.5 text-emerald-600 font-semibold tabular-nums cursor-pointer hover:bg-emerald-50"
                    title="Click to inspect Reg.Done entries"
                  >
                    {op.regDone}
                  </td>
                </tr>
                );
              })}
              {dataEntryStats.length === 0 && (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-slate-400 font-medium">
                    No data entry operators configured or no entries logged.
                  </td>
                </tr>
              )}
            </tbody>
            {dataEntryStats.length > 0 && (
              <tfoot className="bg-slate-100/90 border-t-2 border-slate-300 font-bold text-slate-900">
                <tr>
                  <td
                    onClick={() => {
                      const allOpEntries = physicalCallsList.filter(l => l.dataEntryOperatorId || l.dataEntryOperatorName || l.enteredBy);
                      openDashboardInspect("All Data Entry Operators — Total Entries", `${allOpEntries.length} entries`, allOpEntries, "interested_calls");
                    }}
                    className="px-3.5 py-3 uppercase tracking-wider text-[11px] font-extrabold text-slate-900 cursor-pointer hover:underline"
                  >
                    Total
                  </td>
                  <td
                    onClick={() => {
                      const allOpEntries = physicalCallsList.filter(l => l.dataEntryOperatorId || l.dataEntryOperatorName || l.enteredBy);
                      openDashboardInspect("All Data Entry Operators — Total Entries", `${allOpEntries.length} entries`, allOpEntries, "interested_calls");
                    }}
                    className="px-3.5 py-3 font-extrabold text-slate-900 tabular-nums cursor-pointer hover:bg-slate-200/70"
                  >
                    {dataEntryTotals.totalEntries}
                  </td>
                  <td
                    onClick={() => {
                      const allOpRegs = physicalCallsList.filter(l => (l.dataEntryOperatorId || l.dataEntryOperatorName || l.enteredBy) && getCanonicalStatus(l.status) === "Reg.Done");
                      openDashboardInspect("All Data Entry Operators — Reg.Done Entries", `${allOpRegs.length} Reg.Done entries`, allOpRegs, "interested_calls");
                    }}
                    className="px-3.5 py-3 text-emerald-700 font-extrabold tabular-nums cursor-pointer hover:bg-emerald-100/70"
                  >
                    {dataEntryTotals.regDone}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Converted Leads Table */}
      <div className="bg-white rounded-lg border border-slate-200 shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <span>🏆</span> Registered & Converted Leads ({conversionsList.length})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">Leads whose call outcome is marked as Registered/Reg.Done.</p>
          </div>
          <div className="relative max-w-xs w-full">
            <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Search size={13} />
            </span>
            <input
              type="text"
              placeholder="Search conversions..."
              value={conversionSearch}
              onChange={(e) => setConversionSearch(e.target.value)}
              className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded-md text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              <tr>
                {["Name & Contact", "Attender", "Tag / Program", "Call Type", "Source / Called For", "Date & Time", "Remarks"].map(h => (
                  <th key={h} className="px-3.5 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
              {paginatedConversions.map((c, idx) => {
                const dateVal = parseTimestamp(c.timestamp || c.registeredAt || c.lastCalledAt || c.createdAt);
                const dateStr = dateVal ? dateVal.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
                const cName = renderVal(c.contactName || c.name || c.Name, "Unknown");
                const cPhone = getContactPhone(c) || renderVal(c.contactPhone || c.phone || c.Phone || c.Mobile || c.mobile || c.normalizedMobile, "—");
                const cCity = renderVal(c.contactCity || c.city, "");
                const attenderName = renderVal(c.attenderName || c.attender, "Unassigned");
                const programName = renderVal(c.programName || c.calledFor, "—");
                const sourceVal = renderVal(c.source || c.Source, "—");
                const calledForVal = renderVal(c.calledFor || c.programName, "—");
                const feedbackVal = renderVal(c.feedback || c.userFeedback, "—");
                const remarkVal = renderVal(c.remark || c.Remark, "—");
                const rawType = String(c.callType || c.callDirection || c.type || c.direction || "").toLowerCase().trim();
                const isInc = rawType === "incoming" || rawType === "in" || rawType.includes("incoming") || rawType.includes("inbound");

                return (
                  <tr
                    key={idx}
                    onClick={() => openDashboardInspect(
                      `Registration — ${cName}`,
                      `${programName} • ${attenderName}`,
                      [c],
                      "registered_programs"
                    )}
                    className={`transition-colors cursor-pointer hover:bg-indigo-50/50 ${getGroupRowClass(c.isGroupMember)}`}
                    title="Click to inspect this registration"
                  >
                    {/* Name & Contact */}
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{cName}</span>
                        <GroupMemberBadge isGroupMember={c.isGroupMember} />
                      </div>
                      {cPhone && cPhone !== "—" && (
                        <div className="text-indigo-600 font-mono text-[11px]">
                          {cPhone} <GroupViaLabel isGroupMember={c.isGroupMember} primaryContactName={c.primaryContactName} />
                        </div>
                      )}
                      {cCity && cCity !== "—" && <div className="text-[10px] text-slate-400">{cCity}</div>}
                    </td>
                    {/* Attender */}
                    <td className="px-3.5 py-2.5 font-medium text-slate-700">
                      {c.isSharedConversion ? (
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900">{c.leadOwnerName || attenderName}</span>
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200" title="Shared Lead Conversion">
                              🏆 Shared
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Converted by: <span className="font-medium text-indigo-600">{c.convertedBy || c.convertingAttenderName || "Team"}</span>
                          </div>
                        </div>
                      ) : (
                        attenderName
                      )}
                    </td>
                    {/* Tag / Program */}
                    <td className="px-3.5 py-2.5">
                      <div className="text-slate-700 font-medium truncate max-w-[140px]">{programName}</div>
                      {c.tags && c.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-0.5">
                          {c.tags.slice(0, 2).map((t, tIdx) => (
                            <span key={tIdx} className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-[9px] font-semibold">
                              {renderVal(t)}
                            </span>
                          ))}
                          {c.tags.length > 2 && (
                            <span className="text-[9px] text-slate-400">+{c.tags.length - 2}</span>
                          )}
                        </div>
                      )}
                    </td>
                    {/* Call Type */}
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        isInc ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "bg-blue-100 text-blue-800 border border-blue-300"
                      }`}>
                        {isInc ? "Incoming (Inc)" : "Outgoing (Out)"}
                      </span>
                    </td>
                    {/* Source / Called For */}
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium text-slate-700">{sourceVal}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Called for: {calledForVal}</div>
                    </td>
                    {/* Date & Time */}
                    <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">
                      {dateStr}
                    </td>
                    {/* Remarks */}
                    <td className="px-3.5 py-2.5">
                      <p className="max-w-[180px] truncate text-slate-600" title={remarkVal}>
                        {remarkVal}
                      </p>
                    </td>
                  </tr>
                );
              })}
              {paginatedConversions.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400 font-medium">
                    No conversions match the current filters and search query.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination controls */}
        {totalConvPages > 1 && (
          <div className="p-3 border-t border-slate-200 flex items-center justify-between bg-slate-50">
            <span className="text-xs text-slate-500 font-medium">
              Showing {Math.min(searchedConversions.length, (convPage - 1) * convPerPage + 1)}-{Math.min(searchedConversions.length, convPage * convPerPage)} of {searchedConversions.length} entries
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setConvPage(p => Math.max(1, p - 1))}
                disabled={convPage === 1}
                className="h-7 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-medium rounded transition-colors cursor-pointer"
              >
                Previous
              </button>
              <span className="px-2 text-xs font-medium text-slate-600">
                Page {convPage} of {totalConvPages}
              </span>
              <button
                onClick={() => setConvPage(p => Math.min(totalConvPages, p + 1))}
                disabled={convPage === totalConvPages}
                className="h-7 px-2.5 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-medium rounded transition-colors cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Drill-down Modal for Selected Attender */}
      {selectedAttenderDetails && createPortal(
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedAttenderDetails(null); }}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 md:p-6 animate-fade-in"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xl max-w-5xl w-full h-[90vh] max-h-[850px] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base sm:text-lg text-slate-900 leading-tight">
                    Calls & Leads Breakdown
                  </h3>
                  <span className="text-slate-400 font-normal text-xs sm:text-sm">for</span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/70 text-indigo-700 font-bold text-xs sm:text-sm">
                    {typeof selectedAttenderDetails === "object" ? selectedAttenderDetails.name : selectedAttenderDetails}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 font-medium">
                  Date Range: <span className="font-semibold text-slate-700">{dateFrom}</span> to <span className="font-semibold text-slate-700">{dateTo}</span>
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setSelectedAttenderDetails(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                title="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Controls Bar */}
            <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="relative flex-1 sm:max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search leads by name, phone, status, remark..."
                  value={attenderModalSearch}
                  onChange={e => setAttenderModalSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors shadow-2xs"
                />
                {attenderModalSearch && (
                  <button 
                    type="button"
                    onClick={() => setAttenderModalSearch("")} 
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer transition-colors"
                    title="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 shrink-0">
                <span>Total Counted Items:</span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs">
                  {attenderModalLeads.length}
                </span>
              </div>
            </div>

            {/* Content Table Area */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-50/30">
              {attenderModalLeads.length === 0 ? (
                <div className="text-center py-16 px-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto mb-3">
                    <Search size={20} />
                  </div>
                  <p className="text-sm font-bold text-slate-800">No matching leads found for this attender</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">Try adjusting the search query or date range filters to view counted records.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-2xs">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px] sticky top-0 z-10">
                      <tr>
                        <th className="px-3.5 py-2.5 w-12 text-center text-slate-400 font-mono">#</th>
                        <th className="px-3.5 py-2.5 min-w-[150px]">Lead Name</th>
                        <th className="px-3.5 py-2.5 min-w-[120px]">Phone</th>
                        <th className="px-3.5 py-2.5 text-center min-w-[90px]">Calls Done</th>
                        <th className="px-3.5 py-2.5 min-w-[110px]">Status</th>
                        <th className="px-3.5 py-2.5 min-w-[140px]">Call Time (IST)</th>
                        <th className="px-3.5 py-2.5 min-w-[90px]">Call Type</th>
                        <th className="px-3.5 py-2.5 min-w-[200px]">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {attenderModalLeads.map((log, i) => {
                        const callTime = parseTimestamp(log.timestamp || log.lastCalledAt || log.createdAt);
                        const timeStr = callTime && !isNaN(callTime.getTime()) 
                          ? callTime.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) 
                          : "N/A";
                        const st = log.status || "Pending";
                        const isInterested = st === "Interested";
                        const isReg = st === "Reg.Done";
                        const isPending = st === "Pending";
                        const targetObj = typeof selectedAttenderDetails === "object" ? selectedAttenderDetails : { id: null, name: selectedAttenderDetails };
                        const targetId = targetObj.id;
                        const targetName = (targetObj.name || "").toLowerCase().trim();
                        let callsDoneCount = 0;

                        if (targetId && log.attenderStates && log.attenderStates[targetId]) {
                          const st = log.attenderStates[targetId];
                          if (Array.isArray(st.history) && st.history.length > 0) {
                            callsDoneCount = st.history.length;
                          } else if (st.lastCalledAt || st.status || st.remark) {
                            callsDoneCount = 1;
                          }
                        } else if (Array.isArray(log.history) && log.history.length > 0) {
                          const attenderHistory = log.history.filter(h => {
                            if (targetId && (h.attenderId === targetId || h.assignedTo === targetId)) return true;
                            const hName = (h.attenderName || h.name || "").toLowerCase().trim();
                            if (targetName && hName === targetName) return true;
                            return false;
                          });
                          callsDoneCount = attenderHistory.length > 0 ? attenderHistory.length : 1;
                        } else if (log.status || log.remark || log.Remark || log.callbackDate) {
                          callsDoneCount = 1;
                        }

                        const nameVal = renderVal(log.Name || log.contactName || log.name, "Unknown");
                        const phoneVal = renderVal(log.Phone || log.contactPhone || log.phone || log.mobile, "—");
                        const remarkVal = renderVal(log.remark, "—");

                        return (
                          <tr
                            key={log.id + "_" + i}
                            className={`transition-colors ${getGroupRowClass(log.isGroupMember, "hover:bg-indigo-50/30")}`}
                          >
                            <td className="px-3.5 py-2.5 text-slate-400 font-mono text-center">{i + 1}</td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-900" title={nameVal}>
                              <div className="flex items-center gap-1.5 truncate max-w-[220px]">
                                <span className="truncate">{nameVal}</span>
                                <GroupMemberBadge isGroupMember={log.isGroupMember} />
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-600 whitespace-nowrap" title={phoneVal}>
                              {phoneVal} <GroupViaLabel isGroupMember={log.isGroupMember} primaryContactName={log.primaryContactName} className="text-[10px]" />
                            </td>
                            <td className="px-3.5 py-2.5 text-center font-semibold">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-bold border border-slate-200/70">
                                {callsDoneCount}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase border tracking-wider ${
                                isReg ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                                isInterested ? "bg-purple-50 text-purple-700 border-purple-200" :
                                isPending ? "bg-slate-100 text-slate-600 border border-slate-200" :
                                "bg-indigo-50 text-indigo-700 border-indigo-200"
                              }`}>
                                {renderVal(st)}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap font-mono text-[11px]">
                              {timeStr}
                            </td>
                            <td className="px-3.5 py-2.5 capitalize text-slate-700 font-medium">
                              {renderVal(log.callType || "outgoing")}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 max-w-xs" title={remarkVal}>
                              <div className="truncate">{remarkVal}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-200 bg-white flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedAttenderDetails(null)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white rounded-lg font-bold text-xs shadow-2xs transition-all cursor-pointer"
              >
                Close Breakdown
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Drill-down Modal for Selected Data Entry Operator */}
      {selectedOperatorDetails && createPortal(
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setSelectedOperatorDetails(null); }}
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 md:p-6 animate-fade-in"
        >
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xl max-w-5xl w-full h-[90vh] max-h-[850px] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 bg-white flex items-center justify-between gap-4 shrink-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base sm:text-lg text-slate-900 leading-tight">
                    Calls & Entries Breakdown
                  </h3>
                  <span className="text-slate-400 font-normal text-xs sm:text-sm">for Operator</span>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-indigo-50 border border-indigo-200/70 text-indigo-700 font-bold text-xs sm:text-sm">
                    {typeof selectedOperatorDetails === "object" ? selectedOperatorDetails.name : selectedOperatorDetails}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1 font-medium">
                  Date Range: <span className="font-semibold text-slate-700">{dateFrom}</span> to <span className="font-semibold text-slate-700">{dateTo}</span>
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setSelectedOperatorDetails(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                title="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {/* Controls Bar */}
            <div className="px-6 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
              <div className="relative flex-1 sm:max-w-sm">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search entries by name, phone, attender, status, remark..."
                  value={operatorModalSearch}
                  onChange={e => setOperatorModalSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors shadow-2xs"
                />
                {operatorModalSearch && (
                  <button 
                    type="button"
                    onClick={() => setOperatorModalSearch("")} 
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer transition-colors"
                    title="Clear search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 shrink-0">
                <span>Total Counted Items:</span>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200 font-bold text-xs">
                  {operatorModalLeads.length}
                </span>
              </div>
            </div>

            {/* Content Table Area */}
            <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-50/30">
              {operatorModalLeads.length === 0 ? (
                <div className="text-center py-16 px-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto mb-3">
                    <Search size={20} />
                  </div>
                  <p className="text-sm font-bold text-slate-800">No matching entries found for this operator</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">Try adjusting the search query or date range filters to view counted records.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white shadow-2xs">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px] sticky top-0 z-10">
                      <tr>
                        <th className="px-3.5 py-2.5 w-12 text-center text-slate-400 font-mono">#</th>
                        <th className="px-3.5 py-2.5 min-w-[150px]">Lead Name</th>
                        <th className="px-3.5 py-2.5 min-w-[120px]">Phone</th>
                        <th className="px-3.5 py-2.5 min-w-[140px]">On Behalf Of (Attender)</th>
                        <th className="px-3.5 py-2.5 min-w-[110px]">Status</th>
                        <th className="px-3.5 py-2.5 min-w-[140px]">Call Time (IST)</th>
                        <th className="px-3.5 py-2.5 min-w-[90px]">Call Type</th>
                        <th className="px-3.5 py-2.5 min-w-[200px]">Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {operatorModalLeads.map((log, i) => {
                        const callTime = parseTimestamp(log.timestamp || log.lastCalledAt || log.createdAt);
                        const timeStr = callTime && !isNaN(callTime.getTime()) 
                          ? callTime.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }) 
                          : "N/A";
                        const st = log.status || "Pending";
                        const isInterested = st === "Interested";
                        const isReg = st === "Reg.Done";
                        const isPending = st === "Pending";

                        const nameVal = renderVal(log.Name || log.contactName || log.name, "Unknown");
                        const phoneVal = renderVal(log.Phone || log.contactPhone || log.phone || log.mobile, "—");
                        const attenderVal = renderVal(log.attenderName, "—");
                        const remarkVal = renderVal(log.remark, "—");

                        return (
                          <tr key={(log.id || i) + "_" + i} className="hover:bg-indigo-50/30 transition-colors">
                            <td className="px-3.5 py-2.5 text-slate-400 font-mono text-center">{i + 1}</td>
                            <td className="px-3.5 py-2.5 font-semibold text-slate-900" title={nameVal}>
                              <div className="truncate max-w-[200px]">{nameVal}</div>
                            </td>
                            <td className="px-3.5 py-2.5 font-mono text-slate-600 whitespace-nowrap" title={phoneVal}>
                              {phoneVal}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-800 font-medium" title={attenderVal}>
                              <div className="truncate max-w-[160px]">{attenderVal}</div>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase border tracking-wider ${
                                isReg ? "bg-emerald-50 text-emerald-700 border-emerald-200" :
                                isInterested ? "bg-purple-50 text-purple-700 border-purple-200" :
                                isPending ? "bg-slate-100 text-slate-600 border border-slate-200" :
                                "bg-indigo-50 text-indigo-700 border-indigo-200"
                              }`}>
                                {renderVal(st)}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap font-mono text-[11px]">
                              {timeStr}
                            </td>
                            <td className="px-3.5 py-2.5 capitalize text-slate-700 font-medium">
                              {renderVal(log.callType || "outgoing")}
                            </td>
                            <td className="px-3.5 py-2.5 text-slate-600 max-w-xs" title={remarkVal}>
                              <div className="truncate">{remarkVal}</div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3 border-t border-slate-200 bg-white flex items-center justify-end shrink-0">
              <button
                type="button"
                onClick={() => setSelectedOperatorDetails(null)}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white rounded-lg font-bold text-xs shadow-2xs transition-all cursor-pointer"
              >
                Close Breakdown
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Universal Inspect Modal */}
      {inspectModal && (
        <InspectModal
          modal={inspectModal}
          onClose={() => setInspectModal(null)}
        />
      )}

      {/* Custom Preset Builder Modal */}
      {isBuilderOpen && (
        <PresetBuilderModal
          presetToEdit={presetToEdit}
          contacts={callLogs}
          onClose={() => {
            setIsBuilderOpen(false);
            setPresetToEdit(null);
          }}
          onSaved={() => {
            setPresets(getAllPresets());
            setIsBuilderOpen(false);
            setPresetToEdit(null);
          }}
        />
      )}
    </div>
  );
}
