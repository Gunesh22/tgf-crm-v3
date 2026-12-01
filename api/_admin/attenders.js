// api/_admin/attenders.js
import clientPromise from '../_lib/mongodb.js';
import { requireAuth, requireAdmin, sanitizeString, DEFAULT_ATTENDERS } from '../_lib/auth.js';

export default async function handler(req, res) {
  try {
    const client = await clientPromise;
    const db = client.db('tgf_crm');
    const collection = db.collection('attenders');

    if (req.method === 'GET') {
      const session = requireAuth(req, res);
      if (!session) return;

      // ── Sub-query: Count assigned contacts for an attender ─────────────
      if (req.query.countId) {
        const attenderId = sanitizeString(req.query.countId);
        const contactsColl = db.collection('contacts');
        const count = await contactsColl.countDocuments({
          $or: [
            { assignedTo: attenderId },
            { assignedTo: { $in: [attenderId] } },
            { [`attenderStates.${attenderId}`]: { $exists: true } }
          ]
        });
        return res.status(200).json({ success: true, attenderId, count });
      }

      let attenders = await collection.find({
        role: { $ne: 'admin' },
        name: { $nin: [/admin/i, /super admin/i, /administrator/i] }
      }).sort({ name: 1 }).toArray();

      // Seed initial default attenders if empty
      if (attenders.length === 0) {
        await collection.insertMany(DEFAULT_ATTENDERS);
        attenders = await collection.find({
          role: { $ne: 'admin' },
          name: { $nin: [/admin/i, /super admin/i, /administrator/i] }
        }).sort({ name: 1 }).toArray();
      }

      const formatted = attenders.map(a => ({
        id: a.id || a._id.toString(),
        name: a.name,
        role: a.role || 'attender',
        isActive: a.isActive !== false,
        password: a.password || '',
        assignedAttenders: Array.isArray(a.assignedAttenders) ? a.assignedAttenders : []
      }));

      return res.status(200).json({ success: true, data: formatted });
    }

    if (req.method === 'POST') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const { name, password, role, assignedAttenders, isActive } = req.body || {};
      const cleanName = sanitizeString(name);
      if (!cleanName) {
        return res.status(400).json({ error: 'Name is required' });
      }

      const assignedRole = role === 'data_entry' ? 'data_entry' : 'attender';
      const id = (assignedRole === 'data_entry' ? 'operator_' : 'attender_') + Date.now();
      const generatedPassword = sanitizeString(password) || Math.floor(100000 + Math.random() * 900000).toString();

      const newAttender = {
        id,
        name: cleanName,
        role: assignedRole,
        password: generatedPassword,
        isActive: isActive !== false,
        assignedAttenders: Array.isArray(assignedAttenders) ? assignedAttenders : [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await collection.insertOne(newAttender);

      return res.status(200).json({
        success: true,
        data: {
          id: newAttender.id,
          name: newAttender.name,
          role: newAttender.role,
          isActive: newAttender.isActive,
          assignedAttenders: newAttender.assignedAttenders
        },
        password: generatedPassword
      });
    }

    if (req.method === 'PUT') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const { id, name, password, role, assignedAttenders, isActive, updates } = req.body || {};
      const cleanId = sanitizeString(id);
      if (!cleanId) {
        return res.status(400).json({ error: 'id is required' });
      }

      const fieldsToSet = {
        updatedAt: new Date().toISOString(),
        ...(updates || {})
      };
      if (name) fieldsToSet.name = sanitizeString(name);
      if (password) fieldsToSet.password = sanitizeString(password);
      if (role) fieldsToSet.role = sanitizeString(role);
      if (Array.isArray(assignedAttenders)) fieldsToSet.assignedAttenders = assignedAttenders;
      if (typeof isActive === 'boolean') fieldsToSet.isActive = isActive;

      await collection.updateOne(
        { $or: [{ id: cleanId }, { _id: cleanId }] },
        { $set: fieldsToSet }
      );

      return res.status(200).json({ success: true, message: 'Attender updated' });
    }

    if (req.method === 'DELETE') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const cleanId = sanitizeString(req.query?.id);
      if (!cleanId) {
        return res.status(400).json({ error: 'id query parameter is required' });
      }

      await collection.deleteOne({ $or: [{ id: cleanId }, { _id: cleanId }] });

      return res.status(200).json({ success: true, message: 'Attender deleted' });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}
