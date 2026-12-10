const { DatabaseSync } = require('node:sqlite');
const { DB_PATH } = require('../config/env');

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  return dbInstance;
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      registration_no TEXT UNIQUE,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student', 'admin')) DEFAULT 'student',
      program TEXT DEFAULT 'B.Tech (Hons.) AI & Agentic AI Engineering',
      department TEXT DEFAULT 'Computer Science Engineering',
      semester INTEGER NOT NULL DEFAULT 4,
      section TEXT DEFAULT 'B.TECH(HONS.)AIAGAI-2A',
      phone TEXT,
      avatar_url TEXT,
      bio TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      semester INTEGER NOT NULL DEFAULT 4,
      term_name TEXT DEFAULT 'Sophomore-Term2',
      credits INTEGER NOT NULL DEFAULT 4,
      subject_type TEXT DEFAULT 'THEORY',
      layer TEXT DEFAULT 'Core Education',
      faculty_name TEXT,
      description TEXT,
      syllabus_summary TEXT,
      color TEXT DEFAULT '#2563eb',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS study_materials (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL,
      uploaded_by TEXT,
      title TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL CHECK (
        category IN ('pdf_note', 'question_paper', 'important_question', 'video_lecture', 'reference_resource')
      ),
      semester INTEGER NOT NULL DEFAULT 4,
      unit_topic TEXT,
      exam_year TEXT,
      difficulty TEXT DEFAULT 'Medium',
      file_path TEXT,
      file_name TEXT,
      file_size INTEGER DEFAULT 0,
      mime_type TEXT,
      external_url TEXT,
      content_text TEXT,
      downloads_count INTEGER NOT NULL DEFAULT 0,
      is_approved INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      subject_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      assignment_type TEXT NOT NULL DEFAULT 'ASSIGNMENT',
      due_date TEXT,
      max_marks INTEGER NOT NULL DEFAULT 20,
      practice_questions_json TEXT,
      attachment_path TEXT,
      attachment_name TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS assignment_submissions (
      id TEXT PRIMARY KEY,
      assignment_id TEXT NOT NULL,
      student_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'SUBMITTED', 'GRADED', 'COMPLETED')) DEFAULT 'SUBMITTED',
      submission_text TEXT,
      file_path TEXT,
      file_name TEXT,
      marks_obtained REAL,
      feedback TEXT,
      quiz_answers_json TEXT,
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (assignment_id, student_id),
      FOREIGN KEY (assignment_id) REFERENCES assignments(id) ON DELETE CASCADE,
      FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS timetable_entries (
      id TEXT PRIMARY KEY,
      subject_id TEXT,
      subject_code TEXT,
      subject_name TEXT NOT NULL,
      faculty_name TEXT,
      day_of_week TEXT NOT NULL CHECK (
        day_of_week IN ('MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY')
      ),
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      room TEXT,
      session_type TEXT DEFAULT 'THEORY',
      semester INTEGER NOT NULL DEFAULT 4,
      is_personal INTEGER NOT NULL DEFAULT 0,
      user_id TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      material_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (user_id, material_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_progress (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      material_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 1,
      completed_at TEXT NOT NULL,
      UNIQUE (user_id, material_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES study_materials(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('NORMAL', 'IMPORTANT', 'URGENT')) DEFAULT 'NORMAL',
      target_semester INTEGER,
      sender_name TEXT DEFAULT 'Portal Administrator',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS announcement_reads (
      user_id TEXT NOT NULL,
      announcement_id TEXT NOT NULL,
      read_at TEXT NOT NULL,
      PRIMARY KEY (user_id, announcement_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (announcement_id) REFERENCES announcements(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      user_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      details TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_materials_subject ON study_materials(subject_id);
    CREATE INDEX IF NOT EXISTS idx_materials_category ON study_materials(category);
    CREATE INDEX IF NOT EXISTS idx_materials_semester ON study_materials(semester);
    CREATE INDEX IF NOT EXISTS idx_assignments_subject ON assignments(subject_id);
    CREATE INDEX IF NOT EXISTS idx_timetable_day ON timetable_entries(day_of_week);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
  `);
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

module.exports = { getDb, closeDb };
