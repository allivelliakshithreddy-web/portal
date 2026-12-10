const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');

function logActivity({ userId = null, userRole = 'anonymous', action, entityType = null, entityId = null, details = '', req = null }) {
  try {
    const db = getDb();
    const ip = req ? (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '') : '';
    db.prepare(`
      INSERT INTO activity_logs (
        id, user_id, user_role, action, entity_type, entity_id, details, ip_address, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      userId,
      userRole,
      String(action).slice(0, 100),
      entityType,
      entityId,
      String(details || '').slice(0, 500),
      String(ip).slice(0, 100),
      new Date().toISOString()
    );
  } catch (err) {
    console.error('[ActivityLog Error]', err.message);
  }
}

module.exports = { logActivity };
