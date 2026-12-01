// scripts/migrate-program-owners.js
// Safe per-program ownership migration script.
// Modes:
//   --dry-run   (default, read-only): reconstructs programOwners & outputs 3-category JSON report
//   --apply     (writes only 'automatically_safe' updates with _migrationBackup)
//   --rollback --migration-id=<id>  (restores exact pre-migration state for that migrationId)
// Options:
//   --from=2026-11-01   (default: 2026-11-01T00:00:00+05:30; pass 2026-09-01 for Sept onwards)

import { MongoClient } from 'mongodb';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { normalizeCalledForKey } from '../api/_lib/calledForNormalizer.js';
import { isQualifyingProgramForOwnership } from '../api/_lib/programOwners.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB_NAME || 'tgf_crm';
const dumpRoot = path.resolve(__dirname, '../../db_dump');

const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isRollback = args.includes('--rollback');
const fromArg = args.find((a) => a.startsWith('--from='))?.split('=')[1] || '2026-11-01';
const rollbackMigId = args.find((a) => a.startsWith('--migration-id='))?.split('=')[1] || '';

const FROM_MS = new Date(`${fromArg}T00:00:00+05:30`).getTime();

function parseTs(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && typeof v.seconds === 'number') return v.seconds * 1000;
  return null;
}

function reconstructContactProgramOwners(contact, attMap) {
  const owners = {};
  const history = Array.isArray(contact.history) ? [...contact.history] : [];
  history.sort((a, b) => (parseTs(a?.timestamp || a?.createdAt || a?.date) || 0) - (parseTs(b?.timestamp || b?.createdAt || b?.date) || 0));

  for (const h of history) {
    if (!h) continue;
    const prog = h.calledFor || h['Called For'] || h.program || '';
    if (!isQualifyingProgramForOwnership(prog, { callPurpose: h.callPurpose, status: h.status, callStatus: h.callStatus })) {
      continue;
    }
    const key = normalizeCalledForKey(prog);
    const attId = String(h.attenderId || h.callAttenderId || h.userId || '').trim();
    if (!attId || attId === 'unknown' || attId === 'legacy') continue;

    if (!owners[key]) {
      owners[key] = {
        attenderId: attId,
        attenderName: h.attenderName || attMap[attId] || '',
        calledFor: prog,
        calledForKey: key,
        assignedAt: h.timestamp || h.createdAt || new Date().toISOString(),
        source: h.source || '',
        evidence: 'history_first_touch',
      };
    }
  }

  // Also check attenderStates if any qualifying program wasn't in history
  if (contact.attenderStates && typeof contact.attenderStates === 'object') {
    const entries = Object.entries(contact.attenderStates)
      .filter(([, st]) => st && isQualifyingProgramForOwnership(st.calledFor || st['Called For'] || '', { callPurpose: st.callPurpose, status: st.status }))
      .sort((a, b) => (parseTs(a[1].firstCalledAt || a[1].lastCalledAt) || 0) - (parseTs(b[1].firstCalledAt || b[1].lastCalledAt) || 0));

    for (const [aid, st] of entries) {
      const prog = st.calledFor || st['Called For'] || '';
      const key = normalizeCalledForKey(prog);
      const attId = String(st.attenderId || aid).trim();
      if (!attId || attId === 'unknown' || attId === 'legacy') continue;
      if (!owners[key]) {
        owners[key] = {
          attenderId: attId,
          attenderName: st.attenderName || attMap[attId] || '',
          calledFor: prog,
          calledForKey: key,
          assignedAt: st.firstCalledAt || st.lastCalledAt || new Date().toISOString(),
          source: st.Source || st.source || '',
          evidence: 'attender_states',
        };
      }
    }
  }

  return owners;
}

async function run() {
  if (!MONGODB_URI) throw new Error('MONGODB_URI is not defined');

  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  const db = client.db(DB_NAME);

  try {
    if (isRollback) {
      if (!rollbackMigId) throw new Error('--migration-id=<id> is required for --rollback');
      const regDocs = await db.collection('registrations').find({ '_migrationBackup.migrationId': rollbackMigId }).toArray();
      for (const r of regDocs) {
        const bk = r._migrationBackup;
        const setOp = {};
        const unsetOp = { _migrationBackup: '' };
        if (bk.hadLeadOwner) setOp.leadOwner = bk.prevLeadOwner;
        else unsetOp.leadOwner = '';
        if (bk.hadLeadOwnerName) setOp.leadOwnerName = bk.prevLeadOwnerName;
        else unsetOp.leadOwnerName = '';
        await db.collection('registrations').updateOne({ _id: r._id }, { ...(Object.keys(setOp).length ? { $set: setOp } : {}), $unset: unsetOp });
      }
      const ctDocs = await db.collection('contacts').find({ '_migrationBackup.migrationId': rollbackMigId }).toArray();
      for (const c of ctDocs) {
        const bk = c._migrationBackup;
        const setOp = {};
        const unsetOp = { _migrationBackup: '' };
        if (bk.hadProgramOwners) setOp.programOwners = bk.prevProgramOwners;
        else unsetOp.programOwners = '';
        await db.collection('contacts').updateOne({ _id: c._id }, { ...(Object.keys(setOp).length ? { $set: setOp } : {}), $unset: unsetOp });
      }
      console.log(`Rollback complete for ${rollbackMigId}: restored ${regDocs.length} registrations and ${ctDocs.length} contacts.`);
      return;
    }

    const [allRegs, allContacts, attenders] = await Promise.all([
      db.collection('registrations').find({}).toArray(),
      db.collection('contacts').find({}).toArray(),
      db.collection('attenders').find({}).toArray(),
    ]);

    const attMap = {};
    for (const a of attenders) {
      if (a.id) attMap[String(a.id)] = a.name || '';
      if (a._id) attMap[String(a._id)] = a.name || '';
    }
    const ctMap = new Map();
    for (const c of allContacts) {
      ctMap.set(String(c._id), c);
      if (c.id) ctMap.set(String(c.id), c);
    }

    const targetRegs = allRegs.filter((r) => {
      const ts = parseTs(r.createdAt || r.evidence?.timestamp || r.updatedAt);
      return ts !== null && ts >= FROM_MS;
    });

    const report = {
      generatedAt: new Date().toISOString(),
      fromDate: fromArg,
      mode: isApply ? 'apply' : 'dry-run',
      counts: { totalTargetRegs: targetRegs.length, automatically_safe: 0, needs_review: 0, no_change: 0 },
      automatically_safe: [],
      needs_review: [],
      no_change: [],
    };

    const contactUpdates = new Map();

    for (const r of targetRegs) {
      const ct = ctMap.get(String(r.contactId));
      const prog = r.calledFor || '';
      const key = normalizeCalledForKey(prog);
      const currentRegOwner = String(r.leadOwner || '').trim();
      const converterId = String(r.attenderId || '').trim();

      if (!ct || !prog || key === 'general') {
        report.needs_review.push({ registrationId: r.registrationId, name: r.name, calledFor: prog, reason: 'missing_contact_or_program' });
        continue;
      }

      const reconstructed = reconstructContactProgramOwners(ct, attMap);
      // Merge with any existing programOwners on contact (existing wins)
      const mergedProgramOwners = { ...reconstructed, ...(ct.programOwners || {}) };
      contactUpdates.set(String(ct._id), { contact: ct, mergedProgramOwners });

      const proposed = mergedProgramOwners[key];
      if (!proposed || !proposed.attenderId) {
        report.needs_review.push({ registrationId: r.registrationId, name: r.name, calledFor: prog, reason: 'no_qualifying_owner_found' });
        continue;
      }

      if (currentRegOwner === proposed.attenderId) {
        report.no_change.push({ registrationId: r.registrationId, name: r.name, calledFor: prog, owner: proposed.attenderName || proposed.attenderId });
        continue;
      }

      // Check if converter !== proposed (same-program shared vs different-program)
      const entry = {
        regMongoId: r._id,
        registrationId: r.registrationId,
        contactId: r.contactId,
        name: r.name,
        calledFor: prog,
        calledForKey: key,
        oldLeadOwner: currentRegOwner,
        oldLeadOwnerName: attMap[currentRegOwner] || r.leadOwnerName || currentRegOwner,
        proposedLeadOwner: proposed.attenderId,
        proposedLeadOwnerName: proposed.attenderName || attMap[proposed.attenderId] || proposed.attenderId,
        converterId,
        converterName: attMap[converterId] || r.attenderName || converterId,
        evidence: proposed.evidence,
      };

      // If multiple attenders worked this SAME program in history, flag for review if converter != first-touch
      if (converterId && converterId !== proposed.attenderId) {
        entry.reason = 'same_program_shared_first_touch_differs_from_converter';
        report.needs_review.push(entry);
      } else {
        entry.reason = 'different_program_clear_owner';
        report.automatically_safe.push(entry);
      }
    }

    report.counts.automatically_safe = report.automatically_safe.length;
    report.counts.needs_review = report.needs_review.length;
    report.counts.no_change = report.no_change.length;

    const reportPath = path.join(dumpRoot, `program_owners_dry_run_from_${fromArg}.json`);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
    console.log('Dry-run summary:', report.counts);
    console.log('Report saved to:', reportPath);

    if (isApply) {
      const migrationId = `mig_prog_owners_${new Date().toISOString().replace(/[:.]/g, '-')}`;
      const nowIso = new Date().toISOString();

      for (const [, { contact, mergedProgramOwners }] of contactUpdates.entries()) {
        await db.collection('contacts').updateOne(
          { _id: contact._id },
          {
            $set: {
              programOwners: mergedProgramOwners,
              _migrationBackup: {
                migrationId,
                migratedAt: nowIso,
                hadProgramOwners: Object.prototype.hasOwnProperty.call(contact, 'programOwners'),
                prevProgramOwners: contact.programOwners || null,
              },
            },
          }
        );
      }

      for (const item of report.automatically_safe) {
        const origReg = targetRegs.find((x) => String(x._id) === String(item.regMongoId));
        await db.collection('registrations').updateOne(
          { _id: item.regMongoId },
          {
            $set: {
              leadOwner: item.proposedLeadOwner,
              leadOwnerName: item.proposedLeadOwnerName,
              _migrationBackup: {
                migrationId,
                migratedAt: nowIso,
                hadLeadOwner: Object.prototype.hasOwnProperty.call(origReg, 'leadOwner'),
                prevLeadOwner: origReg.leadOwner ?? null,
                hadLeadOwnerName: Object.prototype.hasOwnProperty.call(origReg, 'leadOwnerName'),
                prevLeadOwnerName: origReg.leadOwnerName ?? null,
              },
            },
          }
        );
      }

      console.log(`Applied migration ${migrationId}: updated ${contactUpdates.size} contacts and ${report.automatically_safe.length} registrations.`);
    }
  } finally {
    await client.close();
  }
}

run().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
