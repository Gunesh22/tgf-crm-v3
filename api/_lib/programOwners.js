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

/**
 * Upserts the primary registration plus any optional groupMembers[] registrations
 * for a single Reg.Done call without creating duplicate contact documents.
 */
export async function upsertRegistrationsForCall(db, {
  contactStrId,
  primaryName = '',
  phone = '',
  khoji = '',
  cleanRegCalledFor,
  regCalledForKey,
  cleanAttenderId,
  cleanAttenderName = '',
  regLeadOwnerId,
  regLeadOwnerName = '',
  originalSource = '',
  currentCallSource = '',
  nowIso = new Date().toISOString(),
  groupMembers = [],
}) {
  const primaryRegId = `reg_${contactStrId}_${regCalledForKey}`;
  const baseDoc = {
    contactId: contactStrId,
    calledForKey: regCalledForKey,
    calledFor: cleanRegCalledFor,
    phone,
    khoji,
    Khoji: khoji,
    attenderId: cleanAttenderId,
    attenderName: cleanAttenderName,
    leadOwner: regLeadOwnerId,
    leadOwnerName: regLeadOwnerName,
    original_source: originalSource,
    source: currentCallSource,
    conversionSource: currentCallSource,
    updatedAt: nowIso,
  };

  await db.collection('registrations').updateOne(
    { registrationId: primaryRegId },
    {
      $set: {
        ...baseDoc,
        registrationId: primaryRegId,
        name: primaryName,
        isGroupMember: false,
      },
      $setOnInsert: { createdAt: nowIso },
      $addToSet: { assistingAttenders: cleanAttenderId },
    },
    { upsert: true }
  );

  const cleanMembers = Array.isArray(groupMembers)
    ? groupMembers.map((m) => String(m?.name || m || '').trim()).filter(Boolean)
    : null;

  const savedMemberRegIds = [];
  if (cleanMembers) {
    for (let i = 0; i < cleanMembers.length; i++) {
      const memberName = cleanMembers[i];
      const memberSlug = normalizeCalledForKey(memberName) || `m${i + 2}`;
      const memberRegId = `reg_${contactStrId}_${regCalledForKey}_gm_${memberSlug}`;
      const memberId = `gm_${contactStrId}_${regCalledForKey}_${memberSlug}`;
      savedMemberRegIds.push(memberRegId);
      await db.collection('registrations').updateOne(
        { registrationId: memberRegId },
        {
          $set: {
            ...baseDoc,
            registrationId: memberRegId,
            memberId,
            name: memberName,
            primaryContactName: primaryName,
            isGroupMember: true,
            groupPrimaryRegId: primaryRegId,
            groupMemberIndex: i + 2,
          },
          $setOnInsert: { createdAt: nowIso },
          $addToSet: { assistingAttenders: cleanAttenderId },
        },
        { upsert: true }
      );
    }

    // Sync removals if user edited/removed previously saved group members
    const gmDeleteFilter = {
      contactId: contactStrId,
      calledForKey: regCalledForKey,
      isGroupMember: true,
      ...(savedMemberRegIds.length > 0 ? { registrationId: { $nin: savedMemberRegIds } } : {}),
    };
    const gmToDelete = await db.collection('registrations')
      .find(gmDeleteFilter, { projection: { _id: 1, registrationId: 1 } })
      .toArray();
    if (gmToDelete.length > 0) {
      await db.collection('sync_tombstones').insertMany(
        gmToDelete.map(r => ({
          collection: 'registrations',
          targetId: r._id ? r._id.toString() : null,
          registrationId: r.registrationId || null,
          deletedAt: nowIso,
        }))
      ).catch(() => {});
    }
    await db.collection('registrations').deleteMany(gmDeleteFilter);
  }

  return { primaryRegId, groupCount: 1 + (cleanMembers ? cleanMembers.length : 0) };
}
