/* ==========================================================================
   ExamAPI — Storage & Sync Adapter
   Supports instant localStorage Demo Mode AND Google Sheets (Apps Script)
   Web App backend with CORS-safe text/plain POST requests.
   ========================================================================== */

(function (global) {
  'use strict';

  const STORAGE_KEY = 'urdu_exam_system_state_v1';
  const DRAFT_PREFIX = 'urdu_exam_draft_v1_';

  /**
   * Build pre-loaded realistic Urdu demo dataset for instant testing.
   */
  function createDemoData() {
    const now = new Date().toISOString();
    return {
      settings: {
        institutionName: 'جامعہ تعلیم الاسلام',
        examName: 'سالانہ امتحان',
        academicYear: '2026-27',
        adminPin: '1234',
        passPercentage: 33,
        requireAllSubjectsPass: false,
        fontStyle: 'naskh',
        apiUrl: '',
        apiToken: ''
      },
      classes: [
        { id: 'cls-ula', name: 'درجہ اولیٰ', order: 1 },
        { id: 'cls-sania', name: 'درجہ ثانیہ', order: 2 }
      ],
      subjects: [
        {
          id: 'sub-tarjuma',
          classId: 'cls-ula',
          name: 'ترجمہ قرآن',
          maxMarks: 50,
          passMarks: 17,
          examinerName: 'مولانا احمد رضا',
          pin: '101',
          locked: true,
          order: 1
        },
        {
          id: 'sub-arabi',
          classId: 'cls-ula',
          name: 'عربی',
          maxMarks: 100,
          passMarks: 33,
          examinerName: 'قاری محمد سلیم',
          pin: '102',
          locked: false,
          order: 2
        },
        {
          id: 'sub-urdu',
          classId: 'cls-ula',
          name: 'اردو',
          maxMarks: 100,
          passMarks: 33,
          examinerName: 'استاد طارق محمود',
          pin: '',
          locked: false,
          order: 3
        },
        {
          id: 'sub-fiqh',
          classId: 'cls-ula',
          name: 'فقہ',
          maxMarks: 50,
          passMarks: 17,
          examinerName: 'مفتی زبیر احمد',
          pin: '104',
          locked: false,
          order: 4
        },
        {
          id: 'sub-hadith',
          classId: 'cls-ula',
          name: 'حدیث',
          maxMarks: 100,
          passMarks: 33,
          examinerName: 'مولانا عبدالرحمٰن',
          pin: '',
          locked: false,
          order: 5
        },
        {
          id: 'sub-tafseer',
          classId: 'cls-sania',
          name: 'تفسیر',
          maxMarks: 100,
          passMarks: 33,
          examinerName: 'مولانا محمد یوسف',
          pin: '201',
          locked: false,
          order: 1
        },
        {
          id: 'sub-nahw',
          classId: 'cls-sania',
          name: 'نحو و صرف',
          maxMarks: 100,
          passMarks: 33,
          examinerName: 'قاری امتیاز حسین',
          pin: '',
          locked: false,
          order: 2
        },
        {
          id: 'sub-s-urdu',
          classId: 'cls-sania',
          name: 'اردو',
          maxMarks: 50,
          passMarks: 17,
          examinerName: 'استاد طارق محمود',
          pin: '',
          locked: false,
          order: 3
        },
        {
          id: 'sub-eng',
          classId: 'cls-sania',
          name: 'انگریزی',
          maxMarks: 50,
          passMarks: 17,
          examinerName: 'استاد کاشف علی',
          pin: '',
          locked: false,
          order: 4
        }
      ],
      students: [
        // درجہ اولیٰ (8 students)
        { id: 'std-101', classId: 'cls-ula', rollNo: '101', name: 'محمد عبداللہ', fatherName: 'محمد اسماعیل', order: 1 },
        { id: 'std-102', classId: 'cls-ula', rollNo: '102', name: 'احمد حسن', fatherName: 'خالد محمود', order: 2 },
        { id: 'std-103', classId: 'cls-ula', rollNo: '103', name: 'حفصہ فاطمہ', fatherName: 'عمر فاروق', order: 3 },
        { id: 'std-104', classId: 'cls-ula', rollNo: '104', name: 'محمد بلال', fatherName: 'رشید احمد', order: 4 },
        { id: 'std-105', classId: 'cls-ula', rollNo: '105', name: 'عائشہ صدیقہ', fatherName: 'سلیم اختر', order: 5 },
        { id: 'std-106', classId: 'cls-ula', rollNo: '106', name: 'عثمان غنی', fatherName: 'نذیر احمد', order: 6 },
        { id: 'std-107', classId: 'cls-ula', rollNo: '107', name: 'حمزہ علی', fatherName: 'فاروق اعظم', order: 7 },
        { id: 'std-108', classId: 'cls-ula', rollNo: '108', name: 'سعد بن وقاص', fatherName: 'عبدالرشید', order: 8 },
        // درجہ ثانیہ (5 students)
        { id: 'std-201', classId: 'cls-sania', rollNo: '201', name: 'محمد ابراہیم', fatherName: 'انوار الحق', order: 1 },
        { id: 'std-202', classId: 'cls-sania', rollNo: '202', name: 'زید بن حارثہ', fatherName: 'رفیق احمد', order: 2 },
        { id: 'std-203', classId: 'cls-sania', rollNo: '203', name: 'مریم بی بی', fatherName: 'شاہد اقبال', order: 3 },
        { id: 'std-204', classId: 'cls-sania', rollNo: '204', name: 'طہٰ حسین', fatherName: 'شکیل احمد', order: 4 },
        { id: 'std-205', classId: 'cls-sania', rollNo: '205', name: 'انس بن مالک', fatherName: 'مختار علی', order: 5 }
      ],
      marks: {
        // درجہ اولیٰ — ترجمہ قرآن (50) — Submitted & Locked
        'std-101__sub-tarjuma': { score: 48, absent: false, updatedAt: now },
        'std-102__sub-tarjuma': { score: 42, absent: false, updatedAt: now },
        'std-103__sub-tarjuma': { score: 46, absent: false, updatedAt: now },
        'std-104__sub-tarjuma': { score: 31, absent: false, updatedAt: now },
        'std-105__sub-tarjuma': { score: 49, absent: false, updatedAt: now },
        'std-106__sub-tarjuma': { score: 12, absent: false, updatedAt: now },
        'std-107__sub-tarjuma': { score: 39, absent: false, updatedAt: now },
        'std-108__sub-tarjuma': { score: 0, absent: true, updatedAt: now },

        // عربی (100) — Submitted
        'std-101__sub-arabi': { score: 91, absent: false, updatedAt: now },
        'std-102__sub-arabi': { score: 78, absent: false, updatedAt: now },
        'std-103__sub-arabi': { score: 88, absent: false, updatedAt: now },
        'std-104__sub-arabi': { score: 62, absent: false, updatedAt: now },
        'std-105__sub-arabi': { score: 94, absent: false, updatedAt: now },
        'std-106__sub-arabi': { score: 25, absent: false, updatedAt: now },
        'std-107__sub-arabi': { score: 71, absent: false, updatedAt: now },
        'std-108__sub-arabi': { score: 54, absent: false, updatedAt: now },

        // اردو (100) — Submitted
        'std-101__sub-urdu': { score: 87, absent: false, updatedAt: now },
        'std-102__sub-urdu': { score: 82, absent: false, updatedAt: now },
        'std-103__sub-urdu': { score: 90, absent: false, updatedAt: now },
        'std-104__sub-urdu': { score: 59, absent: false, updatedAt: now },
        'std-105__sub-urdu': { score: 92, absent: false, updatedAt: now },
        'std-106__sub-urdu': { score: 28, absent: false, updatedAt: now },
        'std-107__sub-urdu': { score: 76, absent: false, updatedAt: now },
        'std-108__sub-urdu': { score: 65, absent: false, updatedAt: now },

        // فقہ (50) — Submitted
        'std-101__sub-fiqh': { score: 45, absent: false, updatedAt: now },
        'std-102__sub-fiqh': { score: 40, absent: false, updatedAt: now },
        'std-103__sub-fiqh': { score: 44, absent: false, updatedAt: now },
        'std-104__sub-fiqh': { score: 29, absent: false, updatedAt: now },
        'std-105__sub-fiqh': { score: 47, absent: false, updatedAt: now },
        'std-106__sub-fiqh': { score: 15, absent: false, updatedAt: now },
        'std-107__sub-fiqh': { score: 38, absent: false, updatedAt: now },
        'std-108__sub-fiqh': { score: 34, absent: false, updatedAt: now },

        // حدیث (100) — Intentionally partial so examiner flow can be tested!
        'std-101__sub-hadith': { score: 89, absent: false, updatedAt: now },
        'std-102__sub-hadith': { score: 75, absent: false, updatedAt: now },
        'std-103__sub-hadith': { score: 84, absent: false, updatedAt: now },

        // درجہ ثانیہ — sample partial marks
        'std-201__sub-tafseer': { score: 88, absent: false, updatedAt: now },
        'std-202__sub-tafseer': { score: 72, absent: false, updatedAt: now },
        'std-203__sub-tafseer': { score: 93, absent: false, updatedAt: now },
        'std-204__sub-tafseer': { score: 61, absent: false, updatedAt: now },
        'std-205__sub-tafseer': { score: 28, absent: false, updatedAt: now },

        'std-201__sub-s-urdu': { score: 44, absent: false, updatedAt: now },
        'std-202__sub-s-urdu': { score: 39, absent: false, updatedAt: now },
        'std-203__sub-s-urdu': { score: 46, absent: false, updatedAt: now },
        'std-204__sub-s-urdu': { score: 33, absent: false, updatedAt: now },
        'std-205__sub-s-urdu': { score: 14, absent: false, updatedAt: now }
      },
      submissions: {
        'sub-tarjuma': { submitted: true, submittedAt: now, submittedBy: 'مولانا احمد رضا' },
        'sub-arabi': { submitted: true, submittedAt: now, submittedBy: 'قاری محمد سلیم' },
        'sub-urdu': { submitted: true, submittedAt: now, submittedBy: 'استاد طارق محمود' },
        'sub-fiqh': { submitted: true, submittedAt: now, submittedBy: 'مفتی زبیر احمد' },
        'sub-tafseer': { submitted: true, submittedAt: now, submittedBy: 'مولانا محمد یوسف' },
        'sub-s-urdu': { submitted: true, submittedAt: now, submittedBy: 'استاد طارق محمود' }
      },
      lastSyncedAt: null
    };
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = createDemoData();
        saveLocalState(seed);
        return seed;
      }
      const parsed = JSON.parse(raw);
      return normalizeState(parsed);
    } catch (err) {
      console.warn('Failed to parse local state, resetting demo data:', err);
      return createDemoData();
    }
  }

  function saveLocalState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.error('Failed to save state to localStorage:', err);
      return false;
    }
  }

  function normalizeState(data) {
    const defaults = createDemoData().settings;
    return {
      settings: Object.assign({}, defaults, data && data.settings ? data.settings : {}),
      classes: Array.isArray(data && data.classes) ? data.classes : [],
      subjects: Array.isArray(data && data.subjects) ? data.subjects : [],
      students: Array.isArray(data && data.students) ? data.students : [],
      marks: data && typeof data.marks === 'object' && data.marks !== null ? data.marks : {},
      submissions: data && typeof data.submissions === 'object' && data.submissions !== null ? data.submissions : {},
      lastSyncedAt: data && data.lastSyncedAt ? data.lastSyncedAt : null
    };
  }

  // ---------- Local Examiner Drafts ----------
  function saveDraft(subjectId, entries) {
    try {
      localStorage.setItem(DRAFT_PREFIX + subjectId, JSON.stringify({
        updatedAt: new Date().toISOString(),
        entries
      }));
    } catch (_) {
      /* ignore quota errors */
    }
  }

  function loadDraft(subjectId) {
    try {
      const raw = localStorage.getItem(DRAFT_PREFIX + subjectId);
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  }

  function clearDraft(subjectId) {
    try {
      localStorage.removeItem(DRAFT_PREFIX + subjectId);
    } catch (_) {
      /* ignore */
    }
  }

  // ---------- Google Sheets Apps Script Backend Client ----------
  function isLiveUrl(apiUrl) {
    return typeof apiUrl === 'string' && /^https:\/\/script\.google\.com\//i.test(apiUrl.trim());
  }

  async function remoteGetAll(apiUrl, apiToken) {
    const url = new URL(apiUrl.trim());
    url.searchParams.set('action', 'getAll');
    if (apiToken) url.searchParams.set('token', apiToken.trim());
    url.searchParams.set('_ts', String(Date.now()));

    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'follow'
    });
    if (!res.ok) {
      throw new Error('سرور سے جواب موصول نہیں ہوا (HTTP ' + res.status + ')');
    }
    const json = await res.json();
    if (!json || json.ok === false) {
      throw new Error((json && json.error) || 'گوگل شیٹ سے ڈیٹا لانے میں خرابی پیش آئی');
    }
    return normalizeState(json.data);
  }

  async function remotePost(apiUrl, payload) {
    // Using text/plain avoids CORS OPTIONS preflight which Apps Script does not support.
    const res = await fetch(apiUrl.trim(), {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      throw new Error('گوگل شیٹ تک رسائی میں خرابی (HTTP ' + res.status + ')');
    }
    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error('گوگل شیٹ اسکرپٹ سے درست JSON جواب نہیں ملا۔ براہِ کرم Deployment سیٹنگز چیک کریں۔');
    }
    if (!json || json.ok === false) {
      throw new Error((json && json.error) || 'گوگل شیٹ میں ڈیٹا محفوظ نہیں ہو سکا');
    }
    return json;
  }

  async function pingRemote(apiUrl, apiToken) {
    const url = new URL(apiUrl.trim());
    url.searchParams.set('action', 'ping');
    if (apiToken) url.searchParams.set('token', apiToken.trim());
    const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error('کنکشن ناکام (HTTP ' + res.status + ')');
    const json = await res.json();
    if (!json || json.ok === false) {
      throw new Error((json && json.error) || 'ٹوکن یا لنک درست نہیں ہے');
    }
    return json;
  }

  async function saveSubjectMarksRemote(apiUrl, apiToken, payload) {
    return remotePost(apiUrl, {
      action: 'saveSubjectMarks',
      token: apiToken ? apiToken.trim() : '',
      subjectId: payload.subjectId,
      examinerName: payload.examinerName || '',
      entries: payload.entries,
      submittedAt: payload.submittedAt
    });
  }

  async function pushAllRemote(apiUrl, apiToken, state) {
    return remotePost(apiUrl, {
      action: 'pushAll',
      token: apiToken ? apiToken.trim() : '',
      data: {
        settings: Object.assign({}, state.settings, { apiUrl: '', apiToken: '' }),
        classes: state.classes,
        subjects: state.subjects,
        students: state.students,
        marks: state.marks,
        submissions: state.submissions
      }
    });
  }

  global.ExamAPI = {
    STORAGE_KEY,
    createDemoData,
    normalizeState,
    loadLocalState,
    saveLocalState,
    saveDraft,
    loadDraft,
    clearDraft,
    isLiveUrl,
    remoteGetAll,
    pingRemote,
    saveSubjectMarksRemote,
    pushAllRemote
  };
})(window);
