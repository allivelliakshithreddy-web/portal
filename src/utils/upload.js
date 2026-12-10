const fs = require('fs');
const path = require('path');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const { UPLOAD_DIR, MAX_UPLOAD_BYTES } = require('../config/env');

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.zip',
]);

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'image/png',
  'image/jpeg',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
]);

function sanitizeFilename(name) {
  return path.basename(String(name || 'file')).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
}

function createUploader(subFolder, { pdfOnly = false } = {}) {
  const targetDir = path.join(UPLOAD_DIR, subFolder);
  fs.mkdirSync(targetDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, targetDir),
    filename: (_req, file, cb) => {
      const safe = sanitizeFilename(file.originalname);
      cb(null, `${uuidv4()}-${safe}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: MAX_UPLOAD_BYTES },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      if (pdfOnly) {
        if (ext !== '.pdf' || (file.mimetype !== 'application/pdf' && file.mimetype !== 'application/octet-stream')) {
          return cb(new Error('Only PDF (.pdf) files are allowed for notes and question papers.'));
        }
        return cb(null, true);
      }
      if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
        return cb(new Error('Unsupported file type. Allowed: PDF, DOC/DOCX, PPT/PPTX, TXT, PNG/JPG, ZIP.'));
      }
      return cb(null, true);
    },
  });
}

function resolveSafeUploadPath(relPath) {
  if (!relPath) return null;
  const resolved = path.resolve(UPLOAD_DIR, relPath);
  if (!resolved.startsWith(path.resolve(UPLOAD_DIR) + path.sep)) {
    return null;
  }
  return resolved;
}

module.exports = {
  createUploader,
  resolveSafeUploadPath,
  sanitizeFilename,
};
