/**
 * 輕量零依賴 SVG 互動圖表模組：
 * 1. 血壓趨勢與酒精雙相效應折線圖：
 *    - 淡藍底＋🍺：飲酒後 0–12 小時（血管擴張降壓期）
 *    - 淡紅底＋⚡：飲酒後 13–24 小時（延遲反彈升壓期）
 * 2. 近 7 天飲酒頻率（累積劑量效應）與單次酒量反彈水平長條圖
 */

import { classifyBP } from './bp-logic.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function prepareChartPoints(enrichedRecords) {
  const chronological = enrichedRecords
    .filter((r) => r.sys !== null && r.dia !== null)
    .slice()
    .sort((a, b) => {
      const ka = `${a.date}T${a.time || '00:00'}`;
      const kb = `${b.date}T${b.time || '00:00'}`;
      return ka < kb ? -1 : (ka > kb ? 1 : 0);
    });

  if (chronological.length <= 95) {
    return { points: chronological, aggregated: false };
  }

  const byDate = new Map();
  for (const r of chronological) {
    if (!byDate.has(r.date)) byDate.set(r.date, []);
    byDate.get(r.date).push(r);
  }

  const daily = [];
  for (const [date, list] of byDate.entries()) {
    const sys = Math.round(list.reduce((s, r) => s + r.sys, 0) / list.length);
    const dia = Math.round(list.reduce((s, r) => s + r.dia, 0) / list.length);
    const hrs = list.filter((r) => r.hr !== null);
    const hr = hrs.length ? Math.round(hrs.reduce((s, r) => s + r.hr, 0) / hrs.length) : null;
    const drinkItem = list.find((r) => r.drank);
    const reboundItem = list.find((r) => r.alcoholPhase === 'rebound');
    const depressorItem = list.find((r) => r.alcoholPhase === 'depressor');
    const alcoholPhase = reboundItem ? 'rebound' : (depressorItem ? 'depressor' : 'baseline');

    daily.push({
      id: `day_${date}`,
      date,
      time: `日均(${list.length}筆)`,
      sys,
      dia,
      hr,
      drank: Boolean(drinkItem),
      drinkLabel: drinkItem ? drinkItem.drinkLabel : '沒喝酒',
      alcoholPhase,
      hoursSinceDrink: reboundItem ? reboundItem.hoursSinceDrink : (depressorItem ? depressorItem.hoursSinceDrink : null),
      lastDrinkLabel: (reboundItem || depressorItem)?.lastDrinkLabel || '',
      note: list.map((r) => r.note).filter(Boolean).join('；'),
      tags: [],
      isAggregated: true,
    });
  }

  if (daily.length > 180) {
    const weekly = [];
    for (let i = 0; i < daily.length; i += 7) {
      const chunk = daily.slice(i, i + 7);
      const sys = Math.round(chunk.reduce((s, r) => s + r.sys, 0) / chunk.length);
      const dia = Math.round(chunk.reduce((s, r) => s + r.dia, 0) / chunk.length);
      const hrs = chunk.filter((r) => r.hr !== null);
      const hr = hrs.length ? Math.round(hrs.reduce((s, r) => s + r.hr, 0) / hrs.length) : null;
      const drinkDays = chunk.filter((r) => r.drank).length;
      weekly.push({
        id: `wk_${chunk[0].date}`,
        date: chunk[0].date,
        time: `週均(${drinkDays}天喝酒)`,
        sys,
        dia,
        hr,
        drank: drinkDays > 0,
        drinkLabel: drinkDays > 0 ? `當週 ${drinkDays} 天喝酒` : '沒喝酒',
        alcoholPhase: drinkDays >= 4 ? 'rebound' : (drinkDays > 0 ? 'depressor' : 'baseline'),
        hoursSinceDrink: null,
        lastDrinkLabel: drinkDays > 0 ? `當週喝 ${drinkDays} 天` : '',
        note: `${chunk[0].date} ～ ${chunk[chunk.length - 1].date}`,
        tags: [],
        isAggregated: true,
      });
    }
    return { points: weekly, aggregated: 'weekly' };
  }

  return { points: daily, aggregated: 'daily' };
}

/**
 * 繪製互動式血壓趨勢＋酒精雙相效應（0-12h 藍底降壓期 / 13-24h 紅底反彈期）SVG 圖表
 */
export function renderTrendChart(container, enrichedRecords, options = {}, onSelectPoint = () => {}) {
  const { showHr = false, alcoholOnly = false, selectedId = null } = options;

  let filtered = enrichedRecords;
  if (alcoholOnly) {
    filtered = enrichedRecords.filter((r) => r.alcoholPhase === 'depressor' || r.alcoholPhase === 'rebound');
  }

  const { points, aggregated } = prepareChartPoints(filtered);

  if (!points.length) {
    container.innerHTML = `<div class="chart-empty">${alcoholOnly ? '這段期間沒有飲酒後 0–24 小時內的紀錄' : '尚無足夠資料可繪製圖表'}</div>`;
    return;
  }

  // 維持每個點足夠間距且不縮小壓扁，資料多時可自然左右滑動並預設停在最新日期
  const stepX = points.length <= 16 ? 42 : (points.length <= 40 ? 36 : 32);
  const width = Math.max(560, points.length * stepX + 110);
  const height = 350;
  const pad = { top: 68, right: 50, bottom: 44, left: 48 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = [];
  for (const p of points) {
    allVals.push(p.sys, p.dia);
    if (showHr && p.hr !== null) allVals.push(p.hr);
  }
  const minVal = Math.max(40, Math.floor((Math.min(...allVals, 70) - 10) / 10) * 10);
  const maxVal = Math.min(240, Math.ceil((Math.max(...allVals, 155) + 10) / 10) * 10);

  const xOf = (i) => {
    if (points.length === 1) return pad.left + plotW / 2;
    return pad.left + (i / (points.length - 1)) * plotW;
  };
  const yOf = (v) => pad.top + ((maxVal - v) / (maxVal - minVal)) * plotH;

  const parts = [];
  parts.push(`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="width:${width}px;min-width:100%;height:${height}px" role="img" aria-label="血壓趨勢與酒精雙相效應折線圖">`);

  // Y 軸網格線（每 20 mmHg）
  for (let v = Math.ceil(minVal / 20) * 20; v <= maxVal; v += 20) {
    const y = yOf(v);
    parts.push(`<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="#ECEAE2" stroke-width="1"/>`);
    parts.push(`<text x="${pad.left - 8}" y="${y + 5}" text-anchor="end" font-size="14" fill="#475569" font-weight="800">${v}</text>`);
  }

  // 雙相效應背景色帶：
  // 0–12h 降壓期（淡藍，喝酒當下加醒目金橘柱）、13–24h 反彈升壓期（淡紅）
  const colW = points.length > 1 ? Math.max(24, Math.min(34, plotW / points.length * 0.85)) : 32;
  points.forEach((p, i) => {
    const x = xOf(i);
    if (p.alcoholPhase === 'rebound') {
      parts.push(`<rect x="${x - colW / 2}" y="${pad.top}" width="${colW}" height="${plotH}" rx="4" fill="#FCA5A5" opacity="0.36"/>`);
    } else if (p.drank) {
      parts.push(`<rect x="${x - colW / 2}" y="${pad.top}" width="${colW}" height="${plotH}" rx="4" fill="#FDE68A" opacity="0.45" stroke="#F59E0B" stroke-width="1" stroke-dasharray="3,2"/>`);
    } else if (p.alcoholPhase === 'depressor') {
      parts.push(`<rect x="${x - colW / 2}" y="${pad.top}" width="${colW}" height="${plotH}" rx="4" fill="#93C5FD" opacity="0.34"/>`);
    }
  });

  // 參考虛線：140 / 130 / 90 / 80
  const refs = [
    { val: 140, color: '#DC2626', label: '140' },
    { val: 130, color: '#D97706', label: '130' },
    { val: 90, color: '#DC2626', label: '90' },
    { val: 80, color: '#D97706', label: '80' },
  ];
  for (const ref of refs) {
    if (ref.val >= minVal && ref.val <= maxVal) {
      const y = yOf(ref.val);
      parts.push(`<line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="${ref.color}" stroke-width="1.8" stroke-dasharray="6,4" opacity="0.85"/>`);
      parts.push(`<text x="${width - pad.right + 6}" y="${y + 5}" font-size="14" fill="${ref.color}" font-weight="900">${ref.label}</text>`);
    }
  }

  // 脈壓淡帶
  if (points.length > 1) {
    const topPts = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.sys).toFixed(1)}`).join(' ');
    const botPts = points.slice().reverse().map((p, revIdx) => {
      const i = points.length - 1 - revIdx;
      return `${xOf(i).toFixed(1)},${yOf(p.dia).toFixed(1)}`;
    }).join(' ');
    parts.push(`<polygon points="${topPts} ${botPts}" fill="#0F766E" opacity="0.06"/>`);
  }

  // 折線：收縮壓、舒張壓、（選用）心率
  if (points.length > 1) {
    const sysLine = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.sys).toFixed(1)}`).join(' ');
    const diaLine = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.dia).toFixed(1)}`).join(' ');
    parts.push(`<polyline points="${sysLine}" fill="none" stroke="#DC2626" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`);
    parts.push(`<polyline points="${diaLine}" fill="none" stroke="#0F766E" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`);

    if (showHr) {
      const hrSegs = [];
      let cur = [];
      points.forEach((p, i) => {
        if (p.hr !== null && p.hr !== undefined) {
          cur.push(`${xOf(i).toFixed(1)},${yOf(p.hr).toFixed(1)}`);
        } else if (cur.length) {
          hrSegs.push(cur);
          cur = [];
        }
      });
      if (cur.length) hrSegs.push(cur);
      for (const seg of hrSegs) {
        if (seg.length > 1) {
          parts.push(`<polyline points="${seg.join(' ')}" fill="none" stroke="#7C3AED" stroke-width="1.8" stroke-dasharray="3,3"/>`);
        }
      }
    }
  }

  // X 軸日期標籤
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(6, Math.floor(width / 95))));
  points.forEach((p, i) => {
    if (i % labelEvery === 0 || i === points.length - 1) {
      const x = xOf(i);
      const shortDate = p.date.slice(5).replace('-', '/');
      parts.push(`<text x="${x}" y="${height - 16}" text-anchor="middle" font-size="13" fill="#475569" font-weight="800">${shortDate}</text>`);
    }
  });

  // 圓點、超大高對比雙階段徽章（🍺 喝酒 / ⚡ 反彈期）與大點擊條
  points.forEach((p, i) => {
    const x = xOf(i);
    const ySys = yOf(p.sys);
    const yDia = yOf(p.dia);
    const lv = classifyBP(p.sys, p.dia);
    const isSel = selectedId === p.id;
    const rDot = 6.2;

    if (p.drank) {
      // 超大 42px 高對比啤酒圓形徽章＋橘色虛線直連血壓點，長輩遠看也能一眼認出
      const badgeY = 30;
      parts.push(`<line x1="${x}" y1="${badgeY + 21}" x2="${x}" y2="${ySys}" stroke="#EA580C" stroke-width="2" stroke-dasharray="3,2" opacity="0.75"/>`);
      parts.push(`<circle cx="${x}" cy="${badgeY}" r="21" fill="#FDE68A" stroke="#EA580C" stroke-width="3"/>`);
      parts.push(`<text x="${x}" y="${badgeY + 10}" text-anchor="middle" font-size="27">🍺</text>`);
    } else if (p.alcoholPhase === 'rebound') {
      const badgeY = 30;
      parts.push(`<line x1="${x}" y1="${badgeY + 18}" x2="${x}" y2="${ySys}" stroke="#DC2626" stroke-width="1.6" stroke-dasharray="3,2" opacity="0.55"/>`);
      parts.push(`<circle cx="${x}" cy="${badgeY}" r="17" fill="#FEE2E2" stroke="#DC2626" stroke-width="2.5"/>`);
      parts.push(`<text x="${x}" y="${badgeY + 8}" text-anchor="middle" font-size="22">⚡</text>`);
    }

    if (isSel) {
      parts.push(`<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="#0F766E" stroke-width="2" stroke-dasharray="3,2"/>`);
      parts.push(`<circle cx="${x}" cy="${ySys}" r="${rDot + 5}" fill="none" stroke="#DC2626" stroke-width="2.8"/>`);
      parts.push(`<circle cx="${x}" cy="${yDia}" r="${rDot + 5}" fill="none" stroke="#0F766E" stroke-width="2.8"/>`);
    }

    parts.push(`<circle cx="${x}" cy="${ySys}" r="${rDot}" fill="${lv ? lv.color : '#DC2626'}" stroke="#FFFFFF" stroke-width="1.8"/>`);
    parts.push(`<circle cx="${x}" cy="${yDia}" r="${rDot}" fill="#0F766E" stroke="#FFFFFF" stroke-width="1.8"/>`);

    if (showHr && p.hr !== null && p.hr !== undefined) {
      parts.push(`<circle cx="${x}" cy="${yOf(p.hr)}" r="4" fill="#7C3AED"/>`);
    }

    parts.push(`<rect class="chart-hit" data-idx="${i}" x="${x - Math.max(15, colW / 2)}" y="0" width="${Math.max(30, colW)}" height="${pad.top + plotH}" fill="transparent" style="cursor:pointer"/>`);
  });

  if (aggregated) {
    const noteText = aggregated === 'weekly' ? '筆數較多，已自動按週平均顯示（紅底＝該週喝≥4天）' : '筆數較多，已自動按日平均顯示';
    parts.push(`<text x="${pad.left}" y="${height - 2}" font-size="12" fill="#576370" font-weight="700">※ ${noteText}</text>`);
  }

  parts.push('</svg>');
  container.innerHTML = parts.join('');

  // 若沒選取特定點，自動捲動到最右側顯示最新日期
  if (!selectedId) {
    container.scrollLeft = container.scrollWidth;
  }

  container.querySelectorAll('.chart-hit').forEach((el) => {
    el.addEventListener('click', () => {
      const idx = Number(el.dataset.idx);
      const pt = points[idx];
      if (pt) onSelectPoint(pt);
    });
  });
}

/**
 * 繪製水平對照長條圖（支援「近 7 天飲酒頻率累積效應」或「單次酒量反彈期對照」）
 */
export function renderBreakdownChart(container, wrapEl, buckets) {
  if (!buckets || buckets.length < 2) {
    wrapEl.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  wrapEl.classList.remove('hidden');
  const maxSys = Math.max(...buckets.map((b) => b.sys || 0), 160);

  container.innerHTML = buckets.map((b) => {
    const pct = Math.min(100, Math.max(20, Math.round((b.sys / maxSys) * 100)));
    const hrStr = b.hr !== null ? `<small style="color:#64748B"> ♥${b.hr}</small>` : '';
    return `
      <div class="vol-row">
        <span>${escapeHtml(b.label)} <small style="color:#64748B">(${b.count})</small></span>
        <div class="vol-bar-track">
          <div class="vol-bar-fill" style="width:${pct}%;background:${b.color}"></div>
        </div>
        <span class="vol-val">${b.sys}/${b.dia}${hrStr}</span>
      </div>
    `;
  }).join('');
}
