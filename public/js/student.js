const state = {
  user: null,
  currentView: 'overview',
  subjects: [],
  activeSubjectId: null,
  searchQuery: '',
};

document.addEventListener('DOMContentLoaded', async () => {
  bindSidebarDrawer();
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);
  document.getElementById('student-logout-btn').addEventListener('click', logoutStudent);
  document.getElementById('topbar-upload-btn').addEventListener('click', openUploadNoteModal);
  document.getElementById('notif-bell-btn').addEventListener('click', () => switchView('announcements'));
  document.getElementById('user-pill-btn').addEventListener('click', () => switchView('profile'));

  const params = new URLSearchParams(window.location.search);
  if (params.get('error') === 'unauthorized_admin') {
    showToast('Access denied: Administrator pages are restricted to the portal owner.', 'error');
  }

  // Global search handler
  let searchTimer = null;
  document.getElementById('global-search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      if (['materials', 'papers', 'important', 'videos', 'bookmarks', 'subjects'].includes(state.currentView)) {
        renderCurrentView();
      } else if (state.searchQuery.length >= 2) {
        switchView('materials');
      }
    }, 260);
  });

  document.querySelectorAll('#student-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('sidebar').classList.remove('open');
      document.getElementById('sidebar-overlay').classList.remove('open');
      switchView(btn.dataset.view);
    });
  });

  try {
    const me = await api('/api/auth/me');
    if (me.user.role === 'admin') {
      window.location.href = '/admin';
      return;
    }
    state.user = me.user;
    updateTopbarUser();
    const subjRes = await api('/api/student/subjects');
    state.subjects = subjRes.data || [];
    await renderCurrentView();
  } catch (err) {
    if (err.status === 401) {
      window.location.href = '/login';
    } else {
      document.getElementById('student-main').innerHTML = `<div class="alert alert-danger">${esc(err.message)}</div>`;
    }
  }
});

function updateTopbarUser() {
  if (!state.user) return;
  document.getElementById('topbar-name').textContent = state.user.fullName;
  document.getElementById('topbar-reg').textContent = `${state.user.registrationNo || 'Student'} • Sem ${state.user.semester}`;
  document.getElementById('topbar-avatar').src = state.user.avatarUrl || '/assets/default-avatar.svg';
}

async function logoutStudent() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  window.location.href = '/login';
}

function switchView(view, opts = {}) {
  state.currentView = view;
  if (opts.subjectId !== undefined) state.activeSubjectId = opts.subjectId;
  document.querySelectorAll('#student-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === view);
  });
  renderCurrentView();
}

async function renderCurrentView() {
  const main = document.getElementById('student-main');
  main.innerHTML = '<div class="spinner"></div>';
  try {
    switch (state.currentView) {
      case 'overview':
        await renderOverview(main);
        break;
      case 'subjects':
        await renderSubjects(main);
        break;
      case 'subject-detail':
        await renderSubjectDetail(main, state.activeSubjectId);
        break;
      case 'materials':
        await renderMaterialsLibrary(main, { title: 'Study Notes & Resource Library', subtitle: 'Search, filter, preview, download, and track completion across all materials.' });
        break;
      case 'papers':
        await renderMaterialsLibrary(main, { fixedCategory: 'question_paper', title: 'Previous Question Papers', subtitle: 'Practice with past mid-term and semester examination papers.' });
        break;
      case 'important':
        await renderMaterialsLibrary(main, { fixedCategory: 'important_question', title: 'Important Exam Questions', subtitle: 'High-priority questions curated for exam preparation.' });
        break;
      case 'videos':
        await renderMaterialsLibrary(main, { fixedCategory: 'video_lecture', title: 'Video Lectures & Learning Resources', subtitle: 'Watch curated lectures and concept walkthroughs.' });
        break;
      case 'bookmarks':
        await renderMaterialsLibrary(main, { bookmarkedOnly: true, title: 'Saved Bookmarks', subtitle: 'Quick access to your bookmarked notes, PYQs, and video lectures.' });
        break;
      case 'assignments':
        await renderAssignments(main);
        break;
      case 'timetable':
        await renderTimetable(main);
        break;
      case 'announcements':
        await renderAnnouncements(main);
        break;
      case 'profile':
        renderProfile(main);
        break;
      default:
        await renderOverview(main);
    }
  } catch (err) {
    main.innerHTML = `<div class="alert alert-danger">Failed to load view: ${esc(err.message)}</div>`;
  }
}

async function renderOverview(main) {
  const res = await api('/api/student/dashboard');
  const d = res.data;
  const s = d.stats;

  const badge = document.getElementById('unread-badge');
  if (s.unreadAnnouncements > 0) {
    badge.textContent = s.unreadAnnouncements;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Welcome back, ${esc(state.user.fullName)}</h1>
        <p class="page-subtitle">${esc(state.user.program)} • Semester ${esc(state.user.semester)} (${esc(state.user.section || 'Active')})</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-secondary" id="dash-timetable-btn">View Timetable</button>
        <button class="btn btn-primary" id="dash-upload-btn">+ Upload PDF Note</button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div>
          <div class="stat-label">Study Progress</div>
          <div class="stat-value">${s.progressPercent}%</div>
          <div class="stat-note">${s.completedMaterials} of ${s.totalMaterials} resources completed</div>
        </div>
        <div class="stat-icon">📈</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Enrolled Subjects</div>
          <div class="stat-value">${s.totalSubjects}</div>
          <div class="stat-note">Semester courses &amp; labs</div>
        </div>
        <div class="stat-icon">📚</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Assignments</div>
          <div class="stat-value">${s.completedAssignments} / ${s.completedAssignments + s.pendingAssignments}</div>
          <div class="stat-note">${s.pendingAssignments} pending or practice sets</div>
        </div>
        <div class="stat-icon">📝</div>
      </div>
      <div class="stat-card">
        <div>
          <div class="stat-label">Saved Bookmarks</div>
          <div class="stat-value">${s.bookmarkedCount}</div>
          <div class="stat-note">${s.unreadAnnouncements} unread announcements</div>
        </div>
        <div class="stat-icon">🔖</div>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:20px;">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Today's Timetable (${esc(d.todayName)})</h2>
          <button class="btn btn-secondary btn-sm" id="ov-all-tt-btn">Full Week</button>
        </div>
        ${
          d.todayClasses.length === 0
            ? '<p style="color:var(--text-subtle);font-size:0.88rem;">No scheduled classes today. Add a personal study block in Timetable!</p>'
            : d.todayClasses
                .slice(0, 5)
                .map(
                  (c) => `
              <div class="slot-card">
                <div style="display:flex;justify-content:space-between;gap:8px;font-weight:600;">
                  <span>${esc(c.subject_code ? c.subject_code + ' • ' : '')}${esc(c.subject_name)}</span>
                  <span class="badge badge-primary">${esc(c.session_type)}</span>
                </div>
                <div style="color:var(--text-subtle);font-size:0.78rem;margin-top:4px;">
                  ${esc(c.start_time)} – ${esc(c.end_time)} • Room ${esc(c.room || 'TBA')} • ${esc(c.faculty_name || '')}
                </div>
              </div>`
                )
                .join('')
        }
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Subject-wise Progress</h2>
          <button class="btn btn-secondary btn-sm" id="ov-all-subj-btn">All Subjects</button>
        </div>
        ${
          d.subjectProgress.length === 0
            ? '<p style="color:var(--text-subtle);font-size:0.88rem;">No study materials added yet.</p>'
            : d.subjectProgress
                .map((sp) => {
                  const pct = sp.total_materials > 0 ? Math.round((sp.completed_materials / sp.total_materials) * 100) : 0;
                  return `
                  <div style="margin-bottom:14px;cursor:pointer;" class="ov-subj-row" data-id="${esc(sp.id)}">
                    <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:5px;">
                      <span style="font-weight:600;">${esc(sp.code)} — ${esc(sp.name)}</span>
                      <span style="color:var(--text-subtle);">${sp.completed_materials}/${sp.total_materials} (${pct}%)</span>
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width:${pct}%;background:${esc(sp.color || 'var(--primary-bright)')};"></div>
                    </div>
                  </div>`;
                })
                .join('')
        }
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Recent Study Materials</h2>
          <button class="btn btn-secondary btn-sm" id="ov-all-mat-btn">Browse Library</button>
        </div>
        ${renderMaterialListCompact(d.recentMaterials)}
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Latest Announcements</h2>
          <button class="btn btn-secondary btn-sm" id="ov-all-ann-btn">View All</button>
        </div>
        ${
          d.recentAnnouncements.length === 0
            ? '<p style="color:var(--text-subtle);font-size:0.88rem;">No announcements posted yet.</p>'
            : d.recentAnnouncements
                .map(
                  (a) => `
              <div style="padding:10px 0;border-bottom:1px solid var(--border);">
                <div style="display:flex;align-items:center;gap:8px;justify-content:space-between;">
                  <strong style="font-size:0.88rem;">${esc(a.title)}</strong>
                  ${a.is_read ? '' : '<span class="badge badge-primary">New</span>'}
                </div>
                <p style="font-size:0.8rem;color:var(--text-subtle);margin:4px 0 0;">${esc(a.body.slice(0, 120))}${a.body.length > 120 ? '...' : ''}</p>
              </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  document.getElementById('dash-timetable-btn').addEventListener('click', () => switchView('timetable'));
  document.getElementById('dash-upload-btn').addEventListener('click', openUploadNoteModal);
  document.getElementById('ov-all-tt-btn').addEventListener('click', () => switchView('timetable'));
  document.getElementById('ov-all-subj-btn').addEventListener('click', () => switchView('subjects'));
  document.getElementById('ov-all-mat-btn').addEventListener('click', () => switchView('materials'));
  document.getElementById('ov-all-ann-btn').addEventListener('click', () => switchView('announcements'));
  main.querySelectorAll('.ov-subj-row').forEach((el) => {
    el.addEventListener('click', () => switchView('subject-detail', { subjectId: el.dataset.id }));
  });
  bindMaterialActions(main);
}

function renderMaterialListCompact(materials) {
  if (!materials || materials.length === 0) {
    return '<p style="color:var(--text-subtle);font-size:0.88rem;">No materials found.</p>';
  }
  return materials
    .map(
      (m) => `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--border);">
        <div style="min-width:0;">
          <div style="font-size:0.86rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(m.title)}</div>
          <div style="font-size:0.75rem;color:var(--text-subtle);">
            <span class="badge">${esc(m.subject_code)}</span>
            <span class="badge badge-primary">${esc(getCategoryLabel(m.category))}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          ${renderPrimaryMaterialActionBtn(m)}
        </div>
      </div>`
    )
    .join('');
}

async function renderSubjects(main) {
  const res = await api(`/api/student/subjects?q=${encodeURIComponent(state.searchQuery)}`);
  const subjects = res.data || [];
  state.subjects = subjects;

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Subjects &amp; Course Modules</h1>
        <p class="page-subtitle">Explore notes, previous question papers, important questions, and videos by subject.</p>
      </div>
      <div class="filter-bar" style="margin-bottom:0;">
        <select class="form-control" id="subject-sem-filter">
          <option value="">All Semesters</option>
          <option value="4">Semester 4 (Term 2)</option>
          <option value="3">Semester 3 (Term 1)</option>
          <option value="2">Semester 2</option>
          <option value="1">Semester 1</option>
        </select>
      </div>
    </div>

    <div class="grid-3" id="subjects-grid">
      ${renderSubjectCards(subjects)}
    </div>
  `;

  document.getElementById('subject-sem-filter').addEventListener('change', async (e) => {
    const sem = e.target.value;
    const filtered = await api(`/api/student/subjects?semester=${encodeURIComponent(sem)}&q=${encodeURIComponent(state.searchQuery)}`);
    document.getElementById('subjects-grid').innerHTML = renderSubjectCards(filtered.data || []);
    bindSubjectCards(main);
  });

  bindSubjectCards(main);
}

function renderSubjectCards(subjects) {
  if (!subjects.length) {
    return '<div class="empty-state" style="grid-column:1/-1;">No matching subjects found.</div>';
  }
  return subjects
    .map((s) => {
      const pct = s.material_count > 0 ? Math.round((s.completed_count / s.material_count) * 100) : 0;
      return `
      <div class="card subject-card" data-id="${esc(s.id)}" style="cursor:pointer;border-top:4px solid ${esc(s.color || '#2563eb')};">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span class="badge badge-primary">${esc(s.code)}</span>
          <span class="badge">Sem ${esc(s.semester)} • ${esc(s.credits)} Cr</span>
        </div>
        <h3 style="font-size:1.05rem;font-weight:700;margin:0 0 6px;">${esc(s.name)}</h3>
        <p style="font-size:0.8rem;color:var(--text-subtle);margin:0 0 12px;">
          Faculty: ${esc(s.faculty_name || 'Department Faculty')} • ${esc(s.layer)}
        </p>
        <div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:12px;min-height:36px;">
          ${esc((s.syllabus_summary || s.description || '').slice(0, 95))}...
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.75rem;color:var(--text-subtle);margin-bottom:5px;">
          <span>${s.material_count} Resources • ${s.assignment_count} Tasks</span>
          <span>${pct}% Done</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%;background:${esc(s.color || '#2563eb')};"></div>
        </div>
      </div>`;
    })
    .join('');
}

function bindSubjectCards(container) {
  container.querySelectorAll('.subject-card').forEach((card) => {
    card.addEventListener('click', () => {
      switchView('subject-detail', { subjectId: card.dataset.id });
    });
  });
}

async function renderSubjectDetail(main, subjectId) {
  const res = await api(`/api/student/subjects/${encodeURIComponent(subjectId)}`);
  const { subject, materials, assignments } = res.data;

  main.innerHTML = `
    <div style="margin-bottom:14px;">
      <button class="btn btn-secondary btn-sm" id="back-to-subjects-btn">← Back to Subjects</button>
    </div>

    <div class="card" style="margin-bottom:20px;border-left:5px solid ${esc(subject.color || '#2563eb')};">
      <div class="page-header" style="margin-bottom:8px;">
        <div>
          <span class="badge badge-primary">${esc(subject.code)}</span>
          <span class="badge">Semester ${esc(subject.semester)} • ${esc(subject.term_name)}</span>
          <span class="badge">${esc(subject.credits)} Credits</span>
          <h1 class="page-title" style="margin-top:8px;">${esc(subject.name)}</h1>
          <p class="page-subtitle">Faculty: ${esc(subject.faculty_name || 'Department Faculty')} • ${esc(subject.layer)}</p>
        </div>
        <button class="btn btn-primary" id="subj-upload-note-btn">+ Upload Note to ${esc(subject.code)}</button>
      </div>
      <p style="font-size:0.88rem;color:var(--text-muted);margin:10px 0 0;">
        <strong>Syllabus Overview:</strong> ${esc(subject.syllabus_summary || subject.description || 'Core syllabus topics and lab exercises.')}
      </p>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <div class="card-header">
        <h2 class="card-title">Study Materials (${materials.length})</h2>
      </div>
      ${materials.length === 0 ? '<p style="color:var(--text-subtle);">No study materials uploaded for this subject yet.</p>' : `<div class="grid-3">${materials.map((m) => renderMaterialCard({ ...m, subject_code: subject.code })).join('')}</div>`}
    </div>

    <div class="card">
      <div class="card-header">
        <h2 class="card-title">Subject Assignments &amp; Practice (${assignments.length})</h2>
      </div>
      ${
        assignments.length === 0
          ? '<p style="color:var(--text-subtle);">No assignments scheduled for this subject yet.</p>'
          : assignments
              .map(
                (a) => `
            <div style="padding:12px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
              <div>
                <strong>${esc(a.title)}</strong>
                <div style="font-size:0.8rem;color:var(--text-subtle);">
                  ${esc(a.assignment_type)} • Max Marks: ${esc(a.max_marks)} • Due: ${formatDate(a.due_date)}
                </div>
              </div>
              <button class="btn btn-primary btn-sm open-assignments-btn">Open in Assignments</button>
            </div>`
              )
              .join('')
      }
    </div>
  `;

  document.getElementById('back-to-subjects-btn').addEventListener('click', () => switchView('subjects'));
  document.getElementById('subj-upload-note-btn').addEventListener('click', () => openUploadNoteModal(subject.id));
  main.querySelectorAll('.open-assignments-btn').forEach((b) => b.addEventListener('click', () => switchView('assignments')));
  bindMaterialActions(main);
}

async function renderMaterialsLibrary(main, opts = {}) {
  const fixedCategory = opts.fixedCategory || '';
  const bookmarkedOnly = Boolean(opts.bookmarkedOnly);

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">${esc(opts.title || 'Study Library')}</h1>
        <p class="page-subtitle">${esc(opts.subtitle || '')}</p>
      </div>
      <button class="btn btn-primary" id="lib-upload-btn">+ Upload PDF Note</button>
    </div>

    <div class="filter-bar">
      <input type="search" class="form-control" id="mat-search" placeholder="Filter by keyword..." value="${esc(state.searchQuery)}" />
      <select class="form-control" id="mat-subject">
        <option value="">All Subjects</option>
        ${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.code)} — ${esc(s.name)}</option>`).join('')}
      </select>
      ${
        fixedCategory
          ? ''
          : `<select class="form-control" id="mat-category">
              <option value="">All Categories</option>
              <option value="pdf_note">PDF Notes</option>
              <option value="question_paper">Previous Question Papers</option>
              <option value="important_question">Important Questions</option>
              <option value="video_lecture">Video Lectures</option>
              <option value="reference_resource">Learning Resources</option>
            </select>`
      }
      <select class="form-control" id="mat-semester">
        <option value="">All Semesters</option>
        <option value="4">Semester 4</option>
        <option value="3">Semester 3</option>
        <option value="2">Semester 2</option>
        <option value="1">Semester 1</option>
      </select>
    </div>

    <div id="materials-grid" class="grid-3"><div class="spinner"></div></div>
  `;

  document.getElementById('lib-upload-btn').addEventListener('click', () => openUploadNoteModal());

  const loadList = async () => {
    const q = document.getElementById('mat-search').value.trim();
    const subjectId = document.getElementById('mat-subject').value;
    const catEl = document.getElementById('mat-category');
    const category = fixedCategory || (catEl ? catEl.value : '');
    const semester = document.getElementById('mat-semester').value;

    const url = `/api/student/materials?q=${encodeURIComponent(q)}&subjectId=${encodeURIComponent(subjectId)}&category=${encodeURIComponent(category)}&semester=${encodeURIComponent(semester)}&bookmarked=${bookmarkedOnly ? '1' : '0'}`;
    const res = await api(url);
    const items = res.data || [];
    const grid = document.getElementById('materials-grid');
    if (!items.length) {
      grid.innerHTML = '<div class="empty-state" style="grid-column:1/-1;">No matching study materials found. Try adjusting filters or upload a PDF note!</div>';
      return;
    }
    grid.innerHTML = items.map(renderMaterialCard).join('');
    bindMaterialActions(grid);
  };

  ['mat-search', 'mat-subject', 'mat-semester', 'mat-category'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', loadList);
  });

  await loadList();
}

function renderPrimaryMaterialActionBtn(m) {
  if (m.category === 'video_lecture' && m.external_url) {
    return `<button class="btn btn-primary btn-sm mat-watch-btn" data-url="${esc(m.external_url)}" data-title="${esc(m.title)}">▶ Watch</button>`;
  }
  if (m.category === 'important_question') {
    return `<button class="btn btn-primary btn-sm mat-read-btn" data-title="${esc(m.title)}" data-content="${esc(m.content_text || m.description || '')}">Read Q&amp;A</button>`;
  }
  if (m.file_path) {
    return `
      <button class="btn btn-secondary btn-sm mat-preview-btn" data-id="${esc(m.id)}" data-title="${esc(m.title)}">Preview</button>
      <a class="btn btn-primary btn-sm" href="/api/student/materials/${esc(m.id)}/download" download>Download</a>
    `;
  }
  if (m.external_url) {
    return `<a class="btn btn-primary btn-sm" href="${esc(m.external_url)}" target="_blank" rel="noopener noreferrer">Open Link</a>`;
  }
  return '';
}

function renderMaterialCard(m) {
  return `
    <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
      <div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px;flex-wrap:wrap;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <span class="badge badge-primary">${esc(m.subject_code || '')}</span>
            <span class="badge">${esc(getCategoryLabel(m.category))}</span>
            ${m.exam_year ? `<span class="badge badge-warning">${esc(m.exam_year)}</span>` : ''}
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="icon-btn mat-bookmark-btn" data-id="${esc(m.id)}" title="Bookmark Resource" style="width:32px;height:32px;${m.is_bookmarked ? 'color:#eab308;border-color:#eab308;' : ''}">
              ${m.is_bookmarked ? '★' : '☆'}
            </button>
            <button type="button" class="icon-btn mat-progress-btn" data-id="${esc(m.id)}" title="Mark Completed" style="width:32px;height:32px;${m.is_completed ? 'color:var(--success);border-color:var(--success);background:var(--success-soft);' : ''}">
              ${m.is_completed ? '✓' : '○'}
            </button>
          </div>
        </div>
        <h3 style="font-size:0.98rem;font-weight:700;margin:0 0 6px;">${esc(m.title)}</h3>
        <p style="font-size:0.82rem;color:var(--text-subtle);margin:0;">
          ${esc((m.description || m.content_text || '').slice(0, 120))}${(m.description || m.content_text || '').length > 120 ? '...' : ''}
        </p>
      </div>
      <div>
        <div style="font-size:0.74rem;color:var(--text-subtle);margin-bottom:10px;display:flex;justify-content:space-between;">
          <span>${m.unit_topic ? esc(m.unit_topic) : `Sem ${esc(m.semester)}`}</span>
          <span>${m.file_size ? formatBytes(m.file_size) + ' • ' : ''}${m.downloads_count || 0} views</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${renderPrimaryMaterialActionBtn(m)}
        </div>
      </div>
    </div>
  `;
}

function bindMaterialActions(container) {
  container.querySelectorAll('.mat-bookmark-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/student/bookmarks/${encodeURIComponent(btn.dataset.id)}/toggle`, { method: 'POST' });
        btn.textContent = res.bookmarked ? '★' : '☆';
        btn.style.color = res.bookmarked ? '#eab308' : '';
        btn.style.borderColor = res.bookmarked ? '#eab308' : '';
        showToast(res.bookmarked ? 'Resource bookmarked!' : 'Bookmark removed.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelectorAll('.mat-progress-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api(`/api/student/progress/${encodeURIComponent(btn.dataset.id)}/toggle`, { method: 'POST' });
        btn.textContent = res.completed ? '✓' : '○';
        btn.style.color = res.completed ? 'var(--success)' : '';
        btn.style.borderColor = res.completed ? 'var(--success)' : '';
        btn.style.background = res.completed ? 'var(--success-soft)' : '';
        showToast(res.completed ? 'Marked as completed!' : 'Marked as incomplete.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  container.querySelectorAll('.mat-preview-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = `/api/student/materials/${encodeURIComponent(btn.dataset.id)}/download?inline=1`;
      openModal(
        btn.dataset.title,
        `<iframe src="${url}" style="width:100%;height:70vh;border:1px solid var(--border);border-radius:10px;"></iframe>`,
        {
          large: true,
          footerHtml: `<a class="btn btn-primary" href="/api/student/materials/${encodeURIComponent(btn.dataset.id)}/download" download>Download PDF</a>`,
        }
      );
    });
  });

  container.querySelectorAll('.mat-watch-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rawUrl = btn.dataset.url;
      const embed = getYouTubeEmbedUrl(rawUrl);
      const body = embed
        ? `<div style="aspect-ratio:16/9;"><iframe src="${embed}" style="width:100%;height:100%;border:0;border-radius:10px;" allowfullscreen></iframe></div>`
        : `<p>Open video lecture in a new tab:</p><a class="btn btn-primary" href="${esc(rawUrl)}" target="_blank" rel="noopener noreferrer">Open Video Resource</a>`;
      openModal(btn.dataset.title, body, {
        large: true,
        footerHtml: `<a class="btn btn-secondary" href="${esc(rawUrl)}" target="_blank" rel="noopener noreferrer">Open Original Link</a>`,
      });
    });
  });

  container.querySelectorAll('.mat-read-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      openModal(
        btn.dataset.title,
        `<pre style="white-space:pre-wrap;font-family:var(--font-sans);line-height:1.65;margin:0;font-size:0.92rem;">${esc(btn.dataset.content)}</pre>`
      );
    });
  });
}

function openUploadNoteModal(preselectedSubjectId = '') {
  const modal = openModal(
    'Upload PDF Study Note',
    `
      <form id="student-upload-note-form">
        <div class="form-group">
          <label class="form-label">Subject *</label>
          <select class="form-control" name="subjectId" required>
            <option value="">Select subject...</option>
            ${state.subjects
              .map(
                (s) =>
                  `<option value="${esc(s.id)}" ${s.id === preselectedSubjectId ? 'selected' : ''}>${esc(s.code)} — ${esc(s.name)}</option>`
              )
              .join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Note Title *</label>
          <input type="text" class="form-control" name="title" placeholder="e.g. Unit 3 Dynamic Programming Handwritten Notes" required />
        </div>
        <div class="form-group">
          <label class="form-label">Unit / Topic</label>
          <input type="text" class="form-control" name="unitTopic" placeholder="e.g. Unit 3" />
        </div>
        <div class="form-group">
          <label class="form-label">Description</label>
          <textarea class="form-control" name="description" placeholder="Brief summary of topics covered..."></textarea>
        </div>
        <div class="form-group">
          <label class="form-label">PDF File (.pdf only, max 20 MB) *</label>
          <input type="file" class="form-control" name="file" accept=".pdf,application/pdf" required />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Upload PDF Note</button>
      </form>
    `
  );

  modal.querySelector('#student-upload-note-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading...';
    try {
      const fd = new FormData(form);
      await api('/api/student/materials/upload', { method: 'POST', body: fd });
      closeModal();
      showToast('PDF note uploaded successfully!', 'success');
      if (['materials', 'subject-detail', 'overview'].includes(state.currentView)) {
        renderCurrentView();
      }
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Upload PDF Note';
    }
  });
}

async function renderAssignments(main) {
  const res = await api('/api/student/assignments');
  const items = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Assignments &amp; Practice Questions</h1>
        <p class="page-subtitle">Submit course assignments or take interactive self-graded practice quizzes.</p>
      </div>
    </div>

    ${
      items.length === 0
        ? '<div class="empty-state">No assignments or practice sets available yet.</div>'
        : `<div class="grid-2">${items
            .map((a) => {
              const isQuiz = Array.isArray(a.practice_questions) && a.practice_questions.length > 0;
              const statusBadge =
                a.submission_status === 'GRADED'
                  ? `<span class="badge badge-success">Graded: ${a.marks_obtained}/${a.max_marks}</span>`
                  : a.submission_status === 'SUBMITTED'
                    ? '<span class="badge badge-primary">Submitted</span>'
                    : '<span class="badge badge-warning">Pending</span>';
              return `
              <div class="card">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;">
                  <span class="badge badge-primary">${esc(a.subject_code)} • ${esc(a.assignment_type)}</span>
                  ${statusBadge}
                </div>
                <h3 style="font-size:1.05rem;font-weight:700;margin:0 0 6px;">${esc(a.title)}</h3>
                <p style="font-size:0.84rem;color:var(--text-subtle);margin:0 0 12px;">${esc(a.description || '')}</p>
                <div style="font-size:0.78rem;color:var(--text-subtle);margin-bottom:14px;">
                  Due: ${formatDate(a.due_date)} • Max Marks: ${esc(a.max_marks)}
                  ${a.feedback ? `<div style="margin-top:6px;color:var(--success);"><strong>Feedback:</strong> ${esc(a.feedback)}</div>` : ''}
                </div>
                ${
                  isQuiz
                    ? `<button class="btn btn-primary btn-sm take-quiz-btn" data-id="${esc(a.id)}">${a.submission_status ? 'Retake Practice Quiz' : 'Start Practice Quiz'}</button>`
                    : `<button class="btn btn-primary btn-sm submit-assign-btn" data-id="${esc(a.id)}">${a.submission_status ? 'Update Submission' : 'Submit Assignment'}</button>`
                }
              </div>`;
            })
            .join('')}</div>`
    }
  `;

  main.querySelectorAll('.take-quiz-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const assign = items.find((x) => x.id === btn.dataset.id);
      if (assign) openPracticeQuizModal(assign);
    });
  });

  main.querySelectorAll('.submit-assign-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const assign = items.find((x) => x.id === btn.dataset.id);
      if (assign) openSubmitAssignmentModal(assign);
    });
  });
}

function openPracticeQuizModal(assign) {
  const questions = assign.practice_questions || [];
  const modal = openModal(
    assign.title,
    `
      <form id="practice-quiz-form">
        ${questions
          .map(
            (q, idx) => `
          <div class="card" style="margin-bottom:14px;padding:14px;">
            <div style="font-weight:600;margin-bottom:10px;font-size:0.9rem;">${idx + 1}. ${esc(q.question)}</div>
            ${q.options
              .map(
                (opt, optIdx) => `
              <label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:8px;cursor:pointer;font-size:0.86rem;">
                <input type="radio" name="q_${idx}" value="${optIdx}" required />
                <span>${esc(opt)}</span>
              </label>`
              )
              .join('')}
          </div>`
          )
          .join('')}
        <button type="submit" class="btn btn-primary" style="width:100%;">Submit &amp; Auto-Grade Quiz</button>
      </form>
      <div id="quiz-result-box" class="hidden" style="margin-top:14px;"></div>
    `,
    { large: true }
  );

  modal.querySelector('#practice-quiz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const answers = questions.map((_, idx) => {
      const checked = modal.querySelector(`input[name="q_${idx}"]:checked`);
      return checked ? Number(checked.value) : -1;
    });

    try {
      const res = await api(`/api/student/assignments/${encodeURIComponent(assign.id)}/submit`, {
        method: 'POST',
        body: { answers },
      });
      const resultBox = modal.querySelector('#quiz-result-box');
      resultBox.classList.remove('hidden');
      resultBox.innerHTML = `
        <div class="alert alert-success">
          <strong>Score: ${res.data.marks_obtained} / ${assign.max_marks}</strong> — ${esc(res.data.feedback)}
        </div>
        ${questions
          .map(
            (q, idx) => `
          <div style="font-size:0.83rem;margin-bottom:8px;padding:8px;border-radius:8px;background:var(--bg-subtle);">
            <div><strong>Q${idx + 1}:</strong> ${answers[idx] === q.correctIndex ? '✅ Correct' : `❌ Correct answer: ${esc(q.options[q.correctIndex])}`}</div>
            <div style="color:var(--text-subtle);margin-top:3px;">${esc(q.explanation || '')}</div>
          </div>`
          )
          .join('')}
      `;
      showToast('Practice quiz graded!', 'success');
      renderCurrentView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

function openSubmitAssignmentModal(assign) {
  const modal = openModal(
    `Submit: ${assign.title}`,
    `
      <form id="submit-assign-form">
        <div class="form-group">
          <label class="form-label">Submission Notes / Solution Link</label>
          <textarea class="form-control" name="submissionText" placeholder="Write your solution summary or paste repository/doc notes...">${esc(assign.submission_text || '')}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label">Attach File (Optional: PDF, DOCX, ZIP, PNG/JPG)</label>
          <input type="file" class="form-control" name="file" />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Submit Assignment</button>
      </form>
    `
  );

  modal.querySelector('#submit-assign-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const fd = new FormData(e.target);
      await api(`/api/student/assignments/${encodeURIComponent(assign.id)}/submit`, {
        method: 'POST',
        body: fd,
      });
      closeModal();
      showToast('Assignment submitted successfully!', 'success');
      renderCurrentView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function renderTimetable(main) {
  const res = await api('/api/student/timetable');
  const entries = res.data || [];
  const days = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Weekly Study Timetable</h1>
        <p class="page-subtitle">Your university class schedule plus custom personal study blocks.</p>
      </div>
      <button class="btn btn-primary" id="add-study-slot-btn">+ Add Study Block</button>
    </div>

    <div class="timetable-grid">
      ${days
        .map((day) => {
          const dayItems = entries.filter((e) => e.day_of_week === day);
          if (day === 'SUNDAY' && dayItems.length === 0) return '';
          return `
          <div class="day-col">
            <h3 class="day-col-title">${day}</h3>
            ${
              dayItems.length === 0
                ? '<p style="font-size:0.8rem;color:var(--text-subtle);">No sessions scheduled.</p>'
                : dayItems
                    .map(
                      (item) => `
                  <div class="slot-card" style="border-left-color:${esc(item.subject_color || (item.is_personal ? '#059669' : 'var(--primary-bright)'))};">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:6px;">
                      <strong style="font-size:0.83rem;">${esc(item.subject_code ? item.subject_code + ' • ' : '')}${esc(item.subject_name)}</strong>
                      ${
                        item.is_personal
                          ? `<button class="btn btn-danger btn-sm del-slot-btn" data-id="${esc(item.id)}" style="padding:2px 6px;">✕</button>`
                          : ''
                      }
                    </div>
                    <div style="color:var(--text-subtle);font-size:0.74rem;margin-top:4px;">
                      ${esc(item.start_time)} – ${esc(item.end_time)}<br/>
                      Room ${esc(item.room || 'TBA')} • ${esc(item.session_type)}
                    </div>
                  </div>`
                    )
                    .join('')
            }
          </div>`;
        })
        .join('')}
    </div>
  `;

  document.getElementById('add-study-slot-btn').addEventListener('click', openAddStudyBlockModal);
  main.querySelectorAll('.del-slot-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/student/timetable/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
        showToast('Study block removed.', 'success');
        renderTimetable(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function openAddStudyBlockModal() {
  const modal = openModal(
    'Add Personal Study Block',
    `
      <form id="personal-slot-form">
        <div class="form-group">
          <label class="form-label">Topic / Subject Name *</label>
          <input type="text" class="form-control" name="subjectName" placeholder="e.g. Revision: AVL Trees & PYQs" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Day *</label>
            <select class="form-control" name="dayOfWeek" required>
              <option value="MONDAY">Monday</option>
              <option value="TUESDAY">Tuesday</option>
              <option value="WEDNESDAY">Wednesday</option>
              <option value="THURSDAY">Thursday</option>
              <option value="FRIDAY">Friday</option>
              <option value="SATURDAY">Saturday</option>
              <option value="SUNDAY">Sunday</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">Location / Mode</label>
            <input type="text" class="form-control" name="room" value="Self Study / Library" />
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Start Time *</label>
            <input type="text" class="form-control" name="startTime" placeholder="06:00 PM" required />
          </div>
          <div class="form-group">
            <label class="form-label">End Time *</label>
            <input type="text" class="form-control" name="endTime" placeholder="07:30 PM" required />
          </div>
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%;">Save Study Block</button>
      </form>
    `
  );

  modal.querySelector('#personal-slot-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/api/student/timetable', {
        method: 'POST',
        body: {
          subjectName: f.subjectName.value.trim(),
          dayOfWeek: f.dayOfWeek.value,
          startTime: f.startTime.value.trim(),
          endTime: f.endTime.value.trim(),
          room: f.room.value.trim(),
        },
      });
      closeModal();
      showToast('Personal study block added!', 'success');
      renderCurrentView();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}

async function renderAnnouncements(main) {
  const res = await api('/api/student/announcements');
  const list = res.data || [];

  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Announcements &amp; Notifications</h1>
        <p class="page-subtitle">Official university notices and academic study updates.</p>
      </div>
    </div>

    ${
      list.length === 0
        ? '<div class="empty-state">No announcements published yet.</div>'
        : list
            .map(
              (a) => `
          <div class="card" style="margin-bottom:14px;border-left:4px solid ${a.priority === 'URGENT' ? 'var(--danger)' : a.priority === 'IMPORTANT' ? 'var(--warning)' : 'var(--primary-bright)'};">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
              <div>
                <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px;">
                  <span class="badge ${a.priority === 'URGENT' ? 'badge-danger' : a.priority === 'IMPORTANT' ? 'badge-warning' : 'badge-primary'}">${esc(a.priority)}</span>
                  ${a.is_pinned ? '<span class="badge">Pinned</span>' : ''}
                  ${a.is_read ? '<span class="badge badge-success">Read</span>' : '<span class="badge badge-primary">Unread</span>'}
                </div>
                <h3 style="font-size:1.05rem;font-weight:700;margin:0 0 4px;">${esc(a.title)}</h3>
                <div style="font-size:0.78rem;color:var(--text-subtle);">From ${esc(a.sender_name || 'Admin')} • ${formatDateTime(a.created_at)}</div>
              </div>
              ${a.is_read ? '' : `<button class="btn btn-secondary btn-sm mark-read-btn" data-id="${esc(a.id)}">Mark as Read</button>`}
            </div>
            <p style="white-space:pre-line;font-size:0.88rem;color:var(--text-muted);margin:12px 0 0;">${esc(a.body)}</p>
          </div>`
            )
            .join('')
    }
  `;

  main.querySelectorAll('.mark-read-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api(`/api/student/announcements/${encodeURIComponent(btn.dataset.id)}/read`, { method: 'POST' });
        showToast('Marked as read.', 'success');
        renderAnnouncements(main);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });
}

function renderProfile(main) {
  const u = state.user;
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">Student Profile &amp; Security</h1>
        <p class="page-subtitle">Manage your personal academic details and account password.</p>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div style="display:flex;align-items:center;gap:16px;margin-bottom:18px;">
          <img src="${esc(u.avatarUrl || '/assets/default-avatar.svg')}" alt="Student" style="width:68px;height:68px;border-radius:50%;object-fit:cover;border:2px solid var(--border);" />
          <div>
            <h2 style="margin:0;font-size:1.15rem;">${esc(u.fullName)}</h2>
            <div style="font-size:0.84rem;color:var(--text-subtle);">${esc(u.email)}</div>
            <span class="badge badge-primary" style="margin-top:6px;">${esc(u.registrationNo || 'STUDENT')}</span>
          </div>
        </div>

        <form id="profile-update-form">
          <div class="form-group">
            <label class="form-label">Full Name</label>
            <input type="text" class="form-control" name="fullName" value="${esc(u.fullName)}" required />
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Department</label>
              <input type="text" class="form-control" name="department" value="${esc(u.department || '')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Semester</label>
              <select class="form-control" name="semester">
                ${[1, 2, 3, 4, 5, 6, 7, 8]
                  .map((n) => `<option value="${n}" ${u.semester === n ? 'selected' : ''}>Semester ${n}</option>`)
                  .join('')}
              </select>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Phone</label>
              <input type="text" class="form-control" name="phone" value="${esc(u.phone || '')}" />
            </div>
            <div class="form-group">
              <label class="form-label">Section</label>
              <input type="text" class="form-control" name="section" value="${esc(u.section || '')}" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Study Goal / Bio</label>
            <textarea class="form-control" name="bio">${esc(u.bio || '')}</textarea>
          </div>
          <button type="submit" class="btn btn-primary">Save Profile Changes</button>
        </form>
      </div>

      <div class="card">
        <h2 class="card-title" style="margin-bottom:16px;">Change Password</h2>
        <form id="change-password-form">
          <div class="form-group">
            <label class="form-label">Current Password</label>
            <input type="password" class="form-control" name="currentPassword" required />
          </div>
          <div class="form-group">
            <label class="form-label">New Password (min 8 chars)</label>
            <input type="password" class="form-control" name="newPassword" minlength="8" required />
          </div>
          <button type="submit" class="btn btn-secondary">Update Password</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('profile-update-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const res = await api('/api/auth/me', {
        method: 'PATCH',
        body: {
          fullName: f.fullName.value.trim(),
          department: f.department.value.trim(),
          semester: Number(f.semester.value),
          phone: f.phone.value.trim(),
          section: f.section.value.trim(),
          bio: f.bio.value.trim(),
        },
      });
      state.user = res.user;
      updateTopbarUser();
      showToast('Profile updated!', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: f.currentPassword.value,
          newPassword: f.newPassword.value,
        },
      });
      f.reset();
      showToast('Password updated successfully.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });
}
