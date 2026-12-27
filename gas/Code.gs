/**
 * 爸爸血壓紀錄 PWA — Google Apps Script 後端 API
 *
 * 功能：
 * 1. 自動讀取原本的「工作表1」（完全不修改舊資料，保留一年多的歷史紀錄）
 * 2. 自動建立並讀寫新分頁「血壓紀錄」（支援精準時間、一天不限次數、修改與刪除）
 * 3. 部署成網頁應用程式後，長輩裝置只需首次連線設定即可免登入、免密碼使用
 *
 * 部署方式請參考專案中的 README.md。
 */

// ====== 請依需要修改以下設定 ======
const CONFIG = {
  // 原有歷史資料的工作表名稱（只讀不寫，完全保留原樣）
  LEGACY_SHEET_NAME: '工作表1',

  // App 新增／修改／刪除專用的新工作表名稱（第一次執行會自動建立）
  RECORDS_SHEET_NAME: '血壓紀錄',

  // 試算表時區（台灣為 Asia/Taipei）
  TIMEZONE: 'Asia/Taipei',
};

const RECORD_HEADERS = [
  'ID',
  '日期',
  '時間',
  '收縮壓',
  '舒張壓',
  '心率',
  '飲酒標籤',
  '飲酒量(cc)',
  '狀況標籤',
  '備註',
  '更新時間',
];

/**
 * 處理 GET 請求：ping（測試連線）、list（讀取所有合併紀錄）
 */
function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'list';

    if (action === 'ping') {
      ensureRecordsSheet_();
      return jsonResponse_({
        ok: true,
        message: '連線成功',
        spreadsheetName: SpreadsheetApp.getActiveSpreadsheet().getName(),
        serverTime: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      });
    }

    if (action === 'list') {
      const data = getAllRecords_();
      return jsonResponse_({
        ok: true,
        records: data.records,
        meta: data.meta,
        serverTime: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss'),
      });
    }

    return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION', message: '未知的操作：' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: 'SERVER_ERROR', message: String(err && err.message ? err.message : err) });
  }
}

/**
 * 處理 POST 請求：add（新增）、update（修改）、delete（刪除）
 * 前端請以 Content-Type: text/plain;charset=utf-8 送出 JSON 字串以避開 CORS preflight。
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);

    const action = body.action;
    if (action === 'add') {
      const record = addRecord_(body.record || {});
      return jsonResponse_({ ok: true, record: record });
    }

    if (action === 'update') {
      const record = updateRecord_(body.record || {});
      return jsonResponse_({ ok: true, record: record });
    }

    if (action === 'delete') {
      const id = String(body.id || '').trim();
      deleteRecord_(id);
      return jsonResponse_({ ok: true, deletedId: id });
    }

    return jsonResponse_({ ok: false, error: 'UNKNOWN_ACTION', message: '未知的操作：' + action });
  } catch (err) {
    return jsonResponse_({ ok: false, error: 'SERVER_ERROR', message: String(err && err.message ? err.message : err) });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 確保「血壓紀錄」分頁存在並有正確表頭
 */
function ensureRecordsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(CONFIG.RECORDS_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(CONFIG.RECORDS_SHEET_NAME);
    sheet.getRange(1, 1, 1, RECORD_HEADERS.length).setValues([RECORD_HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, RECORD_HEADERS.length)
      .setFontWeight('bold')
      .setBackground('#0F766E')
      .setFontColor('#FFFFFF');
    // 將日期、時間欄設為純文字格式，避免試算表自動轉型成怪異時間物件
    sheet.getRange('B:C').setNumberFormat('@');
    sheet.autoResizeColumns(1, RECORD_HEADERS.length);
  }
  return sheet;
}

/**
 * 合併讀取「工作表1」（歷史紀錄）＋「血壓紀錄」（新紀錄）
 */
function getAllRecords_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const legacyRecords = readLegacySheet_(ss.getSheetByName(CONFIG.LEGACY_SHEET_NAME));
  const newSheet = ensureRecordsSheet_();
  const newRecords = readNewRecordsSheet_(newSheet);

  const combined = legacyRecords.concat(newRecords);
  combined.sort(function (a, b) {
    const keyA = a.date + 'T' + (a.time || '00:00') + '_' + (a.sortOrder || 0);
    const keyB = b.date + 'T' + (b.time || '00:00') + '_' + (b.sortOrder || 0);
    if (keyA < keyB) return 1; // 新到舊
    if (keyA > keyB) return -1;
    return 0;
  });

  return {
    records: combined,
    meta: {
      legacyCount: legacyRecords.length,
      newCount: newRecords.length,
      totalCount: combined.length,
    },
  };
}

/**
 * 讀取原本的「工作表1」（只讀，自動處理每日兩列與舊版飲酒註解）
 */
function readLegacySheet_(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, 6).getValues();
  const records = [];
  let currentDate = '';

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const parsedDate = formatDateCell_(row[0]);
    if (parsedDate) {
      currentDate = parsedDate;
    }
    if (!currentDate) continue;

    const period = String(row[1] || '').trim();
    const sys = parseNumeric_(row[2]);
    const dia = parseNumeric_(row[3]);
    const hr = parseNumeric_(row[4]);
    const rawNote = String(row[5] || '').trim();

    // 跳過尚未填寫或皆為 '-' 的列
    if (sys === null && dia === null) continue;

    const drinkInfo = parseLegacyNote_(rawNote);
    const inferredTime = period === '早上' ? '08:00' : (period === '晚上' ? '21:00' : '12:00');

    records.push({
      id: 'legacy_' + (i + 2),
      source: 'legacy',
      editable: false,
      date: currentDate,
      time: inferredTime,
      periodLabel: period || '',
      sys: sys,
      dia: dia,
      hr: hr,
      drank: drinkInfo.drank,
      drinkLabel: drinkInfo.drinkLabel,
      drinkCc: drinkInfo.drinkCc,
      tags: [],
      note: drinkInfo.extraNote,
      rawNote: rawNote,
      sortOrder: i,
    });
  }

  return records;
}

/**
 * 讀取新分頁「血壓紀錄」
 */
function readNewRecordsSheet_(sheet) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, RECORD_HEADERS.length).getValues();
  const records = [];

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const id = String(row[0] || '').trim();
    const date = formatDateCell_(row[1]);
    const time = formatTimeCell_(row[2]);
    const sys = parseNumeric_(row[3]);
    const dia = parseNumeric_(row[4]);
    const hr = parseNumeric_(row[5]);
    const drinkLabel = String(row[6] || '').trim() || '沒喝酒';
    const drinkCc = parseNumeric_(row[7]);
    const tagsRaw = String(row[8] || '').trim();
    const note = String(row[9] || '').trim();

    if (!id || !date || (sys === null && dia === null)) continue;

    const drank = drinkLabel !== '' && drinkLabel !== '沒喝酒';
    const tags = tagsRaw ? tagsRaw.split(',').map(function (t) { return t.trim(); }).filter(Boolean) : [];

    records.push({
      id: id,
      source: 'app',
      editable: true,
      date: date,
      time: time || '00:00',
      periodLabel: '',
      sys: sys,
      dia: dia,
      hr: hr,
      drank: drank,
      drinkLabel: drank ? drinkLabel : '沒喝酒',
      drinkCc: drinkCc,
      tags: tags,
      note: note,
      rawNote: [drank ? drinkLabel : '', tags.join('、'), note].filter(Boolean).join(' / '),
      updatedAt: String(row[10] || ''),
      sortOrder: 100000 + i,
    });
  }

  return records;
}

/**
 * 新增一筆紀錄到「血壓紀錄」
 */
function addRecord_(input) {
  const sheet = ensureRecordsSheet_();
  const normalized = sanitizeInputRecord_(input, null);
  const nowStr = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

  const rowValues = [
    normalized.id,
    normalized.date,
    normalized.time,
    normalized.sys,
    normalized.dia,
    normalized.hr !== null ? normalized.hr : '',
    normalized.drinkLabel,
    normalized.drinkCc !== null ? normalized.drinkCc : '',
    normalized.tags.join(', '),
    normalized.note,
    nowStr,
  ];

  const nextRow = sheet.getLastRow() + 1;
  // 若超過目前工作表列數上限（Google 試算表預設 1,000 列），自動往後擴充 200 列
  const maxRows = sheet.getMaxRows();
  if (nextRow > maxRows) {
    sheet.insertRowsAfter(maxRows, Math.max(200, nextRow - maxRows));
  }
  const range = sheet.getRange(nextRow, 1, 1, RECORD_HEADERS.length);
  sheet.getRange(nextRow, 2, 1, 2).setNumberFormat('@');
  range.setValues([rowValues]);

  normalized.updatedAt = nowStr;
  return normalized;
}

/**
 * 修改「血壓紀錄」中的既有紀錄
 */
function updateRecord_(input) {
  const sheet = ensureRecordsSheet_();
  const targetId = String(input.id || '').trim();
  if (!targetId) throw new Error('缺少紀錄 ID');

  const rowIndex = findRowById_(sheet, targetId);
  if (rowIndex === -1) throw new Error('找不到要修改的紀錄：' + targetId);

  const normalized = sanitizeInputRecord_(input, targetId);
  const nowStr = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

  const rowValues = [
    normalized.id,
    normalized.date,
    normalized.time,
    normalized.sys,
    normalized.dia,
    normalized.hr !== null ? normalized.hr : '',
    normalized.drinkLabel,
    normalized.drinkCc !== null ? normalized.drinkCc : '',
    normalized.tags.join(', '),
    normalized.note,
    nowStr,
  ];

  sheet.getRange(rowIndex, 2, 1, 2).setNumberFormat('@');
  sheet.getRange(rowIndex, 1, 1, RECORD_HEADERS.length).setValues([rowValues]);

  normalized.updatedAt = nowStr;
  return normalized;
}

/**
 * 刪除「血壓紀錄」中的既有紀錄
 */
function deleteRecord_(targetId) {
  if (!targetId) throw new Error('缺少紀錄 ID');
  const sheet = ensureRecordsSheet_();
  const rowIndex = findRowById_(sheet, targetId);
  if (rowIndex === -1) throw new Error('找不到要刪除的紀錄：' + targetId);
  sheet.deleteRow(rowIndex);
}

function findRowById_(sheet, targetId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0] || '').trim() === targetId) {
      return i + 2;
    }
  }
  return -1;
}

function sanitizeInputRecord_(input, existingId) {
  const now = new Date();
  const date = formatDateCell_(input.date) || Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const time = formatTimeCell_(input.time) || Utilities.formatDate(now, CONFIG.TIMEZONE, 'HH:mm');
  const sys = parseNumeric_(input.sys);
  const dia = parseNumeric_(input.dia);
  const hr = parseNumeric_(input.hr);

  if (sys === null || dia === null) {
    throw new Error('請輸入收縮壓與舒張壓');
  }

  const drinkLabel = String(input.drinkLabel || '沒喝酒').trim() || '沒喝酒';
  const drank = drinkLabel !== '沒喝酒';
  const drinkCc = drank ? parseNumeric_(input.drinkCc) : null;
  const tags = Array.isArray(input.tags)
    ? input.tags.map(function (t) { return String(t || '').trim(); }).filter(Boolean)
    : [];
  const note = String(input.note || '').trim();
  const id = existingId || String(input.id || ('bp_' + Date.now() + '_' + Math.floor(Math.random() * 10000)));

  return {
    id: id,
    source: 'app',
    editable: true,
    date: date,
    time: time,
    periodLabel: '',
    sys: sys,
    dia: dia,
    hr: hr,
    drank: drank,
    drinkLabel: drank ? drinkLabel : '沒喝酒',
    drinkCc: drinkCc,
    tags: tags,
    note: note,
    rawNote: [drank ? drinkLabel : '', tags.join('、'), note].filter(Boolean).join(' / '),
  };
}

function formatDateCell_(val) {
  if (!val && val !== 0) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return '';
  return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
}

function formatTimeCell_(val) {
  if (!val && val !== 0) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, CONFIG.TIMEZONE, 'HH:mm');
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  return pad2_(m[1]) + ':' + m[2];
}

function parseNumeric_(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : Math.round(val);
  const s = String(val).trim();
  if (!s || s === '-') return null;
  const n = Number(s);
  return isNaN(n) ? null : Math.round(n);
}

function parseLegacyNote_(raw) {
  if (!raw) {
    return { drank: false, drinkLabel: '沒喝酒', drinkCc: null, extraNote: '' };
  }
  const hasAlcohol = /酒|厚酒/.test(raw);
  if (!hasAlcohol) {
    return { drank: false, drinkLabel: '沒喝酒', drinkCc: null, extraNote: raw };
  }
  const ccMatch = raw.match(/(\d+)\s*(?:cc|ml|CC|ML)/i);
  const cc = ccMatch ? parseInt(ccMatch[1], 10) : null;
  let label = '喝酒';
  if (/厚酒/.test(raw)) {
    label = '厚酒';
  } else if (/聚餐/.test(raw)) {
    label = '聚餐喝酒';
  } else if (cc !== null) {
    label = '酒 ' + cc + 'cc';
  }
  // 若原文有額外資訊（例如飯店名或備註），保留於 extraNote
  const cleaned = raw.replace(/^(?:喝酒|厚酒|酒\s*\d+\s*cc)$/i, '').trim();
  return {
    drank: true,
    drinkLabel: label,
    drinkCc: cc,
    extraNote: cleaned === raw ? raw : cleaned,
  };
}

function pad2_(n) {
  const s = String(n);
  return s.length < 2 ? '0' + s : s;
}
