/**
 * Shared MongoDB query & contact normalization helpers for API routes.
 */

/**
 * Builds `$or` filter clauses matching a `YYYY-MM` month string across
 * fields that may store Date objects, ISO strings, or `YYYY-MM` strings.
 */
export function buildMonthOrClauses(month, fields, options = {}) {
  if (!month || month === 'ALL') return null;

  const { includeMonthKey = false, includeIsoRange = false } = options;
  const monthRegex = new RegExp(`^${month}`);
  const clauses = includeMonthKey ? [{ monthKey: month }] : [];

  const [y, m] = month.split('-').map(v => parseInt(v, 10));
  if (y && m) {
    const startD = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
    const endD = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    const isoStart = startD.toISOString();
    const isoEnd = endD.toISOString();

    for (const field of fields) {
      clauses.push({ [field]: { $gte: startD, $lte: endD } });
      if (includeIsoRange) {
        clauses.push({ [field]: { $gte: isoStart, $lte: isoEnd } });
      }
      clauses.push({ [field]: monthRegex });
    }
  } else {
    for (const field of fields) {
      clauses.push({ [field]: monthRegex });
    }
  }

  return clauses;
}

/**
 * Appends an `$or` clause group to `filter`, preserving any existing `$or`/`$and`.
 */
export function appendOrClause(filter, orClauses) {
  if (!orClauses || orClauses.length === 0) return;
  if (filter.$and) {
    filter.$and.push({ $or: orClauses });
  } else if (filter.$or) {
    filter.$and = [{ $or: filter.$or }, { $or: orClauses }];
    delete filter.$or;
  } else {
    filter.$or = orClauses;
  }
}

/**
 * Normalizes a raw MongoDB contact document into canonical + legacy UI fields.
 */
export function normalizeContactFields(c) {
  const idStr = c._id ? c._id.toString() : (c.id || '');
  const phoneVal = c.Phone || c.phone || c.Mobile || c.mobile || '';
  const nameVal = c.Name || c.name || '';
  const sourceVal = c.source || c.Source || c.Sourse || c.sourse || '';

  return {
    ...c,
    id: c.id || idStr,
    contactId: c.contactId || idStr,
    _id: idStr,
    Name: nameVal,
    name: nameVal,
    Phone: phoneVal,
    phone: phoneVal,
    City: c.City || c.city || '',
    State: c.State || c.state || '',
    Khoji: c.Khoji || c.khoji || '',
    calledFor: c.calledFor || c['Called For'] || c.called_for || '',
    leadOrigin: c.leadOrigin || c.original_source || c.originalSource || c['Lead Origin'] || '',
    source: sourceVal,
    Source: sourceVal,
    history: Array.isArray(c.history) ? c.history : [],
  };
}
