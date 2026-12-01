import React from "react";

export const GROUP_ROW_HIGHLIGHT =
  "bg-teal-50/40 hover:bg-teal-50/80 border-l-2 border-l-teal-400";

export function getGroupRowClass(isGroupMember, defaultHover = "hover:bg-slate-50") {
  return isGroupMember ? GROUP_ROW_HIGHLIGHT : defaultHover;
}

export function GroupMemberBadge({ isGroupMember }) {
  if (!isGroupMember) return null;
  return (
    <span className="shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded bg-teal-100/80 text-teal-800 border border-teal-200">
      Group
    </span>
  );
}

export function GroupViaLabel({ isGroupMember, primaryContactName, className = "" }) {
  if (!isGroupMember || !primaryContactName) return null;
  return (
    <span className={`font-sans text-slate-400 ${className}`}>
      · via {primaryContactName}
    </span>
  );
}
