// tests/programOwners.test.js
import assert from 'node:assert/strict';
import {
  isQualifyingProgramForOwnership,
  resolveProgramOwnerForCall,
} from '../api/_lib/programOwners.js';
import {
  resolveRegistrationAttribution,
  getCanonicalRegistrations,
} from '../src/utils/registrationEngine.js';

console.log('=== RUNNING PER-PROGRAM OWNERSHIP TESTS ===');

// 1. Qualifying vs non-qualifying programs
assert.equal(isQualifyingProgramForOwnership('SHSH', { callPurpose: 'SALES', status: 'Info Given' }), true);
assert.equal(isQualifyingProgramForOwnership('On MA Hindi', { callPurpose: 'QUERY', status: 'Query' }), true);
assert.equal(isQualifyingProgramForOwnership('Reminder', { callPurpose: 'REMINDER', status: 'Reminder' }), false);
assert.equal(isQualifyingProgramForOwnership('Invitation Call', { callPurpose: 'SALES', status: 'Info Given' }), false);
assert.equal(isQualifyingProgramForOwnership('', { callPurpose: 'SALES', status: 'Info Given' }), false);
console.log('✓ 1. Qualifying vs non-qualifying program rules verified.');

// 2. Different programs on same contact get separate owners
const contactMulti = {
  _id: 'c1',
  leadOwner: 'geeta_id',
  leadOwnerName: 'Geeta',
  programOwners: {
    'on-ma-hindi': {
      attenderId: 'geeta_id',
      attenderName: 'Geeta',
      calledFor: 'On MA Hindi',
      calledForKey: 'on-ma-hindi',
    },
  },
};

const shshOwner = resolveProgramOwnerForCall(
  contactMulti,
  'SHSH',
  { attenderId: 'priyanka_id', attenderName: 'Priyanka' },
  { useProgramOwners: true, callPurpose: 'SALES', status: 'Info Given' }
);
assert.equal(shshOwner.ownerId, 'priyanka_id');
assert.equal(shshOwner.ownerName, 'Priyanka');
assert.equal(shshOwner.isNewProgramOwner, true);
assert.equal(shshOwner.calledForKey, 'shsh');

// Same program called by another attender keeps first-touch owner
const onMaOwner = resolveProgramOwnerForCall(
  contactMulti,
  'On MA Hindi',
  { attenderId: 'priyanka_id', attenderName: 'Priyanka' },
  { useProgramOwners: true, callPurpose: 'SALES', status: 'Reg.Done' }
);
assert.equal(onMaOwner.ownerId, 'geeta_id');
assert.equal(onMaOwner.isNewProgramOwner, false);
console.log('✓ 2. Backend resolveProgramOwnerForCall isolates owners per program.');

// 3. Feature flag off falls back to global leadOwner
const fallbackOwner = resolveProgramOwnerForCall(
  contactMulti,
  'SHSH',
  { attenderId: 'priyanka_id', attenderName: 'Priyanka' },
  { useProgramOwners: false, callPurpose: 'SALES', status: 'Info Given' }
);
assert.equal(fallbackOwner.ownerId, 'geeta_id');
console.log('✓ 3. USE_PROGRAM_OWNERS=false fallback verified.');

// 4. Frontend resolveRegistrationAttribution uses programOwners[calledForKey]
const contactWithTwoPrograms = {
  _id: 'c2',
  leadOwner: 'geeta_id',
  leadOwnerName: 'Geeta',
  programOwners: {
    'on-ma-hindi': { attenderId: 'geeta_id', attenderName: 'Geeta', calledFor: 'On MA Hindi' },
    shsh: { attenderId: 'priyanka_id', attenderName: 'Priyanka', calledFor: 'SHSH' },
  },
};

const attrOwnProgram = resolveRegistrationAttribution(
  { contactId: 'c2', calledFor: 'SHSH', attenderId: 'priyanka_id', attenderName: 'Priyanka' },
  contactWithTwoPrograms,
  'shsh'
);
assert.equal(attrOwnProgram.leadOwnerId, 'priyanka_id');
assert.equal(attrOwnProgram.leadOwnerName, 'Priyanka');
assert.equal(attrOwnProgram.converterId, 'priyanka_id');
assert.equal(attrOwnProgram.isSharedConversion, false);

// Same program shared conversion (Geeta owns On MA Hindi, Manisha converts)
const attrSameProgramShared = resolveRegistrationAttribution(
  { contactId: 'c2', calledFor: 'On MA Hindi', attenderId: 'manisha_id', attenderName: 'Manisha' },
  contactWithTwoPrograms,
  'on-ma-hindi'
);
assert.equal(attrSameProgramShared.leadOwnerId, 'geeta_id');
assert.equal(attrSameProgramShared.converterId, 'manisha_id');
assert.equal(attrSameProgramShared.isSharedConversion, true);

// getCanonicalRegistrations respects per-program owner filter
const canonical = getCanonicalRegistrations(
  [
    {
      contactId: 'c2',
      calledFor: 'SHSH',
      calledForKey: 'shsh',
      attenderId: 'priyanka_id',
      attenderName: 'Priyanka',
      leadOwner: 'priyanka_id',
      leadOwnerName: 'Priyanka',
      createdAt: '2026-11-16T06:11:45.205Z',
    },
  ],
  [contactWithTwoPrograms],
  { selectedAttenderIds: ['priyanka_id'], attenderRoleMode: 'owner' }
);
assert.equal(canonical.length, 1);
assert.equal(canonical[0].leadOwnerName, 'Priyanka');
console.log('✓ 4. Frontend attribution and canonical registrations verified.');

// 5. Even with stale r.leadOwner on unmigrated registration, programOwners / history overrides it so isSharedConversion=false (0 assists)
const staleReg = {
  contactId: 'c3',
  calledFor: 'Appointment',
  calledForKey: 'appointment',
  attenderId: 'manisha_id',
  attenderName: 'Manisha',
  leadOwner: 'geeta_id',
  leadOwnerName: 'Geeta',
  createdAt: '2026-12-01T08:58:51.649Z',
};
const unmigratedContact = {
  _id: 'c3',
  leadOwner: 'geeta_id',
  leadOwnerName: 'Geeta',
  history: [
    { attenderId: 'geeta_id', attenderName: 'Geeta', calledFor: 'CBT Basic', status: 'Info Given', timestamp: '2026-11-29T10:53:42.860Z' },
    { attenderId: 'manisha_id', attenderName: 'Manisha', calledFor: 'Appointment', status: 'Info Given', timestamp: '2026-11-30T10:00:00.000Z' },
    { attenderId: 'manisha_id', attenderName: 'Manisha', calledFor: 'Appointment', status: 'Reg.Done', timestamp: '2026-12-01T08:58:51.649Z' },
  ],
};
const canonicalUnmigrated = getCanonicalRegistrations([staleReg], [unmigratedContact], {});
assert.equal(canonicalUnmigrated.length, 1);
assert.equal(canonicalUnmigrated[0].leadOwnerId, 'manisha_id');
assert.equal(canonicalUnmigrated[0].isSharedConversion, false);
console.log('✓ 5. Stale global leadOwner overridden by per-program history (0 false assists).');

// 6. Group Registration: 1 primary + 2 group members on same contactId & calledForKey -> all 3 counted
const groupRegs = [
  {
    registrationId: 'reg_c4_shsh',
    contactId: 'c4',
    name: 'Ramesh Patil',
    calledFor: 'SHSH',
    calledForKey: 'shsh',
    attenderId: 'manisha_id',
    attenderName: 'Manisha',
    leadOwner: 'manisha_id',
    leadOwnerName: 'Manisha',
    isGroupMember: false,
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  {
    registrationId: 'reg_c4_shsh_gm_sunita-patil_2',
    contactId: 'c4',
    name: 'Sunita Patil',
    calledFor: 'SHSH',
    calledForKey: 'shsh',
    attenderId: 'manisha_id',
    attenderName: 'Manisha',
    leadOwner: 'manisha_id',
    leadOwnerName: 'Manisha',
    isGroupMember: true,
    createdAt: '2026-12-01T10:00:00.000Z',
  },
  {
    registrationId: 'reg_c4_shsh_gm_aarav-patil_3',
    contactId: 'c4',
    name: 'Aarav Patil',
    calledFor: 'SHSH',
    calledForKey: 'shsh',
    attenderId: 'manisha_id',
    attenderName: 'Manisha',
    leadOwner: 'manisha_id',
    leadOwnerName: 'Manisha',
    isGroupMember: true,
    createdAt: '2026-12-01T10:00:00.000Z',
  },
];
const groupContact = { _id: 'c4', Name: 'Ramesh Patil', Phone: '9800000000' };
const canonicalGroup = getCanonicalRegistrations(groupRegs, [groupContact], {});
assert.equal(canonicalGroup.length, 3);
console.log('✓ 6. Group Registration counts all 3 members (1 primary + 2 group members).');

console.log('=== ALL PER-PROGRAM OWNERSHIP TESTS PASSED (6/6) ===');
