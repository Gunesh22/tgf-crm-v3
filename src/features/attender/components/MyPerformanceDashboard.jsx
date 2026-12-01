import React, { useState, useMemo, useEffect } from "react";
import { toast } from "react-hot-toast";
import {
  PhoneCall, TrendingUp, Clock,
  Search, Sparkles, Award,
  XCircle, Copy, Check, BarChart3, PieChart as PieIcon, FileText,
  Layers, CheckCircle2, Target, Trophy, Flame, Edit3, Save, RotateCcw, X, ChevronRight,
  UserCheck, ChevronLeft
} from "lucide-react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
import { CONNECTED_STATUSES, NOT_CONNECTED_STATUSES, getCanonicalStatus, classifyCallStatus, parseTimestamp, getContactView, getLocalDateString } from "../utils";
import { triggerRegistrationConfetti } from "../../../utils/confetti";
import { resolveRegistrationAttribution, groupRegistrationsTogether, getRegistrationUniqueKey } from "../../../utils/registrationEngine.js";
import { GroupMemberBadge, GroupViaLabel, getGroupRowClass } from "../../../components/ui/GroupMemberBadge.jsx";

// ─── Status Color Token System (Restrained Semantic Palette) ─────────────────
const STATUS_THEMES = {
  "Reg.Done": { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", dot: "bg-emerald-500", bar: "bg-emerald-500", color: "#10b981" },
  "Interested": { bg: "bg-blue-50 text-blue-700 border-blue-200", dot: "bg-blue-500", bar: "bg-blue-500", color: "#3b82f6" },
  "Info Given": { bg: "bg-indigo-50 text-indigo-700 border-indigo-200", dot: "bg-indigo-500", bar: "bg-indigo-500", color: "#6366f1" },
  "Info given": { bg: "bg-indigo-50 text-indigo-700 border-indigo-200", dot: "bg-indigo-500", bar: "bg-indigo-500", color: "#6366f1" },
  "Next Time": { bg: "bg-sky-50 text-sky-700 border-sky-200", dot: "bg-sky-500", bar: "bg-sky-500", color: "#0284c7" },
  "Next time": { bg: "bg-sky-50 text-sky-700 border-sky-200", dot: "bg-sky-500", bar: "bg-sky-500", color: "#0284c7" },
  "Busy": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "No Answer": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "no answer": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "Not Connected": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "Not Interested": { bg: "bg-rose-50 text-rose-700 border-rose-200", dot: "bg-rose-400", bar: "bg-rose-400", color: "#f43f5e" },
  "Not interested": { bg: "bg-rose-50 text-rose-700 border-rose-200", dot: "bg-rose-400", bar: "bg-rose-400", color: "#f43f5e" },
  "Invalid Number": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "Invalid No": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#94a3b8" },
  "Reminder Given": { bg: "bg-amber-50 text-amber-700 border-amber-200", dot: "bg-amber-500", bar: "bg-amber-500", color: "#f59e0b" },
  "Previous Program Pending": { bg: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-600", bar: "bg-amber-600", color: "#d97706" },
  "Query": { bg: "bg-slate-100 text-slate-700 border-slate-200", dot: "bg-slate-500", bar: "bg-slate-500", color: "#64748b" },
  "Team Assist": { bg: "bg-purple-50 text-purple-700 border-purple-200", dot: "bg-purple-500", bar: "bg-purple-500", color: "#a855f7" },
  "Pending": { bg: "bg-slate-100 text-slate-600 border-slate-200", dot: "bg-slate-400", bar: "bg-slate-400", color: "#cbd5e1" }
};

// ─── Date Filter Options ──────────────────────────────────────────────────────
const DATE_FILTERS = [
  { label: "Today",        key: "today" },
  { label: "This Week",    key: "week" },
  { label: "Last 7 Days",  key: "7days" },
  { label: "Last 14 Days", key: "14days" },
  { label: "This Month",   key: "month" },
  { label: "All Time",     key: "all" },
  { label: "Custom",       key: "custom" },
];

// ─── Extract Attender Call Attempts (Strict Isolation Logic) ──────────────────
function getAttenderAttempts(logs, attenderName, attenderId) {
  const attNameLower = attenderName ? String(attenderName).toLowerCase().trim() : "";
  const attIdLower = attenderId ? String(attenderId).toLowerCase().trim() : "";

  // Strict identity matching helper
  const isOurAttender = (name, id) => {
    const nLower = name ? String(name).toLowerCase().trim() : "";
    const iLower = id ? String(id).toLowerCase().trim() : "";
    if (!nLower && !iLower) return false;
    if (attIdLower && iLower && iLower === attIdLower) return true;
    if (attNameLower && nLower && nLower === attNameLower) return true;
    if (attNameLower && iLower && iLower === attNameLower) return true;
    if (attIdLower && nLower && nLower === attIdLower) return true;
    return false;
  };

  const list = [];

  logs.forEach(log => {
    if (!log || log._deleted) return;

    const nameKey = Object.keys(log).find(k => ["name", "lead name", "caller name", "lead"].includes(k.toLowerCase()));
    const contactName = nameKey ? log[nameKey] : "Unknown Lead";
    const phoneKey = Object.keys(log).find(k => ["phone", "mobile", "whatsapp", "phone number", "whatsapp number", "whatsappno"].includes(k.toLowerCase()))
      || Object.keys(log).find(k => k.toLowerCase().includes("phone") || k.toLowerCase().includes("mobile") || k.toLowerCase().includes("whatsapp"));
    const contactPhone = phoneKey ? log[phoneKey] : "";

    const sourceKey = Object.keys(log).find(k => ["source", "sourse", "source of information", "source of informiton"].includes(k.toLowerCase()));
    const sourceVal = sourceKey ? String(log[sourceKey] || "").trim() : "";

    const calledForKey = Object.keys(log).find(k => ["called for", "called_for", "calledfor"].includes(k.toLowerCase()));
    const calledForVal = calledForKey ? String(log[calledForKey] || "").trim() : "";

    const resolveCallDirection = (item, stateObj) => {
      // 1. Direct explicit field on history attempt item
      if (item && typeof item === "object") {
        const itemVal = item.callType || item.callDirection || item.call_type || item.call_direction || item.type;
        if (itemVal) {
          return String(itemVal).toLowerCase().includes("incoming") ? "incoming" : "outgoing";
        }
      }
      // 2. State object on the attender state
      if (stateObj && typeof stateObj === "object") {
        const stateVal = stateObj.callType || stateObj.callDirection || stateObj.call_type || stateObj.call_direction || stateObj.type;
        if (stateVal) {
          return String(stateVal).toLowerCase().includes("incoming") ? "incoming" : "outgoing";
        }
      }
      // 3. Contact document root fields
      const docVal = log.callType || log.callDirection || log.call_type || log.call_direction || log.type;
      if (docVal) {
        return String(docVal).toLowerCase().includes("incoming") ? "incoming" : "outgoing";
      }
      // 4. Inherent incoming context (programId / name / source)
      const pid = String(log.programId || "").toLowerCase();
      if (pid === "incoming-calls" || pid.includes("incoming")) return "incoming";
      const pName = String(log.programName || "").toLowerCase();
      if (pName.includes("incoming")) return "incoming";
      const src = String(log.source || log.Source || "").toLowerCase();
      if (src === "incoming" || src === "incoming calls" || src === "incoming call") return "incoming";

      return "outgoing";
    };

    const createAttemptObj = (status, dateVal, remark, callType, source, calledFor, attId, attName, isHistory, index) => {
      const canonicalStatus = getCanonicalStatus(status || "Pending");
      const attemptDate = parseTimestamp(dateVal) || parseTimestamp(log.createdAt);
      if (!attemptDate) return null;

      const resolvedDir = callType || "outgoing";

      let isTeamAssist = false;
      let convertedFor = null;
      if (canonicalStatus === "Reg.Done") {
        const regProg = calledFor || log.calledFor || '';
        const pKey = String(regProg).toLowerCase().replace(/[\s_-]+/g, '');
        const attribution = resolveRegistrationAttribution(
          { attenderId: attId, attenderName: attName, calledFor: regProg },
          log,
          pKey
        );
        if (attribution.isSharedConversion && isOurAttender(attribution.converterName, attribution.converterId)) {
          isTeamAssist = true;
          convertedFor = attribution.leadOwnerName;
        }
      }

      return {
        ...log,
        id: `${log.id}_${attId || "att"}_${isHistory ? `h_${index}` : "latest"}_${attemptDate.getTime()}`,
        contactId: log.id,
        Name: contactName,
        Phone: contactPhone,
        programId: log.programId,
        programName: log.programName || "Unknown Program",
        tags: log.tags || [],
        attenderId: attId,
        attenderName: attName,
        status: canonicalStatus,
        remark: remark || "",
        callType: resolvedDir,
        callDirection: resolvedDir,
        isTeamAssist,
        convertedFor,
        leadOwnerName: convertedFor,
        createdAt: parseTimestamp(log.createdAt) || attemptDate,
        timestamp: attemptDate,
        updatedAt: attemptDate,
        source: source || sourceVal,
        calledFor: calledFor || calledForVal
      };
    };

    const hasAttenderStates = log.attenderStates && Object.keys(log.attenderStates).length > 0;
    const hasTopHistory = Array.isArray(log.history) && log.history.length > 0;

    // Track processed event keys per lead document to prevent double-counting
    const seenEventKeys = new Set();

    const addAttemptIfNew = (status, dateVal, remark, callType, source, calledFor, attId, attName, isHistory, index, groupMembers = null) => {
      const canonicalStatus = getCanonicalStatus(status || "Pending");
      const attemptDate = parseTimestamp(dateVal) || parseTimestamp(log.createdAt);
      if (!attemptDate) return;

      const eventKey = `${log.id}_${attemptDate.getTime()}_${canonicalStatus}`;
      const isNewPrimaryEvent = !seenEventKeys.has(eventKey);
      if (isNewPrimaryEvent) {
        seenEventKeys.add(eventKey);
      }

      const att = createAttemptObj(
        canonicalStatus,
        attemptDate,
        remark,
        callType,
        source,
        calledFor,
        attId,
        attName,
        isHistory,
        index
      );
      if (att) {
        if (isNewPrimaryEvent) {
          list.push(att);
        }
        if (canonicalStatus === "Reg.Done" && Array.isArray(groupMembers) && groupMembers.length > 0 && !att.isTeamAssist) {
          groupMembers.forEach((gm, gmIdx) => {
            const gmName = String(gm?.name || gm || "").trim();
            if (!gmName) return;
            const gmEventKey = `${eventKey}_gm_${gmIdx + 2}`;
            if (seenEventKeys.has(gmEventKey)) return;
            seenEventKeys.add(gmEventKey);
            list.push({
              ...att,
              id: `${att.id}_gm_${gmIdx + 2}`,
              memberId: gm?.memberId || `${log.id}_gm_${gmIdx + 2}`,
              Name: gmName,
              primaryContactName: contactName,
              isGroupMember: true,
              remark: `Group Registration (with ${contactName})`,
            });
          });
        }
      }
    };

    // Tier 1: Extract from matching attenderStates
    if (hasAttenderStates) {
      Object.entries(log.attenderStates).forEach(([attId, state]) => {
        if (!state) return;
        const stateAttName = state.attenderName;

        if (!isOurAttender(stateAttName, attId)) return;

        const hasStateHistory = Array.isArray(state.history) && state.history.length > 0;
        if (hasStateHistory) {
          state.history.forEach((h, index) => {
            const dateVal = h.timestamp || h.date || h.createdAt || h.updatedAt || state.lastCalledAt;
            addAttemptIfNew(
              h.status,
              dateVal,
              h.remark,
              resolveCallDirection(h, state),
              h.source || state.Source || state.source,
              h.calledFor || state["Called For"] || state.calledFor,
              attId,
              h.attenderName || stateAttName,
              true,
              index,
              h.groupMembers
            );
          });
        }
        if (state.lastCalledAt || (state.status && state.status !== "Pending") || state.remark) {
          const dateVal = state.lastCalledAt || state.updatedAt || state.createdAt;
          addAttemptIfNew(
            state.status,
            dateVal,
            state.remark,
            resolveCallDirection(null, state),
            state.Source || state.source,
            state["Called For"] || state.calledFor,
            attId,
            stateAttName,
            false,
            0
          );
        }
      });
    }

    // Tier 2: Extract from top-level log.history (scanning for events owned by our attender)
    if (hasTopHistory) {
      log.history.forEach((h, index) => {
        const itemAttId = h.attenderId || log.attenderId;
        const itemAttName = h.attenderName || log.attenderName;

        if (isOurAttender(itemAttName, itemAttId)) {
          const dateVal = h.timestamp || h.date || h.createdAt || h.updatedAt;
          addAttemptIfNew(
            h.status,
            dateVal,
            h.remark,
            resolveCallDirection(h, null),
            h.source,
            h.calledFor,
            itemAttId || "legacy",
            itemAttName || "Legacy Attender",
            true,
            index,
            h.groupMembers
          );
        }
      });
    }

    // Tier 3: Extract from top-level document fields (if legacy without attenderStates & without history)
    if (!hasAttenderStates && !hasTopHistory) {
      if (isOurAttender(log.attenderName, log.attenderId)) {
        if (log.lastCalledAt || (log.status && log.status !== "Pending") || log.remark) {
          const dateVal = log.lastCalledAt || log.createdAt;
          addAttemptIfNew(
            log.status,
            dateVal,
            log.remark,
            resolveCallDirection(null, null),
            log.Source || log.source,
            log["Called For"] || log.calledFor,
            log.attenderId || "legacy",
            log.attenderName || "Legacy Attender",
            false,
            0
          );
        }
      }
    }

    // Tier 4: Synthetic Attribution for Shared Leads Registered on our behalf (Lead Owner Primary Credit)
    const checkSharedReg = (progKey, rawProgName, regDateVal, convertedByName) => {
      const attribution = resolveRegistrationAttribution(null, log, progKey);
      if (attribution.isSharedConversion && isOurAttender(attribution.leadOwnerName, attribution.leadOwnerId)) {
        const d = parseTimestamp(regDateVal) || parseTimestamp(log.updatedAt) || parseTimestamp(log.createdAt);
        if (!d) return;
        const synthKey = `${log.id}_shared_reg_${progKey}`;
        if (seenEventKeys.has(synthKey)) return;
        seenEventKeys.add(synthKey);

        const convName = attribution.converterName || convertedByName || "Team Member";
        list.push({
          ...log,
          id: `synth_${synthKey}_${d.getTime()}`,
          contactId: log.id,
          Name: contactName,
          Phone: contactPhone,
          programId: log.programId,
          programName: rawProgName || log.programName || "Program",
          tags: log.tags || [],
          attenderId: attenderId || attribution.leadOwnerId,
          attenderName: attenderName || attribution.leadOwnerName,
          status: "Reg.Done",
          remark: `+1 Primary Credit — Registered by ${convName} on your behalf`,
          callType: "shared_credit",
          callDirection: "incoming",
          isSharedCredit: true,
          convertedBy: convName,
          leadOwnerName: attribution.leadOwnerName,
          createdAt: d,
          timestamp: d,
          updatedAt: d,
          source: sourceVal,
          calledFor: rawProgName || calledForVal
        });
      }
    };

    if (log.attenderStates && typeof log.attenderStates === "object") {
      Object.values(log.attenderStates).forEach(st => {
        if (!st) return;
        const stStatus = getCanonicalStatus(st.status || "");
        if (stStatus === "Reg.Done") {
          const prog = st.calledFor || st["Called For"] || st.program || "";
          const pKey = String(prog).toLowerCase().replace(/[\s_-]+/g, "");
          checkSharedReg(pKey, prog, st.lastCalledAt || st.updatedAt, st.attenderName);
        }
      });
    }

    if (Array.isArray(log.history)) {
      log.history.forEach(h => {
        if (!h) return;
        const hStatus = getCanonicalStatus(h.status || "");
        if (hStatus === "Reg.Done") {
          const prog = h.calledFor || h.called_for || h["Called For"] || h.program || "";
          const pKey = String(prog).toLowerCase().replace(/[\s_-]+/g, "");
          checkSharedReg(pKey, prog, h.timestamp || h.date, h.attenderName);
        }
      });
    }

    if (Array.isArray(log.registrations)) {
      log.registrations.forEach(r => {
        if (!r || r._deleted) return;
        const prog = r.calledFor || r.programName || r.program || "";
        const pKey = String(prog).toLowerCase().replace(/[\s_-]+/g, "");
        checkSharedReg(pKey, prog, r.registeredAt || r.createdAt, r.convertedBy || r.attenderName);
      });
    }

    const rootStatus = getCanonicalStatus(log.status || "");
    if (rootStatus === "Reg.Done") {
      const prog = log["Called For"] || log.calledFor || log.programName || "";
      const pKey = String(prog).toLowerCase().replace(/[\s_-]+/g, "");
      checkSharedReg(pKey, prog, log.registeredAt || log.lastCalledAt || log.updatedAt, log.convertedBy);
    }
  });

  return list;
}

// ─── Filter Attempts by Date Range ───────────────────────────────────────────
function filterAttemptsByDate(attempts, range, customStart, customEnd) {
  if (range === "all") return attempts;
  let start = null;
  let end = null;
  const now = new Date();

  if (range === "today") {
    start = new Date(now);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  } else if (range === "week") {
    // Current ISO week: Monday through Sunday
    start = new Date(now);
    const dayOfWeek = now.getDay(); // 0 is Sun, 1 is Mon...
    const diffToMonday = (dayOfWeek + 6) % 7; // Mon -> 0, Tue -> 1, ..., Sun -> 6
    start.setDate(now.getDate() - diffToMonday);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  } else if (range === "7days") {
    // Rolling 7-day window
    start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  } else if (range === "14days") {
    // Rolling 14-day window (matches 14-Day Performance Radar default)
    start = new Date(now);
    start.setDate(now.getDate() - 13);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  } else if (range === "month") {
    start = new Date(now);
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    end = new Date(now);
    end.setHours(23, 59, 59, 999);
  } else if (range === "custom") {
    if (customStart) start = new Date(customStart + "T00:00:00");
    if (customEnd) end = new Date(customEnd + "T23:59:59.999");
  }

  return attempts.filter(att => {
    const d = att.timestamp || att.updatedAt;
    if (!d || isNaN(d.getTime())) return false;
    if (start && d < start) return false;
    if (end && d > end) return false;
    return true;
  });
}

// ─── Filter Lead Documents by Date Range ─────────────────────────────────────
function filterLogsByDate(logs, range, customStart, customEnd, attenderName, attenderId) {
  if (range === "all") return logs.filter(log => !log._deleted);
  let start = null;
  let end = null;
  const now = new Date();

  if (range === "today") {
    start = new Date(now); start.setHours(0, 0, 0, 0);
    end = new Date(now); end.setHours(23, 59, 59, 999);
  } else if (range === "week") {
    // Current ISO week: Monday through Sunday
    start = new Date(now);
    const dayOfWeek = now.getDay();
    const diffToMonday = (dayOfWeek + 6) % 7;
    start.setDate(now.getDate() - diffToMonday);
    start.setHours(0, 0, 0, 0);
    end = new Date(now); end.setHours(23, 59, 59, 999);
  } else if (range === "7days") {
    // Rolling 7-day window
    start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    end = new Date(now); end.setHours(23, 59, 59, 999);
  } else if (range === "14days") {
    // Rolling 14-day window
    start = new Date(now);
    start.setDate(now.getDate() - 13);
    start.setHours(0, 0, 0, 0);
    end = new Date(now); end.setHours(23, 59, 59, 999);
  } else if (range === "month") {
    start = new Date(now); start.setDate(1); start.setHours(0, 0, 0, 0);
    end = new Date(now); end.setHours(23, 59, 59, 999);
  } else if (range === "custom") {
    if (customStart) start = new Date(customStart + "T00:00:00");
    if (customEnd) end = new Date(customEnd + "T23:59:59.999");
  }

  const attNameLower = attenderName ? String(attenderName).toLowerCase().trim() : "";
  const attIdLower = attenderId ? String(attenderId).toLowerCase().trim() : "";

  const isOurAttender = (name, id) => {
    const nLower = name ? String(name).toLowerCase().trim() : "";
    const iLower = id ? String(id).toLowerCase().trim() : "";
    if (!nLower && !iLower) return false;
    if (attIdLower && iLower && iLower === attIdLower) return true;
    if (attNameLower && nLower && nLower === attNameLower) return true;
    if (attNameLower && iLower && iLower === attNameLower) return true;
    if (attIdLower && nLower && nLower === attIdLower) return true;
    return false;
  };

  return logs.filter(log => {
    if (log._deleted) return false;
    const timestamps = [];

    if (log.attenderStates && typeof log.attenderStates === "object") {
      Object.entries(log.attenderStates).forEach(([attId, state]) => {
        if (!state) return;
        const stateAttName = state.attenderName;
        if (Array.isArray(state.history)) {
          state.history.forEach(h => {
            const hAttId = h.attenderId || (attId !== "legacy" ? attId : null);
            const hAttName = h.attenderName || stateAttName;
            if (isOurAttender(hAttName, hAttId)) {
              const d = parseTimestamp(h.timestamp || h.date || h.createdAt || h.updatedAt);
              if (d) timestamps.push(d);
            }
          });
        }
        if (isOurAttender(stateAttName, attId) && state.lastCalledAt) {
          const d = parseTimestamp(state.lastCalledAt);
          if (d) timestamps.push(d);
        }
      });
    }

    if (Array.isArray(log.history)) {
      log.history.forEach(h => {
        if (isOurAttender(h.attenderName, h.attenderId)) {
          const d = parseTimestamp(h.timestamp || h.date);
          if (d) timestamps.push(d);
        }
      });
    }

    if (timestamps.length === 0) return false;
    return timestamps.some(d => {
      if (start && d < start) return false;
      if (end && d > end) return false;
      return true;
    });
  });
}

// ─── Resolve Abhivyakti Context for Reg.Done Events ──────────────────────────
function getAbhivyaktiInfo(att) {
  const isRegEvent = att.status === "Reg.Done" || att.status === "Registered / Won" || att.status === "Registered";
  if (!isRegEvent) return null;

  const targetProg = String(att.calledFor || att.programName || att["Called For"] || "").trim();
  const targetKey = targetProg.toLowerCase().replace(/[^a-z0-9]/g, "");

  let regProgramName = targetProg;

  if (Array.isArray(att.programRelationships)) {
    const foundRel = att.programRelationships.find(p => {
      if (!p) return false;
      const pStr = typeof p === "string" ? p : (p.calledForKey || p.calledFor || p.program || p["Called For"] || "");
      const pKey = String(pStr).toLowerCase().replace(/[^a-z0-9]/g, "");
      return targetKey && pKey === targetKey;
    });
    if (foundRel) {
      regProgramName = typeof foundRel === "string" ? foundRel : (foundRel.program || foundRel.calledFor || targetProg);
    }
  } else if (Array.isArray(att.registrations)) {
    const foundReg = att.registrations.find(r => {
      if (!r) return false;
      const rStr = r.calledForKey || r.calledFor || r.program || "";
      const rKey = String(rStr).toLowerCase().replace(/[^a-z0-9]/g, "");
      return targetKey && rKey === targetKey;
    });
    if (foundReg) {
      regProgramName = foundReg.program || foundReg.calledFor || targetProg;
    }
  }

  return regProgramName || targetProg || "Registered";
}

// ─── Attender Personal Target Defaults & Storage ─────────────────────────────
const GOALS_STORAGE_KEY_PREFIX = "tgf_crm_attender_goals_";

const DEFAULT_GOALS = {
  dailyCalls: 50,
  dailyConnected: 25,
  dailyRegistrations: 2,
  weeklyCalls: 250,
  weeklyConnected: 125,
  weeklyRegistrations: 10,
  monthlyCalls: 1000,
  monthlyConnected: 500,
  monthlyRegistrations: 40,
};

// ─── Main MyPerformanceDashboard Component ─────────────────────────────────────
export function MyPerformanceDashboard({
  logs = [],
  attenderName = "",
  attenderId = ""
}) {
  const [dateRange, setDateRange] = useState("today");

  const handleDateRangeChange = (newRange) => {
    setDateRange(newRange);
  };

  // Radar Chart Horizon Selector: 7, 14, or 30 days (defaults to 14)
  const [radarDays, setRadarDays] = useState(14);

  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [copiedId, setCopiedId] = useState(null);

  // Personal Targets State (Option A: Self-Motivated, stored in LocalStorage)
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalModalTab, setGoalModalTab] = useState("daily");

  const [goals, setGoals] = useState(() => {
    try {
      const key = `${GOALS_STORAGE_KEY_PREFIX}${attenderId || attenderName || "default"}`;
      const saved = localStorage.getItem(key);
      if (saved) {
        return { ...DEFAULT_GOALS, ...JSON.parse(saved) };
      }
    } catch (e) {
      console.warn("Failed to read attender goals from localStorage:", e);
    }
    return DEFAULT_GOALS;
  });

  const [editGoalsForm, setEditGoalsForm] = useState(goals);

  // Sync editGoalsForm when modal opens or goals change
  useEffect(() => {
    if (showGoalModal) {
      setEditGoalsForm(goals);
    }
  }, [showGoalModal, goals]);

  // If attender changes, reload goals for the new attender identity
  useEffect(() => {
    try {
      const key = `${GOALS_STORAGE_KEY_PREFIX}${attenderId || attenderName || "default"}`;
      const saved = localStorage.getItem(key);
      if (saved) {
        setGoals({ ...DEFAULT_GOALS, ...JSON.parse(saved) });
      } else {
        setGoals(DEFAULT_GOALS);
      }
    } catch (e) {
      setGoals(DEFAULT_GOALS);
    }
  }, [attenderId, attenderName]);

  // Extract all-time attempts strictly for THIS attender
  const allAttempts = useMemo(() => {
    return getAttenderAttempts(logs, attenderName, attenderId);
  }, [logs, attenderName, attenderId]);

  // Filtered attempts by date range
  const filteredAttempts = useMemo(() => {
    return groupRegistrationsTogether(filterAttemptsByDate(allAttempts, dateRange, customStart, customEnd));
  }, [allAttempts, dateRange, customStart, customEnd]);

  // Filtered assigned lead documents by date range
  const filteredLogs = useMemo(() => {
    return filterLogsByDate(logs, dateRange, customStart, customEnd, attenderName, attenderId);
  }, [logs, dateRange, customStart, customEnd, attenderName, attenderId]);

  useEffect(() => {
    const now = new Date();
    const todayStart = new Date(now); todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(now); todayEnd.setHours(23, 59, 59, 999);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const todayAttempts = allAttempts.filter(a => a.timestamp >= todayStart && a.timestamp <= todayEnd);
    const monthAttempts = allAttempts.filter(a => a.timestamp >= monthStart && a.timestamp <= todayEnd);

    const getUniqueRegs = (attempts) => {
      const s = new Set();
      attempts.forEach(a => {
        if (a.status === "Reg.Done") {
          const prog = a.programId || a.calledFor || a["Called For"] || "default";
          s.add(`${a.contactId || a.id}_${String(prog).toLowerCase().trim()}`);
        }
      });
      return s.size;
    };
    const todayRegs = getUniqueRegs(todayAttempts);
    const monthRegs = getUniqueRegs(monthAttempts);

    console.log(
      `%c📊 [PERFORMANCE AUDIT] ${attenderName} (${attenderId}) | Active: "${dateRange}" (${filteredAttempts.length} calls) | Today: ${todayAttempts.length} calls (${todayRegs} Reg) | This Month: ${monthAttempts.length} calls (${monthRegs} Reg) | All-Time: ${allAttempts.length} calls`,
      "background: #1e1b4b; color: #818cf8; font-weight: bold; padding: 6px 12px; border-radius: 6px; font-size: 12px;",
      {
        Attender: attenderName,
        AttenderId: attenderId,
        ActiveFilter: dateRange,
        IndexedDBLeads: logs.length,
        DisplayedCalls: filteredAttempts.length,
        TodayCalls: todayAttempts.length,
        TodayRegs: todayRegs,
        ThisMonthCalls: monthAttempts.length,
        ThisMonthRegs: monthRegs,
        AllTimeCalls: allAttempts.length,
        DisplayedAttemptsSample: filteredAttempts
      }
    );
  }, [logs, attenderName, attenderId, allAttempts, filteredAttempts, dateRange]);

  // Today's calls count
  const todayCallsCount = useMemo(() => {
    const now = new Date();
    const start = new Date(now); start.setHours(0, 0, 0, 0);
    const end = new Date(now); end.setHours(23, 59, 59, 999);
    return allAttempts.filter(att => att.timestamp >= start && att.timestamp <= end).length;
  }, [allAttempts]);

  // ─── Performance & Overdue Velocity Radar (Configurable 7, 14, 30 Days) ────
  const unifiedPerformanceRadar = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(now);
    const todayStr = getLocalDateString();
    const numDays = Number(radarDays) || 14;

    // 1. Build calendar day slots for the selected days (earliest to today)
    const days = [];
    for (let i = numDays - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateKey = getLocalDateString(d);
      
      const dayLabel = d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" });
      const isToday = dateKey === todayStr;

      days.push({
        dateKey,
        label: isToday ? `${dayLabel} (Today)` : dayLabel,
        shortLabel: dayLabel,
        completed: 0,
        connected: 0,
        notConnected: 0,
        registrations: 0,
        overdue: 0,
        isToday,
      });
    }

    const dayMap = new Map(days.map(d => [d.dateKey, d]));

    // 2. Tally completed attempts across these days
    let totalCompleted = 0;
    let total7DaysCompleted = 0;
    const sevenDaysAgo = new Date(now);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const sevenDaysCutoff = getLocalDateString(sevenDaysAgo);

    allAttempts.forEach(att => {
      if (att.isSharedCredit) return;
      const ts = att.timestamp || att.updatedAt;
      if (!ts || isNaN(ts.getTime())) return;

      const key = getLocalDateString(ts);
      if (!key) return;

      if (key >= sevenDaysCutoff && key <= todayStr) {
        total7DaysCompleted += 1;
      }

      const entry = dayMap.get(key);
      if (entry) {
        entry.completed += 1;
        totalCompleted += 1;
        const isUnconnected = classifyCallStatus(att.status || att.callStatus) === "NOT_CONNECTED";
        if (isUnconnected) {
          entry.notConnected += 1;
        } else {
          entry.connected += 1;
        }
        if (getCanonicalStatus(att.status) === "Reg.Done") {
          entry.registrations += 1;
        }
      }
    });

    // 3. Tally overdue callbacks cumulatively till each day (Strict Attender View matching Call Sheet)
    let totalOverdue = 0;
    const activeCtx = attenderId || attenderName;

    // Index latest call timestamps made by THIS attender per lead (by ID and Phone)
    const lastCallByLead = new Map();
    allAttempts.forEach(att => {
      const ts = att.timestamp || att.updatedAt;
      if (!ts || isNaN(ts.getTime())) return;

      const keys = [att.contactId, att.id, att.Phone, att.phone, att.Mobile, att.mobile]
        .filter(Boolean)
        .map(k => String(k).trim().toLowerCase());

      keys.forEach(k => {
        const prev = lastCallByLead.get(k);
        if (!prev || ts > prev) {
          lastCallByLead.set(k, ts);
        }
      });
    });

    logs.forEach(l => {
      if (l._deleted) return;
      const view = getContactView(l, activeCtx);
      const rawCbDate = view.callbackDate;
      if (!rawCbDate) return;

      const cbDateStr = getLocalDateString(rawCbDate);
      if (!cbDateStr) return;

      const cbStatus = String(view.callbackStatus || l.callbackStatus || "").trim().toLowerCase();
      const isDone = cbStatus === "done" || cbStatus === "completed" || cbStatus === "cancelled";

      // If resolved, determine when the resolution happened so past days are frozen accurately
      let resolvedDateStr = null;
      if (isDone) {
        const leadKeys = [l._id, l.id, l.Phone, l.phone, l.Mobile, l.mobile]
          .filter(Boolean)
          .map(k => String(k).trim().toLowerCase());

        let lastCallTs = null;
        for (const k of leadKeys) {
          const t = lastCallByLead.get(k);
          if (t && (!lastCallTs || t > lastCallTs)) {
            lastCallTs = t;
          }
        }

        if (!lastCallTs) {
          lastCallTs = parseTimestamp(view.lastCalledAt || l.lastCalledAt || l.updatedAt);
        }

        resolvedDateStr = lastCallTs ? getLocalDateString(lastCallTs) : todayStr;
      }

      // If still active today, increment current active backlog
      if (!isDone && cbDateStr <= todayStr) {
        totalOverdue++;
      }

      // Populate daily bars
      days.forEach(d => {
        // Was it due on or before day d?
        if (cbDateStr <= d.dateKey) {
          // If not resolved: it was overdue on day d.
          // If resolved: it was overdue on day d only if resolution happened AFTER day d.
          if (!isDone || (resolvedDateStr && d.dateKey < resolvedDateStr)) {
            d.overdue += 1;
          }
        }
      });
    });

    // Follow-up resolution efficiency ratio
    const totalActivity = totalCompleted + totalOverdue;
    const efficiencyRate = totalActivity > 0 ? Math.round((totalCompleted / totalActivity) * 100) : 100;

    return {
      chartData: days,
      totalCompleted,
      total7DaysCompleted,
      totalOverdue,
      efficiencyRate,
      numDays,
    };
  }, [allAttempts, logs, attenderId, attenderName, radarDays]);

  // Total assigned contacts in list for this attender
  const totalAssignedLeadsCount = useMemo(() => {
    return logs.filter(l => !l._deleted).length;
  }, [logs]);

  // Key KPI Statistics
  const stats = useMemo(() => {
    let connected = 0;
    let notConnected = 0;
    let interested = 0;
    let infoGiven = 0;
    let nextTime = 0;
    let notInterested = 0;
    let teamAssists = 0;
    let sharedCredits = 0;

    const statusCounts = {};
    const uniqueRegKeys = new Set();

    filteredAttempts.forEach(att => {
      const s = getCanonicalStatus(att.status || "Pending");

      // Converter team assist:
      if (att.isTeamAssist) {
        teamAssists++;
        statusCounts["Team Assist"] = (statusCounts["Team Assist"] || 0) + 1;
        const isUnconnected = classifyCallStatus(att.status || att.callStatus) === "NOT_CONNECTED";
        if (isUnconnected) notConnected++; else connected++;
        return;
      }

      // Lead Owner shared credit:
      if (att.isSharedCredit) {
        sharedCredits++;
        statusCounts["Reg.Done"] = (statusCounts["Reg.Done"] || 0) + 1;
        const prog = att.programId || att.calledFor || att["Called For"] || "default";
        uniqueRegKeys.add(`${att.contactId || att.id}_${String(prog).toLowerCase().trim()}`);
        return;
      }

      // Group Registration extra member (counts as +1 registration without inflating call attempts):
      if (att.isGroupMember) {
        statusCounts["Reg.Done"] = (statusCounts["Reg.Done"] || 0) + 1;
        uniqueRegKeys.add(getRegistrationUniqueKey(att));
        return;
      }

      statusCounts[s] = (statusCounts[s] || 0) + 1;

      const isUnconnected = classifyCallStatus(att.status || att.callStatus) === "NOT_CONNECTED";

      if (s !== "Pending") {
        if (isUnconnected) {
          notConnected++;
        } else {
          connected++;
          const sLower = s.toLowerCase().trim();
          if (s === "Reg.Done") {
            const prog = att.programId || att.calledFor || att["Called For"] || "default";
            uniqueRegKeys.add(`${att.contactId || att.id}_${String(prog).toLowerCase().trim()}`);
          } else if (sLower === "interested" || sLower === "intersted") {
            interested++;
          } else if (sLower === "info given") {
            infoGiven++;
          } else if (sLower === "next time") {
            nextTime++;
          } else if (sLower === "not interested" || sLower === "not intrested") {
            notInterested++;
          }
        }
      }
    });

    const totalLeads = filteredLogs.length;
    const totalCalls = filteredAttempts.filter(a => !a.isSharedCredit && !a.isGroupMember).length;
    const registrations = uniqueRegKeys.size;
    const totalRegCount = statusCounts["Reg.Done"] || 0;
    const connectionRate = totalCalls > 0 ? Math.round((connected / totalCalls) * 100) : 0;
    const conversionDenominator = registrations + infoGiven + interested + nextTime + notInterested;
    const conversionRate = conversionDenominator > 0 ? Math.round((registrations / conversionDenominator) * 100) : 0;

    const statusChartData = Object.entries(statusCounts)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);

    return {
      totalLeads,
      totalCalls,
      connected,
      notConnected,
      registrations,
      totalRegCount,
      teamAssists,
      sharedCredits,
      interested,
      infoGiven,
      nextTime,
      notInterested,
      connectionRate,
      conversionRate,
      statusCounts,
      statusChartData
    };
  }, [filteredLogs, filteredAttempts]);

  // Dynamic Active Target calculation based on active dateRange filter
  const activeTarget = useMemo(() => {
    if (dateRange === "today") {
      return {
        periodLabel: "Today's Daily Target",
        periodShort: "Daily",
        calls: Math.max(1, Number(goals.dailyCalls) || 50),
        connected: Math.max(1, Number(goals.dailyConnected) || 25),
        registrations: Math.max(1, Number(goals.dailyRegistrations) || 2),
      };
    }
    if (dateRange === "week" || dateRange === "7days") {
      return {
        periodLabel: dateRange === "7days" ? "Last 7 Days Target" : "This Week's Target",
        periodShort: dateRange === "7days" ? "7-Day" : "Weekly",
        calls: Math.max(1, Number(goals.weeklyCalls) || (Number(goals.dailyCalls) || 50) * 5),
        connected: Math.max(1, Number(goals.weeklyConnected) || (Number(goals.dailyConnected) || 25) * 5),
        registrations: Math.max(1, Number(goals.weeklyRegistrations) || (Number(goals.dailyRegistrations) || 2) * 5),
      };
    }
    if (dateRange === "14days") {
      return {
        periodLabel: "Last 14 Days Target",
        periodShort: "14-Day",
        calls: Math.max(1, (Number(goals.dailyCalls) || 50) * 10),
        connected: Math.max(1, (Number(goals.dailyConnected) || 25) * 10),
        registrations: Math.max(1, (Number(goals.dailyRegistrations) || 2) * 10),
      };
    }
    if (dateRange === "month") {
      return {
        periodLabel: "This Month's Target",
        periodShort: "Monthly",
        calls: Math.max(1, Number(goals.monthlyCalls) || (Number(goals.dailyCalls) || 50) * 22),
        connected: Math.max(1, Number(goals.monthlyConnected) || (Number(goals.dailyConnected) || 25) * 22),
        registrations: Math.max(1, Number(goals.monthlyRegistrations) || (Number(goals.dailyRegistrations) || 2) * 22),
      };
    }
    if (dateRange === "custom") {
      if (customStart && customEnd) {
        const s = new Date(customStart + "T00:00:00");
        const e = new Date(customEnd + "T00:00:00");
        if (!isNaN(s.getTime()) && !isNaN(e.getTime())) {
          const diffDays = Math.max(1, Math.round(Math.abs(e - s) / (1000 * 60 * 60 * 24)) + 1);
          const dailyC = Math.max(1, Number(goals.dailyCalls) || 50);
          const dailyConn = Math.max(1, Number(goals.dailyConnected) || 25);
          const dailyR = Math.max(1, Number(goals.dailyRegistrations) || 2);
          return {
            periodLabel: `${diffDays}-Day Custom Target`,
            periodShort: `${diffDays}d`,
            calls: dailyC * diffDays,
            connected: dailyConn * diffDays,
            registrations: dailyR * diffDays,
          };
        }
      }
      return {
        periodLabel: "Custom Target (Select Dates)",
        periodShort: "Custom",
        calls: Math.max(1, Number(goals.dailyCalls) || 50),
        connected: Math.max(1, Number(goals.dailyConnected) || 25),
        registrations: Math.max(1, Number(goals.dailyRegistrations) || 2),
      };
    }
    // "all" or fallback
    return {
      periodLabel: "All-Time Benchmark (Monthly)",
      periodShort: "All-Time",
      calls: Math.max(1, Number(goals.monthlyCalls) || 1000),
      connected: Math.max(1, Number(goals.monthlyConnected) || 500),
      registrations: Math.max(1, Number(goals.monthlyRegistrations) || 40),
    };
  }, [dateRange, customStart, customEnd, goals]);

  // Goal completion percentages & milestone states
  const goalProgress = useMemo(() => {
    const callPct = activeTarget.calls > 0 ? Math.round((stats.totalCalls / activeTarget.calls) * 100) : 0;
    const connectedPct = activeTarget.connected > 0 ? Math.round((stats.connected / activeTarget.connected) * 100) : 0;
    const regPct = activeTarget.registrations > 0 ? Math.round((stats.totalRegCount / activeTarget.registrations) * 100) : 0;

    const isCallsMet = stats.totalCalls >= activeTarget.calls;
    const isConnectedMet = stats.connected >= activeTarget.connected;
    const isRegMet = stats.totalRegCount >= activeTarget.registrations;
    const isAllMet = isCallsMet && isConnectedMet && isRegMet;
    const isAnyMet = isCallsMet || isConnectedMet || isRegMet;

    return {
      callPct,
      connectedPct,
      regPct,
      isCallsMet,
      isConnectedMet,
      isRegMet,
      isAllMet,
      isAnyMet
    };
  }, [stats, activeTarget]);

  // Safe input updater allowing empty string while typing
  const handleUpdateDaily = (field, rawValue) => {
    if (rawValue === "") {
      setEditGoalsForm(prev => ({
        ...prev,
        [field]: "",
        ...(field === "dailyCalls" ? { weeklyCalls: "", monthlyCalls: "" } : {}),
        ...(field === "dailyConnected" ? { weeklyConnected: "", monthlyConnected: "" } : {}),
        ...(field === "dailyRegistrations" ? { weeklyRegistrations: "", monthlyRegistrations: "" } : {}),
      }));
      return;
    }
    const val = parseInt(rawValue, 10);
    if (isNaN(val)) return;
    const num = Math.max(0, val);
    setEditGoalsForm(prev => ({
      ...prev,
      [field]: num,
      ...(field === "dailyCalls" ? { weeklyCalls: num * 5, monthlyCalls: num * 22 } : {}),
      ...(field === "dailyConnected" ? { weeklyConnected: num * 5, monthlyConnected: num * 22 } : {}),
      ...(field === "dailyRegistrations" ? { weeklyRegistrations: num * 5, monthlyRegistrations: num * 22 } : {}),
    }));
  };

  const handleUpdateField = (field, rawValue) => {
    if (rawValue === "") {
      setEditGoalsForm(prev => ({ ...prev, [field]: "" }));
      return;
    }
    const val = parseInt(rawValue, 10);
    if (isNaN(val)) return;
    setEditGoalsForm(prev => ({ ...prev, [field]: Math.max(0, val) }));
  };

  // Save customized targets to local storage (Option A)
  const handleSaveGoals = (newForm) => {
    const sanitized = {
      dailyCalls: Math.max(1, Number(newForm.dailyCalls) || 50),
      dailyConnected: Math.max(1, Number(newForm.dailyConnected) || 25),
      dailyRegistrations: Math.max(1, Number(newForm.dailyRegistrations) || 2),
      weeklyCalls: Math.max(1, Number(newForm.weeklyCalls) || 250),
      weeklyConnected: Math.max(1, Number(newForm.weeklyConnected) || 125),
      weeklyRegistrations: Math.max(1, Number(newForm.weeklyRegistrations) || 10),
      monthlyCalls: Math.max(1, Number(newForm.monthlyCalls) || 1000),
      monthlyConnected: Math.max(1, Number(newForm.monthlyConnected) || 500),
      monthlyRegistrations: Math.max(1, Number(newForm.monthlyRegistrations) || 40),
    };

    setGoals(sanitized);
    try {
      const key = `${GOALS_STORAGE_KEY_PREFIX}${attenderId || attenderName || "default"}`;
      localStorage.setItem(key, JSON.stringify(sanitized));
      toast.success("Personal targets updated! 🎯", { duration: 2500, position: "top-center" });
    } catch (e) {
      console.error("Failed to save goals to localStorage", e);
    }
    setShowGoalModal(false);
  };

  // Reset targets to system defaults
  const handleResetGoals = () => {
    if (!window.confirm("Reset your targets back to standard defaults (50 calls / 25 connects / 2 registrations per day)?")) return;
    setGoals(DEFAULT_GOALS);
    setEditGoalsForm(DEFAULT_GOALS);
    try {
      const key = `${GOALS_STORAGE_KEY_PREFIX}${attenderId || attenderName || "default"}`;
      localStorage.removeItem(key);
      toast.success("Targets reset to defaults", { duration: 2000, position: "top-center" });
    } catch (e) {
      console.error("Failed to reset goals in localStorage", e);
    }
    setShowGoalModal(false);
  };

  // Search & Filter Call Log Items for Table Display
  const displayedAttempts = useMemo(() => {
    return filteredAttempts.filter(att => {
      if (statusFilter !== "ALL" && getCanonicalStatus(att.status) !== statusFilter) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchName = String(att.Name || "").toLowerCase().includes(q);
        const matchPhone = String(att.Phone || "").toLowerCase().includes(q);
        const matchRemark = String(att.remark || "").toLowerCase().includes(q);
        const matchProg = String(att.calledFor || att.programName || "").toLowerCase().includes(q);
        const matchCallType = String(att.callType || "").toLowerCase().includes(q);
        return matchName || matchPhone || matchRemark || matchProg || matchCallType;
      }
      return true;
    });
  }, [filteredAttempts, statusFilter, searchTerm]);

  const LOG_PAGE_SIZE = 10;
  const [logPage, setLogPage] = useState(1);

  // Reset to page 1 when filters/search change
  useEffect(() => { setLogPage(1); }, [statusFilter, searchTerm, dateRange]);

  const totalLogPages = Math.max(1, Math.ceil(displayedAttempts.length / LOG_PAGE_SIZE));
  const pagedAttempts = displayedAttempts.slice((logPage - 1) * LOG_PAGE_SIZE, logPage * LOG_PAGE_SIZE);

  // Copy phone helper
  const handleCopyPhone = (phone, id) => {
    if (!phone) return;
    navigator.clipboard.writeText(phone);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="min-h-full bg-slate-50/60 p-4 sm:p-6 lg:p-8 space-y-6 font-sans text-slate-800">
      
      {/* ─── Header & Date Filter Bar ────────────────────────────────────────── */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-xs">
            <Sparkles size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">My Performance</h1>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500 border border-slate-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                0-Read IndexedDB Active
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Attender: <span className="font-semibold text-slate-700">{attenderName || "Personal Dashboard"}</span>
            </p>
          </div>
        </div>

        {/* Date Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/60">
            {DATE_FILTERS.map(filter => {
              const isActive = dateRange === filter.key;
              return (
                <button
                  key={filter.key}
                  onClick={() => handleDateRangeChange(filter.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-all duration-150 ${
                    isActive
                      ? "bg-indigo-600 text-white font-bold shadow-xs"
                      : "text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-200/50"
                  }`}
                >
                  {filter.label}
                </button>
              );
            })}
          </div>

          {/* Custom Date Range Pickers */}
          {dateRange === "custom" && (
            <div className="flex items-center gap-2 bg-white p-1.5 rounded-xl border border-slate-200 shadow-xs animate-fadeIn">
              <input
                type="date"
                value={customStart}
                onChange={e => setCustomStart(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-700"
              />
              <span className="text-slate-400 text-xs font-bold">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={e => setCustomEnd(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium text-slate-700"
              />
            </div>
          )}
        </div>
      </div>

      {/* ─── Personal Targets & Milestones Tracker (Option A) ─────────────── */}
      <div className="bg-white rounded-xl p-3.5 sm:p-4 border border-slate-200/80 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-600 flex items-center justify-center shadow-2xs">
              <Target size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">Personal Targets & Milestones</h2>
                {goalProgress.isAllMet ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <Trophy size={11} className="text-emerald-600" />
                    All Crushed! 🎉
                  </span>
                ) : goalProgress.isAnyMet ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                    <Sparkles size={11} className="text-indigo-600" />
                    Milestone Reached!
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                    <Flame size={11} className="text-amber-500" />
                    In Progress
                  </span>
                )}
              </div>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                {activeTarget.periodLabel} • Real-time progress towards your goals
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 self-start sm:self-auto">
            {goalProgress.isAnyMet && (
              <button
                type="button"
                onClick={() => triggerRegistrationConfetti(attenderName || "Champion")}
                className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs transition-all flex items-center gap-1 cursor-pointer shadow-2xs active:scale-95"
                title="Celebrate your milestones with confetti!"
              >
                <Sparkles size={12} className="text-emerald-600" />
                <span>Celebrate 🎉</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowGoalModal(true)}
              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-all flex items-center gap-1 cursor-pointer shadow-2xs hover:border-slate-300 active:scale-95"
              title="Customize your personal performance targets"
            >
              <Edit3 size={12} className="text-slate-500" />
              <span>Edit Targets</span>
            </button>
          </div>
        </div>

        {/* 3 Interactive Goal Progress Meters (Compact) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-0.5">
          
          {/* Target 1: Calls Dialed */}
          <div className="p-3 rounded-lg bg-slate-50/80 border border-slate-100 hover:border-slate-200 transition-all flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center">
                  <PhoneCall size={12} />
                </div>
                <span className="text-xs font-bold text-slate-700">Calls Dialed</span>
              </div>
              <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full border ${
                goalProgress.isCallsMet 
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                  : "bg-indigo-50 text-indigo-700 border-indigo-200"
              }`}>
                {goalProgress.callPct}%
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1">
                <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.totalCalls}</span>
                <span className="text-xs font-semibold text-slate-400">/ {activeTarget.calls} calls</span>
              </div>
              {goalProgress.isCallsMet && (
                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 size={12} /> Achieved
                </span>
              )}
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ${
                  goalProgress.isCallsMet ? "bg-emerald-500" : "bg-indigo-600"
                }`}
                style={{ width: `${Math.min(100, goalProgress.callPct)}%` }}
              />
            </div>

            <div className="text-[10px] font-medium text-slate-500 flex items-center justify-between">
              {goalProgress.isCallsMet ? (
                <span className="text-emerald-700 font-bold">🎉 Target achieved!</span>
              ) : (
                <span>{activeTarget.calls - stats.totalCalls} more calls needed</span>
              )}
            </div>
          </div>

          {/* Target 2: Connected Calls */}
          <div className="p-3 rounded-lg bg-slate-50/80 border border-slate-100 hover:border-slate-200 transition-all flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
                  <TrendingUp size={12} />
                </div>
                <span className="text-xs font-bold text-slate-700">Connected Calls</span>
              </div>
              <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full border ${
                goalProgress.isConnectedMet 
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200" 
                  : "bg-blue-50 text-blue-700 border-blue-200"
              }`}>
                {goalProgress.connectedPct}%
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1">
                <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.connected}</span>
                <span className="text-xs font-semibold text-slate-400">/ {activeTarget.connected} connected</span>
              </div>
              {goalProgress.isConnectedMet && (
                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                  <CheckCircle2 size={12} /> Achieved
                </span>
              )}
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ${
                  goalProgress.isConnectedMet ? "bg-emerald-500" : "bg-blue-600"
                }`}
                style={{ width: `${Math.min(100, goalProgress.connectedPct)}%` }}
              />
            </div>

            <div className="text-[10px] font-medium text-slate-500 flex items-center justify-between">
              {goalProgress.isConnectedMet ? (
                <span className="text-emerald-700 font-bold">🎉 Connection goal achieved!</span>
              ) : (
                <span>{activeTarget.connected - stats.connected} more connects needed</span>
              )}
            </div>
          </div>

          {/* Target 3: Registrations Won */}
          <div className="p-3 rounded-lg bg-slate-50/80 border border-slate-100 hover:border-slate-200 transition-all flex flex-col justify-between space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Award size={12} />
                </div>
                <span className="text-xs font-bold text-slate-700">Registrations Won</span>
              </div>
              <span className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-full border ${
                goalProgress.isRegMet 
                  ? "bg-emerald-100 text-emerald-800 border-emerald-300" 
                  : "bg-emerald-50 text-emerald-700 border-emerald-200"
              }`}>
                {goalProgress.regPct}%
              </span>
            </div>

            <div className="flex items-baseline justify-between">
              <div className="flex items-baseline gap-1">
                <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.totalRegCount}</span>
                <span className="text-xs font-semibold text-slate-400">/ {activeTarget.registrations} won</span>
              </div>
              {goalProgress.isRegMet && (
                <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                  <Trophy size={12} /> Crushed!
                </span>
              )}
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-700 bg-emerald-500"
                style={{ width: `${Math.min(100, goalProgress.regPct)}%` }}
              />
            </div>

            <div className="text-[10px] font-medium text-slate-500 flex items-center justify-between">
              {goalProgress.isRegMet ? (
                <span className="text-emerald-700 font-bold">🏆 Goal Crushed! Great work!</span>
              ) : (
                <span>{activeTarget.registrations - stats.totalRegCount} more needed</span>
              )}
            </div>
          </div>

        </div>
      </div>

      {/* ─── Top 4 KPI Unified White Cards Grid (Compact) ───────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        
        {/* Card 1: Total Call Pulses */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Total Call Pulses</span>
            <div className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <PhoneCall size={13} />
            </div>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.totalCalls}</span>
            <span className="text-xs font-semibold text-slate-400">attempts</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Goal: <span className="font-bold text-slate-700">{activeTarget.calls}</span></span>
            <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] border ${
              goalProgress.isCallsMet 
                ? "text-emerald-700 bg-emerald-50 border-emerald-200" 
                : "text-indigo-700 bg-indigo-50 border-indigo-200"
            }`}>
              {goalProgress.callPct}%
            </span>
          </div>
        </div>

        {/* Card 2: Registrations */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Registrations</span>
            <div className="w-6 h-6 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Award size={13} />
            </div>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.totalRegCount}</span>
            <span className="text-xs font-semibold text-slate-400">won</span>
            {stats.sharedCredits > 0 && (
              <span className="text-[9px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1 py-0.2 rounded" title={`${stats.sharedCredits} lead(s) converted by team on your behalf`}>
                🏆 {stats.sharedCredits}
              </span>
            )}
            {stats.teamAssists > 0 && (
              <span className="text-[9px] font-bold text-purple-700 bg-purple-50 border border-purple-200 px-1 py-0.2 rounded" title={`${stats.teamAssists} conversion assist(s) on other owners' leads`}>
                🤝 {stats.teamAssists}
              </span>
            )}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Goal: <span className="font-bold text-slate-700">{activeTarget.registrations}</span></span>
            <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] border ${
              goalProgress.isRegMet 
                ? "text-emerald-700 bg-emerald-50 border-emerald-200" 
                : "text-emerald-700 bg-emerald-50 border-emerald-100"
            }`}>
              {goalProgress.regPct}%
            </span>
          </div>
        </div>

        {/* Card 3: Connected Calls */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Connected Calls</span>
            <div className="w-6 h-6 rounded-md bg-blue-50 text-blue-600 flex items-center justify-center">
              <TrendingUp size={13} />
            </div>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-extrabold text-slate-900 tracking-tight">{stats.connected}</span>
            <span className="text-xs font-semibold text-slate-400">/ {stats.totalCalls} calls</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Goal: <span className="font-bold text-slate-700">{activeTarget.connected}</span></span>
            <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] border ${
              goalProgress.isConnectedMet 
                ? "text-emerald-700 bg-emerald-50 border-emerald-200" 
                : "text-blue-700 bg-blue-50 border-blue-200"
            }`}>
              {goalProgress.connectedPct}%
            </span>
          </div>
        </div>

        {/* Card 4: Callbacks Overdue */}
        <div className="bg-white rounded-xl p-3.5 border border-slate-200/80 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Callbacks Overdue</span>
            <div className={`w-6 h-6 rounded-md flex items-center justify-center ${unifiedPerformanceRadar.totalOverdue > 0 ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"}`}>
              <Clock size={13} />
            </div>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-extrabold text-slate-900 tracking-tight">{unifiedPerformanceRadar.totalOverdue}</span>
            <span className="text-xs font-semibold text-slate-400">pending</span>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Assigned Pool:</span>
            <span className="font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded text-[10px]">{totalAssignedLeadsCount}</span>
          </div>
        </div>

      </div>

      {/* ─── Unified 7-Day Performance & Follow-Up Radar (Compact) ─────────── */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-xs space-y-3">
        {/* Header with Title and Motivation Stat Pills */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-600 flex items-center justify-center shadow-2xs">
              <TrendingUp size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">Performance & Follow-Up Radar</h3>
              </div>
              <p className="text-[10px] text-slate-500 font-medium mt-0.5">
                Last {radarDays} days call activity compared with cumulative callbacks due till date
              </p>
            </div>
          </div>

          {/* Motivation Stats Badges & Days Selector Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Horizon Toggle: 7D | 14D | 30D */}
            <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200/80 shadow-2xs">
              {[
                { label: "7D", days: 7 },
                { label: "14D", days: 14 },
                { label: "30D", days: 30 },
              ].map(opt => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => setRadarDays(opt.days)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                    radarDays === opt.days
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/60"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5 bg-indigo-50/80 border border-indigo-200/70 px-2.5 py-1 rounded-lg">
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600"></span>
              <span className="text-[11px] font-semibold text-slate-600">{radarDays}-Day Completed:</span>
              <span className="text-xs font-extrabold text-indigo-900">{unifiedPerformanceRadar.totalCompleted}</span>
            </div>

            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
              unifiedPerformanceRadar.totalOverdue > 0
                ? "bg-rose-50/80 border-rose-200/70 text-rose-900"
                : "bg-emerald-50/80 border-emerald-200/70 text-emerald-900"
            }`}>
              <span className={`w-1.5 h-1.5 rounded-full ${unifiedPerformanceRadar.totalOverdue > 0 ? "bg-rose-500" : "bg-emerald-500"}`}></span>
              <span className="text-[11px] font-semibold text-slate-600">Total Overdue Till Date:</span>
              <span className="text-xs font-extrabold">{unifiedPerformanceRadar.totalOverdue}</span>
            </div>
          </div>
        </div>

        {/* Unified Dual-Bar Chart (Compact 200px) */}
        <div className="w-full h-[200px] pt-0.5">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={unifiedPerformanceRadar.chartData} margin={{ top: 8, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis
                dataKey="shortLabel"
                tick={{ fontSize: radarDays === 30 ? 9 : 10, fill: '#64748b', fontWeight: 600 }}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
                interval={radarDays === 30 ? "preserveStartEnd" : 0}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 10, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(99, 102, 241, 0.03)' }}
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const item = payload[0].payload;
                  return (
                    <div className="bg-white/95 backdrop-blur-xs text-slate-800 text-xs p-3 rounded-xl shadow-lg border border-slate-200/90 space-y-2 min-w-[185px]">
                      <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5 flex items-center justify-between text-xs">
                        <span>{item.label}</span>
                        {item.isToday && <span className="text-[10px] text-amber-700 bg-amber-50 border border-amber-200 font-bold px-1.5 py-0.2 rounded-md">Today</span>}
                      </div>
                      <div className="space-y-1.5 text-[11px]">
                        <div className="flex justify-between items-center text-slate-700">
                          <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                            <span className="w-2 h-2 rounded-full bg-indigo-600"></span>
                            Calls Completed:
                          </span>
                          <span className="font-extrabold text-indigo-600 text-xs">{item.completed}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-500 pl-3.5 text-[10px]">
                          <span>Connected:</span>
                          <span className="font-bold text-emerald-600">{item.connected}</span>
                        </div>
                        <div className="flex justify-between items-center text-slate-500 pl-3.5 text-[10px]">
                          <span>Not Connected:</span>
                          <span className="font-semibold text-slate-600">{item.notConnected}</span>
                        </div>
                        {item.registrations > 0 && (
                          <div className="flex justify-between items-center text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded text-[10px] font-bold">
                            <span>Registrations Won:</span>
                            <span className="font-extrabold text-emerald-700">+{item.registrations} 🏆</span>
                          </div>
                        )}
                        <div className="flex justify-between items-center text-slate-700 pt-1.5 border-t border-slate-100">
                          <span className="flex items-center gap-1.5 font-semibold text-slate-700">
                            <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                            Due Till This Date:
                          </span>
                          <span className={`font-extrabold text-xs ${item.overdue > 0 ? "text-rose-600" : "text-slate-400"}`}>{item.overdue}</span>
                        </div>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="completed"
                name="Calls Completed"
                fill="#4f46e5"
                radius={[4, 4, 0, 0]}
                maxBarSize={radarDays === 30 ? 11 : radarDays === 14 ? 18 : 22}
              />
              <Bar
                dataKey="overdue"
                name="Due Till Date"
                fill="#f43f5e"
                radius={[4, 4, 0, 0]}
                maxBarSize={radarDays === 30 ? 11 : radarDays === 14 ? 18 : 22}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Legend & Summary Footer */}
        <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-indigo-600"></span>
              <span className="font-semibold text-slate-700">Calls Completed</span>
              <span className="text-[10px] text-slate-400">({unifiedPerformanceRadar.totalCompleted} total)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500"></span>
              <span className="font-semibold text-slate-700">Due Till Date</span>
              <span className="text-[10px] text-slate-400">({unifiedPerformanceRadar.totalOverdue} as of today)</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[10px] text-slate-400">
            <span>Daily Avg: <strong className="text-slate-700">{Math.round((unifiedPerformanceRadar.totalCompleted / radarDays) * 10) / 10} calls/day</strong></span>
            <span>·</span>
            <span>Today's Calls: <strong className="text-indigo-600 font-bold">{unifiedPerformanceRadar.chartData[unifiedPerformanceRadar.chartData.length - 1]?.completed || 0}</strong></span>
          </div>
        </div>

      </div>

      {/* ─── Middle Section: Analytics & Status Distribution (Compact) ────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        
        {/* Call Result Breakdown Progress List (2 Columns Wide, Compact) */}
        <div className="lg:col-span-2 bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-md bg-slate-100 text-slate-600">
                <BarChart3 size={14} />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-slate-900">Call Outcome Analytics</h3>
                <p className="text-[10px] text-slate-500 font-medium">Distribution of call attempt results for this attender</p>
              </div>
            </div>
            <span className="text-[10px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200/60">
              {stats.totalCalls} Total Events
            </span>
          </div>

          {stats.statusChartData.length === 0 ? (
            <div className="py-8 flex flex-col items-center justify-center text-slate-400 text-xs text-center px-4">
              <FileText size={24} className="stroke-[1.5] mb-1.5 opacity-40" />
              <span>No call attempts found for {dateRange === "today" ? "today" : "the selected date range"}.</span>
              {allAttempts.length > 0 && dateRange === "today" && (
                <button
                  type="button"
                  onClick={() => handleDateRangeChange("7days")}
                  className="mt-2.5 px-3 py-1 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 font-semibold text-[11px] transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={12} className="text-indigo-600" />
                  <span>View Last 7 Days ({unifiedPerformanceRadar.total7DaysCompleted} calls)</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
              {stats.statusChartData.map((item) => {
                const theme = STATUS_THEMES[item.name] || STATUS_THEMES["Pending"];
                const percentage = stats.totalCalls > 0 ? Math.round((item.value / stats.totalCalls) * 100) : 0;
                
                return (
                  <div key={item.name} className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 hover:border-slate-200 transition-all">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                        <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`}></span>
                        <span className="text-xs">{item.name}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="font-bold text-slate-900 text-xs">{item.value}</span>
                        <span className="text-[9px] text-slate-400 font-medium">({percentage}%)</span>
                      </div>
                    </div>

                    {/* Progress Bar */}
                    <div className="w-full h-1 rounded-full bg-slate-200/70 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${theme.bar}`}
                        style={{ width: `${percentage}%` }}
                      ></div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Status Distribution Donut Chart (Compact) */}
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/80 shadow-xs flex flex-col justify-between space-y-2.5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <div className="p-1.5 rounded-md bg-slate-100 text-slate-600">
              <PieIcon size={14} />
            </div>
            <div>
              <h3 className="text-xs sm:text-sm font-bold text-slate-900">Outcome Share</h3>
              <p className="text-[10px] text-slate-500 font-medium">Visual proportion of call statuses</p>
            </div>
          </div>

          <div className="w-full h-[155px] flex items-center justify-center">
            {stats.statusChartData.length === 0 ? (
              <div className="text-center px-2">
                <span className="text-xs text-slate-400 font-medium block">No data for selected period</span>
                {allAttempts.length > 0 && dateRange === "today" && (
                  <button
                    type="button"
                    onClick={() => handleDateRangeChange("7days")}
                    className="mt-2 text-[11px] text-indigo-600 hover:underline font-semibold cursor-pointer inline-flex items-center gap-1"
                  >
                    <span>Switch to Last 7 Days →</span>
                  </button>
                )}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={155}>
                <PieChart>
                  <Pie
                    data={stats.statusChartData}
                    cx="50%"
                    cy="50%"
                    innerRadius={42}
                    outerRadius={65}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {stats.statusChartData.map((entry) => {
                      const theme = STATUS_THEMES[entry.name] || STATUS_THEMES["Pending"];
                      return (
                        <Cell key={`cell-${entry.name}`} fill={theme.color} />
                      );
                    })}
                  </Pie>
                  <Tooltip
                    contentStyle={{ borderRadius: "8px", border: "1px solid #e2e8f0", boxShadow: "0 4px 6px -1px rgba(0,0,0,0.05)", fontSize: "11px", padding: "6px 10px" }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>Connection Efficiency:</span>
            <span className="font-bold text-slate-800">{stats.connectionRate}%</span>
          </div>
        </div>

      </div>

      {/* ─── Team Assisted Registrations Section ─────────────────────────────── */}
      {(() => {
        const assistedRegs = filteredAttempts.filter(a => a.isSharedCredit);
        if (assistedRegs.length === 0) return null;
        return (
          <div className="bg-white rounded-2xl border border-purple-200/70 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-purple-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-purple-50 text-purple-600">
                  <UserCheck size={16} />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Team Assisted Registrations</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Leads registered by teammates on your behalf — you get Primary Credit</p>
                </div>
              </div>
              <span className="text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 px-2.5 py-1 rounded-full">
                +{assistedRegs.length} Credit{assistedRegs.length !== 1 ? "s" : ""}
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {assistedRegs.map((a) => {
                const rawPhone = String(a.Phone || "");
                const cleanPhone = rawPhone.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
                const dateStr = a.timestamp
                  ? a.timestamp.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })
                  : "";
                return (
                  <div key={a.id} className="flex items-center gap-4 px-5 py-3 hover:bg-purple-50/40 transition-colors">
                    <div className="w-8 h-8 rounded-full bg-purple-100 text-purple-700 flex items-center justify-center text-xs font-bold shrink-0">
                      {String(a.Name || "?")[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-slate-800 truncate">{a.Name || "Unknown Lead"}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">+1 Primary Credit</span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500 flex-wrap">
                        <span className="font-medium text-slate-700">{a.calledFor || a.programName || "Program"}</span>
                        {dateStr && <><span className="text-slate-300">·</span><span>{dateStr}</span></>}
                        {a.convertedBy && <><span className="text-slate-300">·</span><span>by <span className="font-semibold text-purple-700">{a.convertedBy}</span></span></>}
                      </div>
                    </div>
                    {cleanPhone && (
                      <span className="text-xs font-mono text-slate-500 shrink-0">{cleanPhone}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ─── Bottom Section: Searchable Call History Log Table ───────────────── */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden space-y-4">
        
        {/* Table Filter & Search Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-slate-100 text-slate-600">
              <Layers size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Call History & Activity Log</h3>
              <p className="text-xs text-slate-500 font-medium">Showing personal call attempts logged for {attenderName || "this attender"}</p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3">
            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search lead, phone, note..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
              />
              {searchTerm && (
                <button onClick={() => setSearchTerm("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <XCircle size={14} />
                </button>
              )}
            </div>

            {/* Status Filter Dropdown */}
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full sm:w-40 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition"
            >
              <option value="ALL">All Statuses</option>
              <option value="Reg.Done">Reg.Done</option>
              <option value="Team Assist">Team Assist</option>
              <option value="Interested">Interested</option>
              <option value="Info Given">Info Given</option>
              <option value="Next Time">Next Time</option>
              <option value="Busy">Busy</option>
              <option value="No Answer">No Answer</option>
              <option value="Not Interested">Not Interested</option>
            </select>
          </div>
        </div>

        {/* Call Logs Table with ABHIVYAKTI Column */}
        <div className="overflow-x-auto">
          {displayedAttempts.length === 0 ? (
            <div className="py-14 text-center text-slate-400 text-xs flex flex-col items-center justify-center space-y-2">
              <FileText size={32} className="stroke-[1.5] text-slate-300" />
              <span className="font-semibold text-slate-600">No call records found matching criteria</span>
              <span className="text-[11px] text-slate-400">
                {dateRange === "today" && allAttempts.length > 0
                  ? `No calls dialed yet today. You have ${unifiedPerformanceRadar.total7DaysCompleted} calls logged in the last 7 days.`
                  : "Try adjusting your date range, search query, or status filter."}
              </span>
              {allAttempts.length > 0 && dateRange === "today" && (
                <button
                  type="button"
                  onClick={() => handleDateRangeChange("7days")}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 font-bold text-xs transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles size={12} />
                  <span>View Last 7 Days Activity ({unifiedPerformanceRadar.total7DaysCompleted} Calls)</span>
                </button>
              )}
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse min-w-[960px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Contact Lead</th>
                  <th className="py-3 px-3 text-center">Calls Done</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Called For / Program</th>
                  <th className="py-3 px-3">Abhivyakti</th>
                  <th className="py-3 px-3">Call Type</th>
                  <th className="py-3 px-4">Call Note / Remark</th>
                  <th className="py-3 px-4 text-right">Event Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                {pagedAttempts.map((att, idx) => {
                  const theme = STATUS_THEMES[att.status] || STATUS_THEMES["Pending"];
                  const dateFormatted = att.timestamp
                    ? att.timestamp.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
                    : "Unknown";
                  const targetId = attenderId || att.attenderId;
                  const targetName = (attenderName || att.attenderName || "").toLowerCase().trim();
                  let callsDoneCount = 0;

                  if (targetId && att.attenderStates && att.attenderStates[targetId]) {
                    const st = att.attenderStates[targetId];
                    if (Array.isArray(st.history) && st.history.length > 0) {
                      callsDoneCount = st.history.length;
                    } else if (st.lastCalledAt || st.status || st.remark) {
                      callsDoneCount = 1;
                    }
                  } else if (Array.isArray(att.history) && att.history.length > 0) {
                    const attenderHistory = att.history.filter(h => {
                      if (targetId && (h.attenderId === targetId || h.assignedTo === targetId)) return true;
                      const hName = (h.attenderName || h.name || "").toLowerCase().trim();
                      if (targetName && hName === targetName) return true;
                      return false;
                    });
                    callsDoneCount = attenderHistory.length > 0 ? attenderHistory.length : 1;
                  } else if (att.status || att.remark || att.lastCalledAt) {
                    callsDoneCount = 1;
                  }

                  const abhInfo = getAbhivyaktiInfo(att);

                  return (
                    <tr
                      key={`${att.id || 'att'}_${idx}`}
                      className={`transition-colors ${getGroupRowClass(att.isGroupMember, "hover:bg-slate-50/80")}`}
                    >
                      
                      {/* Contact Lead */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900">
                              {att.Name || "Unknown Lead"}
                            </span>
                            <GroupMemberBadge isGroupMember={att.isGroupMember} />
                          </div>
                          {att.Phone && (
                            <div className="flex items-center gap-1 mt-0.5 text-[11px] text-slate-400 font-medium">
                              <span>
                                {att.Phone} <GroupViaLabel isGroupMember={att.isGroupMember} primaryContactName={att.primaryContactName} />
                              </span>
                              <button
                                onClick={() => handleCopyPhone(att.Phone, att.id)}
                                className="text-slate-300 hover:text-indigo-600 transition"
                                title="Copy Phone Number"
                              >
                                {copiedId === att.id ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Calls Done */}
                      <td className="py-3 px-3 text-center font-bold">
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px]">
                          📞 {callsDoneCount}
                        </span>
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3">
                        {att.isSharedCredit ? (
                          <div className="flex flex-col gap-1 items-start">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${theme.bg}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`}></span>
                              Reg.Done
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200" title={`Registered by ${att.convertedBy} on your behalf`}>
                              🏆 Shared Credit ({att.convertedBy})
                            </span>
                          </div>
                        ) : att.isTeamAssist ? (
                          <div className="flex flex-col gap-1 items-start">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border bg-purple-50 text-purple-700 border-purple-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span>
                              Team Assist
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200" title={`Converted for ${att.leadOwnerName || 'Lead Owner'}`}>
                              🤝 For {att.leadOwnerName || 'Lead Owner'}
                            </span>
                          </div>
                        ) : (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${theme.bg}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${theme.dot}`}></span>
                            {att.status}
                          </span>
                        )}
                      </td>

                      {/* Called For / Program */}
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-medium text-[11px]">
                          {att.calledFor || att.programName || "General"}
                        </span>
                      </td>

                      {/* ABHIVYAKTI Column */}
                      <td className="py-3 px-3">
                        {abhInfo ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                            <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                            <span>Abhivyakti – {abhInfo}</span>
                          </span>
                        ) : (
                          <span className="text-slate-300 font-mono text-xs pl-2">—</span>
                        )}
                      </td>

                      {/* Call Type */}
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold capitalize ${
                          String(att.callType || "").toLowerCase().includes("incoming")
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200/80"
                            : "bg-blue-50 text-blue-700 border border-blue-200/80"
                        }`}>
                          {att.callType || "outgoing"}
                        </span>
                      </td>

                      {/* Call Note / Remark */}
                      <td className="py-3 px-4 max-w-xs">
                        <p className="text-slate-600 font-normal line-clamp-2 italic" title={att.remark}>
                          {att.remark ? `"${att.remark}"` : <span className="text-slate-300 font-sans not-italic text-[11px]">No note recorded</span>}
                        </p>
                      </td>

                      {/* Event Timestamp */}
                      <td className="py-3 px-4 text-right font-medium text-slate-400 text-[11px]">
                        {dateFormatted}
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs text-slate-500">
          <span>
            Showing <span className="font-bold text-slate-700">{Math.min((logPage - 1) * LOG_PAGE_SIZE + 1, displayedAttempts.length)}–{Math.min(logPage * LOG_PAGE_SIZE, displayedAttempts.length)}</span> of <span className="font-bold text-slate-700">{displayedAttempts.length}</span> events
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setLogPage(p => Math.max(1, p - 1))}
              disabled={logPage === 1}
              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="px-2 font-semibold text-slate-700">{logPage} / {totalLogPages}</span>
            <button
              onClick={() => setLogPage(p => Math.min(totalLogPages, p + 1))}
              disabled={logPage === totalLogPages}
              className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>

      </div>

      {/* ─── Edit Targets Modal (Option A: Self-Motivated) ────────────────── */}
      {showGoalModal && (
        <div
          onClick={() => setShowGoalModal(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-slate-200 space-y-5 animate-scaleIn"
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shadow-2xs">
                  <Target size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-none">Set My Targets</h3>
                  <p className="text-xs text-slate-500 font-medium mt-1">
                    Personal goals for {attenderName || "Attender"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGoalModal(false)}
                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Timeframe Tabs: Daily (Main) | Weekly | Monthly */}
            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70">
              <button
                type="button"
                onClick={() => setGoalModalTab("daily")}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  goalModalTab === "daily"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Daily Targets
              </button>
              <button
                type="button"
                onClick={() => setGoalModalTab("weekly")}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  goalModalTab === "weekly"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Weekly Targets
              </button>
              <button
                type="button"
                onClick={() => setGoalModalTab("monthly")}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  goalModalTab === "monthly"
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Monthly Targets
              </button>
            </div>

            {/* Inputs Form */}
            <div className="space-y-4">
              {goalModalTab === "daily" && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                      <span>Daily Calls Dialed Target</span>
                      <span className="text-[11px] font-normal text-slate-400">Recommended: 50–70</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="500"
                        value={editGoalsForm.dailyCalls ?? ""}
                        onChange={e => handleUpdateDaily("dailyCalls", e.target.value)}
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        placeholder="50"
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const val = Math.max(1, (parseInt(editGoalsForm.dailyCalls) || 50) + 10);
                            handleUpdateDaily("dailyCalls", String(val));
                          }}
                          className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                        >
                          +10
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                      <span>Daily Connected Calls Target</span>
                      <span className="text-[11px] font-normal text-slate-400">Recommended: 20–35</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="300"
                        value={editGoalsForm.dailyConnected ?? ""}
                        onChange={e => handleUpdateDaily("dailyConnected", e.target.value)}
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        placeholder="25"
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const val = Math.max(1, (parseInt(editGoalsForm.dailyConnected) || 25) + 5);
                            handleUpdateDaily("dailyConnected", String(val));
                          }}
                          className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                      <span>Daily Registrations Won Target</span>
                      <span className="text-[11px] font-normal text-slate-400">Recommended: 1–3</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="1"
                        max="50"
                        value={editGoalsForm.dailyRegistrations ?? ""}
                        onChange={e => handleUpdateDaily("dailyRegistrations", e.target.value)}
                        className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        placeholder="2"
                      />
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            const val = Math.max(1, (parseInt(editGoalsForm.dailyRegistrations) || 2) + 1);
                            handleUpdateDaily("dailyRegistrations", String(val));
                          }}
                          className="px-2.5 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-slate-400 font-medium bg-slate-50 p-2.5 rounded-xl border border-slate-100">
                    💡 Changing your Daily targets automatically scales your Weekly (5×) and Monthly (22×) benchmarks.
                  </p>
                </>
              )}

              {goalModalTab === "weekly" && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Weekly Calls Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.weeklyCalls ?? ""}
                      onChange={e => handleUpdateField("weeklyCalls", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Weekly Connected Calls Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.weeklyConnected ?? ""}
                      onChange={e => handleUpdateField("weeklyConnected", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Weekly Registrations Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.weeklyRegistrations ?? ""}
                      onChange={e => handleUpdateField("weeklyRegistrations", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </>
              )}

              {goalModalTab === "monthly" && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Monthly Calls Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.monthlyCalls ?? ""}
                      onChange={e => handleUpdateField("monthlyCalls", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Monthly Connected Calls Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.monthlyConnected ?? ""}
                      onChange={e => handleUpdateField("monthlyConnected", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Monthly Registrations Target</label>
                    <input
                      type="number"
                      min="1"
                      value={editGoalsForm.monthlyRegistrations ?? ""}
                      onChange={e => handleUpdateField("monthlyRegistrations", e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                </>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="flex items-center justify-between pt-3.5 border-t border-slate-100">
              <button
                type="button"
                onClick={handleResetGoals}
                className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-slate-700 transition cursor-pointer"
              >
                <RotateCcw size={13} />
                <span>Reset Defaults</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveGoals(editGoalsForm)}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-500/20 transition active:scale-95 cursor-pointer flex items-center gap-1.5"
                >
                  <Save size={14} />
                  <span>Save Targets</span>
                </button>
              </div>
            </div>

          </div>
        </div>
      )}
    </div>
  );
}

export default MyPerformanceDashboard;

