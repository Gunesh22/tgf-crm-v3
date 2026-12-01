// api/lib/pipeline.js
// Server-side pipeline constants, stage evaluation, and effective-stage resolution.
import { normalizeCalledForKey } from './calledForNormalizer.js';

export const PIPELINE_STAGES = {
  NEW_LEAD: "1. New Lead",
  ATTEMPTING: "2. Attempting Contact",
  INFO_GIVEN: "3. Information Given",
  PREVIOUS_PROGRAM_PENDING: "Previous Program Pending",
  NURTURE_INTERESTED: "4. Nurture / Interested",
  FUTURE_POOL: "5. Future Pool",
  REGISTERED_WON: "6. Registered / Won",
  CLOSED_LOST: "Closed / Lost",
  CLOSED_INVALID: "Closed / Invalid",
  EXISTING_ALUMNI: "Existing Alumni",
};

export const UNCONNECTED_CALL_STATUSES = [
  "Not Connected", "Not Picked Up", "Busy", "Call Cut", "Switched Off",
  "No Network", "NA", "no answer", "Not Attended",
];

export const INVALID_NUMBER_STATUSES = [
  "Invalid Number", "Invalid No", "Wrong No", "wrong no.", "Called by mistake",
];

export const LEGACY_NON_PIPELINE_STAGES = new Set([
  "Query Desk", "Existing Alumni", "Alumni", "Query",
]);

export const STAGE_RANKS = {
  "1. New Lead": 1, "New Lead": 1,
  "2. Attempting Contact": 2, "Attempting Contact": 2, "Attempting": 2,
  "3. Information Given": 3, "Information Given": 3, "Info Given": 3,
  "Previous Program Pending": 3.2,
  "4. Nurture / Interested": 4, "Nurture / Interested": 4, "Interested": 4,
  "5. Future Pool": 5, "Future Pool": 5, "Next Time": 5,
  "6. Registered / Won": 6, "Registered / Won": 6, "Reg.Done": 6, "Registered": 6,
  "Closed / Lost": 7, "Closed / Invalid": 7,
  "Query Desk": 3.5, "Query": 3.5,
  "Existing Alumni": 6, "Alumni": 6,
};

export function canTransitionServer(fromStage, toStage, event = {}) {
  if (!fromStage && toStage) return true;
  if (!fromStage && !toStage) return true;
  const fromRank = fromStage ? (STAGE_RANKS[fromStage] || 0) : 0;
  const toRank   = toStage   ? (STAGE_RANKS[toStage]   || 0) : 0;
  if (fromStage === toStage || fromRank === toRank) return true;

  if (fromStage === "Previous Program Pending" || toStage === "Previous Program Pending") return true;
  if (fromStage === "Existing Alumni" || toStage === "Existing Alumni") return true;
  if (LEGACY_NON_PIPELINE_STAGES.has(fromStage)) return true;

  const isRegWon = fromStage === "6. Registered / Won" || fromStage === "Registered / Won" || fromStage === "Reg.Done" || fromStage === "Registered";
  if (isRegWon && (toStage === "Closed / Lost" || toStage === "Closed / Invalid" || toRank === 7)) {
    return false;
  }
  const isConnected = event.callStatus === "Connected" ||
    ["Info Given", "Interested", "Reg.Done", "Next Time", "Previous Program Pending"].includes(event.purposeOutcome || event.status);
  if (fromRank === 7 && isConnected) return true;
  if (event.closedReason?.includes("Automated")) return fromRank <= 2;
  if (fromRank > 1 && toRank < fromRank) return false;
  return true;
}

export function getEffectiveStageServer(lead, targetProgram = null) {
  let programKey = targetProgram ? normalizeCalledForKey(targetProgram) : null;

  if (programKey && lead.programStates) {
    for (const attId of Object.keys(lead.programStates)) {
      const pMap = lead.programStates[attId];
      if (pMap && typeof pMap === 'object') {
        const found = Object.values(pMap).find(entry => {
          const entryKey = entry.programKey || normalizeCalledForKey(entry.program);
          return entryKey === programKey;
        });
        if (found?.pipelineStage) return found.pipelineStage;
      }
    }
  }

  const history = Array.isArray(lead.history) ? lead.history : [];
  let highestRank = 0;
  let stage = null;

  for (const h of history) {
    const callPurpose = (h.callPurpose || "").toUpperCase();
    if (callPurpose && callPurpose !== "SALES") continue;

    if (programKey) {
      const hProg = h.calledFor || h.called_for || h["Called For"] || "";
      const hKey = normalizeCalledForKey(hProg);
      if (hKey && hKey !== programKey) continue;
    }

    const outcome = (h.status || h.purposeOutcome || "").trim().toLowerCase();
    let hStage = null;
    if (outcome === "info given" || outcome === "info")    hStage = "3. Information Given";
    else if (outcome === "previous program pending")        hStage = "Previous Program Pending";
    else if (outcome === "interested")                      hStage = "4. Nurture / Interested";
    else if (outcome === "next time")                       hStage = "5. Future Pool";
    else if (outcome === "reg.done" || outcome === "registered") hStage = "6. Registered / Won";
    else if (["already reg.d", "already registered", "already reg done", "already reg. done", "shivir done", "shivir already done"].includes(outcome) || outcome.includes("already reg") || outcome.includes("shivir done") || outcome === "existing alumni") hStage = "Existing Alumni";
    else if (["not interested", "not possible"].includes(outcome)) hStage = "Closed / Lost";

    if (hStage) {
      const hRank = STAGE_RANKS[hStage] || 0;
      if (hRank > highestRank) { highestRank = hRank; stage = hStage; }
    }
  }
  if (stage) return stage;
  if (programKey) {
    const rootProg = lead['Called For'] || lead.calledFor || lead.called_for;
    const rootKey = rootProg ? normalizeCalledForKey(rootProg) : null;
    if (rootKey && rootKey === programKey) {
      return lead.pipelineStage || lead.status || null;
    }
    return null;
  }
  return lead.pipelineStage || lead.status || null;
}

export const getEffectiveStage = getEffectiveStageServer;

export function evaluateStageServer(lead, callEvent, options = {}) {
  const attemptingLimit = (options && typeof options.attemptingCallThreshold === 'number' && options.attemptingCallThreshold > 0)
    ? options.attemptingCallThreshold
    : 5;
  const targetProg = callEvent.calledFor || lead['Called For'] || lead.calledFor || null;
  const currentStage = getEffectiveStageServer(lead, targetProg);
  const currentRank  = currentStage ? (STAGE_RANKS[currentStage] || 0) : 0;

  const purpose    = (callEvent.callPurpose || "SALES").toUpperCase();
  const callStatus = (callEvent.callStatus || callEvent.status || "").trim();
  const outcome    = (callEvent.purposeOutcome || callEvent.status || "").trim();
  const sLower     = outcome.toLowerCase();

  let historyUnconnectedCount = 0;
  if (Array.isArray(lead.history)) {
    historyUnconnectedCount = lead.history.filter(h => {
      const p = String(h?.callPurpose || h?.purpose || "SALES").trim().toUpperCase();
      if (p !== "SALES") return false;
      const st = String(h?.callStatus || h?.status || "").trim().toLowerCase();
      return UNCONNECTED_CALL_STATUSES.some(s => s.toLowerCase() === st);
    }).length;
  }
  let attemptCount = Math.max(Number(lead.attemptCount || 0), historyUnconnectedCount);
  const isUnconnected = UNCONNECTED_CALL_STATUSES.some(
    s => s.toLowerCase() === callStatus.toLowerCase() || s.toLowerCase() === sLower
  );
  const isInvalidNum = INVALID_NUMBER_STATUSES.some(
    s => s.toLowerCase() === callStatus.toLowerCase() || s.toLowerCase() === sLower
  );
  if (isUnconnected && purpose === "SALES") attemptCount += 1;

  let targetStage              = currentStage || null;
  let closedReason             = null;
  let isAttenderCreditEligible = false;
  let wasConnected             = lead.wasConnected || false;
  let programRelationshipUpdate = null;

  if (isInvalidNum) {
    targetStage  = "Closed / Invalid";
    closedReason = "Invalid / Wrong Number";
    wasConnected = false;
  }
  let evaluatedQueryStatus = null;

  if (purpose === "QUERY") {
    targetStage = currentStage || null;
    if (callStatus === "Connected") wasConnected = true;
    if (isUnconnected) {
      evaluatedQueryStatus = "Attempting Query";
    } else {
      const qNorm = String(callEvent.queryStatus || callEvent.status || "").trim().toLowerCase();
      if (qNorm === "solved" || qNorm === "query solved") {
        evaluatedQueryStatus = "Query Solved";
      } else {
        evaluatedQueryStatus = "Query Pending";
      }
    }
  }
  else if (purpose === "REMINDER") {
    targetStage = currentStage || null;
    if (callStatus === "Connected") wasConnected = true;
  }
  else if (sLower === "reg.done" || sLower === "registered") {
    targetStage              = "6. Registered / Won";
    isAttenderCreditEligible = true;
    wasConnected             = true;
  }
  else if (["already reg.d", "already registered", "already reg done", "already reg. done", "shivir done", "shivir already done"].includes(sLower) || sLower.includes("already reg") || sLower.includes("shivir done") || sLower === "existing alumni") {
    targetStage               = "Existing Alumni";
    wasConnected              = true;
    programRelationshipUpdate = { status: "Existing Alumni" };
  }
  else if (sLower === "previous program pending") {
    targetStage  = "Previous Program Pending";
    attemptCount = 0;
    wasConnected = true;
  }
  else if (["not interested", "not possible"].includes(sLower)) {
    targetStage  = "Closed / Lost";
    closedReason = "Not Interested / Opt-Out";
    wasConnected = true;
  }
  else if (sLower === "next time") {
    targetStage  = "5. Future Pool";
    attemptCount = 0;
    wasConnected = true;
  }
  else if (sLower === "interested") {
    targetStage  = "4. Nurture / Interested";
    attemptCount = 0;
    wasConnected = true;
  }
  else if (sLower === "info given" || sLower === "info") {
    targetStage  = "3. Information Given";
    attemptCount = 0;
    wasConnected = true;
  }
  else if (isUnconnected) {
    if (attemptCount >= attemptingLimit && currentRank <= 2 && currentRank > 0) {
      targetStage  = "Closed / Invalid";
      closedReason = `Automated: ${attemptingLimit} Unanswered Dial Attempts`;
      wasConnected = false;
    } else {
      targetStage = currentRank >= 2 ? currentStage : "2. Attempting Contact";
    }
  }
  else if (purpose === "SALES" && !targetStage) {
    targetStage = "1. New Lead";
  }

  const allowed    = canTransitionServer(currentStage, targetStage, { ...callEvent, closedReason, purposeOutcome: outcome });
  const finalStage = allowed ? targetStage : currentStage;

  return {
    pipelineStage: finalStage,
    queryStatus: evaluatedQueryStatus,
    attemptCount,
    closedReason: allowed ? closedReason : (lead.closedReason || null),
    isAttenderCreditEligible,
    wasConnected,
    programRelationshipUpdate,
  };
}
