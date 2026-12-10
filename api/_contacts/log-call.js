// api/_contacts/log-call.js
// V2 Architecture: QUERY/REMINDER never change pipelineStage.
// Alumni evidence writes to programRelationships[]. leadOwner is separate from callAttender.
import clientPromise from '../_lib/mongodb.js';
import { ObjectId } from 'mongodb';
import { normalizeCalledForKey } from '../_lib/calledForNormalizer.js';
import { isUseProgramOwnersEnabled, resolveProgramOwnerForCall, upsertRegistrationsForCall } from '../_lib/programOwners.js';
import { requireAuth, sanitizeString, verifyAttenderAccess } from '../_lib/auth.js';
import {
  UNCONNECTED_CALL_STATUSES,
  INVALID_NUMBER_STATUSES,
  LEGACY_NON_PIPELINE_STAGES,
  STAGE_RANKS,
  canTransitionServer,
  getEffectiveStageServer,
  evaluateStageServer
} from '../_lib/pipeline.js';

export { evaluateStageServer };

// ── Handler ──────────────────────────────────────────────────────────────────

// ── Core Log Call Logic (Callable directly from create-incoming or handler) ──
export async function executeLogCall(db, payload) {
  const {
    contactId, attenderId, attenderName,
    status, remark, callbackDate, callbackTime,
    calledFor, callPurpose, callStatus, queryStatus,
    queryDetails, previousProgram, groupMembers,
    ...rootUpdates
  } = payload;

  const cleanContactId = sanitizeString(contactId);
  const cleanAttenderId = sanitizeString(attenderId);
  const cleanAttenderName = sanitizeString(attenderName);

  if (!cleanContactId || !cleanAttenderId) {
    throw new Error('contactId and attenderId are required');
  }

  const queryId = ObjectId.isValid(cleanContactId) ? new ObjectId(cleanContactId) : cleanContactId;
  const existingContact = await db.collection('contacts').findOne({
    $or: [{ _id: queryId }, { id: cleanContactId }, { _id: cleanContactId }]
  });

  if (!existingContact) {
    throw new Error('Contact not found');
  }

  // ── Direction ──────────────────────────────────────────────────────────
  const rawType      = String(rootUpdates.callType || rootUpdates.callDirection || payload.callType || payload.callDirection || "outgoing").toLowerCase();
  const callDirection = rawType.includes("incoming") ? "incoming" : "outgoing";

  // ── Purpose ────────────────────────────────────────────────────────────
  const callPurposeClean = (
    callPurpose ||
    (status === "Query" ? "QUERY" :
      String(calledFor || "").toLowerCase().includes("reminder") ? "REMINDER" : "SALES")
  ).toUpperCase();

  const callStatusClean = callStatus || (
    ["Invalid Number", "Invalid No", "Wrong No", "wrong no.", "Called by mistake"].includes(status)
      ? "Invalid Number"
      : ["NA", "Busy", "Call Cut", "switched off", "no answer", "Not Connected", "Not Picked Up"].includes(status)
      ? "Not Connected"
      : "Connected"
  );

  const targetCalledFor = calledFor || rootUpdates['Called For'] || existingContact['Called For'] || '';

  // ── Fetch dynamic settings (threshold + feature flags) ─────────────────
  let attemptingCallThreshold = 3;
  let settingsDoc = null;
  try {
    settingsDoc = await db.collection('settings').findOne({ _id: 'call_center_options' });
    if (settingsDoc && typeof settingsDoc.attemptingCallThreshold === 'number' && settingsDoc.attemptingCallThreshold > 0) {
      attemptingCallThreshold = settingsDoc.attemptingCallThreshold;
    }
  } catch (err) {
    console.warn('[log-call] Failed to read settings, using defaults:', err);
  }
  if (typeof payload.attemptingCallThreshold === 'number' && payload.attemptingCallThreshold > 0) {
    attemptingCallThreshold = payload.attemptingCallThreshold;
  } else if (typeof rootUpdates.attemptingCallThreshold === 'number' && rootUpdates.attemptingCallThreshold > 0) {
    attemptingCallThreshold = rootUpdates.attemptingCallThreshold;
    delete rootUpdates.attemptingCallThreshold;
  }
  const useProgramOwners = isUseProgramOwnersEnabled(settingsDoc);

  // ── Evaluate pipeline ──────────────────────────────────────────────────
  const evalResult = evaluateStageServer(existingContact, {
    calledFor:   targetCalledFor,
    callPurpose: callPurposeClean,
    callStatus:  callStatusClean,
    status,
    queryStatus,
  }, { attemptingCallThreshold });

  const nowIso = new Date().toISOString();

  // ── Lead Ownership (ADDITIVE — per-program + legacy global fallback) ───
  const currentLeadOwner     = existingContact.leadOwner     || null;
  const currentLeadOwnerName = existingContact.leadOwnerName || null;
  const isNewOwnerAssignment = !currentLeadOwner;

  const programOwnerInfo = resolveProgramOwnerForCall(
    existingContact,
    targetCalledFor,
    { attenderId: cleanAttenderId, attenderName: cleanAttenderName },
    {
      useProgramOwners,
      callPurpose: callPurposeClean,
      status,
      callStatus: callStatusClean,
    }
  );
  const effectiveOwnerId   = programOwnerInfo.ownerId   || currentLeadOwner     || cleanAttenderId;
  const effectiveOwnerName = programOwnerInfo.ownerName || currentLeadOwnerName || cleanAttenderName || '';

  // ── Lead Origin Resolution (Authoritative priority: leadOrigin > original_source > originalSource > Lead Origin > lead_origin)
  const findLeadOriginField = (obj) => {
    if (!obj || typeof obj !== 'object') return undefined;
    if (obj.leadOrigin !== undefined) return obj.leadOrigin;
    if (obj.original_source !== undefined) return obj.original_source;
    if (obj.originalSource !== undefined) return obj.originalSource;
    if (obj['Lead Origin'] !== undefined) return obj['Lead Origin'];
    if (obj.lead_origin !== undefined) return obj.lead_origin;
    return undefined;
  };

  const explicitLeadOrigin = findLeadOriginField(payload) !== undefined
    ? findLeadOriginField(payload)
    : findLeadOriginField(rootUpdates);

  const originalSource = explicitLeadOrigin !== undefined
    ? (explicitLeadOrigin ? String(explicitLeadOrigin).trim() : "")
    : (findLeadOriginField(existingContact) ? String(findLeadOriginField(existingContact)).trim() : "");

  // ── Current Source Resolution (Authoritative priority: currentSource > source > Source > callSource)
  const findCurrentSourceField = (obj) => {
    if (!obj || typeof obj !== 'object') return undefined;
    if (obj.currentSource !== undefined) return obj.currentSource;
    if (obj.source !== undefined) return obj.source;
    if (obj.Source !== undefined) return obj.Source;
    if (obj.callSource !== undefined) return obj.callSource;
    return undefined;
  };

  const explicitCurrentSource = findCurrentSourceField(payload) !== undefined
    ? findCurrentSourceField(payload)
    : findCurrentSourceField(rootUpdates);

  const currentCallSource = explicitCurrentSource !== undefined
    ? (explicitCurrentSource ? String(explicitCurrentSource).trim() : "")
    : (findCurrentSourceField(existingContact) ? String(findCurrentSourceField(existingContact)).trim() : "");

  const resolvedPreviousProgram = previousProgram !== undefined
    ? previousProgram
    : (rootUpdates.previousProgram !== undefined ? rootUpdates.previousProgram : null);

  const callId = 'call_' + Date.now() + '_' + process.hrtime.bigint().toString(36) + '_' + Math.random().toString(36).substring(2, 7);

  let cleanCallbackDate = null;
  if (callbackDate) {
    if (typeof callbackDate === 'string') {
      const match = callbackDate.match(/^(\d{4}-\d{2}-\d{2})/);
      cleanCallbackDate = match ? match[1] : null;
    } else {
      const d = callbackDate instanceof Date ? callbackDate : new Date(callbackDate);
      if (!isNaN(d.getTime())) {
        cleanCallbackDate = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      }
    }
  }

  let cleanCallbackTime = callbackTime ? String(callbackTime).trim() : null;
  let cleanCallbackStatus = payload.callbackStatus || rootUpdates.callbackStatus || (cleanCallbackDate ? 'pending' : null);

  const isLeadClosed =
    evalResult.pipelineStage === "Closed / Lost" ||
    evalResult.pipelineStage === "Closed / Invalid" ||
    String(evalResult.pipelineStage || "").toLowerCase().includes("closed") ||
    ["not interested", "not possible", "invalid number", "invalid no"].includes(String(status || "").trim().toLowerCase());

  if (isLeadClosed) {
    cleanCallbackDate = null;
    cleanCallbackTime = null;
    cleanCallbackStatus = null;
  }

  // ── Build history item ─────────────────────────────────────────────────
  const historyItem = {
    callId,                                    // unique call event ID
    // Call attender (person who handled THIS call)
    attenderId: cleanAttenderId,
    attenderName: cleanAttenderName || '',
    callAttenderId:   cleanAttenderId,
    callAttenderName: cleanAttenderName || '',
    // Lead owner at time of this call (program-scoped when USE_PROGRAM_OWNERS is enabled)
    leadOwnerAtTime:       effectiveOwnerId,
    leadOwnerNameAtTime:   effectiveOwnerName,
    programOwnerAtTime:    effectiveOwnerId,
    programOwnerNameAtTime: effectiveOwnerName,
    // Call metadata
    callDirection,
    callType: callDirection,
    callPurpose: callPurposeClean,
    callStatus:  callStatusClean,
    status:      status || callStatusClean || '',
    pipelineStage: evalResult.pipelineStage,
    queryStatus: evalResult.queryStatus || queryStatus || null,
    queryDetails: queryDetails || null,
    remark:       remark || queryDetails || '',
    callbackDate: cleanCallbackDate,
    callbackTime: cleanCallbackTime,
    callbackStatus: cleanCallbackStatus,
    calledFor:    targetCalledFor || '',
    calledForKey: normalizeCalledForKey(targetCalledFor || ''),
    source:       currentCallSource,
    leadOrigin:   originalSource,
    previousProgram: resolvedPreviousProgram,
    ...(status === 'Reg.Done' && Array.isArray(groupMembers) && groupMembers.length > 0 ? {
      groupMembers: groupMembers.map(m => ({ name: String(m?.name || m || '').trim() })).filter(m => m.name),
    } : {}),
    timestamp: nowIso,
    ...(payload.dataEntryOperatorId || payload.dataEntryOperatorName ? {
      dataEntryOperatorId: payload.dataEntryOperatorId || null,
      dataEntryOperatorName: payload.dataEntryOperatorName || null,
      enteredBy: payload.dataEntryOperatorName || null,
    } : {}),
  };

  // ── Clean rootUpdates ──────────────────────────────────────────────────
  delete rootUpdates.contactId;
  delete rootUpdates.id;
  delete rootUpdates._id;
  delete rootUpdates.history;
  delete rootUpdates.attenderStates;
  delete rootUpdates.programStates;
  delete rootUpdates.programs;
  delete rootUpdates.programOwners;
  delete rootUpdates.assignedTo;
  delete rootUpdates.leadOwner;          // ownership never changes via log-call
  delete rootUpdates.leadOwnerName;
  delete rootUpdates.ownerHistory;
  delete rootUpdates.groupMembers;

  const ownerCalledFor = existingContact.attenderStates?.[existingContact.leadOwner]?.calledFor ||
                         existingContact['Called For'] || existingContact.calledFor || '';

  const isNonOwnerSharedCall = !!(
    effectiveOwnerId &&
    effectiveOwnerId !== cleanAttenderId &&
    Array.isArray(existingContact.assignedTo) &&
    existingContact.assignedTo.length > 1
  );

  const isSameCalledFor = !targetCalledFor || !ownerCalledFor ||
    normalizeCalledForKey(targetCalledFor) === normalizeCalledForKey(ownerCalledFor);

  const shouldUpdateRootStage = !isNonOwnerSharedCall || isSameCalledFor;

  if (isNonOwnerSharedCall) {
    delete rootUpdates['Called For'];
    delete rootUpdates.calledFor;
    delete rootUpdates.Source;
    delete rootUpdates.source;
    delete rootUpdates.currentSource;
    delete rootUpdates.leadOrigin;
    delete rootUpdates.original_source;
    delete rootUpdates.originalSource;
  }

  // Normalize phone numbers if modified
  if (rootUpdates.Phone || rootUpdates.phone) {
    const p = String(rootUpdates.Phone || rootUpdates.phone).trim();
    rootUpdates.Phone = p;
    rootUpdates.phone = p;
    rootUpdates.normalizedPhone = p.replace(/\D/g, "");
  }

  const currentStageInDb = existingContact.pipelineStage || "1. New Lead";

  // ── $set payload ───────────────────────────────────────────────────────
  const setPayload = {
    ...rootUpdates,
    queryStatus:   evalResult.queryStatus || queryStatus || null,
    callPurpose:   callPurposeClean,
    status:        status || callStatusClean || 'Connected',
    callType:      callDirection,
    callDirection: callDirection,
    attemptCount:  evalResult.attemptCount,
    isAttenderCreditEligible: evalResult.isAttenderCreditEligible,
    closedReason: evalResult.closedReason,
    wasConnected: evalResult.wasConnected || existingContact.wasConnected || false,
    leadOrigin:      originalSource,
    source:          currentCallSource,
    updatedAt: nowIso,
    isAssigned: true,
    // Per-attender state (call-specific snapshot) — Authoritative follow-up per attender
    [`attenderStates.${cleanAttenderId}`]: {
      attenderId: cleanAttenderId,
      attenderName:  cleanAttenderName || '',
      callDirection,
      callType: callDirection,
      callPurpose:  callPurposeClean,
      callStatus:   callStatusClean,
      status:       status || callStatusClean || 'Connected',
      pipelineStage: evalResult.pipelineStage,
      queryStatus:  evalResult.queryStatus || queryStatus || null,
      queryDetails: queryDetails || null,
      remark:       remark || queryDetails || '',
      callbackDate: cleanCallbackDate,
      callbackTime: cleanCallbackTime,
      callbackStatus: cleanCallbackStatus,
      lastCalledAt: nowIso,
      calledFor:    targetCalledFor || existingContact.calledFor || existingContact['Called For'] || '',
      calledForKey: normalizeCalledForKey(targetCalledFor || ''),
      source:       currentCallSource,
      leadOrigin:   originalSource,
      previousProgram: resolvedPreviousProgram,
    },
  };

  const currentProgKey = normalizeCalledForKey(targetCalledFor || existingContact.calledFor || existingContact['Called For'] || '');
  if (cleanAttenderId && currentProgKey) {
    const progStateObj = {
      attenderId: cleanAttenderId,
      attenderName:  cleanAttenderName || '',
      programKey:    currentProgKey,
      program:       targetCalledFor || existingContact.calledFor || existingContact['Called For'] || '',
      pipelineStage: evalResult.pipelineStage,
      status:        status || callStatusClean || 'Connected',
      callDirection,
      callType:      callDirection,
      callPurpose:   callPurposeClean,
      callStatus:    callStatusClean,
      queryStatus:   evalResult.queryStatus || queryStatus || null,
      remark:        remark || queryDetails || '',
      callbackDate:  cleanCallbackDate,
      callbackTime:  cleanCallbackTime,
      callbackStatus: cleanCallbackStatus,
      source:        currentCallSource,
      leadOrigin:    originalSource,
      updatedAt:     nowIso
    };
    setPayload[`programs.${currentProgKey}.${cleanAttenderId}`] = progStateObj;
    setPayload[`programStates.${cleanAttenderId}.${currentProgKey}`] = progStateObj;
  }

  if (resolvedPreviousProgram !== undefined) {
    setPayload.previousProgram = resolvedPreviousProgram;
  }

  const isRegisteredLead = String(existingContact.pipelineStage || '').includes('Registered') ||
                           String(existingContact.status || '').toLowerCase() === 'reg.done' ||
                           (Array.isArray(existingContact.programRelationships) && existingContact.programRelationships.some(r => String(r?.status || '').toLowerCase().includes('reg')));
  const isIncomingRegStatus = String(status || '').toLowerCase().includes('reg.done') || String(status || '').toLowerCase() === 'registered';

  if (!isNonOwnerSharedCall) {
    setPayload.callPurpose = callPurposeClean;
    setPayload.callStatus = callStatusClean;
    setPayload.status = (isRegisteredLead && !isIncomingRegStatus)
      ? (existingContact.status || 'Reg.Done')
      : (status || existingContact.status || 'Pending');
    setPayload.queryStatus = evalResult.queryStatus || queryStatus || existingContact.queryStatus || null;
    setPayload.queryDetails = queryDetails || existingContact.queryDetails || null;
    setPayload.source = currentCallSource;
    // Root callback is updated for non-shared leads as secondary cache
    setPayload.callbackDate = cleanCallbackDate;
    setPayload.callbackTime = cleanCallbackTime;
    setPayload.callbackStatus = cleanCallbackStatus;
    const resolvedCalledFor = calledFor || rootUpdates.calledFor || rootUpdates['Called For'];
    if (resolvedCalledFor) {
      setPayload.calledFor = resolvedCalledFor;
    }
  } else if (isSameCalledFor) {
    // If working on the SAME program, update status/callPurpose on root for visibility
    setPayload.callPurpose = callPurposeClean;
    setPayload.callStatus = callStatusClean;
    setPayload.status = (isRegisteredLead && !isIncomingRegStatus)
      ? (existingContact.status || 'Reg.Done')
      : (status || existingContact.status || 'Pending');
  } else {
    // Non-owner shared call on DIFFERENT program: root status, callPurpose, callStatus must NOT be overwritten
    delete setPayload.status;
    delete setPayload.callPurpose;
    delete setPayload.callStatus;
  }

  if (isLeadClosed && shouldUpdateRootStage) {
    setPayload.callbackDate = null;
    setPayload.callbackTime = null;
    setPayload.callbackStatus = null;
  }

  // Set leadOwner only on FIRST assignment (additive — never overwrites)
  if (isNewOwnerAssignment) {
    setPayload.leadOwner     = cleanAttenderId;
    setPayload.leadOwnerName = cleanAttenderName || '';
  }

  // Set per-program owner only on FIRST qualifying interaction for this program
  if (useProgramOwners && programOwnerInfo.isNewProgramOwner && programOwnerInfo.calledForKey) {
    setPayload[`programOwners.${programOwnerInfo.calledForKey}`] = {
      attenderId:   programOwnerInfo.ownerId || cleanAttenderId,
      attenderName: programOwnerInfo.ownerName || cleanAttenderName || '',
      calledFor:    targetCalledFor,
      calledForKey: programOwnerInfo.calledForKey,
      assignedAt:   programOwnerInfo.assignedAt || nowIso,
      source:       programOwnerInfo.callSource || currentCallSource || '',
    };
  }

  // Conditionally update root pipelineStage ONLY for SALES calls (never QUERY or REMINDER)
  const isSalesCall = callPurposeClean === 'SALES';
  const stageChanged = evalResult.pipelineStage && evalResult.pipelineStage !== currentStageInDb;
  if (isSalesCall && shouldUpdateRootStage && stageChanged && canTransitionServer(currentStageInDb, evalResult.pipelineStage, {
    callStatus: callStatusClean,
    status,
    closedReason: evalResult.closedReason,
  })) {
    setPayload.pipelineStage = evalResult.pipelineStage;
  }

  // ── programRelationships[] — ATOMIC merge strategy ────────────────────
  const calledForKey    = normalizeCalledForKey(targetCalledFor);
  const contactStrId    = String(existingContact._id || cleanContactId);

  const hasProgramRelUpdate = !!(evalResult.programRelationshipUpdate && targetCalledFor);

  if (hasProgramRelUpdate) {
    setPayload.pendingProgramRelationship = {
      program:    targetCalledFor,
      calledForKey,
      status:     evalResult.programRelationshipUpdate.status,
      evidenceCallId: callId,
      pendingAt:  nowIso,
    };
  } else {
    setPayload.pendingProgramRelationship = null;
  }

  const updateOps = {
    $set:      setPayload,
    $addToSet: { assignedTo: cleanAttenderId },
    $push:     { history: historyItem },
  };

  const updateResult = await db.collection('contacts').updateOne(
    { $or: [{ _id: queryId }, { id: cleanContactId }, { _id: cleanContactId }] },
    updateOps
  );

  // ── Atomic programRelationships array swap ─────────────────────────────
  if (targetCalledFor && calledForKey) {
    const relEntry = {
      program:        targetCalledFor,
      status:         evalResult.programRelationshipUpdate ? evalResult.programRelationshipUpdate.status : (status || evalResult.pipelineStage),
      pipelineStage:  evalResult.pipelineStage,
      calledForKey,
      updatedAt:      nowIso,
      evidenceCallId: callId,
    };
    const contactQuery = { $or: [{ _id: queryId }, { id: cleanContactId }] };
    try {
      await db.collection('contacts').updateOne(
        contactQuery,
        { $pull: { programRelationships: { calledForKey } } }
      );
      await db.collection('contacts').updateOne(
        contactQuery,
        {
          $push: { programRelationships: relEntry },
          $set:  { pendingProgramRelationship: null },
        }
      );
    } catch (prErr) {
      console.warn('[LOG-CALL] programRelationship write failed for', contactStrId, prErr.message);
    }
  }

  // ── Registrations collection ───────────────────────────────────────────
  let registrationWarning = null;
  if (status === "Reg.Done") {
    const cleanRegCalledFor = targetCalledFor.includes(",")
      ? targetCalledFor.split(",")[0].trim()
      : targetCalledFor;
    const regCalledForKey = normalizeCalledForKey(cleanRegCalledFor);
    const regId = `reg_${contactStrId}_${regCalledForKey}`;
    const regOwnerInfo = resolveProgramOwnerForCall(
      existingContact,
      cleanRegCalledFor,
      { attenderId: cleanAttenderId, attenderName: cleanAttenderName },
      {
        useProgramOwners,
        callPurpose: callPurposeClean,
        status,
        callStatus: callStatusClean,
      }
    );
    const regLeadOwnerId   = regOwnerInfo.ownerId   || currentLeadOwner     || cleanAttenderId;
    const regLeadOwnerName = regOwnerInfo.ownerName || currentLeadOwnerName || cleanAttenderName || '';
    try {
      await upsertRegistrationsForCall(db, {
        contactStrId,
        primaryName: existingContact.Name || existingContact.name || rootUpdates.Name || '',
        phone: existingContact.Phone || existingContact.phone || rootUpdates.Phone || '',
        khoji: rootUpdates.Khoji || rootUpdates.khoji || existingContact.Khoji || existingContact.khoji || '',
        cleanRegCalledFor,
        regCalledForKey,
        cleanAttenderId,
        cleanAttenderName: cleanAttenderName || '',
        regLeadOwnerId,
        regLeadOwnerName,
        originalSource,
        currentCallSource,
        nowIso,
        groupMembers,
      });
      const regRelEntry = {
        program: cleanRegCalledFor,
        status:  'Registered / Won',
        calledForKey: regCalledForKey,
        registrationId: regId,
        updatedAt: nowIso,
        evidenceCallId: callId,
      };
      const contactQuery = { $or: [{ _id: queryId }, { id: cleanContactId }] };
      await db.collection('contacts').updateOne(
        contactQuery,
        { $pull: { programRelationships: { calledForKey: regCalledForKey } } }
      );
      await db.collection('contacts').updateOne(
        contactQuery,
        {
          $push: { programRelationships: regRelEntry },
          $set:  { pendingProgramRelationship: null },
        }
      );
    } catch (regErr) {
      if (regErr.code === 11000 || regErr.message?.includes('E11000')) {
        registrationWarning = `Duplicate registration key for ${contactStrId}/${regCalledForKey}: ${regErr.message}`;
        console.warn('[REGISTRATION DUP]', registrationWarning);
      } else {
        throw regErr;
      }
    }
  } else if (
    callPurposeClean === 'SALES' &&
    existingContact.status === 'Reg.Done' &&
    ['Not Interested', 'Wrong No', 'Called by mistake', 'Not possible'].includes(status)
  ) {
    const regDeleteFilter = {
      $or: [
        { contactId: contactStrId, calledForKey },
        { registrationId: `reg_${contactStrId}_${calledForKey}` },
      ],
    };
    const toDelete = await db.collection('registrations')
      .find(regDeleteFilter, { projection: { _id: 1, registrationId: 1 } })
      .toArray();
    if (toDelete.length > 0) {
      await db.collection('sync_tombstones').insertMany(
        toDelete.map(r => ({
          collection: 'registrations',
          targetId: r._id ? r._id.toString() : null,
          registrationId: r.registrationId || null,
          deletedAt: nowIso,
        }))
      ).catch(() => {});
    }
    await db.collection('registrations').deleteMany(regDeleteFilter);
  }

  // ── Return updated contact ─────────────────────────────────────────────
  const updatedDoc = await db.collection('contacts').findOne({ _id: existingContact._id });
  const formattedDoc = updatedDoc
    ? { ...updatedDoc, id: updatedDoc._id.toString(), _id: updatedDoc._id.toString() }
    : null;

  return {
    success:       true,
    ...(registrationWarning ? { registrationWarning } : {}),
    modifiedCount: updateResult.modifiedCount,
    pipelineStage: evalResult.pipelineStage,
    attemptCount:  evalResult.attemptCount,
    callId,
    loggedHistory: historyItem,
    updatedContact: formattedDoc,
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const client = await clientPromise;
    const db     = client.db('tgf_crm');
    let { attenderId, attenderName, status } = req.body || {};

    const isAuthorized = await verifyAttenderAccess(db, session, attenderId);
    if (!isAuthorized) {
      return res.status(403).json({ success: false, error: 'Forbidden: Cannot log call for this attender' });
    }

    if (session.role === 'data_entry') {
      req.body.dataEntryOperatorId = session.id;
      req.body.dataEntryOperatorName = session.name;
    }

    const label = attenderName ? `${attenderName} (${attenderId})` : (attenderId || 'unknown');
    console.log(`[ATTENDER API REQ] /api/contacts/log-call | Attender: "${label}" | Outcome: "${status || 'Call Logged'}"`);

    const result = await executeLogCall(db, req.body || {});
    return res.status(200).json(result);
  } catch (error) {
    console.error('[LOG-CALL ERROR]', error);
    const statusCode = error.message === 'Contact not found' ? 404 : (error.message?.includes('required') ? 400 : 500);
    return res.status(statusCode).json({ success: false, error: error.message });
  }
}
