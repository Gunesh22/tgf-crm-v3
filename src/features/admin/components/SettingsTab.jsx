import React, { useState, useEffect, useRef } from "react";
import { toast } from "react-hot-toast";
import { 
  ShieldCheck, Tag, HelpCircle, Loader, Archive, PhoneCall, PhoneOff, GitBranch, AlertTriangle
} from "lucide-react";
import { OptionsManagerCard } from "./OptionsManagerCard";
import { WhatsAppTemplatesCard } from "./WhatsAppTemplatesCard";
import CompulsoryFieldBypassCard from "./CompulsoryFieldBypassCard";
import { SettingsSubnav } from "./SettingsSubnav";
import { AdminPasswordCard } from "./AdminPasswordCard";
import { StatusClassificationCard } from "./StatusClassificationCard";
import VisualWorkflowModal from "./VisualWorkflowModal";
import { AddStatusCategorizationModal } from "./AddStatusCategorizationModal";
import { VoiceCorrectionsCard } from "./VoiceCorrectionsCard";
import { 
  getSettingsOptions, 
  updateCallCenterOptions,
  subscribeToSettingsOptions,
  getActiveCacheMonths,
  getLockedMonthlyReports,
  DEFAULT_CONNECTED_STATUSES,
  DEFAULT_NOT_CONNECTED_STATUSES,
  DEFAULT_SALES_OUTCOME_OPTIONS,
  DEFAULT_WHATSAPP_TEMPLATES
} from "../../../lib/db";
import { 
  updateDynamicOptions,
  CALLED_FOR_OPTIONS,
  SOURCE_OPTIONS,
  resolveLeadOriginOptions,
  resolveCurrentSourceOptions
} from "../../attender/utils";

export default function SettingsTab() {
  const [options, setOptions] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeMonths, setActiveMonths] = useState([]);
  const [lockedMonths, setLockedMonths] = useState([]);
  const [isLoadingMonths, setIsLoadingMonths] = useState(false);
  const [draggedItem, setDraggedItem] = useState(null);
  const [dragOverCategory, setDragOverCategory] = useState(null);
  const [addStatusModal, setAddStatusModal] = useState(null);
  const [classificationSearch, setClassificationSearch] = useState("");
  const [activeSection, setActiveSection] = useState("security");
  const [showVisualWorkflowModal, setShowVisualWorkflowModal] = useState(false);
  const isClickingRef = useRef(false);

  useEffect(() => {
    loadOptions();
    loadMonths();

    const unsub = subscribeToSettingsOptions((newSettings) => {
      if (newSettings && typeof newSettings === "object") {
        setOptions(prev => ({ ...(prev || {}), ...newSettings }));
      }
    });
    return () => unsub();
  }, []);

  const sectionIds = ["security", "call-center", "whatsapp-templates", "status-rules", "status-stage-mapping", "call-classification", "data-management", "voice-corrections"];

  useEffect(() => {
    if (isLoading) return;

    const findScrollContainer = () =>
      document.querySelector("main .overflow-y-auto") ||
      document.querySelector(".overflow-y-auto") ||
      null;

    const container = findScrollContainer();

    const observerOptions = {
      root: container,
      rootMargin: "-20% 0px -60% 0px",
      threshold: 0.01
    };

    const handleIntersect = (entries) => {
      if (isClickingRef.current) return;

      const visible = entries.filter((e) => e.isIntersecting);
      if (visible.length > 0) {
        visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        setActiveSection(visible[0].target.id);
      }
    };

    const observer = new IntersectionObserver(handleIntersect, observerOptions);

    sectionIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    });

    return () => observer.disconnect();
  }, [isLoading]);

  const loadOptions = async () => {
    // 1. Instantly render from local cache if available (0ms delay)
    try {
      const cached = await getSettingsOptions();
      if (cached) {
        setOptions(cached);
        updateDynamicOptions(cached);
        setIsLoading(false);
      }
    } catch (e) {}

    // 2. Force fresh differential sync in the background to ensure ground truth
    try {
      const freshData = await getSettingsOptions({ forceRefresh: true });
      if (freshData) {
        setOptions(freshData);
        updateDynamicOptions(freshData);
      }
    } catch (err) {
      console.error("Settings background sync failed:", err);
      if (!options) {
        toast.error("Failed to load settings: " + err.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const loadMonths = async () => {
    setIsLoadingMonths(true);
    try {
      const active = await getActiveCacheMonths();
      const locked = await getLockedMonthlyReports();
      setActiveMonths(active);
      setLockedMonths(locked);
    } catch (err) {
      console.error("Failed to load months:", err);
    } finally {
      setIsLoadingMonths(false);
    }
  };

  const handleOptionChange = async (type, action, val, newVal) => {
    const key =
      type === "salesOutcome"
        ? "salesOutcomeOptions"
        : type === "status"
        ? "statusOptions"
        : type === "leadOrigin"
        ? "leadOriginOptions"
        : type === "currentSource"
        ? "currentSourceOptions"
        : type === "source"
        ? "sourceOptions"
        : "calledForOptions";

    const current =
      type === "salesOutcome"
        ? (options?.salesOutcomeOptions || DEFAULT_SALES_OUTCOME_OPTIONS)
        : type === "leadOrigin"
        ? resolveLeadOriginOptions(options)
        : type === "currentSource"
        ? resolveCurrentSourceOptions(options)
        : type === "source"
        ? (options?.sourceOptions || SOURCE_OPTIONS)
        : type === "calledFor"
        ? (options?.calledForOptions || CALLED_FOR_OPTIONS)
        : (options?.[key] || []);
    
    let updated;
    if (action === "delete") {
      if ((type === "status" || type === "salesOutcome") && ["Reg.Done", "NA"].includes(val)) {
        toast.error(`Cannot delete required status: ${val}`);
        return;
      }
      updated = current.filter(x => x !== val);
    } else if (action === "rename") {
      if (!newVal || !newVal.trim()) {
        toast.error("Option name cannot be empty!");
        return;
      }
      const trimmedNew = newVal.trim();
      if (val === trimmedNew) return;
      if (current.includes(trimmedNew)) {
        toast.error("Option name already exists!");
        return;
      }
      if ((type === "status" || type === "salesOutcome") && ["Reg.Done", "NA"].includes(val)) {
        toast.error(`Cannot rename required status: ${val}`);
        return;
      }
      updated = current.map(x => (x === val ? trimmedNew : x));
    } else {
      if (!val || !val.trim()) return;
      const trimmedVal = val.trim();
      if (current.includes(trimmedVal)) {
        toast.error("Option already exists!");
        return;
      }
      if (type === "status") {
        setAddStatusModal(trimmedVal);
        return;
      }
      updated = [...current, trimmedVal];
    }

    let updatePayload = { [key]: updated };

    if (type === "salesOutcome") {
      const currentConn = options?.connectedStatuses || DEFAULT_CONNECTED_STATUSES;
      const currentStatusOpts = options?.statusOptions || [];
      const currentNotConn = options?.notConnectedStatuses || DEFAULT_NOT_CONNECTED_STATUSES;
      const currentOptComp = options?.optionalCompulsoryStatuses || currentNotConn;

      if (action === "delete") {
        updatePayload.connectedStatuses = currentConn.filter(s => s !== val);
        updatePayload.statusOptions = currentStatusOpts.filter(s => s !== val);
        updatePayload.optionalCompulsoryStatuses = currentOptComp.filter(s => s !== val);
      } else if (action === "rename") {
        const trimmedNew = newVal.trim();
        updatePayload.connectedStatuses = currentConn.map(s => (s === val ? trimmedNew : s));
        updatePayload.statusOptions = currentStatusOpts.map(s => (s === val ? trimmedNew : s));
        updatePayload.optionalCompulsoryStatuses = currentOptComp.map(s => (s === val ? trimmedNew : s));
        if (options?.statusStageMapping && options.statusStageMapping[val]) {
          const nextMapping = { ...options.statusStageMapping };
          nextMapping[trimmedNew] = nextMapping[val];
          delete nextMapping[val];
          updatePayload.statusStageMapping = nextMapping;
        }
      } else {
        const trimmedVal = val.trim();
        updatePayload.connectedStatuses = Array.from(new Set([...currentConn, trimmedVal]));
        updatePayload.statusOptions = Array.from(new Set([...currentStatusOpts, trimmedVal]));
      }
    } else if (type === "status") {
      const currentConn = options?.connectedStatuses || DEFAULT_CONNECTED_STATUSES;
      const currentNotConn = options?.notConnectedStatuses || DEFAULT_NOT_CONNECTED_STATUSES;
      const currentOptComp = options?.optionalCompulsoryStatuses || currentNotConn;

      if (action === "delete") {
        updatePayload.connectedStatuses = currentConn.filter(s => s !== val);
        updatePayload.notConnectedStatuses = currentNotConn.filter(s => s !== val);
        updatePayload.optionalCompulsoryStatuses = currentOptComp.filter(s => s !== val);
      } else if (action === "rename") {
        const trimmedNew = newVal.trim();
        updatePayload.connectedStatuses = currentConn.map(s => (s === val ? trimmedNew : s));
        updatePayload.notConnectedStatuses = currentNotConn.map(s => (s === val ? trimmedNew : s));
        updatePayload.optionalCompulsoryStatuses = currentOptComp.map(s => (s === val ? trimmedNew : s));
      }
    }

    try {
      await updateCallCenterOptions(updatePayload);
      setOptions(prev => ({
        ...prev,
        ...updatePayload
      }));
      updateDynamicOptions(updatePayload);
      toast.success(
        action === "rename"
          ? "Option renamed successfully!"
          : action === "delete"
          ? "Option deleted successfully!"
          : "Option added successfully!"
      );
    } catch (err) {
      console.error(err);
      toast.error("Failed to update option: " + err.message);
    }
  };

  const confirmAddStatus = async (category) => {
    if (!addStatusModal) return;
    const newStatusName = addStatusModal;
    setAddStatusModal(null);

    const currentStatusOptions = options?.statusOptions || [];
    const updatedStatusOptions = [...currentStatusOptions, newStatusName];

    let updatePayload = {
      statusOptions: updatedStatusOptions
    };

    let categoryMsg = "added as Not Assigned.";
    if (category === "connected") {
      const currentConn = options?.connectedStatuses || DEFAULT_CONNECTED_STATUSES;
      updatePayload.connectedStatuses = Array.from(new Set([...currentConn, newStatusName]));
      categoryMsg = "added & categorized as Connected.";
    } else if (category === "notConnected") {
      const currentNotConn = options?.notConnectedStatuses || DEFAULT_NOT_CONNECTED_STATUSES;
      const currentOptComp = options?.optionalCompulsoryStatuses || currentNotConn;
      updatePayload.notConnectedStatuses = Array.from(new Set([...currentNotConn, newStatusName]));
      updatePayload.optionalCompulsoryStatuses = Array.from(new Set([...currentOptComp, newStatusName]));
      categoryMsg = "added & categorized as Not Connected (Compulsory fields optional).";
    }

    try {
      await updateCallCenterOptions(updatePayload);
      setOptions(prev => ({
        ...prev,
        ...updatePayload
      }));
      updateDynamicOptions(updatePayload);
      toast.success(`Status "${newStatusName}" ${categoryMsg}`);
    } catch (err) {
      console.error(err);
      toast.error("Failed to add status option: " + err.message);
    }
  };

  const handleMoveStatus = async (status, fromCategory, toCategory) => {
    if (fromCategory === toCategory) return;

    const currentConn = options?.connectedStatuses || DEFAULT_CONNECTED_STATUSES;
    const currentNotConn = options?.notConnectedStatuses || DEFAULT_NOT_CONNECTED_STATUSES;

    let newConn = currentConn.filter(s => s !== status);
    let newNotConn = currentNotConn.filter(s => s !== status);

    if (toCategory === "connected") {
      newConn.push(status);
    } else if (toCategory === "notConnected") {
      newNotConn.push(status);
    }

    const updatePayload = {
      connectedStatuses: newConn,
      notConnectedStatuses: newNotConn
    };

    try {
      await updateCallCenterOptions(updatePayload);
      setOptions(prev => ({
        ...prev,
        ...updatePayload
      }));
      updateDynamicOptions(updatePayload);
      const label = toCategory === "connected" ? "Connected Calls (Compulsory Fields Required)" : toCategory === "notConnected" ? "Not Connected Calls (Compulsory Fields Optional)" : "Not Assigned";
      toast.success(`Moved "${status}" to ${label}`);
    } catch (err) {
      console.error(err);
      toast.error("Failed to update status categorization: " + err.message);
    }
  };

  if (isLoading) {
    return (
      <div className="h-full flex items-center justify-center">
        <Loader size={32} className="text-indigo-500 animate-spin" />
      </div>
    );
  }

  const allDefaultStatuses = [...DEFAULT_CONNECTED_STATUSES, ...DEFAULT_NOT_CONNECTED_STATUSES];
  const currentStatusOptions = options?.statusOptions || allDefaultStatuses;
  const statusOptionsSet = new Set(currentStatusOptions);
  const rawConn = options?.connectedStatuses || DEFAULT_CONNECTED_STATUSES;
  const rawNotConn = options?.notConnectedStatuses || DEFAULT_NOT_CONNECTED_STATUSES;

  const connectedList = rawConn.filter(s => statusOptionsSet.has(s));
  const notConnectedList = rawNotConn.filter(s => statusOptionsSet.has(s));

  const connectedSet = new Set(connectedList);
  const notConnectedSet = new Set(notConnectedList);

  const unassignedList = currentStatusOptions.filter(
    s => !connectedSet.has(s) && !notConnectedSet.has(s)
  );

  const searchLower = classificationSearch.trim().toLowerCase();
  const displayConnectedList = connectedList.filter(s => s.toLowerCase().includes(searchLower));
  const displayNotConnectedList = notConnectedList.filter(s => s.toLowerCase().includes(searchLower));
  const displayUnassignedList = unassignedList.filter(s => s.toLowerCase().includes(searchLower));

  const handleSaveWhatsappTemplates = async (updatedTemplates) => {
    try {
      await updateCallCenterOptions({ whatsappTemplates: updatedTemplates });
      setOptions((prev) => ({
        ...prev,
        whatsappTemplates: updatedTemplates
      }));
    } catch (err) {
      console.error(err);
      throw err;
    }
  };



  const scrollToSection = (id) => {
    setActiveSection(id);
    isClickingRef.current = true;

    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    setTimeout(() => {
      isClickingRef.current = false;
    }, 800);
  };

  const handleUpdateAttemptingThreshold = async (val) => {
    const num = parseInt(val, 10);
    if (isNaN(num) || num < 1) return;
    try {
      await updateCallCenterOptions({ attemptingCallThreshold: num });
      setOptions(prev => ({ ...(prev || {}), attemptingCallThreshold: num }));
      if (typeof window !== "undefined") {
        localStorage.setItem("admin_attempting_call_threshold", String(num));
      }
      toast.success(`Attempting threshold set to ${num} calls`);
    } catch (e) {
      toast.error("Failed to update threshold");
    }
  };

  const sectionTitles = {
    security: { title: "Security & Master Password", desc: "Manage administrative access, authentication credentials, and security settings." },
    "call-center": { title: "Call Center Options", desc: "Configure global dropdown options for Program (Called For), Source (Lead Origin / Current Source), and Connected Outcome." },
    "whatsapp-templates": { title: "WhatsApp Message Templates", desc: "Customize quick message templates used by attenders when sending WhatsApp messages." },
    "status-rules": { title: "Status Rules & Compulsory Fields", desc: "Configure which fields are required when an attender logs a specific call status." },
    "status-stage-mapping": { title: "Pipeline & Stage Workflow", desc: "Configure visual sales pipeline stages, connection flows, and call outcome routing." },
    "call-classification": { title: "Call Classification (Drag & Drop)", desc: "Classify statuses into Connected, Not Connected, or Unassigned categories for reporting." },
    "data-management": { title: "Data Management & Historical Logs", desc: "Manage monthly log archives, raw database purges, and historical snapshots." }
  };

  const currentSection = sectionTitles[activeSection] || sectionTitles.security;

  return (
    <div className="bg-[#F6F8FB] min-h-screen p-4 md:p-6 pb-24 space-y-6">
      <div className="max-w-[1240px] mx-auto space-y-4">
        {/* Compact Settings Navigation Bar */}
        <SettingsSubnav
          activeSection={activeSection}
          onSelectSection={scrollToSection}
        />

        {/* Page & Active Section Header */}
        <div className="pt-0 pb-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 tracking-wide">
            <span>Settings</span>
            <span className="text-[#98A2B3]">/</span>
            <span className="text-[#172033]">{currentSection.title}</span>
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-[#172033] tracking-tight mt-1">
            {currentSection.title}
          </h1>
          <p className="text-xs md:text-sm text-[#667085] mt-0.5 font-medium max-w-2xl leading-relaxed">
            {currentSection.desc}
          </p>
        </div>

        {/* Section 1: Security */}
        <div 
          id="security" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-4"
        >
          <AdminPasswordCard highlighted={false} />
        </div>

        {/* Section 2: Call Center Options */}
        <div 
          id="call-center" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-5"
        >
          <div className="flex items-center gap-3 border-b border-[#E4E7EC] pb-4">
            <div className="w-8 h-8 rounded-md bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#172033]">Call Center Options</h3>
              <p className="text-xs text-[#667085] mt-0.5">Configure global dropdown options matching the Edit Modal: Program (Called For), Lead Origin, Current Source, and Connected Outcome.</p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            <OptionsManagerCard
              title="Program (Called For)"
              subtitle="Modal: PROGRAM (CALLED FOR)"
              icon={HelpCircle}
              options={options?.calledForOptions || CALLED_FOR_OPTIONS}
              onAdd={(val) => handleOptionChange("calledFor", "add", val)}
              onDelete={(val) => handleOptionChange("calledFor", "delete", val)}
              onRename={(oldVal, newVal) => handleOptionChange("calledFor", "rename", oldVal, newVal)}
            />
            <OptionsManagerCard
              title="Lead Origin Options"
              subtitle="Modal: LEAD ORIGIN"
              icon={GitBranch}
              options={resolveLeadOriginOptions(options)}
              onAdd={(val) => handleOptionChange("leadOrigin", "add", val)}
              onDelete={(val) => handleOptionChange("leadOrigin", "delete", val)}
              onRename={(oldVal, newVal) => handleOptionChange("leadOrigin", "rename", oldVal, newVal)}
            />
            <OptionsManagerCard
              title="Current Source Options"
              subtitle="Modal: CURRENT SOURCE (+ Lead Tags)"
              icon={Tag}
              options={resolveCurrentSourceOptions(options)}
              onAdd={(val) => handleOptionChange("currentSource", "add", val)}
              onDelete={(val) => handleOptionChange("currentSource", "delete", val)}
              onRename={(oldVal, newVal) => handleOptionChange("currentSource", "rename", oldVal, newVal)}
            />
            <OptionsManagerCard
              title="Connected Outcome"
              subtitle="Modal: CONNECTED OUTCOME"
              icon={ShieldCheck}
              options={options?.salesOutcomeOptions || DEFAULT_SALES_OUTCOME_OPTIONS}
              onAdd={(val) => handleOptionChange("salesOutcome", "add", val)}
              onDelete={(val) => handleOptionChange("salesOutcome", "delete", val)}
              onRename={(oldVal, newVal) => handleOptionChange("salesOutcome", "rename", oldVal, newVal)}
            />
          </div>
        </div>

        {/* Section 3: WhatsApp Message Templates */}
        <div 
          id="whatsapp-templates" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-4"
        >
          <WhatsAppTemplatesCard
            templates={options?.whatsappTemplates || DEFAULT_WHATSAPP_TEMPLATES}
            onSaveTemplates={handleSaveWhatsappTemplates}
          />
        </div>

        {/* Section 4: Status Rules */}
        <div 
          id="status-rules" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-4"
        >
          <CompulsoryFieldBypassCard
            options={options}
            setOptions={setOptions}
          />
        </div>

        {/* Section 4b: Pipeline & Stage Workflow */}
        <div 
          id="status-stage-mapping" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                <GitBranch size={20} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#172033] flex items-center gap-2">
                  Pipeline & Stage Workflow
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    Interactive Flow
                  </span>
                </h3>
                <p className="text-xs md:text-sm text-[#667085] mt-1 max-w-xl">
                  Configure and visually manage pipeline stages, transition pathways, and call outcome routing across programs.
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowVisualWorkflowModal(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-semibold rounded-lg shadow-sm hover:shadow transition-all shrink-0 cursor-pointer"
            >
              <GitBranch size={15} />
              <span>Edit Pipeline (Visual Flow)</span>
            </button>
          </div>

          {/* Attempting Contact Call Alert Threshold */}
          <div className="mt-4 pt-4 border-t border-[#E4E7EC] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                <AlertTriangle size={18} />
              </div>
              <div>
                <h4 className="text-sm font-semibold text-[#172033] flex items-center gap-2">
                  Attempting Contact Call Limit
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                    Pipeline Alert
                  </span>
                </h4>
                <p className="text-xs text-[#667085] mt-1 max-w-xl">
                  Flag leads stuck in "2. Attempting Contact" stage when call attempts reach or exceed this limit (default: 5 calls).
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 self-start sm:self-auto shadow-2xs">
              <span className="text-xs font-bold text-slate-600 uppercase tracking-wide">
                Limit:
              </span>
              <div className="flex items-center bg-white border border-slate-200 rounded-md overflow-hidden shadow-2xs">
                <button
                  type="button"
                  onClick={() => {
                    const cur = options?.attemptingCallThreshold || 5;
                    if (cur > 1) handleUpdateAttemptingThreshold(cur - 1);
                  }}
                  className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 font-bold text-sm cursor-pointer transition-colors"
                  title="Decrease threshold by 1"
                >
                  −
                </button>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={options?.attemptingCallThreshold || 5}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (!isNaN(val) && val >= 1) handleUpdateAttemptingThreshold(val);
                  }}
                  className="w-12 h-7 text-center font-bold text-xs text-rose-600 bg-white border-x border-slate-200 focus:outline-none focus:ring-1 focus:ring-rose-500"
                  title="Enter threshold number of calls"
                />
                <button
                  type="button"
                  onClick={() => {
                    const cur = options?.attemptingCallThreshold || 5;
                    handleUpdateAttemptingThreshold(cur + 1);
                  }}
                  className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 font-bold text-sm cursor-pointer transition-colors"
                  title="Increase threshold by 1"
                >
                  +
                </button>
              </div>
              <span className="text-xs font-semibold text-slate-500">calls</span>
            </div>
          </div>
        </div>

        {/* Section 5: Drag & Drop Status Classification */}
        <div 
          id="call-classification" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-4"
        >
          <StatusClassificationCard
            classificationSearch={classificationSearch}
            setClassificationSearch={setClassificationSearch}
            dragOverCategory={dragOverCategory}
            setDragOverCategory={setDragOverCategory}
            draggedItem={draggedItem}
            setDraggedItem={setDraggedItem}
            handleMoveStatus={handleMoveStatus}
            displayConnectedList={displayConnectedList}
            connectedList={connectedList}
            displayNotConnectedList={displayNotConnectedList}
            notConnectedList={notConnectedList}
            displayUnassignedList={displayUnassignedList}
            unassignedList={unassignedList}
          />
        </div>

        {/* Section 6: Data Management */}
        <div 
          id="data-management" 
          className="relative bg-white border border-[#E4E7EC] rounded-xl mb-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] scroll-mt-[90px] p-5 md:p-6 space-y-5"
        >
          <div className="flex items-center gap-3 border-b border-[#E4E7EC] pb-4">
            <div className="w-8 h-8 rounded-md bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
              <Archive size={18} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#172033]">Data Management & Historical Logs</h3>
              <p className="text-xs text-[#667085] mt-0.5 max-w-2xl">
                Historical call logs are automatically locked at the end of each month into static snapshots, and raw entries are purged from the database to optimize space.
              </p>
            </div>
          </div>

          {isLoadingMonths ? (
            <div className="flex items-center gap-2 text-xs text-[#667085] py-4 bg-white rounded-[10px] border border-[#E4E7EC] p-5">
              <Loader size={14} className="animate-spin text-blue-600" />
              Loading historical months...
            </div>
          ) : (
            <div className="bg-white border border-[#E4E7EC] rounded-[10px] overflow-hidden shadow-[0_1px_3px_rgba(16,24,40,0.04),0_1px_2px_rgba(16,24,40,0.02)]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#FAFBFD] border-b border-[#E4E7EC] text-[#667085] font-semibold uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 px-4">Month</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7EC]/60">
                  {activeMonths.map(month => (
                    <tr key={month} className="hover:bg-[#F8FAFC] transition-colors duration-150">
                      <td className="py-2.5 px-4 font-semibold text-[#172033] text-[13px]">{month}</td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80">
                          Active Month
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#667085] text-[12px]">Live logs. Will be archived automatically at the end of the month.</td>
                    </tr>
                  ))}

                  {lockedMonths.map(item => (
                    <tr key={item.id} className="hover:bg-[#F8FAFC] transition-colors duration-150">
                      <td className="py-2.5 px-4 font-semibold text-[#172033] text-[13px]">{item.month}</td>
                      <td className="py-2.5 px-4">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                          Archived & Locked
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-[#667085] text-[12px]">
                        Locked automatically by {item.lockedBy || "System"} on {item.lockedAt ? new Date(item.lockedAt).toLocaleDateString() : "month end"}. Contains {item.contactCount} contacts in {item.parts || 1} part(s). Raw logs purged.
                      </td>
                    </tr>
                  ))}

                  {activeMonths.length === 0 && lockedMonths.length === 0 && (
                    <tr>
                      <td colSpan="3" className="py-8 text-center text-[#98A2B3] font-medium">
                        No historical months found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Voice Corrections Review (TejSevak + TGF CRM) */}
        <VoiceCorrectionsCard />

        {/* New Status Categorization Modal */}
        <AddStatusCategorizationModal
          addStatusModal={addStatusModal}
          confirmAddStatus={confirmAddStatus}
        />

        {/* Visual Workflow Pipeline Modal */}
        {showVisualWorkflowModal && (
          <VisualWorkflowModal
            isOpen={showVisualWorkflowModal}
            onClose={() => setShowVisualWorkflowModal(false)}
            options={options}
            onSaveOptions={updateCallCenterOptions}
          />
        )}
      </div>
    </div>
  );
}
