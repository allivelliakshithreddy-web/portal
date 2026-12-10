const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');
const {
  requireAuth,
  setAuthCookie,
  clearAuthCookie,
} = require('../middleware/auth');
const { logActivity } = require('../utils/logger');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    registrationNo: row.registration_no,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    program: row.program,
    department: row.department,
    semester: row.semester,
    section: row.section,
    phone: row.phone,
    avatarUrl: row.avatar_url || '/assets/default-avatar.svg',
    bio: row.bio || '',
    isActive: row.is_active === 1,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

// Public Student Registration ONLY — never allows creating admin accounts
router.post('/register', async (req, res) => {
  try {
    const body = req.body || {};

    // Explicitly block privilege escalation attempts
    if (body.role && String(body.role).toLowerCase() !== 'student') {
      logActivity({
        userRole: 'anonymous',
        action: 'PRIVILEGE_ESCALATION_ATTEMPT',
        entityType: 'auth',
        details: `Attempted registration with role=${body.role} email=${body.email || ''}`,
        req,
      });
      return res.status(403).json({
        success: false,
        error: 'Public registration is restricted to student accounts only.',
      });
    }

    const fullName = String(body.fullName || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const registrationNo = String(body.registrationNo || '').trim().toUpperCase() || `STU-${Date.now().toString().slice(-6)}`;
    const program = String(body.program || 'B.Tech (Hons.) AI & Agentic AI Engineering').trim().slice(0, 120);
    const department = String(body.department || 'Computer Science Engineering').trim().slice(0, 120);
    const semester = Math.min(8, Math.max(1, Number(body.semester) || 4));
    const section = String(body.section || 'B.TECH(HONS.)AIAGAI-2A').trim().slice(0, 60);
    const phone = String(body.phone || '').trim().slice(0, 20);

    if (fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ success: false, error: 'Full name must be between 2 and 100 characters.' });
    }
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ success: false, error: 'Password must be at least 8 characters long.' });
    }

    const db = getDb();
    const dupEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (dupEmail) {
      return res.status(409).json({ success: false, error: 'An account with this email already exists.' });
    }
    const dupReg = db.prepare('SELECT id FROM users WHERE registration_no = ?').get(registrationNo);
    if (dupReg) {
      return res.status(409).json({ success: false, error: 'This registration number is already registered.' });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO users (
        id, registration_no, email, password_hash, full_name, role,
        program, department, semester, section, phone, avatar_url, is_active, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'student', ?, ?, ?, ?, ?, '/assets/default-avatar.svg', 1, ?, ?, ?)
    `).run(id, registrationNo, email, passwordHash, fullName, program, department, semester, section, phone, now, now, now);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    setAuthCookie(res, created);
    logActivity({
      userId: id,
      userRole: 'student',
      action: 'STUDENT_REGISTER',
      entityType: 'user',
      entityId: id,
      details: `Registered student ${email} (${registrationNo})`,
      req,
    });

    return res.status(201).json({
      success: true,
      user: sanitizeUser(created),
    });
  } catch (err) {
    console.error('[Register Error]', err);
    return res.status(500).json({ success: false, error: 'Registration failed. Please try again.' });
  }
});

// Student Login
router.post('/login', async (req, res) => {
  try {
    const identifier = String(req.body?.email || req.body?.identifier || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ success: false, error: 'Email/Registration No and password are required.' });
    }

    const db = getDb();
    const user = db
      .prepare('SELECT * FROM users WHERE lower(email) = ? OR lower(registration_no) = ? LIMIT 1')
      .get(identifier, identifier);

    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid credentials.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Invalid credentials.' });
    }

    if (user.role === 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Administrator accounts must sign in through the Private Admin Login page (/admin/login).',
      });
    }

    if (user.is_active !== 1) {
      return res.status(403).json({
        success: false,
        error: 'Your account has been deactivated by the administrator. Please contact support.',
      });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, user.id);
    user.last_login_at = now;

    setAuthCookie(res, user);
    logActivity({
      userId: user.id,
      userRole: user.role,
      action: 'STUDENT_LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: `Student logged in (${user.email})`,
      req,
    });

    return res.json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('[Student Login Error]', err);
    return res.status(500).json({ success: false, error: 'Login failed.' });
  }
});

// Private Owner Admin Login — strictly role === 'admin'
router.post('/admin/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Admin email and password are required.' });
    }

    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE lower(email) = ? LIMIT 1').get(email);

    if (!user) {
      logActivity({
        userRole: 'anonymous',
        action: 'FAILED_ADMIN_LOGIN',
        entityType: 'auth',
        details: `Unknown email attempted admin login: ${email}`,
        req,
      });
      return res.status(401).json({ success: false, error: 'Invalid administrator credentials.' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      logActivity({
        userId: user.id,
        userRole: user.role,
        action: 'FAILED_ADMIN_LOGIN',
        entityType: 'auth',
        details: `Invalid password on admin login for ${email}`,
        req,
      });
      return res.status(401).json({ success: false, error: 'Invalid administrator credentials.' });
    }

    if (user.role !== 'admin') {
      logActivity({
        userId: user.id,
        userRole: user.role,
        action: 'UNAUTHORIZED_ADMIN_LOGIN_ATTEMPT',
        entityType: 'auth',
        entityId: user.id,
        details: `Student ${user.email} attempted to log in at Admin Portal`,
        req,
      });
      return res.status(403).json({
        success: false,
        error: 'Access denied. Only the authorized owner admin account can access the Admin Portal.',
      });
    }

    if (user.is_active !== 1) {
      return res.status(403).json({ success: false, error: 'Administrator account is inactive.' });
    }

    const now = new Date().toISOString();
    db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, user.id);
    user.last_login_at = now;

    setAuthCookie(res, user);
    logActivity({
      userId: user.id,
      userRole: 'admin',
      action: 'ADMIN_LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: `Owner admin signed in (${user.email})`,
      req,
    });

    return res.json({
      success: true,
      user: sanitizeUser(user),
    });
  } catch (err) {
    console.error('[Admin Login Error]', err);
    return res.status(500).json({ success: false, error: 'Admin authentication failed.' });
  }
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  return res.json({ success: true, message: 'Logged out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ success: true, user: sanitizeUser(req.user) });
});

// Safe profile update — strictly prevents role / is_active mutation
router.patch('/me', requireAuth, (req, res) => {
  try {
    const body = req.body || {};
    if (body.role !== undefined || body.isActive !== undefined || body.is_active !== undefined) {
      logActivity({
        userId: req.user.id,
        userRole: req.user.role,
        action: 'PRIVILEGE_ESCALATION_ATTEMPT',
        entityType: 'user',
        entityId: req.user.id,
        details: 'Attempted to modify role or active status via profile update',
        req,
      });
      return res.status(403).json({ success: false, error: 'Role and account status cannot be modified.' });
    }

    const fullName = String(body.fullName ?? req.user.full_name).trim().slice(0, 100);
    const phone = String(body.phone ?? req.user.phone ?? '').trim().slice(0, 20);
    const department = String(body.department ?? req.user.department ?? '').trim().slice(0, 120);
    const program = String(body.program ?? req.user.program ?? '').trim().slice(0, 120);
    const section = String(body.section ?? req.user.section ?? '').trim().slice(0, 60);
    const bio = String(body.bio ?? req.user.bio ?? '').trim().slice(0, 400);
    const semester = body.semester ? Math.min(8, Math.max(1, Number(body.semester))) : req.user.semester;

    if (fullName.length < 2) {
      return res.status(400).json({ success: false, error: 'Full name must be at least 2 characters.' });
    }

    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE users
      SET full_name = ?, phone = ?, department = ?, program = ?, semester = ?, section = ?, bio = ?, updated_at = ?
      WHERE id = ?
    `).run(fullName, phone, department, program, semester, section, bio, now, req.user.id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    return res.json({ success: true, user: sanitizeUser(updated) });
  } catch (err) {
    console.error('[Profile Update Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to update profile.' });
  }
});

router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    if (!currentPassword || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Current password and a new password (min 8 chars) are required.',
      });
    }

    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    const valid = await bcrypt.compare(currentPassword, row.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect.' });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
      newHash,
      new Date().toISOString(),
      req.user.id
    );

    logActivity({
      userId: req.user.id,
      userRole: req.user.role,
      action: 'PASSWORD_CHANGED',
      entityType: 'user',
      entityId: req.user.id,
      details: 'User changed password',
      req,
    });

    return res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    console.error('[Change Password Error]', err);
    return res.status(500).json({ success: false, error: 'Could not update password.' });
  }
});

module.exports = router;
module.exports.sanitizeUser = sanitizeUser;
