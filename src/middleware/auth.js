const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { getDb } = require('../db/database');

const COOKIE_NAME = 'sidus_token';

function extractToken(req) {
  if (req.cookies && req.cookies[COOKIE_NAME]) {
    return req.cookies[COOKIE_NAME];
  }
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

function loadUserFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (!payload || !payload.sub) return null;
    const db = getDb();
    const user = db
      .prepare(
        `SELECT id, registration_no, email, full_name, role, program, department,
                semester, section, phone, avatar_url, bio, is_active, last_login_at, created_at
         FROM users WHERE id = ?`
      )
      .get(payload.sub);
    if (!user || user.is_active !== 1) return null;
    return user;
  } catch {
    return null;
  }
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const user = loadUserFromToken(token);
  if (!user) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please log in.',
    });
  }
  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Administrator privileges are required for this resource.',
    });
  }
  return next();
}

function requireStudent(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ success: false, error: 'Authentication required.' });
  }
  if (req.user.role !== 'student' && req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Forbidden: Student portal access denied.',
    });
  }
  return next();
}

function setAuthCookie(res, user) {
  const { JWT_EXPIRES_IN, NODE_ENV } = require('../config/env');
  const token = jwt.sign(
    {
      sub: user.id,
      role: user.role,
    },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
  return token;
}

function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

module.exports = {
  COOKIE_NAME,
  extractToken,
  loadUserFromToken,
  requireAuth,
  requireAdmin,
  requireStudent,
  setAuthCookie,
  clearAuthCookie,
};
