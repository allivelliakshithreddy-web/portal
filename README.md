# Aurora Sidus Study Portal & Private Admin Console

A full-stack educational Study Portal built on top of the existing Aurora University (`www.sidus.net` & `server.sidus.net`) ERP snapshot. All original snapshot files (`www.sidus.net/`, `server.sidus.net/`, `au-erp-production-storage.s3.ap-south-1.amazonaws.com/`, `_DataURI/`) are preserved intact and also served read-only at `/legacy-snapshot`.

## Key Features

### 1. Student Study Portal (`/login`, `/register`, `/dashboard`)
- **Authentication**: Student registration & login using `bcryptjs` password hashing and HTTP-only signed JWT cookies.
- **Personalized Dashboard**: Study progress metrics, today's class timetable, subject-wise progress bars, recent resources, and unread notices.
- **Subjects & Library**: Imported real subjects, syllabus summaries, search & filters by semester, subject, and resource category.
- **PDF Notes & Previous Question Papers**: Upload PDF notes, preview PDFs inline in a modal viewer, and download materials securely.
- **Important Questions & Video Lectures**: Exam-focused Q&A notes and embedded YouTube video lecture viewer.
- **Assignments & Practice Quizzes**: Submit assignment notes/files or take auto-graded interactive MCQ practice quizzes with explanations.
- **Study Timetable**: Weekly schedule combining imported university classes with student-managed personal study blocks.
- **Bookmarks, Progress Tracking & Announcements**: Star resources, mark materials completed, and track read/unread notices.
- **Light & Dark Mode + Mobile Responsive UI**: Clean sidebar drawer and adaptive layout across desktop, tablet, and mobile.

### 2. Private Owner Admin Portal (`/admin/login`, `/admin`)
- **Strict Role-Based Security**:
  - Dedicated `/admin/login` page with **no public admin registration**.
  - No hardcoded admin passwords or credentials in frontend or backend source code.
  - Every `/admin/*` HTML route and `/api/admin/*` API endpoint enforces `requireAuth` + `requireAdmin` against the live SQLite database (`users.role === 'admin'` and `is_active === 1`).
  - Students attempting to access `/admin` via URL or API are immediately blocked/redirected.
- **Admin Controls**:
  - Overview analytics (student counts, downloads, material breakdown, live activity feed).
  - Full CRUD for Subjects across semesters.
  - Upload & delete PDF notes, previous question papers, important questions, video lecture links, and learning resources.
  - Create assignments, view student submissions, and publish grades/feedback.
  - Manage student accounts (search, view progress, block/deactivate, or reactivate accounts).
  - Publish pinned/priority announcements, manage global timetable slots, and inspect portal activity logs.

## Running Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment**:
   Copy `.env.example` to `.env` and set a strong `JWT_SECRET`:
   ```bash
   copy .env.example .env
   ```
   *(If `JWT_SECRET` is omitted in development, a random secret is generated and stored locally in `data/.jwt_secret`.)*

3. **Create your first Private Owner Admin account securely**:
   Run the interactive setup script (credentials are hashed with bcrypt and stored in SQLite—never exposed in code):
   ```bash
   npm run setup-admin
   ```
   Or provide `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and run `npm run setup-admin` (or start the server).

4. **Start the server**:
   ```bash
   npm start
   ```
   - **Student Portal**: `http://localhost:3000/login`
   - **Private Admin Login**: `http://localhost:3000/admin/login`
   - **Legacy Snapshot (read-only)**: `http://localhost:3000/legacy-snapshot/dashboard.html`

5. **Run automated security & functional tests**:
   ```bash
   npm test
   ```
