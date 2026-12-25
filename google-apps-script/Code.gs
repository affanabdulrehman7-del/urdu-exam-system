/**
 * ============================================================================
 * نظامِ امتحانات و ماسٹر رزلٹ شیٹ — Google Apps Script Web App Backend
 * ============================================================================
 * تنصیب کا مختصر طریقہ:
 * 1. گوگل شیٹ کھولیں -> Extensions -> Apps Script
 * 2. یہ پورا کوڈ پیسٹ کر کے Save کریں
 * 3. Deploy -> New deployment -> Web app
 * 4. Execute as: Me  |  Who has access: Anyone
 * 5. ملنے والا Web App URL ویب ایپ کی ترتیبات میں پیسٹ کریں
 */

// اختیاری سیکیورٹی ٹوکن (اگر آپ رکھنا چاہیں تو یہاں اور ویب ایپ کی ترتیبات دونوں جگہ ایک ہی لفظ لکھیں)
const SHARED_TOKEN = '';

const SHEETS = {
  SETTINGS: 'Settings',
  CLASSES: 'Classes',
  SUBJECTS: 'Subjects',
  STUDENTS: 'Students',
  MARKS: 'Marks',
  SUBMISSIONS: 'Submissions'
};

/**
 * HTTP GET handler: ?action=ping | ?action=getAll
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    if (!verifyToken(params.token)) {
      return jsonResponse({ ok: false, error: 'غلط سیکیورٹی ٹوکن' });
    }

    const action = params.action || 'ping';
    if (action === 'ping') {
      return jsonResponse({
        ok: true,
        message: 'گوگل شیٹ کنکشن درست ہے',
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'getAll') {
      ensureSheets();
      return jsonResponse({ ok: true, data: readAllState() });
    }

    return jsonResponse({ ok: false, error: 'نامعلوم درخواست: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  }
}

/**
 * HTTP POST handler (receives text/plain JSON to avoid CORS preflight)
 * Actions: saveSubjectMarks | pushAll
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000); // Protect against simultaneous submissions from multiple phones

    const raw = e && e.postData && e.postData.contents;
    if (!raw) return jsonResponse({ ok: false, error: 'خالی درخواست موصول ہوئی' });

    const payload = JSON.parse(raw);
    if (!verifyToken(payload.token)) {
      return jsonResponse({ ok: false, error: 'غلط سیکیورٹی ٹوکن' });
    }

    ensureSheets();

    if (payload.action === 'saveSubjectMarks') {
      const result = upsertSubjectMarks(payload);
      return jsonResponse(result);
    }

    if (payload.action === 'pushAll') {
      writeAllState(payload.data || {});
      return jsonResponse({ ok: true, message: 'تمام ڈیٹا گوگل شیٹ میں محفوظ ہو گیا' });
    }

    return jsonResponse({ ok: false, error: 'نامعلوم POST ایکشن: ' + payload.action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

// ---------- Helpers ----------

function verifyToken(token) {
  if (!SHARED_TOKEN) return true;
  return String(token || '').trim() === SHARED_TOKEN;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheets() {
  const ss = getSpreadsheet();
  const defs = [
    [SHEETS.SETTINGS, ['key', 'value']],
    [SHEETS.CLASSES, ['id', 'name', 'order']],
    [SHEETS.SUBJECTS, ['id', 'classId', 'name', 'maxMarks', 'passMarks', 'examinerName', 'pin', 'locked', 'order']],
    [SHEETS.STUDENTS, ['id', 'classId', 'rollNo', 'name', 'fatherName', 'order']],
    [SHEETS.MARKS, ['key', 'studentId', 'subjectId', 'score', 'absent', 'updatedAt']],
    [SHEETS.SUBMISSIONS, ['subjectId', 'submitted', 'submittedAt', 'submittedBy']]
  ];

  defs.forEach(([name, headers]) => {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8f2ec');
    } else if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
      sh.setFrozenRows(1);
    }
  });
}

function readSheetObjects(sheetName) {
  const sh = getSpreadsheet().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() <= 1) return [];
  const values = sh.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = row[i];
    });
    return obj;
  });
}

function readAllState() {
  const settingsRows = readSheetObjects(SHEETS.SETTINGS);
  const settings = {};
  settingsRows.forEach((r) => {
    if (!r.key) return;
    let val = r.value;
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    else if (r.key === 'passPercentage') val = Number(val) || 33;
    settings[r.key] = val;
  });

  const classes = readSheetObjects(SHEETS.CLASSES)
    .filter((r) => r.id)
    .map((r) => ({ id: String(r.id), name: String(r.name), order: Number(r.order) || 0 }));

  const subjects = readSheetObjects(SHEETS.SUBJECTS)
    .filter((r) => r.id)
    .map((r) => ({
      id: String(r.id),
      classId: String(r.classId),
      name: String(r.name),
      maxMarks: Number(r.maxMarks) || 100,
      passMarks: Number(r.passMarks) || 0,
      examinerName: String(r.examinerName || ''),
      pin: String(r.pin || ''),
      locked: r.locked === true || String(r.locked).toLowerCase() === 'true',
      order: Number(r.order) || 0
    }));

  const students = readSheetObjects(SHEETS.STUDENTS)
    .filter((r) => r.id)
    .map((r) => ({
      id: String(r.id),
      classId: String(r.classId),
      rollNo: String(r.rollNo),
      name: String(r.name),
      fatherName: String(r.fatherName || ''),
      order: Number(r.order) || 0
    }));

  const marks = {};
  readSheetObjects(SHEETS.MARKS).forEach((r) => {
    if (!r.key) return;
    marks[String(r.key)] = {
      score: Number(r.score) || 0,
      absent: r.absent === true || String(r.absent).toLowerCase() === 'true',
      updatedAt: String(r.updatedAt || '')
    };
  });

  const submissions = {};
  readSheetObjects(SHEETS.SUBMISSIONS).forEach((r) => {
    if (!r.subjectId) return;
    submissions[String(r.subjectId)] = {
      submitted: r.submitted === true || String(r.submitted).toLowerCase() === 'true',
      submittedAt: String(r.submittedAt || ''),
      submittedBy: String(r.submittedBy || '')
    };
  });

  return { settings, classes, subjects, students, marks, submissions };
}

function writeSheetObjects(sheetName, headers, rows) {
  const sh = getSpreadsheet().getSheetByName(sheetName);
  sh.clearContents();
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e8f2ec');
  sh.setFrozenRows(1);

  if (rows && rows.length) {
    const matrix = rows.map((row) => headers.map((h) => (row[h] === undefined || row[h] === null ? '' : row[h])));
    sh.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
  }
}

function writeAllState(data) {
  const settingsEntries = Object.entries(data.settings || {}).map(([key, value]) => ({
    key,
    value: typeof value === 'boolean' ? String(value) : value
  }));
  writeSheetObjects(SHEETS.SETTINGS, ['key', 'value'], settingsEntries);
  writeSheetObjects(SHEETS.CLASSES, ['id', 'name', 'order'], data.classes || []);
  writeSheetObjects(
    SHEETS.SUBJECTS,
    ['id', 'classId', 'name', 'maxMarks', 'passMarks', 'examinerName', 'pin', 'locked', 'order'],
    data.subjects || []
  );
  writeSheetObjects(
    SHEETS.STUDENTS,
    ['id', 'classId', 'rollNo', 'name', 'fatherName', 'order'],
    data.students || []
  );

  const marksRows = Object.entries(data.marks || {}).map(([key, rec]) => {
    const parts = key.split('__');
    return {
      key,
      studentId: parts[0] || '',
      subjectId: parts[1] || '',
      score: Number(rec.score) || 0,
      absent: Boolean(rec.absent),
      updatedAt: rec.updatedAt || new Date().toISOString()
    };
  });
  writeSheetObjects(SHEETS.MARKS, ['key', 'studentId', 'subjectId', 'score', 'absent', 'updatedAt'], marksRows);

  const subRows = Object.entries(data.submissions || {}).map(([subjectId, rec]) => ({
    subjectId,
    submitted: Boolean(rec.submitted),
    submittedAt: rec.submittedAt || '',
    submittedBy: rec.submittedBy || ''
  }));
  writeSheetObjects(SHEETS.SUBMISSIONS, ['subjectId', 'submitted', 'submittedAt', 'submittedBy'], subRows);
}

/**
 * Atomic merge of ONE subject's marks so concurrent examiners never overwrite each other.
 */
function upsertSubjectMarks(payload) {
  const subjectId = String(payload.subjectId || '');
  if (!subjectId) return { ok: false, error: 'مضمون کی شناخت موجود نہیں' };

  const subjects = readSheetObjects(SHEETS.SUBJECTS);
  const targetSub = subjects.find((s) => String(s.id) === subjectId);
  if (targetSub && (targetSub.locked === true || String(targetSub.locked).toLowerCase() === 'true')) {
    return { ok: false, error: 'یہ مضمون ناظم کی طرف سے مقفل ہے۔' };
  }

  const maxMarks = targetSub ? Number(targetSub.maxMarks) || 100 : 1000;
  const now = payload.submittedAt || new Date().toISOString();
  const entries = payload.entries || {};

  // Load existing marks for OTHER subjects and merge updates for this subject
  const existingRows = readSheetObjects(SHEETS.MARKS);
  const map = {};
  existingRows.forEach((r) => {
    if (r.key) map[String(r.key)] = r;
  });

  Object.keys(entries).forEach((studentId) => {
    const key = studentId + '__' + subjectId;
    const rec = entries[studentId];
    if (rec === null || rec === undefined) {
      delete map[key];
      return;
    }
    const absent = Boolean(rec.absent);
    const score = absent ? 0 : Math.min(maxMarks, Math.max(0, Number(rec.score) || 0));
    map[key] = {
      key,
      studentId,
      subjectId,
      score,
      absent,
      updatedAt: rec.updatedAt || now
    };
  });

  writeSheetObjects(
    SHEETS.MARKS,
    ['key', 'studentId', 'subjectId', 'score', 'absent', 'updatedAt'],
    Object.values(map)
  );

  // Update submission metadata
  const existingSubs = readSheetObjects(SHEETS.SUBMISSIONS);
  const subMap = {};
  existingSubs.forEach((r) => {
    if (r.subjectId) subMap[String(r.subjectId)] = r;
  });
  subMap[subjectId] = {
    subjectId,
    submitted: true,
    submittedAt: now,
    submittedBy: payload.examinerName || (targetSub ? targetSub.examinerName : '')
  };
  writeSheetObjects(
    SHEETS.SUBMISSIONS,
    ['subjectId', 'submitted', 'submittedAt', 'submittedBy'],
    Object.values(subMap)
  );

  return { ok: true, message: 'نمبرات گوگل شیٹ میں محفوظ ہو گئے' };
}
