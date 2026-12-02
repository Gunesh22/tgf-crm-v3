// api/registrations/index.js
import clientPromise from '../_lib/mongodb.js';
import { requireAuth, sanitizeString } from '../_lib/auth.js';
import { buildMonthOrClauses, appendOrClause } from '../_lib/queryHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const rawMonth = sanitizeString(req.query?.month);
    const rawUpdatedAfter = sanitizeString(req.query?.updatedAfter);
    const limit = req.query?.limit || 5000;

    const month = rawMonth;
    const serverSyncTime = new Date().toISOString();

    const client = await clientPromise;
    const db = client.db('tgf_crm');

    const queryFilter = {};

    if (month && month !== 'ALL') {
      const monthOr = buildMonthOrClauses(
        month,
        ['registeredAt', 'evidence.timestamp', 'createdAt'],
        { includeMonthKey: true, includeIsoRange: true }
      );
      appendOrClause(queryFilter, monthOr);
    }

    const limitNum = Math.min(15000, Math.max(1, parseInt(limit, 10)));

    let deletedIds = [];
    if (rawUpdatedAfter) {
      const sinceDate = new Date(rawUpdatedAfter);
      if (!isNaN(sinceDate.getTime())) {
        const sinceIso = sinceDate.toISOString();
        const deltaOr = [
          { updatedAt: { $gt: sinceIso } },
          { updatedAt: { $gt: sinceDate } }
        ];
        if (queryFilter.$or) {
          queryFilter.$and = [{ $or: queryFilter.$or }, { $or: deltaOr }];
          delete queryFilter.$or;
        } else {
          queryFilter.$or = deltaOr;
        }

        const tombstones = await db.collection('sync_tombstones')
          .find({ collection: 'registrations', deletedAt: { $gt: sinceIso } })
          .toArray();
        deletedIds = tombstones
          .flatMap(t => [t.targetId, t.registrationId])
          .filter(Boolean);
      }
    }

    const registrations = await db.collection('registrations')
      .find(queryFilter)
      .sort({ updatedAt: -1 })
      .limit(limitNum)
      .toArray();

    return res.status(200).json({
      success: true,
      data: registrations,
      deletedIds,
      syncedAt: serverSyncTime,
      total: registrations.length
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}
