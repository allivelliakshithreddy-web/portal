const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { ROOT_DIR, UPLOAD_DIR } = require('../config/env');
const { getDb } = require('./database');
const { createSimplePdf } = require('../utils/pdfGenerator');

function readSnapshotJson(relPath) {
  const fullPath = path.join(ROOT_DIR, relPath);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const raw = fs.readFileSync(fullPath, 'utf8').replace(/\r?\n/g, ' ');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function copyLegacyAssets() {
  const assetsDir = path.join(ROOT_DIR, 'public', 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const mappings = [
    ['www.sidus.net/image.png', 'public/assets/aurora-logo.png'],
    ['www.sidus.net/parent-logo1.png', 'public/assets/aurora-banner.png'],
    ['www.sidus.net/favicon.ico', 'public/assets/favicon.ico'],
    [
      'au-erp-production-storage.s3.ap-south-1.amazonaws.com/252U1R4003/profileImage.jpg',
      'public/assets/student-photo.jpg',
    ],
  ];

  for (const [srcRel, dstRel] of mappings) {
    const src = path.join(ROOT_DIR, srcRel);
    const dst = path.join(ROOT_DIR, dstRel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.copyFileSync(src, dst);
    }
  }
}

const SUBJECT_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#0d9488',
  '#db2777',
  '#ea580c',
  '#059669',
  '#4f46e5',
  '#0284c7',
  '#9333ea',
  '#16a34a',
  '#d97706',
];

const SYLLABUS_MAP = {
  CS209: 'AVL Trees, Red-Black Trees, B-Trees, Tries, Segment Trees, Graph Algorithms, Shortest Paths & Dynamic Programming.',
  DS201: 'NumPy, Pandas DataFrames, Exploratory Data Analysis, Feature Engineering, Data Cleaning & Statistical Visualization.',
  MA113: 'Vector Spaces, Subspaces, Linear Independence, Eigenvalues & Eigenvectors, Orthogonality, SVD & Matrix Decompositions.',
  CS210: 'Node.js Runtime, Express REST APIs, Middleware, SQLite & Relational Schema Design, Parameterized Queries & JWT Security.',
  RE102: 'Research Integrity, Plagiarism Prevention, Citation Standards, Open Access Publishing, Peer Review & Ethical AI Usage.',
  APT: 'Number Systems, Permutations & Combinations, Probability, Time-Speed-Distance, Ratios & Logical Reasoning.',
  FL201: 'French A2 Grammar, Past & Future Tenses, Conversational Dialogues, Reading Comprehension & Cultural Context.',
  'EC201.': 'B2 Academic Writing, Listening Comprehension, Formal Presentations, Critical Reading & Professional Vocabulary.',
  CS207: 'Linked Lists, Stacks, Queues, Binary Search Trees, Heaps & Sorting Algorithms in C++.',
  DS204: 'Normalization, Indexing, Query Optimization, Transactions, Concurrency Control & NoSQL Storage Models.',
  AI201: 'Search Strategies, Heuristics, Constraint Satisfaction, Propositional Logic, Planning & Probabilistic Reasoning.',
};

async function bootstrapAdminFromEnv(db) {
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  const adminName = (process.env.ADMIN_NAME || 'Portal Administrator').trim();

  if (!adminEmail || !adminPassword) return;
  if (adminPassword.length < 8) {
    console.warn('[Seed] ADMIN_PASSWORD in .env is shorter than 8 characters; skipping env bootstrap.');
    return;
  }

  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").get();
  if (existingAdmin) return;

  const now = new Date().toISOString();
  const hash = await bcrypt.hash(adminPassword, 12);
  db.prepare(`
    INSERT INTO users (
      id, registration_no, email, password_hash, full_name, role,
      program, department, semester, section, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, 1, ?, ?)
  `).run(
    uuidv4(),
    'ADMIN-OWNER',
    adminEmail,
    hash,
    adminName,
    'Portal Administration',
    'Administration',
    0,
    'OWNER',
    now,
    now
  );
  console.log(`[Seed] Bootstrapped private owner admin account (${adminEmail}) from environment variables.`);
}

async function seedDatabase() {
  copyLegacyAssets();
  const db = getDb();
  await bootstrapAdminFromEnv(db);

  const subjectCount = db.prepare('SELECT COUNT(*) AS cnt FROM subjects').get().cnt;
  if (subjectCount > 0) {
    return;
  }

  const now = new Date().toISOString();

  // 1. Import Subjects from existing Sidus snapshot (Term 2 + Term 1)
  const term2Json = readSnapshotJson('server.sidus.net/api/v1/student-portal/me/subjects.html');
  const term1Json = readSnapshotJson('server.sidus.net/api/v1/student-portal/me/subjects-ebbc3d3d030ea.html');

  const importedSubjects = [];
  const seenSubjectIds = new Set();

  const processSubjectList = (items, semesterNum) => {
    if (!Array.isArray(items)) return;
    for (const s of items) {
      const id = s.subjectId || s.courseOfferingId || uuidv4();
      if (seenSubjectIds.has(id)) continue;
      seenSubjectIds.add(id);
      const idx = importedSubjects.length;
      importedSubjects.push({
        id,
        code: (s.code || 'SUBJ').trim(),
        name: (s.name || 'Untitled Subject').replace(/\s+/g, ' ').trim(),
        semester: semesterNum,
        term_name: s.termName || (semesterNum === 4 ? 'Sophomore-Term2' : 'Sophomore-Term1'),
        credits: Number(s.credits ?? 4),
        subject_type: s.type || 'THEORY',
        layer: s.layer || 'Core Education',
        faculty_name: s.faculty ? String(s.faculty).replace(/\s+/g, ' ').trim() : 'Department Faculty',
        description: `${s.layer || 'Core Education'} course (${s.type || 'THEORY'})`,
        syllabus_summary:
          SYLLABUS_MAP[(s.code || '').trim()] ||
          `Core concepts, lab exercises, and exam preparation modules for ${s.name}.`,
        color: SUBJECT_COLORS[idx % SUBJECT_COLORS.length],
      });
    }
  };

  processSubjectList(term2Json?.data, 4);
  processSubjectList(term1Json?.data, 3);

  // Fallback default subjects when personal ERP snapshot directory is not present (e.g. fresh GitHub clone)
  if (importedSubjects.length === 0) {
    processSubjectList(
      [
        { code: 'CS209', name: 'Advanced Data Structures', credits: 4, type: 'THEORY_PROJECT_LAB', layer: 'Core Education', faculty: 'CS Faculty' },
        { code: 'DS201', name: 'Foundations of Data Science', credits: 4, type: 'THEORY_PROJECT_LAB', layer: 'Core Education', faculty: 'Data Science Faculty' },
        { code: 'MA113', name: 'Linear Algebra Essentials', credits: 4, type: 'THEORY_PROJECT', layer: 'Core Education', faculty: 'Mathematics Faculty' },
        { code: 'CS210', name: 'Backend Development Fundamentals', credits: 4, type: 'THEORY_PROJECT_LAB', layer: 'Core Education', faculty: 'Engineering Faculty' },
        { code: 'RE102', name: 'Research and Publication Ethics', credits: 2, type: 'THEORY', layer: 'Research Education', faculty: 'Research Faculty' },
      ],
      4
    );
    processSubjectList(
      [{ code: 'AI201', name: 'Fundamentals of Artificial Intelligence', credits: 4, type: 'THEORY_PROJECT_LAB', layer: 'Core Education', faculty: 'AI Faculty' }],
      3
    );
  }

  const insertSubject = db.prepare(`
    INSERT INTO subjects (
      id, code, name, semester, term_name, credits, subject_type, layer,
      faculty_name, description, syllabus_summary, color, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const subj of importedSubjects) {
    insertSubject.run(
      subj.id,
      subj.code,
      subj.name,
      subj.semester,
      subj.term_name,
      subj.credits,
      subj.subject_type,
      subj.layer,
      subj.faculty_name,
      subj.description,
      subj.syllabus_summary,
      subj.color,
      now,
      now
    );
  }

  // Build lookup by code
  const subjectByCode = new Map(importedSubjects.map((s) => [s.code, s]));

  // 2. Import Weekly Timetable from server.sidus.net/api/v1/timetable/entries/mine.html
  const timetableJson = readSnapshotJson('server.sidus.net/api/v1/timetable/entries/mine.html');
  if (Array.isArray(timetableJson?.data)) {
    const insertSlot = db.prepare(`
      INSERT INTO timetable_entries (
        id, subject_id, subject_code, subject_name, faculty_name,
        day_of_week, start_time, end_time, room, session_type, semester, is_personal, user_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)
    `);

    for (const entry of timetableJson.data) {
      const code = (entry.subjectCode || '').trim();
      const matchedSubject = subjectByCode.get(code);
      insertSlot.run(
        entry.id || uuidv4(),
        matchedSubject ? matchedSubject.id : null,
        code,
        String(entry.subjectName || '').replace(/\s+/g, ' ').trim(),
        String(entry.facultyName || 'Faculty').replace(/\s+/g, ' ').trim(),
        entry.day || 'MONDAY',
        String(entry.startTime || '09:20 AM').replace(/\s+/g, ' ').trim(),
        String(entry.endTime || '10:10 AM').replace(/\s+/g, ' ').trim(),
        entry.room || '310',
        entry.sessionType || 'THEORY',
        4,
        now
      );
    }
  }

  // 3. Seed PDF Notes, Previous Question Papers, Important Questions, Video Lectures, and References
  const insertMaterial = db.prepare(`
    INSERT INTO study_materials (
      id, subject_id, uploaded_by, title, description, category, semester,
      unit_topic, exam_year, difficulty, file_path, file_name, file_size,
      mime_type, external_url, content_text, downloads_count, is_approved, created_at, updated_at
    ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);

  const coreSeeds = [
    {
      code: 'CS209',
      notesTitle: 'Unit 1 & 2: Balanced Search Trees (AVL & Red-Black Trees)',
      notesBody:
        '1. AVL Trees\n- Height-balanced binary search tree where balance factor BF(node) = height(left) - height(right) is in {-1, 0, +1}.\n- Rotations: LL (Right Rotate), RR (Left Rotate), LR (Left-Right), RL (Right-Left).\n- Time Complexity: O(log n) search, insert, and delete.\n\n2. Red-Black Trees\n- Every node is red or black; root is always black.\n- Red nodes cannot have red children (no two consecutive reds).\n- Every path from a node to its descendant NULL leaves contains the same number of black nodes.\n\n3. B-Trees & Tries\n- B-Trees minimize disk I/O with high branching factor m.\n- Tries store strings character-by-character enabling O(L) prefix lookup.',
      pyqTitle: 'CS209 End-Semester Question Paper (2025)',
      pyqBody:
        'AURORA UNIVERSITY - B.Tech (Hons.) AI & Agentic AI\nCourse: CS209 Advanced Data Structures | Max Marks: 70 | Time: 3 Hours\n\nPART A (5 x 4 = 20 Marks)\n1. Define balance factor in AVL trees and illustrate RR rotation.\n2. Compare B-Trees and B+ Trees for database indexing.\n3. Construct a Trie for keys: [agent, ai, algo, align, data].\n4. State the time complexity of Dijkstra algorithm using min-heap.\n5. Differentiate between BFS and DFS traversal applications.\n\nPART B (5 x 10 = 50 Marks)\n6. Insert [30, 20, 40, 10, 25, 35, 50, 5] into an empty AVL tree showing every rotation.\n7. Explain Red-Black tree insertion fix-up cases with clear diagrams.\n8. Solve the All-Pairs Shortest Path problem using Floyd-Warshall algorithm.',
      examYear: '2025',
      impTitle: 'CS209 Top 10 High-Weightage Exam Questions',
      impQuestions:
        'Q1. Explain AVL tree rotations (LL, RR, LR, RL) with step-by-step insertion trace.\nQ2. Prove that the height of a Red-Black tree with n internal nodes is at most 2 log2(n+1).\nQ3. Write Kruskal and Prim algorithms for Minimum Spanning Tree and compare their complexities.\nQ4. Design a Segment Tree supporting range sum queries and point updates in O(log n).\nQ5. Explain Knuth-Morris-Pratt (KMP) string matching prefix table construction.',
      videoTitle: 'Balanced Trees, Heaps & Graph Algorithms Masterclass',
      videoUrl: 'https://www.youtube.com/watch?v=8hly31xKli0',
    },
    {
      code: 'DS201',
      notesTitle: 'Module 1 & 2: NumPy Vectorization & Pandas Data Wrangling',
      notesBody:
        '1. NumPy Fundamentals\n- ndarray creation: np.array, np.zeros, np.arange, np.linspace.\n- Vectorized operations avoid Python loops using contiguous C-level buffers.\n- Broadcasting aligns arrays of compatible trailing dimensions.\n\n2. Pandas DataFrames\n- Selection: .loc[] (label-based) vs .iloc[] (integer position-based).\n- Handling Missing Values: df.isna(), df.dropna(), df.fillna(strategy).\n- GroupBy & Aggregation: split-apply-combine pattern with .groupby().agg().',
      pyqTitle: 'DS201 Mid-Term & End-Sem Question Paper (2025)',
      pyqBody:
        'AURORA UNIVERSITY - Foundations of Data Science (DS201)\nMax Marks: 70 | Time: 3 Hours\n\n1. Explain broadcasting rules in NumPy with two concrete shape examples.\n2. Compare .loc and .iloc indexing in Pandas with code snippets.\n3. Given a dataset with missing age and salary columns, write Pandas code to impute median age grouped by department.\n4. Explain outlier detection using IQR and Z-score methods.\n5. Describe the role of correlation heatmaps and boxplots during EDA.',
      examYear: '2025',
      impTitle: 'DS201 Important Questions & Python Snippets',
      impQuestions:
        'Q1. Differentiate between Series and DataFrame in Pandas.\nQ2. Explain vectorization vs iteration performance in NumPy.\nQ3. How do you detect and treat skewed distributions before modeling?\nQ4. Write Pandas code to merge two DataFrames on multiple keys and handle duplicates.',
      videoTitle: 'Complete Data Science with NumPy, Pandas & EDA',
      videoUrl: 'https://www.youtube.com/watch?v=vmEHCJofslg',
    },
    {
      code: 'MA113',
      notesTitle: 'Complete Guide: Vector Spaces, Eigenvalues & SVD',
      notesBody:
        '1. Vector Spaces & Subspaces\n- A vector space V over field F satisfies 8 axioms under vector addition and scalar multiplication.\n- Basis: linearly independent set that spans V. Dimension = cardinality of any basis.\n\n2. Eigenvalues and Eigenvectors\n- A v = lambda v where det(A - lambda I) = 0 is the characteristic equation.\n- Symmetric matrices have real eigenvalues and orthogonal eigenvectors.\n\n3. Singular Value Decomposition (SVD)\n- Any m x n matrix A = U Sigma V^T. Fundamental to PCA, recommendation systems, and dimensionality reduction.',
      pyqTitle: 'MA113 Linear Algebra Question Paper (2025)',
      pyqBody:
        'AURORA UNIVERSITY - Linear Algebra Essentials (MA113)\nMax Marks: 70 | Time: 3 Hours\n\n1. Verify whether W = {(x, y, z) | x + 2y - z = 0} is a subspace of R^3.\n2. Find a basis for the column space and null space of the given 3x4 matrix.\n3. Compute eigenvalues and eigenvectors of A = [[4, 1], [2, 3]].\n4. Apply Gram-Schmidt orthogonalization to v1=(1,1,0), v2=(1,0,1), v3=(0,1,1).\n5. Explain Singular Value Decomposition (SVD) and low-rank matrix approximation.',
      examYear: '2025',
      impTitle: 'MA113 Most Expected Theorems & Numerical Problems',
      impQuestions:
        'Q1. State and apply the Rank-Nullity Theorem.\nQ2. Diagonalize a 3x3 matrix and compute A^5 using P D^5 P^-1.\nQ3. Explain Least Squares projection onto a column space.\nQ4. Derive the steps of Gram-Schmidt Orthogonalization.',
      videoTitle: 'Essence of Linear Algebra - 3Blue1Brown Series',
      videoUrl: 'https://www.youtube.com/watch?v=fNk_zzaMoSs',
    },
    {
      code: 'CS210',
      notesTitle: 'Node.js, Express Architecture & Parameterized SQLite Security',
      notesBody:
        '1. Node.js & Express REST APIs\n- Event loop handles asynchronous non-blocking I/O.\n- Express routing: app.get/post/put/delete with modular express.Router().\n- Middleware pipeline: authentication, validation, rate limiting, and centralized error handling.\n\n2. Database Security & Relational Design\n- Primary Keys & Foreign Keys enforce referential integrity.\n- Parameterized queries (?) prevent SQL injection by separating SQL structure from user data.\n- Hash passwords with bcrypt and use HTTP-only signed JWT cookies.',
      pyqTitle: 'CS210 Backend Development Question Paper (2025)',
      pyqBody:
        'AURORA UNIVERSITY - Backend Development Fundamentals (CS210)\nMax Marks: 70 | Time: 3 Hours\n\n1. Explain the Node.js event loop phases and non-blocking I/O.\n2. Design a normalized SQLite schema for Users, Courses, and Enrollments with foreign keys.\n3. Why do parameterized queries prevent SQL injection? Illustrate with vulnerable vs safe code.\n4. Explain JWT authentication lifecycle and RBAC middleware design.\n5. Build an Express error-handling middleware returning consistent JSON status codes.',
      examYear: '2025',
      impTitle: 'CS210 Important Backend Architecture & Security Questions',
      impQuestions:
        'Q1. Compare session-based auth vs JWT authentication.\nQ2. Explain HTTP status codes: 200, 201, 400, 401, 403, 404, 409, 500.\nQ3. Write Express middleware for role-based access control (RBAC).\nQ4. Explain SQL JOIN types (INNER, LEFT) with practical schema examples.',
      videoTitle: 'Node.js & Express.js Full Backend Engineering Course',
      videoUrl: 'https://www.youtube.com/watch?v=Oe421EPjeBE',
    },
    {
      code: 'RE102',
      notesTitle: 'Research Ethics, Plagiarism & Publication Standards',
      notesBody:
        '1. Research Integrity\n- Fabrication, Falsification, and Plagiarism (FFP) constitute severe academic misconduct.\n- Always cite original ideas, datasets, figures, and codebases.\n\n2. Publication & Peer Review\n- COPE guidelines govern authorship, conflicts of interest, and predatory journal avoidance.\n- Reproducibility requires transparent methodology and data availability.',
      pyqTitle: 'RE102 Research & Publication Ethics Question Paper (2024)',
      pyqBody:
        'AURORA UNIVERSITY - Research and Publication Ethics (RE102)\n\n1. Define Fabrication, Falsification, and Plagiarism with examples.\n2. Explain the role of Institutional Ethics Committees.\n3. What are predatory journals and how do indexing databases (Scopus/WoS) prevent them?\n4. Discuss ethical guidelines for generative AI usage in academic manuscripts.',
      examYear: '2024',
      impTitle: 'RE102 Exam Key Questions',
      impQuestions:
        'Q1. Explain COPE authorship criteria.\nQ2. Differentiate between self-plagiarism and proper citation.\nQ3. What is h-index, i10-index, and Journal Impact Factor?',
      videoTitle: 'Research Methodology & Publication Ethics Lecture',
      videoUrl: 'https://www.youtube.com/watch?v=0Q6L3s6G9pQ',
    },
    {
      code: 'AI201',
      notesTitle: 'Search Algorithms, Heuristics & Probabilistic AI',
      notesBody:
        '1. Uninformed vs Informed Search\n- BFS, DFS, Uniform Cost Search vs Greedy Best-First and A* Search.\n- A* is optimal when heuristic h(n) is admissible (never overestimates) and consistent.\n\n2. Adversarial & Probabilistic Reasoning\n- Minimax with Alpha-Beta Pruning.\n- Bayesian Networks and conditional independence.',
      pyqTitle: 'AI201 Artificial Intelligence Question Paper (2025)',
      pyqBody:
        'AURORA UNIVERSITY - Fundamentals of Artificial Intelligence (AI201)\n\n1. Compare BFS, DFS, and A* search on completeness, optimality, time, and space.\n2. Prove that A* with an admissible heuristic finds an optimal solution.\n3. Trace Alpha-Beta pruning on a depth-3 game tree.\n4. Formulate the 8-Queens problem as a Constraint Satisfaction Problem.',
      examYear: '2025',
      impTitle: 'AI201 Important Questions',
      impQuestions:
        'Q1. Explain admissible vs consistent heuristics.\nQ2. Solve a Bayes Theorem inference problem.\nQ3. Compare Forward Chaining vs Backward Chaining in Knowledge-Based Agents.',
      videoTitle: 'Artificial Intelligence Search & A* Algorithm',
      videoUrl: 'https://www.youtube.com/watch?v=6TsL96NAZCo',
    },
  ];

  for (const seed of coreSeeds) {
    const subj = subjectByCode.get(seed.code);
    if (!subj) continue;

    // PDF Note
    const noteId = uuidv4();
    const noteFileName = `${seed.code}_Study_Notes.pdf`;
    const noteRelPath = `seeded/${noteId}-${noteFileName}`;
    const noteSize = createSimplePdf({
      title: `${seed.code} - ${subj.name}`,
      subtitle: seed.notesTitle,
      body: seed.notesBody,
      outputPath: path.join(UPLOAD_DIR, noteRelPath),
    });
    insertMaterial.run(
      noteId,
      subj.id,
      seed.notesTitle,
      `Comprehensive lecture notes and exam summary for ${subj.name}.`,
      'pdf_note',
      subj.semester,
      'Units 1-2',
      null,
      'Medium',
      noteRelPath,
      noteFileName,
      noteSize,
      'application/pdf',
      null,
      seed.notesBody,
      14,
      now,
      now
    );

    // Previous Question Paper PDF
    const pyqId = uuidv4();
    const pyqFileName = `${seed.code}_PYQ_${seed.examYear}.pdf`;
    const pyqRelPath = `seeded/${pyqId}-${pyqFileName}`;
    const pyqSize = createSimplePdf({
      title: `${seed.code} Previous Question Paper (${seed.examYear})`,
      subtitle: `${subj.name} | Aurora University`,
      body: seed.pyqBody,
      outputPath: path.join(UPLOAD_DIR, pyqRelPath),
    });
    insertMaterial.run(
      pyqId,
      subj.id,
      seed.pyqTitle,
      `Official previous year examination paper (${seed.examYear}) with full mark distribution.`,
      'question_paper',
      subj.semester,
      'Full Syllabus',
      seed.examYear,
      'Hard',
      pyqRelPath,
      pyqFileName,
      pyqSize,
      'application/pdf',
      null,
      seed.pyqBody,
      22,
      now,
      now
    );

    // Important Questions
    insertMaterial.run(
      uuidv4(),
      subj.id,
      seed.impTitle,
      'Curated high-frequency exam questions prioritized for mid-term and semester exams.',
      'important_question',
      subj.semester,
      'Exam Prep',
      seed.examYear,
      'High Priority',
      null,
      null,
      0,
      null,
      null,
      seed.impQuestions,
      9,
      now,
      now
    );

    // Video Lecture
    insertMaterial.run(
      uuidv4(),
      subj.id,
      seed.videoTitle,
      `Video lecture walkthrough covering core concepts for ${subj.code}.`,
      'video_lecture',
      subj.semester,
      'Video Series',
      null,
      'Medium',
      null,
      null,
      0,
      null,
      seed.videoUrl,
      null,
      18,
      now,
      now
    );
  }

  // 4. Seed Assignments & Practice Quizzes (referencing real assignments from assessments.html + interactive practice)
  const insertAssignment = db.prepare(`
    INSERT INTO assignments (
      id, subject_id, title, description, assignment_type, due_date,
      max_marks, practice_questions_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const assignmentSeeds = [
    {
      code: 'CS209',
      title: 'Lab Report 3: AVL Tree & Graph Traversal Implementation',
      description:
        'Implement AVL tree insertion with LL/RR/LR/RL rotations and BFS/DFS shortest-path traversals. Submit your report summary or GitHub/notes writeup.',
      type: 'ASSIGNMENT',
      dueDate: '2026-12-20T18:30:00.000Z',
      maxMarks: 20,
      questions: null,
    },
    {
      code: 'CS209',
      title: 'Practice Quiz: Trees, Graphs & Asymptotic Complexity',
      description: 'Interactive 4-question self-assessment on balanced trees and graph algorithms.',
      type: 'PRACTICE',
      dueDate: '2026-12-28T18:30:00.000Z',
      maxMarks: 20,
      questions: [
        {
          id: 'q1',
          question: 'What is the worst-case time complexity of searching in an AVL tree with n nodes?',
          options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
          correctIndex: 1,
          explanation: 'AVL trees maintain strict height balance O(log n), guaranteeing logarithmic search.',
        },
        {
          id: 'q2',
          question: 'Which rotation resolves a Left-Right (LR) imbalance in an AVL tree?',
          options: ['Single Right', 'Single Left', 'Left on child then Right on node', 'Right on child then Left on node'],
          correctIndex: 2,
          explanation: 'An LR imbalance requires a left rotation on the left child followed by a right rotation on the unbalanced node.',
        },
        {
          id: 'q3',
          question: 'Which algorithm finds shortest paths in an unweighted graph?',
          options: ['Depth-First Search', 'Breadth-First Search', 'Kruskal Algorithm', 'Topological Sort'],
          correctIndex: 1,
          explanation: 'BFS explores vertices level by level, yielding minimum edge paths in unweighted graphs.',
        },
        {
          id: 'q4',
          question: 'In a Red-Black tree, what color is the root node always?',
          options: ['Red', 'Black', 'Either Red or Black', 'Depends on height'],
          correctIndex: 1,
          explanation: 'By Red-Black tree invariants, the root is always Black.',
        },
      ],
    },
    {
      code: 'DS201',
      title: 'Lab Report 3: Exploratory Data Analysis & Feature Scaling',
      description:
        'Clean missing values, detect outliers using IQR, and visualize feature correlations using Pandas and Matplotlib.',
      type: 'LAB_REPORT',
      dueDate: '2026-12-22T18:30:00.000Z',
      maxMarks: 20,
      questions: null,
    },
    {
      code: 'DS201',
      title: 'Practice Quiz: NumPy Broadcasting & Pandas Operations',
      description: 'Test your command of NumPy array shapes and Pandas DataFrame indexing.',
      type: 'PRACTICE',
      dueDate: '2026-12-29T18:30:00.000Z',
      maxMarks: 15,
      questions: [
        {
          id: 'q1',
          question: 'Which Pandas indexer selects rows and columns strictly by integer position?',
          options: ['.loc[]', '.iloc[]', '.at[]', '.ix[]'],
          correctIndex: 1,
          explanation: '.iloc[] is strictly integer-location based, whereas .loc[] is label-based.',
        },
        {
          id: 'q2',
          question: 'What is the broadcasted result shape of arrays shaped (3, 1) and (1, 4)?',
          options: ['(3, 1)', '(1, 4)', '(3, 4)', 'Broadcast Error'],
          correctIndex: 2,
          explanation: 'Dimensions of size 1 stretch to match the other array, giving (3, 4).',
        },
        {
          id: 'q3',
          question: 'Which method computes summary statistics (count, mean, std, quartiles) of a DataFrame?',
          options: ['df.info()', 'df.describe()', 'df.summary()', 'df.head()'],
          correctIndex: 1,
          explanation: 'df.describe() returns descriptive statistics for numeric columns.',
        },
      ],
    },
    {
      code: 'CS210',
      title: 'Assignment 3: Secure REST API with RBAC & Parameterized SQL',
      description:
        'Build an authenticated Express API endpoint using JWT HTTP-only cookies, input validation, and parameterized SQLite queries.',
      type: 'ASSIGNMENT',
      dueDate: '2026-12-24T18:30:00.000Z',
      maxMarks: 30,
      questions: null,
    },
    {
      code: 'MA113',
      title: 'Practice Set: Eigenvalues, Orthogonality & SVD',
      description: 'Practice solving characteristic equations and SVD properties.',
      type: 'PRACTICE',
      dueDate: '2026-12-30T18:30:00.000Z',
      maxMarks: 15,
      questions: [
        {
          id: 'q1',
          question: 'The sum of all eigenvalues of a square matrix A equals:',
          options: ['Determinant of A', 'Trace of A', 'Rank of A', 'Nullity of A'],
          correctIndex: 1,
          explanation: 'The trace (sum of main diagonal entries) equals the sum of eigenvalues.',
        },
        {
          id: 'q2',
          question: 'For any real symmetric matrix, eigenvectors corresponding to distinct eigenvalues are:',
          options: ['Parallel', 'Linearly Dependent', 'Orthogonal', 'Zero vectors'],
          correctIndex: 2,
          explanation: 'By the Spectral Theorem, real symmetric matrices have orthogonal eigenvectors for distinct eigenvalues.',
        },
        {
          id: 'q3',
          question: 'In SVD A = U Sigma V^T, what is the nature of matrix Sigma?',
          options: ['Skew-symmetric', 'Diagonal (non-negative singular values)', 'Upper triangular only', 'Idempotent'],
          correctIndex: 1,
          explanation: 'Sigma is a rectangular diagonal matrix containing non-negative singular values.',
        },
      ],
    },
  ];

  for (const a of assignmentSeeds) {
    const subj = subjectByCode.get(a.code);
    if (!subj) continue;
    insertAssignment.run(
      uuidv4(),
      subj.id,
      a.title,
      a.description,
      a.type,
      a.dueDate,
      a.maxMarks,
      a.questions ? JSON.stringify(a.questions) : null,
      now,
      now
    );
  }

  // 5. Import Official Announcements from messages.html + Study Portal welcome notice
  const insertAnnouncement = db.prepare(`
    INSERT INTO announcements (
      id, title, body, priority, target_semester, sender_name, is_pinned, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `);

  insertAnnouncement.run(
    uuidv4(),
    'Welcome to the Aurora Sidus Study Portal',
    'Access all subject-wise PDF notes, previous year question papers, important exam questions, video lectures, interactive practice quizzes, and your weekly timetable in one unified portal. Use bookmarks and progress checkboxes to track your exam preparation.',
    'IMPORTANT',
    null,
    'Academic Study Hub',
    1,
    now
  );

  const msgJson = readSnapshotJson('server.sidus.net/api/v1/student-portal/me/messages.html');
  if (Array.isArray(msgJson?.data)) {
    for (const msg of msgJson.data) {
      insertAnnouncement.run(
        msg.id || uuidv4(),
        msg.subject || 'University Notice',
        msg.body || msg.preview || '',
        msg.messageType === 'BULK' ? 'IMPORTANT' : 'NORMAL',
        null,
        msg.senderName ? `ERP (${msg.senderName.toUpperCase()})` : 'University Administration',
        msg.isPinned ? 1 : 0,
        msg.sentAt || now
      );
    }
  }

  console.log(`[Seed] Imported ${importedSubjects.length} subjects, timetable, study materials, assignments, and announcements.`);
}

module.exports = { seedDatabase };
