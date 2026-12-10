#!/usr/bin/env node
/**
 * Secure CLI tool to create or reset the Private Owner Admin account.
 * Never stores any hardcoded credentials in source code.
 *
 * Usage:
 *   npm run setup-admin
 *   or with env vars: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run setup-admin
 */
const readline = require('readline');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();
const { getDb, closeDb } = require('../src/db/database');

function ask(rl, promptText) {
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => resolve(answer.trim()));
  });
}

function askHidden(promptText) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(promptText);
    if (!stdin.isTTY) {
      let data = '';
      stdin.setEncoding('utf8');
      stdin.on('data', (chunk) => (data += chunk));
      stdin.on('end', () => resolve(data.trim()));
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let password = '';
    const onData = (ch) => {
      if (ch === '\n' || ch === '\r' || ch === '\u0004') {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener('data', onData);
        stdout.write('\n');
        resolve(password);
      } else if (ch === '\u0003') {
        process.exit(1);
      } else if (ch === '\u007f' || ch === '\b') {
        if (password.length > 0) {
          password = password.slice(0, -1);
          stdout.write('\b \b');
        }
      } else {
        password += ch;
        stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const db = getDb();
  let email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  let name = (process.env.ADMIN_NAME || '').trim();
  let password = process.env.ADMIN_PASSWORD || '';

  if (!email || !password) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (!name) name = (await ask(rl, 'Admin Full Name [Portal Owner]: ')) || 'Portal Owner';
    if (!email) email = (await ask(rl, 'Admin Email: ')).toLowerCase();
    rl.close();
    if (!password) {
      password = await askHidden('Admin Password (min 8 chars): ');
    }
  } else {
    if (!name) name = 'Portal Owner';
  }

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('Error: Valid email address is required.');
    closeDb();
    process.exit(1);
  }
  if (!password || password.length < 8) {
    console.error('Error: Password must be at least 8 characters long.');
    closeDb();
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);
  const now = new Date().toISOString();

  const existing = db.prepare('SELECT id, role FROM users WHERE email = ?').get(email);
  if (existing) {
    db.prepare(`
      UPDATE users
      SET full_name = ?, password_hash = ?, role = 'admin', is_active = 1, updated_at = ?
      WHERE id = ?
    `).run(name, hash, now, existing.id);
    console.log(`Updated existing admin account for ${email}.`);
  } else {
    db.prepare(`
      INSERT INTO users (
        id, registration_no, email, password_hash, full_name, role,
        program, department, semester, section, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'admin', 'Portal Administration', 'Administration', 0, 'OWNER', 1, ?, ?)
    `).run(uuidv4(), `ADMIN-${Date.now()}`, email, hash, name, now, now);
    console.log(`Created new private owner admin account for ${email}.`);
  }

  closeDb();
}

main().catch((err) => {
  console.error('Setup failed:', err);
  process.exit(1);
});
