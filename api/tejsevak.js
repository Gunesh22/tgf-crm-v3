import clientPromise, { ensureIndexes } from './_lib/mongodb.js';

const TEJSEVAK_COLLECTION = 'tejsevak_entries';
const TEJSEVAK_WORKSPACE_COLLECTION = 'tejsevak_workspace';
const TEJSEVAK_VOICE_CORRECTIONS_COLLECTION = 'tejsevak_voice_corrections';
const TEJSEVAK_VOICE_USAGE_COLLECTION = 'tejsevak_voice_usage';
const WORKSPACE_DOC_ID = 'config';
const VOICE_CORRECTIONS_VERSION = 1;
const MAX_VOICE_CORRECTIONS = 500;
const MAX_CORRECTIONS_PER_SAVE = 10;

const ALLOWED_ORIGINS = new Set([
  'https://tejsevak.vercel.app',
  'https://tgf-crm-v3.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function applyCors(req, res) {
  const origin = req.headers.origin || '';
  if (
    ALLOWED_ORIGINS.has(origin) ||
    /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) ||
    /^http:\/\/192\.168\.\d+\.\d+:\d+$/.test(origin)
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  } else {
    res.setHeader('Access-Control-Allow-Origin', 'https://tejsevak.vercel.app');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Vary', 'Origin');
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanText(val, maxLen = 500) {
  if (val === null || val === undefined || typeof val === 'object') return '';
  return String(val).replace(/\0/g, '').trim().slice(0, maxLen);
}

function normalizeTejSevakAccounts(accounts) {
  if (!Array.isArray(accounts)) return [];
  const used = new Set();
  let nextNum = 1;
  return accounts
    .filter((a) => a && typeof a === 'object' && cleanText(a.name, 120))
    .map((a) => {
      const rawId = cleanText(a.id, 40);
      let id = rawId && !rawId.startsWith('ts_') && !rawId.startsWith('ts-') ? rawId : '';
      while (!id || used.has(id.toUpperCase())) {
        id = `TS-${String(nextNum).padStart(2, '0')}`;
        nextNum += 1;
      }
      used.add(id.toUpperCase());
      return {
        id,
        name: cleanText(a.name, 120),
        pin: cleanText(a.pin, 12).replace(/\D/g, '').slice(0, 6),
      };
    });
}

function mapEntryDocToClient(d) {
  return {
    id: d.entryId || d._id.toString(),
    crmContactId: d.crmContactId || undefined,
    attenderName: d.attenderName || '',
    callType: d.callType === 'follow_up' ? 'follow_up' : 'new',
    callCategory: d.callCategory === 'reminder' ? 'reminder' : 'sales',
    firstName: d.firstName || '',
    lastName: d.lastName || '',
    phoneNumber: d.phoneNumber || '',
    city: d.city || '',
    state: d.state || '',
    calledFor: d.calledFor || '',
    callingList: d.callingList || '',
    leadOrigin: d.leadOrigin || '',
    outcome: d.outcome || '',
    callbackDate: d.callbackDate || '',
    callbackTime: d.callbackTime || '',
    followUpCompleted: Boolean(d.followUpCompleted),
    followUpCompletedAt: d.followUpCompletedAt || '',
    notes: d.notes || '',
    completedAt: d.completedAt || d.createdAt || new Date().toISOString(),
    createdAt: d.createdAt || d.completedAt || new Date().toISOString(),
  };
}

async function resolveAttender(db, attenderName) {
  const clean = String(attenderName || '').trim();
  if (!clean) return { id: 'tejsevak', name: 'TejSevak' };
  const doc = await db.collection('attenders').findOne(
    {
      $or: [
        { name: { $regex: `^${escapeRegex(clean)}$`, $options: 'i' } },
        { id: clean },
      ],
    },
    { projection: { id: 1, name: 1, _id: 1 } }
  );
  if (!doc) return { id: clean, name: clean };
  return {
    id: doc.id || doc._id.toString(),
    name: doc.name || clean,
  };
}

function formatCallType(record) {
  const isFollowUp = record.callType === 'follow_up';
  if (record.callCategory === 'reminder') {
    return isFollowUp ? 'Reminder Follow-up' : 'Reminder Call';
  }
  return isFollowUp ? 'Sales Follow-up' : 'Sales Call';
}

export default async function handler(req, res) {
  applyCors(req, res);

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  try {
    const client = await clientPromise;
    const db = client.db('tgf_crm');
    ensureIndexes(db);

    if (req.method === 'GET') {
      const action = cleanText(req.query?.action, 40);

      if (action === 'sync') {
        const clientRev = Number(req.query?.revision || 0) || 0;
        const attenderName = cleanText(req.query?.attenderName, 120);

        const [workspace, entryDocs] = await Promise.all([
          db.collection(TEJSEVAK_WORKSPACE_COLLECTION).findOne({ _id: WORKSPACE_DOC_ID }),
          attenderName
            ? db
                .collection(TEJSEVAK_COLLECTION)
                .find({
                  attenderName: { $regex: `^${escapeRegex(attenderName)}$`, $options: 'i' },
                  deletedBy: { $in: [null, ''] },
                })
                .sort({ completedAt: -1, createdAt: -1 })
                .toArray()
            : Promise.resolve(null),
        ]);

        const serverRev = Number(workspace?.revision || 0);
        const unchanged = serverRev > 0 && clientRev >= serverRev;

        return res.status(200).json({
          ok: true,
          revision: serverRev,
          unchanged,
          ...(unchanged || !workspace
            ? {}
            : {
                scripts: Array.isArray(workspace.scripts) ? workspace.scripts : [],
                objections: Array.isArray(workspace.objections) ? workspace.objections : [],
                settings: workspace.settings || null,
              }),
          ...(entryDocs ? { entries: entryDocs.map(mapEntryDocToClient) } : {}),
        });
      }

      if (action === 'report') {
        const from = cleanText(req.query?.from, 20);
        const to = cleanText(req.query?.to, 20);
        const since = cleanText(req.query?.since, 60);
        const serverTime = new Date().toISOString();

        const mapReportRow = (d) => {
          const cbDate = d.callbackDate || '';
          const cbTime = d.callbackTime || '';
          const hasFu = Boolean(cbDate || cbTime || d.outcome === 'next_time');
          const fuDone = Boolean(d.followUpCompleted);
          const fuStatus = !hasFu
            ? ''
            : fuDone
              ? 'Done'
              : cbDate && cbDate < todayKey
                ? 'Overdue'
                : 'Upcoming';

          return {
            id: d.entryId || d._id.toString(),
            attenderName: d.attenderName || '',
            date: d.completedAt || d.createdAt || '',
            callType: d.callTypeLabel || formatCallType(d),
            firstName: d.firstName || '',
            lastName: d.lastName || '',
            phoneNumber: d.phoneNumber || '',
            city: d.city || '',
            state: d.state || '',
            calledFor: d.calledFor || '',
            callingList: d.callingList || '',
            leadOrigin: d.leadOrigin || '',
            outcome: d.outcomeLabel || d.outcome || '',
            callbackDate: cbDate,
            callbackTime: cbTime,
            followUpDone: !hasFu ? '' : fuDone ? 'Yes' : 'No',
            followUpStatus: fuStatus,
            notes: d.notes || '',
          };
        };

        const todayKey = serverTime.slice(0, 10);

        if (since) {
          const docs = await db
            .collection(TEJSEVAK_COLLECTION)
            .find({
              $or: [
                { updatedAt: { $gt: since } },
                { updatedAt: { $exists: false }, completedAt: { $gt: since } },
              ],
            })
            .sort({ completedAt: -1, createdAt: -1 })
            .toArray();

          const rows = [];
          const deletedIds = [];
          for (const d of docs) {
            if (d.deletedBy) {
              deletedIds.push(d.entryId || d._id.toString());
            } else {
              rows.push(mapReportRow(d));
            }
          }
          return res.status(200).json({
            ok: true,
            incremental: true,
            serverTime,
            rows,
            deletedIds,
          });
        }

        const query = { deletedBy: { $in: [null, ''] } };
        if (from || to) {
          query.completedAt = {};
          if (from) query.completedAt.$gte = `${from}T00:00:00.000Z`;
          if (to) query.completedAt.$lte = `${to}T23:59:59.999Z`;
        }
        const docs = await db
          .collection(TEJSEVAK_COLLECTION)
          .find(query)
          .sort({ completedAt: -1, createdAt: -1 })
          .toArray();

        const rows = docs.map(mapReportRow);

        return res.status(200).json({ ok: true, incremental: false, serverTime, rows });
      }

      if (action === 'voiceUsage') {
        const docs = await db
          .collection(TEJSEVAK_VOICE_USAGE_COLLECTION)
          .find({})
          .sort({ usedVoice: -1, voiceUses: -1, lastSeenAt: -1 })
          .limit(500)
          .toArray();

        const items = docs.map((d) => ({
          userKey: d.userKey || d._id.toString(),
          source: d.source === 'tgf_crm' ? 'tgf_crm' : 'tejsevak',
          attenderName: d.attenderName || '',
          usedVoice: Boolean(d.usedVoice),
          voiceTaps: Number(d.voiceTaps || 0),
          voiceUses: Number(d.voiceUses || 0),
          firstSeenAt: d.firstSeenAt || '',
          lastSeenAt: d.lastSeenAt || '',
          lastVoiceAt: d.lastVoiceAt || '',
        }));

        return res.status(200).json({ ok: true, total: items.length, items });
      }

      if (action === 'voiceCorrections') {
        const docs = await db
          .collection(TEJSEVAK_VOICE_CORRECTIONS_COLLECTION)
          .find({})
          .sort({ lastSeenAt: -1, count: -1 })
          .limit(MAX_VOICE_CORRECTIONS)
          .toArray();

        const items = docs.map((d) => ({
          id: d.correctionId || d._id.toString(),
          devanagari: d.devanagari || '',
          voiceOutput: d.voiceOutput || '',
          correctedTo: d.correctedTo || '',
          status: d.status === 'approved' || d.status === 'dismissed' ? d.status : 'pending',
          count: Number(d.count || 1),
          reporters: Array.isArray(d.reporters) ? d.reporters : [],
          sources: Array.isArray(d.sources) ? d.sources : ['tejsevak'],
          firstSeenAt: d.firstSeenAt || d.lastSeenAt || '',
          lastSeenAt: d.lastSeenAt || '',
          reviewedAt: d.reviewedAt || '',
          version: Number(d.version || VOICE_CORRECTIONS_VERSION),
        }));

        return res.status(200).json({
          ok: true,
          version: VOICE_CORRECTIONS_VERSION,
          limit: MAX_VOICE_CORRECTIONS,
          total: items.length,
          items,
        });
      }

      return res.status(400).json({ ok: false, error: 'Unsupported GET action' });
    }

    if (req.method === 'POST') {
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      const postAction = cleanText(body.action, 40);

      if (postAction === 'login') {
        const identifier = cleanText(body.identifier || body.name || body.id, 120);
        const pin = cleanText(body.pin, 12).replace(/\D/g, '');
        if (!identifier || !pin) {
          return res.status(400).json({ ok: false, error: 'Enter your ID/Name and 6-digit password.' });
        }

        const workspace = await db.collection(TEJSEVAK_WORKSPACE_COLLECTION).findOne({ _id: WORKSPACE_DOC_ID });
        const accounts = normalizeTejSevakAccounts(workspace?.settings?.tejSevaks);
        if (accounts.length === 0) {
          return res.status(404).json({ ok: false, error: 'No Tej Sevak accounts found in backend yet.' });
        }

        const lower = identifier.toLowerCase();
        const matched = accounts.find(
          (a) => a.id.toLowerCase() === lower || a.name.toLowerCase() === lower
        );
        if (!matched || matched.pin !== pin) {
          return res.status(401).json({ ok: false, error: 'Invalid ID/Name or 6-digit password.' });
        }

        return res.status(200).json({
          ok: true,
          account: { id: matched.id, name: matched.name },
        });
      }

      if (postAction === 'saveWorkspace') {
        const nowIso = new Date().toISOString();
        const coll = db.collection(TEJSEVAK_WORKSPACE_COLLECTION);
        const existing = (await coll.findOne({ _id: WORKSPACE_DOC_ID })) || {
          _id: WORKSPACE_DOC_ID,
          revision: 0,
          scripts: [],
          objections: [],
          settings: null,
        };

        if (body.seedOnly && Number(existing.revision || 0) > 0) {
          return res.status(200).json({ ok: true, revision: existing.revision, skippedSeed: true });
        }

        let nextScripts = Array.isArray(body.scripts)
          ? body.scripts
          : Array.isArray(existing.scripts)
            ? [...existing.scripts]
            : [];

        if (body.script && typeof body.script === 'object' && body.script.id) {
          const idx = nextScripts.findIndex((s) => s.id === body.script.id);
          if (idx >= 0) {
            nextScripts[idx] = body.script;
          } else {
            nextScripts = [body.script, ...nextScripts];
          }
        }
        if (body.deleteScriptId) {
          const delId = cleanText(body.deleteScriptId, 120);
          nextScripts = nextScripts.filter((s) => s.id !== delId);
        }

        const nextObjections = Array.isArray(body.objections)
          ? body.objections
          : Array.isArray(existing.objections)
            ? existing.objections
            : [];

        let nextSettings =
          body.settings && typeof body.settings === 'object'
            ? { ...body.settings }
            : existing.settings;

        if (nextSettings && Array.isArray(nextSettings.tejSevaks)) {
          nextSettings.tejSevaks = normalizeTejSevakAccounts(nextSettings.tejSevaks);
        }

        const nextRevision = Number(existing.revision || 0) + 1;
        await coll.updateOne(
          { _id: WORKSPACE_DOC_ID },
          {
            $set: {
              revision: nextRevision,
              scripts: nextScripts,
              objections: nextObjections,
              settings: nextSettings,
              updatedAt: nowIso,
            },
          },
          { upsert: true }
        );

        return res.status(200).json({
          ok: true,
          revision: nextRevision,
          settings: nextSettings,
        });
      }

      if (postAction === 'updateEntry') {
        const entryId = cleanText(body.entryId, 120);
        const patch = body.patch && typeof body.patch === 'object' && !Array.isArray(body.patch) ? body.patch : null;
        if (!entryId || !patch) {
          return res.status(400).json({ ok: false, error: 'entryId and patch are required' });
        }
        const nowIso = new Date().toISOString();
        const isReminder = cleanText(patch.callType, 40).toLowerCase().includes('reminder');
        const updateDoc = {
          attenderName: cleanText(patch.attenderName, 120),
          callCategory: isReminder ? 'reminder' : 'sales',
          callTypeLabel: cleanText(patch.callType, 40) || (isReminder ? 'Reminder Call' : 'Sales Call'),
          firstName: cleanText(patch.firstName, 120),
          lastName: cleanText(patch.lastName, 120),
          phoneNumber: cleanText(patch.phoneNumber, 40),
          city: cleanText(patch.city, 120),
          state: cleanText(patch.state, 120),
          calledFor: cleanText(patch.calledFor, 120),
          callingList: cleanText(patch.callingList, 160),
          leadOrigin: cleanText(patch.leadOrigin, 120),
          outcomeLabel: cleanText(patch.outcome, 120),
          callbackDate: cleanText(patch.callbackDate, 30),
          callbackTime: cleanText(patch.callbackTime, 30),
          followUpCompleted: patch.followUpDone === 'Yes' || patch.followUpCompleted === true,
          notes: cleanText(patch.notes, 2000),
          updatedAt: nowIso,
        };
        await db.collection(TEJSEVAK_COLLECTION).updateOne(
          { entryId },
          { $set: updateDoc }
        );
        return res.status(200).json({ ok: true, entryId });
      }

      if (postAction === 'deleteEntry') {
        const entryId = cleanText(body.entryId, 120);
        if (!entryId) {
          return res.status(400).json({ ok: false, error: 'entryId is required' });
        }
        await db.collection(TEJSEVAK_COLLECTION).updateOne(
          { entryId },
          { $set: { deletedBy: cleanText(body.deletedBy, 120) || 'Admin', updatedAt: new Date().toISOString() } }
        );
        return res.status(200).json({ ok: true, entryId });
      }

      if (postAction === 'logVoiceCorrections') {
        const rawList = Array.isArray(body.corrections) ? body.corrections.slice(0, MAX_CORRECTIONS_PER_SAVE) : [];
        if (rawList.length === 0) {
          return res.status(200).json({ ok: true, saved: 0, version: VOICE_CORRECTIONS_VERSION });
        }

        const coll = db.collection(TEJSEVAK_VOICE_CORRECTIONS_COLLECTION);
        const nowIso = new Date().toISOString();
        const fallbackReporter = cleanText(body.attenderName, 120) || 'Volunteer';
        let saved = 0;
        let capped = false;

        for (const item of rawList) {
          if (!item || typeof item !== 'object') continue;
          const devanagari = cleanText(item.devanagari, 80);
          const voiceOutput = cleanText(item.voiceOutput, 80);
          const correctedTo = cleanText(item.correctedTo, 80);
          const reporter = cleanText(item.attenderName, 120) || fallbackReporter;
          const rawSource = cleanText(item.source || body.source, 30);
          const source = rawSource === 'tgf_crm' ? 'tgf_crm' : 'tejsevak';
          if (!devanagari || !correctedTo) continue;
          if (voiceOutput && voiceOutput.toLowerCase() === correctedTo.toLowerCase()) continue;

          const correctionId = `${devanagari}__${correctedTo.toLowerCase()}`;
          const existing = await coll.findOne({ correctionId }, { projection: { _id: 1 } });

          if (existing) {
            await coll.updateOne(
              { correctionId },
              {
                $inc: { count: 1 },
                $addToSet: { reporters: reporter, sources: source },
                $set: { lastSeenAt: nowIso },
              }
            );
            saved += 1;
            continue;
          }

          const totalDocs = await coll.countDocuments({});
          if (totalDocs >= MAX_VOICE_CORRECTIONS) {
            const oldestDismissed = await coll.findOne(
              { status: 'dismissed' },
              { sort: { lastSeenAt: 1 }, projection: { _id: 1 } }
            );
            if (oldestDismissed) {
              await coll.deleteOne({ _id: oldestDismissed._id });
            } else {
              capped = true;
              break;
            }
          }

          await coll.insertOne({
            correctionId,
            devanagari,
            voiceOutput,
            correctedTo,
            status: 'pending',
            count: 1,
            reporters: [reporter],
            sources: [source],
            firstSeenAt: nowIso,
            lastSeenAt: nowIso,
            reviewedAt: '',
            version: VOICE_CORRECTIONS_VERSION,
          });
          saved += 1;
        }

        return res.status(200).json({
          ok: true,
          saved,
          capped,
          limit: MAX_VOICE_CORRECTIONS,
          version: VOICE_CORRECTIONS_VERSION,
        });
      }

      if (postAction === 'voiceUsage') {
        const source = cleanText(body.source, 30) === 'tgf_crm' ? 'tgf_crm' : 'tejsevak';
        const attenderName = cleanText(body.attenderName, 120);
        const event = cleanText(body.event, 20);
        if (!attenderName || (event !== 'seen' && event !== 'voice_tap' && event !== 'voice_use')) {
          return res.status(400).json({ ok: false, error: 'Valid attenderName and event are required' });
        }
        const nowIso = new Date().toISOString();
        const userKey = `${source}:${attenderName.toLowerCase()}`;
        const setFields = {
          source,
          attenderName,
          lastSeenAt: nowIso,
        };
        const incFields = {};
        if (event === 'voice_tap') {
          setFields.usedVoice = true;
          setFields.lastVoiceAt = nowIso;
          incFields.voiceTaps = 1;
        } else if (event === 'voice_use') {
          setFields.usedVoice = true;
          setFields.lastVoiceAt = nowIso;
          incFields.voiceUses = 1;
        }
        await db.collection(TEJSEVAK_VOICE_USAGE_COLLECTION).updateOne(
          { userKey },
          {
            $set: setFields,
            $setOnInsert: {
              userKey,
              firstSeenAt: nowIso,
              ...(event === 'seen' ? { usedVoice: false, lastVoiceAt: '', voiceTaps: 0, voiceUses: 0 } : {}),
            },
            ...(Object.keys(incFields).length > 0 ? { $inc: incFields } : {}),
          },
          { upsert: true }
        );
        return res.status(200).json({ ok: true });
      }

      if (postAction === 'reviewVoiceCorrection') {
        const correctionId = cleanText(body.id, 200);
        const status = cleanText(body.status, 20);
        if (!correctionId || (status !== 'approved' && status !== 'dismissed' && status !== 'pending')) {
          return res.status(400).json({ ok: false, error: 'Valid id and status are required' });
        }
        const nowIso = new Date().toISOString();
        const result = await db.collection(TEJSEVAK_VOICE_CORRECTIONS_COLLECTION).updateOne(
          { correctionId },
          {
            $set: {
              status,
              reviewedAt: status === 'pending' ? '' : nowIso,
            },
          }
        );
        if (!result.matchedCount) {
          return res.status(404).json({ ok: false, error: 'Correction not found' });
        }
        return res.status(200).json({ ok: true, id: correctionId, status, reviewedAt: nowIso });
      }

      const record = body.record && typeof body.record === 'object' && !Array.isArray(body.record) ? body.record : {};
      const attenderName = cleanText(body.attenderName || record.attenderName, 120);
      const entryId = cleanText(record.id || body.entryId, 120) || `tej_${Date.now()}`;
      const nowIso = new Date().toISOString();
      const safeCallType = cleanText(record.callType, 30) === 'follow_up' ? 'follow_up' : 'new';
      const safeCategory = cleanText(record.callCategory, 30) === 'reminder' ? 'reminder' : 'sales';
      const safeCrmId = cleanText(record.crmContactId, 120) || null;

      const doc = {
        entryId,
        crmContactId: safeCrmId,
        attenderName,
        callType: safeCallType,
        callCategory: safeCategory,
        callTypeLabel: formatCallType({ callType: safeCallType, callCategory: safeCategory }),
        firstName: cleanText(record.firstName, 120),
        lastName: cleanText(record.lastName, 120),
        phoneNumber: cleanText(record.phoneNumber, 40),
        city: cleanText(record.city, 120),
        state: cleanText(record.state, 120),
        calledFor: cleanText(record.calledFor, 120),
        callingList: cleanText(record.callingList, 160),
        leadOrigin: cleanText(record.leadOrigin, 120),
        outcome: cleanText(record.outcome, 120),
        outcomeLabel: cleanText(record.outcomeLabel || record.outcome, 120),
        callbackDate: cleanText(record.callbackDate, 30),
        callbackTime: cleanText(record.callbackTime, 30),
        followUpCompleted: Boolean(record.followUpCompleted),
        followUpCompletedAt: cleanText(record.followUpCompletedAt, 50),
        notes: cleanText(record.notes, 2000),
        completedAt: cleanText(record.completedAt, 50) || nowIso,
        updatedAt: nowIso,
        deletedBy: cleanText(body.deletedBy || record.deletedBy, 120),
      };

      await db.collection(TEJSEVAK_COLLECTION).updateOne(
        { entryId },
        {
          $set: doc,
          $setOnInsert: { createdAt: nowIso },
        },
        { upsert: true }
      );

      return res.status(200).json({ ok: true, entryId });
    }

    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  } catch (err) {
    console.error('[api/tejsevak] Error:', err);
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'TejSevak MongoDB sync failed',
    });
  }
}
