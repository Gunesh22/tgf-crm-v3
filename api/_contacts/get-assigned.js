import { ObjectId } from 'mongodb';
import clientPromise, { ensureIndexes } from '../_lib/mongodb.js';
import { requireAuth, sanitizeString, verifyAttenderAccess, ID_ALIASES } from '../_lib/auth.js';
import { normalizeContactFields } from '../_lib/queryHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const rawAttenderId = sanitizeString(req.query?.attenderId);
    const rawAttenderName = sanitizeString(req.query?.attenderName);
    const purpose = sanitizeString(req.query?.purpose, 'initial_mount');
    const device = sanitizeString(req.query?.device, 'desktop');

    if (!rawAttenderId) {
      return res.status(400).json({ error: 'attenderId query parameter is required' });
    }

    const client = await clientPromise;
    const db = client.db('tgf_crm');

    // IDOR Enforcement (Live database check for operators and callers)
    const isAuthorized = await verifyAttenderAccess(db, session, rawAttenderId);
    if (!isAuthorized) {
      return res.status(403).json({ success: false, error: 'Forbidden: Access denied to other attender data' });
    }

    const attenderId = rawAttenderId;
    const attenderName = rawAttenderName;

    const cleanInput = (attenderId || '').trim();
    const resolvedId = ID_ALIASES[cleanInput.toLowerCase()] || cleanInput;
    let resolvedName = (attenderName && typeof attenderName === 'string' && attenderName.trim() && attenderName !== 'undefined')
      ? attenderName.trim()
      : '';
    if (!resolvedName) {
      const idClauses = [{ id: resolvedId }, { id: cleanInput }, { name: cleanInput }];
      if (ObjectId.isValid(resolvedId)) idClauses.push({ _id: new ObjectId(resolvedId) });
      const attenderDoc = await db.collection('attenders').findOne(
        { $or: idClauses },
        { projection: { name: 1 } }
      );
      resolvedName = attenderDoc?.name || cleanInput;
    }
    const attenderLabel = `${resolvedName} (${resolvedId})`;
    console.log(`[ATTENDER API REQ] /api/contacts/get-assigned | Attender: "${attenderLabel}" | Purpose: "${purpose}" | Device: "${device}"`);

    ensureIndexes(db);

    const includeHistory = req.query.includeHistory === 'true';
    const projection = includeHistory ? {} : { history: { $slice: -5 } };

    // Query leads where attender is in assignedTo array, or attenderId/leadOwner matches resolvedId or input name
    const contacts = await db.collection('contacts')
      .find({
        $or: [
          { assignedTo: resolvedId },
          { assignedTo: cleanInput },
          { attenderId: resolvedId },
          { attenderId: cleanInput },
          { leadOwner: cleanInput },
          { attenderName: cleanInput }
        ]
      }, { projection })
      .sort({ updatedAt: -1 })
      .toArray();

    // Map response to preserve all contact fields for clean frontend rendering
    const formattedContacts = contacts.map(c => {
      let attState = {};
      if (c.attenderStates && typeof c.attenderStates === 'object') {
        if (cleanInput && c.attenderStates[cleanInput]) {
          attState = c.attenderStates[cleanInput];
        } else if (resolvedId && c.attenderStates[resolvedId]) {
          attState = c.attenderStates[resolvedId];
        } else if (attenderId && c.attenderStates[attenderId]) {
          attState = c.attenderStates[attenderId];
        } else {
          const inLower = cleanInput.toLowerCase();
          const resLower = (resolvedId || '').toLowerCase();
          const matchedKey = Object.keys(c.attenderStates).find(k => {
            const st = c.attenderStates[k];
            const kLower = k.toLowerCase();
            return kLower === inLower || (resLower && kLower === resLower) ||
              (st && st.attenderName && String(st.attenderName).toLowerCase().trim() === inLower);
          });
          if (matchedKey) attState = c.attenderStates[matchedKey];
        }
      }

      const base = normalizeContactFields(c);
      return {
        ...base,
        Mobile: c.Mobile || c.mobile || base.Phone,
        mobile: c.Mobile || c.mobile || base.Phone,
        status: attState.status !== undefined ? attState.status : (c.status === 'Pending' ? '' : (c.status || '')),
        remark: attState.remark !== undefined ? attState.remark : (c.remark || ''),
        callbackDate: attState.callbackDate !== undefined ? attState.callbackDate : (c.callbackDate || null),
        callbackTime: attState.callbackTime !== undefined ? attState.callbackTime : (c.callbackTime || null),
        callbackStatus: attState.callbackStatus !== undefined ? attState.callbackStatus : (c.callbackStatus || (c.callbackDate ? 'pending' : null)),
        lastCalledAt: attState.lastCalledAt || c.lastCalledAt || null,
      };
    });

    return res.status(200).json({ success: true, count: formattedContacts.length, data: formattedContacts });
  } catch (error) {
    console.error('[API ERROR STACK IN GET-ASSIGNED]:', error);
    return res.status(500).json({ success: false, error: error.message });
  }
}
