const fs = require('fs');
const path = require('path');
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { createUploader, resolveSafeUploadPath } = require('../utils/upload');
const { logActivity } = require('../utils/logger');
const { sanitizeUser } = require('./auth');

const router = express.Router();

// CRITICAL SECURITY: Every single admin endpoint requires authenticated Admin role verified against DB
router.use(requireAuth, requireAdmin);

const uploadMaterialFile = createUploader('materials', { pdfOnly: false });

// 1. Admin Dashboard Overview & Statistics
router.get('/overview', (req, res) => {
  try {
    const db = getDb();
    const totalStudents = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student'").get().cnt;
    const activeStudents = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student' AND is_active = 1").get().cnt;
    const blockedStudents = db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'student' AND is_active = 0").get().cnt;
    const totalSubjects = db.prepare('SELECT COUNT(*) AS cnt FROM subjects').get().cnt;
    const totalMaterials = db.prepare('SELECT COUNT(*) AS cnt FROM study_materials').get().cnt;
    const totalDownloads = db.prepare('SELECT COALESCE(SUM(downloads_count), 0) AS cnt FROM study_materials').get().cnt;
    const totalAssignments = db.prepare('SELECT COUNT(*) AS cnt FROM assignments').get().cnt;
    const totalSubmissions = db.prepare('SELECT COUNT(*) AS cnt FROM assignment_submissions').get().cnt;
    const totalAnnouncements = db.prepare('SELECT COUNT(*) AS cnt FROM announcements').get().cnt;

    const categoryBreakdown = db
      .prepare('SELECT category, COUNT(*) AS count FROM study_materials GROUP BY category')
      .all();

    const semesterBreakdown = db
      .prepare('SELECT semester, COUNT(*) AS subjects_count FROM subjects GROUP BY semester ORDER BY semester ASC')
      .all();

    const recentActivity = db
      .prepare(
        `SELECT l.*, u.full_name AS user_name, u.email AS user_email
         FROM activity_logs l
         LEFT JOIN users u ON u.id = l.user_id
         ORDER BY l.created_at DESC LIMIT 20`
      )
      .all();

    const topMaterials = db
      .prepare(
        `SELECT m.id, m.title, m.category, m.downloads_count, s.code AS subject_code
         FROM study_materials m
         JOIN subjects s ON s.id = m.subject_id
         ORDER BY m.downloads_count DESC LIMIT 5`
      )
      .all();

    return res.json({
      success: true,
      data: {
        stats: {
          totalStudents,
          activeStudents,
          blockedStudents,
          totalSubjects,
          totalMaterials,
          totalDownloads,
          totalAssignments,
          totalSubmissions,
          totalAnnouncements,
        },
        categoryBreakdown,
        semesterBreakdown,
        recentActivity,
        topMaterials,
      },
    });
  } catch (err) {
    console.error('[Admin Overview Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load admin statistics.' });
  }
});

// 2. Manage Subjects (CRUD)
router.get('/subjects', (req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT s.*,
                COUNT(DISTINCT m.id) AS material_count,
                COUNT(DISTINCT a.id) AS assignment_count
         FROM subjects s
         LEFT JOIN study_materials m ON m.subject_id = s.id
         LEFT JOIN assignments a ON a.subject_id = s.id
         GROUP BY s.id
         ORDER BY s.semester DESC, s.code ASC`
      )
      .all();
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin Subjects List Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load subjects.' });
  }
});

router.post('/subjects', (req, res) => {
  try {
    const b = req.body || {};
    const code = String(b.code || '').trim().toUpperCase().slice(0, 24);
    const name = String(b.name || '').trim().slice(0, 140);
    const semester = Math.min(8, Math.max(1, Number(b.semester) || 4));
    const termName = String(b.termName || `Semester-${semester}`).trim().slice(0, 60);
    const credits = Math.min(12, Math.max(0, Number(b.credits ?? 4)));
    const subjectType = String(b.subjectType || 'THEORY').trim().slice(0, 40);
    const layer = String(b.layer || 'Core Education').trim().slice(0, 60);
    const facultyName = String(b.facultyName || 'Department Faculty').trim().slice(0, 100);
    const description = String(b.description || '').trim().slice(0, 500);
    const syllabusSummary = String(b.syllabusSummary || '').trim().slice(0, 1500);
    const color = /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : '#2563eb';

    if (!code || name.length < 2) {
      return res.status(400).json({ success: false, error: 'Subject code and name are required.' });
    }

    const db = getDb();
    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO subjects (
        id, code, name, semester, term_name, credits, subject_type, layer,
        faculty_name, description, syllabus_summary, color, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, code, name, semester, termName, credits, subjectType, layer, facultyName, description, syllabusSummary, color, now, now);

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_CREATE_SUBJECT',
      entityType: 'subject',
      entityId: id,
      details: `Created subject ${code} - ${name}`,
      req,
    });

    const created = db.prepare('SELECT * FROM subjects WHERE id = ?').get(id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[Create Subject Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to create subject.' });
  }
});

router.put('/subjects/:id', (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM subjects WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Subject not found.' });
    }
    const b = req.body || {};
    const code = String(b.code ?? existing.code).trim().toUpperCase().slice(0, 24);
    const name = String(b.name ?? existing.name).trim().slice(0, 140);
    const semester = b.semester !== undefined ? Math.min(8, Math.max(1, Number(b.semester))) : existing.semester;
    const termName = String(b.termName ?? existing.term_name).trim().slice(0, 60);
    const credits = b.credits !== undefined ? Math.min(12, Math.max(0, Number(b.credits))) : existing.credits;
    const subjectType = String(b.subjectType ?? existing.subject_type).trim().slice(0, 40);
    const layer = String(b.layer ?? existing.layer).trim().slice(0, 60);
    const facultyName = String(b.facultyName ?? existing.faculty_name ?? '').trim().slice(0, 100);
    const description = String(b.description ?? existing.description ?? '').trim().slice(0, 500);
    const syllabusSummary = String(b.syllabusSummary ?? existing.syllabus_summary ?? '').trim().slice(0, 1500);
    const color = /^#[0-9a-fA-F]{6}$/.test(b.color || '') ? b.color : existing.color;

    if (!code || name.length < 2) {
      return res.status(400).json({ success: false, error: 'Subject code and name are required.' });
    }

    db.prepare(`
      UPDATE subjects
      SET code = ?, name = ?, semester = ?, term_name = ?, credits = ?, subject_type = ?,
          layer = ?, faculty_name = ?, description = ?, syllabus_summary = ?, color = ?, updated_at = ?
      WHERE id = ?
    `).run(
      code,
      name,
      semester,
      termName,
      credits,
      subjectType,
      layer,
      facultyName,
      description,
      syllabusSummary,
      color,
      new Date().toISOString(),
      existing.id
    );

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_UPDATE_SUBJECT',
      entityType: 'subject',
      entityId: existing.id,
      details: `Updated subject ${code} - ${name}`,
      req,
    });

    const updated = db.prepare('SELECT * FROM subjects WHERE id = ?').get(existing.id);
    return res.json({ success: true, data: updated });
  } catch (err) {
    console.error('[Update Subject Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to update subject.' });
  }
});

router.delete('/subjects/:id', (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT id, code, name FROM subjects WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Subject not found.' });
    }

    // Delete associated files safely from disk before cascade delete
    const files = db.prepare('SELECT file_path FROM study_materials WHERE subject_id = ? AND file_path IS NOT NULL').all(existing.id);
    for (const f of files) {
      const p = resolveSafeUploadPath(f.file_path);
      if (p && fs.existsSync(p)) fs.unlink(p, () => {});
    }

    db.prepare('DELETE FROM subjects WHERE id = ?').run(existing.id);
    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_DELETE_SUBJECT',
      entityType: 'subject',
      entityId: existing.id,
      details: `Deleted subject ${existing.code} - ${existing.name}`,
      req,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete Subject Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to delete subject.' });
  }
});

// 3. Manage Study Materials (PDF Notes, Previous Question Papers, Important Questions, Video Lectures)
router.get('/materials', (req, res) => {
  try {
    const db = getDb();
    const semester = req.query.semester ? Number(req.query.semester) : null;
    const subjectId = String(req.query.subjectId || '').trim();
    const category = String(req.query.category || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    let sql = `
      SELECT m.*, s.code AS subject_code, s.name AS subject_name, u.full_name AS uploader_name, u.role AS uploader_role
      FROM study_materials m
      JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN users u ON u.id = m.uploaded_by
      WHERE 1=1
    `;
    const params = [];
    if (semester) {
      sql += ' AND m.semester = ?';
      params.push(semester);
    }
    if (subjectId) {
      sql += ' AND m.subject_id = ?';
      params.push(subjectId);
    }
    if (category) {
      sql += ' AND m.category = ?';
      params.push(category);
    }
    if (q) {
      sql += ' AND (lower(m.title) LIKE ? OR lower(s.code) LIKE ? OR lower(s.name) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' ORDER BY m.created_at DESC';

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin Materials Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load materials.' });
  }
});

router.post('/materials', (req, res) => {
  uploadMaterialFile.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: uploadErr.message });
    }
    try {
      const b = req.body || {};
      const subjectId = String(b.subjectId || '').trim();
      const title = String(b.title || '').trim();
      const description = String(b.description || '').trim();
      const category = String(b.category || '').trim();
      const unitTopic = String(b.unitTopic || '').trim();
      const examYear = String(b.examYear || '').trim();
      const difficulty = String(b.difficulty || 'Medium').trim();
      const externalUrl = String(b.externalUrl || '').trim();
      const contentText = String(b.contentText || '').trim();

      const validCategories = new Set([
        'pdf_note',
        'question_paper',
        'important_question',
        'video_lecture',
        'reference_resource',
      ]);

      if (!subjectId || title.length < 3 || !validCategories.has(category)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({
          success: false,
          error: 'Subject, valid category, and title (min 3 chars) are required.',
        });
      }

      if ((category === 'pdf_note' || category === 'question_paper') && !req.file) {
        return res.status(400).json({
          success: false,
          error: 'Please upload a PDF file for notes or question papers.',
        });
      }

      if (category === 'video_lecture' && !externalUrl) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({
          success: false,
          error: 'Please provide a video lecture URL (e.g. YouTube link).',
        });
      }

      if (externalUrl && !/^https?:\/\//i.test(externalUrl)) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(400).json({
          success: false,
          error: 'External URL must begin with http:// or https://.',
        });
      }

      const db = getDb();
      const subject = db.prepare('SELECT id, code, semester FROM subjects WHERE id = ?').get(subjectId);
      if (!subject) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(404).json({ success: false, error: 'Subject not found.' });
      }

      const semester = b.semester ? Math.min(8, Math.max(1, Number(b.semester))) : subject.semester;
      const id = uuidv4();
      const now = new Date().toISOString();
      const relPath = req.file ? path.join('materials', path.basename(req.file.path)) : null;

      db.prepare(`
        INSERT INTO study_materials (
          id, subject_id, uploaded_by, title, description, category, semester,
          unit_topic, exam_year, difficulty, file_path, file_name, file_size,
          mime_type, external_url, content_text, downloads_count, is_approved, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
      `).run(
        id,
        subject.id,
        req.user.id,
        title.slice(0, 180),
        description.slice(0, 1500),
        category,
        semester,
        unitTopic.slice(0, 100) || null,
        examYear.slice(0, 30) || null,
        difficulty.slice(0, 30),
        relPath,
        req.file ? req.file.originalname : null,
        req.file ? req.file.size : 0,
        req.file ? req.file.mimetype : null,
        externalUrl.slice(0, 500) || null,
        contentText.slice(0, 10000) || null,
        now,
        now
      );

      logActivity({
        userId: req.user.id,
        userRole: 'admin',
        action: 'ADMIN_UPLOAD_MATERIAL',
        entityType: 'study_material',
        entityId: id,
        details: `Added ${category} "${title}" to ${subject.code}`,
        req,
      });

      const created = db
        .prepare('SELECT m.*, s.code AS subject_code, s.name AS subject_name FROM study_materials m JOIN subjects s ON s.id = m.subject_id WHERE m.id = ?')
        .get(id);
      return res.status(201).json({ success: true, data: created });
    } catch (err) {
      console.error('[Admin Upload Material Error]', err);
      return res.status(500).json({ success: false, error: 'Failed to create study material.' });
    }
  });
});

router.delete('/materials/:id', (req, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ success: false, error: 'Material not found.' });
    }
    if (existing.file_path) {
      const fullPath = resolveSafeUploadPath(existing.file_path);
      if (fullPath && fs.existsSync(fullPath)) fs.unlink(fullPath, () => {});
    }
    db.prepare('DELETE FROM study_materials WHERE id = ?').run(existing.id);

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_DELETE_MATERIAL',
      entityType: 'study_material',
      entityId: existing.id,
      details: `Deleted material "${existing.title}"`,
      req,
    });

    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete Material Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to delete material.' });
  }
});

// 4. Manage Assignments & Submissions
router.get('/assignments', (req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT a.*, s.code AS subject_code, s.name AS subject_name,
                COUNT(sub.id) AS submission_count
         FROM assignments a
         JOIN subjects s ON s.id = a.subject_id
         LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id
         GROUP BY a.id
         ORDER BY a.created_at DESC`
      )
      .all();
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin Assignments Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load assignments.' });
  }
});

router.post('/assignments', (req, res) => {
  try {
    const b = req.body || {};
    const subjectId = String(b.subjectId || '').trim();
    const title = String(b.title || '').trim();
    const description = String(b.description || '').trim();
    const assignmentType = String(b.assignmentType || 'ASSIGNMENT').trim().toUpperCase();
    const dueDate = b.dueDate ? String(b.dueDate).trim() : null;
    const maxMarks = Math.min(500, Math.max(1, Number(b.maxMarks) || 20));
    let practiceQuestionsJson = null;

    if (b.practiceQuestions && Array.isArray(b.practiceQuestions) && b.practiceQuestions.length > 0) {
      practiceQuestionsJson = JSON.stringify(b.practiceQuestions);
    }

    if (!subjectId || title.length < 3) {
      return res.status(400).json({ success: false, error: 'Subject and assignment title are required.' });
    }

    const db = getDb();
    const subject = db.prepare('SELECT id, code FROM subjects WHERE id = ?').get(subjectId);
    if (!subject) {
      return res.status(404).json({ success: false, error: 'Subject not found.' });
    }

    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO assignments (
        id, subject_id, title, description, assignment_type, due_date,
        max_marks, practice_questions_json, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, subject.id, title.slice(0, 180), description.slice(0, 2000), assignmentType, dueDate, maxMarks, practiceQuestionsJson, req.user.id, now, now);

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_CREATE_ASSIGNMENT',
      entityType: 'assignment',
      entityId: id,
      details: `Created assignment "${title}" for ${subject.code}`,
      req,
    });

    const created = db.prepare('SELECT * FROM assignments WHERE id = ?').get(id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[Create Assignment Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to create assignment.' });
  }
});

router.delete('/assignments/:id', (req, res) => {
  try {
    const db = getDb();
    const result = db.prepare('DELETE FROM assignments WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      return res.status(404).json({ success: false, error: 'Assignment not found.' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete Assignment Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to delete assignment.' });
  }
});

router.get('/assignments/:id/submissions', (req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT sub.*, u.full_name AS student_name, u.email AS student_email, u.registration_no
         FROM assignment_submissions sub
         JOIN users u ON u.id = sub.student_id
         WHERE sub.assignment_id = ?
         ORDER BY sub.submitted_at DESC`
      )
      .all(req.params.id);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Assignment Submissions Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load submissions.' });
  }
});

router.patch('/submissions/:id/grade', (req, res) => {
  try {
    const db = getDb();
    const sub = db.prepare('SELECT * FROM assignment_submissions WHERE id = ?').get(req.params.id);
    if (!sub) {
      return res.status(404).json({ success: false, error: 'Submission not found.' });
    }
    const marks = Number(req.body?.marksObtained);
    const feedback = String(req.body?.feedback || '').trim().slice(0, 1000);
    if (Number.isNaN(marks) || marks < 0) {
      return res.status(400).json({ success: false, error: 'Valid marks are required.' });
    }
    db.prepare('UPDATE assignment_submissions SET marks_obtained = ?, feedback = ?, status = ?, updated_at = ? WHERE id = ?').run(
      marks,
      feedback,
      'GRADED',
      new Date().toISOString(),
      sub.id
    );
    return res.json({ success: true });
  } catch (err) {
    console.error('[Grade Submission Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to grade submission.' });
  }
});

// 5. Manage Student Accounts (View, Block/Deactivate, Reactivate)
router.get('/students', (req, res) => {
  try {
    const db = getDb();
    const q = String(req.query.q || '').trim().toLowerCase();
    let sql = `
      SELECT u.*,
             COUNT(DISTINCT p.id) AS completed_materials,
             COUNT(DISTINCT sub.id) AS submissions_count
      FROM users u
      LEFT JOIN student_progress p ON p.user_id = u.id AND p.completed = 1
      LEFT JOIN assignment_submissions sub ON sub.student_id = u.id
      WHERE u.role = 'student'
    `;
    const params = [];
    if (q) {
      sql += ' AND (lower(u.full_name) LIKE ? OR lower(u.email) LIKE ? OR lower(COALESCE(u.registration_no, \'\')) LIKE ?)';
      params.push(`%${q}%`, `%${q}%`, `%${q}%`);
    }
    sql += ' GROUP BY u.id ORDER BY u.created_at DESC';

    const students = db.prepare(sql).all(...params).map((row) => ({
      ...sanitizeUser(row),
      completedMaterials: row.completed_materials,
      submissionsCount: row.submissions_count,
    }));
    return res.json({ success: true, data: students });
  } catch (err) {
    console.error('[Admin Students Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load student accounts.' });
  }
});

router.patch('/students/:id/status', (req, res) => {
  try {
    const db = getDb();
    const student = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'student'").get(req.params.id);
    if (!student) {
      return res.status(404).json({ success: false, error: 'Student account not found.' });
    }
    const nextActive = req.body?.isActive ? 1 : 0;
    db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?').run(
      nextActive,
      new Date().toISOString(),
      student.id
    );

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: nextActive ? 'ADMIN_ACTIVATE_STUDENT' : 'ADMIN_BLOCK_STUDENT',
      entityType: 'user',
      entityId: student.id,
      details: `${nextActive ? 'Activated' : 'Blocked'} student ${student.email}`,
      req,
    });

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(student.id);
    return res.json({ success: true, data: sanitizeUser(updated) });
  } catch (err) {
    console.error('[Toggle Student Status Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to update student status.' });
  }
});

// 6. Manage Announcements
router.get('/announcements', (req, res) => {
  try {
    const db = getDb();
    const rows = db.prepare('SELECT * FROM announcements ORDER BY is_pinned DESC, created_at DESC').all();
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin Announcements Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load announcements.' });
  }
});

router.post('/announcements', (req, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    const body = String(b.body || '').trim();
    const priority = ['NORMAL', 'IMPORTANT', 'URGENT'].includes(String(b.priority || '').toUpperCase())
      ? String(b.priority).toUpperCase()
      : 'NORMAL';
    const isPinned = b.isPinned ? 1 : 0;

    if (title.length < 3 || body.length < 5) {
      return res.status(400).json({ success: false, error: 'Announcement title and body are required.' });
    }

    const db = getDb();
    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO announcements (
        id, title, body, priority, target_semester, sender_name, is_pinned, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title.slice(0, 180), body.slice(0, 4000), priority, b.targetSemester || null, req.user.full_name, isPinned, req.user.id, now);

    logActivity({
      userId: req.user.id,
      userRole: 'admin',
      action: 'ADMIN_CREATE_ANNOUNCEMENT',
      entityType: 'announcement',
      entityId: id,
      details: `Published announcement "${title}"`,
      req,
    });

    const created = db.prepare('SELECT * FROM announcements WHERE id = ?').get(id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[Create Announcement Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to create announcement.' });
  }
});

router.delete('/announcements/:id', (req, res) => {
  try {
    const db = getDb();
    const result = db.prepare('DELETE FROM announcements WHERE id = ?').run(req.params.id);
    if (result.changes === 0) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete Announcement Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to delete announcement.' });
  }
});

// 7. Manage Global Timetable
router.get('/timetable', (req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM timetable_entries WHERE is_personal = 0 ORDER BY day_of_week, start_time')
      .all();
    return res.json({ success: true, data: rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load timetable.' });
  }
});

router.post('/timetable', (req, res) => {
  try {
    const b = req.body || {};
    const subjectId = b.subjectId || null;
    const subjectCode = String(b.subjectCode || '').trim().toUpperCase();
    const subjectName = String(b.subjectName || '').trim();
    const facultyName = String(b.facultyName || 'Faculty').trim();
    const dayOfWeek = String(b.dayOfWeek || '').trim().toUpperCase();
    const startTime = String(b.startTime || '').trim();
    const endTime = String(b.endTime || '').trim();
    const room = String(b.room || '310').trim();
    const sessionType = String(b.sessionType || 'THEORY').trim().toUpperCase();

    if (!subjectName || !dayOfWeek || !startTime || !endTime) {
      return res.status(400).json({ success: false, error: 'Subject, day, start time, and end time are required.' });
    }

    const db = getDb();
    const id = uuidv4();
    db.prepare(`
      INSERT INTO timetable_entries (
        id, subject_id, subject_code, subject_name, faculty_name,
        day_of_week, start_time, end_time, room, session_type, semester, is_personal, user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
    `).run(id, subjectId, subjectCode, subjectName, facultyName, dayOfWeek, startTime, endTime, room, sessionType, Number(b.semester) || 4, new Date().toISOString());

    const created = db.prepare('SELECT * FROM timetable_entries WHERE id = ?').get(id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to create timetable slot.' });
  }
});

router.delete('/timetable/:id', (req, res) => {
  try {
    const db = getDb();
    const result = db.prepare('DELETE FROM timetable_entries WHERE id = ? AND is_personal = 0').run(req.params.id);
    if (result.changes === 0) return res.status(404).json({ success: false, error: 'Slot not found.' });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete timetable slot.' });
  }
});

// 8. Activity & Portal Usage Logs
router.get('/activity', (req, res) => {
  try {
    const db = getDb();
    const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 50));
    const roleFilter = String(req.query.role || '').trim();
    let sql = `
      SELECT l.*, u.full_name AS user_name, u.email AS user_email
      FROM activity_logs l
      LEFT JOIN users u ON u.id = l.user_id
      WHERE 1=1
    `;
    const params = [];
    if (roleFilter) {
      sql += ' AND l.user_role = ?';
      params.push(roleFilter);
    }
    sql += ' ORDER BY l.created_at DESC LIMIT ?';
    params.push(limit);

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Admin Activity Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load activity logs.' });
  }
});

module.exports = router;
