import React, { useRef, useMemo, useState, useEffect } from "react";
import { toast } from "react-hot-toast";
import {
  Phone, Tag, CheckCircle2, AlertCircle, MessageSquare,
  CalendarDays, Flame, HelpCircle, Bell, ArrowRightLeft, Shield, Info, History, RotateCw, Loader, X, Check, Plus, Undo2, Clock, Pencil, Users
} from "lucide-react";
import SearchableDropdown from "./SearchableDropdown";
import VoiceNotesButton from "../VoiceNotesButton";
import HistoryTimeline from "./HistoryTimeline";
import StageInfoModal from "./StageInfoModal";
import ProgramContextSelector from "./ProgramContextSelector";
import { formatFollowupTime12h } from "./EasyTimePicker";
import { CustomDateTimePicker } from "./CustomDateTimePicker";
import {
  CALL_DIRECTION_OPTIONS,
  CALL_PURPOSE_OPTIONS,
  CALL_STATUS_OPTIONS,
  SALES_OUTCOME_OPTIONS,
  CALLED_FOR_OPTIONS,
  SOURCE_OPTIONS,
  CALL_SOURCE_OPTIONS,
  LEAD_ORIGIN_OPTIONS,
  CURRENT_SOURCE_OPTIONS,
  getLocalDateString,
  formatFollowupDate
} from "../../utils";
import { evaluatePipeline, getPipelineStageConfig, getEffectiveStage, normalizeStageStr, shouldShowConvertToSales, PIPELINE_STAGES } from "../../../../utils/pipelineEngine";
import { overridePipelineStage, subscribeToSettingsOptions } from "../../../../lib/db";
import { getContactLeadOrigin, getContactSource } from "../../../../utils/registrationEngine";
import { extractProgramsList } from "../../utils/programContextHelper";

const CORE_OVERRIDE_STAGES = [
  PIPELINE_STAGES.NEW_LEAD,
  PIPELINE_STAGES.ATTEMPTING,
  PIPELINE_STAGES.INFO_GIVEN,
  PIPELINE_STAGES.PREVIOUS_PROGRAM_PENDING,
  PIPELINE_STAGES.NURTURE_INTERESTED,
  PIPELINE_STAGES.FUTURE_POOL,
  PIPELINE_STAGES.REGISTERED_WON,
  PIPELINE_STAGES.CLOSED_LOST,
  PIPELINE_STAGES.CLOSED_INVALID,
  "Query Desk",
];

export const CallEntryTab = ({
  optionsVersion = 0,
  edited,
  row,
  callTheme,
  calledForField,
  sourceField,
  getEditable = () => true,
  handleChange,
  handleCallTypeChange,
  getOtherValuesForField,
  mergedHistory,
  setShowCalledForPrompt,
  setPromptSelection,
  setPendingSave,
  setShowUndoStatusPrompt,
  setEdited,
  getCallbackDateStr,
  onShowEditHistory,
  activeAttenderId = "attender",
  activeAttenderName = "Attender",
  isAdmin = false,
  onRefreshLead,
  onContactUpdated,
  programsList = [],
  activeProgram = "",
  onSelectProgram = () => {}
}) => {
  const [localSettingsVer, setLocalSettingsVer] = useState(0);
  const [attemptingCallThreshold, setAttemptingCallThreshold] = useState(() => {
    try {
      const cached = localStorage.getItem("crm_settings_options_cache");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed?.attemptingCallThreshold && typeof parsed.attemptingCallThreshold === 'number') {
          return parsed.attemptingCallThreshold;
        }
      }
      const direct = localStorage.getItem("admin_attempting_call_threshold");
      if (direct) {
        const val = parseInt(direct, 10);
        if (!isNaN(val) && val > 0) return val;
      }
    } catch (e) {}
    return 3;
  });

  useEffect(() => {
    const unsub = subscribeToSettingsOptions((settings) => {
      setLocalSettingsVer(v => v + 1);
      if (settings?.attemptingCallThreshold && typeof settings.attemptingCallThreshold === 'number') {
        setAttemptingCallThreshold(settings.attemptingCallThreshold);
      }
    });
    return () => unsub();
  }, []);

  const newNoteRef = useRef(null);

  // Stage Override states
  const [showStageOverridePicker, setShowStageOverridePicker] = useState(false);
  const [selectedTargetStage, setSelectedTargetStage] = useState(null);
  const [selectedQueryOutcome, setSelectedQueryOutcome] = useState("Query Solved");
  const [showGroupPopover, setShowGroupPopover] = useState(false);
  const familyRegistrants = Array.isArray(edited.groupMembers) ? edited.groupMembers : [];
  const setFamilyRegistrants = (updater) => {
    const next = typeof updater === "function" ? updater(familyRegistrants) : updater;
    handleChange("groupMembers", next);
  };
  const [overrideReason, setOverrideReason] = useState("");
  const [isSubmittingOverride, setIsSubmittingOverride] = useState(false);

  // Follow-up reschedule & add next states
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [isAddingNext, setIsAddingNext] = useState(false);
  const [tempDate, setTempDate] = useState("");
  const [tempTime, setTempTime] = useState("");
  const [prevFollowupState, setPrevFollowupState] = useState(null);

  const saveFollowupSnapshot = () => {
    setPrevFollowupState({
      callbackDate: edited.callbackDate || "",
      callbackTime: edited.callbackTime || "",
      callbackStatus: edited.callbackStatus || "pending"
    });
  };

  const handleUndoFollowup = () => {
    if (prevFollowupState) {
      handleChange("callbackDate", prevFollowupState.callbackDate);
      handleChange("callbackTime", prevFollowupState.callbackTime);
      handleChange("callbackStatus", prevFollowupState.callbackStatus);
      setPrevFollowupState(null);
      setIsRescheduling(false);
      setIsAddingNext(false);
      toast.success("Follow-up action undone");
    } else {
      handleChange("callbackStatus", "pending");
      setIsRescheduling(false);
      setIsAddingNext(false);
      toast.success("Restored follow-up to Pending");
    }
  };

  const followupSectionRef = useRef(null);
  const scheduleFormRef = useRef(null);

  // Smoothly scroll modal content upward when Schedule Follow-up opens so card and fields are fully visible above fixed footer
  useEffect(() => {
    if (isAddingNext || isRescheduling) {
      const raf = requestAnimationFrame(() => {
        const targetEl = scheduleFormRef.current || followupSectionRef.current;
        if (!targetEl) return;
        const container = targetEl.closest(".overflow-y-auto");
        if (!container) return;

        const cRect = container.getBoundingClientRect();
        const tRect = targetEl.getBoundingClientRect();

        // Target's position relative to container's scroll content
        const elemTopInContainer = (tRect.top - cRect.top) + container.scrollTop;

        // Position with comfortable margin above the card
        const topMargin = 20;
        const bottomMargin = 20;

        // Check if card is already fully visible inside modal
        const isFullyVisible = (tRect.top >= cRect.top + topMargin) && (tRect.bottom <= cRect.bottom - bottomMargin);

        if (!isFullyVisible) {
          let targetScrollTop = elemTopInContainer - topMargin;
          const maxScroll = container.scrollHeight - container.clientHeight;
          targetScrollTop = Math.max(0, Math.min(targetScrollTop, maxScroll));

          container.scrollTo({
            top: targetScrollTop,
            behavior: "smooth"
          });
        }
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [isAddingNext, isRescheduling]);


  const rawCbStatus = String(edited.callbackStatus || "").toLowerCase().trim();
  const isFollowupCompleted = rawCbStatus === "done" || rawCbStatus === "completed";
  const isFollowupCancelled = rawCbStatus === "cancelled";
  const hasActivePendingFollowup = !!edited.callbackDate && !isFollowupCompleted && !isFollowupCancelled;

  // Reset override state & follow-up mode states whenever active contact changes
  const activeContactId = edited._id || edited.id || row._id || row.id;
  useEffect(() => {
    setShowStageOverridePicker(false);
    setSelectedTargetStage(null);
    setOverrideReason("");
    setIsRescheduling(false);
    setIsAddingNext(false);
    setTempDate("");
    setTempTime("");
    setPrevFollowupState(null);
  }, [activeContactId]);

  const handleConfirmStageOverride = async (e) => {
    if (e && typeof e.preventDefault === "function") e.preventDefault();
    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
    if (!selectedTargetStage) return;

    setIsSubmittingOverride(true);
    try {
      const contactId = edited._id || edited.id || row._id || row.id;
      const isTargetQuery = selectedTargetStage === "Query Desk";
      const res = await overridePipelineStage(
        contactId,
        selectedTargetStage,
        activeAttenderId,
        activeAttenderName,
        isAdmin ? "admin" : "attender",
        overrideReason,
        activeProgram,
        isTargetQuery ? selectedQueryOutcome : ""
      );
      if (res && res.success) {
        toast.success(isTargetQuery ? `Converted to Query Desk (${selectedQueryOutcome})` : `Pipeline stage updated to "${res.newStage}"`);
        const updatedLead = res.contact || {
          ...edited,
          pipelineStage: isTargetQuery ? "Query Desk" : res.newStage,
          queryStatus: isTargetQuery ? selectedQueryOutcome : edited.queryStatus,
          status: isTargetQuery ? selectedQueryOutcome : (edited.status || res.newStage),
          callPurpose: isTargetQuery ? "QUERY" : edited.callPurpose,
          isQuery: isTargetQuery ? true : edited.isQuery,
        };

        setEdited(prev => ({
          ...prev,
          ...updatedLead,
          pipelineStage: isTargetQuery ? "Query Desk" : res.newStage,
          callPurpose: isTargetQuery ? "QUERY" : updatedLead.callPurpose,
          queryStatus: isTargetQuery ? selectedQueryOutcome : updatedLead.queryStatus,
          status: isTargetQuery ? selectedQueryOutcome : updatedLead.status,
          isQuery: isTargetQuery ? true : updatedLead.isQuery
        }));

        if (typeof onContactUpdated === "function") {
          onContactUpdated(updatedLead);
        }

        setShowStageOverridePicker(false);
        setSelectedTargetStage(null);
        setSelectedQueryOutcome("Query Solved");
        setOverrideReason("");
      } else {
        toast.error(res?.error || "Failed to override pipeline stage");
      }
    } catch (err) {
      console.error("[Stage Override Error]", err);
      toast.error(err.message || "Failed to override pipeline stage");
    } finally {
      setIsSubmittingOverride(false);
    }
  };

  // Compute active Call Purpose (SALES, QUERY, REMINDER)
  const activePurpose = edited.callPurpose ? String(edited.callPurpose).toUpperCase() : "";
  
  // Compute active Call Status (Connected vs Unconnected vs blank)
  const activeCallStatus = edited.callStatus || "";

  // Filter Sales Called For options (exclude Query/Reminder)
  const salesCalledForOptions = useMemo(() => {
    return CALLED_FOR_OPTIONS.filter(o => o !== "Reminder" && o !== "Query");
  }, [optionsVersion, localSettingsVer, CALLED_FOR_OPTIONS.length, CALLED_FOR_OPTIONS.join(",")]);

  const salesOutcomeOptionsList = useMemo(() => {
    return [...SALES_OUTCOME_OPTIONS];
  }, [optionsVersion, localSettingsVer, SALES_OUTCOME_OPTIONS.length, SALES_OUTCOME_OPTIONS.join(",")]);

  const callStatusOptionsList = useMemo(() => {
    return [...CALL_STATUS_OPTIONS];
  }, [optionsVersion, localSettingsVer, CALL_STATUS_OPTIONS.length, CALL_STATUS_OPTIONS.join(",")]);

  const contactTagsList = useMemo(() => {
    const rawTags = edited.Tags || edited.tags || row?.Tags || row?.tags || "";
    let tagsArr = [];
    if (Array.isArray(rawTags)) {
      tagsArr = rawTags.map(t => typeof t === "object" ? (t?.name || t?.label || t?.tag || "") : String(t));
    } else if (typeof rawTags === "string") {
      tagsArr = rawTags.split(",");
    } else if (typeof rawTags === "object" && rawTags !== null) {
      tagsArr = [rawTags.name || rawTags.label || rawTags.tag || ""];
    }
    return Array.from(new Set(
      tagsArr
        .map(t => String(t || "").trim().replace(/^#+/, ""))
        .filter(t => {
          if (!t || t.length === 0 || t === "[object Object]") return false;
          const lower = t.toLowerCase();
          const configured = CURRENT_SOURCE_OPTIONS || CALL_SOURCE_OPTIONS || [];
          const isConfigured = configured.some(c => c && String(c).trim().toLowerCase() === lower);
          if (isConfigured) return true;
          return !["outgoing calls", "outgoing call", "outgoing", "outgoing-calls", "incoming calls", "incoming call", "incoming", "incoming-calls"].includes(lower);
        })
    ));
  }, [edited.Tags, edited.tags, row?.Tags, row?.tags]);

  const isCallDirectionOption = (opt, allowConfigured = true, configuredList = null) => {
    if (!opt) return true;
    const l = String(opt).trim().toLowerCase();
    if (allowConfigured) {
      const list = configuredList || CURRENT_SOURCE_OPTIONS || CALL_SOURCE_OPTIONS || [];
      if (list.some(c => c && String(c).trim().toLowerCase() === l)) {
        return false;
      }
    }
    return ["outgoing calls", "outgoing call", "outgoing", "outgoing-calls", "incoming calls", "incoming call", "incoming", "incoming-calls"].includes(l);
  };

  const cleanSourceVal = (val, isCurrentSource = true) => {
    if (!val) return "";
    const s = String(val).trim();
    const configured = isCurrentSource
      ? (CURRENT_SOURCE_OPTIONS || CALL_SOURCE_OPTIONS || [])
      : (LEAD_ORIGIN_OPTIONS || []);
    if (isCallDirectionOption(s, true, configured)) return "";
    return s;
  };

  const currentLeadOriginVal = cleanSourceVal(
    edited.leadOrigin !== undefined ? (edited.leadOrigin || "") :
    edited.original_source !== undefined ? (edited.original_source || "") :
    edited.originalSource !== undefined ? (edited.originalSource || "") :
    edited["Lead Origin"] !== undefined ? (edited["Lead Origin"] || "") :
    (
      row?.leadOrigin ||
      row?.original_source ||
      row?.originalSource ||
      row?.["Lead Origin"] ||
      getContactLeadOrigin(edited, selectedProgram) ||
      getContactLeadOrigin(row, selectedProgram) ||
      ""
    ),
    false
  );

  const leadOriginOptionsList = useMemo(() => {
    const configured = LEAD_ORIGIN_OPTIONS || [];
    const base = configured.filter(opt => !isCallDirectionOption(opt, true, configured));
    if (currentLeadOriginVal && !base.some(o => o.toLowerCase() === currentLeadOriginVal.toLowerCase())) {
      return [currentLeadOriginVal, ...base];
    }
    return base;
  }, [optionsVersion, localSettingsVer, LEAD_ORIGIN_OPTIONS?.length, LEAD_ORIGIN_OPTIONS?.join(","), currentLeadOriginVal]);

  const currentSourceVal = cleanSourceVal(
    edited[sourceField] !== undefined ? (edited[sourceField] || "") :
    edited.currentSource !== undefined ? (edited.currentSource || "") :
    edited.Source !== undefined ? (edited.Source || "") :
    edited.source !== undefined ? (edited.source || "") :
    (
      row?.[sourceField] ||
      row?.currentSource ||
      row?.Source ||
      row?.source ||
      getContactSource(edited, selectedProgram) ||
      getContactSource(row, selectedProgram) ||
      ""
    ),
    true
  );

  const callSourceOptionsList = useMemo(() => {
    const configured = CURRENT_SOURCE_OPTIONS || CALL_SOURCE_OPTIONS || [];
    const base = configured.filter(opt => !isCallDirectionOption(opt, true, configured));
    return base;
  }, [optionsVersion, localSettingsVer, CURRENT_SOURCE_OPTIONS?.length, CURRENT_SOURCE_OPTIONS?.join(","), CALL_SOURCE_OPTIONS?.length, CALL_SOURCE_OPTIONS?.join(",")]);

  const currentSourceDropdownOptions = useMemo(() => {
    const configured = CURRENT_SOURCE_OPTIONS || CALL_SOURCE_OPTIONS || [];
    // Top N tags first, followed by all standard current source options (excluding unconfigured call directions)
    const combined = new Set([...contactTagsList, ...callSourceOptionsList]);
    if (currentSourceVal && !Array.from(combined).some(o => o.toLowerCase() === currentSourceVal.toLowerCase())) {
      combined.add(currentSourceVal);
    }
    return Array.from(combined).filter(opt => !isCallDirectionOption(opt, true, configured));
  }, [contactTagsList, callSourceOptionsList, currentSourceVal]);

  const cleanProg = (str) => {
    if (!str) return "";
    const s = String(str).split(",")[0].trim();
    return s.toLowerCase() === "general" ? "" : s;
  };

  const fallbackProgFromCtx = cleanProg(extractProgramsList(row || edited || {})[0]) || "";
  const selectedProgram = cleanProg(activeProgram) || cleanProg(edited[calledForField]) || cleanProg(row?.[calledForField]) || fallbackProgFromCtx || "";

  const stageSource = edited || row;

  const evalResult = evaluatePipeline(
    edited,
    {
      callPurpose: activePurpose,
      callStatus: activeCallStatus,
      purposeOutcome: edited.status,
      queryStatus: edited.queryStatus,
      calledFor: selectedProgram,
      attenderId: activeAttenderId
    },
    { attemptingCallThreshold }
  );

  const isQueryDeskStage = stageSource?.pipelineStage === "Query Desk" || edited?.pipelineStage === "Query Desk" || row?.pipelineStage === "Query Desk" || activePurpose === "QUERY";

  const dbStage = (stageSource?.pipelineStage === "Query Desk" || edited?.pipelineStage === "Query Desk" || row?.pipelineStage === "Query Desk")
    ? "Query Desk"
    : (getEffectiveStage(stageSource, selectedProgram, activeAttenderId)
      || getEffectiveStage(stageSource, selectedProgram)
      || (selectedProgram ? null : (
          getEffectiveStage(stageSource)
          || normalizeStageStr(stageSource?.pipelineStage)
          || normalizeStageStr(edited?.pipelineStage)
          || normalizeStageStr(row?.pipelineStage)
         ))
      || PIPELINE_STAGES.NEW_LEAD);
  const isFormDirtyCall = Boolean(activeCallStatus && edited.status);
  const displayStage = (stageSource?.pipelineStage === "Query Desk" || edited?.pipelineStage === "Query Desk" || row?.pipelineStage === "Query Desk")
    ? "Query Desk"
    : (isFormDirtyCall ? evalResult.pipelineStage : dbStage);
  const stageConfig = getPipelineStageConfig(displayStage);

  // Whether this contact qualifies for "Convert to Sales" (only for new/query-only contacts)
  const showConvertToSales = useMemo(() => {
    const prog = activeProgram || selectedProgram || String(edited[calledForField] || "").split(",")[0].trim();
    return shouldShowConvertToSales(edited, prog);
  }, [edited, activeProgram, selectedProgram, calledForField]);

  const programRegInfo = useMemo(() => {
    const rawProgram = selectedProgram || String(edited[calledForField] || "").trim();
    if (!rawProgram) return { exists: false, program: "" };
    const progArr = rawProgram.split(",").map(p => p.trim()).filter(Boolean);
    const targetProg = progArr[0] || rawProgram;
    const targetKey = targetProg.toLowerCase().replace(/[^a-z0-9]/g, "-");
    
    // Check programRelationships
    const rels = Array.isArray(edited.programRelationships) ? edited.programRelationships : Array.isArray(row.programRelationships) ? row.programRelationships : [];
    const foundRel = rels.find(p => {
      if (!p) return false;
      const pStr = typeof p === "string" ? p : (p.calledForKey || p.calledFor || p.program || p["Called For"] || "");
      const pKey = String(pStr).toLowerCase().replace(/[^a-z0-9]/g, "-");
      const pStat = typeof p === "string" ? "" : String(p.status || "").toLowerCase();
      return pKey === targetKey && (pStat.includes("registered") || pStat.includes("reg_done") || pStat.includes("alumni"));
    });
    if (foundRel) {
      return { exists: true, registrationId: foundRel.registrationId || null, program: targetProg };
    }

    // Check registrations
    const regs = Array.isArray(edited.registrations) ? edited.registrations : Array.isArray(row.registrations) ? row.registrations : [];
    const foundReg = regs.find(r => {
      if (!r) return false;
      const rStr = typeof r === "string" ? r : (r.calledForKey || r.calledFor || r.program || r["Called For"] || "");
      const rKey = String(rStr).toLowerCase().replace(/[^a-z0-9]/g, "-");
      return rKey === targetKey;
    });
    if (foundReg) {
      return { exists: true, registrationId: foundReg.registrationId || null, program: targetProg };
    }

    return { exists: false, program: targetProg };
  }, [selectedProgram, edited, row, calledForField]);

  const setCallPurpose = (purpose) => {
    setEdited(prev => {
      const next = { ...prev, callPurpose: purpose };
      const isUnconnected = ["Not Connected", "Not Picked Up", "NA", "Busy", "Call Cut", "switched off", "no answer", "Not Attended", "No Network", "Invalid Number", "Invalid No"].includes(prev.status) || (prev.callStatus && prev.callStatus !== "Connected");

      if (isUnconnected) {
        if (!next.status) next.status = "Not Connected";
        if (purpose === "QUERY") {
          next.queryStatus = "Attempting Query";
        }
      } else if (purpose === "QUERY") {
        next.status = "Query";
        if (!next.queryStatus || next.queryStatus === "Attempting Query") next.queryStatus = "Query Pending";
      } else if (purpose === "REMINDER") {
        next.status = "Reminder Given";
      } else {
        if (["Reminder Given", "Reminder Pending", "Reminder Confirmed", "Asked Question", "Needs Assistance", "Query"].includes(next.status)) {
          next.status = "";
        }
      }
      return next;
    });
  };

  const handleCallStatusClick = (cStatus) => {
    setEdited(prev => {
      const next = { ...prev, callStatus: cStatus };
      if (cStatus !== "Connected") {
        if (cStatus === "Invalid Number") {
          next.status = "Invalid Number";
        } else if (cStatus === "Not Picked Up" || cStatus === "Not Connected") {
          if (!["Not Connected", "Not Picked Up", "NA", "Busy", "Call Cut", "switched off", "no answer", "Not Attended", "No Network"].includes(prev.status)) {
            next.status = "Not Connected";
          }
        }
        if (prev.callPurpose === "QUERY") {
          next.queryStatus = "Attempting Query";
        }
      } else if (prev.callStatus !== "Connected") {
        const curPurpose = prev.callPurpose || "SALES";
        if (curPurpose === "REMINDER") {
          next.status = "Reminder Given";
        } else if (curPurpose === "QUERY") {
          next.status = "Query";
          if (!next.queryStatus || next.queryStatus === "Attempting Query") {
            next.queryStatus = "Query Pending";
          }
        } else {
          next.status = "";
        }
      }
      return next;
    });
  };

  // Determine primary Call Result (Connected, Not Connected, Invalid Number, or Blank)
  const isInvalid = edited.callStatus === "Invalid Number" || edited.status === "Invalid Number" || edited.status === "Invalid No";
  const isUnconnectedReason = ["Not Connected", "Not Picked Up", "NA", "Busy", "Call Cut", "switched off", "no answer", "Not Attended", "No Network"].includes(edited.status);
  
  const activePrimaryResult = edited.callStatus === "Connected"
    ? "Connected"
    : edited.callStatus === "Not Connected" || (edited.callStatus !== "" && isUnconnectedReason)
    ? "Not Connected"
    : isInvalid
    ? "Invalid Number"
    : "";

  const handlePrimaryResultChange = (res) => {
    setEdited(prev => {
      const next = { ...prev, callStatus: res };
      if (res === "Connected") {
        const curPurpose = String(prev.callPurpose || "SALES").toUpperCase();
        if (curPurpose === "REMINDER") {
          next.status = (prev.status && ["Reminder Given", "Reminder Confirmed", "Next Time", "Not Interested"].includes(prev.status))
            ? prev.status
            : "Reminder Given";
        } else if (curPurpose === "QUERY") {
          next.status = "Query";
          if (!next.queryStatus || next.queryStatus === "Attempting Query") {
            next.queryStatus = "Query Pending";
          }
        } else if (isUnconnectedReason || prev.status === "Invalid Number" || prev.status === "Invalid No") {
          next.status = "";
        }
      } else if (res === "Not Connected") {
        next.status = isUnconnectedReason ? prev.status : "Not Connected";
      } else if (res === "Invalid Number") {
        next.status = "Invalid Number";
      }
      return next;
    });
  };

  const activeProgName = selectedProgram || activeProgram || String(edited[calledForField] || "").split(",")[0].trim();
  const activeProgKey = activeProgName ? activeProgName.toLowerCase().replace(/[^a-z0-9]/g, "") : "";

  const programFilteredHistory = useMemo(() => {
    if (!mergedHistory || !Array.isArray(mergedHistory) || mergedHistory.length === 0) return [];
    const sorted = [...mergedHistory].sort((a, b) => {
      const getMs = (val) => {
        if (!val) return 0;
        if (val instanceof Date) return val.getTime();
        if (typeof val === "string") return new Date(val).getTime() || 0;
        if (val.toDate && typeof val.toDate === "function") return val.toDate().getTime() || 0;
        if (typeof val === "object" && val.seconds !== undefined) return val.seconds * 1000;
        return 0;
      };
      return getMs(b.timestamp) - getMs(a.timestamp); // Newest first
    });

    if (activeProgKey) {
      return sorted.filter(h => {
        const hProg = String(h?.calledFor || h?.called_for || h?.program || h?.["Called For"] || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        return !hProg || hProg === activeProgKey || hProg.includes(activeProgKey) || activeProgKey.includes(hProg);
      });
    }
    return sorted;
  }, [mergedHistory, activeProgKey]);

  const lastCall = programFilteredHistory[0] || null;
  const programCallCount = programFilteredHistory.length;

  const lastCallTime = lastCall?.timestamp
    ? new Date(lastCall.timestamp).toLocaleDateString("en-IN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : (row.lastCalledAt || row.updatedAt ? new Date(row.lastCalledAt || row.updatedAt).toLocaleDateString("en-IN", { month: "short", day: "numeric" }) : null);

  const primaryCallStatus = lastCall?.callStatus || lastCall?.status || "";
  const secondaryCallStatus = (lastCall?.status && String(lastCall.status).trim().toLowerCase() !== String(primaryCallStatus).trim().toLowerCase())
    ? lastCall.status
    : null;



  const [showStageInfoModal, setShowStageInfoModal] = useState(false);

  return (
    <div className="space-y-4 text-xs bg-white">

      {/* --- MULTI-PROGRAM CONTEXT SELECTOR --- */}
      <ProgramContextSelector
        contact={row || edited}
        programsList={programsList}
        activeProgram={activeProgram}
        onSelectProgram={onSelectProgram}
        attenderId={activeAttenderId}
        disabled={!getEditable(calledForField)}
      />

      {/* 0. READ-ONLY HEADER: PIPELINE STAGE & LAST CALL CONTEXT */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 bg-slate-50/80 border border-slate-200/60 rounded-xl">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 flex-wrap">
          <Shield size={14} className="text-slate-500 shrink-0" />
          {activePurpose === "QUERY" ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span>Query Status:</span>
              <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${
                edited.queryStatus === "Query Solved" || edited.queryStatus === "Solved"
                  ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                  : edited.queryStatus === "Attempting Query"
                  ? "bg-cyan-100 text-cyan-900 border-cyan-300"
                  : "bg-amber-100 text-amber-900 border-amber-300"
              }`}>
                {edited.queryStatus === "Query Solved" || edited.queryStatus === "Solved"
                  ? "✓ Query Solved"
                  : edited.queryStatus === "Attempting Query"
                  ? "📞 Attempting Query"
                  : "⏳ Query Pending"}
              </span>
              {stageConfig?.label && stageConfig.label !== "Query Desk" && !isQueryDeskStage && (
                <span className="text-[10px] text-slate-400 font-medium ml-1">
                  (Sales Stage: {stageConfig.label})
                </span>
              )}
            </div>
          ) : activePurpose === "REMINDER" ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span>Activity Mode:</span>
              <span className="px-2.5 py-0.5 rounded-lg text-xs font-bold bg-sky-100 text-sky-900 border border-sky-300">
                Reminder Call
              </span>
              <span className="text-[10px] text-slate-400 font-medium ml-1">
                (Sales Stage: {stageConfig.label})
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span>Current Stage{activeProgram ? ` — ${activeProgram}` : ""}:</span>
              <span className={`px-2.5 py-0.5 rounded-lg text-xs font-bold border ${stageConfig.badge}`}>
                {stageConfig.label}
              </span>
            </div>
          )}

          {/* Compact Change Stage Popover */}
          <div className="relative inline-block ml-1">
            <button
              type="button"
              onClick={() => {
                setShowStageOverridePicker(prev => !prev);
                setSelectedTargetStage(null);
                setOverrideReason("");
              }}
              className="p-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-600 hover:text-indigo-800 border border-indigo-200/80 transition-all inline-flex items-center justify-center cursor-pointer shadow-2xs shrink-0"
              title="Change pipeline stage"
            >
              {showStageOverridePicker ? <X size={11} /> : <Pencil size={11} />}
            </button>

            {/* POPOVER DROPDOWN */}
            {showStageOverridePicker && (
              <div className="absolute left-0 top-full mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-xl p-3.5 z-50 animate-fade-in text-slate-800">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                    <Shield size={14} className="text-indigo-600" />
                    <span>Change Stage {isAdmin ? "(Admin)" : ""}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowStageOverridePicker(false);
                      setSelectedTargetStage(null);
                      setOverrideReason("");
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded-md hover:bg-slate-100 transition"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 font-medium mb-2 flex items-center gap-1.5">
                  <span>Current Stage:</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${stageConfig.badge}`}>
                    {stageConfig.label}
                  </span>
                </div>

                {/* Stage List Options */}
                <div className="space-y-1 max-h-52 overflow-y-auto pr-0.5 mb-2.5">
                  {CORE_OVERRIDE_STAGES.map((stageName) => {
                    const cfg = getPipelineStageConfig(stageName);
                    const isCurrent = stageConfig.label === cfg.label || displayStage === stageName;
                    const isSelected = selectedTargetStage === stageName;

                    if (isCurrent) {
                      return (
                        <div
                          key={stageName}
                          type="button"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-100/80 text-slate-400 text-xs font-semibold flex items-center justify-between opacity-60 cursor-not-allowed select-none"
                        >
                          <span className="font-bold">{cfg.label}</span>
                          <span className="text-[9px] uppercase font-black px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">Current</span>
                        </div>
                      );
                    }

                    return (
                      <button
                        key={stageName}
                        type="button"
                        onClick={() => setSelectedTargetStage(stageName)}
                        className={`w-full px-3 py-1.5 rounded-xl border text-xs font-bold text-left transition-all flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? "ring-2 ring-indigo-600 bg-indigo-50 border-indigo-500 text-indigo-900 shadow-xs"
                            : `${cfg.bg} ${cfg.border} ${cfg.text} hover:opacity-90 hover:scale-[1.005]`
                        }`}
                      >
                        <span>{cfg.label}</span>
                        {isSelected && <Check size={14} className="text-indigo-600 font-black" />}
                      </button>
                    );
                  })}
                </div>

                {selectedTargetStage && (
                  <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl space-y-2.5 animate-slide-up">
                    <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 flex-wrap">
                      <span>{stageConfig.label}</span>
                      <span className="text-indigo-600 font-black">→</span>
                      <span className="text-indigo-700 font-black">{getPipelineStageConfig(selectedTargetStage).label}</span>
                    </div>

                    {selectedTargetStage === "Query Desk" && (
                      <div className="bg-white/90 border border-indigo-200/80 rounded-xl p-2.5 space-y-2">
                        <div className="text-[11px] font-bold text-slate-700">Select Query Outcome:</div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedQueryOutcome("Query Solved")}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              selectedQueryOutcome === "Query Solved"
                                ? "bg-emerald-600 text-white border-emerald-600 shadow-2xs"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            <Check size={13} />
                            <span>Query Solved</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedQueryOutcome("Query Pending")}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                              selectedQueryOutcome === "Query Pending"
                                ? "bg-amber-500 text-white border-amber-600 shadow-2xs"
                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                            }`}
                          >
                            <Clock size={13} />
                            <span>Query Pending</span>
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-500 italic">
                          Correction only: converts call purpose to Query and updates stage without recording a new call.
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Reason / remark (optional)..."
                      className="w-full text-xs px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500 font-medium"
                    />

                    <div className="flex items-center justify-end gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTargetStage(null);
                          setSelectedQueryOutcome("Query Solved");
                          setOverrideReason("");
                        }}
                        className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-800 bg-slate-200 hover:bg-slate-300 rounded-lg transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSubmittingOverride}
                        onClick={handleConfirmStageOverride}
                        className="px-3.5 py-1.5 text-[11px] font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs transition flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                      >
                        {isSubmittingOverride ? <Loader size={11} className="animate-spin" /> : <CheckCircle2 size={11} />}
                        <span>
                          {selectedTargetStage === "Query Desk"
                            ? `Convert to ${selectedQueryOutcome}`
                            : `Move to ${getPipelineStageConfig(selectedTargetStage).label.split(". ")[1] || getPipelineStageConfig(selectedTargetStage).label}`}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {activePrimaryResult ? (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 shadow-2xs animate-fade-in">
              <CheckCircle2 size={13} className="text-emerald-600" />
              <span>Call Attempted ✓ ({activePrimaryResult} • {activePurpose})</span>
            </div>
          ) : lastCall ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
              <span>Last Call:</span>
              <span className={`font-bold px-2 py-0.5 rounded-md text-[11px] uppercase border ${
                primaryCallStatus === "Connected" || lastCall.status === "Info Given"
                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                  : "bg-rose-50 text-rose-800 border-rose-200"
              }`}>
                {primaryCallStatus}
              </span>
              {secondaryCallStatus && (
                <span className="text-slate-700 font-semibold">• {secondaryCallStatus}</span>
              )}
              {lastCallTime && (
                <span className="text-slate-400 font-normal">({lastCallTime})</span>
              )}
              {programCallCount > 0 && (
                <span className="px-1.5 py-0.5 bg-slate-100 text-slate-600 border border-slate-200 rounded text-[10px] font-bold">
                  {programCallCount} {programCallCount === 1 ? 'call' : 'calls'} {activeProgName ? `for ${activeProgName}` : 'total'}
                </span>
              )}
              {Array.isArray(edited.groupMembers) && edited.groupMembers.length > 0 && (
                <div className="relative inline-block">
                  <button
                    type="button"
                    onClick={() => setShowGroupPopover(prev => !prev)}
                    title={edited.groupMembers.map(m => m?.name || m).filter(Boolean).join(", ")}
                    className="px-2 py-0.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded text-[10px] font-bold transition-colors cursor-pointer"
                  >
                    +{edited.groupMembers.length} Group
                  </button>
                  {showGroupPopover && (
                    <div className="absolute right-0 mt-1.5 w-48 bg-white border border-slate-200 rounded-xl shadow-lg p-2 z-50 text-xs">
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-1.5 pb-1 border-b border-slate-100">
                        Group Members ({edited.groupMembers.length})
                      </div>
                      <ul className="mt-1 space-y-0.5 max-h-36 overflow-y-auto">
                        {edited.groupMembers.map((m, idx) => (
                          <li key={idx} className="px-1.5 py-1 rounded text-slate-700 font-medium truncate">
                            {idx + 2}. {m?.name || m}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-400 italic">
              No calls logged yet {activeProgName ? `for ${activeProgName}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* 1. CALL DIRECTION & CALL PURPOSE ROW */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center relative z-20">
        {/* Call Direction */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
            Call Direction <span className="text-rose-500 font-bold">*</span>
          </label>
          <div className="flex gap-1.5 p-1.5 rounded-xl border bg-slate-100/80 border-slate-200/60 transition-all">
            {["outgoing", "incoming"].map(opt => {
              const isSelected = Boolean(edited.callType) && String(edited.callType).toLowerCase().startsWith(opt);
              const activeColor = opt === "outgoing"
                ? "bg-blue-600 text-white border-blue-600 shadow-xs font-extrabold"
                : "bg-emerald-600 text-white border-emerald-600 shadow-xs font-extrabold";
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleCallTypeChange(opt)}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer capitalize ${
                    isSelected
                      ? activeColor
                      : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 font-medium"
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>

        {/* Call Purpose Dropdown */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
            Call Purpose <span className="text-rose-500 font-bold">*</span>
          </label>
          <SearchableDropdown
            options={CALL_PURPOSE_OPTIONS}
            selected={activePurpose}
            onChange={val => {
              setCallPurpose(val ? val.toUpperCase() : "");
            }}
            placeholder="Select Call Purpose..."
            colorClass="indigo"
          />
        </div>
      </div>

      {/* 2. PROGRAM, LEAD ORIGIN & CURRENT SOURCE (SALES MODE / UNSELECTED) */}
      {(activePurpose === "SALES" || activePurpose === "") && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-30 animate-fade-in">
          {/* Program (Called For) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Program (Called For) <span className="text-rose-500 font-bold">*</span>
            </label>
            <SearchableDropdown
              options={salesCalledForOptions}
              selected={selectedProgram}
              onChange={val => handleChange(calledForField, val)}
              placeholder="Select program..."
              isMulti={false}
              colorClass="indigo"
              disabled={!getEditable(calledForField)}
            />
          </div>

          {/* Lead Origin */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Lead Origin
            </label>
            <SearchableDropdown
              options={leadOriginOptionsList}
              selected={currentLeadOriginVal}
              onChange={val => {
                handleChange("leadOrigin", val);
              }}
              placeholder="Select Lead Origin..."
              colorClass="indigo"
              disabled={!getEditable("Source")}
            />
          </div>

          {/* Current Source */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Current Source <span className="text-rose-500 font-bold">*</span>
            </label>
            <SearchableDropdown
              options={currentSourceDropdownOptions}
              selected={currentSourceVal}
              onChange={val => handleChange(sourceField, val)}
              placeholder="Select Current Source..."
              colorClass="amber"
              disabled={!getEditable(sourceField)}
            />
          </div>
        </div>
      )}

      {/* --- REMINDER CONTEXT BANNER — NO Convert-to-Sales button --- */}
      {activePurpose === "REMINDER" && (
        <div className="p-3 bg-sky-50/70 border border-sky-200/80 rounded-xl flex items-center gap-3 animate-fade-in">
          <Bell size={16} className="text-sky-600 shrink-0" />
          <div>
            <span className="font-bold text-sky-950 text-xs">Event / Shivir Reminder Mode</span>
            <p className="text-[11px] text-sky-800 leading-tight">
              {edited[calledForField] ? `Program: ${edited[calledForField]}` : "Pipeline stage is preserved. Select program, source, and outcome below."}
            </p>
          </div>
        </div>
      )}

      {/* REMINDER: Program, Lead Origin & Current Source grid (3-column) */}
      {activePurpose === "REMINDER" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-30 animate-fade-in">
          {/* Reminder For (Program / Shivir) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Reminder For (Program / Shivir) <span className="text-rose-500 font-bold">*</span>
            </label>
            <SearchableDropdown
              options={salesCalledForOptions}
              selected={selectedProgram}
              onChange={val => handleChange(calledForField, val)}
              placeholder="Which program is this reminder for?"
              isMulti={false}
              colorClass="sky"
              disabled={!getEditable(calledForField)}
            />
          </div>

          {/* Lead Origin */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Lead Origin
            </label>
            <SearchableDropdown
              options={leadOriginOptionsList}
              selected={currentLeadOriginVal}
              onChange={val => {
                handleChange("leadOrigin", val);
              }}
              placeholder="Select Lead Origin..."
              colorClass="sky"
              disabled={!getEditable("Source")}
            />
          </div>

          {/* Current Source */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Current Source <span className="text-rose-500 font-bold">*</span>
            </label>
            <SearchableDropdown
              options={currentSourceDropdownOptions}
              selected={currentSourceVal}
              onChange={val => handleChange(sourceField, val)}
              placeholder="Select Current Source..."
              colorClass="amber"
              disabled={!getEditable(sourceField)}
            />
          </div>
        </div>
      )}

      {/* QUERY: Program, Lead Origin & Current Source grid (3-column) */}
      {activePurpose === "QUERY" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 relative z-30 animate-fade-in">
          {/* Query About (Program / Context) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Query About (Program / Context)
            </label>
            <SearchableDropdown
              options={salesCalledForOptions}
              selected={selectedProgram}
              onChange={val => handleChange(calledForField, val)}
              placeholder="Which program is this query about?"
              colorClass="orange"
              disabled={!getEditable(calledForField)}
            />
          </div>

          {/* Lead Origin */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Lead Origin
            </label>
            <SearchableDropdown
              options={leadOriginOptionsList}
              selected={currentLeadOriginVal}
              onChange={val => {
                handleChange("leadOrigin", val);
              }}
              placeholder="Select Lead Origin..."
              colorClass="orange"
              disabled={!getEditable("Source")}
            />
          </div>

          {/* Current Source */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider">
              Current Source <span className="text-rose-500 font-bold">*</span>
            </label>
            <SearchableDropdown
              options={currentSourceDropdownOptions}
              selected={currentSourceVal}
              onChange={val => handleChange(sourceField, val)}
              placeholder="Select Current Source..."
              colorClass="amber"
              disabled={!getEditable(sourceField)}
            />
          </div>
        </div>
      )}

      {/* 3. CALL RESULT & OUTCOME (2-COLUMN GRID) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start relative z-10">
        {/* Call Result Dropdown */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            Call Result <span className="text-rose-500 font-bold">*</span>
          </label>
          <SearchableDropdown
            options={callStatusOptionsList}
            selected={activePrimaryResult || ""}
            onChange={val => {
              if (val) handlePrimaryResultChange(val);
            }}
            placeholder="[ Select Call Result... ]"
            colorClass="indigo"
          />
        </div>

        {/* Outcome Selector Column */}
        <div>
          {/* NOTICE IF CALL PURPOSE NOT SELECTED YET */}
          {activePrimaryResult === "Connected" && !activePurpose && (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 text-xs flex items-center gap-2 animate-fade-in">
              <AlertCircle size={14} className="text-slate-500 shrink-0" />
              <span>Please select <strong>Call Purpose</strong> above to choose the connected outcome.</span>
            </div>
          )}

          {/* CONNECTED SALES OUTCOME DROPDOWN */}
          {activePrimaryResult === "Connected" && activePurpose === "SALES" && (
            <div className="space-y-1.5 relative z-20 animate-fade-in">
              <label className="text-[11px] font-extrabold text-slate-600 uppercase tracking-wider flex items-center gap-1">
                Connected Outcome <span className="text-rose-500 font-bold">*</span>
              </label>
              <SearchableDropdown
                options={salesOutcomeOptionsList}
                selected={edited.status || ""}
                onChange={val => {
                  if (!val) return;
                  if (val === "Reg.Done") {
                    const calledForVal = edited[calledForField] || "";
                    const selectedArr = calledForVal.split(",").map(x => x.trim()).filter(Boolean);
                    if (selectedArr.length !== 1 && CALLED_FOR_OPTIONS.length > 1) {
                      setPromptSelection("");
                      setPendingSave(false);
                      setShowCalledForPrompt(true);
                      return;
                    }
                  }
                  if (val === "Previous Program Pending") {
                    const defaultPrevProg = edited.previousProgram || edited[sourceField] || edited.Source || edited.source || edited.original_source || row?.original_source || "";
                    setEdited(prev => ({
                      ...prev,
                      status: val,
                      previousProgram: defaultPrevProg
                    }));
                    return;
                  }
                  handleChange("status", val);
                }}
                placeholder="[ Select outcome... ]"
                colorClass="indigo"
              />

              {/* Group Registration UI Preview (when Reg.Done) */}
              {edited.status === "Reg.Done" && (
                <div className="mt-2.5 p-3 bg-emerald-50/90 border border-emerald-200 rounded-xl space-y-2 animate-fade-in shadow-2xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-extrabold text-emerald-950 text-xs">
                      <Users size={15} className="text-emerald-600 shrink-0" />
                      <span>Group Registration</span>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                      Total: {1 + familyRegistrants.length}
                    </span>
                  </div>

                  {familyRegistrants.length > 0 && (
                    <div className="space-y-1.5">
                      {familyRegistrants.map((member, idx) => (
                        <div key={member.id} className="flex items-center gap-2 bg-white p-1.5 rounded-lg border border-emerald-200">
                          <span className="text-[10px] font-bold text-emerald-700 px-1.5">#{idx + 2}</span>
                          <input
                            type="text"
                            value={member.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFamilyRegistrants((prev) =>
                                prev.map((m) => (m.id === member.id ? { ...m, name: val } : m))
                              );
                            }}
                            placeholder="Member full name..."
                            className="flex-1 text-xs px-2 py-1 rounded border border-slate-200 focus:outline-none focus:border-emerald-500"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setFamilyRegistrants((prev) => prev.filter((m) => m.id !== member.id))
                            }
                            className="text-rose-500 hover:text-rose-700 px-1.5 py-0.5 text-xs font-bold"
                            title="Remove member"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setFamilyRegistrants((prev) => [
                          ...prev,
                          { id: Date.now() + Math.random(), name: "" },
                        ])
                      }
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors shadow-2xs"
                    >
                      <Plus size={12} />
                      <span>Add Member</span>
                    </button>
                    {familyRegistrants.length > 0 && (
                      <span className="text-[10px] font-semibold text-emerald-700">
                        1 primary + {familyRegistrants.length} group member{familyRegistrants.length > 1 ? "s" : ""} will be registered on save
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Previous Program Pending Selector & Indicator Banner */}
              {edited.status === "Previous Program Pending" && (
                <div className="mt-2.5 p-3 bg-purple-50/90 border border-purple-200 rounded-xl space-y-2 animate-fade-in shadow-2xs">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 font-extrabold text-purple-950 text-xs">
                      <Clock size={15} className="text-purple-600 shrink-0" />
                      <span>Previous Program Pending</span>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-purple-100 text-purple-800 border border-purple-200">
                      Stage: Previous Program Pending
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800 leading-tight">
                    Person is being worked on for current program, but a previous program associated with source has not yet been attended/completed.
                  </p>
                  <div className="space-y-1 pt-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-purple-900">
                      <span>Pending Previous Program:</span>
                      {edited.previousProgram && (
                        <button
                          type="button"
                          onClick={() => handleChange("previousProgram", "")}
                          className="text-[10px] text-purple-600 hover:text-purple-800 underline font-semibold cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <SearchableDropdown
                      options={callSourceOptionsList}
                      selected={edited.previousProgram || ""}
                      onChange={val => handleChange("previousProgram", val || "")}
                      placeholder="Select pending program / source..."
                      colorClass="indigo"
                    />
                  </div>
                </div>
              )}

              {/* Registration Status Indicator Banner */}
              {programRegInfo.program && (programRegInfo.exists || edited.status === "Reg.Done") && (
                <div className={`mt-2 p-2.5 rounded-xl border flex items-start gap-2 animate-fade-in shadow-2xs ${
                  programRegInfo.exists 
                    ? "bg-sky-50/90 border-sky-300/80 text-sky-950" 
                    : "bg-emerald-50/90 border-emerald-300/80 text-emerald-950"
                }`}>
                  {programRegInfo.exists ? (
                    <Info size={16} className="text-sky-600 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="text-xs font-extrabold flex items-center gap-1.5">
                      <span>{programRegInfo.exists ? "🔵 Existing Registration" : "🟢 New Registration"}</span>
                      <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                        programRegInfo.exists 
                          ? "bg-sky-200/80 text-sky-900 border-sky-300" 
                          : "bg-emerald-200/80 text-emerald-900 border-emerald-300"
                      }`}>
                        {programRegInfo.program}
                      </span>
                    </div>
                    <div className={`text-[11px] font-medium mt-0.5 leading-tight ${
                      programRegInfo.exists ? "text-sky-800" : "text-emerald-800"
                    }`}>
                      {programRegInfo.exists ? (
                        <>Already registered for <strong>{programRegInfo.program}</strong>. This call will be logged as a call/update against the existing registration. <strong>No new registration record will be created.</strong></>
                      ) : (
                        <>No existing registration for <strong>{programRegInfo.program}</strong>. Saving will create 1 new registration record.</>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CONNECTED QUERY OUTCOME */}
          {activePrimaryResult === "Connected" && activePurpose === "QUERY" && (() => {
            const qVal = String(edited.queryStatus || "").trim();
            const isSolved = qVal === "Query Solved" || qVal === "Solved";
            const cardStyle = isSolved
              ? "bg-emerald-50/80 border-emerald-200/90"
              : "bg-amber-50/80 border-amber-200/90";
            const labelColor = isSolved ? "text-emerald-950" : "text-amber-950";
            const textSubColor = isSolved ? "text-emerald-800" : "text-amber-900";
            const borderDivider = isSolved ? "border-emerald-200/90" : "border-amber-200/90";

            return (
              <div className={`space-y-2.5 animate-fade-in p-3 rounded-xl border transition-colors ${cardStyle}`}>
                <label className={`text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1 ${labelColor}`}>
                  Query Status <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="flex gap-2">
                  {["Query Pending", "Query Solved"].map(qs => {
                    const isMatch = qVal === qs || (qs === "Query Pending" && (qVal === "Pending" || !qVal)) || (qs === "Query Solved" && qVal === "Solved");
                    const label = qs === "Query Pending" ? "⏳ Query Pending" : "✓ Query Solved";
                    return (
                      <button
                        key={qs}
                        type="button"
                        onClick={() => handleChange("queryStatus", qs)}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                          isMatch
                            ? qs === "Query Pending"
                              ? "bg-amber-500 text-white border-amber-500 shadow-2xs"
                              : "bg-emerald-600 text-white border-emerald-600 shadow-2xs font-extrabold"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {/* CONVERT TO SALES ACTION */}
                {showConvertToSales && (
                  <div className={`pt-2 border-t flex items-center justify-between gap-2 ${borderDivider}`}>
                    <span className={`text-[11px] font-medium ${textSubColor}`}>Lead interested in buying/enrolling?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setCallPurpose("SALES");
                        handleChange("pipelineStage", PIPELINE_STAGES.INFO_GIVEN);
                        handleChange("status", "Info Given");
                        handleChange("queryStatus", "Query Solved");
                      }}
                      className="px-3 py-1.5 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white rounded-lg text-xs font-extrabold shadow-2xs transition flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      ✨ Convert to Sales (Stage 3)
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* CONNECTED REMINDER OUTCOME */}
          {activePrimaryResult === "Connected" && activePurpose === "REMINDER" && (() => {
            const rVal = String(edited.status || "Reminder Given").trim();
            const reminderOptions = [
              { key: "Reminder Given", label: "🔔 Reminder Given", color: "bg-sky-600 text-white border-sky-600 shadow-2xs" },
              { key: "Reminder Confirmed", label: "✓ Confirmed / Attending", color: "bg-emerald-600 text-white border-emerald-600 shadow-2xs" },
              { key: "Next Time", label: "📅 Next Time", color: "bg-amber-500 text-white border-amber-500 shadow-2xs" },
              { key: "Not Interested", label: "✕ Not Attending", color: "bg-rose-500 text-white border-rose-500 shadow-2xs" }
            ];

            return (
              <div className="space-y-2 animate-fade-in p-3 rounded-xl border bg-sky-50/80 border-sky-200/90">
                <label className="text-[11px] font-extrabold uppercase tracking-wider flex items-center gap-1 text-sky-950">
                  Reminder Outcome <span className="text-rose-500 font-bold">*</span>
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {reminderOptions.map(opt => {
                    const isSelected = rVal === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => handleChange("status", opt.key)}
                        className={`py-2 px-2.5 rounded-lg text-xs font-bold border transition-all cursor-pointer truncate ${
                          isSelected
                            ? opt.color + " font-extrabold"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}




        </div>
      </div>



      {/* 6. CALL NOTES */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1">
            <MessageSquare size={13} className="text-slate-400" /> Call Notes
            {mergedHistory && mergedHistory.length > 0 && (
              <span className="ml-1 px-1.5 py-0.2 bg-slate-100 text-slate-600 border border-slate-200 rounded text-[10px] font-semibold">
                {mergedHistory.length} past
              </span>
            )}
          </label>
          {onShowEditHistory && (
            <button
              type="button"
              onClick={onShowEditHistory}
              className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 hover:underline flex items-center gap-1 cursor-pointer"
            >
              <History size={12} /> Edit Call Logs
            </button>
          )}
        </div>

        <HistoryTimeline
          mergedHistory={mergedHistory}
          historyList={edited.history}
          onChangeHistory={updated => handleChange("history", updated)}
        />

        <div className="relative">
          <textarea
            value={edited.remark || ""}
            onChange={e => {
              handleChange("remark", e.target.value);
              e.target.style.height = 'inherit';
              e.target.style.height = `${e.target.scrollHeight}px`;
            }}
            ref={el => {
              newNoteRef.current = el;
              if (el) {
                el.style.height = 'inherit';
                el.style.height = `${el.scrollHeight}px`;
              }
            }}
            rows={2}
            className={`w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium resize-none overflow-hidden focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition leading-relaxed text-slate-800 min-h-[65px] ${
              !String(edited.remark || "").trim() ? "pr-12" : ""
            }`}
            placeholder="Add note for today's call..."
          />
          <div className="absolute right-2.5 top-2.5 z-10">
            <VoiceNotesButton
              hidden={Boolean(String(edited.remark || "").trim())}
              onTranscript={(hinglish) => {
                const current = String(edited.remark || "").trim();
                handleChange("remark", current ? `${current} ${hinglish}` : hinglish);
              }}
            />
          </div>
        </div>
      </div>

      {/* 7. ACTION-DRIVEN FOLLOW-UP SCHEDULER */}
      <div ref={followupSectionRef} className="space-y-2 p-2.5 bg-slate-50/70 border border-slate-200/70 rounded-xl">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-600 uppercase tracking-wider">
            <CalendarDays size={14} className={hasActivePendingFollowup ? "text-indigo-600" : isFollowupCompleted ? "text-emerald-600" : "text-slate-400"} />
            <span>Follow-up</span>
          </div>

          {edited.callbackDate && !isRescheduling && !isAddingNext && (
            <button
              type="button"
              onClick={() => {
                handleChange("callbackDate", null);
                handleChange("callbackStatus", null);
                setIsRescheduling(false);
                setIsAddingNext(false);
              }}
              className="text-[11px] font-semibold text-rose-500 hover:text-rose-700 hover:bg-rose-50 px-2 py-0.5 rounded transition cursor-pointer"
              title="Remove follow-up"
            >
              Remove
            </button>
          )}

          {!edited.callbackDate && !isFollowupCompleted && !isFollowupCancelled && !isAddingNext && (
            <button
              type="button"
              onClick={() => {
                setTempDate("");
                setTempTime("");
                setIsAddingNext(true);
              }}
              className="h-7 px-3 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold rounded-lg text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <CalendarDays size={13} className="text-indigo-600" />
              <span>Schedule Follow-up</span>
            </button>
          )}
        </div>

        {/* CASE A: Active Pending Follow-up */}
        {hasActivePendingFollowup && (
          <>
            {/* Mode 1: Rescheduling Mode */}
            {isRescheduling ? (
              <div ref={scheduleFormRef} className="space-y-2.5 p-3 bg-white border border-indigo-200/90 rounded-xl shadow-2xs animate-fade-in">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                      <RotateCw size={14} />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        Reschedule Follow-up
                      </div>
                      <div className="text-[10px] text-slate-500 font-medium">
                        Current: {formatFollowupDate(edited.callbackDate)} {edited.callbackTime ? `· ${formatFollowupTime12h(edited.callbackTime)}` : ""}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsRescheduling(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 px-2 py-1 rounded hover:bg-slate-100 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>

                <div className="pt-2 border-t border-slate-100">
                  <CustomDateTimePicker
                    dateValue={tempDate || edited.callbackDate || ""}
                    timeValue={tempTime || edited.callbackTime || ""}
                    onDateChange={(selectedDate) => {
                      if (!selectedDate) return;
                      saveFollowupSnapshot();
                      handleChange("callbackDate", selectedDate);
                      handleChange("callbackStatus", "rescheduled");
                      if (tempTime || edited.callbackTime) {
                        handleChange("callbackTime", tempTime || edited.callbackTime);
                      }
                      setIsRescheduling(false);
                      toast.success(`Rescheduled to ${formatFollowupDate(selectedDate)}`);
                    }}
                    onTimeChange={(selectedTime) => {
                      setTempTime(selectedTime);
                      handleChange("callbackTime", selectedTime);
                      if (selectedTime) {
                        toast.success(`Follow-up time updated to ${formatFollowupTime12h(selectedTime)}`);
                      }
                    }}
                    dateLabel="Follow-up Date"
                    timeLabel="Follow-up Time (Optional)"
                    themeColor="indigo"
                    autoOpenDate={true}
                  />
                </div>
              </div>
            ) : (
              /* Mode 2: Normal Pending Mode (Compact Row Card) */
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 bg-white border border-slate-200/90 rounded-xl shadow-2xs animate-fade-in">
                {/* Left: Icon, Date, Time & Status */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0">
                    <CalendarDays size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 tracking-tight">
                        {formatFollowupDate(edited.callbackDate)}
                      </span>
                      {edited.callbackTime && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/60">
                          <Clock size={11} className="text-slate-400" />
                          {formatFollowupTime12h(edited.callbackTime)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-50 border border-indigo-100/90 px-2 py-0.5 rounded-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
                        {edited.callbackStatus === "rescheduled" ? "Rescheduled" : "Pending"}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right: Action Buttons */}
                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  {(prevFollowupState || edited.callbackStatus === "rescheduled") && (
                    <button
                      type="button"
                      onClick={handleUndoFollowup}
                      className="h-7 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 font-semibold text-xs rounded-lg transition cursor-pointer flex items-center gap-1"
                      title="Undo previous follow-up action"
                    >
                      <Undo2 size={12} /> Undo
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      saveFollowupSnapshot();
                      handleChange("callbackStatus", "done");
                      setIsRescheduling(false);
                      toast.success("Follow-up marked as completed ✓");
                    }}
                    className="h-7 px-3 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 size={13} /> Complete
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setTempDate(getCallbackDateStr());
                      setTempTime(edited.callbackTime || "");
                      setIsRescheduling(true);
                    }}
                    className="h-7 px-2.5 bg-white hover:bg-indigo-50/50 border border-slate-200 hover:border-indigo-200 text-slate-700 hover:text-indigo-700 font-semibold text-xs rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <RotateCw size={12} /> Reschedule
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      saveFollowupSnapshot();
                      handleChange("callbackStatus", "cancelled");
                      setIsRescheduling(false);
                      toast("Follow-up cancelled");
                    }}
                    className="h-7 px-2.5 bg-rose-50/70 hover:bg-rose-100/80 border border-rose-200/80 text-rose-700 font-semibold text-xs rounded-lg transition cursor-pointer flex items-center gap-1"
                  >
                    <X size={12} /> Cancel
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* CASE B: Completed Follow-up */}
        {isFollowupCompleted && (
          <div className="space-y-2.5 p-2.5 bg-white border border-slate-200/80 rounded-xl shadow-2xs animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 size={15} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900">
                    Completed — {formatFollowupDate(edited.callbackDate) || "Follow-up"}
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium">
                    No active follow-up pending
                  </div>
                </div>
              </div>

              {!isAddingNext && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleUndoFollowup}
                    className="h-7 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 font-semibold text-xs rounded-lg transition cursor-pointer flex items-center gap-1"
                    title="Undo completion and restore follow-up"
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTempDate("");
                      setTempTime("");
                      setIsAddingNext(true);
                    }}
                    className="h-7 px-3 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-xs rounded-lg shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus size={13} /> Schedule Next
                  </button>
                </div>
              )}
            </div>

            {isAddingNext && (
              <div ref={scheduleFormRef} className="pt-2 border-t border-slate-100 space-y-2.5 animate-fade-in">
                <CustomDateTimePicker
                  dateValue={tempDate || ""}
                  timeValue={tempTime || ""}
                  onDateChange={(selectedDate) => {
                    if (!selectedDate) return;
                    saveFollowupSnapshot();
                    handleChange("callbackDate", selectedDate);
                    handleChange("callbackTime", tempTime || "");
                    handleChange("callbackStatus", "pending");
                    setIsAddingNext(false);
                    toast.success(`Next follow-up scheduled for ${formatFollowupDate(selectedDate)}`);
                  }}
                  onTimeChange={(selectedTime) => {
                    setTempTime(selectedTime);
                    if (edited.callbackDate) {
                      handleChange("callbackTime", selectedTime);
                    }
                  }}
                  dateLabel="Follow-up Date"
                  timeLabel="Follow-up Time (Optional)"
                  themeColor="emerald"
                  autoOpenDate={true}
                />
                <div className="flex justify-end items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingNext(false)}
                    className="px-3 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold text-xs rounded-lg transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CASE C: Cancelled Follow-up */}
        {isFollowupCancelled && (
          <div className="space-y-2.5 p-2.5 bg-white border border-slate-200/80 rounded-xl shadow-2xs animate-fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                  <X size={15} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-700">
                    Cancelled — {formatFollowupDate(edited.callbackDate) || "Follow-up"}
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium">
                    Follow-up cancelled
                  </div>
                </div>
              </div>

              {!isAddingNext && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleUndoFollowup}
                    className="h-7 px-2.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 font-semibold text-xs rounded-lg transition cursor-pointer flex items-center gap-1"
                    title="Undo cancellation and restore follow-up"
                  >
                    <Undo2 size={12} /> Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTempDate("");
                      setTempTime("");
                      setIsAddingNext(true);
                    }}
                    className="h-7 px-3 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 font-bold text-xs rounded-lg transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Plus size={13} /> Schedule Next
                  </button>
                </div>
              )}
            </div>

            {isAddingNext && (
              <div ref={scheduleFormRef} className="pt-2 border-t border-slate-100 space-y-2.5 animate-fade-in">
                <CustomDateTimePicker
                  dateValue={tempDate || ""}
                  timeValue={tempTime || ""}
                  onDateChange={(selectedDate) => {
                    if (!selectedDate) return;
                    saveFollowupSnapshot();
                    handleChange("callbackDate", selectedDate);
                    handleChange("callbackTime", tempTime || "");
                    handleChange("callbackStatus", "pending");
                    setIsAddingNext(false);
                    toast.success(`New follow-up set for ${formatFollowupDate(selectedDate)}`);
                  }}
                  onTimeChange={(selectedTime) => {
                    setTempTime(selectedTime);
                    if (edited.callbackDate) {
                      handleChange("callbackTime", selectedTime);
                    }
                  }}
                  dateLabel="Follow-up Date"
                  timeLabel="Follow-up Time (Optional)"
                  themeColor="blue"
                  autoOpenDate={true}
                />
                <div className="flex justify-end items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingNext(false)}
                    className="px-3 py-1 bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold text-xs rounded-lg transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* CASE D: No Follow-up set */}
        {!edited.callbackDate && !isFollowupCompleted && !isFollowupCancelled && (
          <>
            {isAddingNext ? (
              <div ref={scheduleFormRef} className="space-y-3 p-3 bg-white border border-slate-200/90 rounded-xl shadow-2xs animate-fade-in">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                      <CalendarDays size={13} />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Schedule Follow-up</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAddingNext(false)}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-700 px-2 py-0.5 rounded hover:bg-slate-100 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
                <CustomDateTimePicker
                  dateValue={tempDate || ""}
                  timeValue={tempTime || ""}
                  onDateChange={(selectedDate) => {
                    if (!selectedDate) return;
                    saveFollowupSnapshot();
                    handleChange("callbackDate", selectedDate);
                    handleChange("callbackTime", tempTime || "");
                    handleChange("callbackStatus", "pending");
                    setIsAddingNext(false);
                    toast.success(`Follow-up set for ${formatFollowupDate(selectedDate)}`);
                  }}
                  onTimeChange={(selectedTime) => {
                    setTempTime(selectedTime);
                    if (edited.callbackDate) {
                      handleChange("callbackTime", selectedTime);
                    }
                  }}
                  dateLabel="Follow-up Date"
                  timeLabel="Follow-up Time (Optional)"
                  themeColor="indigo"
                  autoOpenDate={true}
                />
              </div>
            ) : (
              <div className="flex items-center gap-2.5 px-3 py-2 bg-white/80 border border-dashed border-slate-200 rounded-lg">
                <div className="w-6 h-6 rounded-md bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                  <CalendarDays size={13} />
                </div>
                <div className="min-w-0">
                  <span className="text-xs font-bold text-slate-700 block leading-tight">No follow-up scheduled</span>
                  <span className="text-[11px] text-slate-500 font-medium block leading-tight">Schedule a follow-up to remember the next contact.</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* 8. CONTEXTUAL REGISTRATION DETAILS (ONLY WHEN CURRENT PROGRAM IS REGISTERED) */}
      {programRegInfo.exists && (
        <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-1.5 text-slate-700 font-bold text-xs">
            <Flame size={15} className="text-amber-500" fill="currentColor" /> {programRegInfo.program || selectedProgram} Registration
          </div>
          <div className="flex gap-2">
            <span className="px-3 py-1.5 rounded-lg font-bold bg-emerald-600 text-white flex items-center gap-1 text-xs">
              <CheckCircle2 size={14} /> Registered
            </span>
            <button
              type="button"
              onClick={() => setShowUndoStatusPrompt(true)}
              className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold rounded-lg text-xs transition cursor-pointer"
            >
              Undo
            </button>
          </div>
        </div>
      )}

      {/* STAGE INFO MODAL */}
      <StageInfoModal
        isOpen={showStageInfoModal}
        onClose={() => setShowStageInfoModal(false)}
      />
    </div>
  );
};

export default CallEntryTab;
