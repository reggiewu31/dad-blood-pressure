/**
 * 連線設定、本機快取、Google Apps Script API 同步、
 * 爸爸裝置一鍵設定連結 (#setup=...) 與 CSV 匯出。
 */

const STORAGE_KEYS = {
  SETTINGS: 'bp_tracker_settings_v1',
  LOCAL_RECORDS: 'bp_tracker_local_records_v1',
  CLOUD_CACHE: 'bp_tracker_cloud_cache_v1',
};

export const DEFAULT_SETTINGS = {
  apiUrl: '',
  hrLow: 45,
  hrHigh: 110,
  customTags: ['身體不適', '頭暈', '沒睡好', '忘記吃藥', '剛運動完', '量第二次'],
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      customTags: Array.isArray(parsed.customTags) && parsed.customTags.length
        ? parsed.customTags
        : DEFAULT_SETTINGS.customTags,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
}

export function isCloudConfigured(settings) {
  return Boolean(settings && settings.apiUrl && /^https:\/\/script\.google\.com\//.test(settings.apiUrl.trim()));
}

/**
 * 檢查網址 #setup=...（利用 URL hash 傳遞，不經過伺服器日誌）
 * 點開爸爸專屬設定連結後自動寫入設定並清除網址列
 */
export function tryImportSetupFromHash() {
  const hash = window.location.hash || '';
  const match = hash.match(/setup=([A-Za-z0-9\-_]+)/);
  if (!match) return null;

  try {
    const b64 = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonStr = decodeURIComponent(escape(atob(b64)));
    const payload = JSON.parse(jsonStr);
    if (payload && payload.apiUrl) {
      const current = loadSettings();
      const merged = {
        ...current,
        apiUrl: String(payload.apiUrl).trim(),
      };
      saveSettings(merged);
      // 清除網址列中的設定參數避免外露
      history.replaceState(null, '', window.location.pathname + window.location.search);
      return merged;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * 產生爸爸手機／平板一鍵設定連結
 */
export function buildSetupLink(apiUrl) {
  const payload = JSON.stringify({ apiUrl: apiUrl.trim() });
  const encoded = btoa(unescape(encodeURIComponent(payload)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const base = window.location.origin + window.location.pathname;
  return `${base}#setup=${encoded}`;
}

export function loadLocalRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_RECORDS);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveLocalRecords(records) {
  localStorage.setItem(STORAGE_KEYS.LOCAL_RECORDS, JSON.stringify(records));
}

export function loadCloudCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CLOUD_CACHE);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCloudCache(records) {
  try {
    localStorage.setItem(STORAGE_KEYS.CLOUD_CACHE, JSON.stringify(records));
  } catch {
    // 若儲存空間不足忽略快取失敗
  }
}

/**
 * 呼叫 Google Apps Script GET
 */
async function gasGet(apiUrl, params) {
  const url = new URL(apiUrl.trim());
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.message || data.error || '試算表回應錯誤');
  return data;
}

/**
 * 呼叫 Google Apps Script POST
 * 使用 text/plain;charset=utf-8 避開瀏覽器 CORS preflight (OPTIONS)
 */
async function gasPost(apiUrl, bodyObj) {
  const res = await fetch(apiUrl.trim(), {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(bodyObj),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!data.ok) throw new Error(data.message || data.error || '試算表寫入失敗');
  return data;
}

export async function pingCloud(apiUrl) {
  return gasGet(apiUrl, { action: 'ping' });
}

export async function fetchCloudRecords(settings) {
  const data = await gasGet(settings.apiUrl, { action: 'list' });
  const records = Array.isArray(data.records) ? data.records : [];
  saveCloudCache(records);
  return { records, meta: data.meta || {} };
}

export async function addCloudRecord(settings, record) {
  const data = await gasPost(settings.apiUrl, {
    action: 'add',
    record,
  });
  return data.record;
}

export async function updateCloudRecord(settings, record) {
  const data = await gasPost(settings.apiUrl, {
    action: 'update',
    record,
  });
  return data.record;
}

export async function deleteCloudRecord(settings, id) {
  return gasPost(settings.apiUrl, {
    action: 'delete',
    id,
  });
}

/**
 * 匯出目前紀錄為 UTF-8 BOM CSV（Excel / Google Sheets 開啟中文不亂碼）
 */
export function exportRecordsCsv(records) {
  const headers = ['日期', '時間', '收縮壓', '舒張壓', '心率', '飲酒標籤', '飲酒量(cc)', '狀況標籤', '備註', '來源'];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const r of records) {
    lines.push([
      r.date,
      r.periodLabel || r.time,
      r.sys,
      r.dia,
      r.hr ?? '',
      r.drinkLabel || '沒喝酒',
      r.drinkCc ?? '',
      (r.tags || []).join('、'),
      r.note || '',
      r.source === 'legacy' ? '工作表1' : '血壓紀錄',
    ].map(esc).join(','));
  }
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `血壓紀錄_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
