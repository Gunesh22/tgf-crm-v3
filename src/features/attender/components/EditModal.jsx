import React, { useState, useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { toast } from "react-hot-toast";
import { captureAndLogVoiceCorrections } from "../../../lib/voiceCorrectionService";
import {
  Phone, Plus, X, Save, Tag, User, MapPin, MessageSquare,
  Hash, Clock, CheckCircle2, AlertCircle, Trash2,
  PhoneIncoming, PhoneOutgoing, CalendarDays, Loader, Flame,
  ChevronDown, Check, Search, Users, RotateCw, History, Edit3
} from "lucide-react";
import {
  addIncomingCallLog, updateCallLog, createProgram, checkGlobalDuplicate, findMatchingAttenderState, combineContactHistories, isLeadShared, syncGhlTagsForLead,
  getSettingsOptions, subscribeToSettingsOptions
} from "../../../lib/db";
import { searchCRMByPhone } from "../../../lib/ghl";
import { CONTACT_FIELDS } from "../../../lib/fieldSchema";
import { getContactLeadOrigin, getContactSource } from "../../../utils/registrationEngine";
import {
  STATUS_OPTIONS,
  SOURCE_OPTIONS,
  CALLED_FOR_OPTIONS,
  CALL_TYPE_OPTIONS,
  isIgnoredField,
  getFieldWithFallback,
  isKhojiAffirmative,
  isKhojiNegative,
  isKhojiField,
  formatContactName,
  isNotConnectedStatus,
  getSharedAttenders,
  getLocalDateString,
  formatFollowupDate
} from "../utils";

import SearchableDropdown from "./edit-modal/SearchableDropdown";
import DuplicateBanner from "./edit-modal/DuplicateBanner";
import SharedBanner from "./edit-modal/SharedBanner";
import EditHistoryModal from "./edit-modal/EditHistoryModal";
import CallEntryTab from "./edit-modal/CallEntryTab";
import ProfileDetailsTab from "./edit-modal/ProfileDetailsTab";
import CallButton from "./CallButton";
import WhatsAppButton from "./WhatsAppButton";
import { getEffectiveStage, PIPELINE_STAGES, getProgramSpecificStatus, evaluatePipeline } from "../../../utils/pipelineEngine";
import { ScheduleFollowupModal } from "./edit-modal/ScheduleFollowupModal";
import { extractProgramsList, getProgramContext, getProgramRegistrationInfo } from "../utils/programContextHelper";
import { triggerRegistrationConfetti } from "../../../utils/confetti";

const isNonProgStr = (str) => {
  if (!str) return true;
  const l = String(str).trim().toLowerCase();
  return ["incoming", "incoming call", "incoming calls", "incoming-calls", "outgoing", "outgoing call", "outgoing calls", "outgoing-calls", "reminder", "query", "na", "none", "null", "undefined", "general"].includes(l);
};

const extractLeadOriginField = (obj) => {
  if (!obj || typeof obj !== 'object') return undefined;
  if (obj.leadOrigin !== undefined) return obj.leadOrigin !== null ? String(obj.leadOrigin).trim() : "";
  if (obj.original_source !== undefined) return obj.original_source !== null ? String(obj.original_source).trim() : "";
  if (obj.originalSource !== undefined) return obj.originalSource !== null ? String(obj.originalSource).trim() : "";
  if (obj['Lead Origin'] !== undefined) return obj['Lead Origin'] !== null ? String(obj['Lead Origin']).trim() : "";
  if (obj.lead_origin !== undefined) return obj.lead_origin !== null ? String(obj.lead_origin).trim() : "";
  return undefined;
};

const resolveLeadOriginValue = (obj, fallbackObj = null) => {
  const primary = extractLeadOriginField(obj);
  if (primary !== undefined) return primary;
  const fallback = extractLeadOriginField(fallbackObj);
  return fallback !== undefined ? fallback : "";
};

const extractCurrentSourceField = (obj) => {
  if (!obj || typeof obj !== 'object') return undefined;
  if (obj.currentSource !== undefined) return obj.currentSource !== null ? String(obj.currentSource).trim() : "";
  if (obj.source !== undefined) return obj.source !== null ? String(obj.source).trim() : "";
  if (obj.Source !== undefined) return obj.Source !== null ? String(obj.Source).trim() : "";
  if (obj.callSource !== undefined) return obj.callSource !== null ? String(obj.callSource).trim() : "";
  return undefined;
};

const resolveCurrentSourceValue = (obj, fallbackObj = null) => {
  const primary = extractCurrentSourceField(obj);
  if (primary !== undefined) return primary;
  const fallback = extractCurrentSourceField(fallbackObj);
  return fallback !== undefined ? fallback : "";
};

export const EditModal = ({
  row,
  optionsVersion = 0,
  attenderId,
  attenderName = "Unknown",
  isDataEntry = false,
  operatorId = null,
  operatorName = null,
  attenders = [],
  allowAttenderSelection = false,
  programs = [],
  onSave,
  onDelete,
  onClose,
  onRefreshLead,
  isFetchingShared = false,
  freshSharedLead = null
}) => {
  const [localSettingsVer, setLocalSettingsVer] = useState(0);

  useEffect(() => {
    getSettingsOptions().catch(() => {});
    const unsub = subscribeToSettingsOptions(() => {
      setLocalSettingsVer(v => v + 1);
    });
    return () => unsub();
  }, []);

  const [selectedAttenderId, setSelectedAttenderId] = useState(() => (allowAttenderSelection ? (row?._isNew ? "" : (row?.attenderId || "")) : (attenderId || row?.attenderId || "")));
  const [selectedAttenderName, setSelectedAttenderName] = useState(() => (allowAttenderSelection ? (row?._isNew ? "" : (row?.attenderName || "")) : (attenderName || row?.attenderName || "")));

  useEffect(() => {
    if (!allowAttenderSelection) {
      if (attenderId) setSelectedAttenderId(attenderId);
      if (attenderName) setSelectedAttenderName(attenderName);
    }
  }, [attenderId, attenderName, allowAttenderSelection]);

  const activeAttenderId = (!allowAttenderSelection && attenderId) ? attenderId : (selectedAttenderId || (allowAttenderSelection ? "" : (attenderId || row?.attenderId || "")));
  const activeAttenderName = (!allowAttenderSelection && attenderName) ? attenderName : (selectedAttenderName || (allowAttenderSelection ? "" : (attenderName || row?.attenderName || "")));

  const getNormalizedRow = (customBase = null) => {
    const baseLead = customBase || freshSharedLead || row;
    const isSameFreshLead =
      baseLead &&
      baseLead !== row &&
      (baseLead === freshSharedLead ||
        (row?.id && String(baseLead.id || baseLead._id || "") === String(row.id || row._id || "")));
    const normalized = isSameFreshLead ? { ...row, ...baseLead } : { ...baseLead, ...row };
    const mergedRowBaseHistory = combineContactHistories(row?.history, baseLead?.history);
    
    // Profile & Origin fields: whitelist and normalize from base record
    const profileFields = ["Name", "Phone", "Mobile", "Email", "City", "State", "Khoji", "Tags"];
    profileFields.forEach(col => {
      normalized[col] = getFieldWithFallback(baseLead, col, activeAttenderId, activeAttenderName);
    });

    const rootOriginalSource = getContactLeadOrigin(baseLead) || extractLeadOriginField(baseLead) || "";
    normalized.leadOrigin = rootOriginalSource;

    const rootSource = getContactSource(baseLead) || extractCurrentSourceField(normalized) || "";
    normalized.source = rootSource;
    normalized.currentSource = rootSource;

    if (!normalized.Tags && Array.isArray(baseLead.tags) && baseLead.tags.length > 0) {
      normalized.Tags = baseLead.tags.join(", ");
    }

    // Lookup ACTIVE attender's own saved working state
    const attState = findMatchingAttenderState(normalized.attenderStates, activeAttenderId || attenderId, activeAttenderName || attenderName);
    const combinedHistory = combineContactHistories(mergedRowBaseHistory, attState?.history);
    normalized.history = combinedHistory;

    // Call Direction & Call Type must NEVER default to incoming (or outgoing).
    // The attender must explicitly select the call type for each call attempt.
    normalized.callType = "";
    normalized.callDirection = "";

    const rootCallbackDate = attState && attState.callbackDate !== undefined
      ? (attState.callbackDate ? getLocalDateString(attState.callbackDate) : null)
      : (baseLead.callbackDate ? getLocalDateString(baseLead.callbackDate) : (baseLead["Callback Date"] ? getLocalDateString(baseLead["Callback Date"]) : null));
    const rootCallbackTime = attState && attState.callbackTime !== undefined
      ? (attState.callbackTime || "")
      : (baseLead.callbackTime || baseLead["Callback Time"] || baseLead.callback_time || "");
    const rootCallbackStatus = attState && attState.callbackStatus !== undefined
      ? (attState.callbackStatus || (rootCallbackDate ? "pending" : null))
      : (baseLead.callbackStatus || (rootCallbackDate ? "pending" : null));

    // Call-entry fields: restore ACTIVE attender's own saved state if present, else START COMPLETELY EMPTY
    const rawAttStatus = attState?.status || baseLead?.status || "";
    const cleanAttStatus = String(rawAttStatus).toLowerCase() === "pending" ? "" : rawAttStatus;

    const rawRootProg = baseLead?.["Called For"] || baseLead?.calledFor || baseLead?.called_for || "";
    const latestGroupRegHist = [...combinedHistory]
      .reverse()
      .find(h => h && h.status === "Reg.Done" && Array.isArray(h.groupMembers) && h.groupMembers.length > 0);
    if (latestGroupRegHist && (!Array.isArray(normalized.groupMembers) || normalized.groupMembers.length === 0)) {
      normalized.groupMembers = latestGroupRegHist.groupMembers
        .map((gm, idx) => ({ id: `${idx}_${gm?.name || gm}`, name: String(gm?.name || gm || "").trim() }))
        .filter(gm => gm.name);
    }
    const validRootProg = !isNonProgStr(rawRootProg) ? rawRootProg : "";
    const fallbackProgram = validRootProg || (extractProgramsList(baseLead || {})[0]) || "";
    const rawAttProg = attState?.calledFor || attState?.["Called For"] || "";
    const resolvedProgram = (!isNonProgStr(rawAttProg) ? rawAttProg : "") || fallbackProgram;

    if (attState) {
      normalized["Called For"] = resolvedProgram;
      normalized.calledFor = resolvedProgram;
      normalized.Source = attState.source || attState.Source || getContactSource(baseLead, resolvedProgram) || rootSource;
      normalized.source = normalized.Source;
      normalized.previousProgram = attState.previousProgram || baseLead.previousProgram || "";
      normalized.callPurpose = baseLead._isNew ? "" : (attState.callPurpose || "");
    } else {
      normalized["Called For"] = fallbackProgram;
      normalized.calledFor = fallbackProgram;
      normalized.Source = getContactSource(baseLead, fallbackProgram) || rootSource;
      normalized.source = normalized.Source;
      normalized.previousProgram = baseLead.previousProgram || "";
      normalized.callPurpose = baseLead._isNew ? "" : (baseLead.callPurpose || "");
    }

    normalized.status = cleanAttStatus;
    normalized.remark = "";
    normalized.callbackDate = rootCallbackDate;
    normalized.callbackStatus = rootCallbackStatus;
    normalized.callbackTime = rootCallbackTime;

    normalized.callStatus = "";
    normalized.queryStatus = baseLead.queryStatus || "";
    normalized.queryDetails = "";
    normalized.objectionReason = "";

    // Preserve MongoDB pipelineStage from record
    normalized.pipelineStage = normalized.pipelineStage || baseLead.pipelineStage;

    return normalized;
  };

  const [savedRow, setSavedRow] = useState(getNormalizedRow);
  const [edited, setEdited] = useState(getNormalizedRow);
  const [saving, setSaving] = useState(false);
  const [globalDup, setGlobalDup] = useState(null);
  const [isSearchingCRM, setIsSearchingCRM] = useState(false);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [dupPopoverOpen, setDupPopoverOpen] = useState(false);
  const handleDismissRef = useRef(null);
  const isSubmittingRef = useRef(false);
  const [addedFields, setAddedFields] = useState([]);
  const [localPrograms, setLocalPrograms] = useState(programs);
  const [showCalledForPrompt, setShowCalledForPrompt] = useState(false);
  const [promptSelection, setPromptSelection] = useState("");
  const [pendingSave, setPendingSave] = useState(false);
  const [showUndoStatusPrompt, setShowUndoStatusPrompt] = useState(false);
  const [showScheduleFollowupPrompt, setShowScheduleFollowupPrompt] = useState(false);
  const [pendingFollowupSaveData, setPendingFollowupSaveData] = useState(null);
  const [pendingFollowupStage, setPendingFollowupStage] = useState("");
  const [activeTab, setActiveTab] = useState(() => (row._isNew ? "profile" : "call"));
  const [showEditHistory, setShowEditHistory] = useState(false);
  const [validationErrors, setValidationErrors] = useState([]);

  const programsList = useMemo(() => extractProgramsList(edited), [edited]);

  const [activeProgram, setActiveProgram] = useState(() => {
    const baseLead = freshSharedLead || globalDup?.first || row;
    const list = extractProgramsList(baseLead || {});
    return list[0] || "";
  });

  useEffect(() => {
    const baseLead = freshSharedLead || globalDup?.first || row;
    const freshNorm = getNormalizedRow(baseLead);
    freshNorm.rawOriginalCalledFor = baseLead?.["Called For"] || baseLead?.calledFor || baseLead?.called_for || "";
    setSavedRow(freshNorm);
    setEdited(freshNorm);
    setShowCalledForPrompt(false);
    setPromptSelection("");
    setPendingSave(false);
    setValidationErrors([]);

    const list = extractProgramsList(baseLead || {});
    const rawCandidate = freshNorm["Called For"] || freshNorm.calledFor || freshNorm.called_for || list[0] || "";
    const candidateProg = !isNonProgStr(rawCandidate) ? rawCandidate : "";
    const firstProg = candidateProg ? String(candidateProg).split(",")[0].trim() : "";

    if (firstProg) {
      const attId = activeAttenderId || freshNorm.attenderId || baseLead?.attenderId || null;
      freshNorm.calledFor = firstProg;
      freshNorm.status = getProgramSpecificStatus(freshNorm, firstProg, attId);
      const programSource = getContactSource(baseLead, firstProg) || freshNorm.source || getContactSource(baseLead);
      if (programSource) {
        freshNorm.source = programSource;
      }
      const programOrigin = getContactLeadOrigin(baseLead, firstProg) || freshNorm.leadOrigin || getContactLeadOrigin(baseLead);
      if (programOrigin) {
        freshNorm.leadOrigin = programOrigin;
      }
      const isLeadQueryDesk = baseLead?.pipelineStage === "Query Desk" || freshNorm.pipelineStage === "Query Desk" || baseLead?.callPurpose === "QUERY";
      if (isLeadQueryDesk) {
        freshNorm.pipelineStage = "Query Desk";
      } else {
        freshNorm.pipelineStage = getEffectiveStage(freshNorm, firstProg, attId) || getEffectiveStage(baseLead, firstProg) || getEffectiveStage(baseLead) || baseLead?.pipelineStage || PIPELINE_STAGES.NEW_LEAD;
      }
    }

    setSavedRow(freshNorm);
    setEdited(freshNorm);
    setShowCalledForPrompt(false);
    setPromptSelection("");
    setPendingSave(false);
    setValidationErrors([]);
    setActiveProgram(firstProg);
  }, [row, freshSharedLead]);

  const handleSelectProgram = (programName) => {
    if (!programName) return;
    const targetProg = String(programName).split(",")[0].trim();
    setActiveProgram(targetProg);

    const attId = activeAttenderId || edited.attenderId || row?.attenderId || null;
    const targetStatus = getProgramSpecificStatus(savedRow || row || edited, targetProg, attId);
    const targetSource = getContactSource(savedRow || row || edited, targetProg);
    const isLeadQueryDesk = edited.pipelineStage === "Query Desk" || savedRow?.pipelineStage === "Query Desk";
    const targetStage = isLeadQueryDesk
      ? "Query Desk"
      : (getEffectiveStage(savedRow || row || edited, targetProg, attId) || PIPELINE_STAGES.NEW_LEAD);

    setEdited(prev => ({
      ...prev,
      calledFor: targetProg,
      status: targetStatus,
      pipelineStage: targetStage,
      source: targetSource || ""
    }));
  };

  const handleExternalContactUpdate = (updatedContact) => {
    if (!updatedContact) return;
    setSavedRow(prev => ({ ...prev, ...updatedContact }));
    setEdited(prev => ({ ...prev, ...updatedContact }));
    if (typeof onSave === "function") {
      onSave(updatedContact, true);
    }
  };

  useEffect(() => {
    setLocalPrograms(programs);
  }, [programs]);

  const getOtherValuesForField = (fieldKey) => {
    const list = [];
    const seenKeys = new Set();

    const extractVal = (obj, key) => {
      if (!obj) return undefined;
      if (key === "programName") return obj.programName || obj.programId;
      if (obj[key] !== undefined) return obj[key];
      const cleanStr = (s) => String(s).toLowerCase().replace(/[\s_-]/g, "");
      const targetClean = cleanStr(key);
      const found = Object.keys(obj).find(k => cleanStr(k) === targetClean);
      return found ? obj[found] : undefined;
    };

    const addToList = (rawName, val) => {
      if (val === undefined || val === null) return;
      const valStr = String(Array.isArray(val) ? val.join(", ") : val).trim();
      if (!valStr) return;

      const name = rawName === attenderName ? "You" : rawName;
      const uniqueKey = `${name}_${valStr}`.toLowerCase();
      if (!seenKeys.has(uniqueKey)) {
        seenKeys.add(uniqueKey);
        list.push({ name, val: valStr });
      }
    };

    // 1. Gather from current contact's attenderStates
    if (savedRow.attenderStates) {
      Object.keys(savedRow.attenderStates).forEach(attId => {
        const state = savedRow.attenderStates[attId];
        if (state) {
          const name = state.attenderName || (attId === attenderId ? "You" : "Attender");
          const val = extractVal(state, fieldKey);
          addToList(name, val);

          // History logs inside state
          if (Array.isArray(state.history)) {
            state.history.forEach(h => {
              const hVal = extractVal(h, fieldKey);
              const hName = h.attenderName || name;
              addToList(hName, hVal);
            });
          }
        }
      });
    }

    // 2. Gather from current contact's top-level and history
    const topVal = extractVal(savedRow._rawData || savedRow, fieldKey);
    const topName = savedRow.lastEditedBy || savedRow.assignedName || savedRow.attenderName || "Original";
    addToList(topName, topVal);

    const currentHist = Array.isArray(edited.history) ? edited.history : (Array.isArray(savedRow.history) ? savedRow.history : []);
    currentHist.forEach(h => {
      const hVal = extractVal(h, fieldKey);
      const hName = h.attenderName || topName;
      addToList(hName, hVal);
    });

    // 3. Gather from duplicate matches
    if (globalDup && Array.isArray(globalDup.matches)) {
      globalDup.matches.forEach(m => {
        // Top-level value of duplicate
        const mVal = extractVal(m, fieldKey);
        const mName = m.lastEditedBy || m.assignedName || m.attenderName || "Duplicate";
        addToList(mName, mVal);

        // History logs of duplicate
        if (Array.isArray(m.history)) {
          m.history.forEach(h => {
            const hVal = extractVal(h, fieldKey);
            const hName = h.attenderName || mName;
            addToList(hName, hVal);
          });
        }

        // attenderStates of duplicate
        if (m.attenderStates) {
          Object.keys(m.attenderStates).forEach(attId => {
            const state = m.attenderStates[attId];
            if (state) {
              const name = state.attenderName || "Attender";
              const val = extractVal(state, fieldKey);
              addToList(name, val);

              if (Array.isArray(state.history)) {
                state.history.forEach(h => {
                  const hVal = extractVal(h, fieldKey);
                  const hName = h.attenderName || name;
                  addToList(hName, hVal);
                });
              }
            }
          });
        }
      });
    }

    // Filter out currently active input value to keep the badges focused on past history
    const myCurrentVal = String(edited[fieldKey] || "").trim().toLowerCase();
    return list.filter(item => {
      const itemValStr = String(item.val).trim().toLowerCase();
      return itemValStr !== myCurrentVal;
    });
  };

  const getLastEditedBy = () => {
    let latestTime = 0;
    let latestAttender = savedRow.lastEditedBy || savedRow.assignedName || savedRow.attenderName || "";
    
    if (savedRow.updatedAt) {
      const t = savedRow.updatedAt?.toMillis ? savedRow.updatedAt.toMillis() : new Date(savedRow.updatedAt).getTime();
      if (t > latestTime) {
        latestTime = t;
      }
    }

    // Check attenderStates
    if (savedRow.attenderStates) {
      Object.keys(savedRow.attenderStates).forEach(attId => {
        const state = savedRow.attenderStates[attId];
        if (state && state.updatedAt) {
          const t = new Date(state.updatedAt).getTime();
          if (t > latestTime) {
            latestTime = t;
            latestAttender = state.attenderName || "Attender";
          }
        }
      });
    }
    
    if (globalDup && Array.isArray(globalDup.matches)) {
      globalDup.matches.filter(m => m.isAssigned === true || m.assignedTo).forEach(m => {
        if (m.updatedAt) {
          const t = m.updatedAt?.toMillis ? m.updatedAt.toMillis() : new Date(m.updatedAt).getTime();
          if (t > latestTime) {
            latestTime = t;
            latestAttender = m.lastEditedBy || m.assignedName || m.attenderName || "";
          }
        }
      });
    }
    
    return latestAttender;
  };

  const handleCreateProgramTag = async (newTagName) => {
    const cleaned = newTagName.trim();
    if (!cleaned) return;

    // Prevent duplicate creation
    if (localPrograms.some(p => p.name.toLowerCase() === cleaned.toLowerCase())) {
      toast.error("Program/tag already exists!");
      return;
    }

    const toastId = toast.loading(`Creating program/tag "${cleaned}"...`);
    try {
      await createProgram(cleaned);

      const newProg = {
        id: cleaned,
        name: cleaned,
        contactCount: 0,
        createdAt: new Date()
      };

      setLocalPrograms(prev => [newProg, ...prev]);

      // Select it
      handleChange("programId", cleaned);
      handleChange("programName", cleaned);
      handleChange("Sub Program", cleaned);
      handleChange("subProgram", cleaned);

      // Sync to Tags field
      const existingTagsStr = edited.Tags || "";
      const existingTags = existingTagsStr.split(",").map(x => x.trim()).filter(Boolean);
      if (!existingTags.includes(cleaned)) {
        existingTags.push(cleaned);
      }
      handleChange("Tags", existingTags.join(", "));

      toast.success(`Program/tag "${cleaned}" created!`, { id: toastId });
    } catch (err) {
      toast.error(`Failed to create: ${err.message}`, { id: toastId });
    }
  };



  // Debounced duplicate check — only on phone/mobile value change, not every keystroke
  const phoneVal = useMemo(() => {
    return String(edited.Phone || "").trim();
  }, [edited.Phone]);

  const mobileVal = useMemo(() => {
    return String(edited.Mobile || "").trim();
  }, [edited.Mobile]);

  const initialPhone = useMemo(() => {
    return getFieldWithFallback(row, "Phone");
  }, [row]);

  const initialMobile = useMemo(() => {
    return getFieldWithFallback(row, "Mobile");
  }, [row]);

  // Compute fully fetched contact combining row, edited state, and globalDup document
  const effectiveEdited = useMemo(() => {
    if (!globalDup?.first) return edited;
    const dup = globalDup.first;
    return {
      ...dup,
      ...edited,
      pipelineStage: edited.pipelineStage || dup.pipelineStage,
      programRelationships: edited.programRelationships || dup.programRelationships,
      attenderStates: {
        ...(dup.attenderStates || {}),
        ...(edited.attenderStates || {})
      },
      history: combineContactHistories(dup.history, edited.history)
    };
  }, [edited, globalDup]);
  const dupTimerRef = useRef(null);
  const activeToastRef = useRef(null);
  const lastSearchedPhoneRef = useRef("");
  const lastSearchedMobileRef = useRef("");
  const tagSyncTriggeredRef = useRef(false);

  // Tag-only GHL sync on Edit Modal open for existing lead
  useEffect(() => {
    tagSyncTriggeredRef.current = false;
  }, [row?.id, row?._id, row?.Phone, row?.Mobile]);

  useEffect(() => {
    const targetId = row?._isNew ? null : (edited?.contactId || row?.id || row?._id);
    const targetPhone = phoneVal || mobileVal || getFieldWithFallback(row, "Phone") || getFieldWithFallback(row, "Mobile");

    if (!tagSyncTriggeredRef.current && targetPhone) {
      const cleanP = String(targetPhone).replace(/\D/g, "");
      if (cleanP.length >= 10 || targetId) {
        tagSyncTriggeredRef.current = true;
        syncGhlTagsForLead(targetId, targetPhone).then(res => {
          if (res && res.success && res.updated && Array.isArray(res.addedTags) && res.addedTags.length > 0) {
            setEdited(prev => {
              const curTags = prev.Tags ? String(prev.Tags).split(',').map(t => t.trim()).filter(Boolean) : [];
              const merged = Array.from(new Set([...curTags, ...res.addedTags]));
              return {
                ...prev,
                Tags: merged.join(', ')
              };
            });
            if (typeof onRefreshLead === "function") {
              onRefreshLead();
            }
          }
        }).catch(err => {
          console.warn("[GHL Tag Sync Error]", err);
        });
      }
    }
  }, [row, phoneVal, mobileVal, onRefreshLead]);

  useEffect(() => {
    if (dupTimerRef.current) clearTimeout(dupTimerRef.current);

    const cleanPhone = phoneVal.replace(/\D/g, "");
    const cleanMobile = mobileVal.replace(/\D/g, "");

    const isPhoneEmptyOrInitial = !phoneVal || phoneVal === initialPhone || cleanPhone.length < 10;
    const isMobileEmptyOrInitial = !mobileVal || mobileVal === initialMobile || cleanMobile.length < 10;

    if (isPhoneEmptyOrInitial && isMobileEmptyOrInitial) {
      setGlobalDup(null);
      setIsCheckingDuplicate(false);
      if (activeToastRef.current) {
        toast.dismiss(activeToastRef.current);
        activeToastRef.current = null;
      }
      lastSearchedPhoneRef.current = "";
      lastSearchedMobileRef.current = "";
      return;
    }

    const shouldCheckPhone = phoneVal !== initialPhone && cleanPhone.length >= 10 && phoneVal !== lastSearchedPhoneRef.current;
    const shouldCheckMobile = mobileVal !== initialMobile && cleanMobile.length >= 10 && mobileVal !== lastSearchedMobileRef.current;

    if (!shouldCheckPhone && !shouldCheckMobile) {
      return;
    }

    setIsCheckingDuplicate(true);
    if (!activeToastRef.current) {
      activeToastRef.current = toast.loading(`Checking details for ${[phoneVal, mobileVal].filter(Boolean).join(" / ")}...`);
    }

    dupTimerRef.current = setTimeout(async () => {
      try {
        lastSearchedPhoneRef.current = phoneVal;
        lastSearchedMobileRef.current = mobileVal;

        const excludeId = row._isNew ? null : (edited.contactId || row.id);
        const combinedValue = [
          phoneVal !== initialPhone && cleanPhone.length >= 10 ? phoneVal : null,
          mobileVal !== initialMobile && cleanMobile.length >= 10 ? mobileVal : null
        ].filter(Boolean).join(", ");
        const searchVal = phoneVal || mobileVal;
        const alreadyFetched = !!(edited.GHL_ID || row.GHL_ID || edited.ghl_id || row.ghl_id);
        const shouldQueryCRM = (row._isNew || !edited.Name || !String(edited.Name).trim()) && !alreadyFetched;

        // Run MongoDB Dup Check, GHL CRM Search & GHL Tag Sync in PARALLEL!
        const [dupRes, crmRes, tagSyncRes] = await Promise.all([
          checkGlobalDuplicate(combinedValue, excludeId).catch(err => {
            console.warn("[Dup Check Error]", err);
            return null;
          }),
          shouldQueryCRM ? searchCRMByPhone(searchVal).catch(err => {
            console.warn("[GHL Search Error]", err);
            return [];
          }) : Promise.resolve([]),
          searchVal ? syncGhlTagsForLead(excludeId, searchVal).catch(err => {
            console.warn("[GHL Tag Sync Error]", err);
            return null;
          }) : Promise.resolve(null)
        ]);

        if (tagSyncRes && tagSyncRes.success && tagSyncRes.updated && Array.isArray(tagSyncRes.addedTags) && tagSyncRes.addedTags.length > 0) {
          setEdited(prev => {
            const curTags = prev.Tags ? String(prev.Tags).split(',').map(t => t.trim()).filter(Boolean) : [];
            const merged = Array.from(new Set([...curTags, ...tagSyncRes.addedTags]));
            return {
              ...prev,
              Tags: merged.join(', ')
            };
          });
          if (typeof onRefreshLead === "function") {
            onRefreshLead();
          }
        }

        let combinedMatches = [];
        const allTagsSet = new Set();
        if (dupRes) {
          if (Array.isArray(dupRes.matches)) combinedMatches = dupRes.matches;
          if (Array.isArray(dupRes.allTags)) dupRes.allTags.forEach(t => allTagsSet.add(t));
        }

        if (combinedMatches.length > 0) {
          const dup = combinedMatches[0];
          setGlobalDup({
            count: combinedMatches.length,
            allTags: Array.from(allTagsSet).sort(),
            matches: combinedMatches,
            first: dup,
            programName: dup?.programName,
            showWarning: true
          });

          if (activeToastRef.current) {
            toast.success("Duplicate contact found in database!", { id: activeToastRef.current });
            activeToastRef.current = null;
          }

          setEdited(prev => {
            const updated = { ...prev };
            const fieldsToMap = ["Name", "Email", "City", "State", "Khoji"];
            fieldsToMap.forEach(f => {
              const dupVal = getFieldWithFallback(dup, f);
              if (!String(updated[f] || "").trim() && dupVal) updated[f] = dupVal;
            });
            const dupTagsVal = getFieldWithFallback(dup, "tags") || getFieldWithFallback(dup, "Tags");
            if (!String(updated.Tags || "").trim() && dupTagsVal) updated.Tags = dupTagsVal;
            if (!updated.contactId) updated.contactId = dup.contactId || dup.id;
            if (!updated.GHL_ID && dup.GHL_ID) updated.GHL_ID = dup.GHL_ID;

            // Merge stage, relationships, attender states & history from full DB record
            if (!updated.pipelineStage && dup.pipelineStage) updated.pipelineStage = dup.pipelineStage;
            if (!updated.programRelationships && dup.programRelationships) updated.programRelationships = dup.programRelationships;
            if (dup.attenderStates) {
              updated.attenderStates = { ...(dup.attenderStates || {}), ...(updated.attenderStates || {}) };
            }
            if (dup.history) {
              updated.history = combineContactHistories(dup.history, updated.history);
            }
            return updated;
          });
        } else {
          setGlobalDup(null);
          const crmContact = Array.isArray(crmRes) ? crmRes[0] : crmRes;
          if (crmContact) {
            const name = crmContact.contactName || crmContact.name || [crmContact.firstName, crmContact.lastName].filter(Boolean).join(" ") || crmContact.Name || "";
            const email = crmContact.email || crmContact.Email || "";
            const city = crmContact.city || crmContact.location?.city || crmContact.City || "";
            const state = crmContact.state || crmContact.location?.state || crmContact.State || "";
            const source = crmContact.source || crmContact.Source || "";
            const tags = Array.isArray(crmContact.tags) ? crmContact.tags.join(", ") : (crmContact.tags || crmContact.Tags || "");
            const ghlId = crmContact.id || crmContact.GHL_ID || crmContact.ghl_id || "";

            console.log(`%c[CRM AUTOFILL SUCCESS] %cFound contact in GHL CRM:`, "color: #10b981; font-weight: bold", "color: inherit", crmContact);
            setEdited(prev => {
              const updated = { ...prev };
              if (name) updated.Name = name;
              if (email) updated.Email = email;
              if (city) updated.City = city;
              if (state) updated.State = state;
              if (tags) updated.Tags = tags;
              if (ghlId) updated.GHL_ID = ghlId;
              return updated;
            });

            const toastMessage = `Lead "${name || searchVal}" found in CRM! Details auto-filled.`;
            if (activeToastRef.current) {
              toast.success(toastMessage, { id: activeToastRef.current });
              activeToastRef.current = null;
            } else {
              toast.success(toastMessage);
            }
          } else {
            if (activeToastRef.current) {
              toast.dismiss(activeToastRef.current);
              activeToastRef.current = null;
            }
          }
        }
      } catch (err) {
        console.error("[EditModal] Duplicate/CRM check failed:", err);
        setGlobalDup(null);
        if (activeToastRef.current) {
          toast.dismiss(activeToastRef.current);
          activeToastRef.current = null;
        }
      } finally {
        setIsCheckingDuplicate(false);
        setIsSearchingCRM(false);
      }
    }, 200);

    return () => {
      if (dupTimerRef.current) clearTimeout(dupTimerRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneVal, mobileVal, row._isNew, row.id, initialPhone, initialMobile]);

  const dupWarningMessage = useMemo(() => {
    if (!globalDup) return "";
    const attenders = new Set();
    const calledFors = new Set();
    let isAssignedToMe = false;
    let isAssignedToOthers = false;
    let isUnassigned = false;

    globalDup.matches.forEach(m => {
      const docAssigned = m.isAssigned === true || (Array.isArray(m.assignedTo) && m.assignedTo.length > 0);
      if (!docAssigned) {
        isUnassigned = true;
      }

      // Gather Called For values
      const docCalledFor = m["Called For"] || m.calledFor || "";
      if (docCalledFor && docCalledFor !== "Unknown") {
        calledFors.add(docCalledFor);
      }

      if (m.attenderStates) {
        Object.keys(m.attenderStates).forEach(attId => {
          const state = m.attenderStates[attId];
          if (state) {
            if (state.attenderName && state.attenderName !== "Unknown") {
              if (attId === attenderId || state.attenderName === attenderName) {
                isAssignedToMe = true;
              } else {
                attenders.add(state.attenderName);
                isAssignedToOthers = true;
              }
            }
            const stateCalledFor = state["Called For"] || state.calledFor || "";
            if (stateCalledFor && stateCalledFor !== "Unknown") {
              calledFors.add(stateCalledFor);
            }
          }
        });
      }
      
      const topName = m.assignedName || m.attenderName;
      const topId = m.attenderId;
      if (topName && topName !== "Unknown") {
        if (topId === attenderId || topName === attenderName) {
          isAssignedToMe = true;
        } else {
          attenders.add(topName);
          isAssignedToOthers = true;
        }
      }
    });

    const attList = Array.from(attenders).filter(Boolean);
    const cfList = Array.from(calledFors).filter(Boolean);
    const cfStr = cfList.length > 0 ? ` for ${cfList.join(", ")}` : "";

    if (isAssignedToMe && isAssignedToOthers && attList.length > 0) {
      return `Already assigned to you and ${attList.join(", ")}${cfStr}`;
    } else if (isAssignedToMe) {
      return `Already assigned to you${cfStr}`;
    } else if (isAssignedToOthers && attList.length > 0) {
      return `Already assigned to ${attList.join(", ")}${cfStr}`;
    } else if (isUnassigned) {
      return `Already present in database (Unassigned)${cfStr}`;
    } else {
      return `Already present in database${cfStr}`;
    }
  }, [globalDup, attenderId, attenderName]);

  const isPhoneDuplicate = useMemo(() => {
    if (!globalDup || !globalDup.showWarning || !globalDup.first || !phoneVal) return false;
    const rawNorm = phoneVal.replace(/\D/g, "");
    if (!rawNorm) return false;
    const norm = rawNorm.length >= 10 ? rawNorm.slice(-10) : rawNorm;
    const first = globalDup.first;
    return (
      first.normalizedPhone === norm ||
      first.normalizedMobile === norm ||
      (Array.isArray(first.normalizedPhones) && first.normalizedPhones.includes(norm))
    );
  }, [globalDup, phoneVal]);

  const isMobileDuplicate = useMemo(() => {
    if (!globalDup || !globalDup.showWarning || !globalDup.first || !mobileVal) return false;
    const rawNorm = mobileVal.replace(/\D/g, "");
    if (!rawNorm) return false;
    const norm = rawNorm.length >= 10 ? rawNorm.slice(-10) : rawNorm;
    const first = globalDup.first;
    return (
      first.normalizedPhone === norm ||
      first.normalizedMobile === norm ||
      (Array.isArray(first.normalizedPhones) && first.normalizedPhones.includes(norm))
    );
  }, [globalDup, mobileVal]);

  const handleAutofillFromDuplicate = () => {
    if (!globalDup || !globalDup.first) return;
    const dup = globalDup.first;
    setEdited(prev => {
      const updated = { ...prev };
      
      // 1. Autofill standard fields
      const fieldsToMap = ["Name", "Email", "City", "State", "Khoji"];
      fieldsToMap.forEach(f => {
        const dupVal = getFieldWithFallback(dup, f);
        if (dupVal) {
          updated[f] = dupVal;
        }
      });

      // Map Tags specifically — combine without dropping current active program tags
      const currentTagsList = String(updated.Tags || "").split(",").map(t => t.trim()).filter(Boolean);
      const dupTagsVal = getFieldWithFallback(dup, "tags") || getFieldWithFallback(dup, "Tags");
      if (dupTagsVal) {
        const dupTagsList = String(dupTagsVal).split(",").map(t => t.trim()).filter(Boolean);
        const combinedTags = Array.from(new Set([...currentTagsList, ...dupTagsList]));
        updated.Tags = combinedTags.join(", ");
      }

      // Map Called For & Source — ONLY fill if current attender's program/source is empty to preserve active program context!
      const dupCalledFor = getFieldWithFallback(dup, "Called For");
      if (dupCalledFor && !String(updated[calledForField] || updated.calledFor || "").trim()) {
        updated[calledForField] = dupCalledFor;
        updated.calledFor = dupCalledFor;
        updated["Called For"] = dupCalledFor;
      }
      const dupSource = getFieldWithFallback(dup, "Source");
      if (dupSource && !String(updated[sourceField] || updated.Source || "").trim()) {
        updated[sourceField] = dupSource;
        updated.Source = dupSource;
        updated.source = dupSource;
      }

      // Set contactId and GHL_ID
      if (!updated.contactId) {
        updated.contactId = dup.contactId || dup.id;
      }
      if (!updated.GHL_ID && dup.GHL_ID) {
        updated.GHL_ID = dup.GHL_ID;
      }

      // 2. Autofill all other fields (custom / dynamic fields)
      Object.keys(dup).forEach(k => {
        const kl = k.toLowerCase();
        if ([
          "id", "contactid", "ghl_id", "normalizedphone", "normalizedmobile",
          "assignedto", "assignedname", "assignedat", "isassigned", "history",
          "createdat", "updatedat", "lasteditedby", "lasteditedat", "createdtime",
          "attenderid", "attendername", "programid", "programname", "remark", "status",
          "calltype", "querystatus", "objectionreason", "callbackdate", "callbackstatus",
          "ishotlead", "firstcalledat", "lastcalledat", "_isnew", "_rawdata", "_deleted",
          "attenderstates", "tags", "source", "called for", "called_for", "calledfor",
          "callpurpose", "call_purpose", "callstatus", "call_status", "options"
        ].includes(kl)) {
          return;
        }

        const dupVal = dup[k];
        if (dupVal !== undefined && dupVal !== null && String(dupVal).trim() !== "") {
          const existingKey = Object.keys(updated).find(x => x.toLowerCase() === kl);
          if (existingKey) {
            updated[existingKey] = dupVal;
          } else {
            updated[k] = dupVal;
          }
        }
      });

      return updated;
    });
    toast.success("Autofilled contact details from duplicate entry!");
  };

  // Aggregated Call Notes / History from current contact & duplicate contact records
  const mergedHistory = useMemo(() => {
    const list = [];

    // 1. Current contact's history entries (deduped via combineContactHistories)
    const combinedCurrentHist = combineContactHistories(edited.history, savedRow.history);

    combinedCurrentHist.forEach((h, idx) => {
      list.push({
        ...h,
        status: h.status || "",
        remark: h.remark || "",
        calledFor: h.calledFor || h.called_for || h["Called For"] || "",
        source: h.source || h.sourse || h.Source || "",
        callType: h.callType || h.callDirection || "outgoing",
        attenderName: h.attenderName || "Unknown",
        timestamp: h.timestamp || h.date || h.createdAt || "",
        isCurrentDoc: true,
        originalIndex: idx,
        sourceProgram: savedRow.programName || "This Sheet"
      });
    });

    // 1b. Also include the standalone remark saved before history tracking existed
    if (savedRow.remark && String(savedRow.remark).trim()) {
      const remarkStr = String(savedRow.remark).trim();
      const alreadyInHistory = list.some(h => String(h.remark || "").trim() === remarkStr && h.isCurrentDoc);
      if (!alreadyInHistory) {
        list.push({
          status: savedRow.status || "",
          remark: remarkStr,
          calledFor: savedRow["Called For"] || savedRow.calledFor || "",
          source: savedRow.Source || savedRow.source || "",
          callType: savedRow.callType || savedRow.callDirection || "outgoing",
          attenderName: savedRow.attenderName || savedRow.assignedName || "Unknown",
          timestamp: savedRow.updatedAt?.toDate?.()?.toISOString?.() || savedRow.updatedAt || savedRow.createdAt?.toDate?.()?.toISOString?.() || savedRow.createdAt || new Date().toISOString(),
          isCurrentDoc: true,
          originalIndex: -1,
          sourceProgram: savedRow.programName || "This Sheet"
        });
      }
    }

    // 2. Iterate over row.attenderStates to collect history of other sessions
    if (savedRow.attenderStates) {
      const myAttId = String(activeAttenderId || attenderId || "").toLowerCase().trim();
      const myAttName = String(activeAttenderName || attenderName || "").toLowerCase().trim();

      Object.keys(savedRow.attenderStates).forEach(otherAttenderId => {
        const state = savedRow.attenderStates[otherAttenderId];
        if (state) {
          const stateAttId = String(otherAttenderId || state.attenderId || "").toLowerCase().trim();
          const stateAttName = String(state.attenderName || "").toLowerCase().trim();
          
          // Skip active attender because their history entries were already processed in Step 1
          if (myAttId && stateAttId && stateAttId === myAttId) return;
          if (myAttName && stateAttName && stateAttName === myAttName) return;

          const progName = state.programName || "Attender Log";
          // Add history entries
          if (Array.isArray(state.history)) {
            state.history.forEach(h => {
              list.push({
                ...h,
                status: h.status || "",
                remark: h.remark || "",
                calledFor: h.calledFor || h.called_for || h["Called For"] || state["Called For"] || state.calledFor || "",
                source: h.source || h.sourse || h.Source || state.Source || state.source || "",
                callType: h.callType || h.callDirection || state.callType || state.callDirection || "outgoing",
                attenderName: h.attenderName || state.attenderName || "Unknown",
                timestamp: h.timestamp || h.date || h.createdAt || "",
                isCurrentDoc: false,
                sourceProgram: progName
              });
            });
          }
          // Standalone remark for this other attender
          if (state.remark && String(state.remark).trim()) {
            const attRemark = String(state.remark).trim();
            const attNameNorm = String(state.attenderName || "").toLowerCase().trim();
            const alreadyInStateHistory = Array.isArray(state.history) && state.history.some(h => String(h.remark || "").trim() === attRemark);
            const alreadyInList = list.some(h =>
              String(h.remark || "").trim() === attRemark &&
              (!attNameNorm || !h.attenderName || String(h.attenderName).toLowerCase().trim() === attNameNorm)
            );
            if (!alreadyInStateHistory && !alreadyInList) {
              list.push({
                status: state.status || "",
                remark: attRemark,
                calledFor: state["Called For"] || state.calledFor || "",
                source: state.Source || state.source || "",
                callType: state.callType || state.callDirection || "outgoing",
                attenderName: state.attenderName || "Unknown",
                timestamp: state.lastCalledAt || state.updatedAt || state.createdAt || new Date().toISOString(),
                isCurrentDoc: false,
                sourceProgram: progName
              });
            }
          }
        }
      });
    }

    // 3. Fallback: also include duplicate contacts' history if globalDup has matches
    if (globalDup && Array.isArray(globalDup.matches)) {
      globalDup.matches.filter(m => m.id !== row.id).forEach(m => {
        const progName = m.programName || "Duplicate Lead";

        // A) Extract nested history/remarks from m.attenderStates
        if (m.attenderStates) {
          Object.keys(m.attenderStates).forEach(otherId => {
            const state = m.attenderStates[otherId];
            if (state) {
              const attProgName = state.programName || progName;
              if (Array.isArray(state.history)) {
                state.history.forEach(h => {
                  list.push({
                    ...h,
                    status: h.status || "",
                    remark: h.remark || "",
                    calledFor: h.calledFor || h.called_for || h["Called For"] || state["Called For"] || state.calledFor || "",
                    source: h.source || h.sourse || h.Source || state.Source || state.source || "",
                    callType: h.callType || h.callDirection || state.callType || state.callDirection || "outgoing",
                    attenderName: h.attenderName || state.attenderName || "Unknown",
                    timestamp: h.timestamp || h.date || h.createdAt || "",
                    isCurrentDoc: false,
                    sourceProgram: attProgName
                  });
                });
              }
              if (state.remark && String(state.remark).trim()) {
                const attRemark = String(state.remark).trim();
                const attNameNorm = String(state.attenderName || "").toLowerCase().trim();
                const alreadyInStateHistory = Array.isArray(state.history) && state.history.some(h => String(h.remark || "").trim() === attRemark);
                const alreadyInList = list.some(h =>
                  String(h.remark || "").trim() === attRemark &&
                  (!attNameNorm || !h.attenderName || String(h.attenderName).toLowerCase().trim() === attNameNorm)
                );
                if (!alreadyInStateHistory && !alreadyInList) {
                  list.push({
                    status: state.status || "",
                    remark: attRemark,
                    calledFor: state["Called For"] || state.calledFor || "",
                    source: state.Source || state.source || "",
                    callType: state.callType || state.callDirection || "outgoing",
                    attenderName: state.attenderName || "Unknown",
                    timestamp: state.lastCalledAt || state.updatedAt || state.createdAt || new Date().toISOString(),
                    isCurrentDoc: false,
                    sourceProgram: attProgName
                  });
                }
              }
            }
          });
        }

        // B) Extract top-level history/remarks of the duplicate match
        if (Array.isArray(m.history)) {
          m.history.forEach(h => {
            list.push({
              ...h,
              status: h.status || "",
              remark: h.remark || "",
              calledFor: h.calledFor || h.called_for || h["Called For"] || "",
              source: h.source || h.sourse || h.Source || "",
              callType: h.callType || h.callDirection || "outgoing",
              attenderName: h.attenderName || "Unknown",
              timestamp: h.timestamp || h.date || h.createdAt || "",
              isCurrentDoc: false,
              sourceProgram: progName
            });
          });
        }
        // Also include standalone remark from duplicate if not already in history/list
        if (m.remark && String(m.remark).trim()) {
          const dupRemark = String(m.remark).trim();
          const alreadyInDupHistory = Array.isArray(m.history) && m.history.some(h => String(h.remark || "").trim() === dupRemark);
          const alreadyInList = list.some(h => String(h.remark || "").trim() === dupRemark);
          if (!alreadyInDupHistory && !alreadyInList) {
            list.push({
              status: m.status || "",
              remark: dupRemark,
              calledFor: m["Called For"] || m.calledFor || "",
              source: m.Source || m.source || "",
              callType: m.callType || m.callDirection || "outgoing",
              attenderName: m.assignedName || m.attenderName || "Unknown",
              timestamp: m.lastCalledAt || m.updatedAt?.toDate?.()?.toISOString?.() || m.updatedAt || m.createdAt?.toDate?.()?.toISOString?.() || m.createdAt || new Date().toISOString(),
              isCurrentDoc: false,
              sourceProgram: progName
            });
          }
        }
      });
    }

    const getMs = (val) => {
      if (!val) return 0;
      if (val instanceof Date) return val.getTime();
      if (typeof val === "string") return new Date(val).getTime() || 0;
      if (val.toDate && typeof val.toDate === "function") return val.toDate().getTime() || 0;
      if (typeof val === "object" && val.seconds !== undefined) return val.seconds * 1000;
      try {
        const d = new Date(val);
        return isNaN(d.getTime()) ? 0 : d.getTime();
      } catch (e) {
        return 0;
      }
    };

    // Sort chronologically ascending
    list.sort((a, b) => {
      const timeA = getMs(a.timestamp);
      const timeB = getMs(b.timestamp);
      return timeA - timeB;
    });

    // Deduplicate while keeping distinct calls (same callId or same timestamp+status+remark+attender)
    const uniqueList = [];
    const seenCallIds = new Set();
    const clean = s => String(s || "").trim().toLowerCase();

    list.forEach(item => {
      const itemCallId = item.callId ? String(item.callId).trim() : "";
      if (itemCallId) {
        if (seenCallIds.has(itemCallId)) return;
        seenCallIds.add(itemCallId);
        uniqueList.push(item);
        return;
      }

      const itemRemark = clean(item.remark);
      const itemStatus = clean(item.status);
      const itemAtt = clean(item.attenderName);
      const itemMs = getMs(item.timestamp);

      const isDuplicate = uniqueList.some(ex => {
        const exRemark = clean(ex.remark);
        const exStatus = clean(ex.status);
        const exAtt = clean(ex.attenderName);
        const exMs = getMs(ex.timestamp);

        const timeDiff = (itemMs > 0 && exMs > 0) ? Math.abs(itemMs - exMs) : Infinity;

        // Exact same call event (within 15s, same attender, same status & remark)
        if (timeDiff < 15000 && itemStatus === exStatus && itemRemark === exRemark && (!itemAtt || !exAtt || itemAtt === exAtt)) {
          return true;
        }
        // Fallback entry without its own timestamp matching an existing entry with identical status, remark & attender
        if (itemMs === 0 && itemRemark && exRemark && itemStatus === exStatus && itemRemark === exRemark && (!itemAtt || !exAtt || itemAtt === exAtt)) {
          return true;
        }
        return false;
      });

      if (!isDuplicate) {
        uniqueList.push(item);
      }
    });

    console.log(`[EDIT MODAL MERGED HISTORY TRACE] Lead: "${edited.Name || row.id}"`, {
      rawListCount: list.length,
      uniqueCount: uniqueList.length,
      historyEntries: uniqueList.map(h => ({
        status: h.status,
        remark: h.remark,
        attenderName: h.attenderName,
        timestamp: h.timestamp,
        sourceProgram: h.sourceProgram
      }))
    });

    return uniqueList;
  }, [savedRow.history, savedRow.remark, savedRow.status, savedRow.programName, savedRow.attenderName, savedRow.assignedName, savedRow.updatedAt, savedRow.createdAt, savedRow.attenderStates, globalDup, edited.history, attenderId]);

  // Compute call count for the active attender only (do not combine across attenders)
  const myAttenderCallCount = useMemo(() => {
    if (!mergedHistory || !Array.isArray(mergedHistory)) return 0;
    const myId = String(activeAttenderId || attenderId || "").toLowerCase().trim();
    const myName = String(activeAttenderName || attenderName || "").toLowerCase().trim();

    const myCalls = mergedHistory.filter(h => {
      const hAttName = String(h.attenderName || "").toLowerCase().trim();
      const hAttId = String(h.attenderId || "").toLowerCase().trim();
      if (myName && hAttName && hAttName === myName) return true;
      if (myId && hAttId && hAttId === myId) return true;
      if (h.isCurrentDoc && (!hAttName || hAttName === "unknown") && (!hAttId || hAttId === "unknown")) return true;
      return false;
    });

    return myCalls.length > 0 ? myCalls.length : 0;
  }, [mergedHistory, activeAttenderId, attenderId, activeAttenderName, attenderName]);



  // Identity helpers
  const getLogName = () => {
    if (edited.Name && String(edited.Name).trim()) {
      return edited.Name;
    }
    const key = Object.keys(edited).find(k => {
      const kl = k.toLowerCase();
      if (kl === "attendername" || kl === "programname") return false;
      return kl.includes("name") || kl.includes("lead");
    });
    return key ? edited[key] : "";
  };

  const handleChange = (key, val) => {
    setEdited(prev => {
      const next = { ...prev, [key]: val };
      const isCalledFor = key === CONTACT_FIELDS.CALLED_FOR || 
        ["called for", "called_for", "calledfor"].includes(String(key || "").toLowerCase());
      if (isCalledFor) {
        const singleProg = String(val || "").split(",")[0].trim();
        next[CONTACT_FIELDS.CALLED_FOR] = singleProg;
        next.calledFor = singleProg;
        setActiveProgram(singleProg);
        if (singleProg) {
          const attId = activeAttenderId || prev.attenderId || row?.attenderId || null;
          next.pipelineStage = getEffectiveStage(row || prev, singleProg, attId) || PIPELINE_STAGES.NEW_LEAD;
        }
      }
      if (key === CONTACT_FIELDS.SOURCE || key === "source" || key === "currentSource" || key === "Source") {
        next.source = val;
        next.currentSource = val;
        next.Source = val;
      }
      if (key === CONTACT_FIELDS.LEAD_ORIGIN || key === "leadOrigin" || key === "original_source" || key === "originalSource" || key === "Lead Origin") {
        next.leadOrigin = val;
        next.original_source = val;
        next.originalSource = val;
        next["Lead Origin"] = val;
      }
      if (key === "status" && val === "Reg.Done") {
        next.callbackDate = null;
        next.callbackStatus = null;
      }
      return next;
    });
  };

  const handleCallTypeChange = (newCallType) => {
    setEdited(prev => ({
      ...prev,
      callType: newCallType
    }));
  };

  // Canonical field identifiers
  const sourceField = CONTACT_FIELDS.SOURCE;
  const calledForField = CONTACT_FIELDS.CALLED_FOR;

  const isManualEntry = edited.isManualEntry || edited.programId === "incoming-calls" || edited.programId === "outgoing-calls" || edited.programId === "Incoming Calls" || edited.programId === "Outgoing Calls";
  const isIncoming = edited._isNew || (edited.callType || edited.callDirection || "").toLowerCase().startsWith("in") || isManualEntry;

  const getEditable = (field) => {
    if (!field) return true;
    const fLower = String(field).toLowerCase();
    const fClean = fLower.replace(/[\s_-]/g, "");
    if (fClean === "tags") return true;
    if (isIncoming) return true;
    if (addedFields.includes(field)) return true;
    return [
      "source",
      "calledfor",
      "leadorigin",
      "currentsource",
      "khoji",
      "city",
      "state",
      "email",
      "mobile"
    ].includes(fClean) || 
      fLower.includes("asmani") || 
      fLower.includes("aasmani") || 
      fLower.includes("आसमानी") || 
      fLower.includes("shivir");
  };



  const handleSaveAndClose = async (overrideFields = null, isFromHistory = false, skipFollowupPrompt = false) => {
    if (saving) return; // Prevent double save

    let targetEdited = (overrideFields && typeof overrideFields === "object" && !overrideFields.target && !overrideFields.nativeEvent)
      ? { ...edited, ...overrideFields }
      : { ...edited };

    // DB attempt limit for unconnected calls (defaults to 3 from settings)
    const dbAttemptLimit = (() => {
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
    })();

    if (targetEdited.status === "Reg.Done") {
      targetEdited.callbackDate = null;
      targetEdited.callbackStatus = null;
    }

    // Fix for Flaw 3: Clicking "Save" with No Changes (Ghost Calls)
    const isNew = !!row._isNew;

    // We compute the call-attempt changes first
    const oldStatus = String(savedRow.status || "").trim();
    const newStatus = String(targetEdited.status || "").trim();
    const statusChanged = oldStatus !== newStatus;

    const oldPurpose = String(savedRow.callPurpose || "").trim();
    const newPurpose = String(targetEdited.callPurpose || "").trim();
    const purposeChanged = oldPurpose !== newPurpose;

    const oldCallStatus = String(savedRow.callStatus || "").trim();
    const newCallStatus = String(targetEdited.callStatus || "").trim();
    const callStatusChanged = oldCallStatus !== newCallStatus;

    const oldRemark = String(savedRow.remark || "").trim();
    const newRemark = String(targetEdited.remark || "").trim();
    const remarkChanged = oldRemark !== newRemark;
    const newRemarkEntered = newRemark !== "";

    const oldCallType = String(savedRow.callType || "").toLowerCase();
    const newCallType = String(targetEdited.callType || "").toLowerCase();
    const callTypeChanged = oldCallType !== newCallType;

    const oldCallbackDate = getLocalDateString(savedRow.callbackDate);
    const newCallbackDate = getLocalDateString(targetEdited.callbackDate);
    const callbackDateChanged = oldCallbackDate !== newCallbackDate;

    const oldCallbackStatus = String(savedRow.callbackStatus || "").trim();
    const newCallbackStatus = String(targetEdited.callbackStatus || "").trim();
    const callbackStatusChanged = oldCallbackStatus !== newCallbackStatus;

    const oldObjection = String(savedRow.objectionReason || "").trim();
    const newObjection = String(targetEdited.objectionReason || "").trim();
    const objectionReasonChanged = oldObjection !== newObjection;

    const oldQueryStatus = String(savedRow.queryStatus || "").trim();
    const newQueryStatus = String(targetEdited.queryStatus || "").trim();
    const queryStatusChanged = oldQueryStatus !== newQueryStatus;

    const isCallTab = activeTab === "call";
    const isCallAttemptUpdated = isCallTab || statusChanged || purposeChanged || callStatusChanged || remarkChanged || callTypeChanged || callbackDateChanged || callbackStatusChanged || objectionReasonChanged || queryStatusChanged;

    console.log(`[EDIT MODAL SAVE DIAGNOSTIC] Lead: "${getLogName() || row.id}"`, {
      savedRowRemark: savedRow.remark,
      targetEditedRemark: targetEdited.remark,
      oldRemark,
      newRemark,
      remarkChanged,
      oldStatus,
      newStatus,
      statusChanged,
      isCallAttemptUpdated,
      activeAttenderId,
      activeAttenderName,
      attenderId,
      attenderName
    });

    if (!isFromHistory && !isNew) {
      const cleanForCompare = (val) => {
        if (val === undefined || val === null) return "";
        if (val instanceof Date) return val.toISOString().split("T")[0];
        if (typeof val === "object" && val.seconds !== undefined) {
          return new Date(val.seconds * 1000).toISOString().split("T")[0];
        }
        return String(val).trim();
      };
      
      const historyChanged = JSON.stringify(targetEdited.history || []) !== JSON.stringify(savedRow.history || []);
      const phoneChanged = cleanForCompare(targetEdited.Phone) !== cleanForCompare(savedRow.Phone) || cleanForCompare(targetEdited.Mobile) !== cleanForCompare(savedRow.Mobile);

      const hasChanges = historyChanged || phoneChanged || isCallAttemptUpdated || Object.keys(targetEdited).some(key => {
        if (["id", "_callbackDue", "_isNew", "attenderStates", "assignedTo", "assignedName", "assignedAt", "isAssigned", "lastEditedBy", "lastEditedAt", "normalizedPhone", "normalizedMobile", "history", "lastCalledAt", "firstCalledAt"].includes(key)) {
          return false;
        }
        if (key === "remark") {
          return String(targetEdited.remark || "").trim() !== "";
        }
        const val1 = cleanForCompare(savedRow[key]);
        const val2 = cleanForCompare(targetEdited[key]);
        return val1 !== val2;
      });

      const isCallTab = activeTab === "call";

      if (!hasChanges && (!isCallTab || !String(targetEdited.callType || "").trim())) {
        console.log("No changes detected. Closing modal without saving.");
        toast.success("No changes detected.");
        if (onClose) onClose();
        return;
      }
    }

    if (!isFromHistory) {
      const phoneVal = String(targetEdited.Phone || targetEdited.Mobile || targetEdited.phone || targetEdited.mobile || "").trim();
      const rawStatusVal = String(targetEdited.status || "").trim();
      const statusVal = rawStatusVal.toLowerCase() === "pending" ? "" : rawStatusVal;
      const isUnconnected = isNotConnectedStatus(targetEdited.status) || (targetEdited.callStatus && targetEdited.callStatus !== "Connected");
      const khojiVal = String(targetEdited.Khoji || targetEdited.khoji || "").trim();
      const cityVal = String(targetEdited.City || targetEdited.city || "").trim();
      const calledForVal = String(targetEdited[calledForField] || targetEdited["Called For"] || targetEdited.calledFor || "").trim();
      const sourceVal = String(targetEdited[sourceField] || targetEdited.Source || targetEdited.source || targetEdited.currentSource || "").trim();

      if (isUnconnected) {
        if (!targetEdited.City || !String(targetEdited.City).trim()) {
          targetEdited.City = "Unknown";
        }
        if (!targetEdited.Khoji || !String(targetEdited.Khoji).trim()) {
          targetEdited.Khoji = "No";
        }
      }

      const missingFields = [];

      const isQueryMode = String(targetEdited.callPurpose || "").toUpperCase() === "QUERY";
      const isReminderMode = String(targetEdited.callPurpose || "").toUpperCase() === "REMINDER";
      if (isQueryMode) {
        if (!targetEdited.status || targetEdited.status === "Pending") targetEdited.status = "Query";
        if (!targetEdited.queryStatus) targetEdited.queryStatus = "Pending";
      } else if (isReminderMode) {
        if (!targetEdited.status || targetEdited.status === "Pending") targetEdited.status = "Reminder Given";
      } else if (targetEdited.status !== "Query") {
        if (targetEdited.queryStatus === "Pending" && !savedRow?.queryStatus) {
          targetEdited.queryStatus = "";
        }
      }

      if (!phoneVal) missingFields.push("Phone Number");
      if (!isQueryMode && (!statusVal || statusVal.toLowerCase() === "pending")) missingFields.push("Call Status / Outcome");
      if (isQueryMode && !targetEdited.queryStatus) missingFields.push("Query Status (Pending or Solved)");
      if (allowAttenderSelection && !activeAttenderId) missingFields.push("Attender Selection");

      const isCallAttempt = isNew || isCallTab || isCallAttemptUpdated || Boolean(statusVal);
      if (isCallAttempt && !String(targetEdited.callPurpose || "").trim()) {
        missingFields.push("Call Purpose");
      }
      if (isCallAttempt && !String(targetEdited.callType || targetEdited.callDirection || "").trim()) {
        missingFields.push("Call Type (Outgoing or Incoming)");
      }

      if (!isUnconnected) {
        if (!khojiVal) missingFields.push("Khoji Status");
        if (!cityVal) missingFields.push("City");
        if (!calledForVal || calledForVal.toLowerCase() === "general") missingFields.push("Called For");
        if (!sourceVal) missingFields.push("Source");
      }



      if (missingFields.length > 0) {
        setValidationErrors(missingFields);
        toast.error(`Please fill required field(s) before saving: ${missingFields.join(", ")}`, { duration: 5000, position: 'top-center' });
        return;
      }
      setValidationErrors([]);

      // REGISTRATION DONE VALIDATION
      if (targetEdited.status === "Reg.Done" && CALLED_FOR_OPTIONS.length > 1) {
        const calledForVal = targetEdited[calledForField] || "";
        const selectedArr = calledForVal.split(",").map(x => x.trim()).filter(Boolean);
        if (selectedArr.length !== 1) {
          setPromptSelection("");
          setPendingSave(true);
          setShowCalledForPrompt(true);
          return;
        }
      }
      // Auto-close threshold for unconnected calls (configured threshold, defaults to 3)
      const attemptCloseLimit = dbAttemptLimit;
      let effStage = "";
      let isClosingLead = false;

      try {
        const evalRes = evaluatePipeline(savedRow || row || targetEdited, {
          ...targetEdited,
          callPurpose: targetEdited.callPurpose || "SALES",
          callStatus: targetEdited.callStatus,
          status: targetEdited.status,
          purposeOutcome: targetEdited.status,
          calledFor: targetEdited.calledFor || targetEdited["Called For"],
          attenderId: activeAttenderId
        }, { attemptingCallThreshold: attemptCloseLimit });

        effStage = evalRes?.pipelineStage || "";
        if (effStage === "Closed / Invalid" || effStage === "Closed / Lost" || (evalRes?.closedReason && String(evalRes.closedReason).includes("Unanswered"))) {
          isClosingLead = true;
        }
      } catch (e) {
        console.warn("[EvaluatePipeline Error in Followup Check]", e);
      }

      if (!effStage) {
        effStage = targetEdited.pipelineStage || savedRow.pipelineStage || row.pipelineStage || "";
      }

      const normStage = String(effStage).trim().toLowerCase();
      const outcomeLower = String(targetEdited.status || "").trim().toLowerCase();
      const isSalesCall = String(targetEdited.callPurpose || "SALES").trim().toUpperCase() === "SALES";

      // Count prior qualifying unconnected SALES attempts from history
      const historyAttempts = Array.isArray(targetEdited.history || savedRow?.history || row?.history)
        ? (targetEdited.history || savedRow?.history || row?.history).filter(h => {
            const p = String(h?.callPurpose || h?.purpose || "SALES").trim().toUpperCase();
            return p === "SALES" && isNotConnectedStatus(h?.status);
          }).length
        : 0;
      const priorAttempts = Math.max(Number((savedRow || row || targetEdited).attemptCount || 0), historyAttempts);
      const totalAttempts = priorAttempts + (isUnconnected && isSalesCall ? 1 : 0);
      const hasReachedAttemptLimit = isUnconnected && isSalesCall && totalAttempts >= dbAttemptLimit;

      if (hasReachedAttemptLimit) {
        isClosingLead = true;
        effStage = "Closed / Invalid";
      }

      const isClosedState =
        isClosingLead ||
        normStage.includes("closed") ||
        targetEdited.pipelineStage === "Closed / Invalid" ||
        targetEdited.pipelineStage === "Closed / Lost" ||
        outcomeLower === "not interested" ||
        outcomeLower === "not possible" ||
        outcomeLower === "invalid number" ||
        outcomeLower === "invalid no";

      // If lead was erroneously marked Closed / Invalid with fewer than attemptCloseLimit attempts, heal it back to Attempting
      if (targetEdited.pipelineStage === "Closed / Invalid" && !isClosedState && effStage && effStage !== "Closed / Invalid") {
        targetEdited.pipelineStage = effStage;
      }

      // Automatically remove pending follow-ups whenever a lead transitions to or is in a closed state
      if (isClosedState) {
        targetEdited.callbackDate = null;
        targetEdited.callbackStatus = null;
        targetEdited.callbackTime = null;
        if (effStage && isClosingLead) {
          targetEdited.pipelineStage = effStage;
        }
      } else if (!skipFollowupPrompt && !isFromHistory && !targetEdited.callbackDate) {
        const isTargetFollowupStage =
          normStage.includes("attempting") ||
          normStage.includes("info given") ||
          normStage.includes("information given") ||
          normStage.includes("nurture") ||
          normStage.includes("interested") ||
          normStage.includes("future pool");

        const isFollowupOutcome =
          outcomeLower === "info given" ||
          outcomeLower === "interested" ||
          outcomeLower === "next time" ||
          outcomeLower === "callback" ||
          (isNotConnectedStatus(targetEdited.status) && isTargetFollowupStage);

        const isTerminalStatus =
          outcomeLower === "reg.done" ||
          outcomeLower === "already reg.d" ||
          outcomeLower === "shivir done" ||
          outcomeLower === "not interested" ||
          outcomeLower === "invalid number" ||
          (normStage.includes("closed") && isClosingLead);

        if (!isTerminalStatus && (isTargetFollowupStage || isFollowupOutcome)) {
          setPendingFollowupSaveData(targetEdited);
          setPendingFollowupStage(effStage || targetEdited.pipelineStage || "Active Follow-up");
          setShowScheduleFollowupPrompt(true);
          return;
        }
      }
    }

    if (saving || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);

    try {
      const { id, _callbackDue, ...rest } = targetEdited;
      const updates = { ...rest };
      if (updates.Name) {
        updates.Name = formatContactName(updates.Name);
      }
      // Never send attenderStates or internal bookkeeping back to Firestore as a whole object.
      // updateCallLog manages attenderStates internally via dot-notation (merge-safe).
      // Sending it here would overwrite the entire map, erasing other attenders' data.
      delete updates.attenderStates;
      delete updates.assignedTo;
      delete updates.assignedName;
      delete updates.assignedAt;
      delete updates.isAssigned;
      delete updates.lastEditedBy;
      delete updates.lastEditedAt;
      delete updates.normalizedPhone;
      delete updates.normalizedMobile;
      delete updates.attenderId;
      delete updates.attenderName;

      // Detect if history was altered (e.g., deletion or edit) so we keep it even when not a call attempt.
      const historyChanged = JSON.stringify(targetEdited.history || []) !== JSON.stringify(savedRow.history || []);

      // Scope baseHistory ONLY to active attender's history entries
      const activeStateObj = findMatchingAttenderState(savedRow.attenderStates, activeAttenderId, activeAttenderName);
      let rawHistory = Array.isArray(targetEdited.history) 
        ? targetEdited.history 
        : (Array.isArray(activeStateObj?.history) ? activeStateObj.history : []);
      
      let baseHistory = rawHistory.filter(h => {
        if (!h) return false;
        const hName = String(h.attenderName || "").toLowerCase().trim();
        const hId = String(h.attenderId || "").toLowerCase().trim();
        const myName = String(activeAttenderName || "").toLowerCase().trim();
        const myId = String(activeAttenderId || "").toLowerCase().trim();
        if (myId && hId && hId === myId) return true;
        if (myName && hName && hName === myName) return true;
        return !hId && !hName;
      });

      const resolvedLeadOrigin = resolveLeadOriginValue(targetEdited, savedRow);
      const resolvedCurrentSource = resolveCurrentSourceValue(targetEdited, savedRow);
      const resolvedCallType = String(targetEdited.callType || "outgoing").toLowerCase().startsWith("incoming") ? "incoming" : "outgoing";

      updates.leadOrigin = resolvedLeadOrigin;
      updates.source = resolvedCurrentSource;
      updates.currentSource = resolvedCurrentSource;
      if ('Source' in updates) updates.Source = resolvedCurrentSource;
      if ('original_source' in updates) updates.original_source = resolvedLeadOrigin;
      if ('originalSource' in updates) updates.originalSource = resolvedLeadOrigin;
      if ('Lead Origin' in updates) updates['Lead Origin'] = resolvedLeadOrigin;
      updates.attemptingCallThreshold = dbAttemptLimit;

      if (isFromHistory) {
        updates.callbackDate = updates.callbackDate ? getLocalDateString(updates.callbackDate) : null;
        updates.callbackTime = updates.callbackTime ? String(updates.callbackTime).trim() : null;
        updates.callbackStatus = updates.callbackStatus || (updates.callbackDate ? "pending" : null);
        updates.history = targetEdited.history || [];
      } else if (!isNew && !isCallAttemptUpdated && !historyChanged) {
        // Strip all call-specific fields to prevent ghost calls or history additions
        delete updates.status;
        delete updates.remark;
        delete updates.callType;
        delete updates.callbackDate;
        delete updates.callbackTime;
        delete updates.callbackStatus;
        delete updates.objectionReason;
        delete updates.queryStatus;
        delete updates.lastCalledAt;
        delete updates.firstCalledAt;
        delete updates.history;
      } else {
        updates.callbackDate = updates.callbackDate ? getLocalDateString(updates.callbackDate) : null;
        updates.callbackTime = updates.callbackTime ? String(updates.callbackTime).trim() : null;
        updates.callbackStatus = updates.callbackStatus || (updates.callbackDate ? "pending" : null);

        // Track call timestamp — only when a call-attempt actually changes or a new entry is created
        if (isNew || isCallAttemptUpdated) {
          updates.lastCalledAt = new Date().toISOString();
          if (!savedRow.firstCalledAt && !targetEdited.firstCalledAt) {
            updates.firstCalledAt = new Date().toISOString();
          }
        }



        // Scenario 2: Incoming call & Registration on an Outgoing Campaign
        const isIncomingConvertOnOutgoingProgram = 
          oldStatus !== "Reg.Done" &&
          updates.status === "Reg.Done" &&
          String(targetEdited.callType || "outgoing").toLowerCase().startsWith("incoming") &&
          (targetEdited.programId || savedRow.programId) !== "incoming-calls";

        if (isIncomingConvertOnOutgoingProgram) {
          const safeName = activeAttenderName || attenderName || "Unknown";
          const nowStr = new Date().toISOString();

          // 1. The Incoming Call Log (Query)
          const queryHist = {
            status: "Query",
            remark: updates.remark || "Payment query / incoming confirmation",
            attenderName: safeName,
            timestamp: nowStr,
            calledFor: targetEdited.calledFor || targetEdited["Called For"] || "",
            source: resolvedCurrentSource,
            leadOrigin: resolvedLeadOrigin,
            callType: targetEdited.callType || "incoming",
            ...(isDataEntry ? {
              dataEntryOperatorId: operatorId || null,
              dataEntryOperatorName: operatorName || null,
              enteredBy: operatorName || null
            } : {})
          };

          // 2. The Outgoing Conversion Log (Registration)
          const regHist = {
            status: "Reg.Done",
            remark: "Registered",
            attenderName: safeName,
            timestamp: new Date(new Date(nowStr).getTime() + 1000).toISOString(),
            calledFor: targetEdited.calledFor || targetEdited["Called For"] || "",
            source: resolvedCurrentSource,
            leadOrigin: resolvedLeadOrigin,
            callType: "outgoing",
            ...(isDataEntry ? {
              dataEntryOperatorId: operatorId || null,
              dataEntryOperatorName: operatorName || null,
              enteredBy: operatorName || null
            } : {})
          };

          updates.history = [...baseHistory, queryHist, regHist];
          updates.callType = "outgoing"; // Force outgoing conversion at root level
        } else if (isCallAttemptUpdated) {
          const safeName = activeAttenderName || attenderName || "Unknown";
          const nowStr = new Date().toISOString();

          const oldCalledForVal = String(savedRow.calledFor || savedRow["Called For"] || "").trim().toLowerCase();
          const newCalledForVal = String(targetEdited.calledFor || targetEdited["Called For"] || "").trim().toLowerCase();
          const calledForChanged = oldCalledForVal !== newCalledForVal;

          const isNewConversionEvent = (oldStatus !== "Reg.Done" && targetEdited.status === "Reg.Done") ||
            (oldStatus === "Reg.Done" && targetEdited.status === "Reg.Done" && calledForChanged && newCalledForVal !== "");

          let histStatus = updates.status || targetEdited.status || "";
          if (!histStatus) {
            histStatus = "Call Log Added";
          }

          updates.callType = resolvedCallType;
          updates.callDirection = resolvedCallType;

          const newHist = {
            status: histStatus,
            remark: updates.remark || "",
            attenderName: safeName,
            timestamp: nowStr,
            calledFor: targetEdited.calledFor || targetEdited["Called For"] || "",
            leadOrigin: resolvedLeadOrigin,
            source: resolvedCurrentSource,
            callType: resolvedCallType,
            callDirection: resolvedCallType,
            ...(histStatus === "Reg.Done" && Array.isArray(targetEdited.groupMembers) && targetEdited.groupMembers.length > 0 ? {
              groupMembers: targetEdited.groupMembers.map(m => ({ name: String(m?.name || "").trim() })).filter(m => m.name),
            } : {}),
            ...(isDataEntry ? {
              dataEntryOperatorId: operatorId || null,
              dataEntryOperatorName: operatorName || null,
              enteredBy: operatorName || null
            } : {})
          };

          // Fix for Flaw 2: 15-second session collapsing for status-only edits by same attender
          let collapsed = false;
          const hasNewRemark = Boolean(String(newHist.remark || "").trim());
          if (!hasNewRemark && baseHistory.length > 0) {
            const lastEntryIndex = baseHistory.length - 1;
            const lastEntry = baseHistory[lastEntryIndex];
            
            const isSameAttender = String(lastEntry.attenderName || "").toLowerCase().trim() === safeName.toLowerCase().trim();
            
            if (isSameAttender && lastEntry.timestamp) {
              const lastTime = new Date(lastEntry.timestamp).getTime();
              const currTime = new Date(nowStr).getTime();
              const diffSeconds = (currTime - lastTime) / 1000;
              
              if (diffSeconds < 15) {
                const mergedEntry = {
                  ...lastEntry,
                  status: newHist.status,
                  remark: newHist.remark || lastEntry.remark,
                  calledFor: newHist.calledFor,
                  leadOrigin: newHist.leadOrigin,
                  source: newHist.source,
                  callType: newHist.callType,
                  callDirection: newHist.callDirection,
                  timestamp: nowStr
                };
                
                const updatedHistory = [...baseHistory];
                updatedHistory[lastEntryIndex] = mergedEntry;
                updates.history = updatedHistory;
                collapsed = true;
              }
            }
          }

          if (!collapsed) {
            updates.history = [...baseHistory, newHist];
          }
        } else {
          // Persist the corrected/updated baseHistory even if no new call attempt log was added
          updates.history = baseHistory;
        }

        // Ensure updates.remark is wiped/deleted if no new remark was entered and we're not saving a new call attempt
        if (!newRemarkEntered && !isCallAttemptUpdated) {
          delete updates.remark;
        }
      }

      // Clean undefined values out of updates because Firebase/DB will crash if any field is undefined.
      Object.keys(updates).forEach(key => {
        if (updates[key] === undefined) {
          delete updates[key];
        }
      });

      // Normalize Group Registration members: send cleaned array (including [] if members were removed) when status === "Reg.Done"
      if ((updates.status === "Reg.Done" || targetEdited.status === "Reg.Done") && Array.isArray(targetEdited.groupMembers)) {
        const cleanMembers = targetEdited.groupMembers
          .map(m => ({ name: String(m?.name || "").trim() }))
          .filter(m => m.name.length > 0);
        if (cleanMembers.length > 0) {
          updates.status = "Reg.Done";
        }
        updates.groupMembers = cleanMembers;
      } else {
        delete updates.groupMembers;
      }

      // Ensure any newly added fields are marked as mapped so they show up in the table/attender view
      if (addedFields.length > 0) {
        const currentMapped = Array.isArray(updates._mappedFields) ? [...updates._mappedFields] : [];
        addedFields.forEach(f => {
          if (!currentMapped.includes(f)) {
            currentMapped.push(f);
          }
        });
        updates._mappedFields = currentMapped;
      }

      const targetDocId = targetEdited.contactId || targetEdited.id || id || `temp_${Date.now()}`;
      const isNewWithoutDoc = row._isNew && !targetEdited.contactId && !targetEdited.id;

      // Merge updated history into attenderStates for local memory state so subsequent modal opens read the updated logs
      const currentAttStates = { ...(targetEdited.attenderStates || savedRow.attenderStates || {}) };
      if (activeAttenderId) {
        const prevAttState = currentAttStates[activeAttenderId] || {};
        const savedCallType = String(targetEdited.callType || prevAttState.callType || "outgoing").toLowerCase().startsWith("incoming") ? "incoming" : "outgoing";
        currentAttStates[activeAttenderId] = {
          ...prevAttState,
          attenderId: activeAttenderId,
          attenderName: activeAttenderName || prevAttState.attenderName || "Unknown",
          callType: savedCallType,
          callDirection: savedCallType,
          calledFor: targetEdited.calledFor || targetEdited["Called For"] || prevAttState.calledFor || "",
          leadOrigin: resolvedLeadOrigin,
          source: resolvedCurrentSource,
          previousProgram: targetEdited.previousProgram || prevAttState.previousProgram || "",
          status: updates.status || prevAttState.status,
          remark: updates.remark !== undefined ? updates.remark : prevAttState.remark,
          callbackDate: updates.callbackDate !== undefined ? updates.callbackDate : (prevAttState.callbackDate || null),
          callbackTime: updates.callbackTime !== undefined ? updates.callbackTime : (prevAttState.callbackTime || null),
          callbackStatus: updates.callbackStatus !== undefined ? updates.callbackStatus : (prevAttState.callbackStatus || null),
          history: updates.history || prevAttState.history || [],
          updatedAt: new Date().toISOString()
        };
      }

      let finalAuthoritativePayload = null;
      let savedDocId = targetDocId;

      if (isNewWithoutDoc) {
        delete updates._isNew;
        const res = await addIncomingCallLog(
          activeAttenderId, activeAttenderName, updates, targetEdited.programId, targetEdited.programName
        );
        const resId = (res && typeof res === 'object') ? (res.contactId || res.id) : res;
        console.log("[SAVE SUCCESS] addIncomingCallLog docId:", resId);
        savedDocId = resId;

        if (res && res.updatedContact) {
          finalAuthoritativePayload = {
            ...res.updatedContact,
            id: res.updatedContact.id || res.updatedContact._id || resId,
            _id: res.updatedContact._id || res.updatedContact.id || resId
          };
        } else {
          finalAuthoritativePayload = {
            ...targetEdited,
            ...updates,
            id: resId,
            _id: resId,
            attenderStates: currentAttStates
          };
        }
      } else {
        const existingContext = globalDup?.first
          ? { ...globalDup.first, ...row, ...targetEdited }
          : { ...row, ...targetEdited };
        const res = await updateCallLog(targetDocId, updates, activeAttenderId, activeAttenderName, existingContext);

        if (res?.updatedContact) {
          finalAuthoritativePayload = {
            ...res.updatedContact,
            id: res.updatedContact.id || res.updatedContact._id || targetDocId,
            _id: res.updatedContact._id || res.updatedContact.id || targetDocId
          };
        } else {
          const mergedDocHistory = combineContactHistories(savedRow.history, updates.history);
          const progKey = String(updates.calledFor || targetEdited.calledFor || updates["Called For"] || targetEdited["Called For"] || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
          const currentProgStates = { ...(targetEdited.programStates || {}) };
          if (activeAttenderId && progKey) {
            currentProgStates[activeAttenderId] = currentProgStates[activeAttenderId] || {};
            currentProgStates[activeAttenderId][progKey] = {
              attenderId: activeAttenderId,
              attenderName: activeAttenderName || "",
              programKey: progKey,
              program: updates.calledFor || targetEdited.calledFor || updates["Called For"] || targetEdited["Called For"] || "",
              pipelineStage: res?.pipelineStage || targetEdited.pipelineStage,
              status: updates.status || targetEdited.status || "",
              remark: updates.remark || targetEdited.remark || "",
              callbackDate: updates.callbackDate || targetEdited.callbackDate || null,
              leadOrigin: resolvedLeadOrigin,
              source: resolvedCurrentSource,
              updatedAt: new Date().toISOString()
            };
          }
          finalAuthoritativePayload = {
            ...targetEdited,
            ...updates,
            id: targetDocId,
            pipelineStage: res?.pipelineStage || targetEdited.pipelineStage,
            attemptCount: res?.attemptCount ?? targetEdited.attemptCount,
            attenderStates: currentAttStates,
            programStates: currentProgStates,
            history: mergedDocHistory.length > 0 ? mergedDocHistory : (updates.history || targetEdited.history || [])
          };
        }
      }

      // 1. UPDATE PARENT STATE AUTHORITATIVELY
      if (onSave) onSave(finalAuthoritativePayload, false);
      captureAndLogVoiceCorrections(
        updates?.remark || finalAuthoritativePayload?.remark || "",
        activeAttenderName || ""
      );

      // 2. VISUAL SUCCESS FEEDBACK & CLOSE MODAL
      const isWon = updates?.status === "Reg.Done" || 
                    targetEdited?.status === "Reg.Done" || 
                    finalAuthoritativePayload?.status === "Reg.Done" ||
                    finalAuthoritativePayload?.pipelineStage === "Registered / Won";
      if (isWon) {
        triggerRegistrationConfetti(targetEdited?.Name || finalAuthoritativePayload?.Name || savedRow?.Name || edited?.Name || "");
      } else {
        toast.success("Saved ✓", { duration: 2500, position: 'top-center' });
      }
      if (onClose) onClose();

    } catch (err) {
      console.error("❌ CRITICAL SAVE ERROR:", err.message || err);
      toast.error("Save Error: " + (err.message || "Failed to save call log"));
    } finally {
      setSaving(false);
      isSubmittingRef.current = false;
    }
  };

  const handleDismiss = () => {
    if (saving) return;
    if (onClose) onClose();
  };
  handleDismissRef.current = handleDismiss;

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        handleDismissRef.current?.();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleSaveAndClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleSaveAndClose]);

  const handleDelete = async () => {
    if (!window.confirm("Remove this entry?")) return;
    onDelete(row.id);
    onClose();
  };

  const getCallbackDateStr = () => {
    return getLocalDateString(edited.callbackDate);
  };

  const getPromptOptions = () => {
    const calledForVal = edited[calledForField] || "";
    const selectedArr = calledForVal.split(",").map(x => x.trim()).filter(Boolean);
    if (selectedArr.length === 0) {
      return [...CALLED_FOR_OPTIONS];
    }
    return selectedArr;
  };

  const modalScrollRef = useRef(null);
  useEffect(() => {
    if (modalScrollRef.current) modalScrollRef.current.scrollTop = 0;
  }, [row?.id]);

  const isIncomingCall = String(edited.callType || "").toLowerCase().startsWith("incoming");
  const isOutgoingCall = String(edited.callType || "").toLowerCase().startsWith("outgoing");
  
  const callTheme = isIncomingCall 
    ? {
        primary: "emerald",
        tabClass: "border-emerald-500 text-emerald-700 font-extrabold scale-105",
        tabLine: "bg-emerald-500",
        iconClass: "text-emerald-500",
        panelClass: "bg-emerald-50/20 border-emerald-100/50 shadow-emerald-500/5",
        callTypeBtnSelected: "bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/20 scale-105 font-bold",
        callTypeBtnUnselected: "bg-white text-emerald-600 border-emerald-100 hover:bg-emerald-50/50"
      }
    : {
        primary: "indigo",
        tabClass: "border-indigo-500 text-indigo-700 font-extrabold scale-105",
        tabLine: "bg-indigo-500",
        iconClass: "text-indigo-500",
        panelClass: "bg-indigo-50/20 border-indigo-100/50 shadow-indigo-500/5",
        callTypeBtnSelected: "bg-slate-800 text-white border-slate-800 shadow-md scale-105 font-bold",
        callTypeBtnUnselected: "bg-gray-50 text-gray-600 border-gray-100 hover:bg-gray-200"
      };

  const cbSt = String(edited.callbackStatus || "").trim().toLowerCase();
  const isCbDone = cbSt === "done" || cbSt === "completed" || cbSt === "cancelled";
  const isDueHeader = edited._callbackDue && !isCbDone;

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in" onClick={handleDismiss}>
      <div
        className="bg-white rounded-2xl w-full max-w-4xl h-[88vh] max-h-[88vh] flex flex-col overflow-hidden shadow-2xl border-0 animate-modal-in"
        onClick={e => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className={`relative z-[60] px-5 py-3.5 flex items-center justify-between rounded-t-2xl shrink-0 ${isDueHeader ? "bg-rose-800 text-white shadow-xs" : isIncomingCall ? "bg-emerald-800 text-white shadow-xs" : "bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white shadow-md border-b border-blue-700/40"}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-white/10 border border-white/20 rounded-lg flex items-center justify-center text-white shrink-0">
              {isIncomingCall ? <PhoneIncoming size={18} /> : (isOutgoingCall ? <PhoneOutgoing size={18} /> : <Phone size={18} />)}
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h3 className="text-white font-bold text-lg leading-none">{getLogName() || "Unknown Lead"}</h3>
                <CallButton phone={edited.Phone || edited.Mobile} variant="header" />
                <WhatsAppButton
                  phone={edited.Phone || edited.Mobile}
                  name={getLogName()}
                  program={
                    edited.calledFor ||
                    edited["Called For"] ||
                    edited.program ||
                    row?.calledFor ||
                    row?.["Called For"] ||
                    ""
                  }
                  city={edited.City || edited.city || row?.City || row?.city || ""}
                  attenderName={activeAttenderName || attenderName || ""}
                  variant="header"
                  attenderId={activeAttenderId}
                />
              </div>
              <div className="flex items-center gap-2.5 mt-1">
                {edited.createdAt && (
                  <span className="text-[10px] font-semibold text-white/60 uppercase tracking-wider">
                    Assigned: {(edited.createdAt?.toDate ? edited.createdAt.toDate() : new Date(edited.createdAt)).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
                  </span>
                )}
                {edited.lastCalledAt && (
                  <span className="text-[10px] font-semibold text-white/60 uppercase tracking-wider">
                    Last called: {new Date(edited.lastCalledAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                {(myAttenderCallCount > 0 || (mergedHistory && mergedHistory.length > 0)) && (
                  <span className="text-[10px] font-semibold bg-white/15 px-2 py-0.5 rounded-md text-white/90" title="Calls logged by active attender">
                    {myAttenderCallCount > 0 ? myAttenderCallCount : mergedHistory.length} call{(myAttenderCallCount > 0 ? myAttenderCallCount : mergedHistory.length) > 1 ? "s" : ""}
                  </span>
                )}

                {getLastEditedBy() && (
                  <span className="text-[10px] font-semibold text-white/70 uppercase tracking-wider">
                    By: {getLastEditedBy()}
                  </span>
                )}

                {(isCheckingDuplicate || isSearchingCRM || isFetchingShared) && (
                  <span className="text-[10px] font-bold bg-amber-500 px-2 py-0.5 rounded-md text-white animate-pulse flex items-center gap-1 shrink-0 shadow-2xs">
                    <Loader size={11} className="animate-spin text-white" />
                    {isFetchingShared ? "SYNCING..." : isCheckingDuplicate ? "CHECKING DUPES..." : "SEARCHING CRM..."}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleChange("isHotLead", !edited.isHotLead)}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 active:scale-[0.98] cursor-pointer ${edited.isHotLead ? "bg-amber-500 text-white shadow-2xs" : "bg-white/10 text-white/80 hover:bg-white/20"}`}
            >
              <Flame size={13} className={edited.isHotLead ? "animate-pulse" : ""} /> {edited.isHotLead ? "HOT LEAD" : "Mark Hot"}
            </button>
            <button
              type="button"
              onClick={() => {
                if (typeof onRefreshLead === "function") {
                  onRefreshLead(edited || row);
                }
              }}
              disabled={isFetchingShared}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/10 hover:bg-white/20 active:scale-[0.98] rounded-lg text-white text-xs font-medium transition-all duration-150 border border-white/20 shadow-2xs cursor-pointer disabled:opacity-50"
              title="Force fetch fresh lead directly from database"
            >
              <RotateCw size={12} className={isFetchingShared ? "animate-spin text-amber-300" : ""} />
              <span>{isFetchingShared ? "Syncing..." : "Sync"}</span>
            </button>
            <button onClick={handleDismiss} className="w-8 h-8 bg-white/10 rounded-lg flex items-center justify-center text-white hover:bg-white/20 active:scale-[0.98] transition-all duration-150 cursor-pointer" title="Discard changes & close">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Attender Selector for Data Entry Operator or Admin */}
        {(allowAttenderSelection || attenders.length > 0) && (
          <div className="px-6 py-1.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-1.5">
              <User size={13} className="text-slate-500" />
              <span className="text-[11px] font-semibold text-slate-700">
                {isDataEntry ? "Entering on behalf of Attender:" : "Logged on Behalf of Attender:"} <span className="text-rose-500 font-bold">*</span>
              </span>
            </div>
            <div className="min-w-[220px]">
              <SearchableDropdown
                options={attenders.map(a => ({
                  value: a.id || a.value,
                  label: a.name || a.label
                }))}
                selected={activeAttenderId}
                onChange={(val) => {
                  setSelectedAttenderId(val);
                  const match = attenders.find(a => String(a.id || a.value) === String(val));
                  if (match) {
                    setSelectedAttenderName(match.name || match.label || "Attender");
                  }
                }}
                placeholder="-- Search & Select Attender --"
                colorClass="indigo"
              />
            </div>
          </div>
        )}

        {/* Tab Switcher (Fixed below header) */}
        <div className="px-6 pt-3 bg-white border-b border-gray-150 flex items-center justify-between shrink-0 z-10">
          <div className="flex gap-6">
            <button
              type="button"
              onClick={() => setActiveTab("call")}
              className={`pb-2.5 text-xs font-black tracking-wider uppercase flex items-center gap-2 border-b-2 transition-all relative ${
                activeTab === "call"
                  ? callTheme.tabClass
                  : "border-transparent text-gray-400 hover:text-gray-600 hover:border-gray-200"
              }`}
            >
              <Phone size={13} className={activeTab === "call" ? callTheme.iconClass : "text-gray-400"} />
              Record Call Entry
              {activeTab === "call" && (
                <span className={`absolute bottom-[-2px] left-0 right-0 h-0.5 rounded-full ${callTheme.tabLine} animate-pulse`} />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("profile")}
              className={`pb-2.5 text-xs font-black tracking-wider uppercase flex items-center gap-2 border-b-2 transition-all relative ${
                activeTab === "profile"
                  ? callTheme.tabClass
                  : "border-transparent text-gray-400 hover:text-gray-600 hover:border-gray-200"
              }`}
            >
              <User size={13} className={activeTab === "profile" ? callTheme.iconClass : "text-gray-400"} />
              Edit Profile Details
              {(isCheckingDuplicate || isSearchingCRM) && (
                <Loader size={12} className="animate-spin text-indigo-500 shrink-0" />
              )}
              {globalDup && globalDup.showWarning && (
                <AlertCircle size={14} className="text-amber-500 shrink-0 animate-bounce" title={dupWarningMessage} />
              )}
              {activeTab === "profile" && (
                <span className={`absolute bottom-[-2px] left-0 right-0 h-0.5 rounded-full ${callTheme.tabLine} animate-pulse`} />
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowEditHistory(true)}
            className="pb-2.5 text-xs font-black tracking-wider uppercase flex items-center gap-1.5 border-b-2 border-transparent text-indigo-600 hover:text-indigo-800 transition-all cursor-pointer"
            title="Edit past call logs history"
          >
            <History size={13} className="text-indigo-600" />
            Edit Call Log
          </button>
        </div>

        <div ref={modalScrollRef} className="overflow-y-auto flex-1 p-6 md:p-7 space-y-6 pb-8">

          {/* Shared Lead Banner */}
          <SharedBanner
            edited={edited}
            row={row}
            globalDup={globalDup}
            freshSharedLead={freshSharedLead}
            currentAttenderId={activeAttenderId}
            currentAttenderName={activeAttenderName}
            onRefreshLead={onRefreshLead}
            isFetchingShared={isFetchingShared}
          />

          {/* Duplicate Banner */}
          <DuplicateBanner
            globalDup={globalDup}
            dupWarningMessage={dupWarningMessage}
            onAutofill={handleAutofillFromDuplicate}
            isShared={(getSharedAttenders(freshSharedLead || globalDup?.first || row || edited).filter(n => n && n.toLowerCase().trim() !== (activeAttenderName || "").toLowerCase().trim()).length > 0)}
          />

          {activeTab === "call" ? (
            <CallEntryTab
              optionsVersion={(optionsVersion || 0) + localSettingsVer}
              edited={edited}
              row={row}
              callTheme={callTheme}
              calledForField={calledForField}
              sourceField={sourceField}
              getEditable={getEditable}
              handleChange={handleChange}
              handleCallTypeChange={handleCallTypeChange}
              getOtherValuesForField={getOtherValuesForField}
              mergedHistory={mergedHistory}
              setShowCalledForPrompt={setShowCalledForPrompt}
              setPromptSelection={setPromptSelection}
              setPendingSave={setPendingSave}
              setShowUndoStatusPrompt={setShowUndoStatusPrompt}
              setEdited={setEdited}
              getCallbackDateStr={getCallbackDateStr}
              onShowEditHistory={() => setShowEditHistory(true)}
              activeAttenderId={selectedAttenderId || attenderId}
              activeAttenderName={selectedAttenderName || attenderName}
              isAdmin={allowAttenderSelection}
              onRefreshLead={onRefreshLead}
              onContactUpdated={handleExternalContactUpdate}
              programsList={programsList}
              activeProgram={activeProgram}
              onSelectProgram={handleSelectProgram}
            />
          ) : (
            <ProfileDetailsTab
              edited={edited}
              handleChange={handleChange}
              getEditable={getEditable}
              isCheckingDuplicate={isCheckingDuplicate}
              isSearchingCRM={isSearchingCRM}
            />
          )}
        </div>

        {validationErrors.length > 0 && (
          <div className="px-6 py-3 bg-rose-50 border-t border-rose-200 flex items-center justify-between gap-3 text-xs text-rose-800 shrink-0 animate-fade-in">
            <div className="flex items-center gap-2 font-bold min-w-0">
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
              <span className="shrink-0 font-extrabold text-rose-900">Missing Required Fields:</span>
              <div className="flex flex-wrap gap-1.5 min-w-0">
                {validationErrors.map((err, i) => (
                  <span key={i} className="px-2.5 py-0.5 bg-rose-100 border border-rose-300 text-rose-900 rounded-md text-[11px] font-black uppercase">
                    {err}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="px-7 py-4 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between shadow-inner shrink-0 z-10">
          {(!row._isNew && row.id) ? (
            <button onClick={handleDelete} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition cursor-pointer">
              <Trash2 size={13} /> Remove Entry
            </button>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-4 text-xs font-bold text-slate-400 tracking-wider uppercase">
            {saving ? "Saving..." : "Click Save & Close to apply"}
          </div>
          <button disabled={saving} onClick={() => handleSaveAndClose()} className="px-8 py-3.5 bg-indigo-600 border border-indigo-600 text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-md shadow-indigo-500/20 hover:bg-indigo-700 transition active:scale-95 leading-none flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer">
            {saving && <Loader size={14} className="animate-spin" />} Save & Close
          </button>
        </div>
      </div>

      {/* Called For compulsory prompt */}
      {showCalledForPrompt && (
        <div 
          onClick={e => e.stopPropagation()} 
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
        >
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-indigo-150 animate-slide-up flex flex-col max-h-[85vh]">
            <div className="flex items-center gap-3 mb-4 text-indigo-900">
              <div className="w-10 h-10 bg-indigo-50 rounded-xl flex items-center justify-center text-indigo-600">
                <Phone size={20} />
              </div>
              <div>
                <h4 className="font-black text-lg leading-none">Select Registered Program</h4>
                <p className="text-[11px] text-gray-500 mt-1 font-semibold">Select exactly which program this lead has registered for.</p>
              </div>
            </div>

            {/* Options List */}
            <div className="flex-1 overflow-y-auto space-y-2 py-2 pr-1 min-h-[200px]">
              {getPromptOptions().map(opt => {
                const isSel = promptSelection === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setPromptSelection(opt);
                    }}
                    className={`w-full px-4 py-3 rounded-2xl text-xs font-bold border transition-all text-left flex items-center justify-between ${
                      isSel
                        ? "bg-indigo-600 border-indigo-600 text-white shadow-md shadow-indigo-600/20 scale-[1.01]"
                        : "bg-gray-50 border-gray-150 text-gray-700 hover:bg-gray-100"
                    }`}
                  >
                    <span>{opt}</span>
                    {isSel && <CheckCircle2 size={16} />}
                  </button>
                );
              })}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 mt-5 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => {
                  setShowCalledForPrompt(false);
                  setPendingSave(false);
                  setSaving(false);
                  isSubmittingRef.current = false;
                }}
                className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-600 font-bold rounded-2xl text-xs transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!promptSelection) {
                    toast.error("Please select exactly 1 option.");
                    return;
                  }
                  const valStr = promptSelection;
                  handleChange(calledForField, valStr);
                  handleChange("status", "Reg.Done");
                  setShowCalledForPrompt(false);
                  
                  if (pendingSave) {
                    setPendingSave(false);
                    handleSaveAndClose({ [calledForField]: valStr, status: "Reg.Done" });
                  } else {
                    toast.success("Called For and Registration status updated!");
                  }
                }}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-black rounded-2xl text-xs transition shadow-lg shadow-indigo-500/25"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Undo Status Selection Prompt */}
      {showUndoStatusPrompt && (
        <div 
          onClick={e => e.stopPropagation()} 
          className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in"
        >
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl border border-rose-150 animate-slide-up flex flex-col max-h-[85vh]">
            <div className="flex items-center gap-3 mb-4 text-rose-900">
              <div className="w-10 h-10 bg-rose-50 rounded-xl flex items-center justify-center text-rose-600">
                <X size={20} />
              </div>
              <div>
                <h4 className="font-black text-lg leading-none">Undo Registration</h4>
                <p className="text-[11px] text-gray-500 mt-1 font-semibold">Please select the new status for this lead.</p>
              </div>
            </div>

            {/* Status Options List */}
            <div className="flex-1 overflow-y-auto space-y-2 py-2 pr-1 min-h-[250px]">
              {STATUS_OPTIONS.filter(opt => opt !== "Reg.Done").map(opt => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setShowUndoStatusPrompt(false);
                    if (opt === "Not interested" || opt === "Not possible" || opt === "Callback") {
                      setEdited(prev => ({
                        ...prev,
                        status: opt,
                        callbackDate: opt === "Callback" ? prev.callbackDate : null,
                        callbackStatus: opt === "Callback" ? prev.callbackStatus : null,
                        objectionReason: ""
                      }));
                      toast.success(`Status set to "${opt}". Please fill in any details and save.`);
                    } else {
                      handleSaveAndClose({
                        status: opt
                      });
                    }
                  }}
                  className="w-full px-4 py-3 rounded-2xl text-xs font-bold border border-gray-150 bg-gray-50 text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200 transition text-left mb-1.5"
                >
                  {opt}
                </button>
              ))}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-3 mt-5 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setShowUndoStatusPrompt(false)}
                className="flex-1 py-3 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-600 font-bold rounded-2xl text-xs transition"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      
      {showEditHistory && (
        <EditHistoryModal
          isOpen={showEditHistory}
          onClose={() => setShowEditHistory(false)}
          edited={edited}
          setEdited={(updater) => {
            setEdited(prev => {
              const next = typeof updater === "function" ? updater(prev) : updater;
              setSavedRow(next);
              return next;
            });
          }}
          row={row}
          onSave={onSave}
          calledForField={calledForField}
          sourceField={sourceField}
          attenderId={attenderId}
          onParentClose={onClose}
          onSaveAll={handleSaveAndClose}
          mergedHistory={mergedHistory}
        />
      )}
      {showScheduleFollowupPrompt && (
        <ScheduleFollowupModal
          isOpen={showScheduleFollowupPrompt}
          stageName={pendingFollowupStage}
          leadName={getLogName()}
          initialDate={pendingFollowupSaveData?.callbackDate || edited.callbackDate || ""}
          initialTime={pendingFollowupSaveData?.callbackTime || edited.callbackTime || ""}
          onClose={() => {
            setShowScheduleFollowupPrompt(false);
            setPendingFollowupSaveData(null);
          }}
          onSkipAndSave={() => {
            setShowScheduleFollowupPrompt(false);
            const dataToSave = pendingFollowupSaveData || edited;
            setPendingFollowupSaveData(null);
            handleSaveAndClose(dataToSave, false, true);
          }}
          onScheduleAndSave={(date, time) => {
            setShowScheduleFollowupPrompt(false);
            const dataToSave = {
              ...(pendingFollowupSaveData || edited),
              callbackDate: date,
              callbackTime: time ? String(time).trim() : null,
              callbackStatus: "pending"
            };
            setPendingFollowupSaveData(null);
            handleSaveAndClose(dataToSave, false, true);
          }}
        />
      )}
    </div>,
    document.body
  );
};
