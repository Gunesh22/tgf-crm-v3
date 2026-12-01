// api/lib/programOwners.js
// Per-program primary ownership helpers (backend).
// Distinguishes:
//   - programOwner (programOwners[calledForKey].attenderId): who owns the lead for this program
//   - attenderId: who made a specific call
//   - converterId (registrations.attenderId): who completed Reg.Done

import { normalizeCalledForKey } from './calledForNormalizer.js';

const NON_OWNERSHIP_CALLED_FOR_KEYS = new Set([
  '',
  'general',
  'reminder',
  'invitation-call',
]);

export function isUseProgramOwnersEnabled(settingsDoc = null) {
  if (process.env.USE_PROGRAM_OWNERS === 'false') return false;
  if (settingsDoc && settingsDoc.useProgramOwners === false) return false;
  return true;
}

export function isQualifyingProgramForOwnership(calledFor, { callPurpose = '', status = '', callStatus = '' } = {}) {
  const key = normalizeCalledForKey(calledFor || '');
  if (!calledFor || NON_OWNERSHIP_CALLED_FOR_KEYS.has(key)) return false;

  const purpose = String(callPurpose || '').toUpperCase().trim();
  if (purpose === 'REMINDER') return false;

  const st = String(status || callStatus || '').toLowerCase().trim();
  if (st === 'reminder') return false;

  return true;
}

/**
 * Resolves the effective owner for a specific program on a contact.
 * Returns { ownerId, ownerName, isNewProgramOwner, calledForKey, source }.
 */
export function resolveProgramOwnerForCall(contact = {}, calledFor = '', attender = {}, options = {}) {
  const useProgramOwners = options.useProgramOwners !== false;
  const calledForKey = normalizeCalledForKey(calledFor || '');
  const cleanAttId = String(attender.attenderId || '').trim();
  const cleanAttName = String(attender.attenderName || '').trim();

  const globalOwnerId = contact.leadOwner || null;
  const globalOwnerName = contact.leadOwnerName || '';

  if (!useProgramOwners) {
    return {
      calledForKey,
      ownerId: globalOwnerId || cleanAttId,
      ownerName: globalOwnerName || cleanAttName,
      isNewProgramOwner: false,
      source: 'global_fallback',
    };
  }

  const existing = contact.programOwners && typeof contact.programOwners === 'object'
    ? contact.programOwners[calledForKey]
    : null;

  if (existing && existing.attenderId) {
    return {
      calledForKey,
      ownerId: String(existing.attenderId).trim(),
      ownerName: String(existing.attenderName || '').trim(),
      isNewProgramOwner: false,
      source: 'program_owners',
    };
  }

  const qualifies = isQualifyingProgramForOwnership(calledFor, options);
  if (qualifies && cleanAttId) {
    return {
      calledForKey,
      ownerId: cleanAttId,
      ownerName: cleanAttName,
      isNewProgramOwner: true,
      source: 'new_program_owner',
    };
  }

  return {
    calledForKey,
    ownerId: globalOwnerId || cleanAttId,
    ownerName: globalOwnerName || cleanAttName,
    isNewProgramOwner: false,
    source: 'non_qualifying_fallback',
  };
}
