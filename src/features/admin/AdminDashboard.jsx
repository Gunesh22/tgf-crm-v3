import React, { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { toast } from "react-hot-toast";
import { Settings, ArrowLeft, ChevronRight, Loader, RefreshCw, Database } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { getPrograms, getAttenders, getSettingsOptions, subscribeToAllCallLogs, subscribeToRegistrations, getRegistrationMonths } from "../../lib/db";
import { updateDynamicOptions } from "../attender/utils";
import { TAB_ITEMS } from "./utils.jsx";
import LottieAnimation from "../../components/ui/LottieAnimation";
import dataResearchAnimation from "../../assets/data_research_analysis.json";

const ImportContacts = lazy(() => import("./ImportContacts"));
const DashboardTab = lazy(() => import("./components/DashboardTab"));
const MonthlyReportTab = lazy(() => import("./components/MonthlyReportTab"));
const ProgramsTab = lazy(() => import("./components/ProgramsTab"));
const AttendersTab = lazy(() => import("./components/AttendersTab"));
const DataEntryTab = lazy(() => import("./components/DataEntryTab"));
const AbhivyaktiTab = lazy(() => import("./components/AbhivyaktiTab"));
const SettingsTab = lazy(() => import("./components/SettingsTab"));
const AllAttendersSheetTab = lazy(() => import("./components/AllAttendersSheetTab"));
const PipelineCallsTab = lazy(() => import("./components/PipelineCallsTab"));
const FunnelReportsTab = lazy(() => import("./components/FunnelReportsTab"));
const CallIntelligenceTab = lazy(() => import("./components/CallIntelligenceTab"));

export default function AdminPanel({ onExit, onAttendersChange }) {
  const { user } = useAuth();
  const isAdmin = Boolean(user && user.role === 'admin');

  const [activeTab, setActiveTab] = useState("dashboard");
  const [programs, setPrograms] = useState([]);
  const [attenders, setAttenders] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [settingsOptions, setSettingsOptions] = useState(() => {
    try {
      const cached = typeof window !== "undefined" ? localStorage.getItem("crm_settings_options_cache") : null;
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch (e) {}
    return null;
  });

  const [callLogs, setCallLogs] = useState([]);
  const [callLogsLoading, setCallLogsLoading] = useState(true);

  const getCurrentMonthKey = () => {
    const d = new Date();
    const yr = d.getFullYear();
    const mn = String(d.getMonth() + 1).padStart(2, "0");
    return `${yr}-${mn}`;
  };

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonthKey);
  const [registrations, setRegistrations] = useState([]);
  const [registrationsLoading, setRegistrationsLoading] = useState(false);
  const [monthOptions, setMonthOptions] = useState([]);

  useEffect(() => {
    if (!isAdmin) return;
    loadAll();
    getSettingsOptions()
      .then((data) => {
        if (data) {
          setSettingsOptions(data);
          updateDynamicOptions(data);
        }
      })
      .catch(() => {});
  }, [isAdmin]);

  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);

  // Hoisted subscription to all call logs (master IndexedDB store + delta sync)
  useEffect(() => {
    if (!isAdmin) return;
    setCallLogsLoading(true);
    const unsubLogs = subscribeToAllCallLogs("ALL", "ALL", (logs, isServerFresh) => {
      setCallLogs(logs);
      if (isServerFresh || Array.isArray(logs)) {
        setCallLogsLoading(false);
      }
    }, refreshTrigger > 0, true);
    return () => {
      if (unsubLogs) unsubLogs();
    };
  }, [isAdmin, refreshTrigger]);

  // Hoisted month loading logic
  useEffect(() => {
    if (!isAdmin) return;
    const loadMonths = async () => {
      try {
        const months = await getRegistrationMonths();
        setMonthOptions(months);
        if (months.length > 0) {
          const currentKey = getCurrentMonthKey();
          if (months.includes(currentKey)) {
            setSelectedMonth(currentKey);
          } else if (!months.includes(selectedMonth)) {
            setSelectedMonth(months[0]);
          }
        }
      } catch (err) {
        console.error("Failed to load registration months", err);
      }
    };
    loadMonths();
  }, [isAdmin]);

  // Hoisted subscription to registrations (master IndexedDB store + delta sync)
  useEffect(() => {
    if (!isAdmin) return;
    setRegistrationsLoading(true);
    const unsubRegs = subscribeToRegistrations("ALL", "ALL", (data) => {
      setRegistrations(data);
      setRegistrationsLoading(false);
    }, refreshTrigger > 0);
    return () => {
      if (unsubRegs) unsubRegs();
    };
  }, [isAdmin, refreshTrigger]);

  // Filter master callLogs and registrations by selectedMonth in memory (0 network bandwidth on month switch)
  const matchesSelectedMonth = (val, monthStr, startMs, endMs) => {
    if (!val) return false;
    if (typeof val === "string") {
      if (val.startsWith(monthStr)) return true;
      const ms = Date.parse(val);
      return !Number.isNaN(ms) && ms >= startMs && ms <= endMs;
    }
    if (val instanceof Date) {
      const ms = val.getTime();
      return !Number.isNaN(ms) && ms >= startMs && ms <= endMs;
    }
    return false;
  };

  const monthCallLogs = useMemo(() => {
    if (!selectedMonth || selectedMonth === "ALL") return callLogs;
    const [y, m] = selectedMonth.split("-").map(v => parseInt(v, 10));
    if (!y || !m) return callLogs;
    const startMs = Date.UTC(y, m - 1, 1, 0, 0, 0);
    const endMs = Date.UTC(y, m, 0, 23, 59, 59, 999);
    return callLogs.filter(c => {
      if (c.monthKey === selectedMonth) return true;
      if (
        matchesSelectedMonth(c.registeredAt, selectedMonth, startMs, endMs) ||
        matchesSelectedMonth(c.createdAt, selectedMonth, startMs, endMs) ||
        matchesSelectedMonth(c.lastCalledAt, selectedMonth, startMs, endMs) ||
        matchesSelectedMonth(c.updatedAt, selectedMonth, startMs, endMs)
      ) {
        return true;
      }
      if (Array.isArray(c.history)) {
        return c.history.some(
          h =>
            matchesSelectedMonth(h.timestamp, selectedMonth, startMs, endMs) ||
            matchesSelectedMonth(h.date, selectedMonth, startMs, endMs) ||
            matchesSelectedMonth(h.createdAt, selectedMonth, startMs, endMs)
        );
      }
      return false;
    });
  }, [callLogs, selectedMonth]);

  const monthRegistrations = useMemo(() => {
    if (!selectedMonth || selectedMonth === "ALL") return registrations;
    const [y, m] = selectedMonth.split("-").map(v => parseInt(v, 10));
    if (!y || !m) return registrations;
    const startMs = Date.UTC(y, m - 1, 1, 0, 0, 0);
    const endMs = Date.UTC(y, m, 0, 23, 59, 59, 999);
    return registrations.filter(r => {
      if (r.monthKey === selectedMonth) return true;
      return (
        matchesSelectedMonth(r.registeredAt, selectedMonth, startMs, endMs) ||
        matchesSelectedMonth(r.evidence?.timestamp, selectedMonth, startMs, endMs) ||
        matchesSelectedMonth(r.createdAt, selectedMonth, startMs, endMs)
      );
    });
  }, [registrations, selectedMonth]);

  const loadAll = async () => {
    try {
      const cachedProgs = localStorage.getItem("admin_programs_cache");
      const cachedAtts = localStorage.getItem("admin_attenders_cache");
      if (cachedProgs && cachedAtts) {
        const p = JSON.parse(cachedProgs);
        const a = JSON.parse(cachedAtts);
        if (Array.isArray(p) && Array.isArray(a) && p.length > 0) {
          setPrograms(p);
          setAttenders(a);
          setIsLoading(false);
        } else {
          setIsLoading(true);
        }
      } else {
        setIsLoading(true);
      }
    } catch (e) {
      setIsLoading(true);
    }

    try {
      const [progs, atts] = await Promise.all([getPrograms(), getAttenders()]);
      setPrograms(progs);
      setAttenders(atts);
    } catch (err) {
      console.error(err);
      toast.error("Failed to load data: " + err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleManualRefresh = async () => {
    setIsRefreshing(true);
    setCallLogsLoading(true);
    const toastId = toast.loading("Clearing cache & fetching fresh data from server...");
    try {
      // Admin IDB cache is removed
      const [progs, atts] = await Promise.all([getPrograms(), getAttenders()]);
      setPrograms(progs);
      setAttenders(atts);

      // Cleanly trigger re-subscription to call logs
      setRefreshTrigger(prev => prev + 1);

      if (onAttendersChange) onAttendersChange();
      setLastSyncedAt(new Date());
      toast.success(`Refreshed ${progs.length} programs & ${atts.length} attenders directly from server!`, { id: toastId });
    } catch (err) {
      console.error(err);
      toast.error("Refresh failed: " + err.message, { id: toastId });
    } finally {
      setIsRefreshing(false);
    }
  };


  const refreshAll = async () => {
    await loadAll();
    if (onAttendersChange) onAttendersChange();
  };

  return (
    <div className="flex flex-col md:flex-row h-screen bg-slate-50 font-sans text-slate-900 overflow-hidden">
      {/* Mobile Top Header */}
      <div className="flex md:hidden flex-col bg-white border-b border-slate-200 shrink-0">
        <div className="flex items-center justify-between p-3 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center text-white">
              <Settings size={16} />
            </div>
            <div>
              <p className="text-slate-900 font-bold text-xs leading-none">Admin Panel</p>
              <p className="text-slate-500 text-[10px] font-medium mt-0.5">TGF Operations V2</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-medium transition disabled:opacity-50 border border-slate-200 cursor-pointer"
              title="Refresh metadata"
            >
              <RefreshCw size={13} className={isRefreshing ? "animate-spin text-indigo-600" : ""} />
              <span>Refresh</span>
            </button>
            <button onClick={onExit} className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-lg text-xs font-medium transition border border-slate-200 cursor-pointer">
              <ArrowLeft size={13} /> Exit
            </button>
          </div>
        </div>
        {/* Horizontal Scrollable Tabs */}
        <div className="flex items-center gap-1 p-2 overflow-x-auto no-scrollbar">
          {TAB_ITEMS.map(item => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all border cursor-pointer ${
                activeTab === item.id
                  ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                  : "text-slate-600 border-transparent hover:bg-slate-100 hover:text-slate-900"
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-60 bg-white border-r border-slate-200 flex-col h-full shrink-0 shadow-xs">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center text-white shadow-xs">
              <Settings size={17} />
            </div>
            <div>
              <p className="text-slate-900 font-bold text-sm leading-none">Admin Panel</p>
              <p className="text-slate-500 text-[10px] font-medium mt-0.5">TGF Management V2</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={handleManualRefresh}
              disabled={isRefreshing}
              className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 hover:text-slate-900 rounded-lg transition border border-slate-200 cursor-pointer"
              title="Refresh Data"
            >
              <RefreshCw size={14} className={isRefreshing ? "animate-spin text-blue-600" : ""} />
            </button>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {TAB_ITEMS.map(item => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all duration-150 cursor-pointer border box-border ${
                  isActive
                    ? "bg-blue-50/90 text-blue-700 border-blue-200/80 shadow-2xs"
                    : "text-slate-600 border-transparent hover:bg-slate-100/80 hover:text-slate-900"
                }`}
              >
                <span className={`transition-colors duration-150 ${isActive ? "text-blue-600" : "text-slate-400"}`}>
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
                <ChevronRight
                  size={13}
                  className={`ml-auto shrink-0 transition-all duration-150 ${
                    isActive ? "text-blue-600 opacity-100 translate-x-0" : "opacity-0 -translate-x-1"
                  }`}
                />
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-100">
          <button onClick={onExit} className="w-full flex items-center gap-2 px-3 py-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg text-xs font-medium transition cursor-pointer">
            <ArrowLeft size={15} /> Back to Portal
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden flex flex-col h-full bg-slate-50">

        <div className="flex-1 overflow-y-auto p-4 md:p-6 lg:p-8">
          {isLoading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 py-12">
              <LottieAnimation animationData={dataResearchAnimation} className="w-40 h-40 sm:w-48 sm:h-48" />
              <p className="text-sm font-bold text-slate-700">Syncing Admin Data Hub…</p>
            </div>
          ) : (
            <Suspense fallback={
              <div className="h-full flex flex-col items-center justify-center gap-2 py-12">
                <Loader className="w-7 h-7 animate-spin text-indigo-600" />
                <p className="text-xs font-medium text-slate-500">Loading module…</p>
              </div>
            }>
            <div key={activeTab} className="animate-tab-fade-in min-h-full">
              {activeTab === "dashboard" && (
                <DashboardTab
                  programs={programs}
                  attenders={attenders}
                  settingsOptions={settingsOptions}
                  callLogs={monthCallLogs}
                  registrations={monthRegistrations}
                  callLogsLoading={callLogsLoading}
                  selectedMonth={selectedMonth}
                  setSelectedMonth={setSelectedMonth}
                  onRefresh={handleManualRefresh}
                />
              )}
              {activeTab === "call-intelligence" && (
                <CallIntelligenceTab
                  callLogs={monthCallLogs}
                  registrations={monthRegistrations}
                  programs={programs}
                  attenders={attenders}
                  settingsOptions={settingsOptions}
                  selectedMonth={selectedMonth}
                  setSelectedMonth={setSelectedMonth}
                  monthOptions={monthOptions}
                  callLogsLoading={callLogsLoading}
                />
              )}
              {activeTab === "presets" && (
                <FunnelReportsTab
                  callLogs={monthCallLogs}
                  programs={programs}
                  attenders={attenders}
                  settingsOptions={settingsOptions}
                />
              )}
              {activeTab === "pipeline-calls" && (
                <PipelineCallsTab
                  callLogs={monthCallLogs}
                  registrations={monthRegistrations}
                  programs={programs}
                  attenders={attenders}
                  settingsOptions={settingsOptions}
                  callLogsLoading={callLogsLoading}
                />
              )}
              {activeTab === "all-attenders" && (
                <AllAttendersSheetTab
                  callLogs={monthCallLogs}
                  attenders={attenders}
                  programs={programs}
                  selectedMonth={selectedMonth}
                  setSelectedMonth={setSelectedMonth}
                  monthOptions={monthOptions}
                  settingsOptions={settingsOptions}
                  callLogsLoading={callLogsLoading && monthCallLogs.length === 0}
                />
              )}
              {activeTab === "monthly" && (
                (callLogsLoading && monthCallLogs.length === 0) ? (
                  <div className="h-full flex flex-col items-center justify-center gap-2 py-12">
                    <LottieAnimation animationData={dataResearchAnimation} className="w-36 h-36 sm:w-44 sm:h-44" />
                    <p className="text-slate-600 font-bold text-xs">Loading analytics database...</p>
                  </div>
                ) : (
                  <MonthlyReportTab
                    programs={programs}
                    attenders={attenders}
                    settingsOptions={settingsOptions}
                    callLogs={monthCallLogs}
                    registrations={monthRegistrations}
                    selectedMonth={selectedMonth}
                    setSelectedMonth={setSelectedMonth}
                  />
                )
              )}
              {activeTab === "programs" && <ProgramsTab programs={programs} attenders={attenders} onReloadPrograms={refreshAll} />}
              {activeTab === "import" && <ImportContacts programs={programs} onImportComplete={refreshAll} />}
              {activeTab === "attenders" && <AttendersTab attenders={attenders} programs={programs} onReloadAttenders={refreshAll} />}
              {activeTab === "data-entry" && <DataEntryTab attenders={attenders} onReloadAttenders={refreshAll} />}
              {activeTab === "abhivyakti" && (
                <AbhivyaktiTab
                  registrations={monthRegistrations}
                  callLogs={monthCallLogs}
                  loading={registrationsLoading || callLogsLoading}
                  selectedMonth={selectedMonth}
                  setSelectedMonth={setSelectedMonth}
                  onRefresh={handleManualRefresh}
                />
              )}
              {activeTab === "settings" && <SettingsTab />}
            </div>
            </Suspense>
          )}
        </div>
      </main>
    </div>
  );
}
