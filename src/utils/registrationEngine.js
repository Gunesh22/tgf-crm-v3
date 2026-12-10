// src/utils/registrationEngine.js
import { PIPELINE_STAGES } from './pipelineEngine.js';

export function determineCallType(obj, linkedContact = null) {
  if (!obj && !linkedContact) return 'outgoing';

  const checkIncoming = (target) => {
    if (!target || typeof target !== 'object') return false;
    if (target.isIncoming === true) return true;
    
    const ct = String(target.callType || target.callDirection || target.type || target.call_type || target.call_direction || '').toLowerCase().trim();
    if (ct === 'incoming' || ct === 'in' || ct === 'incoming call' || ct === 'incoming calls' || ct.includes('incoming')) return true;

    const pid = String(target.programId || target.program_id || '').toLowerCase().trim();
    if (pid === 'incoming' || pid === 'incoming-calls' || pid === 'incoming calls' || pid.includes('incoming')) return true;

    const src = String(target.source || target.Source || '').toLowerCase().trim();
    if (src === 'incoming' || src === 'incoming calls' || src === 'incoming call') return true;

    const cp = String(target.callPurpose || target.call_purpose || '').toLowerCase().trim();
    if (cp === 'incoming') return true;

    return false;
  };

  const checkOutgoing = (target) => {
    if (!target || typeof target !== 'object') return false;
    if (target.isIncoming === false) return true;

    const ct = String(target.callType || target.callDirection || target.type || target.call_type || target.call_direction || '').toLowerCase().trim();
    if (ct === 'outgoing' || ct === 'out' || ct === 'outgoing call' || ct === 'outgoing calls' || ct.includes('outgoing')) return true;

    const cp = String(target.callPurpose || target.call_purpose || '').toLowerCase().trim();
    if (cp === 'outgoing') return true;

    return false;
  };

  // 1. Prioritize the FIRST call entry in history (Lead Origin)
  const evalFirstCall = (historyArr) => {
    if (!Array.isArray(historyArr) || historyArr.length === 0) return null;
    const firstCall = historyArr[0];
    if (firstCall) {
      if (checkIncoming(firstCall)) return 'incoming';
      if (checkOutgoing(firstCall)) return 'outgoing';
    }
    return null;
  };

  if (linkedContact && Array.isArray(linkedContact.history)) {
    const histResult = evalFirstCall(linkedContact.history);
    if (histResult) return histResult;
  }

  if (Array.isArray(obj?.history)) {
    const histResult = evalFirstCall(obj.history);
    if (histResult) return histResult;
  }

  // 2. Direct check on linkedContact origin
  if (linkedContact) {
    if (checkIncoming(linkedContact)) return 'incoming';
    if (checkOutgoing(linkedContact)) return 'outgoing';
  }

  // 3. Direct check on obj
  if (checkIncoming(obj)) return 'incoming';
  if (checkOutgoing(obj)) return 'outgoing';

  return 'outgoing';
}

export function parseTimestamp(t) {
  if (!t) return null;
  if (t instanceof Date) return isNaN(t.getTime()) ? null : t;
  if (typeof t.toDate === 'function') return t.toDate();
  if (typeof t.toMillis === 'function') return new Date(t.toMillis());
  if (typeof t === 'object') {
    if (t.seconds !== undefined || t._seconds !== undefined) {
      const sec = t.seconds !== undefined ? t.seconds : t._seconds;
      const nsec = t.nanoseconds !== undefined ? t.nanoseconds : (t._nanoseconds || 0);
      return new Date(sec * 1000 + Math.round(nsec / 1000000));
    }
    const inner = t.date || t.$date || t.value || t.iso || t.formatted || t.startDate || t.endDate;
    if (inner && inner !== t) return parseTimestamp(inner);
  }
  if (typeof t === 'number') return new Date(t);
  if (typeof t === 'string') {
    const parsed = new Date(t);
    if (!isNaN(parsed.getTime())) return parsed;
    const cleaned = t.replace(/-/g, '/');
    const parsedCleaned = new Date(cleaned);
    if (!isNaN(parsedCleaned.getTime())) return parsedCleaned;
  }
  return null;
}

export function parseLocalDateBoundaries(dateStr, isEnd = false) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.split('-').map(p => parseInt(p, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  let yr, mn, dy;
  if (parts[0] > 1000) {
    [yr, mn, dy] = parts;
  } else {
    [dy, mn, yr] = parts;
  }
  if (isEnd) {
    return new Date(yr, mn - 1, dy, 23, 59, 59, 999);
  } else {
    return new Date(yr, mn - 1, dy, 0, 0, 0, 0);
  }
}

export function renderVal(val, fallback = '—') {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'object') {
    if (val.name) return String(val.name);
    if (val.label) return String(val.label);
    if (val.value) return String(val.value);
    if (val.title) return String(val.title);
    try {
      return JSON.stringify(val);
    } catch {
      return fallback;
    }
  }
  return String(val);
}

export function getContactName(log, attempt) {
  const attName = attempt?.Name || attempt?.contactName || attempt?.name;
  if (attName && String(attName).trim()) return String(attName).trim();
  if (!log || typeof log !== 'object') return 'Unknown';

  const val = log.Name || log.name || log.leadName || log['Lead Name'] || log['Full Name'] || log.caller || log.fullName;
  if (val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
  return 'Unknown';
}

export function getContactPhone(log, attempt) {
  const attPhone = attempt?.Phone || attempt?.contactPhone || attempt?.phone || attempt?.Mobile || attempt?.mobile;
  if (attPhone && String(attPhone).trim()) return String(attPhone).trim();
  if (!log || typeof log !== 'object') return '';

  const val = log.Phone || log.Mobile || log.phone || log.mobile || log.contactPhone || log.normalizedPhone || log['Mobile Number'] || log['Phone Number'];
  if (val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
  return '';
}

export function getContactCity(log, attempt) {
  const attCity = attempt?.City || attempt?.city || attempt?.contactCity;
  if (attCity && String(attCity).trim() && String(attCity).trim() !== '—') return String(attCity).trim();
  if (!log || typeof log !== 'object') return '';

  const val = log.City || log.city || log.location || log['Khoji City'];
  if (val !== undefined && val !== null && String(val).trim() !== '' && String(val).trim() !== '—') return String(val).trim();
  return '';
}

export function getContactLeadOrigin(log, attempt) {
  const extractFromObj = (obj) => {
    if (!obj || typeof obj !== 'object') return '';
    const directVal = obj.leadOrigin || obj.original_source || obj.originalSource || obj['Lead Origin'] || obj.lead_origin;
    if (directVal && String(directVal).trim() && String(directVal).trim() !== '—') {
      const trimmed = String(directVal).trim();
      const lower = trimmed.toLowerCase();
      if (['incoming', 'incoming call', 'incoming-calls', 'outgoing', 'outgoing call', 'outgoing calls', 'outgoing-calls', 'call', 'calls', 'general', 'unspecified', 'unassigned', 'none', 'na', 'null', 'undefined', '-', 'direct / organic', 'direct / online', 'direct online', 'direct organic', 'direct', 'organic', 'online/direct', 'online direct'].includes(lower)) {
        return '';
      }
      return trimmed;
    }
    return '';
  };

  // 1. Direct check on attempt object (only explicit original_source / leadOrigin)
  if (attempt && typeof attempt === 'object') {
    const attOrigin = extractFromObj(attempt, false);
    if (attOrigin) return attOrigin;
  }

  // 2. Determine target program key / name from attempt
  let targetProgramKey = '';
  if (typeof attempt === 'string') {
    targetProgramKey = attempt.trim().toLowerCase().replace(/[\s_-]+/g, '');
  } else if (attempt && typeof attempt === 'object') {
    const rawProg = attempt.calledFor || attempt.called_for || attempt.calledForKey || attempt.programName || attempt.programId || '';
    if (rawProg) targetProgramKey = String(rawProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
  }

  // 3. Check log object itself if log is a registration/history record for that program
  if (log && typeof log === 'object') {
    const logProgKey = String(log.calledFor || log.called_for || log.calledForKey || log.programName || log.programId || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (targetProgramKey && logProgKey && (logProgKey === targetProgramKey || logProgKey.includes(targetProgramKey) || targetProgramKey.includes(logProgKey))) {
      const logOrigin = extractFromObj(log);
      if (logOrigin) return logOrigin;
    }
  }

  if (!log || typeof log !== 'object') return '';

  // 4. Search history for specific program context (earliest call for lead origin)
  if (targetProgramKey && Array.isArray(log.history) && log.history.length > 0) {
    for (let i = 0; i < log.history.length; i++) {
      const h = log.history[i];
      const hProgKey = String(h?.calledFor || h?.called_for || h?.calledForKey || h?.programName || h?.programId || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
      if (hProgKey && (hProgKey === targetProgramKey || hProgKey.includes(targetProgramKey) || targetProgramKey.includes(hProgKey))) {
        const hOrigin = extractFromObj(h);
        if (hOrigin) return hOrigin;
      }
    }
  }

  // 4b. Search programStates for specific program key
  if (targetProgramKey && log.programStates && typeof log.programStates === 'object') {
    for (const attMap of Object.values(log.programStates)) {
      if (attMap && typeof attMap === 'object') {
        for (const [pKey, pObj] of Object.entries(attMap)) {
          const cleanPKey = String(pKey).trim().toLowerCase().replace(/[\s_-]+/g, '');
          if (cleanPKey === targetProgramKey || cleanPKey.includes(targetProgramKey) || targetProgramKey.includes(cleanPKey)) {
            const pOrigin = extractFromObj(pObj);
            if (pOrigin) return pOrigin;
          }
        }
      }
    }
  }

  // 4c. Search attenderStates for specific program key or calledFor
  if (targetProgramKey && log.attenderStates && typeof log.attenderStates === 'object') {
    for (const stObj of Object.values(log.attenderStates)) {
      if (stObj && typeof stObj === 'object') {
        const stProg = stObj.calledFor || stObj.called_for || stObj.calledForKey || stObj.program || '';
        const cleanStKey = String(stProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
        if (cleanStKey && (cleanStKey === targetProgramKey || cleanStKey.includes(targetProgramKey) || targetProgramKey.includes(cleanStKey))) {
          const stOrigin = extractFromObj(stObj);
          if (stOrigin) return stOrigin;
        }
      }
    }
  }

  // 5. Fallback: direct extract from log object
  let origin = extractFromObj(log);
  if (origin) return origin;

  // 6. Fallback: earliest history entry
  if (Array.isArray(log.history) && log.history.length > 0) {
    for (let i = 0; i < log.history.length; i++) {
      const hOrigin = extractFromObj(log.history[i]);
      if (hOrigin) return hOrigin;
    }
  }

  return '';
}

export function getContactSource(log, attempt) {
  const extractFromObj = (obj) => {
    if (!obj || typeof obj !== 'object') return '';
    const directVal = obj.currentSource || obj.source || obj.Source || obj.conversionSource || obj.callSource;
    if (directVal && String(directVal).trim() && String(directVal).trim() !== '—') {
      const trimmed = String(directVal).trim();
      const lower = trimmed.toLowerCase();
      if (['incoming', 'incoming call', 'incoming-calls', 'outgoing', 'outgoing call', 'outgoing calls', 'outgoing-calls', 'call', 'calls', 'general', 'unspecified', 'unassigned', 'none', 'na', 'null', 'undefined', '-', 'direct / organic', 'direct / online', 'direct online', 'direct organic', 'direct', 'organic', 'online/direct', 'online direct'].includes(lower)) {
        return '';
      }
      return trimmed;
    }
    return '';
  };

  // 1. Direct check on attempt object
  if (attempt && typeof attempt === 'object') {
    const attSrc = extractFromObj(attempt);
    if (attSrc) return attSrc;
  }

  // 2. Determine target program key / name from attempt
  let targetProgramKey = '';
  if (typeof attempt === 'string') {
    targetProgramKey = attempt.trim().toLowerCase().replace(/[\s_-]+/g, '');
  } else if (attempt && typeof attempt === 'object') {
    const rawProg = attempt.calledFor || attempt.called_for || attempt.calledForKey || attempt.programName || attempt.programId || '';
    if (rawProg) targetProgramKey = String(rawProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
  }

  // 3. Check log object itself if log is a registration/history record for that program
  if (log && typeof log === 'object') {
    const logProgKey = String(log.calledFor || log.called_for || log.calledForKey || log.programName || log.programId || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (targetProgramKey && logProgKey && (logProgKey === targetProgramKey || logProgKey.includes(targetProgramKey) || targetProgramKey.includes(logProgKey))) {
      const logSrc = extractFromObj(log);
      if (logSrc) return logSrc;
    }
  }

  if (!log || typeof log !== 'object') return '';

  // 4. Search history for specific program context (latest call for that specific program)
  if (targetProgramKey && Array.isArray(log.history) && log.history.length > 0) {
    for (let i = log.history.length - 1; i >= 0; i--) {
      const h = log.history[i];
      const hProgKey = String(h?.calledFor || h?.called_for || h?.calledForKey || h?.programName || h?.programId || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
      if (hProgKey && (hProgKey === targetProgramKey || hProgKey.includes(targetProgramKey) || targetProgramKey.includes(hProgKey))) {
        const hSrc = extractFromObj(h);
        if (hSrc) return hSrc;
      }
    }
  }

  // 4b. Search programStates for specific program key
  if (targetProgramKey && log.programStates && typeof log.programStates === 'object') {
    for (const attMap of Object.values(log.programStates)) {
      if (attMap && typeof attMap === 'object') {
        for (const [pKey, pObj] of Object.entries(attMap)) {
          const cleanPKey = String(pKey).trim().toLowerCase().replace(/[\s_-]+/g, '');
          if (cleanPKey === targetProgramKey || cleanPKey.includes(targetProgramKey) || targetProgramKey.includes(cleanPKey)) {
            const pSrc = extractFromObj(pObj);
            if (pSrc) return pSrc;
          }
        }
      }
    }
  }

  // 5. Search attenderStates for specific program key or calledFor
  if (targetProgramKey && log.attenderStates && typeof log.attenderStates === 'object') {
    for (const stObj of Object.values(log.attenderStates)) {
      if (stObj && typeof stObj === 'object') {
        const stProg = stObj.calledFor || stObj.called_for || stObj.calledForKey || stObj.program || '';
        const cleanStKey = String(stProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
        if (cleanStKey && (cleanStKey === targetProgramKey || cleanStKey.includes(targetProgramKey) || targetProgramKey.includes(cleanStKey))) {
          const stSrc = extractFromObj(stObj);
          if (stSrc) return stSrc;
        }
      }
    }
  }

  // 6. If targetProgramKey is specified but NOT found in history/states for that program:
  // Return root extractFromObj(log) ONLY if root log explicitly has source AND log's own program matches or is unspecified.
  if (targetProgramKey) {
    const logProgKey = String(log.calledFor || log.called_for || log.calledForKey || log.programName || log.programId || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!logProgKey || logProgKey === targetProgramKey || logProgKey.includes(targetProgramKey) || targetProgramKey.includes(logProgKey)) {
      const directSrc = extractFromObj(log);
      if (directSrc) return directSrc;
    }
    return '';
  }

  // 7. General fallback when no target program context is specified:
  let src = extractFromObj(log);
  if (src) return src;

  if (Array.isArray(log.history) && log.history.length > 0) {
    for (let i = log.history.length - 1; i >= 0; i--) {
      const hSrc = extractFromObj(log.history[i]);
      if (hSrc) return hSrc;
    }
  }

  if (log.attenderStates && typeof log.attenderStates === 'object') {
    for (const st of Object.values(log.attenderStates)) {
      const stSrc = extractFromObj(st);
      if (stSrc) return stSrc;
    }
  }

  return '';
}

export function isStageRegisteredWon(c) {
  if (!c) return false;
  const stage = String(c.pipelineStage || '').toLowerCase().trim();
  const status = String(c.status || '').toLowerCase().trim();
  if (stage === 'existing alumni' || stage === 'alumni') return false;
  if (status.includes('already reg') || status.includes('shivir done') || status.includes('alumni')) {
    return false;
  }
  if (stage.includes('registered') || stage.includes('won') || stage === '6. registered / won') return true;
  if ((status.includes('reg.done') || status.includes('registered')) && !status.includes('already reg')) return true;
  if (Array.isArray(c.history) && c.history.some(h => {
    const hs = String(h.status || '').toLowerCase().trim();
    if (hs.includes('already reg') || hs.includes('shivir done') || hs.includes('alumni')) return false;
    return hs.includes('reg.done') || hs.includes('registered');
  })) return true;
  if (c.attenderStates && typeof c.attenderStates === 'object') {
    return Object.values(c.attenderStates).some(st => {
      const ss = String(st?.status || '').toLowerCase().trim();
      if (ss.includes('already reg') || ss.includes('shivir done') || ss.includes('alumni')) return false;
      return ss.includes('reg.done') || ss.includes('registered');
    });
  }
  return false;
}

export function isRawIdString(str) {
  if (!str || typeof str !== 'string') return false;
  const trimmed = str.trim();
  if (/^[a-fA-F0-9]{24}$/.test(trimmed)) return true;
  if (/^[a-zA-Z0-9_-]{15,32}$/.test(trimmed)) {
    const cleanLower = trimmed.toLowerCase().replace(/[\s_-]+/g, '');
    const knownPrograms = [
      'tgfinfo', 'cbtbasic', 'cbtavd', 'offma', 'onma', 'onmahindi', 'kidsshivir',
      'yoga1month', 'nisargdhyan', 'shsh', 'other', 'book', 'incomingcalls', 'general',
      'querydesk', 'reminderdesk', 'existingalumni', 'unassigned'
    ];
    if (knownPrograms.includes(cleanLower)) return false;
    if (/[A-Z]/.test(trimmed) && /[a-z]/.test(trimmed) && /[0-9]/.test(trimmed) && !trimmed.includes(' ')) return true;
    if (/[A-Z]/.test(trimmed) && /[a-z]/.test(trimmed) && trimmed.length >= 18 && !trimmed.includes(' ')) return true;
    if (trimmed.length >= 20 && !trimmed.includes(' ')) return true;
  }
  return false;
}

export function isUseProgramOwnersEnabled() {
  if (typeof process !== 'undefined' && process.env && process.env.USE_PROGRAM_OWNERS === 'false') {
    return false;
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      if (window.localStorage.getItem('USE_PROGRAM_OWNERS') === 'false') return false;
    } catch {
      // ignore storage errors
    }
  }
  return true;
}

export function getProgramOwnerFromContact(contact, calledForOrKey = '') {
  if (!contact || typeof contact !== 'object') return null;
  const raw = String(calledForOrKey || '').trim().toLowerCase();
  if (!raw || raw === 'general' || raw === 'reminder' || raw === 'invitation-call' || raw === 'invitationcall') {
    return null;
  }
  const hyphenKey = raw.replace(/[\s_-]+/g, '-');
  const compactTarget = raw.replace(/[\s_-]+/g, '');

  // 1. Authoritative contact.programOwners map
  if (contact.programOwners && typeof contact.programOwners === 'object') {
    if (contact.programOwners[hyphenKey] && contact.programOwners[hyphenKey].attenderId) {
      return contact.programOwners[hyphenKey];
    }
    for (const [k, entry] of Object.entries(contact.programOwners)) {
      if (!entry || !entry.attenderId) continue;
      const compactK = String(k).toLowerCase().replace(/[\s_-]+/g, '');
      const compactProg = String(entry.calledFor || '').toLowerCase().replace(/[\s_-]+/g, '');
      if (compactK === compactTarget || (compactProg && compactProg === compactTarget)) {
        return entry;
      }
    }
  }

  // 2. Fallback: derive first qualifying touch for this specific program from contact.history
  if (Array.isArray(contact.history) && contact.history.length > 0) {
    const sorted = [...contact.history].sort((a, b) => {
      const ta = parseTimestamp(a?.timestamp || a?.createdAt || a?.date)?.getTime() || 0;
      const tb = parseTimestamp(b?.timestamp || b?.createdAt || b?.date)?.getTime() || 0;
      return ta - tb;
    });
    for (const h of sorted) {
      if (!h) continue;
      const hProg = h.calledFor || h['Called For'] || h.calledForKey || h.program || '';
      const hCompact = String(hProg).toLowerCase().replace(/[\s_-]+/g, '');
      if (!hCompact || hCompact !== compactTarget) continue;
      const purpose = String(h.callPurpose || '').toUpperCase().trim();
      const st = String(h.status || h.callStatus || '').toLowerCase().trim();
      if (purpose === 'REMINDER' || st === 'reminder') continue;
      const hAttId = String(h.attenderId || h.callAttenderId || h.userId || '').trim();
      if (!hAttId || hAttId === 'unknown' || hAttId === 'legacy') continue;
      return {
        attenderId: hAttId,
        attenderName: String(h.attenderName || h.callAttenderName || h.user || '').trim(),
        calledFor: hProg,
        calledForKey: hyphenKey,
      };
    }
  }

  return null;
}

// ── Canonical Attribution Resolver ──────────────────────────────────────────
export function resolveRegistrationAttribution(reg = {}, contact = null, calledForKey = '') {
  const r = reg || {};
  // 1. Identify Converting Attender (the person who actually made the converting call)
  let converterName = '';
  let converterId = '';

  if (r.convertedBy && String(r.convertedBy).trim() && !isRawIdString(r.convertedBy)) {
    converterName = String(r.convertedBy).trim();
  } else if (r.attenderName && String(r.attenderName).trim() && !isRawIdString(r.attenderName)) {
    converterName = String(r.attenderName).trim();
  }
  if (r.attenderId && String(r.attenderId).trim()) {
    converterId = String(r.attenderId).trim();
  }

  // Scan contact attenderStates and history for the specific program Reg.Done event
  if (contact) {
    const isStatusReg = (st) => {
      const s = String(st || '').toLowerCase().trim();
      return (s.includes('reg.done') || s.includes('registered')) && !s.includes('already reg') && !s.includes('shivir done') && !s.includes('alumni');
    };

    if (contact.attenderStates && typeof contact.attenderStates === 'object') {
      for (const [stAttId, st] of Object.entries(contact.attenderStates)) {
        if (!st) continue;
        const stProg = st.calledFor || st.called_for || st.calledForKey || st.program || '';
        const stKey = String(stProg).toLowerCase().replace(/[\s_-]+/g, '');
        const matchesProg = !calledForKey || !stKey || stKey === calledForKey || stKey.includes(calledForKey) || calledForKey.includes(stKey);
        if (matchesProg && isStatusReg(st.status || st.Status)) {
          if (!converterName && st.attenderName && !isRawIdString(st.attenderName)) converterName = String(st.attenderName).trim();
          if (!converterId && stAttId !== 'legacy') converterId = String(st.attenderId || stAttId).trim();
        }
      }
    }

    if ((!converterName || !converterId) && Array.isArray(contact.history)) {
      for (let i = contact.history.length - 1; i >= 0; i--) {
        const h = contact.history[i];
        if (!h) continue;
        const hProg = h.calledFor || h.called_for || h.calledForKey || h.program || '';
        const hKey = String(hProg).toLowerCase().replace(/[\s_-]+/g, '');
        const matchesProg = !calledForKey || !hKey || hKey === calledForKey || hKey.includes(calledForKey) || calledForKey.includes(hKey);
        if (matchesProg && isStatusReg(h.status)) {
          const hName = h.attenderName || h.user || h.attender;
          if (!converterName && hName && !isRawIdString(hName)) {
            converterName = String(hName).trim();
          }
          const hId = h.attenderId || h.userId;
          if (!converterId && hId) {
            converterId = String(hId).trim();
          }
          break;
        }
      }
    }
  }

  // 2. Identify Lead Owner (per-program owner first when enabled, then legacy contact leadOwner)
  let leadOwnerId = '';
  let leadOwnerName = '';
  const progLookupKey = calledForKey || r.calledForKey || r.calledFor || r.programName || '';
  const programOwnerEntry = isUseProgramOwnersEnabled()
    ? getProgramOwnerFromContact(contact, progLookupKey)
    : null;

  if (programOwnerEntry?.attenderId && String(programOwnerEntry.attenderId).trim()) {
    leadOwnerId = String(programOwnerEntry.attenderId).trim();
  } else if (r.leadOwner && String(r.leadOwner).trim()) {
    leadOwnerId = String(r.leadOwner).trim();
  } else if (contact?.leadOwner && String(contact.leadOwner).trim()) {
    leadOwnerId = String(contact.leadOwner).trim();
  } else if (contact?.attenderId && String(contact.attenderId).trim()) {
    leadOwnerId = String(contact.attenderId).trim();
  }

  if (programOwnerEntry?.attenderName && String(programOwnerEntry.attenderName).trim() && !isRawIdString(programOwnerEntry.attenderName)) {
    leadOwnerName = String(programOwnerEntry.attenderName).trim();
  } else if (r.leadOwnerName && String(r.leadOwnerName).trim() && !isRawIdString(r.leadOwnerName)) {
    leadOwnerName = String(r.leadOwnerName).trim();
  } else if (contact?.leadOwnerName && String(contact.leadOwnerName).trim() && !isRawIdString(contact.leadOwnerName)) {
    leadOwnerName = String(contact.leadOwnerName).trim();
  } else if (contact?.attenderName && String(contact.attenderName).trim() && !isRawIdString(contact.attenderName)) {
    leadOwnerName = String(contact.attenderName).trim();
  }

  // Fallbacks
  if (!leadOwnerId && converterId) leadOwnerId = converterId;
  if (!leadOwnerName && converterName) leadOwnerName = converterName;
  if (!converterId && leadOwnerId) converterId = leadOwnerId;
  if (!converterName && leadOwnerName) converterName = leadOwnerName;

  // 3. Shared conversion check
  const cleanConvId = String(converterId || '').toLowerCase().trim();
  const cleanOwnId = String(leadOwnerId || '').toLowerCase().trim();
  const cleanConvName = String(converterName || '').toLowerCase().trim();
  const cleanOwnName = String(leadOwnerName || '').toLowerCase().trim();

  let isSharedConversion = false;
  if (cleanConvId && cleanOwnId && cleanConvId !== cleanOwnId && cleanConvId !== 'unknown' && cleanOwnId !== 'unknown' && cleanConvId !== 'legacy' && cleanOwnId !== 'legacy') {
    isSharedConversion = true;
  } else if (cleanConvName && cleanOwnName && cleanConvName !== cleanOwnName && cleanConvName !== 'unknown' && cleanOwnName !== 'unknown' && cleanConvName !== 'unassigned' && cleanOwnName !== 'unassigned') {
    isSharedConversion = true;
  }

  // Sets for lookup
  const allAssociatedAttenderIds = new Set();
  if (leadOwnerId) allAssociatedAttenderIds.add(String(leadOwnerId));
  if (converterId) allAssociatedAttenderIds.add(String(converterId));
  if (r.attenderId) allAssociatedAttenderIds.add(String(r.attenderId));
  if (contact?.attenderId) allAssociatedAttenderIds.add(String(contact.attenderId));
  if (Array.isArray(contact?.assignedTo)) contact.assignedTo.forEach(id => allAssociatedAttenderIds.add(String(id)));
  if (Array.isArray(r.assignedTo)) r.assignedTo.forEach(id => allAssociatedAttenderIds.add(String(id)));

  const allAssociatedAttenderNames = new Set();
  if (leadOwnerName) allAssociatedAttenderNames.add(String(leadOwnerName).toLowerCase().trim());
  if (converterName) allAssociatedAttenderNames.add(String(converterName).toLowerCase().trim());
  if (r.attenderName) allAssociatedAttenderNames.add(String(r.attenderName).toLowerCase().trim());
  if (contact?.attenderName) allAssociatedAttenderNames.add(String(contact.attenderName).toLowerCase().trim());

  return {
    leadOwnerId,
    leadOwnerName: leadOwnerName || 'Unassigned',
    converterId,
    converterName: converterName || 'Unassigned',
    convertedBy: converterName || 'Unassigned',
    isSharedConversion,
    allAssociatedAttenderIds: Array.from(allAssociatedAttenderIds),
    allAssociatedAttenderNames: Array.from(allAssociatedAttenderNames),
  };
}

/**
 * Single Source of Truth for Program Registrations.
 * Identity: (contactId + calledForKey).
 */
export function normalizeCompactProgramKey(val = '') {
  return String(val || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
}

export function getRegistrationUniqueKey(item = {}) {
  const leadId = String(item.contactId || item.id || item.Phone || item.Name || '').trim();
  const prog = normalizeCompactProgramKey(item.calledForKey || item.calledFor || item.programName || item.programId || '');
  const gmSuffix = item.isGroupMember && (item.registrationId || item.id || item.name || item.Name)
    ? `_gm_${String(item.registrationId || item.id || item.name || item.Name).trim().toLowerCase()}`
    : '';
  return `${leadId}_${prog}${gmSuffix}`;
}

export function groupRegistrationsTogether(items = []) {
  if (!Array.isArray(items) || items.length <= 1) return items;
  const primaries = [];
  const groupsByKey = new Map();

  const getGroupKey = (item) => {
    const cid = String(item.contactId || item.id || '').trim();
    const prog = String(item.calledForKey || item.calledFor || item.programName || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    return `${cid}__${prog}`;
  };

  for (const item of items) {
    if (!item) continue;
    if (item.isGroupMember) {
      const k = getGroupKey(item);
      if (!groupsByKey.has(k)) groupsByKey.set(k, []);
      groupsByKey.get(k).push(item);
    } else {
      primaries.push(item);
    }
  }

  for (const arr of groupsByKey.values()) {
    arr.sort((a, b) => (a.groupMemberIndex || 999) - (b.groupMemberIndex || 999));
  }

  const ordered = [];
  const consumedKeys = new Set();
  for (const p of primaries) {
    ordered.push(p);
    const k = getGroupKey(p);
    const children = groupsByKey.get(k);
    if (children && children.length > 0 && !consumedKeys.has(k)) {
      consumedKeys.add(k);
      ordered.push(...children);
    }
  }

  for (const [k, children] of groupsByKey.entries()) {
    if (!consumedKeys.has(k)) {
      ordered.push(...children);
    }
  }

  return ordered;
}

export function getCanonicalRegistrations(registrations = [], contacts = [], filters = {}) {
  const {
    startDate,
    endDate,
    selectedAttenderIds = [],
    selectedProgramIds = [],
    selectedSources = [],
    selectedLeadOrigins = [],
    selectedCalledFors = [],
    attenderRoleMode = 'any', // 'any' | 'owner' | 'converter'
  } = filters;

  const getLocalDateStr = (d) => {
    if (!d) return '';
    const dateObj = d instanceof Date ? d : parseTimestamp(d) || new Date(d);
    if (!dateObj || isNaN(dateObj.getTime())) return '';
    const yr = dateObj.getFullYear();
    const mn = String(dateObj.getMonth() + 1).padStart(2, '0');
    const dy = String(dateObj.getDate()).padStart(2, '0');
    return `${yr}-${mn}-${dy}`;
  };

  const getUTCDateStr = (d) => {
    if (!d) return '';
    const dateObj = d instanceof Date ? d : parseTimestamp(d) || new Date(d);
    if (!dateObj || isNaN(dateObj.getTime())) return '';
    const yr = dateObj.getUTCFullYear();
    const mn = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
    const dy = String(dateObj.getUTCDate()).padStart(2, '0');
    return `${yr}-${mn}-${dy}`;
  };

  const inDateRange = (ts) => {
    if (!startDate && !endDate) return true;
    if (!ts) return false;
    const parsed = parseTimestamp(ts);
    if (!parsed || isNaN(parsed.getTime())) return false;
    const localStr = getLocalDateStr(parsed);
    const utcStr = getUTCDateStr(parsed);
    const isLocalMatch = (!startDate || localStr >= startDate) && (!endDate || localStr <= endDate);
    const isUtcMatch = (!startDate || utcStr >= startDate) && (!endDate || utcStr <= endDate);
    return isLocalMatch || isUtcMatch;
  };

  const matchesAttenderFilter = (attId, attName, contactAssigned, attribution = null) => {
    if (!selectedAttenderIds || selectedAttenderIds.length === 0) return true;
    const targetIds = selectedAttenderIds.map(String);
    const targetNames = selectedAttenderIds.map(id => String(id).toLowerCase().trim());

    if (attenderRoleMode === 'converter') {
      if (attribution?.converterId && targetIds.includes(String(attribution.converterId))) return true;
      if (attribution?.converterName && targetNames.includes(String(attribution.converterName).toLowerCase().trim())) return true;
      return false;
    }

    if (attenderRoleMode === 'owner') {
      if (attribution?.leadOwnerId && targetIds.includes(String(attribution.leadOwnerId))) return true;
      if (attribution?.leadOwnerName && targetNames.includes(String(attribution.leadOwnerName).toLowerCase().trim())) return true;
      return false;
    }

    // Default 'any': Matches if attender is Lead Owner OR Converter OR in associated attenders
    if (attribution?.allAssociatedAttenderIds?.some(id => targetIds.includes(String(id)))) return true;
    if (attribution?.allAssociatedAttenderNames?.some(name => targetNames.includes(name))) return true;
    if (attId && targetIds.includes(String(attId))) return true;
    if (Array.isArray(contactAssigned) && contactAssigned.some(id => targetIds.includes(String(id)))) return true;
    if (attName) {
      const cleanName = String(attName).trim().toLowerCase();
      if (targetNames.includes(cleanName)) return true;
    }
    return false;
  };

  const matchesProgramFilter = (progId, calledFor, calledForKey) => {
    if (!selectedProgramIds || selectedProgramIds.length === 0) return true;
    const pId = String(progId || '').trim().toLowerCase();
    const cFor = String(calledFor || '').trim().toLowerCase();
    const cKey = String(calledForKey || '').trim().toLowerCase();
    return selectedProgramIds.some(sp => {
      const spClean = String(sp).trim().toLowerCase();
      return spClean === pId || spClean === cFor || spClean === cKey;
    });
  };

  const matchesSourceFilter = (source) => {
    if (!selectedSources || selectedSources.length === 0) return true;
    return selectedSources.includes(String(source || '').trim());
  };

  const matchesLeadOriginFilter = (leadOrigin) => {
    if (!selectedLeadOrigins || selectedLeadOrigins.length === 0) return true;
    return selectedLeadOrigins.includes(String(leadOrigin || '').trim());
  };

  const matchesCalledForFilter = (calledFor) => {
    if (!selectedCalledFors || selectedCalledFors.length === 0) return true;
    return selectedCalledFors.includes(String(calledFor || '').trim());
  };

  const seenRegKeys = new Set();
  const seenGroupMemberNames = new Set();
  const result = [];

  // 1. Process explicit registrations collection records first
  (registrations || []).forEach(reg => {
    if (!reg || reg._deleted) return;
    const contactId = String(reg.contactId || reg.leadId || reg.contact_id || '').trim();
    let rawProg = reg.calledFor || reg.programName || reg.calledForKey || reg.programId || '';
    if (isRawIdString(rawProg)) {
      rawProg = reg.programName || reg.calledFor || 'Other';
      if (isRawIdString(rawProg)) rawProg = 'Other';
    }
    const calledForKey = String(rawProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (!contactId || !calledForKey) return;

    const groupSuffix = reg.isGroupMember && (reg.registrationId || reg.name)
      ? `_gm_${String(reg.registrationId || reg.name).trim().toLowerCase()}`
      : '';
    const regKey = `${contactId}_${calledForKey}${groupSuffix}`;
    if (seenRegKeys.has(regKey)) return;
    // Mark as seen before date/attribute filtering so Step 2 never re-synthesizes
    // an authoritative `registrations` collection record using fallback contact fields.
    seenRegKeys.add(regKey);

    const regDate = reg.registeredAt || reg.evidence?.timestamp || reg.timestamp || reg.createdAt || reg.date;
    if (!inDateRange(regDate)) return;

    const contact = (contacts || []).find(c => {
      const cId = String(c.id || c._id || '').trim();
      const cPhone = String(c.Phone || c.phone || c.Mobile || c.mobile || '').trim();
      const regPhone = String(reg.contactPhone || reg.phone || reg.Phone || reg.Mobile || reg.mobile || '').trim();
      const targetId = String(contactId).trim();
      return (cId && cId === targetId) || (cPhone && cPhone === targetId) || (regPhone && cPhone && regPhone === cPhone);
    });

    const resolvedSource = getContactSource(reg) || getContactSource(contact) || '—';
    const resolvedLeadOrigin = getContactLeadOrigin(reg) || getContactLeadOrigin(contact) || '—';

    const attId = reg.attenderId || reg.attender_id || reg.createdBy || '';
    let attName = renderVal(reg.attenderName || reg.assignedTo, 'Unassigned');
    if (isRawIdString(attName)) attName = 'Unassigned';

    let cleanCalledFor = renderVal(reg.calledFor || reg.programName, rawProg);
    if (isRawIdString(cleanCalledFor)) cleanCalledFor = 'Other';

    // Canonical attribution resolution (Primary Owner vs Converting Closer)
    const attribution = resolveRegistrationAttribution(reg, contact, calledForKey);

    if (!matchesAttenderFilter(attId, attName, reg.assignedTo, attribution)) return;
    if (!matchesProgramFilter(reg.programId, cleanCalledFor, calledForKey)) return;
    if (!matchesSourceFilter(resolvedSource)) return;
    if (!matchesLeadOriginFilter(resolvedLeadOrigin)) return;
    if (!matchesCalledForFilter(cleanCalledFor)) return;

    const resolvedCallType = determineCallType(reg, contact);
    const resolvedCity = getContactCity(contact) || getContactCity(reg) || renderVal(reg.city || reg.City, '—');
    const resolvedKhoji = renderVal(reg.khoji || reg.Khoji || contact?.Khoji || contact?.khoji, '—');

    const resolvedMemberName = reg.isGroupMember && reg.name
      ? String(reg.name).trim()
      : getContactName(contact, reg);

    if (reg.isGroupMember && resolvedMemberName) {
      seenGroupMemberNames.add(`${contactId}_${calledForKey}_${resolvedMemberName.toLowerCase()}`);
    }
    result.push({
      id: reg.id || reg._id || regKey,
      contactId,
      calledForKey,
      contactName: resolvedMemberName,
      name: resolvedMemberName,
      isGroupMember: Boolean(reg.isGroupMember),
      primaryContactName: reg.primaryContactName || '',
      groupPrimaryRegId: reg.groupPrimaryRegId || '',
      groupMemberIndex: reg.groupMemberIndex || null,
      contactPhone: getContactPhone(contact, reg) || '—',
      phone: getContactPhone(contact, reg) || '—',
      contactCity: resolvedCity,
      city: resolvedCity,
      khoji: resolvedKhoji,
      calledFor: cleanCalledFor,
      programName: cleanCalledFor,
      // Canonical attribution fields:
      // attenderName is the Primary Lead Owner (receives +1 Primary Registration Credit)
      attenderName: attribution.leadOwnerName,
      attender: attribution.leadOwnerName,
      attenderId: attribution.leadOwnerId || attId,
      leadOwner: attribution.leadOwnerName,
      leadOwnerName: attribution.leadOwnerName,
      leadOwnerId: attribution.leadOwnerId,
      // Converter fields: person who made the call
      convertedBy: attribution.converterName,
      converterName: attribution.converterName,
      converterId: attribution.converterId,
      convertingAttenderName: attribution.converterName,
      convertingAttenderId: attribution.converterId,
      isSharedConversion: attribution.isSharedConversion,
      source: resolvedSource,
      leadOrigin: resolvedLeadOrigin,
      status: 'Reg.Done',
      stage: '6. Registered / Won',
      callType: resolvedCallType,
      type: resolvedCallType,
      registeredAt: regDate,
      timestamp: regDate,
      createdAt: regDate,
      lastCalledAt: regDate,
      feedback: renderVal(reg.feedback || reg.userFeedback, '—'),
      remark: renderVal(reg.remark || reg.Remark, '—'),
      tags: reg.tags || []
    });
  });

  // 2. Fallback Step: Deduplicated contacts whose stage/status is Reg.Done / Registered / Won but missing from registrations collection
  (contacts || []).forEach(c => {
    if (!c || c._deleted) return;
    const isRegistered = isStageRegisteredWon(c);
    if (!isRegistered) return;

    const contactId = String(c.id || c._id || c.Phone || c.Name || '').trim();
    if (!contactId) return;

    const isStatusRegDone = (st) => {
      const s = String(st || '').toLowerCase().trim();
      if (s.includes('already reg') || s.includes('shivir done') || s.includes('alumni')) return false;
      return s.includes('reg.done') || s.includes('registered') || s.includes('won');
    };

    // Collect all distinct program contexts present on contact c where registration actually occurred
    const programMap = new Map();

    if (Array.isArray(c.programRelationships)) {
      c.programRelationships.forEach(rel => {
        if (!rel) return;
        const relProg = typeof rel === 'string' ? rel : (rel.program || rel.calledFor || rel.calledForKey || rel['Called For'] || '');
        const relStatus = typeof rel === 'string' ? 'Registered' : (rel.status || '');
        if (relProg && isStatusRegDone(relStatus) && !isRawIdString(relProg)) {
          const k = String(relProg).trim().toLowerCase().replace(/[\s_-]+/g, '');
          if (k) {
            const explicitRelDate = typeof rel === 'object'
              ? (rel.registeredAt || rel.updatedAt || rel.createdAt)
              : null;
            programMap.set(k, {
              rawCalledFor: relProg,
              date: explicitRelDate || c.registeredAt || c.createdAt,
              hasExplicitRegDate: Boolean(explicitRelDate),
            });
          }
        }
      });
    }

    if (Array.isArray(c.history)) {
      c.history.forEach(h => {
        if (!h) return;
        const hProg = String(h.calledFor || h.programName || h.calledForKey || '').trim();
        const hStatus = String(h.status || h.callStatus || h.purposeOutcome || (h.pipelineStage !== 'Existing Alumni' ? h.pipelineStage : '') || '').trim();
        if (hProg && isStatusRegDone(hStatus) && !isRawIdString(hProg)) {
          const k = hProg.toLowerCase().replace(/[\s_-]+/g, '');
          const hDate = h.timestamp || h.date || h.createdAt;
          if (k && (!programMap.has(k) || (!programMap.get(k).hasExplicitRegDate && hDate))) {
            programMap.set(k, {
              rawCalledFor: hProg,
              date: hDate || c.registeredAt || c.createdAt,
              hasExplicitRegDate: Boolean(hDate),
            });
          }
        }
      });
    }

    if (c.attenderStates && typeof c.attenderStates === 'object') {
      Object.values(c.attenderStates).forEach(stObj => {
        if (stObj && typeof stObj === 'object') {
          const stProg = String(stObj.calledFor || stObj.called_for || stObj.calledForKey || stObj.program || stObj.programName || stObj.programId || '').trim();
          const stStatus = String(stObj.status || (stObj.pipelineStage !== 'Existing Alumni' ? stObj.pipelineStage : '') || stObj.purposeOutcome || '').trim();
          if (stProg && isStatusRegDone(stStatus) && !isRawIdString(stProg)) {
            const k = stProg.toLowerCase().replace(/[\s_-]+/g, '');
            if (k && !programMap.has(k)) {
              programMap.set(k, {
                rawCalledFor: stProg,
                date: stObj.registeredAt || (stObj.history && stObj.history[0]?.timestamp) || c.registeredAt || c.createdAt
              });
            }
          }
        }
      });
    }

    // Only fall back to root Called For if no program-level registration was found in
    // programRelationships, history[], or attenderStates (prevents mixing old Reg.Done
    // status with a newer non-registered program's Called For / lastCalledAt).
    const rootCalledFor = String(c.calledFor || c.programName || c['Called For'] || '').trim();
    if (programMap.size === 0 && rootCalledFor && !isRawIdString(rootCalledFor)) {
      const k = rootCalledFor.toLowerCase().replace(/[\s_-]+/g, '');
      const hasNonRegHistoryForRoot = Array.isArray(c.history) && c.history.some(h => {
        const hk = String(h?.calledFor || h?.programName || h?.calledForKey || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
        return hk === k && !isStatusRegDone(h?.status || h?.callStatus || h?.purposeOutcome);
      });
      if (k && !hasNonRegHistoryForRoot) {
        programMap.set(k, {
          rawCalledFor: rootCalledFor,
          date: c.registeredAt || c.lastCalledAt || c.createdAt || c.updatedAt
        });
      }
    }

    programMap.forEach(({ rawCalledFor, date: regDate }, calledForKey) => {
      const regKey = `${contactId}_${calledForKey}`;
      if (seenRegKeys.has(regKey)) return;

      if (!inDateRange(regDate)) return;

      let cleanCalledFor = rawCalledFor;
      if (isRawIdString(cleanCalledFor)) cleanCalledFor = 'Other';

      const resolvedSource = getContactSource(c, cleanCalledFor) || getContactSource(c, calledForKey) || '—';
      const resolvedLeadOrigin = getContactLeadOrigin(c, cleanCalledFor) || getContactLeadOrigin(c, calledForKey) || '—';

      const attId = c.attenderId || c.createdBy || '';
      let attName = renderVal(c.attenderName || c.assignedTo, 'Unassigned');
      if (isRawIdString(attName)) attName = 'Unassigned';

      // Canonical attribution resolution (Primary Owner vs Converting Closer)
      const attribution = resolveRegistrationAttribution(null, c, calledForKey);

      if (!matchesAttenderFilter(attId, attName, c.assignedTo, attribution)) return;
      if (!matchesProgramFilter(c.programId, cleanCalledFor, calledForKey)) return;
      if (!matchesSourceFilter(resolvedSource)) return;
      if (!matchesLeadOriginFilter(resolvedLeadOrigin)) return;
      if (!matchesCalledForFilter(cleanCalledFor)) return;

      const resolvedCallType = determineCallType(c);

      seenRegKeys.add(regKey);
      result.push({
        id: `fallback_${regKey}`,
        contactId,
        calledForKey,
        contactName: getContactName(c),
        name: getContactName(c),
        contactPhone: getContactPhone(c) || '—',
        phone: getContactPhone(c) || '—',
        contactCity: getContactCity(c) || '—',
        city: getContactCity(c) || '—',
        khoji: renderVal(c.Khoji || c.khoji, '—'),
        calledFor: cleanCalledFor,
        programName: cleanCalledFor,
        // Canonical attribution fields:
        // attenderName is the Primary Lead Owner (receives +1 Primary Registration Credit)
        attenderName: attribution.leadOwnerName,
        attender: attribution.leadOwnerName,
        attenderId: attribution.leadOwnerId || attId,
        leadOwner: attribution.leadOwnerName,
        leadOwnerName: attribution.leadOwnerName,
        leadOwnerId: attribution.leadOwnerId,
        // Converter fields: person who made the call
        convertedBy: attribution.converterName,
        converterName: attribution.converterName,
        converterId: attribution.converterId,
        convertingAttenderName: attribution.converterName,
        convertingAttenderId: attribution.converterId,
        isSharedConversion: attribution.isSharedConversion,
        source: resolvedSource,
        leadOrigin: resolvedLeadOrigin,
        status: 'Reg.Done',
        stage: '6. Registered / Won',
        callType: resolvedCallType,
        type: resolvedCallType,
        registeredAt: regDate,
        timestamp: regDate,
        createdAt: regDate,
        lastCalledAt: regDate,
        feedback: renderVal(c.feedback || c.userFeedback, '—'),
        remark: renderVal(c.remark || c.Remark, '—'),
        tags: c.tags || []
      });
    });

    // Also synthesize any groupMembers recorded in contact.history not already in registrations collection
    if (Array.isArray(c.history)) {
      c.history.forEach(h => {
        if (!h || !isStatusRegDone(h.status) || !Array.isArray(h.groupMembers) || h.groupMembers.length === 0) return;
        const hProg = String(h.calledFor || h.called_for || h['Called For'] || h.program || c.calledFor || c['Called For'] || '').trim();
        if (!hProg || isRawIdString(hProg)) return;
        const calledForKey = hProg.toLowerCase().replace(/[\s_-]+/g, '');
        const regDate = h.timestamp || h.createdAt || h.date || c.updatedAt || c.createdAt;
        if (!inDateRange(regDate)) return;

        const attribution = resolveRegistrationAttribution(null, c, calledForKey);
        const attId = c.attenderId || c.createdBy || '';
        const attName = renderVal(c.attenderName || c.assignedTo, 'Unassigned');
        if (!matchesAttenderFilter(attId, attName, c.assignedTo, attribution)) return;
        if (!matchesProgramFilter(c.programId, hProg, calledForKey)) return;
        const resolvedSource = getContactSource(c, hProg) || getContactSource(c, calledForKey) || '—';
        const resolvedLeadOrigin = getContactLeadOrigin(c, hProg) || getContactLeadOrigin(c, calledForKey) || '—';
        if (!matchesSourceFilter(resolvedSource)) return;
        if (!matchesLeadOriginFilter(resolvedLeadOrigin)) return;
        if (!matchesCalledForFilter(hProg)) return;

        const primaryName = getContactName(c);
        const resolvedCity = getContactCity(c) || '—';
        const resolvedKhoji = renderVal(c.Khoji || c.khoji, '—');
        const resolvedCallType = determineCallType(c);

        h.groupMembers.forEach((gm, gmIdx) => {
          const gmName = String(gm?.name || gm || '').trim();
          if (!gmName) return;
          const gmDedupeKey = `${contactId}_${calledForKey}_${gmName.toLowerCase()}`;
          if (seenGroupMemberNames.has(gmDedupeKey)) return;
          seenGroupMemberNames.add(gmDedupeKey);

          result.push({
            id: `${contactId}_${calledForKey}_gm_${gmIdx + 2}`,
            contactId,
            calledForKey,
            contactName: gmName,
            name: gmName,
            isGroupMember: true,
            primaryContactName: primaryName,
            groupMemberIndex: gmIdx + 2,
            contactPhone: getContactPhone(c) || '—',
            phone: getContactPhone(c) || '—',
            contactCity: resolvedCity,
            city: resolvedCity,
            khoji: resolvedKhoji,
            calledFor: hProg,
            programName: hProg,
            attenderName: attribution.leadOwnerName,
            attender: attribution.leadOwnerName,
            attenderId: attribution.leadOwnerId || attId,
            leadOwner: attribution.leadOwnerName,
            leadOwnerName: attribution.leadOwnerName,
            leadOwnerId: attribution.leadOwnerId,
            convertedBy: attribution.converterName,
            converterName: attribution.converterName,
            converterId: attribution.converterId,
            convertingAttenderName: attribution.converterName,
            convertingAttenderId: attribution.converterId,
            isSharedConversion: attribution.isSharedConversion,
            source: resolvedSource,
            leadOrigin: resolvedLeadOrigin,
            status: 'Reg.Done',
            stage: '6. Registered / Won',
            callType: resolvedCallType,
            type: resolvedCallType,
            registeredAt: regDate,
            timestamp: regDate,
            createdAt: regDate,
            lastCalledAt: regDate,
            feedback: '—',
            remark: `Group Registration (with ${primaryName})`,
            tags: c.tags || []
          });
        });
      });
    }
  });

  return groupRegistrationsTogether(result);
}

export function getCanonicalRegisteredPeople(registrations = [], contacts = [], filters = {}) {
  const regList = getCanonicalRegistrations(registrations, contacts, filters);
  const seenContacts = new Set();
  const people = [];

  regList.forEach(reg => {
    if (!seenContacts.has(reg.contactId)) {
      seenContacts.add(reg.contactId);
      people.push(reg);
    }
  });

  return people;
}

export function getCanonicalStage6People(contacts = [], filters = {}) {
  const { startDate, endDate } = filters;
  let startMs = null;
  let endMs = null;
  if (startDate) {
    const s = parseLocalDateBoundaries(startDate, false);
    if (s && !isNaN(s.getTime())) startMs = s.getTime();
  }
  if (endDate) {
    const e = parseLocalDateBoundaries(endDate, true);
    if (e && !isNaN(e.getTime())) endMs = e.getTime();
  }

  const seen = new Set();
  const people = [];

  (contacts || []).forEach(c => {
    if (!c || c._deleted) return;
    if (!isStageRegisteredWon(c)) return;

    const contactId = String(c.id || c._id || c.Phone || c.Name || '').trim();
    if (!contactId || seen.has(contactId)) return;

    const cDate = c.updatedAt || c.lastCalledAt || c.createdAt;
    if (cDate) {
      const parsed = parseTimestamp(cDate);
      if (parsed && !isNaN(parsed.getTime())) {
        const ms = parsed.getTime();
        if (startMs !== null && ms < startMs) return;
        if (endMs !== null && ms > endMs) return;
      }
    }

    seen.add(contactId);
    people.push({
      id: contactId,
      contactId,
      name: getContactName(c),
      phone: getContactPhone(c),
      city: getContactCity(c),
      khoji: renderVal(c.Khoji || c.khoji, '—'),
      calledFor: renderVal(c.calledFor || c.programName, '—'),
      attender: renderVal(c.attenderName || c.assignedTo, 'Unassigned'),
      status: renderVal(c.status, 'Reg.Done'),
      stage: c.pipelineStage || '6. Registered / Won',
      updatedAt: cDate
    });
  });

  return people;
}
