// api/_admin/admin-auth.js
import clientPromise from '../_lib/mongodb.js';
import { createSessionToken, setSessionCookie, requireAdmin, sanitizeString, hashAdminPassword as hashPassword, verifyAdminPassword as verifyPassword, getOrCreateAdminAuth } from '../_lib/auth.js';

export default async function handler(req, res) {
  try {
    const client = await clientPromise;
    const db = client.db('tgf_crm');
    const collection = db.collection('settings');

    const adminDoc = await getOrCreateAdminAuth(collection);

    if (req.method === 'POST') {
      const { action, password, currentPassword, newPassword } = req.body || {};

      // ── ACTION 1: ADMIN LOGIN ───────────────────────────────────────────────
      if (action === 'login' || (!action && password && !newPassword)) {
        const inputPass = sanitizeString(password);
        const isValid = verifyPassword(inputPass, adminDoc.passwordHash);

        if (isValid) {
          const user = { id: 'admin_01', name: 'Super Admin', role: 'admin' };
          const token = createSessionToken(user);
          setSessionCookie(res, token);

          return res.status(200).json({
            success: true,
            user,
            token
          });
        } else {
          return res.status(401).json({ success: false, error: 'Invalid admin password' });
        }
      }

      // ── ACTION 2: CHANGE ADMIN PASSWORD ──────────────────────────────────
      if (action === 'change-password' || (newPassword && currentPassword)) {
        const session = requireAdmin(req, res);
        if (!session) return;

        const cleanCurrent = sanitizeString(currentPassword);
        const cleanNew = sanitizeString(newPassword);

        if (!cleanCurrent || !cleanNew) {
          return res.status(400).json({ success: false, error: 'Current password and new password are required' });
        }

        const isCurrentValid = verifyPassword(cleanCurrent, adminDoc.passwordHash);
        if (!isCurrentValid) {
          return res.status(401).json({ success: false, error: 'Incorrect current password' });
        }

        if (cleanNew.length < 4) {
          return res.status(400).json({ success: false, error: 'New password must be at least 4 characters' });
        }

        const newHash = hashPassword(cleanNew);
        await collection.updateOne(
          { _id: 'admin_auth' },
          {
            $set: {
              passwordHash: newHash,
              updatedAt: new Date().toISOString()
            }
          }
        );

        return res.status(200).json({
          success: true,
          message: 'Admin password updated successfully'
        });
      }
    }

    if (req.method === 'GET') {
      const session = requireAdmin(req, res);
      if (!session) return;

      // Returns status without exposing password hash
      return res.status(200).json({
        success: true,
        configured: true,
        updatedAt: adminDoc.updatedAt
      });
    }

    return res.status(405).json({ error: 'Method Not Allowed' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
}
