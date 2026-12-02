import clientPromise from '../_lib/mongodb.js';
import { requireAuth, sanitizeString, isSameAttender, verifyAttenderAccess } from '../_lib/auth.js';
import { buildMonthOrClauses, appendOrClause, normalizeContactFields } from '../_lib/queryHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const rawAttenderId = sanitizeString(req.query?.attenderId);
    const search = sanitizeString(req.query?.search);
    const status = sanitizeString(req.query?.status);
    const month = sanitizeString(req.query?.month);
    const rawUpdatedAfter = sanitizeString(req.query?.updatedAfter);
    const page = req.query?.page || 1;
    const limit = req.query?.limit || 10000;

    const serverSyncTime = new Date().toISOString();

    const client = await clientPromise;
    const db = client.db('tgf_crm');

    // IDOR Enforcement for non-admin users
    if (rawAttenderId) {
      const isAuthorized = await verifyAttenderAccess(db, session, rawAttenderId);
      if (!isAuthorized) {
        return res.status(403).json({ success: false, error: 'Forbidden: Access denied to other attender data' });
      }
    }

    const attenderId = rawAttenderId;

    // Ensure background indexes for fast queries
    db.collection('contacts').createIndex({ updatedAt: -1 }, { background: true }).catch(() => {});
    db.collection('contacts').createIndex({ assignedTo: 1 }, { background: true }).catch(() => {});

    // Build dynamic query filter
    const queryFilter = {};

    if (attenderId) {
      queryFilter.assignedTo = attenderId;
    }

    if (month && month !== 'ALL') {
      const monthOr = buildMonthOrClauses(
        month,
        ['registeredAt', 'createdAt', 'lastCalledAt', 'updatedAt', 'history.timestamp', 'history.date', 'history.createdAt'],
        { includeMonthKey: true, includeIsoRange: true }
      );
      appendOrClause(queryFilter, monthOr);
    }

    if (status && attenderId) {
      queryFilter[`attenderStates.${attenderId}.status`] = status;
    } else if (status) {
      queryFilter.status = status;
    }

    if (search) {
      const cleanSearch = String(search).trim();
      const cleanPhoneDigits = cleanSearch.replace(/\D/g, "");
      let searchOr = [];

      if (cleanPhoneDigits.length >= 4) {
        const last10 = cleanPhoneDigits.slice(-10);
        const variations = Array.from(new Set([cleanSearch, cleanPhoneDigits, last10, `91${last10}`, `+91${last10}`, `0${last10}`]));
        searchOr = [
          { phone: { $in: variations } },
          { Phone: { $in: variations } },
          { normalizedPhone: { $in: variations } },
          { mobile: { $in: variations } },
          { Mobile: { $in: variations } },
          { name: { $regex: cleanSearch, $options: 'i' } },
          { Name: { $regex: cleanSearch, $options: 'i' } },
          { city: { $regex: cleanSearch, $options: 'i' } },
          { City: { $regex: cleanSearch, $options: 'i' } }
        ];
      } else {
        searchOr = [
          { name: { $regex: cleanSearch, $options: 'i' } },
          { Name: { $regex: cleanSearch, $options: 'i' } },
          { city: { $regex: cleanSearch, $options: 'i' } },
          { City: { $regex: cleanSearch, $options: 'i' } }
        ];
      }

      if (queryFilter.$or) {
        queryFilter.$and = [
          { $or: queryFilter.$or },
          { $or: searchOr }
        ];
        delete queryFilter.$or;
      } else {
        queryFilter.$or = searchOr;
      }
    }

    if (rawUpdatedAfter) {
      const sinceDate = new Date(rawUpdatedAfter);
      if (!isNaN(sinceDate.getTime())) {
        const sinceIso = sinceDate.toISOString();
        const deltaOr = [
          { updatedAt: { $gt: sinceIso } },
          { updatedAt: { $gt: sinceDate } }
        ];
        if (queryFilter.$and) {
          queryFilter.$and.push({ $or: deltaOr });
        } else if (queryFilter.$or) {
          queryFilter.$and = [{ $or: queryFilter.$or }, { $or: deltaOr }];
          delete queryFilter.$or;
        } else {
          queryFilter.$or = deltaOr;
        }
      }
    }

    // Pagination calculations
    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.min(15000, Math.max(1, parseInt(limit, 10)));
    const skipNum = (pageNum - 1) * limitNum;

    // Fast query execution: fetch contacts with projection
    const includeHistory = req.query.includeHistory === 'true';
    const projection = includeHistory ? {} : { history: { $slice: -5 } };

    const contacts = await db.collection('contacts')
      .find(queryFilter, { projection })
      .sort({ updatedAt: -1 })
      .skip(skipNum)
      .limit(limitNum)
      .toArray();

    // Optimization: If page 1 & contacts returned is less than requested limit, totalCount = contacts.length
    let totalCount;
    if (pageNum === 1 && contacts.length < limitNum) {
      totalCount = contacts.length;
    } else {
      totalCount = await db.collection('contacts').countDocuments(queryFilter);
    }

    const totalPages = Math.ceil(totalCount / limitNum);

    const trimmedContacts = contacts.map(normalizeContactFields);

    return res.status(200).json({
      success: true,
      data: trimmedContacts,
      syncedAt: serverSyncTime,
      pagination: {
        totalRecords: totalCount,
        currentPage: pageNum,
        totalPages,
        limit: limitNum,
        hasNextPage: pageNum < totalPages,
        hasPrevPage: pageNum > 1
      }
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}
