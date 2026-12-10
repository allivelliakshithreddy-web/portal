const adminState = {
  user: null,
  currentView: 'overview',
  subjects: [],
};

document.addEventListener('DOMContentLoaded', async () => {
  bindSidebarDrawer();
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
  document.getElementById('admin-logout-btn').addEventListener('click', logoutAdmin);
  document.getElementById('quick-add-material-btn').addEventListener('click', () => openAddMaterialModal());

  document.querySelectorAll('#admin-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebar-overlay').classList.remove('open');
      switchAdminView(btn.dataset.view);
    });
  });

  try {
    const me = await api('/api/auth/me');
    if (me.user.role !== 'admin') {
      window.location.href = '/dashboard?error=unauthorized_admin';
      return;
    }
    adminState.user = me.user;
    document.getElementById('admin-name').textContent = me.user.fullName;
    document.getElementById('admin-email').textContent = me.user.email;
    await refreshAdminSubjects();
    await renderAdminView();
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      window.location.href = '/admin/login?error=unauthorized';
    } else {
      document.getElementById('admin-main').innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
    }
  }
});

async function refreshAdminSubjects() {
  const res = await api('/api/admin/subjects');
  adminState.subjects = res.data || [];
}

async function logoutAdmin() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/admin/login';
}

function switchAdminView(view) {
  adminState.currentView = view;
  document.querySelectorAll('#admin-nav .nav-item').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  renderAdminView();
}

async function renderAdminView() {
  const main = document.getElementById('admin-main');
  main.innerHTML = '<div class="spinner"></div>';
  try {
    switch (adminState.currentView) {
      case 'overview':
        await renderAdminOverview(main);
        break;
      case 'subjects':
        await renderAdminSubjects(main);
        break;
      case 'materials':
        await renderAdminMaterials(main);
        break;
      case 'assignments':
        await renderAdminAssignments(main);
        break;
      case 'timetable':
        await renderAdminTimetable(main);
        break;
      case 'students':
        await renderAdminStudents(main);
        break;
      case 'announcements':
        await renderAdminAnnouncements(main);
        break;
      case 'activity':
        await renderAdminActivity(main);
        break;
      default:
        await renderAdminOverview(main);
    }
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      window.location.href = '/admin/login?error=unauthorized';
      return;
    }
    main.innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
  }
}

async function renderAdminOverview(main) {
  const res = await api('/api/admin/overview');
  const { stats, categoryBreakdown, topMaterials, recentActivity } = res.data;

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Portal Overview &amp; Analytics</h1>
        <p class="page-subtitle">Full administrative control over subjects, materials, student accounts, and activity.</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="ov-add-subj-btn">+ New Subject</button>
        <button class="btn btn-primary" id="ov-add-mat-btn">+ Upload Material</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div>
          <div class="stat-label">Registered Students</div>
          <div class="stat-value">${stats.totalStudents}</div>
          <div class="stat-note">${stats.activeStudents} active • ${stats.blockedStudents} blocked</div>
        </div>
        <div class="stat-icon">👥</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Subjects</div>
          <div class="stat-value">${stats.totalSubjects}</div>
          <div class="stat-note">Across semesters</div>
        </div>
        <div class="stat-icon">📚</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Study Materials</div>
          <div class="stat-value">${stats.totalMaterials}</div>
          <div class="stat-note">${stats.totalDownloads} total downloads/views</div>
        </div>
        <div class="stat-icon">📄</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Assignments &amp; Notices</div>
          <div class="stat-value">${stats.totalAssignments}</div>
          <div class="stat-note">${stats.totalSubmissions} student submissions • ${stats.totalAnnouncements} notices</div>
        </div>
        <div class="stat-icon">✅</div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:20px;">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Resources by Category</h2>
        </div>
        ${
          categoryBreakdown.length === 0
            ? '<p style="color:var(--text-subtle);">No resources yet.</p>'
            : categoryBreakdown
                .map((c) => {
                  const pct = stats.totalMaterials > 0 ? Math.round((c.count / stats.totalMaterials) * 100) : 0;
                  return `
                  <div style="margin-bottom:12px;">
                    <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:4px;">
                      <span>${esc(getCategoryLabel(c.category))}</span>
                      <strong>${c.count}</strong>
                    </div>
                    <div class="progress-track"><div class="progress-fill" style="width:${pct}%;"></div></div>
                  </div>`;
                })
                .join('')
        }
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Most Accessed Materials</h2>
        </div>
        ${
          topMaterials.length === 0
            ? '<p style="color:var(--text-subtle);">No downloads recorded yet.</p>'
            : topMaterials
                .map(
                  (m) => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--border);font-size:0.86rem;">
                <div>
                  <span class="badge badge-primary">${esc(m.subject_code)}</span>
                  <strong style="margin-left:6px;">${esc(m.title)}</strong>
                </div>
                <span class="badge">${m.downloads_count} views</span>
              </div>`
                )
                .join('')
        }
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Recent Portal Activity</h2>
        <button class="btn btn-secondary btn-sm" id="ov-all-logs-btn">View Full Logs</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Time</th><th>User</th><th>Role</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>
            ${
              recentActivity.length === 0
                ? '<tr><td colspan="5" style="text-align:center;color:var(--text-subtle);">No activity yet.</td></tr>'
                : recentActivity
                    .slice(0, 10)
                    .map(
                      (l) => `
                  <tr>
                    <td>${formatDateTime(l.created_at)}</td>
                    <td>${esc(l.user_name || l.user_email || 'System')}</td>
                    <td><span class="badge ${l.user_role === 'admin' ? 'badge-danger' : 'badge-primary'}">${esc(l.user_role)}</span></td>
                    <td><code>${esc(l.action)}</code></td>
                    <td>${esc(l.details)}</td>
                  </tr>`
                    )
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('ov-add-subj-btn').addEventListener('click', () => openSubjectModal());
  document.getElementById('ov-add-mat-btn').addEventListener('click', () => openAddMaterialModal());
  document.getElementById('ov-all-logs-btn').addEventListener('click', () => switchAdminView('activity'));
}

async function renderAdminSubjects(main) {
  await refreshAdminSubjects();
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Subjects</h1>
        <p class="page-subtitle">Add, edit, or delete subjects across semesters.</p>
      </div>
      <button class="btn btn-primary" id="add-subject-btn">+ Add Subject</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Code</th><th>Subject Name</th><th>Semester</th><th>Credits</th><th>Faculty</th><th>Materials</th><th>Actions</th></tr>
        </thead>
        <tbody>
          ${adminState.subjects
            .map(
              (s) => `
            <tr>
              <td><span class="badge badge-primary">${esc(s.code)}</span></td>
              <td><strong>${esc(s.name)}</strong><div style="font-size:0.75rem;color:var(--text-subtle);">${esc(s.layer)}</div></td>
              <td>Sem ${esc(s.semester)}</td>
              <td>${esc(s.credits)}</td>
              <td>${esc(s.faculty_name || '—')}</td>
              <td>${esc(s.material_count)} notes/docs • ${esc(s.assignment_count)} tasks</td>
              <td style="white-space:nowrap;">
                <button class="btn btn-secondary btn-sm edit-subj-btn" data-id="${esc(s.id)}">Edit</button>
                <button class="btn btn-danger btn-sm del-subj-btn" data-id="${esc(s.id)}" data-name="${esc(s.code)}">Delete</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('add-subject-btn').addEventListener('click', () => openSubjectModal());
  main.querySelectorAll('.edit-subj-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const s = adminState.subjects.find((x) => x.id === btn.dataset.id);
      if (s) openSubjectModal(s);
    });
  });
  main.querySelectorAll('.del-subj-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Delete subject ${btn.dataset.name} and all its materials?`)) return;
      try {
        await api(`/api/admin/subjects/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
        showToast('Subject deleted.', 'success');
        renderAdminSubjects(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openSubjectModal(subj = null) {
  const isEdit = Boolean(subj);
  const modal = openModal(
    isEdit ? `Edit Subject: ${subj.code}` : 'Add New Subject',
    `
      <form id="admin-subject-form">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Subject Code *</label>
            <input class="form-control" name="code" value="${esc(subj?.code || '')}" placeholder="e.g. CS301" required />
          </div>
          <div class="form-group">
            <label class="form-label">Semester *</label>
            <select class="form-control" name="semester">
              ${[1, 2, 3, 4, 5, 6, 7, 8]
                .map((n) => `<option value="${n}" ${(subj?.semester || 4) === n ? 'selected' : ''}>Semester ${n}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Subject Name *</label>
          <input class="form-control" name="name" value="${esc(subj?.name || '')}" placeholder="e.g. Machine Learning & Neural Networks" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Credits</label>
            <input type="number" class="form-control" name="credits" value="${esc(subj?.credits ?? 4)}" min="0" max="12" />
          </div>
          <div class="form-group">
            <label class="form-label">Faculty Name</label>
            <input class="form-control" name="facultyName" value="${esc(subj?.faculty_name || '')}" placeholder="e.g. Dr. Rao" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Category / Layer</label>
            <input class="form-control" name="layer" value="${esc(subj?.layer || 'Core Education')}" />
          </div>
          <div class="form-group">
            <label class="form-label">Accent Color</label>
            <input type="color" class="form-control" name="color" value="${esc(subj?.color || '#2563eb')}" style="height:40px;padding:4px;" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Syllabus Summary</label>
          <textarea class="form-control" name="syllabusSummary">${esc(subj?.syllabus_summary || '')}</textarea>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">${isEdit ? 'Save Changes' : 'Create Subject'}</button>
      </form>
    `
  );

  modal.querySelector('#admin-subject-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const payload = {
      code: f.code.value.trim(),
      name: f.name.value.trim(),
      semester: Number(f.semester.value),
      credits: Number(f.credits.value),
      facultyName: f.facultyName.value.trim(),
      layer: f.layer.value.trim(),
      color: f.color.value,
      syllabusSummary: f.syllabusSummary.value.trim(),
    };
    try {
      if (isEdit) {
        await api(`/api/admin/subjects/${encodeURIComponent(subj.id)}`, { method: 'PUT', body: payload });
      } else {
        await api('/api/admin/subjects', { method: 'POST', body: payload });
      }
      closeModal();
      showToast(isEdit ? 'Subject updated!' : 'Subject created!', 'success');
      renderAdminView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function renderAdminMaterials(main) {
  await refreshAdminSubjects();
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Study Materials</h1>
        <p class="page-subtitle">Upload PDF notes, previous question papers, important questions, and video lectures by semester and subject.</p>
      </div>
      <button class="btn btn-primary" id="admin-add-mat-btn">+ Add Material</button>
    </div>

    <div class="filter-bar">
      <input type="search" class="form-control" id="adm-mat-q" placeholder="Search title or subject..." />
      <select class="form-control" id="adm-mat-sem">
        <option value="">All Semesters</option>
        ${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}">Semester ${n}</option>`).join('')}
      </select>
      <select class="form-control" id="adm-mat-subj">
        <option value="">All Subjects</option>
        ${adminState.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
      </select>
      <select class="form-control" id="adm-mat-cat">
        <option value="">All Categories</option>
        <option value="pdf_note">PDF Notes</option>
        <option value="question_paper">Previous Question Papers</option>
        <option value="important_question">Important Questions</option>
        <option value="video_lecture">Video Lectures</option>
        <option value="reference_resource">Learning Resources</option>
      </select>
    </div>

    <div class="table-wrap" id="adm-materials-table"></div>
  `;

  document.getElementById('admin-add-mat-btn').addEventListener('click', () => openAddMaterialModal());

  const loadMaterials = async () => {
    const q = document.getElementById('adm-mat-q').value.trim();
    const sem = document.getElementById('adm-mat-sem').value;
    const subj = document.getElementById('adm-mat-subj').value;
    const cat = document.getElementById('adm-mat-cat').value;
    const res = await api(`/api/admin/materials?q=${encodeURIComponent(q)}&semester=${encodeURIComponent(sem)}&subjectId=${encodeURIComponent(subj)}&category=${encodeURIComponent(cat)}`);
    const rows = res.data || [];
    const wrap = document.getElementById('adm-materials-table');
    wrap.innerHTML = `
      <table>
        <thead><tr><th>Subject</th><th>Title</th><th>Category</th><th>Sem</th><th>File / Link</th><th>Views</th><th>Actions</th></tr></thead>
        <tbody>
          ${
            rows.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--text-subtle);">No materials match your filter.</td></tr>'
              : rows
                  .map(
                    (m) => `
                <tr>
                  <td><span class="badge badge-primary">${esc(m.subject_code)}</span></td>
                  <td><strong>${esc(m.title)}</strong>${m.exam_year ? ` <span class="badge">${esc(m.exam_year)}</span>` : ''}</td>
                  <td>${esc(getCategoryLabel(m.category))}</td>
                  <td>Sem ${esc(m.semester)}</td>
                  <td>${
                    m.file_path
                      ? `<a href="/api/student/materials/${esc(m.id)}/download" download>${esc(m.file_name || 'Download')} (${formatBytes(m.file_size)})</a>`
                      : m.external_url
                        ? `<a href="${esc(m.external_url)}" target="_blank" rel="noopener noreferrer">Video/Link ↗</a>`
                        : 'Text Q&amp;A'
                  }</td>
                  <td>${m.downloads_count || 0}</td>
                  <td><button class="btn btn-danger btn-sm del-mat-btn" data-id="${esc(m.id)}">Delete</button></td>
                </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.del-mat-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('Delete this study material permanently?')) return;
        try {
          await api(`/api/admin/materials/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
          showToast('Material deleted.', 'success');
          loadMaterials();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  };

  ['adm-mat-q', 'adm-mat-sem', 'adm-mat-subj', 'adm-mat-cat'].forEach((id) => {
    const el = document.getElementById(id);
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', loadMaterials);
  });

  await loadMaterials();
}

function openAddMaterialModal() {
  const modal = openModal(
    'Upload / Add Study Material',
    `
      <form id="admin-add-material-form">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Category *</label>
            <select class="form-control" name="category" id="adm-cat-select" required>
              <option value="pdf_note">PDF Notes</option>
              <option value="question_paper">Previous Question Paper</option>
              <option value="important_question">Important Questions</option>
              <option value="video_lecture">Video Lecture Link</option>
              <option value="reference_resource">Learning Resource</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Subject *</label>
            <select class="form-control" name="subjectId" required>
              <option value="">Select subject...</option>
              ${adminState.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)} (Sem ${s.semester})</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Title *</label>
          <input class="form-control" name="title" placeholder="e.g. Unit 4 Graph Algorithms Notes / 2025 Mid-Term Paper" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Unit / Topic</label>
            <input class="form-control" name="unitTopic" placeholder="e.g. Unit 4" />
          </div>
          <div class="form-group">
            <label class="form-label">Exam Year (for PYQs)</label>
            <input class="form-control" name="examYear" placeholder="e.g. 2025" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Description</label>
          <textarea class="form-control" name="description" placeholder="Short summary..."></textarea>
        </div>
        <div class="form-group" id="adm-file-group">
          <label class="form-label">Upload File (PDF / Document)</label>
          <input type="file" class="form-control" name="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.txt" />
        </div>
        <div class="form-group hidden" id="adm-url-group">
          <label class="form-label">Video / Resource URL (https://...)</label>
          <input type="url" class="form-control" name="externalUrl" placeholder="https://www.youtube.com/watch?v=..." />
        </div>
        <div class="form-group hidden" id="adm-text-group">
          <label class="form-label">Important Questions / Study Text</label>
          <textarea class="form-control" name="contentText" style="min-height:130px;" placeholder="Q1. ...&#10;Q2. ..."></textarea>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Save Study Material</button>
      </form>
    `
  );

  const catSel = modal.querySelector('#adm-cat-select');
  const toggleFields = () => {
    const v = catSel.value;
    modal.querySelector('#adm-file-group').classList.toggle('hidden', v === 'video_lecture' || v === 'important_question');
    modal.querySelector('#adm-url-group').classList.toggle('hidden', v !== 'video_lecture' && v !== 'reference_resource');
    modal.querySelector('#adm-text-group').classList.toggle('hidden', v !== 'important_question');
  };
  catSel.addEventListener('change', toggleFields);
  toggleFields();

  modal.querySelector('#admin-add-material-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      const fd = new FormData(form);
      await api('/api/admin/materials', { method: 'POST', body: fd });
      closeModal();
      showToast('Study material added!', 'success');
      renderAdminView();
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Save Study Material';
    }
  });
}

async function renderAdminAssignments(main) {
  const res = await api('/api/admin/assignments');
  const rows = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Assignments &amp; Practice Quizzes</h1>
        <p class="page-subtitle">Create assignments, review student submissions, and publish grades.</p>
      </div>
      <button class="btn btn-primary" id="adm-add-assign-btn">+ Create Assignment</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead><tr><th>Subject</th><th>Title</th><th>Type</th><th>Due Date</th><th>Max Marks</th><th>Submissions</th><th>Actions</th></tr></thead>
        <tbody>
          ${rows
            .map(
              (a) => `
            <tr>
              <td><span class="badge badge-primary">${esc(a.subject_code)}</span></td>
              <td><strong>${esc(a.title)}</strong></td>
              <td>${esc(a.assignment_type)}</td>
              <td>${formatDate(a.due_date)}</td>
              <td>${esc(a.max_marks)}</td>
              <td><button class="btn btn-secondary btn-sm view-subs-btn" data-id="${esc(a.id)}" data-title="${esc(a.title)}">${a.submission_count} Submissions</button></td>
              <td><button class="btn btn-danger btn-sm del-assign-btn" data-id="${esc(a.id)}">Delete</button></td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('adm-add-assign-btn').addEventListener('click', openCreateAssignmentModal);
  main.querySelectorAll('.del-assign-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this assignment?')) return;
      await api(`/api/admin/assignments/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      showToast('Assignment deleted.', 'success');
      renderAdminAssignments(main);
    });
  });

  main.querySelectorAll('.view-subs-btn').forEach((btn) => {
    btn.addEventListener('click', () => openSubmissionsModal(btn.dataset.id, btn.dataset.title));
  });
}

function openCreateAssignmentModal() {
  const modal = openModal(
    'Create Assignment or Practice Set',
    `
      <form id="adm-create-assign-form">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Subject *</label>
            <select class="form-control" name="subjectId" required>
              ${adminState.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Type</label>
            <select class="form-control" name="assignmentType">
              <option value="ASSIGNMENT">Assignment</option>
              <option value="LAB_REPORT">Lab Report</option>
              <option value="PRACTICE">Practice Set</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Title *</label>
          <input class="form-control" name="title" placeholder="e.g. Assignment 4: Dynamic Programming" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Due Date</label>
            <input type="date" class="form-control" name="dueDate" />
          </div>
          <div class="form-group">
            <label class="form-label">Max Marks</label>
            <input type="number" class="form-control" name="maxMarks" value="20" min="1" max="500" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Instructions / Description</label>
          <textarea class="form-control" name="description"></textarea>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Create Assignment</button>
      </form>
    `
  );

  modal.querySelector('#adm-create-assign-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/api/admin/assignments', {
        method: 'POST',
        body: {
          subjectId: f.subjectId.value,
          assignmentType: f.assignmentType.value,
          title: f.title.value.trim(),
          dueDate: f.dueDate.value || null,
          maxMarks: Number(f.maxMarks.value),
          description: f.description.value.trim(),
        },
      });
      closeModal();
      showToast('Assignment created!', 'success');
      renderAdminView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function openSubmissionsModal(assignmentId, title) {
  const res = await api(`/api/admin/assignments/${encodeURIComponent(assignmentId)}/submissions`);
  const subs = res.data || [];
  const modal = openModal(
    `Submissions: ${title}`,
    subs.length === 0
      ? '<p style="color:var(--text-subtle);">No student submissions yet.</p>'
      : subs
          .map(
            (s) => `
          <div class="card" style="margin-bottom:12px;padding:14px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${esc(s.student_name)} (${esc(s.registration_no || s.student_email)})</strong>
              <span class="badge badge-primary">${esc(s.status)}</span>
            </div>
            <p style="font-size:0.84rem;color:var(--text-muted);margin:8px 0;">${esc(s.submission_text || 'Quiz / File submission')}</p>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <input type="number" step="0.5" min="0" class="form-control grade-marks-input" data-sub="${esc(s.id)}" placeholder="Marks" value="${s.marks_obtained ?? ''}" style="width:100px;" />
              <input type="text" class="form-control grade-fb-input" data-sub="${esc(s.id)}" placeholder="Feedback" value="${esc(s.feedback || '')}" style="flex:1;min-width:160px;" />
              <button class="btn btn-primary btn-sm save-grade-btn" data-sub="${esc(s.id)}">Save Grade</button>
            </div>
          </div>`
          )
          .join(''),
    { large: true }
  );

  modal.querySelectorAll('.save-grade-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const subId = btn.dataset.sub;
      const marks = modal.querySelector(`.grade-marks-input[data-sub="${subId}"]`).value;
      const fb = modal.querySelector(`.grade-fb-input[data-sub="${subId}"]`).value;
      try {
        await api(`/api/admin/submissions/${encodeURIComponent(subId)}/grade`, {
          method: 'PATCH',
          body: { marksObtained: Number(marks), feedback: fb },
        });
        showToast('Grade saved!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

async function renderAdminStudents(main) {
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Student Accounts</h1>
        <p class="page-subtitle">View registered students, monitor activity, and block or reactivate access.</p>
      </div>
      <input type="search" class="form-control" id="adm-stu-search" placeholder="Search name, email, or reg no..." style="max-width:300px;" />
    </div>
    <div class="table-wrap" id="adm-students-table"></div>
  `;

  const loadStudents = async () => {
    const q = document.getElementById('adm-stu-search').value.trim();
    const res = await api(`/api/admin/students?q=${encodeURIComponent(q)}`);
    const students = res.data || [];
    const wrap = document.getElementById('adm-students-table');
    wrap.innerHTML = `
      <table>
        <thead><tr><th>Student</th><th>Reg No</th><th>Sem</th><th>Progress</th><th>Status</th><th>Last Login</th><th>Action</th></tr></thead>
        <tbody>
          ${
            students.length === 0
              ? '<tr><td colspan="7" style="text-align:center;color:var(--text-subtle);">No students registered yet.</td></tr>'
              : students
                  .map(
                    (st) => `
                <tr>
                  <td><strong>${esc(st.fullName)}</strong><div style="font-size:0.75rem;color:var(--text-subtle);">${esc(st.email)}</div></td>
                  <td><code>${esc(st.registrationNo || '—')}</code></td>
                  <td>Sem ${esc(st.semester)}</td>
                  <td>${st.completedMaterials} notes • ${st.submissionsCount} submissions</td>
                  <td><span class="badge ${st.isActive ? 'badge-success' : 'badge-danger'}">${st.isActive ? 'Active' : 'Blocked'}</span></td>
                  <td>${formatDateTime(st.lastLoginAt)}</td>
                  <td>
                    <button class="btn ${st.isActive ? 'btn-danger' : 'btn-primary'} btn-sm toggle-stu-btn" data-id="${esc(st.id)}" data-active="${st.isActive ? '1' : '0'}">
                      ${st.isActive ? 'Block / Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.toggle-stu-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextActive = btn.dataset.active !== '1';
        try {
          await api(`/api/admin/students/${encodeURIComponent(btn.dataset.id)}/status`, {
            method: 'PATCH',
            body: { isActive: nextActive },
          });
          showToast(nextActive ? 'Student account activated.' : 'Student account blocked.', 'success');
          loadStudents();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    });
  };

  document.getElementById('adm-stu-search').addEventListener('input', loadStudents);
  await loadStudents();
}

async function renderAdminAnnouncements(main) {
  const res = await api('/api/admin/announcements');
  const list = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Manage Announcements</h1>
        <p class="page-subtitle">Broadcast important notices and exam updates to all students.</p>
      </div>
      <button class="btn btn-primary" id="adm-new-ann-btn">+ New Announcement</button>
    </div>

    ${list
      .map(
        (a) => `
      <div class="card" style="margin-bottom:12px;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
          <div>
            <span class="badge ${a.priority === 'URGENT' ? 'badge-danger' : a.priority === 'IMPORTANT' ? 'badge-warning' : 'badge-primary'}">${esc(a.priority)}</span>
            ${a.is_pinned ? '<span class="badge">Pinned</span>' : ''}
            <h3 style="margin:8px 0 4px;font-size:1rem;">${esc(a.title)}</h3>
            <div style="font-size:0.76rem;color:var(--text-subtle);">${formatDateTime(a.created_at)}</div>
          </div>
          <button class="btn btn-danger btn-sm del-ann-btn" data-id="${esc(a.id)}">Delete</button>
        </div>
        <p style="white-space:pre-line;font-size:0.86rem;color:var(--text-muted);margin:10px 0 0;">${esc(a.body)}</p>
      </div>`
      )
      .join('')}
  `;

  document.getElementById('adm-new-ann-btn').addEventListener('click', () => {
    const modal = openModal(
      'Publish Announcement',
      `
        <form id="adm-ann-form">
          <div class="form-group">
            <label class="form-label">Title *</label>
            <input class="form-control" name="title" required />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Priority</label>
              <select class="form-control" name="priority">
                <option value="NORMAL">Normal</option>
                <option value="IMPORTANT">Important</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
            <div class="form-group" style="display:flex;align-items:center;padding-top:26px;">
              <label style="display:flex;align-items:center;gap:8px;cursor:pointer;">
                <input type="checkbox" name="isPinned" /> Pin to top
              </label>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Message Body *</label>
            <textarea class="form-control" name="body" style="min-height:120px;" required></textarea>
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Publish Announcement</button>
        </form>
      `
    );

    modal.querySelector('#adm-ann-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      try {
        await api('/api/admin/announcements', {
          method: 'POST',
          body: {
            title: f.title.value.trim(),
            priority: f.priority.value,
            isPinned: f.isPinned.checked,
            body: f.body.value.trim(),
          },
        });
        closeModal();
        showToast('Announcement published!', 'success');
        renderAdminAnnouncements(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  main.querySelectorAll('.del-ann-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/admin/announcements/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      showToast('Announcement deleted.', 'success');
      renderAdminAnnouncements(main);
    });
  });
}

async function renderAdminTimetable(main) {
  const res = await api('/api/admin/timetable');
  const slots = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Global Timetable Manager</h1>
        <p class="page-subtitle">Manage official university class slots visible to all students.</p>
      </div>
      <button class="btn btn-primary" id="adm-add-tt-btn">+ Add Class Slot</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead><tr><th>Day</th><th>Time</th><th>Subject</th><th>Faculty</th><th>Room</th><th>Type</th><th>Action</th></tr></thead>
        <tbody>
          ${slots
            .map(
              (t) => `
            <tr>
              <td><strong>${esc(t.day_of_week)}</strong></td>
              <td>${esc(t.start_time)} – ${esc(t.end_time)}</td>
              <td>${esc(t.subject_code ? t.subject_code + ' • ' : '')}${esc(t.subject_name)}</td>
              <td>${esc(t.faculty_name || '—')}</td>
              <td>${esc(t.room || '—')}</td>
              <td><span class="badge">${esc(t.session_type)}</span></td>
              <td><button class="btn btn-danger btn-sm del-tt-btn" data-id="${esc(t.id)}">Remove</button></td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  document.getElementById('adm-add-tt-btn').addEventListener('click', () => {
    const modal = openModal(
      'Add Timetable Slot',
      `
        <form id="adm-tt-form">
          <div class="form-group">
            <label class="form-label">Subject *</label>
            <select class="form-control" name="subjectId" id="tt-subj-select">
              ${adminState.subjects.map((s) => `<option value="${esc(s.id)}" data-code="${esc(s.code)}" data-name="${esc(s.name)}" data-fac="${esc(s.faculty_name || '')}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Day *</label>
              <select class="form-control" name="dayOfWeek">
                <option>MONDAY</option><option>TUESDAY</option><option>WEDNESDAY</option><option>THURSDAY</option><option>FRIDAY</option><option>SATURDAY</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Room</label>
              <input class="form-control" name="room" value="310" />
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Start Time *</label>
              <input class="form-control" name="startTime" placeholder="09:20 AM" required />
            </div>
            <div class="form-group">
              <label class="form-label">End Time *</label>
              <input class="form-control" name="endTime" placeholder="10:10 AM" required />
            </div>
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%;">Add Slot</button>
        </form>
      `
    );

    modal.querySelector('#adm-tt-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const opt = f.subjectId.selectedOptions[0];
      await api('/api/admin/timetable', {
        method: 'POST',
        body: {
          subjectId: f.subjectId.value,
          subjectCode: opt?.dataset.code || '',
          subjectName: opt?.dataset.name || 'Class',
          facultyName: opt?.dataset.fac || 'Faculty',
          dayOfWeek: f.dayOfWeek.value,
          startTime: f.startTime.value.trim(),
          endTime: f.endTime.value.trim(),
          room: f.room.value.trim(),
        },
      });
      closeModal();
      showToast('Timetable slot added!', 'success');
      renderAdminTimetable(main);
    });
  });

  main.querySelectorAll('.del-tt-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await api(`/api/admin/timetable/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      showToast('Slot removed.', 'success');
      renderAdminTimetable(main);
    });
  });
}

async function renderAdminActivity(main) {
  const res = await api('/api/admin/activity?limit=100');
  const logs = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Student Activity &amp; Portal Usage Logs</h1>
        <p class="page-subtitle">Real-time audit trail of logins, uploads, downloads, progress, and security events.</p>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead><tr><th>Timestamp</th><th>User</th><th>Role</th><th>Action</th><th>Details</th></tr></thead>
        <tbody>
          ${logs
            .map(
              (l) => `
            <tr>
              <td>${formatDateTime(l.created_at)}</td>
              <td>${esc(l.user_name || l.user_email || 'Anonymous')}</td>
              <td><span class="badge ${l.user_role === 'admin' ? 'badge-danger' : 'badge-primary'}">${esc(l.user_role)}</span></td>
              <td><code>${esc(l.action)}</code></td>
              <td>${esc(l.details)}</td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}
