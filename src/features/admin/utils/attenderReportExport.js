const EXCLUDED_ATTENDER_NAMES = ["admin", "super admin", "administrator", "agent"];

const formatRate = (conversions, denominator) => {
  if (!denominator || denominator <= 0) return "0.0%";
  const pct = Math.min(100, (conversions / denominator) * 100);
  return `${pct.toFixed(1)}%`;
};

const resolveAttender = (attenderId, attenderName, attenders = []) => {
  const rawName = String(attenderName || "").trim();
  const normName = rawName.toLowerCase();
  if (EXCLUDED_ATTENDER_NAMES.includes(normName) || String(attenderId || "") === "admin") {
    return null;
  }
  const found = (attenders || []).find(
    (a) => {
      const aId = a.id || a._id;
      return (
        (a.name || "").toLowerCase().trim() === normName ||
        (aId && attenderId && String(aId) === String(attenderId))
      );
    }
  );
  const resolvedId = found ? String(found.id || found._id || normName) : String(attenderId || normName || "unknown");
  const resolvedName = found ? found.name : (rawName || "Unknown");
  if (!resolvedId || resolvedId === "admin" || EXCLUDED_ATTENDER_NAMES.includes(resolvedName.toLowerCase().trim())) {
    return null;
  }
  return { id: resolvedId, name: resolvedName };
};

const isIncomingCallType = (rawType) => {
  const t = String(rawType || "").toLowerCase().trim();
  return t === "incoming" || t === "in" || t.startsWith("incoming") || t.includes("inbound");
};

const createEmptyAttenderSummary = (name) => ({
  name,
  total: 0,
  connected: 0,
  notConnected: 0,
  incoming: 0,
  incomingConnected: 0,
  incomingNotConnected: 0,
  outgoing: 0,
  outgoingConnected: 0,
  outgoingNotConnected: 0,
  salesCalls: 0,
  incomingSales: 0,
  outgoingSales: 0,
  queryCalls: 0,
  incomingQuery: 0,
  outgoingQuery: 0,
  reminderCalls: 0,
  incomingReminder: 0,
  outgoingReminder: 0,
  uniqueLeadsSet: new Set(),
  conversions: 0,
  directConversions: 0,
  sharedConversions: 0,
  teamAssists: 0,
  incomingConversions: 0,
  outgoingConversions: 0
});

const createEmptyBreakdownBucket = ({ attenderId, attenderName, callType, callPurpose, callSource, leadSource, calledFor }) => ({
  attenderId,
  attenderName,
  callType,
  callPurpose,
  callSource,
  leadSource,
  calledFor,
  total: 0,
  connected: 0,
  notConnected: 0,
  incoming: 0,
  outgoing: 0,
  salesCalls: 0,
  queryCalls: 0,
  reminderCalls: 0,
  uniqueLeadsSet: new Set(),
  conversions: 0,
  directConversions: 0,
  sharedConversions: 0,
  teamAssists: 0
});

/**
 * Builds the unified attender-wise summary and granular breakdown rows
 * for a single-sheet Excel export.
 */
export function buildAttenderMasterReportData({
  allAttempts = [],
  programRegistrationsList = [],
  attenders = [],
  getCallPurposeBucket,
  classifyCallStatus,
  sanitizeSource,
  sanitizeCalledFor
}) {
  const summaryMap = {};
  const breakdownMap = {};
  const globalUniqueLeadsSet = new Set();

  // Seed active non-admin attenders so everyone appears even with 0 calls
  (attenders || []).forEach((a) => {
    const norm = (a.name || "").toLowerCase().trim();
    if (a.role !== "admin" && !EXCLUDED_ATTENDER_NAMES.includes(norm)) {
      const id = String(a.id || a._id || norm);
      summaryMap[id] = createEmptyAttenderSummary(a.name);
    }
  });

  const getOrCreateSummary = (resolved) => {
    if (!summaryMap[resolved.id]) {
      summaryMap[resolved.id] = createEmptyAttenderSummary(resolved.name);
    }
    return summaryMap[resolved.id];
  };

  const getOrCreateBucket = (resolved, dims) => {
    const key = [
      resolved.id,
      dims.callType,
      dims.callPurpose,
      dims.callSource,
      dims.leadSource,
      dims.calledFor
    ].join(" ||| ");
    if (!breakdownMap[key]) {
      breakdownMap[key] = createEmptyBreakdownBucket({
        attenderId: resolved.id,
        attenderName: resolved.name,
        ...dims
      });
    }
    return breakdownMap[key];
  };

  // 1. Process all physical call attempts
  const callLogsByAttender = {};
  const callsByAttenderAndContact = {};
  (allAttempts || []).forEach((c) => {
    const resolved = resolveAttender(c.attenderId, c.attenderName, attenders);
    if (!resolved) return;

    const isInc = isIncomingCallType(c.callType);
    const callTypeLabel = isInc ? "Incoming" : "Outgoing";
    const callPurpose = getCallPurposeBucket(c);
    const callSource = sanitizeSource(c.source, "Unspecified");
    const leadSource = sanitizeSource(c.leadOrigin, "Unspecified");
    const calledFor = sanitizeCalledFor(c.calledFor, "Unspecified");
    const statusClass = classifyCallStatus(c.status);
    const isConnected = statusClass === "CONNECTED";
    const isNotConnected = statusClass === "NOT_CONNECTED";

    if (c.contactId) {
      const acKey = `${resolved.id} ||| ${String(c.contactId).trim()}`;
      if (!callsByAttenderAndContact[acKey]) {
        callsByAttenderAndContact[acKey] = [];
      }
      callsByAttenderAndContact[acKey].push({
        callType: callTypeLabel,
        callPurpose,
        callSource,
        leadSource,
        calledFor
      });
    }

    if (!callLogsByAttender[resolved.id]) {
      callLogsByAttender[resolved.id] = [];
    }
    const ts = c.timestamp instanceof Date && !isNaN(c.timestamp.getTime())
      ? c.timestamp
      : (c.timestamp ? new Date(c.timestamp) : null);
    const dateStr = ts && !isNaN(ts.getTime())
      ? `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, "0")}-${String(ts.getDate()).padStart(2, "0")}`
      : "";
    const timeStr = ts && !isNaN(ts.getTime()) ? ts.toLocaleTimeString("en-IN") : "";

    callLogsByAttender[resolved.id].push({
      "Date": dateStr,
      "Time": timeStr,
      "Name": c.contactName || "",
      "Mobile Number": c.contactPhone || "",
      "City": c.contactCity || "",
      "Khoji Type": c.Khoji || "",
      "Called For": calledFor,
      "Lead Origin": leadSource,
      "Current Source": callSource,
      "Call Purpose": callPurpose,
      "Status": c.status || "",
      "Pipeline Stage": c.pipelineStage || c.stage || "",
      "Calls Done": c.totalContactCalls || 1,
      "Call Type": callTypeLabel,
      "Remark": c.remark || ""
    });

    const sum = getOrCreateSummary(resolved);
    sum.total++;
    if (isConnected) sum.connected++;
    else if (isNotConnected) sum.notConnected++;

    if (isInc) {
      sum.incoming++;
      if (isConnected) sum.incomingConnected++;
      else if (isNotConnected) sum.incomingNotConnected++;
    } else {
      sum.outgoing++;
      if (isConnected) sum.outgoingConnected++;
      else if (isNotConnected) sum.outgoingNotConnected++;
    }

    if (callPurpose === "QUERY") {
      sum.queryCalls++;
      if (isInc) sum.incomingQuery++;
      else sum.outgoingQuery++;
    } else if (callPurpose === "REMINDER") {
      sum.reminderCalls++;
      if (isInc) sum.incomingReminder++;
      else sum.outgoingReminder++;
    } else {
      sum.salesCalls++;
      if (isInc) sum.incomingSales++;
      else sum.outgoingSales++;
    }

    if (c.contactId) {
      const cid = String(c.contactId);
      sum.uniqueLeadsSet.add(cid);
      globalUniqueLeadsSet.add(cid);
    }

    const bucket = getOrCreateBucket(resolved, {
      callType: callTypeLabel,
      callPurpose,
      callSource,
      leadSource,
      calledFor
    });
    bucket.total++;
    if (isConnected) bucket.connected++;
    else if (isNotConnected) bucket.notConnected++;
    if (isInc) bucket.incoming++;
    else bucket.outgoing++;
    if (callPurpose === "QUERY") bucket.queryCalls++;
    else if (callPurpose === "REMINDER") bucket.reminderCalls++;
    else bucket.salesCalls++;
    if (c.contactId) bucket.uniqueLeadsSet.add(String(c.contactId));
  });

  // 2. Process canonical registrations / conversions
  const findMatchingCallDims = (attenderId, contactId, fallbackDims) => {
    if (!attenderId || !contactId) return fallbackDims;
    const candidates = callsByAttenderAndContact[`${attenderId} ||| ${String(contactId).trim()}`];
    if (!candidates || candidates.length === 0) return fallbackDims;

    // Only match to SALES calls so conversions are never hidden in QUERY/REMINDER tables
    return (
      candidates.find(
        (d) => d.callPurpose === "SALES" && d.calledFor === fallbackDims.calledFor && d.callType === fallbackDims.callType
      ) ||
      candidates.find((d) => d.callPurpose === "SALES" && d.calledFor === fallbackDims.calledFor) ||
      candidates.find((d) => d.callPurpose === "SALES") ||
      fallbackDims
    );
  };

  const registrationsByAttender = {};
  const addRegToAttender = (attId, regRow) => {
    if (!registrationsByAttender[attId]) {
      registrationsByAttender[attId] = [];
    }
    registrationsByAttender[attId].push(regRow);
  };

  (programRegistrationsList || []).forEach((reg) => {
    const ownerName = (reg.leadOwnerName || reg.attenderName || reg.attender || reg.assignedTo || "").trim() || "Unknown Attender";
    const ownerId = reg.leadOwnerId || reg.attenderId;
    const resolved = resolveAttender(ownerId, ownerName, attenders);

    const isInc = isIncomingCallType(reg.callType || reg.type);
    const callTypeLabel = isInc ? "Incoming" : "Outgoing";
    const callPurpose = "SALES";
    const callSource = sanitizeSource(reg.source, "Unspecified");
    const leadSource = sanitizeSource(reg.leadOrigin, "Unspecified");
    const calledFor = sanitizeCalledFor(reg.calledFor || reg.programName, "Unspecified");

    const ts = reg.timestamp instanceof Date && !isNaN(reg.timestamp.getTime())
      ? reg.timestamp
      : (reg.timestamp ? new Date(reg.timestamp) : null);
    const dateStr = ts && !isNaN(ts.getTime())
      ? ts.toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })
      : "N/A";

    const baseRegRow = {
      "Name": reg.contactName || "Unnamed",
      "Phone": reg.contactPhone || "No Phone",
      "Registration Type": reg.isGroupMember ? "Group Member" : "Primary",
      "Attribution": reg.isSharedConversion ? "Shared (Lead Owner)" : "Direct",
      "Call Type": callTypeLabel,
      "Current Source": callSource,
      "Lead Origin": leadSource,
      "Called For": calledFor,
      "Date & Time": dateStr,
      "Remarks": reg.remark || ""
    };

    const fallbackDims = {
      callType: callTypeLabel,
      callPurpose,
      callSource,
      leadSource,
      calledFor
    };

    if (resolved) {
      const sum = getOrCreateSummary(resolved);
      sum.conversions++;
      if (reg.isSharedConversion) sum.sharedConversions++;
      else sum.directConversions++;
      if (isInc) sum.incomingConversions++;
      else sum.outgoingConversions++;

      const bucketDims = findMatchingCallDims(resolved.id, reg.contactId, fallbackDims);
      const bucket = getOrCreateBucket(resolved, bucketDims);
      bucket.conversions++;
      if (reg.isSharedConversion) bucket.sharedConversions++;
      else bucket.directConversions++;

      addRegToAttender(resolved.id, baseRegRow);
    }

    if (reg.isSharedConversion && (reg.convertingAttenderName || reg.convertedBy)) {
      const convName = (reg.convertingAttenderName || reg.convertedBy || "").trim();
      const resolvedConv = resolveAttender(reg.convertingAttenderId, convName, attenders);
      if (resolvedConv) {
        const convSum = getOrCreateSummary(resolvedConv);
        convSum.teamAssists++;

        const convBucketDims = findMatchingCallDims(resolvedConv.id, reg.contactId, fallbackDims);
        const convBucket = getOrCreateBucket(resolvedConv, convBucketDims);
        convBucket.teamAssists++;

        if (!resolved || resolvedConv.id !== resolved.id) {
          addRegToAttender(resolvedConv.id, {
            ...baseRegRow,
            "Attribution": `Team Assist (Owner: ${resolved ? resolved.name : ownerName})`
          });
        }
      }
    }
  });

  // 3. Build Part 1 Summary Rows
  const sortedSummaries = Object.entries(summaryMap)
    .map(([id, s]) => ({ id, ...s }))
    .sort((a, b) => {
      if (b.conversions !== a.conversions) return b.conversions - a.conversions;
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name);
    });

  const summaryGrand = createEmptyAttenderSummary("Grand Total");

  const summaryRows = sortedSummaries.map((s) => {
    summaryGrand.total += s.total;
    summaryGrand.connected += s.connected;
    summaryGrand.notConnected += s.notConnected;
    summaryGrand.incoming += s.incoming;
    summaryGrand.incomingConnected += s.incomingConnected;
    summaryGrand.incomingNotConnected += s.incomingNotConnected;
    summaryGrand.outgoing += s.outgoing;
    summaryGrand.outgoingConnected += s.outgoingConnected;
    summaryGrand.outgoingNotConnected += s.outgoingNotConnected;
    summaryGrand.salesCalls += s.salesCalls;
    summaryGrand.incomingSales += s.incomingSales;
    summaryGrand.outgoingSales += s.outgoingSales;
    summaryGrand.queryCalls += s.queryCalls;
    summaryGrand.incomingQuery += s.incomingQuery;
    summaryGrand.outgoingQuery += s.outgoingQuery;
    summaryGrand.reminderCalls += s.reminderCalls;
    summaryGrand.incomingReminder += s.incomingReminder;
    summaryGrand.outgoingReminder += s.outgoingReminder;
    summaryGrand.conversions += s.conversions;
    summaryGrand.directConversions += s.directConversions;
    summaryGrand.sharedConversions += s.sharedConversions;
    summaryGrand.teamAssists += s.teamAssists;
    summaryGrand.incomingConversions += s.incomingConversions;
    summaryGrand.outgoingConversions += s.outgoingConversions;

    return {
      "Attender Name": s.name,
      "Total Calls": s.total,
      "Connected": s.connected,
      "Not Connected": s.notConnected,
      "Incoming Calls": s.incoming,
      "Incoming Connected": s.incomingConnected,
      "Incoming Not Connected": s.incomingNotConnected,
      "Outgoing Calls": s.outgoing,
      "Outgoing Connected": s.outgoingConnected,
      "Outgoing Not Connected": s.outgoingNotConnected,
      "Sales Calls": s.salesCalls,
      "Incoming Sales": s.incomingSales,
      "Outgoing Sales": s.outgoingSales,
      "Query Calls": s.queryCalls,
      "Incoming Query": s.incomingQuery,
      "Outgoing Query": s.outgoingQuery,
      "Reminder Calls": s.reminderCalls,
      "Incoming Reminder": s.incomingReminder,
      "Outgoing Reminder": s.outgoingReminder,
      "Unique Leads": s.uniqueLeadsSet.size,
      "Reg.Done (Conversions)": s.conversions,
      "Direct Conversions": s.directConversions,
      "Shared Conversions": s.sharedConversions,
      "Team Assists": s.teamAssists,
      "Incoming Conversions": s.incomingConversions,
      "Outgoing Conversions": s.outgoingConversions,
      "Sales Conv. Rate (%)": formatRate(s.conversions, s.salesCalls),
      "Incoming Conv. Rate (%)": formatRate(s.incomingConversions, s.incomingSales),
      "Outgoing Conv. Rate (%)": formatRate(s.outgoingConversions, s.outgoingSales)
    };
  });

  if (summaryRows.length > 0) {
    summaryRows.push({
      "Attender Name": "Grand Total",
      "Total Calls": summaryGrand.total,
      "Connected": summaryGrand.connected,
      "Not Connected": summaryGrand.notConnected,
      "Incoming Calls": summaryGrand.incoming,
      "Incoming Connected": summaryGrand.incomingConnected,
      "Incoming Not Connected": summaryGrand.incomingNotConnected,
      "Outgoing Calls": summaryGrand.outgoing,
      "Outgoing Connected": summaryGrand.outgoingConnected,
      "Outgoing Not Connected": summaryGrand.outgoingNotConnected,
      "Sales Calls": summaryGrand.salesCalls,
      "Incoming Sales": summaryGrand.incomingSales,
      "Outgoing Sales": summaryGrand.outgoingSales,
      "Query Calls": summaryGrand.queryCalls,
      "Incoming Query": summaryGrand.incomingQuery,
      "Outgoing Query": summaryGrand.outgoingQuery,
      "Reminder Calls": summaryGrand.reminderCalls,
      "Incoming Reminder": summaryGrand.incomingReminder,
      "Outgoing Reminder": summaryGrand.outgoingReminder,
      "Unique Leads": globalUniqueLeadsSet.size,
      "Reg.Done (Conversions)": summaryGrand.conversions,
      "Direct Conversions": summaryGrand.directConversions,
      "Shared Conversions": summaryGrand.sharedConversions,
      "Team Assists": summaryGrand.teamAssists,
      "Incoming Conversions": summaryGrand.incomingConversions,
      "Outgoing Conversions": summaryGrand.outgoingConversions,
      "Sales Conv. Rate (%)": formatRate(summaryGrand.conversions, summaryGrand.salesCalls),
      "Incoming Conv. Rate (%)": formatRate(summaryGrand.incomingConversions, summaryGrand.incomingSales),
      "Outgoing Conv. Rate (%)": formatRate(summaryGrand.outgoingConversions, summaryGrand.outgoingSales)
    });
  }

  // 4. Build Part 2 Granular Breakdown Rows grouped by attender + per-attender sheet payloads (excluding 0-call attenders)
  const bucketsByAttender = {};
  Object.values(breakdownMap).forEach((b) => {
    if (!bucketsByAttender[b.attenderId]) {
      bucketsByAttender[b.attenderId] = [];
    }
    bucketsByAttender[b.attenderId].push(b);
  });

  const breakdownRows = [];
  const attenderSheets = [];

  sortedSummaries.forEach((att, idx) => {
    const attBuckets = bucketsByAttender[att.id];
    const attSummaryRow = summaryRows[idx];
    if (!attBuckets || attBuckets.length === 0 || att.total <= 0) return;

    attBuckets.sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      if (b.conversions !== a.conversions) return b.conversions - a.conversions;
      return `${a.callType}|${a.callPurpose}|${a.callSource}`.localeCompare(
        `${b.callType}|${b.callPurpose}|${b.callSource}`
      );
    });

    const attBreakdownRows = attBuckets.map((b) => ({
      "Attender Name": b.attenderName,
      "Call Type": b.callType,
      "Call Purpose": b.callPurpose,
      "Current Source": b.callSource,
      "Lead Origin": b.leadSource,
      "Called For": b.calledFor,
      "Total Calls": b.total,
      "Connected": b.connected,
      "Not Connected": b.notConnected,
      "Incoming Calls": b.incoming,
      "Outgoing Calls": b.outgoing,
      "Sales Calls": b.salesCalls,
      "Query Calls": b.queryCalls,
      "Reminder Calls": b.reminderCalls,
      "Unique Leads": b.uniqueLeadsSet.size,
      "Reg.Done (Conversions)": b.conversions,
      "Direct Conversions": b.directConversions,
      "Shared Conversions": b.sharedConversions,
      "Team Assists": b.teamAssists,
      "Conversion Rate (%)": formatRate(b.conversions, b.salesCalls)
    }));

    const attSubtotalRow = {
      "Attender Name": `Total — ${att.name}`,
      "Call Type": "-",
      "Call Purpose": "-",
      "Current Source": "-",
      "Lead Origin": "-",
      "Called For": "-",
      "Total Calls": att.total,
      "Connected": att.connected,
      "Not Connected": att.notConnected,
      "Incoming Calls": att.incoming,
      "Outgoing Calls": att.outgoing,
      "Sales Calls": att.salesCalls,
      "Query Calls": att.queryCalls,
      "Reminder Calls": att.reminderCalls,
      "Unique Leads": att.uniqueLeadsSet.size,
      "Reg.Done (Conversions)": att.conversions,
      "Direct Conversions": att.directConversions,
      "Shared Conversions": att.sharedConversions,
      "Team Assists": att.teamAssists,
      "Conversion Rate (%)": formatRate(att.conversions, att.salesCalls)
    };

    const buildPurposeSubTable = (callTypeFilter, purposeFilter, includeConversionCols) => {
      const filtered = attBuckets.filter(
        (b) => b.callType === callTypeFilter && b.callPurpose === purposeFilter
      );
      if (filtered.length === 0) return [];

      let totCalls = 0;
      let totConn = 0;
      let totNotConn = 0;
      let totConv = 0;
      let totDirect = 0;
      let totShared = 0;
      let totAssists = 0;
      const subUnique = new Set();

      const rows = filtered.map((b) => {
        totCalls += b.total;
        totConn += b.connected;
        totNotConn += b.notConnected;
        totConv += b.conversions;
        totDirect += b.directConversions;
        totShared += b.sharedConversions;
        totAssists += b.teamAssists;
        b.uniqueLeadsSet.forEach((id) => subUnique.add(id));

        const base = {
          "Current Source": b.callSource,
          "Lead Origin": b.leadSource,
          "Called For": b.calledFor,
          "Total Calls": b.total,
          "Connected": b.connected,
          "Not Connected": b.notConnected,
          "Unique Leads": b.uniqueLeadsSet.size
        };
        if (includeConversionCols) {
          base["Reg.Done (Conversions)"] = b.conversions;
          base["Direct Conversions"] = b.directConversions;
          base["Shared Conversions"] = b.sharedConversions;
          base["Team Assists"] = b.teamAssists;
          base["Conversion Rate (%)"] = formatRate(b.conversions, b.salesCalls);
        }
        return base;
      });

      const totalRow = {
        "Current Source": "Total",
        "Lead Origin": "-",
        "Called For": "-",
        "Total Calls": totCalls,
        "Connected": totConn,
        "Not Connected": totNotConn,
        "Unique Leads": subUnique.size
      };
      if (includeConversionCols) {
        totalRow["Reg.Done (Conversions)"] = totConv;
        totalRow["Direct Conversions"] = totDirect;
        totalRow["Shared Conversions"] = totShared;
        totalRow["Team Assists"] = totAssists;
        totalRow["Conversion Rate (%)"] = formatRate(totConv, totCalls);
      }
      rows.push(totalRow);
      return rows;
    };

    breakdownRows.push(...attBreakdownRows, attSubtotalRow);
    attenderSheets.push({
      attenderName: att.name,
      summaryRow: attSummaryRow,
      breakdownRows: [...attBreakdownRows, attSubtotalRow],
      incomingSalesRows: buildPurposeSubTable("Incoming", "SALES", true),
      incomingQueryRows: buildPurposeSubTable("Incoming", "QUERY", false),
      incomingReminderRows: buildPurposeSubTable("Incoming", "REMINDER", false),
      outgoingSalesRows: buildPurposeSubTable("Outgoing", "SALES", true),
      outgoingQueryRows: buildPurposeSubTable("Outgoing", "QUERY", false),
      outgoingReminderRows: buildPurposeSubTable("Outgoing", "REMINDER", false),
      registrationRows: registrationsByAttender[att.id] || [],
      callLogRows: callLogsByAttender[att.id] || []
    });
  });

  if (breakdownRows.length > 0) {
    breakdownRows.push({
      "Attender Name": "Grand Total",
      "Call Type": "-",
      "Call Purpose": "-",
      "Current Source": "-",
      "Lead Origin": "-",
      "Called For": "-",
      "Total Calls": summaryGrand.total,
      "Connected": summaryGrand.connected,
      "Not Connected": summaryGrand.notConnected,
      "Incoming Calls": summaryGrand.incoming,
      "Outgoing Calls": summaryGrand.outgoing,
      "Sales Calls": summaryGrand.salesCalls,
      "Query Calls": summaryGrand.queryCalls,
      "Reminder Calls": summaryGrand.reminderCalls,
      "Unique Leads": globalUniqueLeadsSet.size,
      "Reg.Done (Conversions)": summaryGrand.conversions,
      "Direct Conversions": summaryGrand.directConversions,
      "Shared Conversions": summaryGrand.sharedConversions,
      "Team Assists": summaryGrand.teamAssists,
      "Conversion Rate (%)": formatRate(summaryGrand.conversions, summaryGrand.salesCalls)
    });
  }

  return { summaryRows, breakdownRows, attenderSheets };
}

const appendFormattedReportSheet = (
  wb,
  { tabName, title, subtitle, sections = [] }
) => {
  const safeBase =
    String(tabName || "Attender Report")
      .replace(/[:\\/?*\[\]]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 31) || "Attender Report";

  const existingNames = wb.worksheets.map((s) => s.name);
  let finalTabName = safeBase;
  let suffix = 2;
  while (existingNames.includes(finalTabName)) {
    const tag = ` ${suffix}`;
    finalTabName = `${safeBase.slice(0, 31 - tag.length)}${tag}`;
    suffix++;
  }

  const ws = wb.addWorksheet(finalTabName, {
    views: [{ showGridLines: true }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });

  // Corporate BI Color Palette
  const BI_NAVY = "FF1B365D";
  const BI_SLATE_BLUE = "FF2C5282";
  const BI_SUBTITLE = "FF475569";
  const BI_KPI_BG = "FFF1F5F9";
  const BI_KPI_ACCENT_BG = "FFECFDF5";
  const BI_KPI_ACCENT_TEXT = "FF0F766E";
  const BI_KPI_BLUE_BG = "FFEFF6FF";
  const BI_KPI_BORDER = "FFCBD5E1";
  const BI_ZEBRA_BG = "FFF8FAFC";
  const BI_TOTAL_BG = "FFE2E8F0";
  const BI_GRAND_BG = "FFCBD5E1";
  const BI_GRID_BORDER = "FFE2E8F0";

  // Title & Subtitle Banner (Rows 1-3, frozen)
  const titleRow = ws.getRow(1);
  titleRow.getCell(1).value = title;
  titleRow.getCell(1).font = { name: "Calibri", size: 16, bold: true, color: { argb: BI_NAVY } };
  titleRow.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
  titleRow.height = 30;

  const subRow = ws.getRow(2);
  subRow.getCell(1).value = subtitle;
  subRow.getCell(1).font = { name: "Calibri", size: 10.5, italic: true, color: { argb: BI_SUBTITLE } };
  subRow.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
  subRow.height = 20;

  const maxSheetCols = Math.max(
    12,
    ...sections.map((s) => (Array.isArray(s.rows) && s.rows.length > 0 ? Object.keys(s.rows[0]).length : 0))
  );

  const dividerRow = ws.getRow(3);
  dividerRow.height = 8;
  for (let c = 1; c <= maxSheetCols; c++) {
    dividerRow.getCell(c).border = {
      bottom: { style: "medium", color: { argb: BI_NAVY } }
    };
  }

  const colMaxWidths = [];
  const trackWidth = (colIdx, widthVal) => {
    colMaxWidths[colIdx] = Math.max(colMaxWidths[colIdx] || 7, widthVal);
  };

  const writeKpiDashboard = (startRowIdx, sectionHeading, summaryObj) => {
    const headingRow = ws.getRow(startRowIdx);
    headingRow.getCell(1).value = sectionHeading;
    headingRow.getCell(1).font = { name: "Calibri", size: 12, bold: true, color: { argb: BI_NAVY } };
    headingRow.height = 24;

    const kpiGroups = [
      [
        { key: "Total Calls", tone: "blue" },
        { key: "Connected", tone: "accent" },
        { key: "Not Connected", tone: "neutral" },
        { key: "Unique Leads", tone: "blue" },
        { key: "Reg.Done (Conversions)", tone: "accent" },
        { key: "Sales Conv. Rate (%)", tone: "accent" }
      ],
      [
        { key: "Incoming Calls", tone: "blue" },
        { key: "Incoming Connected", tone: "neutral" },
        { key: "Incoming Not Connected", tone: "neutral" },
        { key: "Outgoing Calls", tone: "blue" },
        { key: "Outgoing Connected", tone: "neutral" },
        { key: "Outgoing Not Connected", tone: "neutral" }
      ],
      [
        { key: "Sales Calls", tone: "blue" },
        { key: "Incoming Sales", tone: "neutral" },
        { key: "Outgoing Sales", tone: "neutral" },
        { key: "Query Calls", tone: "blue" },
        { key: "Incoming Query", tone: "neutral" },
        { key: "Outgoing Query", tone: "neutral" }
      ],
      [
        { key: "Reminder Calls", tone: "blue" },
        { key: "Incoming Reminder", tone: "neutral" },
        { key: "Outgoing Reminder", tone: "neutral" },
        { key: "Direct Conversions", tone: "accent" },
        { key: "Shared Conversions", tone: "accent" },
        { key: "Team Assists", tone: "accent" }
      ],
      [
        { key: "Incoming Conversions", tone: "accent" },
        { key: "Outgoing Conversions", tone: "accent" },
        { key: "Incoming Conv. Rate (%)", tone: "accent" },
        { key: "Outgoing Conv. Rate (%)", tone: "accent" }
      ]
    ];

    let rowCursor = startRowIdx + 1;
    kpiGroups.forEach((cards) => {
      const labelRow = ws.getRow(rowCursor);
      const valueRow = ws.getRow(rowCursor + 1);
      labelRow.height = 26;
      valueRow.height = 26;

      cards.forEach((card, cIdx) => {
        const startCol = cIdx * 2 + 1;
        const endCol = startCol + 1;
        const val = summaryObj?.[card.key];
        const bgArgb =
          card.tone === "accent"
            ? BI_KPI_ACCENT_BG
            : card.tone === "blue"
              ? BI_KPI_BLUE_BG
              : BI_KPI_BG;
        const valColor = card.tone === "accent" ? BI_KPI_ACCENT_TEXT : BI_NAVY;

        // Merge 2 columns per KPI card so KPI labels never force detailed table columns wider
        ws.mergeCells(rowCursor, startCol, rowCursor, endCol);
        ws.mergeCells(rowCursor + 1, startCol, rowCursor + 1, endCol);

        const lblCell = labelRow.getCell(startCol);
        lblCell.value = card.key;
        lblCell.font = { name: "Calibri", size: 9, bold: true, color: { argb: BI_SUBTITLE } };
        lblCell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };

        const valCell = valueRow.getCell(startCol);
        valCell.value = val ?? 0;
        if (typeof val === "number") {
          valCell.numFmt = "#,##0";
        }
        valCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: valColor } };
        valCell.alignment = { vertical: "middle", horizontal: "center" };

        for (let col = startCol; col <= endCol; col++) {
          const lc = labelRow.getCell(col);
          lc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
          lc.border = {
            top: { style: "thin", color: { argb: BI_KPI_BORDER } },
            left: col === startCol ? { style: "thin", color: { argb: BI_KPI_BORDER } } : undefined,
            right: col === endCol ? { style: "thin", color: { argb: BI_KPI_BORDER } } : undefined
          };

          const vc = valueRow.getCell(col);
          vc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: bgArgb } };
          vc.border = {
            bottom: { style: "medium", color: { argb: BI_KPI_BORDER } },
            left: col === startCol ? { style: "thin", color: { argb: BI_KPI_BORDER } } : undefined,
            right: col === endCol ? { style: "thin", color: { argb: BI_KPI_BORDER } } : undefined
          };
        }
      });

      const spacer = ws.getRow(rowCursor + 2);
      spacer.height = 6;
      rowCursor += 3;
    });

    return rowCursor - 1;
  };

  const writeTableBlock = (startRowIdx, sectionHeading, rows, emptyLabel = "No data for current filters") => {
    const headingRow = ws.getRow(startRowIdx);
    headingRow.getCell(1).value = sectionHeading;
    headingRow.getCell(1).font = { name: "Calibri", size: 11.5, bold: true, color: { argb: BI_NAVY } };
    headingRow.getCell(1).alignment = { vertical: "middle", horizontal: "left" };
    headingRow.height = 24;

    const safeRows = Array.isArray(rows) && rows.length > 0 ? rows : [{ Info: emptyLabel }];
    const headers = Object.keys(safeRows[0]);
    const isPhoneCol = headers.map((h) => /(phone|mobile|whatsapp)/i.test(h));
    const isEmptyInfo = safeRows.length === 1 && Object.keys(safeRows[0]).length === 1 && headers[0] === "Info";

    // Determine whether each column is compact numeric/percentage vs text
    const isNumericCol = headers.map((h) => {
      if (isEmptyInfo) return false;
      return safeRows.every((rowObj) => {
        const v = rowObj[h];
        if (v === null || v === undefined || v === "" || v === "-") return true;
        return typeof v === "number" || /^\d+(\.\d+)?%$/.test(String(v).trim());
      });
    });

    const headerRowIdx = startRowIdx + 1;
    const headerRow = ws.getRow(headerRowIdx);
    let maxHeaderLines = 1;

    headers.forEach((h, cIdx) => {
      const cell = headerRow.getCell(cIdx + 1);
      cell.value = h;
      cell.font = { name: "Calibri", size: 10.5, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BI_SLATE_BLUE } };
      cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: BI_NAVY } },
        bottom: { style: "medium", color: { argb: BI_NAVY } },
        left: { style: "thin", color: { argb: "FF4A6FA5" } },
        right: { style: "thin", color: { argb: "FF4A6FA5" } }
      };

      const words = String(h).split(/\s+/);
      const longestWord = Math.max(...words.map((w) => w.length), 4);
      if (words.length > 1 || String(h).length > 11) {
        maxHeaderLines = Math.max(maxHeaderLines, 2);
      }
      if (!isEmptyInfo) {
        if (isNumericCol[cIdx]) {
          trackWidth(cIdx, Math.min(13, Math.max(7, longestWord + 1)));
        } else {
          trackWidth(cIdx, Math.min(18, Math.max(10, longestWord + 2)));
        }
      }
    });
    headerRow.height = maxHeaderLines > 1 ? 34 : 24;

    safeRows.forEach((rowObj, rIdx) => {
      const excelRow = ws.getRow(headerRowIdx + 1 + rIdx);
      const firstVal = String(rowObj[headers[0]] ?? "").trim();
      const isGrandTotal = /^grand total\b/i.test(firstVal);
      const isTotalRow = isGrandTotal || /^total\b/i.test(firstVal);
      const isZebra = !isTotalRow && rIdx % 2 === 1;
      let rowMaxLines = 1;

      headers.forEach((h, cIdx) => {
        const cell = excelRow.getCell(cIdx + 1);
        const rawVal = rowObj[h];
        if (isPhoneCol[cIdx] && rawVal !== null && rawVal !== undefined && rawVal !== "") {
          cell.value = String(rawVal);
          cell.numFmt = "@";
        } else {
          cell.value = rawVal ?? "";
          if (typeof rawVal === "number") {
            cell.numFmt = "#,##0";
          }
        }
        cell.font = {
          name: "Calibri",
          size: 10.5,
          bold: isTotalRow,
          italic: isEmptyInfo,
          color: { argb: isEmptyInfo ? BI_SUBTITLE : isTotalRow ? BI_NAVY : "FF1E293B" }
        };
        if (isGrandTotal) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BI_GRAND_BG } };
        } else if (isTotalRow) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BI_TOTAL_BG } };
        } else if (isZebra) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BI_ZEBRA_BG } };
        }
        cell.border = {
          top: { style: isTotalRow ? "thin" : "hair", color: { argb: isTotalRow ? "FF94A3B8" : BI_GRID_BORDER } },
          bottom: { style: isTotalRow ? "double" : "hair", color: { argb: isTotalRow ? BI_NAVY : BI_GRID_BORDER } },
          left: { style: "hair", color: { argb: BI_GRID_BORDER } },
          right: { style: "hair", color: { argb: BI_GRID_BORDER } }
        };
        const isNumericOrPct =
          typeof rawVal === "number" || /^\d+(\.\d+)?%$/.test(String(rawVal ?? "").trim());
        cell.alignment = {
          vertical: "middle",
          horizontal: isNumericOrPct ? "right" : "left",
          wrapText: true
        };

        const valStr = String(rawVal ?? "");
        if (valStr.length > 22) rowMaxLines = Math.max(rowMaxLines, 2);
        if (!isEmptyInfo) {
          if (isNumericCol[cIdx]) {
            trackWidth(cIdx, Math.min(13, Math.max(7, valStr.length + 2)));
          } else {
            trackWidth(cIdx, Math.min(24, Math.max(10, valStr.length + 2)));
          }
        }
      });
      excelRow.height = isTotalRow ? 24 : rowMaxLines > 1 ? 30 : 21;
    });

    return headerRowIdx + safeRows.length;
  };

  let cursorRow = 5;
  sections.forEach((sec) => {
    if (sec.groupBanner) {
      const bannerRow = ws.getRow(cursorRow);
      bannerRow.height = 26;
      for (let c = 1; c <= maxSheetCols; c++) {
        const cell = bannerRow.getCell(c);
        if (c === 1) {
          cell.value = sec.groupBanner;
          cell.font = { name: "Calibri", size: 11.5, bold: true, color: { argb: "FFFFFFFF" } };
          cell.alignment = { vertical: "middle", horizontal: "left" };
        }
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BI_NAVY } };
      }
      cursorRow += 2;
      return;
    }

    if (sec.kpiSummary) {
      const endRow = writeKpiDashboard(cursorRow, sec.heading, sec.kpiSummary);
      cursorRow = endRow + 2;
      return;
    }

    const endRow = writeTableBlock(cursorRow, sec.heading, sec.rows, sec.emptyLabel);
    cursorRow = endRow + 2;
  });

  colMaxWidths.forEach((width, idx) => {
    ws.getColumn(idx + 1).width = Math.min(24, Math.max(7, width));
  });

  return ws;
};

/**
 * Appends a single comprehensive worksheet containing both the Attender-Wise Summary
 * and the Granular Breakdown (Call Type, Call Purpose, Current Source, Lead Origin, Called For)
 * onto one Excel sheet.
 */
export function appendAttenderMasterSheet(
  wb,
  { tabName = "Attender Wise Report", startDate, endDate, summaryRows = [], breakdownRows = [] }
) {
  const grandRow = (summaryRows || []).find((r) =>
    /^grand total\b/i.test(String(r["Attender Name"] || "").trim())
  );
  const sections = [];
  if (grandRow) {
    sections.push({ heading: "1. Overall KPIs", kpiSummary: grandRow });
  }
  sections.push(
    {
      heading: grandRow ? "2. Attender-Wise Summary (All Metrics)" : "1. Attender-Wise Summary (All Metrics)",
      rows: summaryRows
    },
    {
      heading: grandRow
        ? "3. Attender-Wise Granular Breakdown (Call Type × Call Purpose × Current Source × Lead Origin × Called For)"
        : "2. Attender-Wise Granular Breakdown (Call Type × Call Purpose × Current Source × Lead Origin × Called For)",
      rows: breakdownRows
    }
  );

  return appendFormattedReportSheet(wb, {
    tabName,
    title: `Attender-Wise Complete Report (${startDate || "Start"} to ${endDate || "End"})`,
    subtitle: "All Attenders — Overall KPIs + Summary + Breakdown by Call Type, Call Purpose, Current Source, Lead Origin & Called For",
    sections
  });
}

/**
 * Appends one dedicated worksheet per attender (skipping attenders with 0 calls).
 * Each attender's sheet has: KPI Dashboard Summary, Incoming (Sales / Query / Reminder),
 * Outgoing (Sales / Query / Reminder), and Registrations.
 */
export function appendPerAttenderSheets(wb, { startDate, endDate, attenderSheets = [] }) {
  const nonZeroSheets = (attenderSheets || []).filter(
    (item) => item && item.summaryRow && Number(item.summaryRow["Total Calls"] || 0) > 0
  );

  if (nonZeroSheets.length === 0) {
    return appendFormattedReportSheet(wb, {
      tabName: "Attender Report",
      title: `Attender-Wise Report (${startDate || "Start"} to ${endDate || "End"})`,
      subtitle: "No attenders with calls for current filters",
      sections: [
        { heading: "1. Attender Summary", rows: [] }
      ]
    });
  }

  return nonZeroSheets.map((item) => {
    const { "Attender Name": _sumAtt, ...summaryWithoutAttender } = item.summaryRow;
    const regCount = (item.registrationRows || []).length;

    return appendFormattedReportSheet(wb, {
      tabName: item.attenderName,
      title: `${item.attenderName}`,
      subtitle: `${startDate || "Start"} to ${endDate || "End"}`,
      sections: [
        { heading: "1. Summary", kpiSummary: summaryWithoutAttender },
        { groupBanner: "2. INCOMING CALLS" },
        { heading: "2A. Incoming — Sales", rows: item.incomingSalesRows, emptyLabel: "No incoming sales calls" },
        { heading: "2B. Incoming — Query", rows: item.incomingQueryRows, emptyLabel: "No incoming query calls" },
        { heading: "2C. Incoming — Reminder", rows: item.incomingReminderRows, emptyLabel: "No incoming reminder calls" },
        { groupBanner: "3. OUTGOING CALLS" },
        { heading: "3A. Outgoing — Sales", rows: item.outgoingSalesRows, emptyLabel: "No outgoing sales calls" },
        { heading: "3B. Outgoing — Query", rows: item.outgoingQueryRows, emptyLabel: "No outgoing query calls" },
        { heading: "3C. Outgoing — Reminder", rows: item.outgoingReminderRows, emptyLabel: "No outgoing reminder calls" },
        { groupBanner: "4. REGISTRATIONS" },
        { heading: `4. Registrations (${regCount})`, rows: item.registrationRows, emptyLabel: "No registrations" },
        { groupBanner: "5. CALL LOGS" },
        { heading: `5. Call Logs (${(item.callLogRows || []).length})`, rows: item.callLogRows, emptyLabel: "No call logs" }
      ]
    });
  });
}
