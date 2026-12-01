import React from "react";

export const HistoryTimeline = ({
  mergedHistory,
  historyList,
  onChangeHistory
}) => {
  if (!mergedHistory || mergedHistory.length === 0) return null;

  return (
    <div className="space-y-2 max-h-44 overflow-y-auto pr-1 border border-slate-150/70 rounded-xl p-2 bg-slate-50/40 text-xs">
      {[...mergedHistory].reverse().map((h, revIdx) => {
        const origIdx = h.originalIndex;
        const calledForStr = h.calledFor || h.called_for || h["Called For"] || "";
        const sourceStr = h.callSource || h.source || h.sourse || h.Source || "";
        const callTypeStr = h.callType || h.callDirection || "";

        return (
          <div key={revIdx} className="bg-white/80 rounded-lg p-2 border border-slate-100 text-xs space-y-1 shadow-2xs">
            <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] text-slate-500 font-medium">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-slate-700">
                  {(() => {
                    const timestamp = h.timestamp;
                    const d = timestamp ? (timestamp.toDate ? timestamp.toDate() : (timestamp.seconds ? new Date(timestamp.seconds * 1000) : new Date(timestamp))) : null;
                    return d && !isNaN(d.getTime()) ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
                  })()}
                </span>
                {(() => {
                  const isQueryCall = h.callPurpose === "QUERY" || h.status === "Query" || String(h.callType || h.callDirection || "").toUpperCase() === "QUERY";
                  if (!isQueryCall) {
                    if (!h.status) return null;
                    return (
                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                        h.status === "Interested" ? "bg-indigo-50 text-indigo-700 border border-indigo-200" :
                        h.status === "Reg.Done" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" :
                        h.status === "Previous Program Pending" ? "bg-purple-50 text-purple-700 border border-purple-200" :
                        "bg-slate-100 text-slate-600 border border-slate-200"
                      }`}>
                        {h.status}
                      </span>
                    );
                  }

                  const rawQ = String(h.queryStatus || (h.status !== "Query" ? h.status : "") || "").trim();
                  const isSolved = rawQ === "Query Solved" || rawQ === "Solved";
                  const isAttempting = rawQ === "Attempting Query" || rawQ === "Attempting";
                  const label = isSolved ? "Query [Solved]" : (isAttempting ? "Query [Attempting]" : "Query [Pending]");
                  const badgeStyle = isSolved ? "bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold" : "bg-amber-50 text-amber-800 border border-amber-200 font-semibold";

                  return (
                    <span className={`px-1.5 py-0.2 rounded text-[10px] ${badgeStyle}`}>
                      {label}
                    </span>
                  );
                })()}
                {calledForStr && (
                  <span className="text-slate-600 font-medium text-[10px] truncate max-w-[140px]">
                    • {calledForStr}
                  </span>
                )}
                {sourceStr && (
                  <span className="text-slate-400 text-[10px] truncate max-w-[120px]" title={`Call Source: ${sourceStr}`}>
                    (via {sourceStr})
                  </span>
                )}
                {callTypeStr && (
                  <span className="text-[10px] font-medium uppercase text-slate-400">
                    ({callTypeStr})
                  </span>
                )}
                {Array.isArray(h.groupMembers) && h.groupMembers.length > 0 && (
                  <span
                    title={h.groupMembers.map(m => m?.name || m).filter(Boolean).join(", ")}
                    className="px-1.5 py-0.5 bg-teal-50 text-teal-800 border border-teal-200 rounded text-[10px] font-bold cursor-default"
                  >
                    +{h.groupMembers.length} Group
                  </span>
                )}
              </div>
              <span className="text-slate-500 text-[10px] font-medium ml-auto">
                {h.attenderName || "Attender"}
              </span>
            </div>
            <div className="w-full text-sm font-medium text-slate-700 leading-snug select-text pt-0.5">
              {(h.remark || h.queryDetails) ? (
                <span>{h.remark || h.queryDetails}</span>
              ) : (
                <span className="text-slate-400 italic text-xs">No note logged...</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default HistoryTimeline;
