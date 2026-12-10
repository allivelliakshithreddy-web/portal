const fs = require('fs');
const path = require('path');
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { getDb } = require('../db/database');
const { requireAuth, requireStudent } = require('../middleware/auth');
const { createUploader, resolveSafeUploadPath } = require('../utils/upload');
const { logActivity } = require('../utils/logger');

const router = express.Router();
router.use(requireAuth, requireStudent);

const uploadPdfNote = createUploader('materials', { pdfOnly: true });
const uploadSubmission = createUploader('submissions', { pdfOnly: false });

const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

router.get('/dashboard', (req, res) => {
  try {
    const db = getDb();
    const userId = req.user.id;

    const totalSubjects = db.prepare('SELECT COUNT(*) AS cnt FROM subjects').get().cnt;
    const totalMaterials = db.prepare('SELECT COUNT(*) AS cnt FROM study_materials WHERE is_approved = 1').get().cnt;
    const completedMaterials = db
      .prepare('SELECT COUNT(*) AS cnt FROM student_progress WHERE user_id = ? AND completed = 1')
      .get(userId).cnt;
    const bookmarkedCount = db.prepare('SELECT COUNT(*) AS cnt FROM bookmarks WHERE user_id = ?').get(userId).cnt;

    const totalAssignments = db.prepare('SELECT COUNT(*) AS cnt FROM assignments').get().cnt;
    const submittedAssignments = db
      .prepare('SELECT COUNT(*) AS cnt FROM assignment_submissions WHERE student_id = ?')
      .get(userId).cnt;

    const unreadAnnouncements = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM announcements a
         WHERE NOT EXISTS (
           SELECT 1 FROM announcement_reads r WHERE r.announcement_id = a.id AND r.user_id = ?
         )`
      )
      .get(userId).cnt;

    const todayName = DAY_NAMES[new Date().getDay()];
    const todayClasses = db
      .prepare(
        `SELECT * FROM timetable_entries
         WHERE day_of_week = ? AND (is_personal = 0 OR user_id = ?)
         ORDER BY start_time ASC`
      )
      .all(todayName, userId);

    const recentMaterials = db
      .prepare(
        `SELECT m.*, s.code AS subject_code, s.name AS subject_name, s.color AS subject_color,
                CASE WHEN b.id IS NOT NULL THEN 1 ELSE 0 END AS is_bookmarked,
                CASE WHEN p.id IS NOT NULL AND p.completed = 1 THEN 1 ELSE 0 END AS is_completed
         FROM study_materials m
         JOIN subjects s ON s.id = m.subject_id
         LEFT JOIN bookmarks b ON b.material_id = m.id AND b.user_id = ?
         LEFT JOIN student_progress p ON p.material_id = m.id AND p.user_id = ?
         WHERE m.is_approved = 1
         ORDER BY m.created_at DESC LIMIT 6`
      )
      .all(userId, userId);

    const recentAnnouncements = db
      .prepare(
        `SELECT a.*, CASE WHEN r.announcement_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
         FROM announcements a
         LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = ?
         ORDER BY a.is_pinned DESC, a.created_at DESC LIMIT 5`
      )
      .all(userId);

    const subjectProgress = db
      .prepare(
        `SELECT s.id, s.code, s.name, s.semester, s.color,
                COUNT(DISTINCT m.id) AS total_materials,
                COUNT(DISTINCT CASE WHEN p.completed = 1 THEN p.material_id END) AS completed_materials
         FROM subjects s
         LEFT JOIN study_materials m ON m.subject_id = s.id AND m.is_approved = 1
         LEFT JOIN student_progress p ON p.material_id = m.id AND p.user_id = ?
         GROUP BY s.id
         HAVING total_materials > 0
         ORDER BY s.semester DESC, s.code ASC`
      )
      .all(userId);

    return res.json({
      success: true,
      data: {
        stats: {
          totalSubjects,
          totalMaterials,
          completedMaterials,
          progressPercent: totalMaterials > 0 ? Math.round((completedMaterials / totalMaterials) * 100) : 0,
          bookmarkedCount,
          pendingAssignments: Math.max(0, totalAssignments - submittedAssignments),
          completedAssignments: submittedAssignments,
          unreadAnnouncements,
        },
        todayName,
        todayClasses,
        recentMaterials,
        recentAnnouncements,
        subjectProgress,
      },
    });
  } catch (err) {
    console.error('[Student Dashboard Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load dashboard.' });
  }
});

router.get('/subjects', (req, res) => {
  try {
    const db = getDb();
    const userId = req.user.id;
    const semester = req.query.semester ? Number(req.query.semester) : null;
    const search = String(req.query.q || '').trim().toLowerCase();

    let sql = `
      SELECT s.*,
             COUNT(DISTINCT m.id) AS material_count,
             COUNT(DISTINCT CASE WHEN p.completed = 1 THEN p.material_id END) AS completed_count,
             COUNT(DISTINCT a.id) AS assignment_count
      FROM subjects s
      LEFT JOIN study_materials m ON m.subject_id = s.id AND m.is_approved = 1
      LEFT JOIN student_progress p ON p.material_id = m.id AND p.user_id = ?
      LEFT JOIN assignments a ON a.subject_id = s.id
      WHERE 1=1
    `;
    const params = [userId];
    if (semester) {
      sql += ' AND s.semester = ?';
      params.push(semester);
    }
    if (search) {
      sql += ' AND (lower(s.code) LIKE ? OR lower(s.name) LIKE ? OR lower(s.faculty_name) LIKE ?)';
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    sql += ' GROUP BY s.id ORDER BY s.semester DESC, s.credits DESC, s.code ASC';

    const rows = db.prepare(sql).all(...params);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Subjects Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load subjects.' });
  }
});

router.get('/subjects/:id', (req, res) => {
  try {
    const db = getDb();
    const userId = req.user.id;
    const subject = db.prepare('SELECT * FROM subjects WHERE id = ?').get(req.params.id);
    if (!subject) {
      return res.status(404).json({ success: false, error: 'Subject not found.' });
    }

    const materials = db
      .prepare(
        `SELECT m.*, u.full_name AS uploader_name,
                CASE WHEN b.id IS NOT NULL THEN 1 ELSE 0 END AS is_bookmarked,
                CASE WHEN p.id IS NOT NULL AND p.completed = 1 THEN 1 ELSE 0 END AS is_completed
         FROM study_materials m
         LEFT JOIN users u ON u.id = m.uploaded_by
         LEFT JOIN bookmarks b ON b.material_id = m.id AND b.user_id = ?
         LEFT JOIN student_progress p ON p.material_id = m.id AND p.user_id = ?
         WHERE m.subject_id = ? AND m.is_approved = 1
         ORDER BY m.created_at DESC`
      )
      .all(userId, userId, subject.id);

    const assignments = db
      .prepare(
        `SELECT a.*, sub.status AS submission_status, sub.marks_obtained, sub.feedback, sub.submitted_at
         FROM assignments a
         LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
         WHERE a.subject_id = ?
         ORDER BY a.due_date ASC`
      )
      .all(userId, subject.id);

    return res.json({ success: true, data: { subject, materials, assignments } });
  } catch (err) {
    console.error('[Subject Detail Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load subject details.' });
  }
});

router.get('/materials', (req, res) => {
  try {
    const db = getDb();
    const userId = req.user.id;
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim();
    const subjectId = String(req.query.subjectId || '').trim();
    const semester = req.query.semester ? Number(req.query.semester) : null;
    const bookmarkedOnly = req.query.bookmarked === '1' || req.query.bookmarked === 'true';

    let sql = `
      SELECT m.*, s.code AS subject_code, s.name AS subject_name, s.color AS subject_color,
             u.full_name AS uploader_name,
             CASE WHEN b.id IS NOT NULL THEN 1 ELSE 0 END AS is_bookmarked,
             CASE WHEN p.id IS NOT NULL AND p.completed = 1 THEN 1 ELSE 0 END AS is_completed
      FROM study_materials m
      JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN users u ON u.id = m.uploaded_by
      LEFT JOIN bookmarks b ON b.material_id = m.id AND b.user_id = ?
      LEFT JOIN student_progress p ON p.material_id = m.id AND p.user_id = ?
      WHERE m.is_approved = 1
    `;
    const params = [userId, userId];

    if (category) {
      sql += ' AND m.category = ?';
      params.push(category);
    }
    if (subjectId) {
      sql += ' AND m.subject_id = ?';
      params.push(subjectId);
    }
    if (semester) {
      sql += ' AND m.semester = ?';
      params.push(semester);
    }
    if (bookmarkedOnly) {
      sql += ' AND b.id IS NOT NULL';
    }
    if (q) {
      sql += ` AND (lower(m.title) LIKE ? OR lower(COALESCE(m.description, '')) LIKE ?
               OR lower(COALESCE(m.unit_topic, '')) LIKE ? OR lower(s.code) LIKE ? OR lower(s.name) LIKE ?)`;
      params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
    }

    sql += ' ORDER BY m.created_at DESC';
    const items = db.prepare(sql).all(...params);
    return res.json({ success: true, data: items });
  } catch (err) {
    console.error('[Materials Search Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load study materials.' });
  }
});

// Student PDF note upload
router.post('/materials/upload', (req, res) => {
  uploadPdfNote.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: uploadErr.message });
    }
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Please attach a PDF file.' });
      }
      const subjectId = String(req.body?.subjectId || '').trim();
      const title = String(req.body?.title || '').trim();
      const description = String(req.body?.description || '').trim();
      const unitTopic = String(req.body?.unitTopic || 'Student Shared Notes').trim();

      if (!subjectId || title.length < 3) {
        fs.unlink(req.file.path, () => {});
        return res.status(400).json({
          success: false,
          error: 'Subject and a title (min 3 chars) are required.',
        });
      }

      const db = getDb();
      const subject = db.prepare('SELECT id, semester, code FROM subjects WHERE id = ?').get(subjectId);
      if (!subject) {
        fs.unlink(req.file.path, () => {});
        return res.status(404).json({ success: false, error: 'Selected subject not found.' });
      }

      const id = uuidv4();
      const now = new Date().toISOString();
      const relPath = path.join('materials', path.basename(req.file.path));

      db.prepare(`
        INSERT INTO study_materials (
          id, subject_id, uploaded_by, title, description, category, semester,
          unit_topic, difficulty, file_path, file_name, file_size, mime_type,
          downloads_count, is_approved, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'pdf_note', ?, ?, 'Medium', ?, ?, ?, ?, 0, 1, ?, ?)
      `).run(
        id,
        subject.id,
        req.user.id,
        title.slice(0, 180),
        description.slice(0, 1000),
        subject.semester,
        unitTopic.slice(0, 100),
        relPath,
        req.file.originalname,
        req.file.size,
        req.file.mimetype || 'application/pdf',
        now,
        now
      );

      logActivity({
        userId: req.user.id,
        userRole: req.user.role,
        action: 'STUDENT_UPLOAD_NOTE',
        entityType: 'study_material',
        entityId: id,
        details: `Uploaded PDF "${title}" for ${subject.code}`,
        req,
      });

      const created = db.prepare('SELECT * FROM study_materials WHERE id = ?').get(id);
      return res.status(201).json({ success: true, data: created });
    } catch (err) {
      console.error('[Student Upload Error]', err);
      return res.status(500).json({ success: false, error: 'Failed to save uploaded PDF note.' });
    }
  });
});

// Download or inline preview PDF/material
router.get('/materials/:id/download', (req, res) => {
  try {
    const db = getDb();
    const material = db.prepare('SELECT * FROM study_materials WHERE id = ? AND is_approved = 1').get(req.params.id);
    if (!material || !material.file_path) {
      return res.status(404).json({ success: false, error: 'Downloadable file not found.' });
    }

    const fullPath = resolveSafeUploadPath(material.file_path);
    if (!fullPath || !fs.existsSync(fullPath)) {
      return res.status(404).json({ success: false, error: 'File missing on server storage.' });
    }

    db.prepare('UPDATE study_materials SET downloads_count = downloads_count + 1 WHERE id = ?').run(material.id);
    logActivity({
      userId: req.user.id,
      userRole: req.user.role,
      action: 'DOWNLOAD_MATERIAL',
      entityType: 'study_material',
      entityId: material.id,
      details: `Downloaded ${material.file_name || material.title}`,
      req,
    });

    if (req.query.inline === '1') {
      res.setHeader('Content-Type', material.mime_type || 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${material.file_name || 'document.pdf'}"`);
      return res.sendFile(fullPath);
    }
    return res.download(fullPath, material.file_name || 'study-material.pdf');
  } catch (err) {
    console.error('[Download Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to download file.' });
  }
});

// Toggle Bookmark
router.post('/bookmarks/:materialId/toggle', (req, res) => {
  try {
    const db = getDb();
    const material = db.prepare('SELECT id FROM study_materials WHERE id = ?').get(req.params.materialId);
    if (!material) {
      return res.status(404).json({ success: false, error: 'Material not found.' });
    }
    const existing = db
      .prepare('SELECT id FROM bookmarks WHERE user_id = ? AND material_id = ?')
      .get(req.user.id, material.id);

    if (existing) {
      db.prepare('DELETE FROM bookmarks WHERE id = ?').run(existing.id);
      return res.json({ success: true, bookmarked: false });
    }

    db.prepare('INSERT INTO bookmarks (id, user_id, material_id, created_at) VALUES (?, ?, ?, ?)').run(
      uuidv4(),
      req.user.id,
      material.id,
      new Date().toISOString()
    );
    return res.json({ success: true, bookmarked: true });
  } catch (err) {
    console.error('[Bookmark Toggle Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to update bookmark.' });
  }
});

// Toggle Study Progress
router.post('/progress/:materialId/toggle', (req, res) => {
  try {
    const db = getDb();
    const material = db.prepare('SELECT id, subject_id, title FROM study_materials WHERE id = ?').get(req.params.materialId);
    if (!material) {
      return res.status(404).json({ success: false, error: 'Material not found.' });
    }

    const existing = db
      .prepare('SELECT id, completed FROM student_progress WHERE user_id = ? AND material_id = ?')
      .get(req.user.id, material.id);

    if (existing) {
      const nextVal = existing.completed === 1 ? 0 : 1;
      db.prepare('UPDATE student_progress SET completed = ?, completed_at = ? WHERE id = ?').run(
        nextVal,
        new Date().toISOString(),
        existing.id
      );
      return res.json({ success: true, completed: nextVal === 1 });
    }

    db.prepare(
      'INSERT INTO student_progress (id, user_id, material_id, subject_id, completed, completed_at) VALUES (?, ?, ?, ?, 1, ?)'
    ).run(uuidv4(), req.user.id, material.id, material.subject_id, new Date().toISOString());

    logActivity({
      userId: req.user.id,
      userRole: req.user.role,
      action: 'COMPLETE_MATERIAL',
      entityType: 'study_material',
      entityId: material.id,
      details: `Completed "${material.title}"`,
      req,
    });

    return res.json({ success: true, completed: true });
  } catch (err) {
    console.error('[Progress Toggle Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to update progress.' });
  }
});

// Assignments & Practice Quizzes
router.get('/assignments', (req, res) => {
  try {
    const db = getDb();
    const subjectId = String(req.query.subjectId || '').trim();
    let sql = `
      SELECT a.*, s.code AS subject_code, s.name AS subject_name, s.color AS subject_color,
             sub.id AS submission_id, sub.status AS submission_status, sub.marks_obtained,
             sub.feedback, sub.submission_text, sub.file_name AS submission_file_name,
             sub.quiz_answers_json, sub.submitted_at
      FROM assignments a
      JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN assignment_submissions sub ON sub.assignment_id = a.id AND sub.student_id = ?
      WHERE 1=1
    `;
    const params = [req.user.id];
    if (subjectId) {
      sql += ' AND a.subject_id = ?';
      params.push(subjectId);
    }
    sql += ' ORDER BY a.due_date ASC, a.created_at DESC';

    const rows = db.prepare(sql).all(...params).map((r) => ({
      ...r,
      practice_questions: r.practice_questions_json ? JSON.parse(r.practice_questions_json) : null,
      quiz_answers: r.quiz_answers_json ? JSON.parse(r.quiz_answers_json) : null,
    }));
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Assignments Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load assignments.' });
  }
});

router.post('/assignments/:id/submit', (req, res) => {
  uploadSubmission.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: uploadErr.message });
    }
    try {
      const db = getDb();
      const assignment = db.prepare('SELECT * FROM assignments WHERE id = ?').get(req.params.id);
      if (!assignment) {
        if (req.file) fs.unlink(req.file.path, () => {});
        return res.status(404).json({ success: false, error: 'Assignment not found.' });
      }

      const now = new Date().toISOString();
      let status = 'SUBMITTED';
      let marksObtained = null;
      let feedback = null;
      let quizAnswersJson = null;

      // Auto-grade practice quiz if practice_questions_json exists and answers are submitted
      if (assignment.practice_questions_json && req.body?.answers) {
        const questions = JSON.parse(assignment.practice_questions_json);
        let answers = req.body.answers;
        if (typeof answers === 'string') answers = JSON.parse(answers);
        let correctCount = 0;
        questions.forEach((q, idx) => {
          if (Number(answers[idx]) === Number(q.correctIndex)) correctCount += 1;
        });
        const ratio = questions.length > 0 ? correctCount / questions.length : 0;
        marksObtained = Math.round(ratio * assignment.max_marks * 10) / 10;
        status = 'GRADED';
        feedback = `Auto-graded Practice Quiz: ${correctCount}/${questions.length} correct answers.`;
        quizAnswersJson = JSON.stringify(answers);
      }

      const submissionText = String(req.body?.submissionText || '').trim().slice(0, 5000);
      const filePath = req.file ? path.join('submissions', path.basename(req.file.path)) : null;
      const fileName = req.file ? req.file.originalname : null;

      if (!quizAnswersJson && !submissionText && !filePath) {
        return res.status(400).json({
          success: false,
          error: 'Please enter submission notes or attach a file.',
        });
      }

      const existing = db
        .prepare('SELECT id, file_path FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
        .get(assignment.id, req.user.id);

      if (existing) {
        db.prepare(`
          UPDATE assignment_submissions
          SET status = ?, submission_text = ?,
              file_path = COALESCE(?, file_path),
              file_name = COALESCE(?, file_name),
              marks_obtained = COALESCE(?, marks_obtained),
              feedback = COALESCE(?, feedback),
              quiz_answers_json = COALESCE(?, quiz_answers_json),
              submitted_at = ?, updated_at = ?
          WHERE id = ?
        `).run(
          status,
          submissionText || null,
          filePath,
          fileName,
          marksObtained,
          feedback,
          quizAnswersJson,
          now,
          now,
          existing.id
        );
      } else {
        db.prepare(`
          INSERT INTO assignment_submissions (
            id, assignment_id, student_id, status, submission_text, file_path, file_name,
            marks_obtained, feedback, quiz_answers_json, submitted_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          assignment.id,
          req.user.id,
          status,
          submissionText || null,
          filePath,
          fileName,
          marksObtained,
          feedback,
          quizAnswersJson,
          now,
          now
        );
      }

      logActivity({
        userId: req.user.id,
        userRole: req.user.role,
        action: 'SUBMIT_ASSIGNMENT',
        entityType: 'assignment',
        entityId: assignment.id,
        details: `Submitted "${assignment.title}" (${status})`,
        req,
      });

      const saved = db
        .prepare('SELECT * FROM assignment_submissions WHERE assignment_id = ? AND student_id = ?')
        .get(assignment.id, req.user.id);
      return res.json({ success: true, data: saved });
    } catch (err) {
      console.error('[Submit Assignment Error]', err);
      return res.status(500).json({ success: false, error: 'Failed to submit assignment.' });
    }
  });
});

// Study Timetable (Global University Schedule + Student Personal Study Blocks)
router.get('/timetable', (req, res) => {
  try {
    const db = getDb();
    const entries = db
      .prepare(
        `SELECT t.*, s.color AS subject_color
         FROM timetable_entries t
         LEFT JOIN subjects s ON s.id = t.subject_id
         WHERE t.is_personal = 0 OR t.user_id = ?
         ORDER BY CASE t.day_of_week
           WHEN 'MONDAY' THEN 1
           WHEN 'TUESDAY' THEN 2
           WHEN 'WEDNESDAY' THEN 3
           WHEN 'THURSDAY' THEN 4
           WHEN 'FRIDAY' THEN 5
           WHEN 'SATURDAY' THEN 6
           WHEN 'SUNDAY' THEN 7
         END, t.start_time ASC`
      )
      .all(req.user.id);
    return res.json({ success: true, data: entries });
  } catch (err) {
    console.error('[Timetable Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load timetable.' });
  }
});

router.post('/timetable', (req, res) => {
  try {
    const body = req.body || {};
    const subjectName = String(body.subjectName || '').trim();
    const dayOfWeek = String(body.dayOfWeek || '').trim().toUpperCase();
    const startTime = String(body.startTime || '').trim();
    const endTime = String(body.endTime || '').trim();
    const room = String(body.room || 'Self Study').trim().slice(0, 60);
    const subjectCode = String(body.subjectCode || 'STUDY').trim().slice(0, 20);
    const sessionType = String(body.sessionType || 'SELF_STUDY').trim().slice(0, 30);

    const validDays = new Set(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']);
    if (!subjectName || !validDays.has(dayOfWeek) || !startTime || !endTime) {
      return res.status(400).json({ success: false, error: 'Subject, valid day, start time, and end time are required.' });
    }

    const db = getDb();
    const id = uuidv4();
    db.prepare(`
      INSERT INTO timetable_entries (
        id, subject_id, subject_code, subject_name, faculty_name,
        day_of_week, start_time, end_time, room, session_type, semester, is_personal, user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      body.subjectId || null,
      subjectCode,
      subjectName.slice(0, 120),
      req.user.full_name,
      dayOfWeek,
      startTime.slice(0, 20),
      endTime.slice(0, 20),
      room,
      sessionType,
      req.user.semester,
      req.user.id,
      new Date().toISOString()
    );

    const created = db.prepare('SELECT * FROM timetable_entries WHERE id = ?').get(id);
    return res.status(201).json({ success: true, data: created });
  } catch (err) {
    console.error('[Create Study Block Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to add study block.' });
  }
});

router.delete('/timetable/:id', (req, res) => {
  try {
    const db = getDb();
    const result = db
      .prepare('DELETE FROM timetable_entries WHERE id = ? AND user_id = ? AND is_personal = 1')
      .run(req.params.id, req.user.id);
    if (result.changes === 0) {
      return res.status(404).json({ success: false, error: 'Personal study slot not found or cannot be deleted.' });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error('[Delete Study Block Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to delete study block.' });
  }
});

// Announcements
router.get('/announcements', (req, res) => {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT a.*, CASE WHEN r.announcement_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
         FROM announcements a
         LEFT JOIN announcement_reads r ON r.announcement_id = a.id AND r.user_id = ?
         ORDER BY a.is_pinned DESC, a.created_at DESC`
      )
      .all(req.user.id);
    return res.json({ success: true, data: rows });
  } catch (err) {
    console.error('[Announcements Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to load announcements.' });
  }
});

router.post('/announcements/:id/read', (req, res) => {
  try {
    const db = getDb();
    const ann = db.prepare('SELECT id FROM announcements WHERE id = ?').get(req.params.id);
    if (!ann) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    db.prepare(
      'INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_at) VALUES (?, ?, ?)'
    ).run(req.user.id, ann.id, new Date().toISOString());
    return res.json({ success: true });
  } catch (err) {
    console.error('[Mark Announcement Read Error]', err);
    return res.status(500).json({ success: false, error: 'Failed to mark as read.' });
  }
});

module.exports = router;
