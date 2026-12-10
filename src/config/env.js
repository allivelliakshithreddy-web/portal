const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
require('dotenv').config();

const ROOT_DIR = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const UPLOAD_DIR = path.resolve(ROOT_DIR, process.env.UPLOAD_DIR || './uploads');
const DB_PATH = path.resolve(ROOT_DIR, process.env.DB_PATH || './data/study_portal.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(path.join(UPLOAD_DIR, 'seeded'), { recursive: true });
fs.mkdirSync(path.join(UPLOAD_DIR, 'materials'), { recursive: true });
fs.mkdirSync(path.join(UPLOAD_DIR, 'submissions'), { recursive: true });

function resolveJwtSecret() {
  const envSecret = (process.env.JWT_SECRET || '').trim();
  if (
    envSecret &&
    envSecret.length >= 32 &&
    envSecret !== 'replace-with-a-strong-64-char-random-secret-before-production'
  ) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('FATAL: JWT_SECRET must be set to a strong >=32 char secret in production.');
  }
  const secretFile = path.join(DATA_DIR, '.jwt_secret');
  if (fs.existsSync(secretFile)) {
    const stored = fs.readFileSync(secretFile, 'utf8').trim();
    if (stored.length >= 32) return stored;
  }
  const generated = crypto.randomBytes(64).toString('hex');
  fs.writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  UPLOAD_DIR,
  DB_PATH,
  PORT: Number(process.env.PORT) || 3000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  JWT_SECRET: resolveJwtSecret(),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',
  MAX_UPLOAD_BYTES: (Number(process.env.MAX_UPLOAD_MB) || 20) * 1024 * 1024,
};
