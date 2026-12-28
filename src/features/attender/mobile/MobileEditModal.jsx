import React, { useState, useEffect, useRef, useMemo } from "react";
import { toast } from "react-hot-toast";
import {
  Phone, Plus, X, Tag, User, MapPin, MessageSquare,
  Hash, Clock, CheckCircle2, AlertCircle, Trash2,
  CalendarDays, Loader, Flame, Edit3, ArrowLeft, Users, RotateCw, Undo2, Info
} from "lucide-react";
import {
  addIncomingCallLog, updateCallLog, checkGlobalDuplicate, findMatchingAttenderState, syncGhlTagsForLead,
  getSettingsOptions, subscribeToSettingsOptions
} from "../../../lib/db";
import { searchCRMByPhone } from "../../../lib/ghl";
import { CONTACT_FIELDS } from "../../../lib/fieldSchema";
import {
  STATUS_OPTIONS,
  SOURCE_OPTIONS,
  CALLED_FOR_OPTIONS,
  CALL_SOURCE_OPTIONS,
  isKhojiField,
  getFieldWithFallback,
  formatContactName,
  isNotConnectedStatus,
  getSharedAttenders,
  getLocalDateString,
  formatFollowupDate
} from "../utils";

import SearchableDropdown from "../components/edit-modal/SearchableDropdown";
import VoiceNotesButton from "../components/VoiceNotesButton";
import { captureAndLogVoiceCorrections } from "../../../lib/voiceCorrectionService";
import DuplicateBanner from "../components/edit-modal/DuplicateBanner";
import SharedBanner from "../components/edit-modal/SharedBanner";
import HistoryTimeline from "../components/edit-modal/HistoryTimeline";
import CityAutofillInput from "../components/edit-modal/CityAutofillInput";
import EditHistoryModal from "../components/edit-modal/EditHistoryModal";
import ProgramContextSelector from "../components/edit-modal/ProgramContextSelector";
import { formatFollowupTime12h } from "../components/edit-modal/EasyTimePicker";
import { CustomDateTimePicker } from "../components/edit-modal/CustomDateTimePicker";
import CallButton from "../components/CallButton";
import WhatsAppButton from "../components/WhatsAppButton";
import { extractProgramsList, getProgramContext } from "../utils/programContextHelper";
import { getEffectiveStage, PIPELINE_STAGES, getProgramSpecificStatus } from "../../../utils/pipelineEngine";
import { getContactLeadOrigin, getContactSource } from "../../../utils/registrationEngine";
import { triggerRegistrationConfetti } from "../../../utils/confetti";

export default function MobileEditModal({
  row,
  optionsVersion = 0,
  attenderId,
  attenderName = "Unknown",
  programs = [],
  onSave,
  onDelete,
  onClose,
  onRefreshLead,
  isFetchingShared = false,
  freshSharedLead = null
}) {
  const [localSettingsVer, setLocalSettingsVer] = useState(0);

  useEffect(() => {
    getSettingsOptions().catch(() => {});
    const unsub = subscribeToSettingsOptions(() => {
      setLocalSettingsVer(v => v + 1);
    });
    return () => unsub();
  }, []);

  const activeAttenderId = attenderId || row?.attenderId || "";
  const activeAttenderName = attenderName || row?.attenderName || "";

  const getNormalizedRow = () => {
    const normalized = { ...row };
    // Call direction / type for the current call attempt must start unselected.
    // The attender must explicitly select the call type before saving.
    normalized.callType = "";
    normalized.callDirection = "";
    
    const profileFields = ["Name", "Phone", "Mobile", "Email", "City", "State", "Khoji", "Tags", "Source"];
    profileFields.forEach(col => {
      normalized[col] = getFieldWithFallback(row, col, attenderId, attenderName);
    });

    const rootSource = normalized.Source || getFieldWithFallback(row, "Source", attenderId, attenderName) || "";
    normalized.Source = rootSource;
    normalized.source = rootSource;

    const rootOriginalSource = getContactLeadOrigin(row) || row?.original_source || row?.originalSource || row?.leadOrigin || row?.["Lead Origin"] || "";
    normalized.leadOrigin = rootOriginalSource;

    const attState = findMatchingAttenderState(normalized.attenderStates, attenderId, attenderName);
    
    const rootCallbackDate = attState && attState.callbackDate !== undefined
      ? (attState.callbackDate ? getLocalDateString(attState.callbackDate) : null)
      : (row.callbackDate ? getLocalDateString(row.callbackDate) : null);
    const rootCallbackTime = attState && attState.callbackTime !== undefined
      ? (attState.callbackTime || null)
      : (row.callbackTime || null);
    const rootCallbackStatus = attState && attState.callbackStatus !== undefined
      ? (attState.callbackStatus || null)
      : (row.callbackStatus || (rootCallbackDate ? "pending" : null));

    if (attState) {
      const rawAttProg = attState.calledFor || attState["Called For"] || "";
      const cleanAttProg = String(rawAttProg).trim().toLowerCase() === "general" ? "" : rawAttProg;
      normalized["Called For"] = cleanAttProg;
      normalized.calledFor = cleanAttProg;
      normalized.Source = attState.source || attState.Source || rootSource;
      normalized.source = normalized.Source;
      normalized.status = attState.status || "";
    } else {
      normalized["Called For"] = "";
      normalized.calledFor = "";
      normalized.Source = rootSource;
      normalized.source = rootSource;
      normalized.status = "";
    }

    normalized.remark = "";
    normalized.callbackDate = rootCallbackDate;
    normalized.callbackStatus = rootCallbackStatus;
    normalized.callbackTime = rootCallbackTime;

    normalized.callStatus = "";
    normalized.queryStatus = "";

    normalized.pipelineStage = normalized.pipelineStage || row.pipelineStage;

    return normalized;
  };

  const [savedRow, setSavedRow] = useState(() => getNormalizedRow());
  const [edited, setEdited] = useState(() => getNormalizedRow());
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


  const rawCbStatus = String(edited.callbackStatus || "").toLowerCase().trim();
  const isFollowupCompleted = rawCbStatus === "done" || rawCbStatus === "completed";
  const isFollowupCancelled = rawCbStatus === "cancelled";
  const hasActivePendingFollowup = !!edited.callbackDate && !isFollowupCompleted && !isFollowupCancelled;

  useEffect(() => {
    const norm = getNormalizedRow();
    setSavedRow(norm);
    setEdited(norm);
    setIsRescheduling(false);
    setIsAddingNext(false);
    setTempDate("");
    setTempTime("");
    setPrevFollowupState(null);
  }, [row]);

  const calledForField = CONTACT_FIELDS.CALLED_FOR;
  const sourceField = CONTACT_FIELDS.SOURCE;

  const programRegInfo = useMemo(() => {
    const rawProgram = String(edited[calledForField] || "").trim();
    if (!rawProgram) return { exists: false, program: "" };
    const progArr = rawProgram.split(",").map(p => p.trim()).filter(Boolean);
    const targetProg = progArr[0] || rawProgram;
    const targetKey = targetProg.toLowerCase().replace(/[^a-z0-9]/g, "-");
    
    // Check programRelationships
    const rels = Array.isArray(edited.programRelationships) ? edited.programRelationships : Array.isArray(row.programRelationships) ? row.programRelationships : [];
    const foundRel = rels.find(p => {
      const pKey = (p.calledForKey || p.calledFor || p.program || "").toLowerCase().replace(/[^a-z0-9]/g, "-");
      return pKey === targetKey && (p.status === "Registered / Won" || p.status === "Registered" || p.status === "reg_done");
    });
    if (foundRel) {
      return { exists: true, registrationId: foundRel.registrationId || null, program: targetProg };
    }

    // Check registrations
    const regs = Array.isArray(edited.registrations) ? edited.registrations : Array.isArray(row.registrations) ? row.registrations : [];
    const foundReg = regs.find(r => {
      const rKey = (r.calledForKey || r.calledFor || r.program || "").toLowerCase().replace(/[^a-z0-9]/g, "-");
      return rKey === targetKey;
    });
    if (foundReg) {
      return { exists: true, registrationId: foundReg.registrationId || null, program: targetProg };
    }

    // Check pipeline stage
    const canCalledFor = (edited["Called For"] || edited.calledFor || row["Called For"] || row.calledFor || "").toLowerCase().replace(/[^a-z0-9]/g, "-");
    const canStage = edited.pipelineStage || row.pipelineStage || "";
    if (canCalledFor === targetKey && (canStage === "6. Registered / Won" || canStage === "Registered / Won")) {
      return { exists: true, registrationId: null, program: targetProg };
    }

    return { exists: false, program: targetProg };
  }, [edited, row, calledForField]);

  const [activeTab, setActiveTab] = useState(() => (row && row._isNew ? "profile" : "call"));
  const [saving, setSaving] = useState(false);
  const [showEditHistory, setShowEditHistory] = useState(false);
  const [showCalledForPrompt, setShowCalledForPrompt] = useState(false);
  const [promptSelection, setPromptSelection] = useState("");
  const [pendingSave, setPendingSave] = useState(false);
  const programsList = useMemo(() => extractProgramsList(edited), [edited]);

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
        .filter(t => t.length > 0 && t !== "[object Object]")
    ));
  }, [edited.Tags, edited.tags, row?.Tags, row?.tags]);

  const calledForOptionsList = useMemo(() => {
    return [...CALLED_FOR_OPTIONS];
  }, [optionsVersion, localSettingsVer, CALLED_FOR_OPTIONS.length, CALLED_FOR_OPTIONS.join(",")]);

  const statusOptionsList = useMemo(() => {
    return [...STATUS_OPTIONS];
  }, [optionsVersion, localSettingsVer, STATUS_OPTIONS.length, STATUS_OPTIONS.join(",")]);

  const isOutgoingCallsOption = (opt) => {
    if (!opt) return true;
    const l = String(opt).trim().toLowerCase();
    return l === "outgoing calls" || l === "outgoing call" || l === "outgoing" || l === "outgoing-calls";
  };

  const cleanSourceVal = (val) => {
    if (!val) return "";
    const s = String(val).trim();
    if (isOutgoingCallsOption(s)) return "";
    return s;
  };

  const callSourceOptionsList = useMemo(() => {
    return CALL_SOURCE_OPTIONS.filter(opt => !isOutgoingCallsOption(opt));
  }, [optionsVersion, localSettingsVer, CALL_SOURCE_OPTIONS.length, CALL_SOURCE_OPTIONS.join(",")]);

  const currentSourceDropdownOptions = useMemo(() => {
    return Array.from(new Set([...contactTagsList, ...callSourceOptionsList]))
      .filter(opt => !isOutgoingCallsOption(opt));
  }, [contactTagsList, callSourceOptionsList]);

  const cleanProg = (val) => {
    if (!val) return "";
    const s = String(val).split(",")[0].trim();
    if (!s || s.toLowerCase() === "general") return "";
    return s;
  };

  const [activeProgram, setActiveProgram] = useState(() => {
    const list = extractProgramsList(row || {});
    return cleanProg(list[0]) || cleanProg(row[calledForField]) || cleanProg(row["Called For"]) || cleanProg(row.calledFor) || "";
  });

  useEffect(() => {
    const freshNorm = getNormalizedRow();
    const list = extractProgramsList(row || {});
    const firstProg = cleanProg(list[0]) || cleanProg(freshNorm[calledForField]) || cleanProg(freshNorm["Called For"]) || cleanProg(freshNorm.calledFor) || "";
    if (firstProg) {
      const attId = activeAttenderId || freshNorm.attenderId || row?.attenderId || null;
      freshNorm.calledFor = firstProg;
      freshNorm.status = getProgramSpecificStatus(freshNorm, firstProg, attId);
      freshNorm.pipelineStage = getEffectiveStage(freshNorm, firstProg, attId) || PIPELINE_STAGES.NEW_LEAD;
    }
    setSavedRow(freshNorm);
    setEdited(freshNorm);
    setShowCalledForPrompt(false);
    setPromptSelection("");
    setPendingSave(false);
    setActiveProgram(firstProg);
  }, [row]);

  const handleSelectProgram = (programName) => {
    if (!programName) return;
    const targetProg = String(programName).split(",")[0].trim();
    setActiveProgram(targetProg);

    const attId = activeAttenderId || edited.attenderId || row?.attenderId || null;
    const targetStatus = getProgramSpecificStatus(savedRow || row || edited, targetProg, attId);
    const targetSource = getContactSource(savedRow || row || edited, targetProg);
    const targetStage = getEffectiveStage(savedRow || row || edited, targetProg, attId) || PIPELINE_STAGES.NEW_LEAD;

    setEdited(prev => ({
      ...prev,
      calledFor: targetProg,
      status: targetStatus,
      pipelineStage: targetStage,
      source: targetSource || ""
    }));
  };

  const [globalDup, setGlobalDup] = useState(null);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [isSearchingCRM, setIsSearchingCRM] = useState(false);

  const newNoteRef = useRef(null);
  const isSavingRef = useRef(false);

  const handleChange = (field, val) => {
    setEdited(prev => {
      const next = { ...prev, [field]: val };
      const isCalledFor = field === calledForField ||
        ["called for", "called_for", "calledfor"].includes(String(field || "").toLowerCase());
      if (isCalledFor) {
        next.calledFor = val;
        if (val) {
          setActiveProgram(val);
          const attId = activeAttenderId || prev.attenderId || row?.attenderId || null;
          next.pipelineStage = getEffectiveStage(row || prev, val, attId) || PIPELINE_STAGES.NEW_LEAD;
        }
      }
      if (field === "status" && val === "Reg.Done") {
        next.callbackDate = null;
        next.callbackStatus = null;
      }
      return next;
    });
  };

  const handleCallTypeChange = (ct) => {
    setEdited(prev => ({ ...prev, callType: ct }));
  };

  const phoneVal = useMemo(() => String(edited.Phone || "").trim(), [edited.Phone]);
  const mobileVal = useMemo(() => String(edited.Mobile || "").trim(), [edited.Mobile]);
  const dupTimerRef = useRef(null);
  const tagSyncTriggeredRef = useRef(false);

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
          console.warn("[Mobile GHL Tag Sync Error]", err);
        });
      }
    }
  }, [row, phoneVal, mobileVal, onRefreshLead]);

  useEffect(() => {
    const searchVal = phoneVal || mobileVal;
    const cleanSearch = String(searchVal || "").replace(/\D/g, "");
    if (cleanSearch.length < 10) {
      setGlobalDup(null);
      return;
    }

    if (dupTimerRef.current) clearTimeout(dupTimerRef.current);

    dupTimerRef.current = setTimeout(async () => {
      try {
        setIsCheckingDuplicate(true);
        const alreadyFetched = !!(edited.GHL_ID || row.GHL_ID || edited.ghl_id || row.ghl_id);
        const shouldQueryCRM = (row._isNew || !edited.Name) && !alreadyFetched;
        const targetId = row._isNew ? null : (row.id || row._id);

        const [dupRes, crmRes, tagSyncRes] = await Promise.all([
          checkGlobalDuplicate(searchVal, row.id).catch(() => null),
          shouldQueryCRM ? searchCRMByPhone(searchVal).catch(() => []) : Promise.resolve([]),
          searchVal ? syncGhlTagsForLead(targetId, searchVal).catch(() => null) : Promise.resolve(null)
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

        if (dupRes && dupRes.matches && dupRes.matches.length > 0) {
          setGlobalDup(dupRes);
          const dup = dupRes.first;
          if (dup) {
            setEdited(prev => ({
              ...prev,
              Name: prev.Name || dup.name || dup.Name || "",
              Email: prev.Email || dup.email || dup.Email || "",
              City: prev.City || dup.city || dup.City || "",
              State: prev.State || dup.state || dup.State || "",
              Tags: prev.Tags || (Array.isArray(dup.tags) ? dup.tags.join(", ") : dup.Tags || "")
            }));
            toast.success("Duplicate lead found! Profile info auto-filled.");
          }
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

            setEdited(prev => ({
              ...prev,
              Name: name || prev.Name,
              Email: email || prev.Email,
              City: city || prev.City,
              State: state || prev.State,
              Source: source || prev.Source,
              Tags: tags || prev.Tags,
              GHL_ID: ghlId || prev.GHL_ID
            }));
            toast.success(`Lead "${name || searchVal}" found in CRM! Details auto-filled.`);
          }
        }
      } catch (err) {
        console.error("[MobileEditModal Dup Error]", err);
      } finally {
        setIsCheckingDuplicate(false);
        setIsSearchingCRM(false);
      }
    }, 200);

    return () => {
      if (dupTimerRef.current) clearTimeout(dupTimerRef.current);
    };
  }, [phoneVal, mobileVal, row._isNew, row.id]);

  const getEditable = (field) => {
    if (row._isNew) return true;
    const attState = findMatchingAttenderState(row.attenderStates, attenderId, attenderName);
    if (!attState) return true;
    return true;
  };

  const handleSaveAndClose = async (overrideFields = null) => {
    if (saving || isSavingRef.current) return;
    isSavingRef.current = true;
    setSaving(true);

    const targetEdited = (overrideFields && typeof overrideFields === "object" && !overrideFields.target)
      ? { ...edited, ...overrideFields }
      : { ...edited };

    const isClosedMobile = targetEdited.status === "Reg.Done" ||
      targetEdited.status === "Not Interested" ||
      targetEdited.status === "Not possible" ||
      targetEdited.status === "Invalid Number" ||
      targetEdited.status === "Invalid No" ||
      targetEdited.pipelineStage === "Closed / Lost" ||
      targetEdited.pipelineStage === "Closed / Invalid" ||
      String(targetEdited.pipelineStage || "").toLowerCase().includes("closed");

    if (isClosedMobile) {
      targetEdited.callbackDate = null;
      targetEdited.callbackTime = null;
      targetEdited.callbackStatus = null;
    }

    try {
      const { id, _callbackDue, _isNew, ...rest } = targetEdited;
      const updates = { ...rest };
      if (updates.Name) updates.Name = formatContactName(updates.Name);

      delete updates.attenderStates;
      delete updates.assignedTo;
      delete updates.assignedName;
      delete updates.attenderId;
      delete updates.attenderName;

      updates.lastEditedBy = attenderName || "Unknown";

      // Preserve history entries across all attenders so past comments are synced and visible
      let baseHistory = Array.isArray(targetEdited.history) 
        ? [...targetEdited.history] 
        : (Array.isArray(savedRow.history) ? [...savedRow.history] : []);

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

      const oldCallbackDate = getLocalDateString(savedRow.callbackDate);
      const newCallbackDate = getLocalDateString(targetEdited.callbackDate);
      const callbackDateChanged = oldCallbackDate !== newCallbackDate;
      const callbackStatusChanged = String(savedRow.callbackStatus || "").trim() !== String(targetEdited.callbackStatus || "").trim();

      const isCallAttemptUpdated = statusChanged || remarkChanged || purposeChanged || callStatusChanged || callbackDateChanged || callbackStatusChanged;
      const isCallAttempt = row._isNew || isCallAttemptUpdated;
      if (isCallAttempt && !String(targetEdited.callType || targetEdited.callDirection || "").trim()) {
        toast.error("Please select Call Type (Outgoing or Incoming) before saving", { duration: 4000 });
        isSavingRef.current = false;
        setSaving(false);
        return;
      }

      const isUnconnected = isNotConnectedStatus(targetEdited.status) || (targetEdited.callStatus && targetEdited.callStatus !== "Connected");
      const calledForVal = String(targetEdited[calledForField] || targetEdited["Called For"] || targetEdited.calledFor || "").trim();
      if (!isUnconnected) {
        if (!calledForVal || calledForVal.toLowerCase() === "general") {
          toast.error("Please select a Program (Called For) before saving", { duration: 4000 });
          isSavingRef.current = false;
          setSaving(false);
          return;
        }
      }

      if (isCallAttemptUpdated) {
        const resolvedLeadOrigin = targetEdited.leadOrigin || targetEdited.original_source || targetEdited.originalSource || targetEdited["Lead Origin"] || savedRow.leadOrigin || savedRow.original_source || "";
        const resolvedCurrentSource = targetEdited.source || targetEdited[sourceField] || targetEdited.Source || targetEdited.currentSource || "";
        const resolvedCallType = String(targetEdited.callType || "outgoing").toLowerCase().startsWith("incoming") ? "incoming" : "outgoing";

        updates.leadOrigin = resolvedLeadOrigin;
        updates.source = resolvedCurrentSource;
        updates.callType = resolvedCallType;
        updates.callDirection = resolvedCallType;

        const newHist = {
          callPurpose: targetEdited.callPurpose || "SALES",
          callStatus: targetEdited.callStatus || "",
          status: targetEdited.status || "Call Log Added",
          queryStatus: targetEdited.queryStatus || null,
          remark: targetEdited.remark || "",
          attenderName: attenderName || "Unknown",
          timestamp: new Date().toISOString(),
          calledFor: targetEdited.calledFor || targetEdited[calledForField] || targetEdited["Called For"] || "",
          leadOrigin: resolvedLeadOrigin,
          source: resolvedCurrentSource,
          callType: resolvedCallType,
          callDirection: resolvedCallType
        };
        updates.history = [...baseHistory, newHist];
      } else {
        updates.history = baseHistory;
      }

      const targetDocId = targetEdited.contactId || targetEdited.id || row.id;
      const isNewWithoutDoc = row._isNew && !targetEdited.contactId && !targetEdited.id;

      console.log(`[MOBILE ATTENDER ISOLATED SAVE] Attender: "${attenderName}" (${attenderId})`, {
        contactId: targetDocId,
        leadName: targetEdited.Name || savedRow.Name,
        previousIsolatedHistoryCount: baseHistory.length,
        isCallAttemptUpdated,
        finalHistoryCount: updates.history ? updates.history.length : baseHistory.length,
        savedHistoryEntries: updates.history || baseHistory
      });

      let savedDocId = targetDocId;
      let finalSavedPayload = null;
      if (isNewWithoutDoc) {
        delete updates._isNew;
        const resId = await addIncomingCallLog(
          attenderId || row.attenderId, attenderName || row.attenderName, updates, targetEdited.programId, targetEdited.programName
        );
        savedDocId = resId;
        finalSavedPayload = {
          ...targetEdited,
          ...updates,
          id: savedDocId,
          _id: savedDocId,
          history: updates.history || baseHistory
        };
      } else {
        const existingContext = globalDup?.first
          ? { ...globalDup.first, ...row, ...targetEdited }
          : { ...row, ...targetEdited };
        const res = await updateCallLog(targetDocId, updates, attenderId, attenderName, existingContext);
        if (res?.updatedContact) {
          savedDocId = res.updatedContact.id || res.updatedContact._id || savedDocId;
        }

        const currentAttStates = { ...(targetEdited.attenderStates || savedRow.attenderStates || {}) };
        if (attenderId) {
          const prevAttState = currentAttStates[attenderId] || {};
          currentAttStates[attenderId] = {
            ...prevAttState,
            status: updates.status || prevAttState.status,
            remark: updates.remark !== undefined ? updates.remark : prevAttState.remark,
            callbackDate: updates.callbackDate !== undefined ? updates.callbackDate : (prevAttState.callbackDate || null),
            callbackTime: updates.callbackTime !== undefined ? updates.callbackTime : (prevAttState.callbackTime || null),
            callbackStatus: updates.callbackStatus !== undefined ? updates.callbackStatus : (prevAttState.callbackStatus || null),
            history: updates.history || baseHistory
          };
        }

        finalSavedPayload = res?.updatedContact
          ? { ...res.updatedContact, id: savedDocId, _id: savedDocId }
          : {
              ...targetEdited,
              ...updates,
              id: savedDocId,
              attenderStates: currentAttStates,
              history: updates.history || baseHistory
            };
      }

      if (onSave) onSave(finalSavedPayload, false);
      captureAndLogVoiceCorrections(
        updates?.remark || finalSavedPayload?.remark || "",
        attenderName || ""
      );

      const isWon = updates?.status === "Reg.Done" || 
                    targetEdited?.status === "Reg.Done" || 
                    finalSavedPayload?.status === "Reg.Done" ||
                    finalSavedPayload?.pipelineStage === "Registered / Won";
      if (isWon) {
        triggerRegistrationConfetti(targetEdited?.Name || finalSavedPayload?.Name || edited?.Name || savedRow?.Name || "");
      } else {
        toast.success("Saved!", { duration: 3000, position: 'top-center' });
      }
      if (onClose) onClose();
    } catch (err) {
      console.error("Save error:", err);
      toast.error("Save failed. Please check connection.", { duration: 4000, position: 'top-center' });
    } finally {
      setSaving(false);
      isSavingRef.current = false;
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (onClose) onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        handleSaveAndClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, handleSaveAndClose]);

  const handleDelete = async () => {
    if (!window.confirm("Remove this entry from sheet?")) return;
    if (onDelete) onDelete(row.id);
    if (onClose) onClose();
  };

  const getLogName = () => edited.Name || edited.name || row.Name || row.name || "";
  const getCallbackDateStr = () => getLocalDateString(edited.callbackDate);

  const mergedHistory = useMemo(() => {
    const list = [];

    // 1. Current contact's history entries
    const currentHist = Array.isArray(edited.history) ? edited.history : (Array.isArray(savedRow.history) ? savedRow.history : []);
    currentHist.forEach((h, idx) => {
      list.push({
        status: h.status || "",
        remark: h.remark || "",
        calledFor: h.calledFor || h.called_for || h["Called For"] || "",
        source: h.source || h.sourse || h.Source || "",
        callType: h.callType || h.callDirection || "outgoing",
        attenderName: h.attenderName || "Unknown",
        timestamp: h.timestamp || new Date().toISOString(),
        isCurrentDoc: true,
        originalIndex: idx,
        sourceProgram: savedRow.programName || "This Sheet"
      });
    });

    // 1b. Standalone remark
    if (savedRow.remark && String(savedRow.remark).trim()) {
      const remarkStr = String(savedRow.remark).trim();
      const alreadyInHistory = list.some(h => h.remark === remarkStr && h.isCurrentDoc);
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

    // 2. All other attenders' histories from savedRow.attenderStates
    if (savedRow.attenderStates) {
      Object.keys(savedRow.attenderStates).forEach(otherAttenderId => {
        const state = savedRow.attenderStates[otherAttenderId];
        const isMe = otherAttenderId === attenderId || 
                     otherAttenderId === attenderName || 
                     (state && (state.attenderId === attenderId || state.attenderName === attenderName));
        if (isMe) return; // Already included in currentHist above
        if (state) {
          const progName = state.programName || "Other Attender";
          if (Array.isArray(state.history)) {
            state.history.forEach(h => {
              list.push({
                status: h.status || "",
                remark: h.remark || "",
                calledFor: h.calledFor || h.called_for || h["Called For"] || state["Called For"] || state.calledFor || "",
                source: h.source || h.sourse || h.Source || state.Source || state.source || "",
                callType: h.callType || h.callDirection || state.callType || state.callDirection || "outgoing",
                attenderName: h.attenderName || state.attenderName || "Unknown",
                timestamp: h.timestamp || new Date().toISOString(),
                isCurrentDoc: false,
                sourceProgram: progName
              });
            });
          }
          if (state.remark && String(state.remark).trim()) {
            const attRemark = String(state.remark).trim();
            const alreadyInHistory = Array.isArray(state.history) && state.history.some(h => h.remark === attRemark);
            if (!alreadyInHistory) {
              list.push({
                status: state.status || "",
                remark: attRemark,
                calledFor: state["Called For"] || state.calledFor || "",
                source: state.Source || state.source || "",
                callType: state.callType || state.callDirection || "outgoing",
                attenderName: state.attenderName || "Unknown",
                timestamp: state.updatedAt || new Date().toISOString(),
                isCurrentDoc: false,
                sourceProgram: progName
              });
            }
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

    list.sort((a, b) => getMs(a.timestamp) - getMs(b.timestamp));

    // Semantic Deduplication: Filter out any entries with identical remarks or close timestamps/statuses
    const uniqueList = [];
    const clean = s => String(s || "").trim().toLowerCase();

    list.forEach(item => {
      const itemRemark = clean(item.remark);
      const itemStatus = clean(item.status);
      const itemMs = getMs(item.timestamp);

      const isDuplicate = uniqueList.some(ex => {
        const exRemark = clean(ex.remark);
        const exStatus = clean(ex.status);
        const exMs = getMs(ex.timestamp);

        const timeDiff = (itemMs > 0 && exMs > 0) ? Math.abs(itemMs - exMs) : 0;
        const isTimeUnknown = itemMs === 0 || exMs === 0;

        // Rule 1: Identical non-empty remarks logged within 30 minutes of each other (or unknown timestamp)
        if (itemRemark && exRemark && itemRemark === exRemark) {
          if (isTimeUnknown || timeDiff < 1800000) return true;
        }

        // Rule 2: Same status logged within 3 minutes of each other
        if (itemStatus && exStatus && itemStatus === exStatus && itemMs > 0 && exMs > 0) {
          if (timeDiff < 180000) return true;
        }

        return false;
      });

      if (!isDuplicate) {
        uniqueList.push(item);
      }
    });

    return uniqueList;
  }, [edited.history, savedRow.history, savedRow.remark, savedRow.status, savedRow.programName, savedRow.attenderName, savedRow.assignedName, savedRow.updatedAt, savedRow.createdAt, savedRow.attenderStates, attenderId]);

  return (
    <div className="fixed inset-0 z-50 bg-white sm:bg-black/60 sm:backdrop-blur-sm flex flex-col justify-between sm:justify-center animate-fade-in h-[100dvh] w-full sm:h-auto sm:min-h-0">
      <div className="bg-[#009669] rounded-none sm:rounded-3xl w-full h-[100dvh] sm:h-auto sm:max-w-lg sm:max-h-[92vh] flex flex-col overflow-hidden shadow-2xl animate-slide-up">
        
        {/* 1. Header Card - Emerald Green */}
        <div className="bg-[#009669] rounded-t-none sm:rounded-t-3xl px-5 py-4 text-white flex flex-col gap-3.5 relative shrink-0 pt-6 sm:pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-white/20 text-white flex items-center justify-center font-bold shrink-0">
                <User size={22} />
              </div>
              <div className="min-w-0">
                <h3 className="text-white font-extrabold text-lg leading-tight truncate">
                  {getLogName() || "Unknown Entry"}
                </h3>
                <div className="text-[10px] font-bold text-white/80 uppercase tracking-wider mt-0.5 truncate">
                  {edited.createdAt && (
                    <span>ASSIGNED: {(edited.createdAt?.toDate ? edited.createdAt.toDate() : new Date(edited.createdAt)).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                  )}
                  {edited.lastCalledAt && (
                    <span> - LAST CALLED: {new Date(edited.lastCalledAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (typeof onRefreshLead === "function") {
                    onRefreshLead(edited || row);
                  }
                }}
                disabled={isFetchingShared}
                className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition active:scale-95 disabled:opacity-50"
                title="Force fetch fresh lead from database & update local cache"
              >
                <RotateCw size={17} className={isFetchingShared ? "animate-spin text-amber-300" : ""} />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 text-white flex items-center justify-center transition active:scale-95"
                title="Close modal"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          {/* Action Buttons Row: Call & WhatsApp */}
          <div className="flex items-center gap-2.5 pt-1">
            <CallButton phone={edited.Phone || edited.Mobile} variant="header" />
            <WhatsAppButton
              phone={edited.Phone || edited.Mobile}
              name={edited.Name || edited.name || "Unknown Lead"}
              program={edited.calledFor || edited["Called For"] || edited.program || row?.calledFor || row?.["Called For"] || ""}
              city={edited.City || edited.city || row?.City || row?.city || ""}
              attenderName={activeAttenderName || attenderName || ""}
              variant="header"
              attenderId={activeAttenderId}
            />
          </div>
        </div>

        {/* 2. Fit 3 Tabs Side-by-Side (Zero Scroll) */}
        <div className="grid grid-cols-3 w-full border-b border-slate-200 px-2 pt-2.5 bg-white shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("call")}
            className={`pb-2.5 text-[11px] font-extrabold tracking-tight uppercase flex items-center justify-center gap-1 border-b-2 transition-all ${
              activeTab === "call"
                ? "border-[#009669] text-[#009669]"
                : "border-transparent text-gray-400 hover:text-gray-600"
            }`}
          >
            <Phone size={13} className={activeTab === "call" ? "text-[#009669]" : "text-gray-400"} />
            Call Entry
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`pb-2.5 text-[11px] font-extrabold tracking-tight uppercase flex items-center justify-center gap-1 border-b-2 transition-all ${
              activeTab === "profile"
                ? "border-[#009669] text-[#009669]"
                : "border-transparent text-gray-400 hover:text-gray-600"
            }`}
          >
            <User size={13} className={activeTab === "profile" ? "text-[#009669]" : "text-gray-400"} />
            Profile
          </button>

          <button
            type="button"
            onClick={() => setShowEditHistory(true)}
            className="pb-2.5 text-[11px] font-extrabold tracking-tight uppercase flex items-center justify-center gap-1 border-b-2 border-transparent text-amber-600 hover:text-amber-700 transition-all"
          >
            <Edit3 size={13} className="text-amber-600" />
            Past Logs
          </button>
        </div>

        {/* 3. Modal Body Content */}
        <div className="overflow-y-auto flex-1 px-5 py-5 space-y-5 bg-white">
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
          {activeTab === "call" ? (
            <div className="space-y-4">
              {/* Call Type pills */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center justify-between">
                  <span>CALL TYPE <span className="text-rose-500 font-bold">*</span></span>
                  {!edited.callType && (
                    <span className="text-[10px] text-amber-600 font-bold lowercase tracking-normal">select call type</span>
                  )}
                </label>
                <div className={`grid grid-cols-2 gap-2 p-1 rounded-xl border transition-all ${!edited.callType ? "bg-amber-50/40 border-amber-300 ring-1 ring-amber-300/30" : "border-transparent"}`}>
                  {["outgoing", "incoming"].map(opt => {
                    const isSelected = Boolean(edited.callType) && String(edited.callType).toLowerCase().startsWith(opt);
                    const labelText = opt.charAt(0).toUpperCase() + opt.slice(1);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleCallTypeChange(opt)}
                        className={`py-2 px-3 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                          isSelected
                            ? (opt === "outgoing" ? "bg-blue-600 text-white border-blue-600 shadow-md scale-[1.02]" : "bg-emerald-600 text-white border-emerald-600 shadow-md scale-[1.02]")
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        {labelText}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-Program Context Selector */}
              <ProgramContextSelector
                contact={row || edited}
                programsList={programsList}
                activeProgram={activeProgram}
                onSelectProgram={handleSelectProgram}
                attenderId={attenderId}
                disabled={!getEditable(calledForField)}
              />

              {/* Program (Called For) */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Phone size={13} className="text-blue-500" /> PROGRAM (CALLED FOR) <span className="text-red-500 font-bold ml-0.5">*</span>
                </label>
                <SearchableDropdown
                  options={calledForOptionsList}
                  selected={cleanProg(activeProgram) || cleanProg(edited[calledForField]) || ""}
                  onChange={val => handleChange(calledForField, val)}
                  placeholder="Search & select program..."
                  isMulti={false}
                  colorClass="blue"
                  disabled={!getEditable(calledForField)}
                />
              </div>

              {/* Lead Origin */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag size={13} className="text-indigo-500" /> LEAD ORIGIN
                </label>
                <SearchableDropdown
                  options={callSourceOptionsList}
                  selected={cleanSourceVal(edited.leadOrigin || edited.original_source || edited.originalSource || row?.leadOrigin || row?.original_source || row?.originalSource || getContactLeadOrigin(edited, activeProgram) || getContactLeadOrigin(row, activeProgram) || "")}
                  onChange={val => handleChange("leadOrigin", val)}
                  placeholder="Search & select origin..."
                  colorClass="indigo"
                  disabled={!getEditable("Source")}
                />
              </div>

              {/* Current Source */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <Tag size={13} className="text-amber-500" /> CURRENT SOURCE <span className="text-red-500 font-bold ml-0.5">*</span>
                </label>
                <SearchableDropdown
                  options={currentSourceDropdownOptions}
                  selected={cleanSourceVal(edited[sourceField] || edited.Source || edited.source || "")}
                  onChange={val => handleChange(sourceField, val)}
                  placeholder="Search & select current source..."
                  colorClass="amber"
                  disabled={!getEditable(sourceField)}
                />
              </div>

              {/* General Result Status */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 size={13} className="text-blue-500" /> GENERAL RESULT STATUS <span className="text-red-500 font-bold ml-0.5">*</span>
                </label>
                <SearchableDropdown
                  options={statusOptionsList}
                  selected={edited.status || ""}
                  onChange={val => handleChange("status", val)}
                  placeholder="Search & select status..."
                  colorClass="indigo"
                />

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



              {/* Call Notes & History */}
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <MessageSquare size={13} className="text-indigo-500" /> CALL NOTES
                  </label>
                  {mergedHistory && mergedHistory.length > 0 && (
                    <span className="px-2 py-0.5 bg-blue-100 text-blue-700 rounded-full text-[10px] font-black uppercase">
                      {mergedHistory.length} PAST
                    </span>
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
                    onChange={e => handleChange("remark", e.target.value)}
                    rows={2}
                    className={`w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-2xl text-xs font-medium resize-none focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-[#009669] transition ${
                      !String(edited.remark || "").trim() ? "pr-11" : ""
                    }`}
                    placeholder="Write notes for this call..."
                  />
                  <div className="absolute right-2 top-2 z-10">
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

              {/* Follow-up / Callback scheduling */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                    <CalendarDays size={13} className={hasActivePendingFollowup ? "text-amber-600" : isFollowupCompleted ? "text-emerald-600" : "text-slate-400"} />
                    <span>Follow-up</span>
                  </label>

                  {edited.callbackDate && !isRescheduling && !isAddingNext && (
                    <button
                      type="button"
                      onClick={() => {
                        handleChange("callbackDate", null);
                        handleChange("callbackStatus", null);
                        setIsRescheduling(false);
                        setIsAddingNext(false);
                      }}
                      className="px-2 py-0.5 bg-rose-50 text-rose-600 font-bold rounded text-[10px]"
                    >
                      Remove
                    </button>
                  )}
                </div>

                {/* CASE A: Active Pending Follow-up */}
                {hasActivePendingFollowup && (
                  <>
                    {/* Mode 1: Rescheduling Mode */}
                    {isRescheduling ? (
                      <div className="space-y-3 p-3 bg-sky-50/90 border border-sky-200 rounded-xl">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-sky-100 border border-sky-300 text-sky-800 flex items-center justify-center shrink-0">
                            <RotateCw size={14} />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold text-sky-950">
                              Rescheduling Follow-up
                            </div>
                            <div className="text-[10px] text-sky-700 font-medium">
                              Current: {formatFollowupDate(edited.callbackDate)} {edited.callbackTime ? `· ${formatFollowupTime12h(edited.callbackTime)}` : ""}
                            </div>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-sky-200/80">
                          <CustomDateTimePicker
                            dateValue={tempDate}
                            timeValue={tempTime}
                            onDateChange={setTempDate}
                            onTimeChange={setTempTime}
                            dateLabel="Follow-up Date"
                            timeLabel="Follow-up Time (Optional)"
                            themeColor="sky"
                          />
                        </div>

                        <div className="pt-2 border-t border-sky-200/80 flex justify-end items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!tempDate) {
                                toast.error("Please pick a valid date");
                                return;
                              }
                              saveFollowupSnapshot();
                              handleChange("callbackDate", tempDate);
                              handleChange("callbackTime", tempTime);
                              handleChange("callbackStatus", "rescheduled");
                              setIsRescheduling(false);
                              toast.success(`Rescheduled to ${formatFollowupDate(tempDate)}`);
                            }}
                            className="px-3.5 py-1.5 bg-sky-600 active:scale-95 text-white font-extrabold text-xs rounded-lg flex items-center gap-1"
                          >
                            <CheckCircle2 size={13} /> Confirm Reschedule
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsRescheduling(false)}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Mode 2: Normal Pending Mode */
                      <div className="space-y-3 p-3 bg-gradient-to-r from-indigo-50/70 via-slate-50/70 to-blue-50/50 border border-indigo-200/80 rounded-2xl shadow-2xs">
                        <div className="flex items-center gap-2.5">
                          <div className="w-7 h-7 rounded-lg bg-indigo-100/90 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
                            <CalendarDays size={14} />
                          </div>
                          <div>
                            <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                              <span>{formatFollowupDate(edited.callbackDate)}</span>
                              {edited.callbackTime && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 bg-white/90 px-1 py-0.5 rounded border border-slate-200">
                                  <Clock size={10} className="text-indigo-600" />
                                  {formatFollowupTime12h(edited.callbackTime)}
                                </span>
                              )}
                            </div>
                            <span className="inline-flex items-center gap-1.5 text-[9px] font-extrabold uppercase tracking-wider text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-md border border-indigo-200/90 mt-0.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
                              {edited.callbackStatus === "rescheduled" ? "Rescheduled" : "Pending"}
                            </span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-indigo-100 flex justify-end items-center gap-1.5 flex-wrap">
                          {(prevFollowupState || edited.callbackStatus === "rescheduled") && (
                            <button
                              type="button"
                              onClick={handleUndoFollowup}
                              className="py-1.5 px-2 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg flex items-center gap-1"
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
                              toast.success("Follow-up completed ✓");
                            }}
                            className="py-1.5 px-3 bg-emerald-600 active:scale-95 text-white font-extrabold text-xs rounded-lg flex items-center gap-1"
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
                            className="py-1.5 px-2.5 bg-sky-50 text-sky-800 border border-sky-200 font-bold text-xs rounded-lg flex items-center gap-1"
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
                            className="py-1.5 px-2 bg-rose-50 text-rose-700 border border-rose-200 font-bold text-xs rounded-lg flex items-center gap-1"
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
                  <div className="space-y-2.5 p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl">
                    <div className="flex items-center gap-2 text-emerald-950 font-extrabold text-xs">
                      <CheckCircle2 size={15} className="text-emerald-600" />
                      <span>✓ Completed — {formatFollowupDate(edited.callbackDate) || "Follow-up"}</span>
                    </div>

                    {isAddingNext ? (
                      <div className="pt-2 border-t border-emerald-200/80 space-y-2 animate-fade-in">
                        <CustomDateTimePicker
                          dateValue={tempDate}
                          timeValue={tempTime}
                          onDateChange={setTempDate}
                          onTimeChange={setTempTime}
                          dateLabel="Follow-up Date"
                          timeLabel="Follow-up Time (Optional)"
                          themeColor="emerald"
                        />
                        <div className="flex justify-end items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!tempDate) {
                                toast.error("Please pick a valid date");
                                return;
                              }
                              saveFollowupSnapshot();
                              handleChange("callbackDate", tempDate);
                              handleChange("callbackTime", tempTime);
                              handleChange("callbackStatus", "pending");
                              setIsAddingNext(false);
                              toast.success(`Next follow-up scheduled for ${formatFollowupDate(tempDate)}`);
                            }}
                            className="px-3.5 py-1.5 bg-indigo-600 text-white font-extrabold text-xs rounded-lg flex items-center gap-1"
                          >
                            <Plus size={13} /> Confirm New Follow-up
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsAddingNext(false)}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-emerald-200/80 flex justify-end items-center gap-2">
                        <button
                          type="button"
                          onClick={handleUndoFollowup}
                          className="py-1.5 px-2.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg flex items-center gap-1"
                          title="Undo completion and restore follow-up"
                        >
                          <Undo2 size={12} /> Undo
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const today = getLocalDateString();
                            setTempDate(today);
                            setTempTime("");
                            setIsAddingNext(true);
                          }}
                          className="py-1.5 px-3 bg-indigo-600 text-white font-extrabold text-xs rounded-lg flex items-center gap-1.5"
                        >
                          <Plus size={14} /> ＋ Add Next Follow-up
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* CASE C: Cancelled Follow-up */}
                {isFollowupCancelled && (
                  <div className="space-y-2.5 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="flex items-center gap-2 text-slate-700 font-extrabold text-xs">
                      <X size={15} className="text-slate-400" />
                      <span>✕ Cancelled — {formatFollowupDate(edited.callbackDate) || "Follow-up"}</span>
                    </div>

                    {isAddingNext ? (
                      <div className="pt-2 border-t border-slate-200 space-y-2 animate-fade-in">
                        <CustomDateTimePicker
                          dateValue={tempDate}
                          timeValue={tempTime}
                          onDateChange={setTempDate}
                          onTimeChange={setTempTime}
                          dateLabel="Follow-up Date"
                          timeLabel="Follow-up Time (Optional)"
                          themeColor="blue"
                        />
                        <div className="flex justify-end items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!tempDate) {
                                toast.error("Please pick a valid date");
                                return;
                              }
                              saveFollowupSnapshot();
                              handleChange("callbackDate", tempDate);
                              handleChange("callbackTime", tempTime);
                              handleChange("callbackStatus", "pending");
                              setIsAddingNext(false);
                              toast.success(`New follow-up set for ${formatFollowupDate(tempDate)}`);
                            }}
                            className="px-3.5 py-1.5 bg-indigo-600 text-white font-extrabold text-xs rounded-lg flex items-center gap-1"
                          >
                            <Plus size={13} /> Confirm New Follow-up
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsAddingNext(false)}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-200 flex justify-end items-center gap-2">
                        <button
                          type="button"
                          onClick={handleUndoFollowup}
                          className="py-1.5 px-2.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg flex items-center gap-1"
                          title="Undo cancellation and restore follow-up"
                        >
                          <Undo2 size={12} /> Undo
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const today = getLocalDateString();
                            setTempDate(today);
                            setTempTime("");
                            setIsAddingNext(true);
                          }}
                          className="py-1.5 px-3 bg-indigo-50 border border-indigo-200 text-indigo-700 font-bold text-xs rounded-lg flex items-center gap-1.5"
                        >
                          <Plus size={14} /> ＋ Add Next Follow-up
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* CASE D: No Follow-up set */}
                {!edited.callbackDate && !isFollowupCompleted && !isFollowupCancelled && (
                  <>
                    {isAddingNext ? (
                      <div className="space-y-2.5 p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl animate-fade-in">
                        <div className="text-xs font-extrabold text-indigo-950">Schedule Follow-up</div>
                        <CustomDateTimePicker
                          dateValue={tempDate}
                          timeValue={tempTime}
                          onDateChange={setTempDate}
                          onTimeChange={setTempTime}
                          dateLabel="Follow-up Date"
                          timeLabel="Follow-up Time (Optional)"
                          themeColor="indigo"
                        />
                        <div className="flex justify-end items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (!tempDate) {
                                toast.error("Please pick a valid date");
                                return;
                              }
                              handleChange("callbackDate", tempDate);
                              handleChange("callbackTime", tempTime);
                              handleChange("callbackStatus", "pending");
                              setIsAddingNext(false);
                              toast.success(`Follow-up set for ${formatFollowupDate(tempDate)}`);
                            }}
                            className="px-3.5 py-1.5 bg-indigo-600 text-white font-extrabold text-xs rounded-lg flex items-center gap-1"
                          >
                            <Plus size={13} /> Confirm Follow-up
                          </button>
                          <button
                            type="button"
                            onClick={() => setIsAddingNext(false)}
                            className="px-3 py-1.5 bg-white border border-slate-300 text-slate-700 font-bold text-xs rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const today = getLocalDateString();
                            setTempDate(today);
                            setTempTime("");
                            setIsAddingNext(true);
                          }}
                          className="py-2 px-3.5 bg-indigo-50 border border-indigo-200 text-indigo-700 font-extrabold rounded-lg text-xs flex items-center gap-1.5"
                        >
                          <CalendarDays size={14} className="text-indigo-600" />
                          <span>＋ Schedule Follow-up</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            /* Profile Details Tab */
            <div className="space-y-4">
              <div className="space-y-3">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">PERSONAL INFORMATION</h4>
                
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <User size={11} className="text-emerald-500" /> NAME
                  </label>
                  <input
                    value={edited.Name || ""}
                    onChange={e => handleChange("Name", e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white text-slate-800"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <Phone size={11} className="text-blue-500" /> PHONE *
                  </label>
                  <input
                    value={edited.Phone || ""}
                    onChange={e => handleChange("Phone", e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white text-slate-800"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <Phone size={11} className="text-cyan-500" /> MOBILE
                  </label>
                  <input
                    value={edited.Mobile || ""}
                    onChange={e => handleChange("Mobile", e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white text-slate-800"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <Hash size={11} className="text-purple-500" /> EMAIL
                  </label>
                  <input
                    value={edited.Email || ""}
                    onChange={e => handleChange("Email", e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white text-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">LOCATION INFO</h4>
                
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <MapPin size={11} className="text-red-500" /> CITY *
                  </label>
                  <CityAutofillInput
                    cityValue={edited.City || ""}
                    stateValue={edited.State || ""}
                    onChangeCity={val => handleChange("City", val)}
                    onChangeState={val => handleChange("State", val)}
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 flex items-center gap-1">
                    <MapPin size={11} className="text-amber-500" /> STATE
                  </label>
                  <input
                    value={edited.State || ""}
                    onChange={e => handleChange("State", e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-semibold bg-white text-slate-800"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 4. Modal Footer Bar - Sticky at bottom */}
        <div className="sticky bottom-0 z-30 px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-between shrink-0 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] pb-5 sm:pb-3.5">
          {(!row._isNew && row.id) ? (
            <button
              type="button"
              onClick={handleDelete}
              className="flex items-center gap-1.5 text-xs font-bold text-red-500 hover:text-red-700 transition active:scale-95 py-2 px-2"
            >
              <Trash2 size={16} /> Remove
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            disabled={saving}
            onClick={() => handleSaveAndClose()}
            className="px-8 py-3 bg-[#6366f1] hover:bg-[#4f46e5] active:bg-[#4338ca] text-white font-extrabold text-xs rounded-full shadow-lg shadow-indigo-500/25 transition active:scale-95 flex items-center justify-center gap-2 disabled:opacity-50 ml-auto"
          >
            {saving && <Loader size={14} className="animate-spin text-white" />} Save & Close
          </button>
        </div>
      </div>

      {/* Edit History Modal Overlay */}
      {showEditHistory && (
        <EditHistoryModal
          isOpen={showEditHistory}
          onClose={() => setShowEditHistory(false)}
          edited={edited}
          setEdited={setEdited}
          row={row}
          onSave={onSave}
          calledForField={edited.calledFor || edited["Called For"] || ""}
          sourceField={edited.Source || edited.source || ""}
          attenderId={attenderId}
          onParentClose={onClose}
          onSaveAll={handleSaveAndClose}
          mergedHistory={Array.isArray(edited.history) ? edited.history : []}
        />
      )}
    </div>
  );
}
