import React, { useEffect, useMemo, useState } from "react";
import { Check, Copy, Mic, RefreshCw, X } from "lucide-react";
import {
  fetchVoiceCorrections,
  MAX_VOICE_CORRECTIONS,
  reviewVoiceCorrection,
  VOICE_CORRECTIONS_VERSION,
} from "../../../lib/voiceCorrectionService";
import { fetchVoiceUsage } from "../../../lib/voiceUsageService";

export function VoiceCorrectionsCard() {
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("pending");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [storageSource, setStorageSource] = useState("local");
  const [limit, setLimit] = useState(MAX_VOICE_CORRECTIONS);
  const [version, setVersion] = useState(VOICE_CORRECTIONS_VERSION);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [usageItems, setUsageItems] = useState([]);
  const [usageFilter, setUsageFilter] = useState("all");

  const load = async () => {
    setLoading(true);
    try {
      const [res, usage] = await Promise.all([
        fetchVoiceCorrections(),
        fetchVoiceUsage(),
      ]);
      setItems(res.items);
      setStorageSource(res.source);
      setLimit(res.limit);
      setVersion(res.version);
      setUsageItems(usage);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const counts = useMemo(
    () => ({
      pending: items.filter((i) => i.status === "pending").length,
      approved: items.filter((i) => i.status === "approved").length,
      dismissed: items.filter((i) => i.status === "dismissed").length,
    }),
    [items]
  );

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (filter !== "all" && item.status !== filter) return false;
      if (sourceFilter !== "all") {
        const sources = Array.isArray(item.sources) ? item.sources : ["tejsevak"];
        if (!sources.includes(sourceFilter)) return false;
      }
      return true;
    });
  }, [items, filter, sourceFilter]);

  const handleReview = async (id, status) => {
    const next = await reviewVoiceCorrection(id, status);
    setItems(next);
  };

  const handleCopyApproved = async () => {
    const approved = items.filter((i) => i.status === "approved");
    if (approved.length === 0) return;
    const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const text = approved
      .map((i) => `{ english: '${esc(i.correctedTo)}', devanagari: ['${esc(i.devanagari)}'] },`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div id="voice-corrections" className="scroll-mt-16 bg-white border border-[#E4E7EC] rounded-xl shadow-[0_1px_2px_rgba(16,24,40,0.03)] overflow-hidden">
      <div className="px-5 py-4 border-b border-[#E4E7EC] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center shrink-0">
            <Mic size={18} />
          </div>
          <div>
            <h3 className="text-[15px] font-semibold text-[#172033]">
              Voice Corrections Review
            </h3>
            <p className="text-[12px] text-[#667085]">
              Collects manual word fixes from both <strong>TejSevak</strong> and <strong>TGF CRM</strong>. Nothing is auto-approved or auto-applied.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#667085]">
          <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-[#E4E7EC] tabular-nums">
            v{version} · {items.length}/{limit} · {storageSource === "cloud" ? "MongoDB" : "Local"}
          </span>
        </div>
      </div>

      <div className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "pending", label: `Pending (${counts.pending})` },
              { id: "approved", label: `Approved (${counts.approved})` },
              { id: "dismissed", label: `Dismissed (${counts.dismissed})` },
              { id: "all", label: `All (${items.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-colors cursor-pointer ${
                  filter === tab.id
                    ? "bg-[#2563EB] border-[#2563EB] text-white"
                    : "bg-white border-[#E4E7EC] text-[#667085] hover:bg-slate-50"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-[#E4E7EC] bg-white text-[12px] text-[#344054] font-medium cursor-pointer"
            >
              <option value="all">Both Apps</option>
              <option value="tejsevak">TejSevak</option>
              <option value="tgf_crm">TGF CRM</option>
            </select>
            {counts.approved > 0 && (
              <button
                type="button"
                onClick={handleCopyApproved}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#C6DFD0] bg-[#EBF3EE] text-[12px] font-semibold text-[#1F5E3B] cursor-pointer"
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? "Copied" : "Copy Approved"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E7EC] bg-white text-[12px] font-medium text-[#344054] hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#D0D5DD] bg-[#F8FAFC] px-4 py-6 text-center text-[13px] text-[#667085]">
            No {filter === "all" ? "" : `${filter} `}voice corrections logged yet.
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
            {filtered.map((item) => {
              const sources = Array.isArray(item.sources) ? item.sources : ["tejsevak"];
              return (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                      <span className="font-semibold text-[#172033]">{item.devanagari}</span>
                      <span className="text-[#98A2B3] line-through">{item.voiceOutput}</span>
                      <span className="text-[#667085]">→</span>
                      <span className="font-semibold text-[#1F5E3B]">{item.correctedTo}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-[#344054] text-[10px] font-semibold tabular-nums">
                        {item.count}×
                      </span>
                      {sources.includes("tejsevak") && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                          TejSevak
                        </span>
                      )}
                      {sources.includes("tgf_crm") && (
                        <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-semibold">
                          TGF CRM
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#667085] mt-0.5 truncate">
                      {(item.reporters || []).join(", ")}
                      {item.status !== "pending" ? ` · ${item.status}` : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.status !== "approved" && (
                      <button
                        type="button"
                        onClick={() => handleReview(item.id, "approved")}
                        title="Approve"
                        aria-label="Approve"
                        className="w-8 h-8 flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Check size={15} />
                      </button>
                    )}
                    {item.status !== "dismissed" && (
                      <button
                        type="button"
                        onClick={() => handleReview(item.id, "dismissed")}
                        title="Dismiss"
                        aria-label="Dismiss"
                        className="w-8 h-8 flex items-center justify-center rounded-lg border border-[#E4E7EC] bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <X size={15} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-4 border-t border-[#E4E7EC] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h4 className="text-[13px] font-semibold text-[#172033]">Voice Usage</h4>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-[#E4E7EC] text-[11px] font-semibold text-[#475467] tabular-nums">
                {usageItems.filter((u) => u.usedVoice).length} used / {usageItems.length} total
              </span>
            </div>
            <div className="flex items-center gap-1">
              {[
                { id: "all", label: "All" },
                { id: "used", label: "Used" },
                { id: "unused", label: "Not Used" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setUsageFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                    usageFilter === tab.id
                      ? "bg-[#172033] text-white border-[#172033]"
                      : "bg-white text-[#475467] border-[#E4E7EC] hover:bg-slate-50"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const rows = usageItems.filter((u) => {
              if (usageFilter === "used") return u.usedVoice;
              if (usageFilter === "unused") return !u.usedVoice;
              return true;
            });
            const fmt = (iso) => {
              if (!iso) return "—";
              try {
                return new Date(iso).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                });
              } catch {
                return "—";
              }
            };
            if (rows.length === 0) {
              return <p className="text-[12px] text-[#667085]">No usage records yet.</p>;
            }
            return (
              <div className="overflow-x-auto border border-[#E4E7EC] rounded-lg">
                <table className="w-full text-[12px] text-left">
                  <thead className="bg-slate-50 text-[#475467] border-b border-[#E4E7EC]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">User</th>
                      <th className="px-3 py-2 font-semibold">App</th>
                      <th className="px-3 py-2 font-semibold">Status</th>
                      <th className="px-3 py-2 font-semibold text-right">Taps</th>
                      <th className="px-3 py-2 font-semibold text-right">Uses</th>
                      <th className="px-3 py-2 font-semibold">Last Voice</th>
                      <th className="px-3 py-2 font-semibold">Last Seen</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E7EC]">
                    {rows.map((u) => (
                      <tr key={u.userKey} className="hover:bg-slate-50/70">
                        <td className="px-3 py-2 font-medium text-[#172033]">{u.attenderName}</td>
                        <td className="px-3 py-2 text-[#475467]">
                          {u.source === "tgf_crm" ? "TGF CRM" : "TejSevak"}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              u.usedVoice
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                            }`}
                          >
                            {u.usedVoice ? "Used" : "Not yet"}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-[#344054]">{u.voiceTaps}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-[#344054]">{u.voiceUses}</td>
                        <td className="px-3 py-2 text-[#667085] whitespace-nowrap">{fmt(u.lastVoiceAt)}</td>
                        <td className="px-3 py-2 text-[#667085] whitespace-nowrap">{fmt(u.lastSeenAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
