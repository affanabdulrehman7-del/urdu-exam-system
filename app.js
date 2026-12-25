/* ==========================================================================
   نظامِ امتحانات و ماسٹر رزلٹ شیٹ — Core Application Logic
   Vanilla JS, RTL Urdu UI, Mobile-First Examiner View + Admin Master Sheet
   ========================================================================== */

(function () {
  'use strict';

  // ---------- Utility Helpers ----------
  const $ = (id) => document.getElementById(id);
  const qs = (sel, root = document) => root.querySelector(sel);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * Convert Urdu/Persian/Arabic-Indic numerals to standard ASCII digits
   * so examiners typing on Urdu mobile keyboards work seamlessly.
   */
  function normalizeDigits(str) {
    if (str == null) return '';
    return String(str)
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/٫/g, '.')
      .trim();
  }

  function genId(prefix) {
    return prefix + '-' + Math.random().toString(36).slice(2, 7) + Date.now().toString(36).slice(-4);
  }

  function markKey(studentId, subjectId) {
    return `${studentId}__${subjectId}`;
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function formatPct(n) {
    return round2(n).toFixed(2) + '%';
  }

  function formatScore(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return '';
    return Number.isInteger(num) ? String(num) : String(round2(num));
  }

  function formatDateTimeUr(iso) {
    if (!iso) return 'ابھی تک نہیں';
    try {
      const d = new Date(iso);
      return d.toLocaleString('ur-PK', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return iso;
    }
  }

  function naturalRollCompare(a, b) {
    const na = parseFloat(normalizeDigits(a));
    const nb = parseFloat(normalizeDigits(b));
    if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
    return String(a).localeCompare(String(b), 'ur');
  }

  function showToast(message, type = 'info') {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' is-' + type : '');
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => el.remove(), 200);
    }, 3200);
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (_) {
        /* fallback below */
      }
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    ta.remove();
    return ok;
  }

  // ---------- Application State ----------
  let state = ExamAPI.loadLocalState();

  const runtime = {
    mode: 'examiner', // 'examiner' | 'admin'
    adminTab: 'sheet', // 'sheet' | 'subjects' | 'students' | 'settings' | 'guide'
    adminUnlocked: sessionStorage.getItem('urdu_exam_admin_unlocked') === '1',

    // Direct subject link parameters
    isDirectLink: false,
    directClassId: null,
    directSubjectId: null,
    unlockedSubjectPins: new Set(),

    // Active selections
    examinerClassId: null,
    examinerSubjectId: null,
    examinerSearch: '',
    // Active editable map for currently open subject: { [studentId]: { raw: string, absent: boolean, invalid: string|null } }
    entryBuffer: {},
    hasUnsavedChanges: false,

    adminClassId: null,
    sheetSort: 'roll', // 'roll' | 'rank' | 'name'
    adminStudentSearch: '',

    isSyncing: false
  };

  // ---------- Data Access Helpers ----------
  function getClasses() {
    return [...state.classes].sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  function getClassById(id) {
    return state.classes.find((c) => c.id === id) || null;
  }

  function getSubjects(classId) {
    return state.subjects
      .filter((s) => !classId || s.classId === classId)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }

  function getSubjectById(id) {
    return state.subjects.find((s) => s.id === id) || null;
  }

  function getStudents(classId) {
    return state.students
      .filter((s) => !classId || s.classId === classId)
      .sort((a, b) => naturalRollCompare(a.rollNo, b.rollNo));
  }

  function getStudentById(id) {
    return state.students.find((s) => s.id === id) || null;
  }

  function isLiveMode() {
    return ExamAPI.isLiveUrl(state.settings.apiUrl);
  }

  function persistLocal() {
    ExamAPI.saveLocalState(state);
  }

  function ensureValidSelections() {
    const classes = getClasses();
    if (!classes.length) {
      runtime.examinerClassId = null;
      runtime.examinerSubjectId = null;
      runtime.adminClassId = null;
      return;
    }

    if (!getClassById(runtime.examinerClassId)) {
      runtime.examinerClassId = classes[0].id;
    }
    const exSubs = getSubjects(runtime.examinerClassId);
    if (!exSubs.some((s) => s.id === runtime.examinerSubjectId)) {
      const openSub = exSubs.find((s) => !s.locked && !(s.pin && String(s.pin).trim()));
      runtime.examinerSubjectId = openSub ? openSub.id : (exSubs.length ? exSubs[0].id : null);
    }

    if (!getClassById(runtime.adminClassId)) {
      runtime.adminClassId = classes[0].id;
    }
  }

  // ---------- Result Aggregation Engine ----------
  function computeSubjectStatus(subjectId) {
    const sub = getSubjectById(subjectId);
    if (!sub) return { status: 'pending', label: 'غیر درج', entered: 0, total: 0 };
    const students = getStudents(sub.classId);
    const total = students.length;
    let entered = 0;
    students.forEach((st) => {
      if (state.marks[markKey(st.id, sub.id)]) entered++;
    });
    const subm = state.submissions[subjectId];

    if (sub.locked) {
      return { status: 'locked', label: 'مقفل', entered, total, submittedAt: subm && subm.submittedAt };
    }
    if (subm && subm.submitted && entered >= total && total > 0) {
      return { status: 'submitted', label: 'جمع شدہ', entered, total, submittedAt: subm.submittedAt };
    }
    if (entered > 0) {
      return { status: 'partial', label: 'زیرِ تکمیل', entered, total, submittedAt: subm && subm.submittedAt };
    }
    return { status: 'pending', label: 'غیر درج', entered, total };
  }

  function computeClassResults(classId) {
    const subjects = getSubjects(classId);
    const students = getStudents(classId);
    const maxTotal = subjects.reduce((sum, s) => sum + (Number(s.maxMarks) || 0), 0);
    const passPct = Number(state.settings.passPercentage) || 33;
    const reqAll = Boolean(state.settings.requireAllSubjectsPass);

    const rows = students.map((st) => {
      let obtained = 0;
      let enteredCount = 0;
      let failedAnySubject = false;
      const scores = {};

      subjects.forEach((sub) => {
        const rec = state.marks[markKey(st.id, sub.id)];
        if (!rec) {
          scores[sub.id] = { status: 'empty', score: null, absent: false, failed: false };
          return;
        }
        enteredCount++;
        const subPass = Number(sub.passMarks);
        const passThreshold = Number.isFinite(subPass) && subPass > 0
          ? subPass
          : Math.ceil((Number(sub.maxMarks) * passPct) / 100);

        if (rec.absent) {
          failedAnySubject = true;
          scores[sub.id] = { status: 'absent', score: 0, absent: true, failed: true };
        } else {
          const val = Number(rec.score) || 0;
          const isSubFail = val < passThreshold;
          if (isSubFail) failedAnySubject = true;
          obtained += val;
          scores[sub.id] = { status: 'present', score: val, absent: false, failed: isSubFail };
        }
      });

      const pct = maxTotal > 0 ? round2((obtained / maxTotal) * 100) : 0;
      const hasAnyEntry = enteredCount > 0;
      const passed = hasAnyEntry && pct >= passPct && (!reqAll || !failedAnySubject);

      return {
        student: st,
        scores,
        obtained: round2(obtained),
        maxTotal,
        percentage: pct,
        enteredCount,
        totalSubjects: subjects.length,
        passed,
        hasAnyEntry,
        rank: null
      };
    });

    // Compute competition ranking among students who have at least one mark entered
    const rankPool = rows
      .filter((r) => r.hasAnyEntry)
      .sort((a, b) => b.obtained - a.obtained);
    let currentRank = 0;
    let lastScore = null;
    rankPool.forEach((r, idx) => {
      if (lastScore === null || r.obtained !== lastScore) {
        currentRank = idx + 1;
        lastScore = r.obtained;
      }
      r.rank = currentRank;
    });

    // Class-level KPIs
    const evaluated = rows.filter((r) => r.hasAnyEntry);
    const passedCount = evaluated.filter((r) => r.passed).length;
    const failedCount = evaluated.filter((r) => !r.passed).length;
    const avgPct = evaluated.length
      ? round2(evaluated.reduce((s, r) => s + r.percentage, 0) / evaluated.length)
      : 0;
    const highest = evaluated.length
      ? Math.max(...evaluated.map((r) => r.obtained))
      : 0;
    const passRate = evaluated.length
      ? round2((passedCount / evaluated.length) * 100)
      : 0;

    return {
      subjects,
      rows,
      maxTotal,
      summary: {
        totalStudents: rows.length,
        evaluatedCount: evaluated.length,
        passedCount,
        failedCount,
        passRate,
        avgPct,
        highest
      }
    };
  }

  // ---------- Modal Manager ----------
  let activeModalCleanup = null;

  function openModal({ title, bodyHtml, bodyEl, buttons = [], large = false, onClose = null }) {
    const backdrop = $('modalBackdrop');
    const box = $('modalBox');
    const body = $('modalBody');
    const footer = $('modalFooter');

    $('modalTitle').textContent = title;
    box.className = 'modal' + (large ? ' modal-lg' : '');
    body.innerHTML = '';
    if (bodyEl) {
      body.appendChild(bodyEl);
    } else if (bodyHtml) {
      body.innerHTML = bodyHtml;
    }

    footer.innerHTML = '';
    if (buttons.length) {
      footer.classList.remove('hidden');
      buttons.forEach((btn) => {
        const el = document.createElement('button');
        el.type = btn.type || 'button';
        el.className = 'btn ' + (btn.className || 'btn-secondary');
        el.textContent = btn.text;
        el.addEventListener('click', () => {
          if (btn.onClick) {
            const shouldClose = btn.onClick(el);
            if (shouldClose !== false) closeModal();
          } else {
            closeModal();
          }
        });
        footer.appendChild(el);
      });
    } else {
      footer.classList.add('hidden');
    }

    activeModalCleanup = onClose;
    backdrop.classList.remove('hidden');
    const firstInput = body.querySelector('input:not([type="hidden"]), select, textarea');
    if (firstInput) {
      setTimeout(() => firstInput.focus(), 40);
    }
  }

  function closeModal() {
    $('modalBackdrop').classList.add('hidden');
    if (typeof activeModalCleanup === 'function') {
      const fn = activeModalCleanup;
      activeModalCleanup = null;
      fn();
    }
  }

  // ---------- Header & Font ----------
  function renderHeader() {
    $('headerInstitutionName').textContent = state.settings.institutionName || 'نظامِ امتحانات';
    $('headerExamLabel').textContent = `${state.settings.examName || 'امتحان'} ${state.settings.academicYear || ''}`.trim();

    const badge = $('syncStatusBadge');
    if (isLiveMode()) {
      badge.textContent = runtime.isSyncing ? 'سنک ہو رہا ہے...' : 'گوگل شیٹ لائیو';
      badge.className = 'badge badge-live';
    } else {
      badge.textContent = 'ڈیمو موڈ (لوکل)';
      badge.className = 'badge badge-demo';
    }

    const fontStyle = state.settings.fontStyle === 'nastaliq' ? 'nastaliq' : 'naskh';
    document.body.classList.toggle('font-nastaliq', fontStyle === 'nastaliq');
    $('fontToggleBtn').textContent = fontStyle === 'nastaliq' ? 'نسخ فونٹ' : 'نستعلیق';

    // Hide Admin tab button only when strictly opened via a direct subject link (still reachable via ?mode=admin or removing query)
    $('modeSwitch').classList.toggle('hidden', runtime.isDirectLink);
    $('navExaminerBtn').classList.toggle('active', runtime.mode === 'examiner');
    $('navExaminerBtn').setAttribute('aria-selected', String(runtime.mode === 'examiner'));
    $('navAdminBtn').classList.toggle('active', runtime.mode === 'admin');
    $('navAdminBtn').setAttribute('aria-selected', String(runtime.mode === 'admin'));

    // Print headers
    $('printInstitutionTitle').textContent = state.settings.institutionName || 'ادارے کا نام';
    const activeCls = getClassById(runtime.adminClassId);
    $('printExamSubtitle').textContent =
      `${state.settings.examName || 'امتحان'} ${state.settings.academicYear || ''} — ${activeCls ? activeCls.name : ''} — ماسٹر رزلٹ شیٹ`;
  }

  function switchView() {
    renderHeader();
    const exView = $('examinerView');
    const pinView = $('adminPinView');
    const adView = $('adminView');

    exView.classList.add('hidden');
    pinView.classList.add('hidden');
    adView.classList.add('hidden');
    document.body.classList.remove('has-sticky-bar');

    if (runtime.mode === 'examiner') {
      exView.classList.remove('hidden');
      renderExaminerView();
    } else if (!runtime.adminUnlocked) {
      pinView.classList.remove('hidden');
      $('adminPinError').classList.add('hidden');
      $('adminPinInput').value = '';
      $('demoPinHint').classList.toggle('hidden', state.settings.adminPin !== '1234');
      setTimeout(() => $('adminPinInput').focus(), 40);
    } else {
      adView.classList.remove('hidden');
      renderAdminView();
    }
  }

  // ========================================================================
  // EXAMINER ENTRY VIEW
  // ========================================================================
  function loadEntryBufferForSubject(subjectId) {
    runtime.entryBuffer = {};
    runtime.hasUnsavedChanges = false;
    const sub = getSubjectById(subjectId);
    if (!sub) return;
    const students = getStudents(sub.classId);
    const draft = !sub.locked ? ExamAPI.loadDraft(subjectId) : null;

    students.forEach((st) => {
      const saved = state.marks[markKey(st.id, subjectId)];
      if (draft && draft.entries && draft.entries[st.id] !== undefined) {
        const d = draft.entries[st.id];
        runtime.entryBuffer[st.id] = {
          raw: d.absent ? '' : (d.raw || ''),
          absent: Boolean(d.absent),
          invalid: null
        };
      } else if (saved) {
        runtime.entryBuffer[st.id] = {
          raw: saved.absent ? '' : formatScore(saved.score),
          absent: Boolean(saved.absent),
          invalid: null
        };
      } else {
        runtime.entryBuffer[st.id] = { raw: '', absent: false, invalid: null };
      }
      validateBufferRow(st.id, sub.maxMarks);
    });

    if (draft) {
      runtime.hasUnsavedChanges = true;
    }
  }

  function validateBufferRow(studentId, maxMarks) {
    const item = runtime.entryBuffer[studentId];
    if (!item) return null;
    if (item.absent) {
      item.invalid = null;
      return null;
    }
    const cleaned = normalizeDigits(item.raw);
    if (cleaned === '') {
      item.invalid = null;
      return null;
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      item.invalid = 'صرف درست عدد درج کریں';
      return item.invalid;
    }
    const num = Number(cleaned);
    if (num < 0) {
      item.invalid = 'منفی نمبر جائز نہیں';
      return item.invalid;
    }
    if (num > Number(maxMarks)) {
      item.invalid = `زیادہ سے زیادہ ${maxMarks} نمبر درج کیے جا سکتے ہیں`;
      return item.invalid;
    }
    item.invalid = null;
    return null;
  }

  function saveCurrentDraft(subjectId) {
    const entries = {};
    Object.keys(runtime.entryBuffer).forEach((sid) => {
      entries[sid] = {
        raw: runtime.entryBuffer[sid].raw,
        absent: runtime.entryBuffer[sid].absent
      };
    });
    ExamAPI.saveDraft(subjectId, entries);
  }

  function renderExaminerView() {
    ensureValidSelections();

    const bannerArea = $('examinerBannerArea');
    bannerArea.innerHTML = '';

    // Hide selector if accessed via direct subject link
    $('examinerSelectorCard').classList.toggle('hidden', runtime.isDirectLink);

    const classes = getClasses();
    if (!classes.length) {
      $('examinerHeroTitle').textContent = 'کوئی درجہ موجود نہیں';
      $('examinerHeroMeta').textContent = 'ناظم سے رابطہ کر کے درجات اور طلبہ شامل کروائیں۔';
      $('examinerEntryContent').classList.add('hidden');
      $('examinerSubmitBar').classList.add('hidden');
      $('subjectPinGate').classList.add('hidden');
      return;
    }

    // Populate class & subject selects
    const clsSelect = $('examinerClassSelect');
    clsSelect.innerHTML = classes
      .map((c) => `<option value="${escHtml(c.id)}" ${c.id === runtime.examinerClassId ? 'selected' : ''}>${escHtml(c.name)}</option>`)
      .join('');

    const subs = getSubjects(runtime.examinerClassId);
    const subSelect = $('examinerSubjectSelect');
    subSelect.innerHTML = subs.length
      ? subs
          .map((s) => {
            const st = computeSubjectStatus(s.id);
            const suffix = s.locked ? ' (مقفل)' : st.status === 'submitted' ? ' ✓' : '';
            return `<option value="${escHtml(s.id)}" ${s.id === runtime.examinerSubjectId ? 'selected' : ''}>${escHtml(s.name)} — ${s.maxMarks} نمبر${suffix}</option>`;
          })
          .join('')
      : '<option value="">کوئی مضمون نہیں</option>';

    const activeClass = getClassById(runtime.examinerClassId);
    const activeSub = getSubjectById(runtime.examinerSubjectId);

    if (!activeSub) {
      $('examinerHeroTitle').textContent = activeClass ? activeClass.name : 'درجہ';
      $('examinerHeroMeta').textContent = 'اس درجے میں ابھی کوئی مضمون شامل نہیں کیا گیا۔';
      $('examinerMaxBadge').innerHTML = '<span class="label">کل نمبر</span><span class="value">—</span>';
      $('examinerEntryContent').classList.add('hidden');
      $('examinerSubmitBar').classList.add('hidden');
      $('subjectPinGate').classList.add('hidden');
      return;
    }

    // Direct link banner
    if (runtime.isDirectLink) {
      bannerArea.innerHTML = `
        <div class="banner banner-info">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
          </svg>
          <div>آپ صرف <strong>${escHtml(activeSub.name)} (${escHtml(activeClass.name)})</strong> کے مخصوص لنک سے داخل ہوئے ہیں۔</div>
        </div>
      `;
    }

    // Hero info
    $('examinerHeroTitle').textContent = activeSub.name;
    const metaParts = [escHtml(activeClass.name)];
    if (activeSub.examinerName) metaParts.push('ممتحن: ' + escHtml(activeSub.examinerName));
    metaParts.push(`پاس مارکس: ${activeSub.passMarks || Math.ceil((activeSub.maxMarks * state.settings.passPercentage) / 100)}`);
    $('examinerHeroMeta').innerHTML = metaParts.map((p) => `<span class="hero-meta-chip">${p}</span>`).join('');
    $('examinerMaxBadge').innerHTML = `<span class="label">کل نمبر</span><span class="value">/ ${activeSub.maxMarks}</span>`;

    // Check Subject PIN gate if PIN is set and not yet unlocked
    const needsPin = Boolean(activeSub.pin && String(activeSub.pin).trim()) && !runtime.unlockedSubjectPins.has(activeSub.id);
    if (needsPin && (runtime.isDirectLink || !runtime.adminUnlocked)) {
      $('subjectPinGate').classList.remove('hidden');
      $('examinerEntryContent').classList.add('hidden');
      $('examinerSubmitBar').classList.add('hidden');
      document.body.classList.remove('has-sticky-bar');
      $('subjectPinTitle').textContent = `${activeSub.name} کا پن کوڈ درج کریں`;
      $('subjectPinError').classList.add('hidden');
      $('subjectPinInput').value = '';
      setTimeout(() => $('subjectPinInput').focus(), 40);
      return;
    }

    $('subjectPinGate').classList.add('hidden');
    $('examinerEntryContent').classList.remove('hidden');
    $('examinerSubmitBar').classList.remove('hidden');
    document.body.classList.add('has-sticky-bar');

    // Load buffer if needed
    if (Object.keys(runtime.entryBuffer).length === 0 && getStudents(activeSub.classId).length > 0) {
      loadEntryBufferForSubject(activeSub.id);
    }

    // State notices (Locked / Submitted)
    const noticeArea = $('examinerStateNotice');
    noticeArea.innerHTML = '';
    const subStatus = computeSubjectStatus(activeSub.id);
    if (activeSub.locked) {
      noticeArea.innerHTML = `
        <div class="banner banner-warning">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <div><strong>یہ مضمون مقفل (Locked) ہے:</strong> ناظم نے حتمی منظوری کے بعد ترمیم بند کر دی ہے۔ کسی تبدیلی کے لیے ناظم سے رابطہ کریں۔</div>
        </div>
      `;
    } else if (subStatus.status === 'submitted' && !runtime.hasUnsavedChanges) {
      noticeArea.innerHTML = `
        <div class="banner banner-success">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <div>اس مضمون کے نمبر <strong>${formatDateTimeUr(subStatus.submittedAt)}</strong> کو جمع کروائے جا چکے ہیں۔ آپ ضرورت کے مطابق ترمیم کر کے دوبارہ محفوظ کر سکتے ہیں۔</div>
        </div>
      `;
    }

    renderExaminerRows();
    updateExaminerProgress();
  }

  function renderExaminerRows() {
    const activeSub = getSubjectById(runtime.examinerSubjectId);
    const listEl = $('examinerMarksList');
    if (!activeSub) {
      listEl.innerHTML = '';
      return;
    }

    const students = getStudents(activeSub.classId);
    if (!students.length) {
      listEl.innerHTML = `
        <div class="empty-state">
          <h3>اس درجے میں کوئی طالب علم نہیں</h3>
          <p>پہلے ایڈمن پینل سے طلبہ کے نام شامل کریں۔</p>
        </div>
      `;
      return;
    }

    const query = normalizeDigits(runtime.examinerSearch).toLowerCase();
    const filtered = students.filter((st) => {
      if (!query) return true;
      return (
        st.name.toLowerCase().includes(query) ||
        (st.fatherName && st.fatherName.toLowerCase().includes(query)) ||
        normalizeDigits(st.rollNo).toLowerCase().includes(query)
      );
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-state"><p>اس تلاش کے مطابق کوئی طالب علم نہیں ملا۔</p></div>';
      return;
    }

    const disabledAttr = activeSub.locked ? 'disabled' : '';
    listEl.innerHTML = filtered
      .map((st) => {
        const entry = runtime.entryBuffer[st.id] || { raw: '', absent: false, invalid: null };
        const hasValue = entry.absent || (normalizeDigits(entry.raw) !== '' && !entry.invalid);
        const rowClass = [
          'marks-row',
          entry.invalid ? 'is-invalid' : '',
          entry.absent ? 'is-absent' : '',
          hasValue && !entry.invalid ? 'is-saved' : ''
        ]
          .filter(Boolean)
          .join(' ');

        return `
          <div class="${rowClass}" data-student-id="${escHtml(st.id)}" role="listitem">
            <div class="student-info">
              <div class="student-name-line">
                <span class="roll-pill">${escHtml(st.rollNo)}</span>
                <span class="student-name">${escHtml(st.name)}</span>
              </div>
              ${st.fatherName ? `<div class="student-father">ولدیت: ${escHtml(st.fatherName)}</div>` : ''}
              ${entry.invalid ? `<div class="row-error-text">${escHtml(entry.invalid)}</div>` : ''}
            </div>
            <div class="mark-control">
              <button
                type="button"
                class="absent-toggle ${entry.absent ? 'active' : ''}"
                data-action="toggle-absent"
                data-student-id="${escHtml(st.id)}"
                title="غائب نشان زد کریں"
                aria-pressed="${entry.absent}"
                ${disabledAttr}
              >غائب</button>
              <div class="score-box">
                <input
                  type="text"
                  inputmode="decimal"
                  class="score-input num"
                  data-student-id="${escHtml(st.id)}"
                  value="${entry.absent ? '' : escHtml(entry.raw)}"
                  placeholder="${entry.absent ? 'غ' : '—'}"
                  aria-label="${escHtml(st.name)} کے نمبر"
                  ${activeSub.locked || entry.absent ? 'disabled' : ''}
                />
                <span class="score-max" dir="ltr"><bdi dir="ltr">/ ${activeSub.maxMarks}</bdi></span>
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    // Wire inputs & absent toggles
    qsa('.score-input', listEl).forEach((input) => {
      input.addEventListener('input', (e) => {
        const sid = e.target.dataset.studentId;
        const val = normalizeDigits(e.target.value);
        if (!runtime.entryBuffer[sid]) runtime.entryBuffer[sid] = { raw: '', absent: false, invalid: null };
        runtime.entryBuffer[sid].raw = val;
        runtime.hasUnsavedChanges = true;
        const err = validateBufferRow(sid, activeSub.maxMarks);

        const row = e.target.closest('.marks-row');
        row.classList.toggle('is-invalid', Boolean(err));
        row.classList.toggle('is-saved', !err && val !== '');

        let errEl = qs('.row-error-text', row);
        if (err) {
          if (!errEl) {
            errEl = document.createElement('div');
            errEl.className = 'row-error-text';
            qs('.student-info', row).appendChild(errEl);
          }
          errEl.textContent = err;
        } else if (errEl) {
          errEl.remove();
        }

        saveCurrentDraft(activeSub.id);
        updateExaminerProgress();
      });

      // Jump to next student on Enter key for fast mobile keypad entry
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          const all = qsa('.score-input:not(:disabled)', listEl);
          const idx = all.indexOf(e.target);
          if (idx >= 0 && idx + 1 < all.length) {
            all[idx + 1].focus();
            all[idx + 1].select();
          }
        }
      });
    });

    qsa('[data-action="toggle-absent"]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.studentId;
        if (!runtime.entryBuffer[sid]) runtime.entryBuffer[sid] = { raw: '', absent: false, invalid: null };
        const nextAbsent = !runtime.entryBuffer[sid].absent;
        runtime.entryBuffer[sid].absent = nextAbsent;
        if (nextAbsent) runtime.entryBuffer[sid].invalid = null;
        else validateBufferRow(sid, activeSub.maxMarks);
        runtime.hasUnsavedChanges = true;
        saveCurrentDraft(activeSub.id);
        renderExaminerRows();
        updateExaminerProgress();
      });
    });
  }

  function updateExaminerProgress() {
    const activeSub = getSubjectById(runtime.examinerSubjectId);
    if (!activeSub) return;
    const students = getStudents(activeSub.classId);
    const total = students.length;
    let entered = 0;
    let invalidCount = 0;
    let absentCount = 0;

    students.forEach((st) => {
      const e = runtime.entryBuffer[st.id];
      if (!e) return;
      if (e.invalid) invalidCount++;
      else if (e.absent) {
        entered++;
        absentCount++;
      } else if (normalizeDigits(e.raw) !== '') {
        entered++;
      }
    });

    const pct = total > 0 ? Math.round((entered / total) * 100) : 0;
    $('examinerProgressText').textContent = `${entered} / ${total} طلبہ کے نمبر درج ہوئے${absentCount ? ` (${absentCount} غائب)` : ''}`;
    $('examinerProgressFill').style.width = `${pct}%`;

    const draftBadge = $('examinerDraftBadge');
    if (activeSub.locked) {
      draftBadge.textContent = 'مقفل شدہ';
      draftBadge.className = 'badge badge-warning';
    } else if (invalidCount > 0) {
      draftBadge.textContent = `${invalidCount} غلط اندراج`;
      draftBadge.className = 'badge badge-danger';
    } else if (runtime.hasUnsavedChanges) {
      draftBadge.textContent = 'غیر جمع شدہ تبدیلیاں';
      draftBadge.className = 'badge badge-warning';
    } else {
      draftBadge.textContent = 'محفوظ شدہ';
      draftBadge.className = 'badge badge-success';
    }

    const submitBtn = $('examinerSubmitBtn');
    const statusText = $('stickyStatusText');
    if (activeSub.locked) {
      submitBtn.disabled = true;
      statusText.innerHTML = '<strong>مضمون مقفل ہے</strong> — تبدیلی ممکن نہیں';
    } else if (invalidCount > 0) {
      submitBtn.disabled = false;
      statusText.innerHTML = `<strong style="color: var(--danger);">${invalidCount} غلط نمبر</strong> — جمع کروانے سے پہلے درست کریں`;
    } else {
      submitBtn.disabled = false;
      statusText.innerHTML = `<strong>${entered} / ${total} درج</strong> — حتمی اندراج کے لیے جمع کروائیں دبائیں`;
    }
  }

  function handleExaminerSubmitClick() {
    const activeSub = getSubjectById(runtime.examinerSubjectId);
    const activeCls = getClassById(runtime.examinerClassId);
    if (!activeSub || !activeCls || activeSub.locked) return;

    const students = getStudents(activeSub.classId);
    let invalidCount = 0;
    let enteredCount = 0;
    let absentCount = 0;
    let blankCount = 0;
    let scoreSum = 0;
    let numericCount = 0;
    let highest = 0;

    students.forEach((st) => {
      const e = runtime.entryBuffer[st.id] || { raw: '', absent: false, invalid: null };
      const err = validateBufferRow(st.id, activeSub.maxMarks);
      if (err) {
        invalidCount++;
        return;
      }
      if (e.absent) {
        enteredCount++;
        absentCount++;
      } else if (normalizeDigits(e.raw) !== '') {
        const val = Number(normalizeDigits(e.raw));
        enteredCount++;
        numericCount++;
        scoreSum += val;
        if (val > highest) highest = val;
      } else {
        blankCount++;
      }
    });

    if (invalidCount > 0) {
      renderExaminerRows();
      updateExaminerProgress();
      showToast(`براہِ کرم پہلے ${invalidCount} غلط اندراج درست کریں (زیادہ سے زیادہ ${activeSub.maxMarks})۔`, 'error');
      const firstErr = qs('.marks-row.is-invalid input');
      if (firstErr) firstErr.focus();
      return;
    }

    const avg = numericCount > 0 ? round2(scoreSum / numericCount) : 0;

    openModal({
      title: 'نمبرات جمع کروانے کی تصدیق',
      bodyHtml: `
        <p>کیا آپ واقعی <strong>${escHtml(activeSub.name)} (${escHtml(activeCls.name)})</strong> کے درج ذیل نمبر محفوظ اور جمع کروانا چاہتے ہیں؟</p>
        <div class="confirm-stats">
          <div class="confirm-stat"><span class="k">کل درج شدہ</span><span class="v">${enteredCount} / ${students.length}</span></div>
          <div class="confirm-stat"><span class="k">غائب طلبہ</span><span class="v">${absentCount}</span></div>
          <div class="confirm-stat"><span class="k">اوسط نمبر</span><span class="v">${avg}</span></div>
          <div class="confirm-stat"><span class="k">سب سے زیادہ</span><span class="v">${numericCount ? highest : '—'}</span></div>
        </div>
        ${blankCount > 0 ? `<div class="banner banner-warning"><div><strong>تنبیہ:</strong> ${blankCount} طلبہ کے نمبر ابھی خالی ہیں۔ آپ بعد میں واپس آ کر انہیں بھر سکتے ہیں۔</div></div>` : ''}
      `,
      buttons: [
        {
          text: 'واپس جا کر چیک کریں',
          className: 'btn-secondary'
        },
        {
          text: 'ہاں، محفوظ کریں / جمع کروائیں',
          className: 'btn-primary',
          onClick: (btn) => {
            finalizeExaminerSubmit(activeSub, students, btn);
            return false; // close manually after async completion
          }
        }
      ]
    });
  }

  async function finalizeExaminerSubmit(activeSub, students, btn) {
    const now = new Date().toISOString();
    const entries = {};
    btn.disabled = true;
    btn.textContent = 'محفوظ ہو رہا ہے...';

    students.forEach((st) => {
      const e = runtime.entryBuffer[st.id] || { raw: '', absent: false };
      const cleaned = normalizeDigits(e.raw);
      if (e.absent) {
        entries[st.id] = { score: 0, absent: true, updatedAt: now };
        state.marks[markKey(st.id, activeSub.id)] = entries[st.id];
      } else if (cleaned !== '') {
        entries[st.id] = { score: round2(Number(cleaned)), absent: false, updatedAt: now };
        state.marks[markKey(st.id, activeSub.id)] = entries[st.id];
      } else {
        delete state.marks[markKey(st.id, activeSub.id)];
        entries[st.id] = null;
      }
    });

    state.submissions[activeSub.id] = {
      submitted: true,
      submittedAt: now,
      submittedBy: activeSub.examinerName || ''
    };

    try {
      if (isLiveMode()) {
        runtime.isSyncing = true;
        renderHeader();
        await ExamAPI.saveSubjectMarksRemote(state.settings.apiUrl, state.settings.apiToken, {
          subjectId: activeSub.id,
          examinerName: activeSub.examinerName || '',
          entries,
          submittedAt: now
        });
        state.lastSyncedAt = now;
      }

      persistLocal();
      ExamAPI.clearDraft(activeSub.id);
      runtime.hasUnsavedChanges = false;
      closeModal();
      showToast(
        isLiveMode()
          ? 'نمبرات گوگل شیٹ اور ماسٹر رزلٹ شیٹ میں محفوظ ہو گئے!'
          : 'نمبرات کامیابی سے محفوظ ہو گئے (ماسٹر شیٹ اپڈیٹ ہو گئی)۔',
        'success'
      );
    } catch (err) {
      persistLocal();
      closeModal();
      showToast('مقامی طور پر محفوظ ہو گئے، مگر گوگل شیٹ سنک ناکام: ' + err.message, 'warning');
    } finally {
      runtime.isSyncing = false;
      renderHeader();
      renderExaminerView();
    }
  }

  // ========================================================================
  // ADMIN VIEW (Master Result Sheet + Management)
  // ========================================================================
  function renderAdminView() {
    ensureValidSelections();

    // Update active tab buttons and panels
    qsa('.admin-tab[data-tab]').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.tab === runtime.adminTab);
    });
    qsa('.admin-panel').forEach((panel) => {
      panel.classList.toggle('hidden', panel.dataset.panel !== runtime.adminTab);
    });

    renderHeader();

    if (runtime.adminTab === 'sheet') renderMasterSheetTab();
    else if (runtime.adminTab === 'subjects') renderSubjectsTab();
    else if (runtime.adminTab === 'students') renderStudentsTab();
    else if (runtime.adminTab === 'settings') renderSettingsTab();
  }

  function renderClassPills(containerId, onSelect) {
    const el = $(containerId);
    const classes = getClasses();
    if (!classes.length) {
      el.innerHTML = '<span class="badge badge-neutral">کوئی درجہ نہیں</span>';
      return;
    }
    el.innerHTML = classes
      .map(
        (c) => `<button type="button" class="pill-btn ${c.id === runtime.adminClassId ? 'active' : ''}" data-class-id="${escHtml(c.id)}">${escHtml(c.name)}</button>`
      )
      .join('');
    qsa('[data-class-id]', el).forEach((btn) => {
      btn.addEventListener('click', () => onSelect(btn.dataset.classId));
    });
  }

  // ---------- TAB 1: MASTER RESULT SHEET ----------
  function renderMasterSheetTab() {
    renderClassPills('sheetClassPills', (cid) => {
      runtime.adminClassId = cid;
      renderHeader();
      renderMasterSheetTab();
    });

    const activeCls = getClassById(runtime.adminClassId);
    const summaryEl = $('sheetSummaryStrip');
    const statusStrip = $('subjectStatusStrip');
    const container = $('masterTableContainer');

    if (!activeCls) {
      summaryEl.innerHTML = '';
      statusStrip.innerHTML = '';
      container.innerHTML = '<div class="empty-state"><h3>پہلے کوئی درجہ شامل کریں</h3></div>';
      return;
    }

    $('sheetCardTitle').textContent = `ماسٹر رزلٹ شیٹ — ${activeCls.name}`;
    const result = computeClassResults(activeCls.id);
    const sm = result.summary;

    summaryEl.innerHTML = `
      <div class="summary-cell"><span class="summary-label">کل طلبہ</span><span class="summary-value">${sm.totalStudents}</span></div>
      <div class="summary-cell"><span class="summary-label">کامیاب</span><span class="summary-value is-success">${sm.passedCount}</span></div>
      <div class="summary-cell"><span class="summary-label">ناکام</span><span class="summary-value is-danger">${sm.failedCount}</span></div>
      <div class="summary-cell"><span class="summary-label">کامیابی کا تناسب</span><span class="summary-value is-brand">${sm.passRate.toFixed(1)}%</span></div>
      <div class="summary-cell"><span class="summary-label">اوسط فیصد</span><span class="summary-value">${sm.avgPct.toFixed(2)}%</span></div>
      <div class="summary-cell"><span class="summary-label">سب سے زیادہ نمبر</span><span class="summary-value">${sm.evaluatedCount ? formatScore(sm.highest) : '—'}<small style="font-size:0.75rem;color:var(--ink-muted);"> / ${result.maxTotal}</small></span></div>
    `;

    statusStrip.innerHTML = result.subjects
      .map((sub) => {
        const st = computeSubjectStatus(sub.id);
        return `
          <button type="button" class="sub-chip is-${st.status}" data-lock-toggle="${escHtml(sub.id)}" title="مقفل / کھولنے کے لیے کلک کریں">
            <span class="dot"></span>
            <strong>${escHtml(sub.name)}</strong>
            <span class="num">${st.entered}/${st.total}</span>
            <span style="color:var(--ink-muted);">${st.label}</span>
          </button>
        `;
      })
      .join('');

    qsa('[data-lock-toggle]', statusStrip).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = getSubjectById(btn.dataset.lockToggle);
        if (!sub) return;
        sub.locked = !sub.locked;
        persistLocal();
        showToast(sub.locked ? `${sub.name} مقفل کر دیا گیا۔` : `${sub.name} دوبارہ کھول دیا گیا۔`, 'success');
        renderMasterSheetTab();
      });
    });

    if (!result.rows.length) {
      container.innerHTML = '<div class="empty-state"><h3>اس درجے میں کوئی طالب علم موجود نہیں</h3><p>طلبہ اور درجات ٹیب سے طلبہ شامل کریں۔</p></div>';
      return;
    }

    // Sort rows
    const sortedRows = [...result.rows];
    if (runtime.sheetSort === 'rank') {
      sortedRows.sort((a, b) => {
        if (a.hasAnyEntry !== b.hasAnyEntry) return a.hasAnyEntry ? -1 : 1;
        return b.obtained - a.obtained;
      });
    } else if (runtime.sheetSort === 'name') {
      sortedRows.sort((a, b) => a.student.name.localeCompare(b.student.name, 'ur'));
    } else {
      sortedRows.sort((a, b) => naturalRollCompare(a.student.rollNo, b.student.rollNo));
    }

    const headSubjects = result.subjects
      .map(
        (sub) => `
        <th>
          ${escHtml(sub.name)}${sub.locked ? '<span class="th-lock" title="مقفل">🔒</span>' : ''}
          <span class="th-max">(${sub.maxMarks})</span>
        </th>
      `
      )
      .join('');

    const bodyHtml = sortedRows
      .map((r) => {
        const rankHtml = r.rank
          ? `<span class="rank-badge ${r.rank <= 3 ? 'rank-' + r.rank : ''}">${r.rank}</span>`
          : '<span class="cell-empty">—</span>';

        const subjectCells = result.subjects
          .map((sub) => {
            const sc = r.scores[sub.id];
            if (!sc || sc.status === 'empty') {
              return `<td class="editable-cell cell-empty" data-edit-std="${escHtml(r.student.id)}" data-edit-sub="${escHtml(sub.id)}" title="ترمیم کے لیے کلک کریں">—</td>`;
            }
            if (sc.status === 'absent') {
              return `<td class="editable-cell cell-absent" data-edit-std="${escHtml(r.student.id)}" data-edit-sub="${escHtml(sub.id)}" title="غائب — ترمیم کے لیے کلک کریں">غائب</td>`;
            }
            return `<td class="editable-cell num ${sc.failed ? 'cell-fail' : ''}" data-edit-std="${escHtml(r.student.id)}" data-edit-sub="${escHtml(sub.id)}" title="ترمیم کے لیے کلک کریں">${formatScore(sc.score)}</td>`;
          })
          .join('');

        const statusBadge = !r.hasAnyEntry
          ? '<span class="badge badge-neutral">غیر درج</span>'
          : r.passed
          ? '<span class="badge badge-success">کامیاب</span>'
          : '<span class="badge badge-danger">ناکام</span>';

        return `
          <tr>
            <td>${rankHtml}</td>
            <td class="col-name">
              <span class="td-student-name">${escHtml(r.student.name)}</span>
              <span class="td-student-meta">
                <span class="num">${escHtml(r.student.rollNo)}</span>
                ${r.student.fatherName ? `<span>• ${escHtml(r.student.fatherName)}</span>` : ''}
              </span>
            </td>
            ${subjectCells}
            <td class="num cell-total">${r.hasAnyEntry ? formatScore(r.obtained) : '—'}</td>
            <td class="num">${r.maxTotal}</td>
            <td class="num cell-pct">${r.hasAnyEntry ? formatPct(r.percentage) : '—'}</td>
            <td>${statusBadge}</td>
          </tr>
        `;
      })
      .join('');

    container.innerHTML = `
      <table class="result-table">
        <thead>
          <tr>
            <th>پوزیشن</th>
            <th class="col-name">طالب علم</th>
            ${headSubjects}
            <th>کل حاصل کردہ نمبر</th>
            <th>کل نمبر</th>
            <th>فیصد</th>
            <th>نتیجہ</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    `;

    // Inline admin edit click
    qsa('.editable-cell', container).forEach((td) => {
      td.addEventListener('click', () => {
        openInlineMarkEditModal(td.dataset.editStd, td.dataset.editSub);
      });
    });
  }

  function openInlineMarkEditModal(studentId, subjectId) {
    const st = getStudentById(studentId);
    const sub = getSubjectById(subjectId);
    if (!st || !sub) return;
    const rec = state.marks[markKey(studentId, subjectId)];

    const wrap = document.createElement('div');
    wrap.className = 'stack-sm';
    wrap.innerHTML = `
      <p>طالب علم: <strong>${escHtml(st.name)}</strong> (رول نمبر: <span class="num">${escHtml(st.rollNo)}</span>)<br/>
      مضمون: <strong>${escHtml(sub.name)}</strong> (کل نمبر: <span class="num">${sub.maxMarks}</span>)</p>
      <div class="field">
        <label for="inlineMarkVal">حاصل کردہ نمبر (زیادہ سے زیادہ ${sub.maxMarks})</label>
        <input type="text" inputmode="decimal" id="inlineMarkVal" class="input num" value="${rec && !rec.absent ? formatScore(rec.score) : ''}" ${rec && rec.absent ? 'disabled' : ''} placeholder="مثلاً: 42" />
      </div>
      <label class="checkbox-row">
        <input type="checkbox" id="inlineMarkAbsent" ${rec && rec.absent ? 'checked' : ''} />
        <span>طالب علم غیر حاضر (غائب) تھا</span>
      </label>
      <div class="pin-error hidden" id="inlineMarkErr"></div>
    `;

    const valInput = qs('#inlineMarkVal', wrap);
    const absCheck = qs('#inlineMarkAbsent', wrap);
    absCheck.addEventListener('change', () => {
      valInput.disabled = absCheck.checked;
      if (absCheck.checked) valInput.value = '';
    });

    openModal({
      title: 'نمبر میں ترمیم (ایڈمن)',
      bodyEl: wrap,
      buttons: [
        {
          text: 'نمبر صاف کریں',
          className: 'btn-danger',
          onClick: () => {
            delete state.marks[markKey(studentId, subjectId)];
            persistLocal();
            renderMasterSheetTab();
            showToast('اندراج صاف کر دیا گیا۔', 'success');
          }
        },
        { text: 'منسوخ', className: 'btn-secondary' },
        {
          text: 'محفوظ کریں',
          className: 'btn-primary',
          onClick: () => {
            const errEl = qs('#inlineMarkErr', wrap);
            errEl.classList.add('hidden');
            const now = new Date().toISOString();
            if (absCheck.checked) {
              state.marks[markKey(studentId, subjectId)] = { score: 0, absent: true, updatedAt: now };
            } else {
              const cleaned = normalizeDigits(valInput.value);
              if (cleaned === '') {
                delete state.marks[markKey(studentId, subjectId)];
              } else if (!/^\d+(\.\d{1,2})?$/.test(cleaned) || Number(cleaned) > Number(sub.maxMarks)) {
                errEl.textContent = `براہِ کرم 0 سے ${sub.maxMarks} کے درمیان درست نمبر درج کریں۔`;
                errEl.classList.remove('hidden');
                return false;
              } else {
                state.marks[markKey(studentId, subjectId)] = { score: round2(Number(cleaned)), absent: false, updatedAt: now };
              }
            }
            persistLocal();
            renderMasterSheetTab();
            showToast('نمبر اپڈیٹ کر دیے گئے۔', 'success');
          }
        }
      ]
    });
  }

  // ---------- TAB 2: SUBJECTS & EXAMINER LINKS ----------
  function buildSubjectShareLink(sub) {
    const base = window.location.href.split('?')[0].split('#')[0];
    const url = new URL(base);
    url.searchParams.set('class', sub.classId);
    url.searchParams.set('subject', sub.id);
    if (isLiveMode()) {
      url.searchParams.set('api', state.settings.apiUrl.trim());
      if (state.settings.apiToken) {
        url.searchParams.set('token', state.settings.apiToken.trim());
      }
    }
    return url.toString();
  }

  function buildWhatsAppMessage(sub, cls) {
    const link = buildSubjectShareLink(sub);
    const lines = [
      `السلام علیکم ${sub.examinerName || 'محترم استاد'}!`,
      `${state.settings.institutionName} — ${state.settings.examName} ${state.settings.academicYear}`,
      '',
      `درجہ: ${cls ? cls.name : ''}`,
      `مضمون: ${sub.name}`,
      `کل نمبر: ${sub.maxMarks}`,
    ];
    if (sub.pin) {
      lines.push(`پن کوڈ: ${sub.pin}`);
    }
    lines.push('', 'نمبر درج کرنے کے لیے درج ذیل لنک کھولیں:', link);
    return lines.join('\n');
  }

  function renderSubjectsTab() {
    renderClassPills('subjectsClassPills', (cid) => {
      runtime.adminClassId = cid;
      renderSubjectsTab();
    });

    const activeCls = getClassById(runtime.adminClassId);
    const listEl = $('subjectsList');
    if (!activeCls) {
      listEl.innerHTML = '<div class="empty-state"><p>پہلے کوئی درجہ شامل کریں۔</p></div>';
      return;
    }

    const subs = getSubjects(activeCls.id);
    if (!subs.length) {
      listEl.innerHTML = '<div class="empty-state"><h3>کوئی مضمون موجود نہیں</h3><p>اوپر "+ نیا مضمون" بٹن سے مضامین شامل کریں۔</p></div>';
      return;
    }

    listEl.innerHTML = subs
      .map((sub) => {
        const st = computeSubjectStatus(sub.id);
        const badgeClass =
          st.status === 'locked'
            ? 'badge-warning'
            : st.status === 'submitted'
            ? 'badge-success'
            : st.status === 'partial'
            ? 'badge-brand'
            : 'badge-neutral';
        const waUrl = 'https://wa.me/?text=' + encodeURIComponent(buildWhatsAppMessage(sub, activeCls));

        return `
          <div class="item-row">
            <div class="item-main">
              <div class="item-title">
                <span>${escHtml(sub.name)}</span>
                <span class="badge ${badgeClass}">${st.label} (${st.entered}/${st.total})</span>
              </div>
              <div class="item-meta">
                <span>کل نمبر: <strong class="num">${sub.maxMarks}</strong></span>
                <span>پاس مارکس: <strong class="num">${sub.passMarks || Math.ceil((sub.maxMarks * state.settings.passPercentage) / 100)}</strong></span>
                <span>ممتحن: <strong>${escHtml(sub.examinerName || 'مقرر نہیں')}</strong></span>
                <span>پن کوڈ: <strong class="num">${sub.pin ? escHtml(sub.pin) : 'بغیر پن'}</strong></span>
              </div>
            </div>
            <div class="item-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-copy-link="${escHtml(sub.id)}">لنک کاپی</button>
              <a href="${escHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-sm">واٹس ایپ</a>
              <button type="button" class="btn btn-secondary btn-sm" data-open-sub="${escHtml(sub.id)}">کھول کر دیکھیں</button>
              <button type="button" class="btn ${sub.locked ? 'btn-warning' : 'btn-secondary'} btn-sm" data-toggle-lock="${escHtml(sub.id)}">
                ${sub.locked ? 'ان لاک کریں' : 'مقفل کریں'}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-edit-sub="${escHtml(sub.id)}">ترمیم</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-sub="${escHtml(sub.id)}">حذف</button>
            </div>
          </div>
        `;
      })
      .join('');

    qsa('[data-copy-link]', listEl).forEach((btn) => {
      btn.addEventListener('click', async () => {
        const sub = getSubjectById(btn.dataset.copyLink);
        if (!sub) return;
        const ok = await copyToClipboard(buildSubjectShareLink(sub));
        showToast(ok ? `${sub.name} کا مخصوص لنک کاپی ہو گیا!` : 'لنک کاپی نہیں ہو سکا۔', ok ? 'success' : 'error');
      });
    });

    qsa('[data-open-sub]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = getSubjectById(btn.dataset.openSub);
        if (!sub) return;
        runtime.examinerClassId = sub.classId;
        runtime.examinerSubjectId = sub.id;
        runtime.unlockedSubjectPins.add(sub.id);
        runtime.mode = 'examiner';
        loadEntryBufferForSubject(sub.id);
        switchView();
      });
    });

    qsa('[data-toggle-lock]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = getSubjectById(btn.dataset.toggleLock);
        if (!sub) return;
        sub.locked = !sub.locked;
        persistLocal();
        renderSubjectsTab();
        showToast(sub.locked ? `${sub.name} مقفل کر دیا گیا۔` : `${sub.name} دوبارہ کھول دیا گیا۔`, 'success');
      });
    });

    qsa('[data-edit-sub]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => openSubjectFormModal(getSubjectById(btn.dataset.editSub)));
    });

    qsa('[data-del-sub]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = getSubjectById(btn.dataset.delSub);
        if (!sub) return;
        openModal({
          title: 'مضمون حذف کریں',
          bodyHtml: `<p>کیا آپ واقعی <strong>${escHtml(sub.name)}</strong> اور اس میں درج شدہ تمام نمبرز حذف کرنا چاہتے ہیں؟</p>`,
          buttons: [
            { text: 'منسوخ', className: 'btn-secondary' },
            {
              text: 'حذف کریں',
              className: 'btn-danger-solid',
              onClick: () => {
                state.subjects = state.subjects.filter((s) => s.id !== sub.id);
                Object.keys(state.marks).forEach((k) => {
                  if (k.endsWith('__' + sub.id)) delete state.marks[k];
                });
                delete state.submissions[sub.id];
                persistLocal();
                renderSubjectsTab();
                showToast('مضمون حذف کر دیا گیا۔', 'success');
              }
            }
          ]
        });
      });
    });
  }

  function openSubjectFormModal(existing = null) {
    const activeCls = getClassById(runtime.adminClassId);
    if (!activeCls && !existing) return;

    const wrap = document.createElement('div');
    wrap.className = 'stack-sm';
    wrap.innerHTML = `
      <div class="field">
        <label for="subNameInp">مضمون کا نام *</label>
        <input type="text" id="subNameInp" class="input" value="${existing ? escHtml(existing.name) : ''}" placeholder="مثلاً: ترجمہ قرآن، عربی، ریاضی" />
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="subMaxInp">کل نمبر *</label>
          <input type="number" id="subMaxInp" class="input num" min="1" max="1000" value="${existing ? existing.maxMarks : 100}" />
        </div>
        <div class="field">
          <label for="subPassInp">پاس مارکس</label>
          <input type="number" id="subPassInp" class="input num" min="0" max="1000" value="${existing ? existing.passMarks : 33}" />
        </div>
      </div>
      <div class="form-grid">
        <div class="field">
          <label for="subExaminerInp">متعلقہ استاد / ممتحن</label>
          <input type="text" id="subExaminerInp" class="input" value="${existing ? escHtml(existing.examinerName || '') : ''}" placeholder="مثلاً: مولانا احمد رضا" />
        </div>
        <div class="field">
          <label for="subPinInp">مخصوص پن کوڈ (اختیاری)</label>
          <input type="text" id="subPinInp" class="input num" value="${existing ? escHtml(existing.pin || '') : ''}" placeholder="خالی چھوڑیں اگر پن نہیں چاہیے" />
        </div>
      </div>
      <div class="pin-error hidden" id="subFormErr"></div>
    `;

    openModal({
      title: existing ? 'مضمون میں ترمیم' : `نیا مضمون شامل کریں (${activeCls.name})`,
      bodyEl: wrap,
      buttons: [
        { text: 'منسوخ', className: 'btn-secondary' },
        {
          text: existing ? 'اپڈیٹ کریں' : 'شامل کریں',
          className: 'btn-primary',
          onClick: () => {
            const name = qs('#subNameInp', wrap).value.trim();
            const maxMarks = Number(normalizeDigits(qs('#subMaxInp', wrap).value));
            const passMarks = Number(normalizeDigits(qs('#subPassInp', wrap).value)) || 0;
            const examinerName = qs('#subExaminerInp', wrap).value.trim();
            const pin = normalizeDigits(qs('#subPinInp', wrap).value).trim();
            const errEl = qs('#subFormErr', wrap);

            if (!name || !Number.isFinite(maxMarks) || maxMarks <= 0) {
              errEl.textContent = 'مضمون کا نام اور درست کل نمبر لکھیں۔';
              errEl.classList.remove('hidden');
              return false;
            }
            if (existing) {
              existing.name = name;
              existing.maxMarks = maxMarks;
              existing.passMarks = Math.min(passMarks, maxMarks);
              existing.examinerName = examinerName;
              existing.pin = pin;
            } else {
              const clsSubs = getSubjects(activeCls.id);
              state.subjects.push({
                id: genId('sub'),
                classId: activeCls.id,
                name,
                maxMarks,
                passMarks: Math.min(passMarks, maxMarks),
                examinerName,
                pin,
                locked: false,
                order: clsSubs.length + 1
              });
            }
            persistLocal();
            renderSubjectsTab();
            showToast(existing ? 'مضمون اپڈیٹ ہو گیا۔' : 'نیا مضمون شامل کر دیا گیا۔', 'success');
          }
        }
      ]
    });
  }

  // ---------- TAB 3: STUDENTS & CLASSES ----------
  function renderStudentsTab() {
    renderClassPills('studentsClassPills', (cid) => {
      runtime.adminClassId = cid;
      renderStudentsTab();
    });

    const activeCls = getClassById(runtime.adminClassId);
    const listEl = $('studentsList');
    if (!activeCls) {
      $('studentsCardTitle').textContent = 'طلبہ کی فہرست';
      listEl.innerHTML = '<div class="empty-state"><p>پہلے "درجات منظم کریں" سے درجہ شامل کریں۔</p></div>';
      return;
    }

    const students = getStudents(activeCls.id);
    const query = normalizeDigits(runtime.adminStudentSearch).toLowerCase();
    const filtered = students.filter((st) => {
      if (!query) return true;
      return (
        st.name.toLowerCase().includes(query) ||
        (st.fatherName && st.fatherName.toLowerCase().includes(query)) ||
        normalizeDigits(st.rollNo).toLowerCase().includes(query)
      );
    });

    $('studentsCardTitle').textContent = `طلبہ کی فہرست — ${activeCls.name} (${students.length} طلبہ)`;
    if (!filtered.length) {
      listEl.innerHTML = '<div class="empty-state"><h3>کوئی طالب علم نہیں ملا</h3><p>اوپر "+ نیا طالب علم" یا "ایک ساتھ طلبہ شامل کریں" بٹن استعمال کریں۔</p></div>';
      return;
    }

    listEl.innerHTML = filtered
      .map(
        (st) => `
        <div class="item-row">
          <div class="item-main">
            <div class="item-title">
              <span class="roll-pill">${escHtml(st.rollNo)}</span>
              <span>${escHtml(st.name)}</span>
            </div>
            ${st.fatherName ? `<div class="item-meta">ولدیت: ${escHtml(st.fatherName)}</div>` : ''}
          </div>
          <div class="item-actions">
            <button type="button" class="btn btn-ghost btn-sm" data-edit-std="${escHtml(st.id)}">ترمیم</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-std="${escHtml(st.id)}">حذف</button>
          </div>
        </div>
      `
      )
      .join('');

    qsa('[data-edit-std]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => openStudentFormModal(getStudentById(btn.dataset.editStd)));
    });

    qsa('[data-del-std]', listEl).forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = getStudentById(btn.dataset.delStd);
        if (!st) return;
        openModal({
          title: 'طالب علم حذف کریں',
          bodyHtml: `<p>کیا آپ واقعی <strong>${escHtml(st.name)}</strong> اور اس کے تمام نمبرز حذف کرنا چاہتے ہیں؟</p>`,
          buttons: [
            { text: 'منسوخ', className: 'btn-secondary' },
            {
              text: 'حذف کریں',
              className: 'btn-danger-solid',
              onClick: () => {
                state.students = state.students.filter((s) => s.id !== st.id);
                Object.keys(state.marks).forEach((k) => {
                  if (k.startsWith(st.id + '__')) delete state.marks[k];
                });
                persistLocal();
                renderStudentsTab();
                showToast('طالب علم حذف کر دیا گیا۔', 'success');
              }
            }
          ]
        });
      });
    });
  }

  function suggestNextRollNo(classId) {
    const sts = getStudents(classId);
    if (!sts.length) return '101';
    const nums = sts.map((s) => parseInt(normalizeDigits(s.rollNo), 10)).filter((n) => !Number.isNaN(n));
    return nums.length ? String(Math.max(...nums) + 1) : String(sts.length + 1);
  }

  function openStudentFormModal(existing = null) {
    const activeCls = getClassById(runtime.adminClassId);
    if (!activeCls && !existing) return;

    const wrap = document.createElement('div');
    wrap.className = 'stack-sm';
    wrap.innerHTML = `
      <div class="field">
        <label for="stdRollInp">رول نمبر *</label>
        <input type="text" id="stdRollInp" class="input num" value="${existing ? escHtml(existing.rollNo) : suggestNextRollNo(activeCls.id)}" />
      </div>
      <div class="field">
        <label for="stdNameInp">طالب علم کا نام *</label>
        <input type="text" id="stdNameInp" class="input" value="${existing ? escHtml(existing.name) : ''}" placeholder="مثلاً: محمد عبداللہ" />
      </div>
      <div class="field">
        <label for="stdFatherInp">ولدیت</label>
        <input type="text" id="stdFatherInp" class="input" value="${existing ? escHtml(existing.fatherName || '') : ''}" placeholder="مثلاً: محمد اسماعیل" />
      </div>
      <div class="pin-error hidden" id="stdFormErr"></div>
    `;

    openModal({
      title: existing ? 'طالب علم کے کوائف میں ترمیم' : `نیا طالب علم (${activeCls.name})`,
      bodyEl: wrap,
      buttons: [
        { text: 'منسوخ', className: 'btn-secondary' },
        {
          text: existing ? 'اپڈیٹ کریں' : 'شامل کریں',
          className: 'btn-primary',
          onClick: () => {
            const rollNo = normalizeDigits(qs('#stdRollInp', wrap).value).trim();
            const name = qs('#stdNameInp', wrap).value.trim();
            const fatherName = qs('#stdFatherInp', wrap).value.trim();
            const errEl = qs('#stdFormErr', wrap);
            if (!rollNo || !name) {
              errEl.textContent = 'رول نمبر اور نام درج کرنا ضروری ہے۔';
              errEl.classList.remove('hidden');
              return false;
            }
            if (existing) {
              existing.rollNo = rollNo;
              existing.name = name;
              existing.fatherName = fatherName;
            } else {
              state.students.push({
                id: genId('std'),
                classId: activeCls.id,
                rollNo,
                name,
                fatherName,
                order: getStudents(activeCls.id).length + 1
              });
            }
            persistLocal();
            renderStudentsTab();
            showToast(existing ? 'کوائف محفوظ ہو گئے۔' : 'طالب علم شامل کر دیا گیا۔', 'success');
          }
        }
      ]
    });
  }

  function openBulkAddStudentsModal() {
    const activeCls = getClassById(runtime.adminClassId);
    if (!activeCls) return;
    const wrap = document.createElement('div');
    wrap.className = 'stack-sm';
    wrap.innerHTML = `
      <p>ہر لائن پر ایک طالب علم لکھیں۔ آپ صرف <strong>نام</strong> یا <strong>نام، ولدیت</strong> لکھ سکتے ہیں۔ رول نمبر خودکار ترتیب سے بن جائیں گے۔</p>
      <textarea id="bulkStudentsArea" class="textarea" placeholder="محمد زبیر، رشید احمد&#10;حافظ عبداللہ، فاروق احمد&#10;سلمان خان"></textarea>
    `;

    openModal({
      title: `ایک ساتھ طلبہ شامل کریں (${activeCls.name})`,
      bodyEl: wrap,
      buttons: [
        { text: 'منسوخ', className: 'btn-secondary' },
        {
          text: 'سب شامل کریں',
          className: 'btn-primary',
          onClick: () => {
            const lines = qs('#bulkStudentsArea', wrap)
              .value.split(/\r?\n/)
              .map((l) => l.trim())
              .filter(Boolean);
            if (!lines.length) {
              showToast('براہِ کرم کم از کم ایک نام لکھیں۔', 'warning');
              return false;
            }
            let nextNum = parseInt(suggestNextRollNo(activeCls.id), 10) || 101;
            lines.forEach((line) => {
              const parts = line.split(/[،,]/).map((p) => p.trim()).filter(Boolean);
              const name = parts[0];
              const fatherName = parts[1] || '';
              if (!name) return;
              state.students.push({
                id: genId('std'),
                classId: activeCls.id,
                rollNo: String(nextNum++),
                name,
                fatherName,
                order: state.students.length + 1
              });
            });
            persistLocal();
            renderStudentsTab();
            showToast(`${lines.length} طلبہ کامیابی سے شامل کر دیے گئے!`, 'success');
          }
        }
      ]
    });
  }

  function openManageClassesModal() {
    const wrap = document.createElement('div');
    wrap.className = 'stack-md';

    function redraw() {
      const classes = getClasses();
      wrap.innerHTML = `
        <div class="item-list" style="border: 1px solid var(--border-subtle); border-radius: var(--radius-md); overflow: hidden;">
          ${classes
            .map(
              (c) => `
              <div class="item-row" style="padding: 10px 14px;">
                <strong>${escHtml(c.name)}</strong>
                <div class="item-actions">
                  <span class="badge badge-neutral">${getStudents(c.id).length} طلبہ / ${getSubjects(c.id).length} مضامین</span>
                  <button type="button" class="btn btn-danger btn-sm" data-rm-cls="${escHtml(c.id)}">حذف</button>
                </div>
              </div>
            `
            )
            .join('') || '<div class="empty-state"><p>کوئی درجہ موجود نہیں</p></div>'}
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <input type="text" id="newClassNameInp" class="input" placeholder="نئے درجے کا نام (مثلاً: درجہ ثالثہ / کلاس ششم)" />
          <button type="button" id="addNewClassExecBtn" class="btn btn-primary">شامل</button>
        </div>
      `;

      qs('#addNewClassExecBtn', wrap).addEventListener('click', () => {
        const name = qs('#newClassNameInp', wrap).value.trim();
        if (!name) return;
        const newCls = { id: genId('cls'), name, order: state.classes.length + 1 };
        state.classes.push(newCls);
        runtime.adminClassId = newCls.id;
        persistLocal();
        redraw();
        renderStudentsTab();
        showToast(`"${name}" شامل کر دیا گیا۔`, 'success');
      });

      qsa('[data-rm-cls]', wrap).forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = btn.dataset.rmCls;
          if (state.classes.length <= 1) {
            showToast('کم از کم ایک درجہ رہنا ضروری ہے۔', 'warning');
            return;
          }
          state.classes = state.classes.filter((c) => c.id !== cid);
          const removedSubIds = new Set(state.subjects.filter((s) => s.classId === cid).map((s) => s.id));
          state.subjects = state.subjects.filter((s) => s.classId !== cid);
          state.students = state.students.filter((s) => s.classId !== cid);
          Object.keys(state.marks).forEach((k) => {
            const [, subId] = k.split('__');
            if (removedSubIds.has(subId)) delete state.marks[k];
          });
          ensureValidSelections();
          persistLocal();
          redraw();
          renderStudentsTab();
          showToast('درجہ حذف کر دیا گیا۔', 'success');
        });
      });
    }

    redraw();
    openModal({
      title: 'درجات / کلاسز منظم کریں',
      bodyEl: wrap,
      buttons: [{ text: 'بند کریں', className: 'btn-primary' }]
    });
  }

  // ---------- TAB 4: DATA SYNC & SETTINGS ----------
  function renderSettingsTab() {
    $('setInstitutionName').value = state.settings.institutionName || '';
    $('setExamName').value = state.settings.examName || '';
    $('setAcademicYear').value = state.settings.academicYear || '';
    $('setPassPct').value = state.settings.passPercentage || 33;
    $('setAdminPin').value = state.settings.adminPin || '1234';
    $('setRequireAllSubjects').checked = Boolean(state.settings.requireAllSubjectsPass);
    $('setApiUrl').value = state.settings.apiUrl || '';
    $('setApiToken').value = state.settings.apiToken || '';
    $('lastSyncText').textContent = 'آخری سنک: ' + formatDateTimeUr(state.lastSyncedAt);

    const banner = $('syncInfoBanner');
    if (isLiveMode()) {
      banner.className = 'banner banner-success';
      banner.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
        <div><strong>گوگل شیٹ لائیو موڈ فعال ہے!</strong> اساتذہ کے موبائل سے جمع کروائے گئے نمبرز سیدھے گوگل شیٹ میں محفوظ ہوتے ہیں۔</div>
      `;
    } else {
      banner.className = 'banner banner-warning';
      banner.innerHTML = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
        <div>اس وقت <strong>ڈیمو موڈ (localStorage)</strong> فعال ہے۔ گوگل شیٹ لنک لگانے پر اساتذہ کے موبائل سے نمبرز فوراً ماسٹر شیٹ پر آئیں گے۔</div>
      `;
    }
  }

  async function pullLatestFromSheet() {
    if (!isLiveMode()) {
      showToast('پہلے گوگل شیٹس کا Web App URL محفوظ کریں۔', 'warning');
      return;
    }
    try {
      runtime.isSyncing = true;
      renderHeader();
      const apiUrl = state.settings.apiUrl;
      const apiToken = state.settings.apiToken;
      const remote = await ExamAPI.remoteGetAll(apiUrl, apiToken);
      remote.settings.apiUrl = apiUrl;
      remote.settings.apiToken = apiToken;
      remote.settings.fontStyle = state.settings.fontStyle;
      remote.lastSyncedAt = new Date().toISOString();
      state = remote;
      persistLocal();
      ensureValidSelections();
      showToast('گوگل شیٹ سے تازہ ڈیٹا موصول ہو گیا!', 'success');
    } catch (err) {
      showToast('سنک ناکام: ' + err.message, 'error');
    } finally {
      runtime.isSyncing = false;
      renderHeader();
      if (runtime.mode === 'admin') renderAdminView();
      else renderExaminerView();
    }
  }

  // ========================================================================
  // EXPORTS: CSV (UTF-8 BOM), Print/PDF, and Plain Text for InPage
  // ========================================================================
  function csvCell(v) {
    const s = String(v == null ? '' : v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function exportCsvForActiveClass() {
    const activeCls = getClassById(runtime.adminClassId);
    if (!activeCls) return;
    const result = computeClassResults(activeCls.id);
    if (!result.rows.length) {
      showToast('ایکسپورٹ کرنے کے لیے کوئی طالب علم موجود نہیں۔', 'warning');
      return;
    }

    const header = [
      'پوزیشن',
      'رول نمبر',
      'نام طالب علم',
      'ولدیت',
      ...result.subjects.map((s) => `${s.name} (${s.maxMarks})`),
      'کل حاصل کردہ نمبر',
      'کل نمبر',
      'فیصد',
      'نتیجہ'
    ];

    const lines = [header.map(csvCell).join(',')];
    result.rows.forEach((r) => {
      const subCols = result.subjects.map((s) => {
        const sc = r.scores[s.id];
        if (!sc || sc.status === 'empty') return '';
        if (sc.status === 'absent') return 'غائب';
        return formatScore(sc.score);
      });
      lines.push(
        [
          r.rank || '',
          r.student.rollNo,
          r.student.name,
          r.student.fatherName || '',
          ...subCols,
          r.hasAnyEntry ? formatScore(r.obtained) : '',
          r.maxTotal,
          r.hasAnyEntry ? formatPct(r.percentage) : '',
          !r.hasAnyEntry ? 'غیر درج' : r.passed ? 'کامیاب' : 'ناکام'
        ]
          .map(csvCell)
          .join(',')
      );
    });

    // UTF-8 BOM ensures Microsoft Excel opens Urdu script cleanly without garbling
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `result-${activeCls.name.replace(/\s+/g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('CSV / Excel فائل ڈاؤن لوڈ ہو گئی (اردو UTF-8 کے ساتھ)۔', 'success');
  }

  /**
   * Generate strictly plain text lines (NO HTML tables, NO emojis, NO box-drawing characters)
   * so results paste cleanly into InPage 3 (Unicode).
   */
  function generateInPagePlainText(activeCls, format) {
    const result = computeClassResults(activeCls.id);
    const sorted = [...result.rows].sort((a, b) => naturalRollCompare(a.student.rollNo, b.student.rollNo));
    const lines = [
      `${state.settings.institutionName}`,
      `${state.settings.examName} ${state.settings.academicYear} - ${activeCls.name}`,
      ''
    ];

    if (format === 'detailed') {
      sorted.forEach((r) => {
        const subText = result.subjects
          .map((s) => {
            const sc = r.scores[s.id];
            const val = !sc || sc.status === 'empty' ? '-' : sc.status === 'absent' ? 'غائب' : formatScore(sc.score);
            return `${s.name}: ${val}/${s.maxMarks}`;
          })
          .join(' | ');
        const status = !r.hasAnyEntry ? 'غیر درج' : r.passed ? 'کامیاب' : 'ناکام';
        const pct = r.hasAnyEntry ? formatPct(r.percentage) : '-';
        const tot = r.hasAnyEntry ? `${formatScore(r.obtained)}/${r.maxTotal}` : `-/${r.maxTotal}`;
        lines.push(`${r.student.rollNo} - ${r.student.name}${r.student.fatherName ? ' ولد ' + r.student.fatherName : ''}`);
        lines.push(`${subText}`);
        lines.push(`کل حاصل کردہ: ${tot} | فیصد: ${pct} | نتیجہ: ${status}${r.rank ? ' | پوزیشن: ' + r.rank : ''}`);
        lines.push('');
      });
    } else if (format === 'compact') {
      sorted.forEach((r) => {
        const status = !r.hasAnyEntry ? 'غیر درج' : r.passed ? 'کامیاب' : 'ناکام';
        const pct = r.hasAnyEntry ? formatPct(r.percentage) : '-';
        const tot = r.hasAnyEntry ? `${formatScore(r.obtained)}/${r.maxTotal}` : `-/${r.maxTotal}`;
        lines.push(
          `${r.student.rollNo} - ${r.student.name}${r.student.fatherName ? ' بن ' + r.student.fatherName : ''} - ${tot} - ${pct} - ${status}`
        );
      });
    } else {
      // Tab-separated plain text
      lines.push(
        ['رول نمبر', 'نام', ...result.subjects.map((s) => `${s.name}(${s.maxMarks})`), 'حاصل کردہ', 'کل نمبر', 'فیصد', 'نتیجہ'].join('\t')
      );
      sorted.forEach((r) => {
        const subVals = result.subjects.map((s) => {
          const sc = r.scores[s.id];
          if (!sc || sc.status === 'empty') return '-';
          return sc.status === 'absent' ? 'غائب' : formatScore(sc.score);
        });
        const status = !r.hasAnyEntry ? 'غیر درج' : r.passed ? 'کامیاب' : 'ناکام';
        lines.push(
          [
            r.student.rollNo,
            r.student.name,
            ...subVals,
            r.hasAnyEntry ? formatScore(r.obtained) : '-',
            r.maxTotal,
            r.hasAnyEntry ? formatPct(r.percentage) : '-',
            status
          ].join('\t')
        );
      });
    }

    return lines.join('\n').trim();
  }

  function openInPageExportModal() {
    const activeCls = getClassById(runtime.adminClassId);
    if (!activeCls) return;

    const wrap = document.createElement('div');
    wrap.className = 'stack-sm';
    wrap.innerHTML = `
      <p>ان پیج (InPage 3 Unicode) میں سیدھا پیسٹ کرنے کے لیے سادہ متن تیار ہے۔ کوئی پیچیدہ HTML ٹیبل یا علامت شامل نہیں ہے۔</p>
      <div class="class-pills" id="inPageFormatPills">
        <button type="button" class="pill-btn active" data-fmt="detailed">مکمل تفصیلی</button>
        <button type="button" class="pill-btn" data-fmt="compact">مختصر ایک لائن</button>
        <button type="button" class="pill-btn" data-fmt="tsv">ٹیب سے جدا (Tab)</button>
      </div>
      <textarea id="inPageTextArea" class="inpage-preview" readonly></textarea>
      <p class="field-hint">کاپی کرنے کے بعد InPage 3 میں <code>Ctrl+V</code> دبائیں۔</p>
    `;

    const ta = qs('#inPageTextArea', wrap);
    let currentFmt = 'detailed';
    ta.value = generateInPagePlainText(activeCls, currentFmt);

    qsa('[data-fmt]', wrap).forEach((btn) => {
      btn.addEventListener('click', () => {
        currentFmt = btn.dataset.fmt;
        qsa('[data-fmt]', wrap).forEach((b) => b.classList.toggle('active', b === btn));
        ta.value = generateInPagePlainText(activeCls, currentFmt);
      });
    });

    openModal({
      title: `ان پیج کے لیے سادہ فہرست — ${activeCls.name}`,
      bodyEl: wrap,
      large: true,
      buttons: [
        { text: 'بند کریں', className: 'btn-secondary' },
        {
          text: 'مکمل فہرست کاپی کریں',
          className: 'btn-primary',
          onClick: async () => {
            const ok = await copyToClipboard(ta.value);
            if (!ok) {
              ta.select();
              showToast('براہِ کرم Ctrl+C دبا کر کاپی کریں۔', 'warning');
              return false;
            }
            showToast('ان پیج کے لیے سادہ فہرست کاپی ہو گئی!', 'success');
          }
        }
      ]
    });
  }

  // ========================================================================
  // EVENT WIRING & INITIALIZATION
  // ========================================================================
  function bindEvents() {
    // Top mode switch
    $('navExaminerBtn').addEventListener('click', () => {
      runtime.mode = 'examiner';
      loadEntryBufferForSubject(runtime.examinerSubjectId);
      switchView();
    });

    $('navAdminBtn').addEventListener('click', () => {
      runtime.mode = 'admin';
      switchView();
    });

    // Font toggle (Naskh <-> Nastaliq)
    $('fontToggleBtn').addEventListener('click', () => {
      state.settings.fontStyle = state.settings.fontStyle === 'nastaliq' ? 'naskh' : 'nastaliq';
      persistLocal();
      renderHeader();
    });

    // Examiner class/subject changes
    $('examinerClassSelect').addEventListener('change', (e) => {
      runtime.examinerClassId = e.target.value;
      const subs = getSubjects(runtime.examinerClassId);
      runtime.examinerSubjectId = subs.length ? subs[0].id : null;
      runtime.examinerSearch = '';
      $('examinerSearchInput').value = '';
      loadEntryBufferForSubject(runtime.examinerSubjectId);
      renderExaminerView();
    });

    $('examinerSubjectSelect').addEventListener('change', (e) => {
      runtime.examinerSubjectId = e.target.value;
      runtime.examinerSearch = '';
      $('examinerSearchInput').value = '';
      loadEntryBufferForSubject(runtime.examinerSubjectId);
      renderExaminerView();
    });

    $('examinerSearchInput').addEventListener('input', (e) => {
      runtime.examinerSearch = e.target.value;
      renderExaminerRows();
    });

    $('examinerSubmitBtn').addEventListener('click', handleExaminerSubmitClick);

    // Subject PIN Gate
    $('subjectPinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const sub = getSubjectById(runtime.examinerSubjectId);
      if (!sub) return;
      const entered = normalizeDigits($('subjectPinInput').value).trim();
      if (entered === String(sub.pin).trim()) {
        runtime.unlockedSubjectPins.add(sub.id);
        loadEntryBufferForSubject(sub.id);
        renderExaminerView();
      } else {
        $('subjectPinError').classList.remove('hidden');
      }
    });

    // Admin PIN Login
    $('adminPinForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const entered = normalizeDigits($('adminPinInput').value).trim();
      if (entered === String(state.settings.adminPin || '1234').trim()) {
        runtime.adminUnlocked = true;
        sessionStorage.setItem('urdu_exam_admin_unlocked', '1');
        switchView();
      } else {
        $('adminPinError').classList.remove('hidden');
      }
    });

    // Admin logout
    $('adminLogoutBtn').addEventListener('click', () => {
      runtime.adminUnlocked = false;
      sessionStorage.removeItem('urdu_exam_admin_unlocked');
      runtime.mode = 'examiner';
      switchView();
      showToast('ایڈمن پینل سے لاگ آؤٹ ہو گئے۔', 'info');
    });

    // Admin Tabs
    qsa('.admin-tab[data-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        runtime.adminTab = tab.dataset.tab;
        renderAdminView();
      });
    });

    // Master sheet toolbar
    $('sheetSortSelect').addEventListener('change', (e) => {
      runtime.sheetSort = e.target.value;
      renderMasterSheetTab();
    });
    $('syncRefreshBtn').addEventListener('click', () => {
      if (isLiveMode()) pullLatestFromSheet();
      else {
        state = ExamAPI.loadLocalState();
        renderMasterSheetTab();
        showToast('ماسٹر شیٹ تازہ کر دی گئی۔', 'success');
      }
    });
    $('exportCsvBtn').addEventListener('click', exportCsvForActiveClass);
    $('printSheetBtn').addEventListener('click', () => window.print());
    $('openInPageExportBtn').addEventListener('click', openInPageExportModal);

    // Subjects tab buttons
    $('addSubjectBtn').addEventListener('click', () => openSubjectFormModal(null));
    $('lockAllSubjectsBtn').addEventListener('click', () => {
      getSubjects(runtime.adminClassId).forEach((s) => (s.locked = true));
      persistLocal();
      renderSubjectsTab();
      showToast('اس درجے کے تمام مضامین مقفل کر دیے گئے۔', 'success');
    });
    $('unlockAllSubjectsBtn').addEventListener('click', () => {
      getSubjects(runtime.adminClassId).forEach((s) => (s.locked = false));
      persistLocal();
      renderSubjectsTab();
      showToast('اس درجے کے تمام مضامین کھول دیے گئے۔', 'success');
    });

    // Students tab buttons
    $('addStudentBtn').addEventListener('click', () => openStudentFormModal(null));
    $('bulkAddStudentsBtn').addEventListener('click', openBulkAddStudentsModal);
    $('manageClassesBtn').addEventListener('click', openManageClassesModal);
    $('adminStudentSearch').addEventListener('input', (e) => {
      runtime.adminStudentSearch = e.target.value;
      renderStudentsTab();
    });

    // General Settings Save
    $('saveGeneralSettingsBtn').addEventListener('click', () => {
      const inst = $('setInstitutionName').value.trim();
      const exam = $('setExamName').value.trim();
      const year = normalizeDigits($('setAcademicYear').value).trim();
      const passPct = Math.max(1, Math.min(100, Number(normalizeDigits($('setPassPct').value)) || 33));
      const pin = normalizeDigits($('setAdminPin').value).trim() || '1234';

      state.settings.institutionName = inst || 'جامعہ تعلیم الاسلام';
      state.settings.examName = exam || 'سالانہ امتحان';
      state.settings.academicYear = year || '2026-27';
      state.settings.passPercentage = passPct;
      state.settings.adminPin = pin;
      state.settings.requireAllSubjectsPass = $('setRequireAllSubjects').checked;

      persistLocal();
      renderHeader();
      showToast('ترتیبات کامیابی سے محفوظ ہو گئیں!', 'success');
    });

    // Google Sheets API Save & Test
    $('saveApiSettingsBtn').addEventListener('click', async () => {
      const url = $('setApiUrl').value.trim();
      const token = $('setApiToken').value.trim();
      if (!url) {
        state.settings.apiUrl = '';
        state.settings.apiToken = '';
        persistLocal();
        renderHeader();
        renderSettingsTab();
        showToast('ڈیمو موڈ (localStorage) دوبارہ فعال ہو گیا۔', 'info');
        return;
      }
      if (!ExamAPI.isLiveUrl(url)) {
        showToast('درست Google Apps Script URL درج کریں (https://script.google.com/...)', 'error');
        return;
      }
      try {
        showToast('کنکشن ٹیسٹ کیا جا رہا ہے...', 'info');
        await ExamAPI.pingRemote(url, token);
        state.settings.apiUrl = url;
        state.settings.apiToken = token;
        persistLocal();
        renderHeader();
        renderSettingsTab();
        showToast('گوگل شیٹ کنکشن کامیاب! اب "مقامی ڈیٹا شیٹ میں بھیجیں" یا "تازہ ڈیٹا لائیں" استعمال کریں۔', 'success');
      } catch (err) {
        showToast('کنکشن ناکام: ' + err.message, 'error');
      }
    });

    $('pushAllToSheetBtn').addEventListener('click', async () => {
      if (!isLiveMode()) {
        showToast('پہلے گوگل شیٹ URL محفوظ اور ٹیسٹ کریں۔', 'warning');
        return;
      }
      try {
        runtime.isSyncing = true;
        renderHeader();
        await ExamAPI.pushAllRemote(state.settings.apiUrl, state.settings.apiToken, state);
        state.lastSyncedAt = new Date().toISOString();
        persistLocal();
        renderSettingsTab();
        showToast('تمام مقامی ڈیٹا کامیابی سے گوگل شیٹ میں منتقل ہو گیا!', 'success');
      } catch (err) {
        showToast('ڈیٹا بھیجنے میں خرابی: ' + err.message, 'error');
      } finally {
        runtime.isSyncing = false;
        renderHeader();
      }
    });

    $('pullFromSheetBtn').addEventListener('click', pullLatestFromSheet);

    // Backup & Reset
    $('exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `urdu-exam-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('JSON بیک اپ فائل ڈاؤن لوڈ ہو گئی۔', 'success');
    });

    $('importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          state = ExamAPI.normalizeState(parsed);
          persistLocal();
          ensureValidSelections();
          renderAdminView();
          showToast('بیک اپ کامیابی سے بحال ہو گیا!', 'success');
        } catch (_) {
          showToast('درست JSON بیک اپ فائل منتخب کریں۔', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('resetDemoBtn').addEventListener('click', () => {
      openModal({
        title: 'ڈیمو ڈیٹا دوبارہ لوڈ کریں',
        bodyHtml: '<p>کیا آپ تمام موجودہ مقامی ڈیٹا مٹا کر ابتدائی ڈیمو ڈیٹا دوبارہ لوڈ کرنا چاہتے ہیں؟</p>',
        buttons: [
          { text: 'منسوخ', className: 'btn-secondary' },
          {
            text: 'ہاں، ری سیٹ کریں',
            className: 'btn-danger-solid',
            onClick: () => {
              state = ExamAPI.createDemoData();
              persistLocal();
              ensureValidSelections();
              loadEntryBufferForSubject(runtime.examinerSubjectId);
              renderAdminView();
              showToast('ڈیمو ڈیٹا دوبارہ لوڈ ہو گیا۔', 'success');
            }
          }
        ]
      });
    });

    $('copyGuideCodeHintBtn').addEventListener('click', () => {
      openModal({
        title: 'Google Apps Script (Code.gs)',
        bodyHtml: `
          <p>مکمل تیار بیک اینڈ اسکرپٹ آپ کے پروجیکٹ فولڈر میں <code>google-apps-script/Code.gs</code> کے نام سے موجود ہے۔</p>
          <p>اس فائل کو نوٹ پیڈ یا VS Code میں کھولیں، پورا کوڈ کاپی کریں اور اپنی گوگل شیٹ کے <strong>Extensions → Apps Script</strong> میں پیسٹ کر کے Web App کے طور پر Deploy کریں۔</p>
          <p class="field-hint">تفصیلی اردو ہدایات <code>SETUP_GUIDE_UR.md</code> میں بھی دستیاب ہیں۔</p>
        `,
        buttons: [{ text: 'ٹھیک ہے', className: 'btn-primary' }]
      });
    });

    // Modal close handlers
    $('modalCloseBtn').addEventListener('click', closeModal);
    $('modalBackdrop').addEventListener('click', (e) => {
      if (e.target === $('modalBackdrop')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !$('modalBackdrop').classList.contains('hidden')) {
        closeModal();
      }
    });
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const paramApi = params.get('api');
    const paramToken = params.get('token');
    const paramClass = params.get('class');
    const paramSubject = params.get('subject');
    const paramMode = params.get('mode');

    // If link carries Google Sheet API URL, automatically attach it for this device
    if (paramApi && ExamAPI.isLiveUrl(paramApi)) {
      state.settings.apiUrl = paramApi;
      state.settings.apiToken = paramToken || '';
      persistLocal();
    }

    if (paramMode === 'admin') {
      runtime.mode = 'admin';
    }

    if (paramSubject) {
      runtime.isDirectLink = true;
      runtime.directClassId = paramClass;
      runtime.directSubjectId = paramSubject;
      runtime.mode = 'examiner';
    }

    bindEvents();

    // If connected to Google Sheets on initial load, pull freshest remote state silently
    if (isLiveMode()) {
      try {
        runtime.isSyncing = true;
        renderHeader();
        const remote = await ExamAPI.remoteGetAll(state.settings.apiUrl, state.settings.apiToken);
        remote.settings.apiUrl = state.settings.apiUrl;
        remote.settings.apiToken = state.settings.apiToken;
        remote.settings.fontStyle = state.settings.fontStyle;
        remote.lastSyncedAt = new Date().toISOString();
        state = remote;
        persistLocal();
      } catch (err) {
        showToast('گوگل شیٹ سے تازہ ڈیٹا نہیں مل سکا: ' + err.message, 'warning');
      } finally {
        runtime.isSyncing = false;
      }
    }

    if (runtime.isDirectLink) {
      const sub = getSubjectById(runtime.directSubjectId);
      if (sub) {
        runtime.examinerClassId = sub.classId;
        runtime.examinerSubjectId = sub.id;
      } else if (runtime.directClassId && getClassById(runtime.directClassId)) {
        runtime.examinerClassId = runtime.directClassId;
      }
    }

    ensureValidSelections();
    loadEntryBufferForSubject(runtime.examinerSubjectId);
    switchView();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
