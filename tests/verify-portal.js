const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');

// Configure isolated test environment BEFORE importing app modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sidus-portal-test-'));
process.env.NODE_ENV = 'test';
process.env.DB_PATH = path.join(tmpDir, 'test.db');
process.env.UPLOAD_DIR = path.join(tmpDir, 'uploads');
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');

const { startServer } = require('../server');
const { getDb, closeDb } = require('../src/db/database');

async function run() {
  const server = await startServer(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let studentCookie = '';
  let adminCookie = '';
  const testAdminEmail = `owner-${Date.now()}@test.edu`;
  const testAdminPass = 'OwnerStrongPass!2026';
  const testStudentEmail = `student-${Date.now()}@test.edu`;
  const testStudentPass = 'StudentPass!2026';

  try {
    console.log('1. Testing public pages & unauthenticated redirects...');
    const homeRes = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(homeRes.status, 302);
    assert.equal(homeRes.headers.get('location'), '/login');

    const unauthAdminPage = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
    assert.equal(unauthAdminPage.status, 302);
    assert.equal(unauthAdminPage.headers.get('location'), '/admin/login');

    const unauthAdminApi = await fetch(`${baseUrl}/api/admin/overview`);
    assert.equal(unauthAdminApi.status, 401);

    console.log('2. Testing privilege escalation block on registration...');
    const escalateReg = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Malicious User',
        email: 'evil@test.edu',
        password: testStudentPass,
        role: 'admin',
      }),
    });
    assert.equal(escalateReg.status, 403);

    console.log('3. Testing student registration & login...');
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Test Student',
        registrationNo: '252U1R9999',
        email: testStudentEmail,
        password: testStudentPass,
        semester: 4,
      }),
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.user.role, 'student');

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: testStudentEmail, password: testStudentPass }),
    });
    assert.equal(loginRes.status, 200);
    studentCookie = loginRes.headers.get('set-cookie').split(';')[0];

    console.log('4. Testing student dashboard, subjects, timetable & practice quiz...');
    const stuPage = await fetch(`${baseUrl}/dashboard`, { headers: { Cookie: studentCookie } });
    assert.equal(stuPage.status, 200);

    const dashRes = await fetch(`${baseUrl}/api/student/dashboard`, { headers: { Cookie: studentCookie } });
    assert.equal(dashRes.status, 200);
    const dashJson = await dashRes.json();
    assert.ok(dashJson.data.stats.totalSubjects >= 10, 'Expected imported subjects');
    assert.ok(dashJson.data.stats.totalMaterials >= 10, 'Expected seeded study materials');

    const subjectsRes = await fetch(`${baseUrl}/api/student/subjects`, { headers: { Cookie: studentCookie } });
    const subjectsJson = await subjectsRes.json();
    const firstSubject = subjectsJson.data[0];

    const assignRes = await fetch(`${baseUrl}/api/student/assignments`, { headers: { Cookie: studentCookie } });
    const assignJson = await assignRes.json();
    const quiz = assignJson.data.find((a) => Array.isArray(a.practice_questions));
    assert.ok(quiz, 'Expected seeded practice quiz');

    const submitQuizRes = await fetch(`${baseUrl}/api/student/assignments/${quiz.id}/submit`, {
      method: 'POST',
      headers: { Cookie: studentCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: quiz.practice_questions.map((q) => q.correctIndex) }),
    });
    assert.equal(submitQuizRes.status, 200);
    const submitQuizJson = await submitQuizRes.json();
    assert.equal(submitQuizJson.data.status, 'GRADED');
    assert.equal(submitQuizJson.data.marks_obtained, quiz.max_marks);

    console.log('5. Testing student PDF note upload & download...');
    const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
    const stuUploadForm = new FormData();
    stuUploadForm.append('subjectId', firstSubject.id);
    stuUploadForm.append('title', 'Student Shared Unit 1 PDF');
    stuUploadForm.append('file', new Blob([samplePdf], { type: 'application/pdf' }), 'unit1-notes.pdf');

    const stuUpRes = await fetch(`${baseUrl}/api/student/materials/upload`, {
      method: 'POST',
      headers: { Cookie: studentCookie },
      body: stuUploadForm,
    });
    assert.equal(stuUpRes.status, 201);
    const stuUpJson = await stuUpRes.json();

    const dlRes = await fetch(`${baseUrl}/api/student/materials/${stuUpJson.data.id}/download`, {
      headers: { Cookie: studentCookie },
    });
    assert.equal(dlRes.status, 200);
    const dlBuf = Buffer.from(await dlRes.arrayBuffer());
    assert.ok(dlBuf.toString('utf8').startsWith('%PDF-1.4'));

    console.log('6. Testing student access restrictions & unauthorized admin attempts...');
    const stuToAdminPage = await fetch(`${baseUrl}/admin`, {
      headers: { Cookie: studentCookie },
      redirect: 'manual',
    });
    assert.equal(stuToAdminPage.status, 302);
    assert.ok(stuToAdminPage.headers.get('location').includes('/dashboard'));

    const stuToAdminApi = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Cookie: studentCookie },
    });
    assert.equal(stuToAdminApi.status, 403);

    const stuToAdminCreateSubj = await fetch(`${baseUrl}/api/admin/subjects`, {
      method: 'POST',
      headers: { Cookie: studentCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'HACK101', name: 'Unauthorized' }),
    });
    assert.equal(stuToAdminCreateSubj.status, 403);

    const stuAdminLogin = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testStudentEmail, password: testStudentPass }),
    });
    assert.equal(stuAdminLogin.status, 403);

    const stuEscalateProfile = await fetch(`${baseUrl}/api/auth/me`, {
      method: 'PATCH',
      headers: { Cookie: studentCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(stuEscalateProfile.status, 403);

    console.log('7. Provisioning owner admin & testing Admin login + dashboard...');
    const db = getDb();
    const now = new Date().toISOString();
    const adminHash = await bcrypt.hash(testAdminPass, 10);
    db.prepare(`
      INSERT INTO users (id, registration_no, email, password_hash, full_name, role, is_active, created_at, updated_at)
      VALUES (?, 'ADMIN-TEST', ?, ?, 'Owner Admin', 'admin', 1, ?, ?)
    `).run(uuidv4(), testAdminEmail, adminHash, now, now);

    // Admin must NOT log in on student login
    const adminOnStuLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: testAdminEmail, password: testAdminPass }),
    });
    assert.equal(adminOnStuLogin.status, 403);

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: testAdminEmail, password: testAdminPass }),
    });
    assert.equal(adminLoginRes.status, 200);
    adminCookie = adminLoginRes.headers.get('set-cookie').split(';')[0];

    const adminPage = await fetch(`${baseUrl}/admin`, { headers: { Cookie: adminCookie } });
    assert.equal(adminPage.status, 200);

    const adminOvRes = await fetch(`${baseUrl}/api/admin/overview`, { headers: { Cookie: adminCookie } });
    assert.equal(adminOvRes.status, 200);

    console.log('8. Testing Admin subject CRUD (Add, Edit, Delete)...');
    const createSubjRes = await fetch(`${baseUrl}/api/admin/subjects`, {
      method: 'POST',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'AI401', name: 'Agentic Systems Architecture', semester: 5, credits: 4 }),
    });
    assert.equal(createSubjRes.status, 201);
    const createdSubj = (await createSubjRes.json()).data;

    const editSubjRes = await fetch(`${baseUrl}/api/admin/subjects/${createdSubj.id}`, {
      method: 'PUT',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Agentic AI Systems Architecture (Updated)' }),
    });
    assert.equal(editSubjRes.status, 200);
    assert.equal((await editSubjRes.json()).data.name, 'Agentic AI Systems Architecture (Updated)');

    const delSubjRes = await fetch(`${baseUrl}/api/admin/subjects/${createdSubj.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    });
    assert.equal(delSubjRes.status, 200);

    console.log('9. Testing Admin blocking & reactivating student account...');
    const studentsRes = await fetch(`${baseUrl}/api/admin/students`, { headers: { Cookie: adminCookie } });
    const stuRecord = (await studentsRes.json()).data.find((s) => s.email === testStudentEmail);
    assert.ok(stuRecord);

    const blockRes = await fetch(`${baseUrl}/api/admin/students/${stuRecord.id}/status`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: false }),
    });
    assert.equal(blockRes.status, 200);

    // Existing student cookie must immediately be rejected
    const blockedAccess = await fetch(`${baseUrl}/api/student/dashboard`, { headers: { Cookie: studentCookie } });
    assert.equal(blockedAccess.status, 401);

    // Blocked student login must fail with 403
    const blockedLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: testStudentEmail, password: testStudentPass }),
    });
    assert.equal(blockedLogin.status, 403);

    // Reactivate student
    const reactivateRes = await fetch(`${baseUrl}/api/admin/students/${stuRecord.id}/status`, {
      method: 'PATCH',
      headers: { Cookie: adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: true }),
    });
    assert.equal(reactivateRes.status, 200);

    console.log('\nALL PORTAL & SECURITY VERIFICATION TESTS PASSED!');
  } finally {
    server.close();
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
