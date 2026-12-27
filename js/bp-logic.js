/**
 * 血壓分級（2022 台灣高血壓治療指引居家標準 / ACC-AHA 成人標準）、
 * 醫學實證酒精雙相效應（Cochrane 2020, Tasnim et al.）與每週累積劑量效應（AHA Hypertension 2023, Di Federico et al.）分析。
 */

export const BP_LEVELS = {
  crisis: {
    key: 'crisis',
    label: '高血壓危象（緊急）',
    shortLabel: '緊急偏高',
    emoji: '🚨',
    cssClass: 'level-crisis',
    color: '#991B1B',
    bg: '#FEE2E2',
    isHigh: true,
    isUrgent: true,
    advice: '血壓非常高！請先靜坐休息 5 分鐘後再量一次；若伴隨胸痛、劇烈頭痛、呼吸困難或手腳無力，請立即就醫！',
  },
  stage2: {
    key: 'stage2',
    label: '第二期高血壓',
    shortLabel: '高血壓(紅)',
    emoji: '🔴',
    cssClass: 'level-stage2',
    color: '#DC2626',
    bg: '#FEF2F2',
    isHigh: true,
    isUrgent: false,
    advice: '血壓明顯偏高（≥140/90），建議靜坐休息後再測一次，並留意近 24 小時作息、飲食與飲酒反彈狀況，回診時提供醫師參考。',
  },
  stage1: {
    key: 'stage1',
    label: '第一期高血壓',
    shortLabel: '偏高(橘)',
    emoji: '🟠',
    cssClass: 'level-stage1',
    color: '#C2410C',
    bg: '#FFF7ED',
    isHigh: true,
    isUrgent: false,
    advice: '已達居家高血壓警戒標準（≥130/80），建議少鹽、節制飲酒並持續追蹤變化。',
  },
  elevated: {
    key: 'elevated',
    label: '血壓偏高',
    shortLabel: '略高(黃)',
    emoji: '🟡',
    cssClass: 'level-elevated',
    color: '#B45309',
    bg: '#FFFBEB',
    isHigh: false,
    isUrgent: false,
    advice: '收縮壓略高於理想值（120–129），建議維持良好睡眠與飲食習慣。',
  },
  low: {
    key: 'low',
    label: '血壓偏低',
    shortLabel: '偏低(藍)',
    emoji: '🔵',
    cssClass: 'level-low',
    color: '#1D4ED8',
    bg: '#EFF6FF',
    isHigh: false,
    isUrgent: false,
    advice: '血壓偏低（<90/60），起身請放慢動作，若覺得頭暈或無力請先坐下休息並留意身體狀況（尤其喝酒後 12 小時內血管擴張較容易偏低）。',
  },
  normal: {
    key: 'normal',
    label: '血壓正常',
    shortLabel: '正常(綠)',
    emoji: '🟢',
    cssClass: 'level-normal',
    color: '#15803D',
    bg: '#ECFDF3',
    isHigh: false,
    isUrgent: false,
    advice: '血壓在理想正常範圍（<120/80），請繼續保持！',
  },
};

export function classifyBP(sys, dia) {
  const s = Number(sys);
  const d = Number(dia);
  if (!Number.isFinite(s) || !Number.isFinite(d)) return null;

  if (s >= 180 || d >= 120) return BP_LEVELS.crisis;
  if (s >= 140 || d >= 90) return BP_LEVELS.stage2;
  if (s >= 130 || d >= 80) return BP_LEVELS.stage1;
  if (s < 90 || d < 60) return BP_LEVELS.low;
  if (s >= 120 && d < 80) return BP_LEVELS.elevated;
  return BP_LEVELS.normal;
}

export function checkHeartRate(hr, prefs = {}) {
  if (hr === null || hr === undefined || hr === '') return null;
  const h = Number(hr);
  if (!Number.isFinite(h)) return null;
  const low = Number.isFinite(Number(prefs.hrLow)) ? Number(prefs.hrLow) : 45;
  const high = Number.isFinite(Number(prefs.hrHigh)) ? Number(prefs.hrHigh) : 110;

  if (h < low) {
    return `💓 心率 ${h} 次/分，低於設定提醒值（${low}），若有頭暈或喘請多休息留意。`;
  }
  if (h > high) {
    return `💓 心率 ${h} 次/分，高於設定提醒值（${high}），建議靜坐休息後再觀察。`;
  }
  return null;
}

export function validateReading(sysStr, diaStr, hrStr) {
  const sys = sysStr === '' ? null : Number(sysStr);
  const dia = diaStr === '' ? null : Number(diaStr);
  const hr = hrStr === '' ? null : Number(hrStr);

  if (sys === null || !Number.isFinite(sys)) {
    return { valid: false, message: '請先點數字輸入「收縮壓（高壓）」' };
  }
  if (dia === null || !Number.isFinite(dia)) {
    return { valid: false, message: '請先點數字輸入「舒張壓（低壓）」' };
  }
  if (sys < 50 || sys > 280) {
    return { valid: false, message: `收縮壓 ${sys} 超出合理範圍（50～280），請確認有沒有按錯喔！` };
  }
  if (dia < 30 || dia > 180) {
    return { valid: false, message: `舒張壓 ${dia} 超出合理範圍（30～180），請確認有沒有按錯喔！` };
  }
  if (sys <= dia) {
    return { valid: false, message: `收縮壓（${sys}）通常會大於舒張壓（${dia}），請確認是不是兩格填反了？` };
  }
  if (hr !== null && (!Number.isFinite(hr) || hr < 25 || hr > 220)) {
    return { valid: false, message: `心率 ${hr} 超出合理範圍（25～220），請確認有沒有按錯喔！` };
  }
  return { valid: true, sys: Math.round(sys), dia: Math.round(dia), hr: hr === null ? null : Math.round(hr) };
}

export function getLocalDateStr(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getLocalTimeStr(d = new Date()) {
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return getLocalDateStr(dt);
}

export function formatChineseDate(dateStr) {
  if (!dateStr) return '';
  const today = getLocalDateStr();
  const yesterday = shiftDateStr(today, -1);
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const wd = weekdays[dt.getDay()];
  if (dateStr === today) return `今天 ${m}/${d}（${wd}）`;
  if (dateStr === yesterday) return `昨天 ${m}/${d}（${wd}）`;
  return `${y}/${m}/${d}（${wd}）`;
}

export function filterRecordsByRange(records, rangeKey) {
  if (!records.length || rangeKey === 'all') return records.slice();
  const days = Number(rangeKey);
  if (!Number.isFinite(days)) return records.slice();

  const today = getLocalDateStr();
  const cutoffToday = shiftDateStr(today, -(days - 1));
  const recentFromToday = records.filter((r) => r.date >= cutoffToday);
  if (recentFromToday.length > 0) return recentFromToday;

  const latestDate = records.reduce((max, r) => (r.date > max ? r.date : max), records[0].date);
  const cutoffLatest = shiftDateStr(latestDate, -(days - 1));
  return records.filter((r) => r.date >= cutoffLatest);
}

export function isMorningRecord(r) {
  if (r.periodLabel === '早上') return true;
  if (r.periodLabel === '晚上') return false;
  const hour = parseInt(String(r.time || '12:00').split(':')[0], 10);
  return Number.isFinite(hour) && hour < 12;
}

/**
 * 將紀錄轉成當地毫秒時間戳（舊版早上=08:00、晚上=21:00）
 */
export function recordToMs(r) {
  const [y, m, d] = String(r.date || '2000-01-01').split('-').map(Number);
  let tStr = r.time;
  if (!tStr) {
    tStr = r.periodLabel === '早上' ? '08:00' : (r.periodLabel === '晚上' ? '21:00' : '12:00');
  }
  const [hh, mm] = String(tStr).split(':').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, hh || 0, mm || 0, 0, 0).getTime();
}

function calcAvg(list) {
  const valid = list.filter((r) => r.sys !== null && r.dia !== null);
  if (!valid.length) return { count: 0, sys: null, dia: null, hr: null };
  const sumSys = valid.reduce((a, r) => a + r.sys, 0);
  const sumDia = valid.reduce((a, r) => a + r.dia, 0);
  const withHr = valid.filter((r) => r.hr !== null && r.hr !== undefined);
  const avgHr = withHr.length ? Math.round(withHr.reduce((a, r) => a + r.hr, 0) / withHr.length) : null;
  return {
    count: valid.length,
    sys: Math.round(sumSys / valid.length),
    dia: Math.round(sumDia / valid.length),
    hr: avgHr,
  };
}

/**
 * 醫學實證版「喝酒 vs 血壓」分析：
 * 1. 短期雙相效應（Cochrane 2020, Tasnim et al.）：
 *    - depressor（飲酒後 0–12 小時）：血管擴張降壓期（喝酒當晚～隔天上午，血壓偏低、心率升高）
 *    - rebound（飲酒後 13–24 小時，容許 26 小時內量測彈性）：延遲反彈升壓期（前晚喝酒→隔天下午/晚上）
 *    - baseline（距上次喝酒 > 24 小時）：平常基準期
 * 2. 長期累積劑量效應（AHA Hypertension 2023, Di Federico et al.）：
 *    - 統計每筆紀錄「近 7 天飲酒天數（0 天 / 1–2 天 / 3–4 天 / 5–7 天）」的平均血壓與心率
 */
export function analyzeAlcoholImpact(records, allRecordsForLookback = null) {
  const source = allRecordsForLookback || records;
  const drinkEvents = source
    .filter((r) => r.drank)
    .map((r) => ({ ms: recordToMs(r), date: r.date, label: r.drinkLabel, cc: r.drinkCc }))
    .sort((a, b) => a.ms - b.ms);

  const drinkingDateSet = new Set(drinkEvents.map((e) => e.date));

  const baseline = [];
  const depressor = []; // 0–12h 血管擴張降壓期
  const rebound = [];   // 13–24h 延遲反彈升壓期

  // 統計每筆紀錄近 7 天喝酒天數
  const freqRaw = {
    d0: { label: '0 天', color: '#15803D', list: [] },
    d12: { label: '1–2 天', color: '#0F766E', list: [] },
    d34: { label: '3–4 天', color: '#D97706', list: [] },
    d57: { label: '5–7 天', color: '#DC2626', list: [] },
  };

  // 找最近一次 <= targetMs 的喝酒時間（二分搜尋）
  const findPrevDrink = (targetMs) => {
    let lo = 0;
    let hi = drinkEvents.length - 1;
    let ans = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (drinkEvents[mid].ms <= targetMs) {
        ans = drinkEvents[mid];
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  };

  const enriched = records.map((r) => {
    const ms = recordToMs(r);
    let alcoholPhase = 'baseline';
    let hoursSinceDrink = null;
    let lastDrinkLabel = '';
    let lastDrinkCc = null;

    if (r.drank) {
      alcoholPhase = 'depressor';
      hoursSinceDrink = 0;
      lastDrinkLabel = r.drinkLabel || '喝酒';
      lastDrinkCc = r.drinkCc;
    } else {
      const prev = findPrevDrink(ms - 1);
      if (prev) {
        const diffH = (ms - prev.ms) / 3600000;
        if (diffH > 0 && diffH <= 12.5) {
          alcoholPhase = 'depressor';
          hoursSinceDrink = Math.round(diffH);
          lastDrinkLabel = prev.label;
          lastDrinkCc = prev.cc;
        } else if (diffH > 12.5 && diffH <= 26) {
          alcoholPhase = 'rebound';
          hoursSinceDrink = Math.round(diffH);
          lastDrinkLabel = prev.label;
          lastDrinkCc = prev.cc;
        }
      }
    }

    // 近 7 天喝酒天數（含當天往回推 6 天）
    let rolling7dDrinkDays = 0;
    for (let k = 0; k < 7; k++) {
      if (drinkingDateSet.has(shiftDateStr(r.date, -k))) rolling7dDrinkDays++;
    }

    const item = {
      ...r,
      alcoholPhase,
      hoursSinceDrink,
      lastDrinkLabel,
      lastDrinkCc,
      rolling7dDrinkDays,
      isHighFreqWeek: rolling7dDrinkDays >= 4,
    };

    if (alcoholPhase === 'depressor') depressor.push(item);
    else if (alcoholPhase === 'rebound') rebound.push(item);
    else baseline.push(item);

    if (rolling7dDrinkDays === 0) freqRaw.d0.list.push(item);
    else if (rolling7dDrinkDays <= 2) freqRaw.d12.list.push(item);
    else if (rolling7dDrinkDays <= 4) freqRaw.d34.list.push(item);
    else freqRaw.d57.list.push(item);

    return item;
  });

  const baselineAvg = calcAvg(baseline);
  const depressorAvg = calcAvg(depressor);
  const reboundAvg = calcAvg(rebound);

  const deltaDepressorVsBase = (depressorAvg.sys !== null && baselineAvg.sys !== null)
    ? {
        sys: depressorAvg.sys - baselineAvg.sys,
        dia: depressorAvg.dia - baselineAvg.dia,
        hr: (depressorAvg.hr !== null && baselineAvg.hr !== null) ? depressorAvg.hr - baselineAvg.hr : null,
      }
    : null;

  const deltaReboundVsBase = (reboundAvg.sys !== null && baselineAvg.sys !== null)
    ? {
        sys: reboundAvg.sys - baselineAvg.sys,
        dia: reboundAvg.dia - baselineAvg.dia,
      }
    : null;

  const deltaReboundVsDepressor = (reboundAvg.sys !== null && depressorAvg.sys !== null)
    ? {
        sys: reboundAvg.sys - depressorAvg.sys,
        dia: reboundAvg.dia - depressorAvg.dia,
      }
    : null;

  // 統計血壓達紅字 (>=140/90) 或超標 (>=130/80) 與「反彈期(13-24h)／高頻週(近7天≥4天)」的關聯
  const stage2Readings = enriched.filter((r) => r.sys >= 140 || r.dia >= 90);
  const stage2AlcoholLinked = stage2Readings.filter((r) => r.alcoholPhase === 'rebound' || r.isHighFreqWeek);
  const stage2Pct = stage2Readings.length
    ? Math.round((stage2AlcoholLinked.length / stage2Readings.length) * 100)
    : 0;

  const highReadings = enriched.filter((r) => r.sys >= 130 || r.dia >= 80);
  const highAlcoholLinked = highReadings.filter((r) => r.alcoholPhase === 'rebound' || r.isHighFreqWeek);
  const highPct = highReadings.length
    ? Math.round((highAlcoholLinked.length / highReadings.length) * 100)
    : 0;

  // 檢查 0–12h 降壓期是否有偏低血壓 (<100/60) 提醒
  const lowInDepressorCount = depressor.filter((r) => r.sys < 100 || r.dia < 60).length;

  // 近 7 天飲酒頻率分組（長期累積效應）
  const frequencyBuckets = Object.values(freqRaw)
    .map((b) => ({ label: b.label, color: b.color, ...calcAvg(b.list) }))
    .filter((b) => b.count > 0);

  // 依單次酒量看「反彈期 (13–24h)」平均血壓（反映不同酒量的後續反彈力道）
  const volRaw = {
    base: { label: '平常基準', color: '#15803D', list: baseline },
    cc500: { label: '≤500cc反彈', color: '#D97706', list: [] },
    cc600plus: { label: '>500cc反彈', color: '#EA580C', list: [] },
    strong: { label: '厚酒反彈', color: '#DC2626', list: [] },
    other: { label: '喝酒反彈', color: '#B45309', list: [] },
  };
  for (const r of rebound) {
    if (/厚酒/.test(r.lastDrinkLabel || '')) volRaw.strong.list.push(r);
    else if (r.lastDrinkCc !== null && r.lastDrinkCc !== undefined) {
      if (r.lastDrinkCc <= 500) volRaw.cc500.list.push(r);
      else volRaw.cc600plus.list.push(r);
    } else {
      volRaw.other.list.push(r);
    }
  }
  const volumeBuckets = Object.values(volRaw)
    .map((b) => ({ label: b.label, color: b.color, ...calcAvg(b.list) }))
    .filter((b) => b.count > 0);

  // 產生符合醫學實證的白話分析小結
  const drinkEventCountInRange = enriched.filter((r) => r.drank).length;
  let insightText = '';
  if (!records.length) {
    insightText = '目前這段期間還沒有血壓紀錄，先點「記血壓」記錄第一筆吧！';
  } else if (depressor.length === 0 && rebound.length === 0) {
    insightText = `這段期間共有 ${records.length} 筆紀錄，都沒有飲酒紀錄。`;
  } else {
    const parts = [];

    // 1. 白話呈現雙相效應（剛喝完偏低 → 隔天下午/晚上反彈變高）
    if (deltaDepressorVsBase && deltaDepressorVsBase.sys <= -3) {
      const hrPart = (deltaDepressorVsBase.hr !== null && deltaDepressorVsBase.hr >= 2)
        ? `、但心跳變快 ${formatSigned(deltaDepressorVsBase.hr)}`
        : '';
      parts.push(`剛喝完到隔天早上（12 小時內），高壓看起來比平常低 ${Math.abs(deltaDepressorVsBase.sys)}${hrPart}，這是酒精暫時讓血管放鬆的假象`);
    } else if (deltaDepressorVsBase && deltaDepressorVsBase.hr !== null && deltaDepressorVsBase.hr >= 2) {
      parts.push(`喝完酒 12 小時內，心跳平均變快 ${formatSigned(deltaDepressorVsBase.hr)} 下`);
    }

    if (deltaReboundVsDepressor && reboundAvg.count >= 1 && deltaReboundVsDepressor.sys >= 4) {
      const vsBaseStr = (deltaReboundVsBase && deltaReboundVsBase.sys >= 2)
        ? `，也比平常沒喝時高了 ${deltaReboundVsBase.sys}`
        : '';
      parts.push(`等到隔天下午～晚上（13–24 小時），血壓就會明顯反彈變高：高壓比剛喝完時大漲 +${deltaReboundVsDepressor.sys}${vsBaseStr}`);
    } else if (deltaReboundVsBase && reboundAvg.count >= 1) {
      parts.push(`喝完酒隔天下午～晚上平均是 ${reboundAvg.sys}/${reboundAvg.dia}（跟平常差 ${formatSigned(deltaReboundVsBase.sys)}/${formatSigned(deltaReboundVsBase.dia)}）`);
    }

    // 2. 高血壓紅字歸因
    if (stage2Readings.length >= 2) {
      parts.push(`血壓太高（≥140/90）的 ${stage2Readings.length} 次裡面，有 ${stage2Pct}%（${stage2AlcoholLinked.length} 次）剛好在「喝完隔天反彈期」或「一週喝 4 天以上」的時候`);
    } else if (highReadings.length >= 2) {
      parts.push(`血壓偏高（≥130/80）的 ${highReadings.length} 次裡面，有 ${highPct}%（${highAlcoholLinked.length} 次）跟喝酒後反彈或這週喝太常有關`);
    }

    // 3. 降壓期偏低血壓安全提醒
    if (lowInDepressorCount >= 1) {
      parts.push(`⚠️ 喝完酒 12 小時內曾有 ${lowInDepressorCount} 次血壓偏低（低於 100/60），如果有吃血壓藥，站起來要放慢動作小心頭暈`);
    }

    insightText = parts.length
      ? parts.join('；') + '。'
      : `這段期間記錄了 ${drinkEventCountInRange} 次飲酒，持續累積 13–24 小時後量測紀錄即可更清楚看出反彈趨勢。`;
  }

  return {
    enriched,
    baselineAvg,
    depressorAvg,
    reboundAvg,
    deltaDepressorVsBase,
    deltaReboundVsBase,
    deltaReboundVsDepressor,
    stage2ReadingsCount: stage2Readings.length,
    stage2AlcoholLinkedCount: stage2AlcoholLinked.length,
    stage2Pct,
    highReadingsCount: highReadings.length,
    highAlcoholLinkedCount: highAlcoholLinked.length,
    highPct,
    lowInDepressorCount,
    frequencyBuckets,
    volumeBuckets,
    insightText,
  };
}

export function formatSigned(n) {
  if (n === null || n === undefined) return '--';
  if (n > 0) return `+${n}`;
  return String(n);
}

/**
 * 回診摘要報告（含醫學雙相效應＋每週頻率統計）
 */
export function buildMedicalSummary(records, allRecords, rangeLabel) {
  const valid = records.filter((r) => r.sys !== null && r.dia !== null);
  if (!valid.length) {
    return { empty: true, text: `${rangeLabel} 尚無血壓紀錄。` };
  }

  const overall = calcAvg(valid);
  const morning = calcAvg(valid.filter(isMorningRecord));
  const evening = calcAvg(valid.filter((r) => !isMorningRecord(r)));
  const maxSysRec = valid.reduce((a, b) => (b.sys > a.sys ? b : a));
  const minSysRec = valid.reduce((a, b) => (b.sys < a.sys ? b : a));

  const counts = { normal: 0, elevated: 0, stage1: 0, stage2: 0, crisis: 0, low: 0 };
  for (const r of valid) {
    const lv = classifyBP(r.sys, r.dia);
    if (lv && counts[lv.key] !== undefined) counts[lv.key]++;
  }

  const alcohol = analyzeAlcoholImpact(valid, allRecords);
  const dates = valid.map((r) => r.date).sort();
  const dateSpan = `${dates[0]} ～ ${dates[dates.length - 1]}`;

  const biphasicLine = (alcohol.depressorAvg.count || alcohol.reboundAvg.count)
    ? `酒精雙相效應：平常基準(>24h) ${alcohol.baselineAvg.sys ?? '--'}/${alcohol.baselineAvg.dia ?? '--'}｜降壓期(0-12h) ${alcohol.depressorAvg.sys ?? '--'}/${alcohol.depressorAvg.dia ?? '--'}（心率${alcohol.depressorAvg.hr ?? '--'}）｜反彈期(13-24h) ${alcohol.reboundAvg.sys ?? '--'}/${alcohol.reboundAvg.dia ?? '--'}`
    : '飲酒紀錄：此期間無飲酒紀錄';

  const freqLine = alcohol.frequencyBuckets.length > 1
    ? '近7天飲酒頻率平均：' + alcohol.frequencyBuckets.map((b) => `${b.label} ${b.sys}/${b.dia}`).join('｜')
    : '';

  const textLines = [
    `【居家血壓回診摘要 — ${rangeLabel}】`,
    `紀錄期間：${dateSpan}（共 ${valid.length} 筆）`,
    `整體平均：${overall.sys} / ${overall.dia} mmHg` + (overall.hr ? `（心率 ${overall.hr}）` : ''),
    morning.count ? `上午平均：${morning.sys} / ${morning.dia} mmHg（${morning.count} 筆）` : '',
    evening.count ? `下午/晚上平均：${evening.sys} / ${evening.dia} mmHg（${evening.count} 筆）` : '',
    `最高收縮壓：${maxSysRec.sys}/${maxSysRec.dia}（${maxSysRec.date} ${maxSysRec.periodLabel || maxSysRec.time}）`,
    `最低收縮壓：${minSysRec.sys}/${minSysRec.dia}（${minSysRec.date} ${minSysRec.periodLabel || minSysRec.time}）`,
    `分級分布：正常 ${counts.normal}｜偏高 ${counts.elevated}｜第一期 ${counts.stage1}｜第二期 ${counts.stage2}｜危象 ${counts.crisis}｜偏低 ${counts.low}`,
    biphasicLine,
    freqLine,
    '※ 統計時間窗依據 Cochrane 2020 (Tasnim et al.) 雙相效應與 AHA Hypertension 2023 (Di Federico et al.) 劑量反應研究。',
  ].filter(Boolean);

  return {
    empty: false,
    dateSpan,
    overall,
    morning,
    evening,
    maxSysRec,
    minSysRec,
    counts,
    alcohol,
    text: textLines.join('\n'),
  };
}

/**
 * 產生符合醫學雙相效應與每週累積效應的 30 天範例資料：
 * - 喝酒當晚 (0–6h) 與隔天早上 (8–12h)：血壓略降（約 121–125）、心率升高
 * - 隔天晚上 (13–24h)：明顯反彈飆高（約 140–148）
 * - 連續多日飲酒週：整體基礎血壓墊高
 */
export function generateDemoRecords() {
  const today = getLocalDateStr();
  const records = [];
  const drinkSchedule = [
    { offset: -27, label: '酒 500cc', cc: 500 },
    { offset: -23, label: '酒 600cc', cc: 600 },
    // 中段模擬連續高頻飲酒週（近 7 天喝 5 天）
    { offset: -17, label: '酒 500cc', cc: 500 },
    { offset: -16, label: '酒 600cc', cc: 600 },
    { offset: -15, label: '厚酒', cc: null },
    { offset: -14, label: '酒 600cc', cc: 600 },
    { offset: -13, label: '聚餐喝酒', cc: 800 },
    // 後段單次飲酒，清楚展現「先降後反彈」
    { offset: -8, label: '酒 600cc', cc: 600 },
    { offset: -4, label: '厚酒', cc: null },
    { offset: -2, label: '酒 500cc', cc: 500 },
  ];
  const drinkMap = new Map(drinkSchedule.map((d) => [d.offset, d]));

  for (let offset = -28; offset <= 0; offset++) {
    const date = shiftDateStr(today, offset);
    const prevDrank = drinkMap.get(offset - 1);
    const todayDrink = drinkMap.get(offset);

    // 計算近 7 天喝幾天（累積基礎升壓）
    let freq7 = 0;
    for (let k = 0; k < 7; k++) {
      if (drinkMap.has(offset - k)) freq7++;
    }
    const chronicBump = freq7 >= 4 ? 8 : (freq7 >= 2 ? 2 : 0);

    // 早上（07:45）— 若前晚 21:20 有喝，此時經過約 10.5 小時，仍在「0–12h 降壓期」！
    const amDip = prevDrank ? -7 : 0;
    const mSys = 127 + chronicBump + amDip + ((Math.abs(offset) * 5) % 7) - 3;
    const mDia = 80 + Math.round((chronicBump + amDip) * 0.45) + ((Math.abs(offset) * 3) % 5) - 2;
    const mHr = 61 + (prevDrank ? 5 : 0) + (freq7 >= 4 ? 2 : 0) + (Math.abs(offset) % 4);
    records.push({
      id: `demo_${date}_am`,
      source: 'app',
      editable: true,
      date,
      time: '07:45',
      periodLabel: '',
      sys: mSys,
      dia: mDia,
      hr: mHr,
      drank: false,
      drinkLabel: '沒喝酒',
      drinkCc: null,
      tags: [],
      note: '',
    });

    // 晚上（21:20）— 若今天有喝(0h)：降壓期；若前晚有喝但今天沒喝(24h)：延遲反彈高峰！
    if (offset < 0 || new Date().getHours() >= 18) {
      let pmShift = 0;
      let hrShift = 0;
      if (todayDrink) {
        pmShift = -8; // 剛喝完血管擴張降壓
        hrShift = 5;  // 心率上升
      } else if (prevDrank) {
        // 飲酒後 24 小時：明顯延遲反彈升壓
        pmShift = prevDrank.label === '厚酒' ? 16 : (prevDrank.cc >= 600 ? 13 : 10);
        hrShift = 2;
      }
      const eSys = 131 + chronicBump + pmShift + ((Math.abs(offset) * 7) % 7) - 3;
      const eDia = 82 + Math.round((chronicBump + pmShift) * 0.42) + ((Math.abs(offset) * 3) % 5) - 2;
      const eHr = 61 + hrShift + (freq7 >= 4 ? 2 : 0) + (Math.abs(offset) % 4);
      records.push({
        id: `demo_${date}_pm`,
        source: 'app',
        editable: true,
        date,
        time: '21:20',
        periodLabel: '',
        sys: eSys,
        dia: eDia,
        hr: eHr,
        drank: Boolean(todayDrink),
        drinkLabel: todayDrink ? todayDrink.label : '沒喝酒',
        drinkCc: todayDrink ? todayDrink.cc : null,
        tags: [],
        note: todayDrink && todayDrink.label === '聚餐喝酒' ? '跟朋友聚餐' : '',
      });
    }
  }

  return records.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
}
