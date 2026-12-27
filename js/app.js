import {
  classifyBP,
  checkHeartRate,
  validateReading,
  getLocalDateStr,
  getLocalTimeStr,
  formatChineseDate,
  filterRecordsByRange,
  analyzeAlcoholImpact,
  formatSigned,
  buildMedicalSummary,
  generateDemoRecords,
} from './bp-logic.js';
import { renderTrendChart, renderBreakdownChart } from './charts.js';
import {
  loadSettings,
  saveSettings,
  isCloudConfigured,
  tryImportSetupFromHash,
  buildSetupLink,
  loadLocalRecords,
  saveLocalRecords,
  loadCloudCache,
  saveCloudCache,
  pingCloud,
  fetchCloudRecords,
  addCloudRecord,
  updateCloudRecord,
  deleteCloudRecord,
  exportRecordsCsv,
} from './api.js';

const DRINK_OPTIONS = [
  { id: 'none', label: '沒喝酒', icon: '🚫', text: '沒喝酒', cc: null, isNoDrink: true },
  { id: 'cc500', label: '酒 500cc', icon: '🍺', text: '酒 500cc', cc: 500 },
  { id: 'cc600', label: '酒 600cc', icon: '🍺', text: '酒 600cc', cc: 600 },
  { id: 'strong', label: '厚酒', icon: '🥃', text: '厚酒', cc: null },
  { id: 'party', label: '聚餐喝酒', icon: '🍻', text: '聚餐喝酒', cc: null },
  { id: 'custom', label: '自訂酒量', icon: '🍷', text: '自訂酒量', cc: 500, isCustom: true },
];

const state = {
  settings: loadSettings(),
  records: [],
  activeTab: 'record',
  // 表單狀態
  editingId: null,
  focusedField: 'sys', // 'sys' | 'dia' | 'hr'
  fields: { sys: '', dia: '', hr: '' },
  manualTime: false,
  date: getLocalDateStr(),
  time: getLocalTimeStr(),
  drinkId: 'none',
  customCc: 500,
  selectedTags: new Set(),
  extrasOpen: false,
  note: '',
  fontXL: localStorage.getItem('bp_tracker_font_xl') === '1',
  justSavedRecord: null,
  pendingDeleteRecord: null,
  // 圖表與歷史篩選狀態
  range: '30',
  breakdownMode: 'freq', // 'freq' (近7天頻率) | 'vol' (單次酒量反彈)
  chartAlcoholOnly: false,
  chartShowHr: false,
  selectedChartId: null,
  historyFilter: 'all',
  historyLimit: 25,
  reportDays: '30',
  isSaving: false,
};

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastTimer = null;
function showToast(msg, duration = 2600) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function setSyncStatus(mode, text) {
  const el = $('sync-status');
  el.className = `sync-badge sync-${mode}`;
  el.textContent = text;
}

/* ================= 初始化 ================= */

async function init() {
  const imported = tryImportSetupFromHash();
  if (imported) {
    state.settings = imported;
    showToast('✅ 已自動套用爸爸的試算表連線設定！', 3800);
  }

  renderDrinkChips();
  renderTagChips();
  applyFontScale();
  bindEvents();
  updateAutoTimeDisplay();
  renderFormFields();

  // 每 30 秒自動更新「現在時間」（若未開啟手動改時間且非編輯模式）
  setInterval(() => {
    if (!state.manualTime && !state.editingId) {
      state.date = getLocalDateStr();
      state.time = getLocalTimeStr();
      updateAutoTimeDisplay();
    }
  }, 30000);

  // 註冊 PWA Service Worker
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  await loadInitialData();
}

async function loadInitialData() {
  if (isCloudConfigured(state.settings)) {
    $('demo-banner').classList.add('hidden');
    // 先載入本機快取讓畫面瞬間顯示
    const cached = loadCloudCache();
    if (cached.length) {
      state.records = cached;
      renderDashboard();
    }
    await syncFromCloud(true);
  } else {
    setSyncStatus('local', '本機體驗模式');
    $('demo-banner').classList.remove('hidden');
    state.records = loadLocalRecords();
    renderDashboard();
  }
}

async function syncFromCloud(silent = false) {
  if (!isCloudConfigured(state.settings)) {
    if (!silent) showToast('尚未設定 Google 試算表網址，請點右上角「設定」');
    return;
  }
  setSyncStatus('busy', '🔄 同步中...');
  try {
    const { records } = await fetchCloudRecords(state.settings);
    state.records = records;
    setSyncStatus('cloud', `🟢 已同步（${records.length} 筆）`);
    renderDashboard();
    if (!silent) showToast('✅ 已從 Google 試算表更新最新紀錄');
  } catch (err) {
    setSyncStatus('error', '⚠️ 同步失敗（顯示快取）');
    if (!silent) showToast(`同步失敗：${err.message}`, 3600);
  }
}

/* ================= 事件綁定 ================= */

function bindEvents() {
  // 手機底部雙分頁
  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 頂部操作
  $('btn-font-toggle').addEventListener('click', toggleFontScale);
  $('btn-refresh').addEventListener('click', () => syncFromCloud(false));
  $('btn-report').addEventListener('click', openReportModal);
  $('btn-settings').addEventListener('click', openSettingsModal);

  // 時間切換
  $('btn-toggle-time').addEventListener('click', () => {
    const panel = $('manual-time-panel');
    const opening = panel.classList.toggle('hidden') === false;
    state.manualTime = opening;
    $('input-date').value = state.date;
    $('input-time').value = state.time;
  });

  $('input-date').addEventListener('change', (e) => {
    if (e.target.value) {
      state.date = e.target.value;
      state.manualTime = true;
      updateAutoTimeDisplay();
    }
  });
  $('input-time').addEventListener('change', (e) => {
    if (e.target.value) {
      state.time = e.target.value;
      state.manualTime = true;
      updateAutoTimeDisplay();
    }
  });
  $('btn-reset-now').addEventListener('click', () => {
    state.manualTime = false;
    state.date = getLocalDateStr();
    state.time = getLocalTimeStr();
    $('manual-time-panel').classList.add('hidden');
    updateAutoTimeDisplay();
  });

  // 三大血壓方框點選切換焦點
  document.querySelectorAll('.bp-box').forEach((box) => {
    box.addEventListener('click', () => {
      state.focusedField = box.dataset.field;
      renderFormFields();
    });
  });

  // 自訂超大數字鍵盤
  document.querySelectorAll('.keypad .key').forEach((btn) => {
    btn.addEventListener('click', () => handleKeyPress(btn.dataset.key));
  });

  $('btn-prev-field').addEventListener('click', () => stepField(-1));
  $('btn-next-field').addEventListener('click', () => stepField(1));

  // 自訂酒量加減與預設 cc
  $('btn-cc-minus').addEventListener('click', () => adjustCustomCc(-50));
  $('btn-cc-plus').addEventListener('click', () => adjustCustomCc(50));
  document.querySelectorAll('.cc-presets .chip-mini').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.customCc = Number(btn.dataset.cc);
      $('cc-value').textContent = state.customCc;
    });
  });

  // 選填備註區展開與語音輸入
  $('btn-toggle-extras').addEventListener('click', () => {
    state.extrasOpen = !state.extrasOpen;
    $('extras-panel').classList.toggle('hidden', !state.extrasOpen);
    $('btn-toggle-extras').classList.toggle('is-open', state.extrasOpen);
    updateExtrasBadge();
  });
  $('input-note').addEventListener('input', (e) => {
    state.note = e.target.value;
    updateExtrasBadge();
  });
  $('btn-voice').addEventListener('click', startVoiceInput);

  // 儲存與取消編輯
  $('btn-save').addEventListener('click', handleSave);
  $('btn-cancel-edit').addEventListener('click', cancelEditMode);

  // 剛儲存完的後悔藥卡片按鈕
  $('btn-saved-edit').addEventListener('click', () => {
    if (state.justSavedRecord) startEditRecord(state.justSavedRecord);
  });
  $('btn-saved-delete').addEventListener('click', () => {
    if (state.justSavedRecord) openDeleteModal(state.justSavedRecord);
  });
  $('btn-saved-new').addEventListener('click', () => {
    $('just-saved-card').classList.add('hidden');
    state.justSavedRecord = null;
    resetForm();
  });

  // 緊急警示彈窗
  $('btn-emergency-ok').addEventListener('click', () => $('emergency-modal').classList.add('hidden'));
  $('btn-emergency-edit').addEventListener('click', () => {
    $('emergency-modal').classList.add('hidden');
    if (state.justSavedRecord) startEditRecord(state.justSavedRecord);
  });

  // 刪除確認彈窗
  $('btn-delete-cancel').addEventListener('click', () => {
    $('delete-modal').classList.add('hidden');
    state.pendingDeleteRecord = null;
  });
  $('btn-delete-confirm').addEventListener('click', confirmDelete);

  // 未連線橫幅按鈕
  $('btn-banner-connect').addEventListener('click', openSettingsModal);
  $('btn-banner-sample').addEventListener('click', handleLoadSampleData);

  // 圖表區間、濾鏡
  $('range-selector').querySelectorAll('.range-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.range = btn.dataset.range;
      state.selectedChartId = null;
      $('range-selector').querySelectorAll('.range-btn').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.range === state.range)
      );
      renderDashboard();
    });
  });

  $('btn-chart-alcohol-only').addEventListener('click', () => {
    state.chartAlcoholOnly = !state.chartAlcoholOnly;
    $('btn-chart-alcohol-only').classList.toggle('is-active', state.chartAlcoholOnly);
    renderDashboard();
  });
  $('btn-chart-show-hr').addEventListener('click', () => {
    state.chartShowHr = !state.chartShowHr;
    $('btn-chart-show-hr').classList.toggle('is-active', state.chartShowHr);
    renderDashboard();
  });

  // 累積頻率 vs 單次酒量反彈切換
  document.querySelectorAll('[data-breakdown]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.breakdownMode = btn.dataset.breakdown;
      document.querySelectorAll('[data-breakdown]').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.breakdown === state.breakdownMode)
      );
      renderDashboard();
    });
  });

  // 歷史紀錄過濾與載入更多
  $('history-filter-bar').querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.historyFilter = btn.dataset.filter;
      state.historyLimit = 25;
      $('history-filter-bar').querySelectorAll('.filter-chip').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.filter === state.historyFilter)
      );
      renderHistoryList();
    });
  });
  $('btn-load-more').addEventListener('click', () => {
    state.historyLimit += 30;
    renderHistoryList();
  });

  // 回診摘要彈窗
  $('report-period-bar').querySelectorAll('.filter-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reportDays = btn.dataset.days;
      $('report-period-bar').querySelectorAll('.filter-chip').forEach((b) =>
        b.classList.toggle('is-active', b.dataset.days === state.reportDays)
      );
      renderReportContent();
    });
  });
  $('btn-copy-report').addEventListener('click', copyReportText);
  $('btn-print-report').addEventListener('click', () => window.print());

  // 設定彈窗
  $('btn-test-connect').addEventListener('click', handleTestAndConnect);
  $('btn-disconnect').addEventListener('click', handleDisconnect);
  $('btn-copy-setup-link').addEventListener('click', handleCopySetupLink);
  $('btn-save-prefs').addEventListener('click', handleSavePrefs);
  $('btn-load-sample').addEventListener('click', handleLoadSampleData);
  $('btn-export-csv').addEventListener('click', () => exportRecordsCsv(state.records));
  $('btn-clear-local').addEventListener('click', handleClearLocal);

  // 共用關閉彈窗
  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => $(el.dataset.closeModal).classList.add('hidden'));
  });
}

function switchTab(tab) {
  state.activeTab = tab;
  $('panel-record').classList.toggle('is-active', tab === 'record');
  $('panel-dashboard').classList.toggle('is-active', tab === 'dashboard');
  $('tab-record').classList.toggle('is-active', tab === 'record');
  $('tab-dashboard').classList.toggle('is-active', tab === 'dashboard');
  if (tab === 'dashboard') {
    renderDashboard();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ================= 數字鍵盤與輸入邏輯 ================= */

const FIELD_ORDER = ['sys', 'dia', 'hr'];

function stepField(dir) {
  const idx = FIELD_ORDER.indexOf(state.focusedField);
  const nextIdx = Math.max(0, Math.min(FIELD_ORDER.length - 1, idx + dir));
  state.focusedField = FIELD_ORDER[nextIdx];
  renderFormFields();
}

function handleKeyPress(key) {
  const f = state.focusedField;
  let cur = state.fields[f];
  $('form-error').classList.add('hidden');

  if (key === 'clear') {
    state.fields[f] = '';
    renderFormFields();
    return;
  }

  if (key === 'backspace') {
    if (cur.length > 0) {
      state.fields[f] = cur.slice(0, -1);
    } else {
      // 目前欄位已空時退格，貼心退回上一欄
      stepField(-1);
      return;
    }
    renderFormFields();
    return;
  }

  // 數字鍵（每欄最多 3 位數）
  if (cur.length >= 3) return;
  if (cur === '0') cur = '';
  const nextVal = cur + key;
  state.fields[f] = nextVal;

  // 智慧自動跳下一欄（特別照顧舒張壓破百如 104 的情境！）
  const firstDigit = nextVal[0];
  let shouldAdvance = false;
  if (f === 'sys') {
    // 1xx / 2xx 等滿 3 碼；若開頭為 5~9（極少數低血壓如 88）等滿 2 碼
    if ((firstDigit === '1' || firstDigit === '2') && nextVal.length === 3) shouldAdvance = true;
    else if (firstDigit >= '5' && firstDigit <= '9' && nextVal.length === 2) shouldAdvance = true;
  } else if (f === 'dia') {
    // 若開頭是 1（代表 100~180 如 104），等滿 3 碼；若開頭是 3~9（如 85），滿 2 碼就自動跳到心率
    if (firstDigit === '1' && nextVal.length === 3) shouldAdvance = true;
    else if (firstDigit >= '3' && firstDigit <= '9' && nextVal.length === 2) shouldAdvance = true;
  }

  if (shouldAdvance) {
    stepField(1);
  } else {
    renderFormFields();
  }
}

function applyFontScale() {
  document.documentElement.classList.toggle('font-xl', state.fontXL);
  const btn = $('btn-font-toggle');
  btn.classList.toggle('is-active', state.fontXL);
  btn.querySelector('span:last-child').textContent = state.fontXL ? '標準大字' : '特大字';
}

function toggleFontScale() {
  state.fontXL = !state.fontXL;
  localStorage.setItem('bp_tracker_font_xl', state.fontXL ? '1' : '0');
  applyFontScale();
  showToast(state.fontXL ? '🔍 已切換成「特大字體」' : '已切換成「大字體」');
}

function updateExtrasBadge() {
  const count = state.selectedTags.size + ($('input-note').value.trim() ? 1 : 0);
  const badge = $('extras-badge');
  if (count > 0) {
    badge.textContent = `已填 ${count} 項 ${state.extrasOpen ? '▲' : '▼'}`;
  } else {
    badge.textContent = state.extrasOpen ? '收起來 ▲' : '可不填 ▼';
  }
}

function updateStepGuide() {
  const el = $('step-guide-text');
  const hasSys = Boolean(state.fields.sys);
  const hasDia = Boolean(state.fields.dia);
  const hasHr = Boolean(state.fields.hr);

  if (state.focusedField === 'sys') {
    el.innerHTML = '請點下面數字，輸入 <strong>高壓（收縮壓）</strong>';
  } else if (state.focusedField === 'dia') {
    el.innerHTML = '很好！接著輸入 <strong>低壓（舒張壓）</strong>';
  } else if (!hasHr) {
    el.innerHTML = '最後輸入 <strong>心跳（脈搏）</strong>，沒量可跳過';
  } else if (hasSys && hasDia) {
    el.innerHTML = '✅ 數字都輸入好了！選完有沒有喝酒就能存起來';
  } else {
    el.innerHTML = '請點上方方框，補填缺少的數字';
  }
}

function renderFormFields() {
  for (const f of FIELD_ORDER) {
    const box = $(`box-${f}`);
    const valEl = $(`val-${f}`);
    box.classList.toggle('is-focused', state.focusedField === f);
    const v = state.fields[f];
    valEl.textContent = v || '---';
    valEl.classList.toggle('is-empty', !v);
  }

  updateStepGuide();

  // 即時血壓分級預覽
  const preview = $('live-bp-preview');
  const sys = Number(state.fields.sys);
  const dia = Number(state.fields.dia);
  if (state.fields.sys && state.fields.dia && sys >= 50 && dia >= 30 && sys > dia) {
    const lv = classifyBP(sys, dia);
    preview.className = `live-preview ${lv.cssClass}`;
    preview.innerHTML = `<span>${lv.emoji} ${lv.label}</span><span>${sys} / ${dia}</span>`;
    preview.classList.remove('hidden');
  } else {
    preview.classList.add('hidden');
  }
}

function updateAutoTimeDisplay() {
  $('auto-time-label').textContent = `${formatChineseDate(state.date)}  ${state.time}`;
}

/* ================= 飲酒與狀況快捷按鈕 ================= */

function renderDrinkChips() {
  const wrap = $('drink-chips');
  wrap.innerHTML = DRINK_OPTIONS.map((opt) => {
    const sel = state.drinkId === opt.id;
    const cls = opt.isNoDrink ? 'chip chip-nodrink' : 'chip chip-drink';
    const check = sel ? '<span class="check-mark" aria-hidden="true">✓</span>' : '';
    return `<button type="button" class="${cls} ${sel ? 'is-selected' : ''}" data-drink-id="${opt.id}"><span class="drink-emoji" aria-hidden="true">${opt.icon}</span><span>${opt.text}</span>${check}</button>`;
  }).join('');

  wrap.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.drinkId = btn.dataset.drinkId;
      renderDrinkChips();
      $('custom-cc-panel').classList.toggle('hidden', state.drinkId !== 'custom');
      $('cc-value').textContent = state.customCc;
    });
  });

  $('custom-cc-panel').classList.toggle('hidden', state.drinkId !== 'custom');
}

function adjustCustomCc(delta) {
  state.customCc = Math.max(50, Math.min(2000, state.customCc + delta));
  $('cc-value').textContent = state.customCc;
}

function renderTagChips() {
  const wrap = $('tag-chips');
  const tags = state.settings.customTags || [];
  wrap.innerHTML = tags.map((tag) => {
    const sel = state.selectedTags.has(tag);
    return `<button type="button" class="chip ${sel ? 'is-selected' : ''}" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`;
  }).join('');

  wrap.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tag;
      if (state.selectedTags.has(t)) state.selectedTags.delete(t);
      else state.selectedTags.add(t);
      renderTagChips();
      updateExtrasBadge();
    });
  });
}

function startVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const statusEl = $('voice-status');
  const btn = $('btn-voice');

  if (!SpeechRecognition) {
    statusEl.textContent = '請點輸入框，直接按手機鍵盤上的 🎤 麥克風說話即可！';
    $('input-note').focus();
    return;
  }

  const recog = new SpeechRecognition();
  recog.lang = 'zh-TW';
  recog.interimResults = false;
  btn.classList.add('is-listening');
  statusEl.textContent = '🎙️ 請開始說話...';

  recog.onresult = (e) => {
    const spoken = e.results[0][0].transcript;
    const prev = $('input-note').value.trim();
    const combined = prev ? `${prev} ${spoken}` : spoken;
    $('input-note').value = combined;
    state.note = combined;
    statusEl.textContent = '✅ 已轉成文字';
  };
  recog.onerror = () => {
    statusEl.textContent = '語音辨識未成功，請再試一次或改用鍵盤麥克風';
  };
  recog.onend = () => {
    btn.classList.remove('is-listening');
  };
  recog.start();
}

/* ================= 儲存、修改、刪除 ================= */

function getSelectedDrinkPayload() {
  const opt = DRINK_OPTIONS.find((o) => o.id === state.drinkId) || DRINK_OPTIONS[0];
  if (opt.id === 'none') {
    return { drank: false, drinkLabel: '沒喝酒', drinkCc: null };
  }
  if (opt.id === 'custom') {
    return { drank: true, drinkLabel: `酒 ${state.customCc}cc`, drinkCc: state.customCc };
  }
  return { drank: true, drinkLabel: opt.label, drinkCc: opt.cc };
}

async function handleSave() {
  if (state.isSaving) return;

  const check = validateReading(state.fields.sys, state.fields.dia, state.fields.hr);
  const errEl = $('form-error');
  if (!check.valid) {
    errEl.textContent = '⚠️ ' + check.message;
    errEl.classList.remove('hidden');
    return;
  }
  errEl.classList.add('hidden');

  // 非編輯模式且未手動改時間時，自動押上按下儲存當下的最新時間
  if (!state.editingId && !state.manualTime) {
    state.date = getLocalDateStr();
    state.time = getLocalTimeStr();
    updateAutoTimeDisplay();
  }

  const drink = getSelectedDrinkPayload();
  const payload = {
    id: state.editingId || `bp_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
    source: 'app',
    editable: true,
    date: state.date,
    time: state.time,
    periodLabel: '',
    sys: check.sys,
    dia: check.dia,
    hr: check.hr,
    drank: drink.drank,
    drinkLabel: drink.drinkLabel,
    drinkCc: drink.drinkCc,
    tags: Array.from(state.selectedTags),
    note: $('input-note').value.trim(),
  };

  state.isSaving = true;
  const saveBtn = $('btn-save');
  const origText = saveBtn.textContent;
  saveBtn.disabled = true;
  saveBtn.textContent = '⏳ 正在儲存...';

  try {
    let savedRecord = payload;
    const isEdit = Boolean(state.editingId);

    if (isCloudConfigured(state.settings)) {
      savedRecord = isEdit
        ? await updateCloudRecord(state.settings, payload)
        : await addCloudRecord(state.settings, payload);
      // 同步更新記憶體列表
      if (isEdit) {
        state.records = state.records.map((r) => (r.id === savedRecord.id ? savedRecord : r));
      } else {
        state.records = [savedRecord, ...state.records];
      }
      sortRecordsInPlace();
      saveCloudCache(state.records);
      setSyncStatus('cloud', `🟢 已同步（${state.records.length} 筆）`);
    } else {
      if (isEdit) {
        state.records = state.records.map((r) => (r.id === savedRecord.id ? savedRecord : r));
      } else {
        state.records = [savedRecord, ...state.records];
      }
      sortRecordsInPlace();
      saveLocalRecords(state.records);
    }

    state.editingId = null;
    $('edit-banner').classList.add('hidden');
    state.justSavedRecord = savedRecord;

    renderJustSavedCard(savedRecord);
    resetForm();
    renderDashboard();
    showToast(isEdit ? '✅ 已更新這筆血壓紀錄！' : '✅ 已儲存這筆血壓紀錄！');

    // 緊急高血壓彈窗警示
    const lv = classifyBP(savedRecord.sys, savedRecord.dia);
    if (lv && lv.isUrgent) {
      $('emergency-reading').textContent = `${savedRecord.sys} / ${savedRecord.dia} mmHg`;
      $('emergency-modal').classList.remove('hidden');
      if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]);
    }
  } catch (err) {
    errEl.textContent = `⚠️ 儲存失敗：${err.message}（請確認網路或試算表連線設定）`;
    errEl.classList.remove('hidden');
  } finally {
    state.isSaving = false;
    saveBtn.disabled = false;
    saveBtn.textContent = state.editingId ? '💾 存好修改' : '✅ 寫好了，存起來！';
  }
}

function sortRecordsInPlace() {
  state.records.sort((a, b) => {
    const ka = `${a.date}T${a.time || '00:00'}`;
    const kb = `${b.date}T${b.time || '00:00'}`;
    return ka < kb ? 1 : (ka > kb ? -1 : 0);
  });
}

function renderJustSavedCard(rec) {
  const card = $('just-saved-card');
  const lv = classifyBP(rec.sys, rec.dia);
  card.className = `card saved-card ${lv.cssClass}`;
  card.style.borderColor = lv.color;

  const badge = $('saved-status-badge');
  badge.textContent = `${lv.emoji} ${lv.label}`;
  badge.style.background = lv.color;
  badge.style.color = '#FFFFFF';

  $('saved-card-time').textContent = `${formatChineseDate(rec.date)} ${rec.time}`;
  $('saved-card-numbers').innerHTML = `${rec.sys} / ${rec.dia} <small>mmHg</small>` +
    (rec.hr !== null ? ` &nbsp; <small>💓 ${rec.hr}</small>` : '');
  $('saved-card-advice').textContent = lv.advice;

  const hrMsg = checkHeartRate(rec.hr, state.settings);
  const hrNoteEl = $('saved-card-hr-note');
  if (hrMsg) {
    hrNoteEl.textContent = hrMsg;
    hrNoteEl.classList.remove('hidden');
  } else {
    hrNoteEl.classList.add('hidden');
  }

  const pills = [];
  if (rec.drank) pills.push(`<span class="meta-pill meta-pill-drink"><span class="pill-beer-icon" aria-hidden="true">🍺</span>${escapeHtml(rec.drinkLabel)}</span>`);
  else pills.push('<span class="meta-pill">🚫 沒喝酒</span>');
  for (const t of rec.tags || []) {
    pills.push(`<span class="meta-pill">${escapeHtml(t)}</span>`);
  }
  if (rec.note) {
    pills.push(`<span class="meta-pill">📝 ${escapeHtml(rec.note)}</span>`);
  }
  $('saved-card-meta').innerHTML = pills.join('');
  card.classList.remove('hidden');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function resetForm() {
  state.editingId = null;
  state.focusedField = 'sys';
  state.fields = { sys: '', dia: '', hr: '' };
  state.manualTime = false;
  state.date = getLocalDateStr();
  state.time = getLocalTimeStr();
  state.drinkId = 'none';
  state.selectedTags.clear();
  state.extrasOpen = false;
  state.note = '';
  $('input-note').value = '';
  $('extras-panel').classList.add('hidden');
  $('btn-toggle-extras').classList.remove('is-open');
  $('manual-time-panel').classList.add('hidden');
  $('edit-banner').classList.add('hidden');
  $('form-error').classList.add('hidden');
  $('btn-save').textContent = '✅ 寫好了，存起來！';
  updateAutoTimeDisplay();
  renderFormFields();
  renderDrinkChips();
  renderTagChips();
  updateExtrasBadge();
}

function startEditRecord(rec) {
  if (!rec || !rec.editable) {
    showToast('這筆是舊版「工作表1」的歷史資料，為保護原檔不提供直接修改');
    return;
  }
  state.editingId = rec.id;
  state.fields = {
    sys: rec.sys !== null ? String(rec.sys) : '',
    dia: rec.dia !== null ? String(rec.dia) : '',
    hr: rec.hr !== null ? String(rec.hr) : '',
  };
  state.focusedField = 'sys';
  state.date = rec.date;
  state.time = rec.time || '00:00';
  state.manualTime = true;

  // 還原飲酒選項
  if (!rec.drank) {
    state.drinkId = 'none';
  } else {
    const exact = DRINK_OPTIONS.find((o) => o.label === rec.drinkLabel);
    if (exact) {
      state.drinkId = exact.id;
    } else {
      state.drinkId = 'custom';
      state.customCc = rec.drinkCc || 500;
      $('cc-value').textContent = state.customCc;
    }
  }

  state.selectedTags = new Set(rec.tags || []);
  state.note = rec.note || '';
  $('input-note').value = state.note;
  state.extrasOpen = Boolean(state.note || state.selectedTags.size);
  $('extras-panel').classList.toggle('hidden', !state.extrasOpen);
  $('btn-toggle-extras').classList.toggle('is-open', state.extrasOpen);

  $('edit-banner-time').textContent = `${formatChineseDate(rec.date)} ${rec.time}`;
  $('edit-banner').classList.remove('hidden');
  $('just-saved-card').classList.add('hidden');
  $('btn-save').textContent = '💾 存好修改';

  updateAutoTimeDisplay();
  renderFormFields();
  renderDrinkChips();
  renderTagChips();
  updateExtrasBadge();
  switchTab('record');
}

function cancelEditMode() {
  resetForm();
  showToast('已取消修改');
}

function openDeleteModal(rec) {
  if (!rec || !rec.editable) return;
  state.pendingDeleteRecord = rec;
  $('delete-summary').innerHTML = `
    <div>${formatChineseDate(rec.date)} ${rec.time}</div>
    <div style="font-size:1.4rem;margin-top:4px">${rec.sys} / ${rec.dia} mmHg ${rec.hr !== null ? `・ 💓 ${rec.hr}` : ''}</div>
    ${rec.drank ? `<div style="color:#9A3412;margin-top:4px">🍺 ${escapeHtml(rec.drinkLabel)}</div>` : ''}
  `;
  $('delete-modal').classList.remove('hidden');
}

async function confirmDelete() {
  const rec = state.pendingDeleteRecord;
  if (!rec) return;
  const btn = $('btn-delete-confirm');
  btn.disabled = true;
  btn.textContent = '⏳ 刪除中...';

  try {
    if (isCloudConfigured(state.settings)) {
      await deleteCloudRecord(state.settings, rec.id);
      state.records = state.records.filter((r) => r.id !== rec.id);
      saveCloudCache(state.records);
      setSyncStatus('cloud', `🟢 已同步（${state.records.length} 筆）`);
    } else {
      state.records = state.records.filter((r) => r.id !== rec.id);
      saveLocalRecords(state.records);
    }

    if (state.justSavedRecord && state.justSavedRecord.id === rec.id) {
      state.justSavedRecord = null;
      $('just-saved-card').classList.add('hidden');
    }
    if (state.editingId === rec.id) {
      resetForm();
    }

    $('delete-modal').classList.add('hidden');
    state.pendingDeleteRecord = null;
    renderDashboard();
    showToast('🗑️ 已刪除該筆紀錄');
  } catch (err) {
    showToast(`刪除失敗：${err.message}`, 3500);
  } finally {
    btn.disabled = false;
    btn.textContent = '🗑️ 確定刪除';
  }
}

/* ================= 圖表、飲酒分析與歷史列表 ================= */

function renderDashboard() {
  const ranged = filterRecordsByRange(state.records, state.range);
  const analysis = analyzeAlcoholImpact(ranged, state.records);

  renderAlcoholWidget(analysis, ranged.length);

  renderTrendChart(
    $('trend-chart'),
    analysis.enriched,
    {
      showHr: state.chartShowHr,
      alcoholOnly: state.chartAlcoholOnly,
      selectedId: state.selectedChartId,
    },
    (pt) => {
      state.selectedChartId = pt.id;
      showChartTooltip(pt);
      renderDashboard();
    }
  );

  renderHistoryList(analysis.enriched);
}

function renderAlcoholWidget(a, totalCount) {
  $('alcohol-range-count').textContent = `共 ${totalCount} 筆`;

  const deltaBadge = (delta, prefix = '較基準') => {
    if (!delta) return '';
    const cls = delta.sys >= 3 ? 'delta-up' : (delta.sys <= -3 ? 'delta-down' : 'delta-flat');
    return `<div class="compare-delta ${cls}">${prefix} ${formatSigned(delta.sys)}/${formatSigned(delta.dia)}</div>`;
  };

  $('alcohol-compare-grid').innerHTML = `
    <div class="compare-tile">
      <div class="compare-label"><span class="compare-icon-lg">🌿</span>平常沒喝</div>
      <div class="compare-sub">超過 1 天沒喝酒</div>
      <div class="compare-bp">${a.baselineAvg.sys !== null ? `${a.baselineAvg.sys}/${a.baselineAvg.dia}` : '--/--'}</div>
      <div class="compare-count">${a.baselineAvg.hr !== null ? `💓心跳 ${a.baselineAvg.hr} · ` : ''}${a.baselineAvg.count} 次</div>
    </div>
    <div class="compare-tile tile-depressor">
      <div class="compare-label"><span class="compare-icon-lg">🍺</span>剛喝～隔天早</div>
      <div class="compare-sub">12 小時內（常會偏低）</div>
      <div class="compare-bp">${a.depressorAvg.sys !== null ? `${a.depressorAvg.sys}/${a.depressorAvg.dia}` : '--/--'}</div>
      ${deltaBadge(a.deltaDepressorVsBase, '比平常')}
      <div class="compare-count">${a.depressorAvg.hr !== null ? `💓心跳 ${a.depressorAvg.hr} · ` : ''}${a.depressorAvg.count} 次</div>
    </div>
    <div class="compare-tile tile-rebound">
      <div class="compare-label"><span class="compare-icon-lg">⚡</span>隔天下午～晚</div>
      <div class="compare-sub">13–24 小時（易反彈高）</div>
      <div class="compare-bp">${a.reboundAvg.sys !== null ? `${a.reboundAvg.sys}/${a.reboundAvg.dia}` : '--/--'}</div>
      ${a.deltaReboundVsDepressor ? deltaBadge(a.deltaReboundVsDepressor, '比剛喝完') : deltaBadge(a.deltaReboundVsBase, '比平常')}
      <div class="compare-count">${a.reboundAvg.hr !== null ? `💓心跳 ${a.reboundAvg.hr} · ` : ''}${a.reboundAvg.count} 次</div>
    </div>
  `;

  $('alcohol-insight').textContent = '💡 ' + a.insightText;

  const isFreq = state.breakdownMode === 'freq';
  $('breakdown-title').textContent = isFreq
    ? '📆 一週喝越多天，血壓越高嗎？'
    : '🥃 喝不同酒量，隔天反彈血壓比較';
  renderBreakdownChart(
    $('volume-chart'),
    $('volume-chart-wrap'),
    isFreq ? a.frequencyBuckets : a.volumeBuckets
  );
}

function showChartTooltip(pt) {
  const lv = classifyBP(pt.sys, pt.dia);
  const el = $('chart-tooltip');
  let phaseTag = '';
  if (pt.drank) {
    phaseTag = ` ・ <span style="color:#9A3412">🍺 ${escapeHtml(pt.drinkLabel)}（剛喝完常會暫時偏低）</span>`;
  } else if (pt.alcoholPhase === 'depressor') {
    phaseTag = ` ・ <span style="color:#1D4ED8">💧 喝完酒約 ${pt.hoursSinceDrink} 小時（暫時偏低期）</span>`;
  } else if (pt.alcoholPhase === 'rebound') {
    phaseTag = ` ・ <span style="color:#B91C1C">⚡ 喝完酒約 ${pt.hoursSinceDrink} 小時（隔天反彈變高期${pt.lastDrinkLabel ? '，前次：' + escapeHtml(pt.lastDrinkLabel) : ''}）</span>`;
  }
  const noteStr = pt.note ? ` ・ 📝 ${escapeHtml(pt.note)}` : '';
  el.innerHTML = `
    <strong>${pt.date} ${escapeHtml(pt.periodLabel || pt.time)}</strong>：
    <span style="color:${lv.color}">${pt.sys}/${pt.dia} mmHg（${lv.emoji} ${lv.shortLabel}）</span>
    ${pt.hr !== null ? `・ 💓 ${pt.hr}` : ''}
    ${phaseTag}${noteStr}
  `;
}

function renderHistoryList(preEnriched = null) {
  const listEl = $('history-list');
  const loadMoreBtn = $('btn-load-more');

  let items = preEnriched || analyzeAlcoholImpact(filterRecordsByRange(state.records, state.range), state.records).enriched;
  if (state.historyFilter === 'rebound') {
    items = items.filter((r) => r.alcoholPhase === 'rebound');
  } else if (state.historyFilter === 'drank') {
    items = items.filter((r) => r.drank);
  } else if (state.historyFilter === 'high') {
    items = items.filter((r) => r.sys >= 130 || r.dia >= 80);
  }

  if (!items.length) {
    listEl.innerHTML = '<div class="chart-empty">這個篩選條件下目前沒有紀錄</div>';
    loadMoreBtn.classList.add('hidden');
    return;
  }

  const visible = items.slice(0, state.historyLimit);
  listEl.innerHTML = visible.map((r) => {
    const lv = classifyBP(r.sys, r.dia);
    const timeLabel = r.periodLabel || r.time;
    const pills = [];
    if (r.drank) {
      pills.push(`<span class="meta-pill meta-pill-drink"><span class="pill-beer-icon" aria-hidden="true">🍺</span>${escapeHtml(r.drinkLabel)}</span>`);
    } else if (r.alcoholPhase === 'depressor') {
      pills.push(`<span class="meta-pill meta-pill-depressor">💧 喝完 ${r.hoursSinceDrink} 小時內</span>`);
    } else if (r.alcoholPhase === 'rebound') {
      pills.push(`<span class="meta-pill meta-pill-rebound">⚡ 喝完隔天反彈期</span>`);
    }
    for (const t of r.tags || []) pills.push(`<span class="meta-pill">${escapeHtml(t)}</span>`);
    if (r.note) pills.push(`<span class="meta-pill">📝 ${escapeHtml(r.note)}</span>`);

    const actionsHtml = r.editable
      ? `
        <div class="history-actions">
          <button type="button" class="btn-row-act btn-row-edit" data-edit-id="${escapeHtml(r.id)}">✏️ 修改</button>
          <button type="button" class="btn-row-act btn-row-del" data-del-id="${escapeHtml(r.id)}">🗑️ 刪除</button>
        </div>
      `
      : `<div class="history-actions"><span class="legacy-tag">📂 歷史資料（工作表1）</span></div>`;

    return `
      <div class="history-item" style="border-left-color:${lv.color}">
        <div class="history-top">
          <span class="history-date">${formatChineseDate(r.date)} ${escapeHtml(timeLabel)}</span>
          <span class="history-level" style="background:${lv.bg};color:${lv.color}">${lv.emoji} ${lv.shortLabel}</span>
        </div>
        <div class="history-main">
          <div>
            <span class="history-bp">${r.sys} / ${r.dia}</span>
            <small>mmHg</small>
            ${r.hr !== null ? `<span class="history-hr">💓 ${r.hr}</span>` : ''}
          </div>
        </div>
        ${pills.length ? `<div class="history-notes">${pills.join('')}</div>` : ''}
        ${actionsHtml}
      </div>
    `;
  }).join('');

  listEl.querySelectorAll('[data-edit-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.records.find((r) => r.id === btn.dataset.editId);
      if (rec) startEditRecord(rec);
    });
  });
  listEl.querySelectorAll('[data-del-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rec = state.records.find((r) => r.id === btn.dataset.delId);
      if (rec) openDeleteModal(rec);
    });
  });

  if (items.length > state.historyLimit) {
    loadMoreBtn.textContent = `載入更多（剩餘 ${items.length - state.historyLimit} 筆）`;
    loadMoreBtn.classList.remove('hidden');
  } else {
    loadMoreBtn.classList.add('hidden');
  }
}

/* ================= 回診摘要報告 ================= */

let lastReportText = '';

function openReportModal() {
  renderReportContent();
  $('report-modal').classList.remove('hidden');
}

function renderReportContent() {
  const labelMap = { '30': '近 30 天', '90': '近 90 天', all: '全部紀錄' };
  const rangeLabel = labelMap[state.reportDays] || '近 30 天';
  const filtered = filterRecordsByRange(state.records, state.reportDays);
  const summary = buildMedicalSummary(filtered, state.records, rangeLabel);
  lastReportText = summary.text;

  const el = $('report-content');
  if (summary.empty) {
    el.innerHTML = `<p>${summary.text}</p>`;
    return;
  }

  const a = summary.alcohol;
  el.innerHTML = `
    <div><strong>期間：</strong>${summary.dateSpan}（共 ${summary.overall.count} 筆）</div>
    <div class="report-grid">
      <div class="report-stat">
        <small>整體平均血壓</small>
        <strong>${summary.overall.sys} / ${summary.overall.dia}</strong>
        <small>${summary.overall.hr ? `平均心率 ${summary.overall.hr}` : ''}</small>
      </div>
      <div class="report-stat">
        <small>上午 / 下午晚上平均</small>
        <strong>${summary.morning.count ? `${summary.morning.sys}/${summary.morning.dia}` : '--'} · ${summary.evening.count ? `${summary.evening.sys}/${summary.evening.dia}` : '--'}</strong>
        <small>上午 ${summary.morning.count} 筆 / 下午晚上 ${summary.evening.count} 筆</small>
      </div>
      <div class="report-stat">
        <small>最高收縮壓紀錄</small>
        <strong style="color:#DC2626">${summary.maxSysRec.sys} / ${summary.maxSysRec.dia}</strong>
        <small>${summary.maxSysRec.date} ${summary.maxSysRec.drank ? '🍺' + escapeHtml(summary.maxSysRec.drinkLabel) : ''}</small>
      </div>
      <div class="report-stat">
        <small>酒精雙相效應（0–12h 降壓 vs 13–24h 反彈）</small>
        <strong>${a.depressorAvg.sys ?? '--'}/${a.depressorAvg.dia ?? '--'} → ${a.reboundAvg.sys ?? '--'}/${a.reboundAvg.dia ?? '--'}</strong>
        <small>平常基準(&gt;24h)：${a.baselineAvg.sys ?? '--'}/${a.baselineAvg.dia ?? '--'}</small>
      </div>
    </div>
    <div>
      <strong>成年人血壓分級次數：</strong>
      🟢正常 ${summary.counts.normal} ｜ 🟡偏高 ${summary.counts.elevated} ｜ 🟠第一期 ${summary.counts.stage1} ｜ 🔴第二期 ${summary.counts.stage2} ｜ 🚨危象 ${summary.counts.crisis} ｜ 🔵偏低 ${summary.counts.low}
    </div>
    ${a.frequencyBuckets.length > 1 ? `<div style="margin-top:6px"><strong>近 7 天飲酒頻率平均：</strong>${a.frequencyBuckets.map((b) => `${b.label} ${b.sys}/${b.dia}`).join(' ｜ ')}</div>` : ''}
    <div style="margin-top:8px;color:#0F4C45"><strong>醫學雙相分析小結：</strong>${escapeHtml(a.insightText)}</div>
  `;
}

async function copyReportText() {
  try {
    await navigator.clipboard.writeText(lastReportText);
    showToast('📋 已複製回診摘要文字，可直接貼到 LINE！');
  } catch {
    showToast('無法自動複製，請手動截圖或按列印');
  }
}

/* ================= 設定與連線 ================= */

function openSettingsModal() {
  $('setting-api-url').value = state.settings.apiUrl || '';
  $('setting-hr-low').value = state.settings.hrLow;
  $('setting-hr-high').value = state.settings.hrHigh;
  $('setting-custom-tags').value = (state.settings.customTags || []).join('、');
  $('connect-result').classList.add('hidden');
  $('setup-link-msg').classList.add('hidden');
  $('settings-modal').classList.remove('hidden');
}

async function handleTestAndConnect() {
  const apiUrl = $('setting-api-url').value.trim();
  const resEl = $('connect-result');

  if (!/^https:\/\/script\.google\.com\/.+\/exec/.test(apiUrl)) {
    resEl.className = 'connect-result level-stage2';
    resEl.textContent = '⚠️ 網址格式不正確，應為 https://script.google.com/macros/s/.../exec';
    resEl.classList.remove('hidden');
    return;
  }

  resEl.className = 'connect-result level-low';
  resEl.textContent = '🔄 正在測試連線並讀取試算表...';
  resEl.classList.remove('hidden');

  try {
    const info = await pingCloud(apiUrl);
    state.settings = { ...state.settings, apiUrl };
    saveSettings(state.settings);
    $('demo-banner').classList.add('hidden');
    await syncFromCloud(true);
    resEl.className = 'connect-result level-normal';
    resEl.textContent = `✅ 連線成功！「${info.spreadsheetName}」共載入 ${state.records.length} 筆紀錄。`;
  } catch (err) {
    resEl.className = 'connect-result level-stage2';
    resEl.textContent = `❌ 連線失敗：${err.message}`;
  }
}

function handleDisconnect() {
  state.settings = { ...state.settings, apiUrl: '' };
  saveSettings(state.settings);
  $('setting-api-url').value = '';
  state.records = loadLocalRecords();
  setSyncStatus('local', '本機體驗模式');
  $('demo-banner').classList.remove('hidden');
  renderDashboard();
  showToast('已切換回本機體驗模式');
}

async function handleCopySetupLink() {
  const apiUrl = $('setting-api-url').value.trim() || state.settings.apiUrl;
  const msgEl = $('setup-link-msg');

  if (!apiUrl) {
    msgEl.className = 'connect-result level-stage2';
    msgEl.textContent = '⚠️ 請先填寫上方的 Google Apps Script 網址並測試成功喔！';
    msgEl.classList.remove('hidden');
    return;
  }

  const link = buildSetupLink(apiUrl);
  try {
    await navigator.clipboard.writeText(link);
    msgEl.className = 'connect-result level-normal';
    msgEl.textContent = '✅ 已複製！直接貼到 LINE 傳給爸爸，在爸爸手機／平板點開就自動設定完成。';
  } catch {
    msgEl.className = 'connect-result level-elevated';
    msgEl.textContent = `請手動複製此連結：${link}`;
  }
  msgEl.classList.remove('hidden');
}

function handleSavePrefs() {
  const hrLow = Math.max(30, Math.min(70, Number($('setting-hr-low').value) || 45));
  const hrHigh = Math.max(85, Math.min(150, Number($('setting-hr-high').value) || 110));
  const rawTags = $('setting-custom-tags').value
    .split(/[、,，\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  state.settings = {
    ...state.settings,
    hrLow,
    hrHigh,
    customTags: rawTags.length ? rawTags : state.settings.customTags,
  };
  saveSettings(state.settings);
  renderTagChips();
  showToast('✅ 偏好設定已儲存');
}

function handleLoadSampleData() {
  if (isCloudConfigured(state.settings)) {
    showToast('目前已連線正式 Google 試算表，不會覆蓋雲端資料');
    return;
  }
  state.records = generateDemoRecords();
  saveLocalRecords(state.records);
  renderDashboard();
  $('settings-modal').classList.add('hidden');
  showToast('🧪 已載入 30 天範例資料（含喝酒對照），快看看圖表效果！', 3200);
}

function handleClearLocal() {
  if (isCloudConfigured(state.settings)) {
    showToast('目前為雲端連線模式，請先切換回本機模式');
    return;
  }
  state.records = [];
  saveLocalRecords([]);
  renderDashboard();
  showToast('🧹 已清除本機體驗資料');
}

init();
