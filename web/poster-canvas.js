/**
 * 原生 HTML5 Canvas 2D 高清海报绘制器（100% 离线矢量清晰度，零 html2canvas、零外链字体）
 * 支持两种出图规格：
 *   1. 小红书竖版海报 3:4 (1080 × 1440)
 *   2. 横版分享卡片 16:9 (1600 × 900)
 */

const FONT_SANS = '"Segoe UI Variable", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, sans-serif';
const FONT_MONO = '"Cascadia Code", "JetBrains Mono", "SFMono-Regular", Consolas, monospace';

function formatCompact(num) {
  const n = Number(num || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

/**
 * 最大余数法（Hamilton Method）：保证展示的工具整数百分比严格加和为 100%
 */
function allocateIntPercentages(items) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const weights = items.map((it) => (Number.isFinite(it?.share) && it.share > 0 ? it.share : 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);

  const exact = weights.map((w, idx) => {
    const scaled = (w / sum) * 100;
    const floored = Math.floor(scaled);
    return { idx, floored, remainder: scaled - floored };
  });

  let rem = 100 - exact.reduce((acc, item) => acc + item.floored, 0);
  const sorted = [...exact].sort((a, b) => b.remainder - a.remainder || a.idx - b.idx);
  for (let i = 0; i < rem && i < sorted.length; i += 1) {
    sorted[i].floored += 1;
  }

  const out = new Array(items.length);
  exact.forEach((item) => {
    out[item.idx] = item.floored;
  });
  return out;
}

function getGradeColor(grade) {
  switch (grade) {
    case 'A': return '#10B981';
    case 'B': return '#38BDF8';
    case 'C': return '#FFB020';
    case 'D': return '#FB923C';
    default: return '#FF4D6D';
  }
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillCard(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1.5) {
  drawRoundedRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/**
 * 自适应字号单行绘制：确保绝不超出 maxWidth 产生裁切
 */
function drawFittedText(ctx, text, x, y, maxWidth, { weight = 800, family = FONT_SANS, maxSize = 56, minSize = 22, align = 'left', color = '#F3F6FC' }) {
  let size = maxSize;
  const content = String(text || '');
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(content).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';

  // 若缩至最小仍超宽，做安全尾部省略
  let drawStr = content;
  if (ctx.measureText(drawStr).width > maxWidth) {
    while (drawStr.length > 1 && ctx.measureText(`${drawStr}…`).width > maxWidth) {
      drawStr = drawStr.slice(0, -1);
    }
    drawStr = `${drawStr}…`;
  }
  ctx.fillText(drawStr, x, y);
  return size;
}

/**
 * 中英文安全自动换行绘制：绝不溢出最大行数或边界
 */
function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines, { weight = 500, size = 24, family = FONT_SANS, align = 'left', color = '#A2B0CA' }) {
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';

  const chars = Array.from(String(text || ''));
  const lines = [];
  let current = '';

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const test = current + ch;
    if (ctx.measureText(test).width > maxWidth && current.length > 0) {
      lines.push(current.trim());
      current = ch.trim() ? ch : '';
      if (lines.length === maxLines) break;
    } else {
      current = test;
    }
  }
  if (current.trim() && lines.length < maxLines) {
    lines.push(current.trim());
  }

  // 若原文有剩余，给最后一行补省略号
  if (lines.length === maxLines && lines.join('').length < chars.length - 1) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }

  lines.forEach((line, idx) => {
    ctx.fillText(line, x, y + idx * lineHeight);
  });
  return lines.length;
}

function paintCyberBackground(ctx, width, height, accentColor) {
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#070A10');
  bgGrad.addColorStop(0.55, '#0D1320');
  bgGrad.addColorStop(1, '#080B12');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // 环境光晕
  const glow1 = ctx.createRadialGradient(width * 0.16, height * 0.12, 20, width * 0.16, height * 0.12, width * 0.55);
  glow1.addColorStop(0, 'rgba(0, 229, 255, 0.14)');
  glow1.addColorStop(1, 'rgba(0, 229, 255, 0)');
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, width, height);

  const glow2 = ctx.createRadialGradient(width * 0.86, height * 0.85, 20, width * 0.86, height * 0.85, width * 0.5);
  glow2.addColorStop(0, 'rgba(255, 176, 32, 0.12)');
  glow2.addColorStop(1, 'rgba(255, 176, 32, 0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // 极细赛博网格
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
  ctx.lineWidth = 1;
  const step = 48;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 外框线与顶部光条
  drawRoundedRect(ctx, 24, 24, width - 48, height - 48, 28);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const barGrad = ctx.createLinearGradient(60, 0, width - 60, 0);
  barGrad.addColorStop(0, accentColor || '#00E5FF');
  barGrad.addColorStop(0.55, '#00E5FF');
  barGrad.addColorStop(1, '#FFB020');
  ctx.fillStyle = barGrad;
  drawRoundedRect(ctx, 64, 24, 280, 5, 3);
  ctx.fill();
}

/**
 * 绘制小红书竖版海报 3:4 (1080 × 1440)
 */
export function renderVerticalPosterCanvas(report, options = {}) {
  const width = 1080;
  const height = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const isZh = options.lang !== 'en';
  const anonymize = Boolean(options.anonymize);
  const year = report?.meta?.year || 2026;
  const summary = report?.summary || {};
  const persona = report?.persona || {};
  const audit = report?.privacyAudit || { grade: 'A', score: 100 };
  const accent = persona.accentColor || '#00E5FF';

  paintCyberBackground(ctx, width, height, accent);

  // 1. 顶部刊头 (y: 78)
  ctx.fillStyle = '#00E5FF';
  ctx.beginPath();
  ctx.arc(74, 82, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `800 22px ${FONT_MONO}`;
  ctx.fillStyle = '#F3F6FC';
  ctx.textAlign = 'left';
  ctx.fillText(`VIBEWRAPPED // ${year}`, 94, 90);

  // 右上角安全等级胶囊
  const gradeColor = getGradeColor(audit.grade);
  fillCard(ctx, width - 252, 58, 192, 46, 23, 'rgba(15, 22, 36, 0.92)', gradeColor, 1.8);
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = gradeColor;
  ctx.textAlign = 'center';
  ctx.fillText(`${isZh ? '安全体检' : 'AUDIT'} · ${audit.grade}`, width - 156, 87);

  // 2. 人设主视觉大卡片 (y: 128..552)
  fillCard(ctx, 60, 128, 960, 424, 26, 'rgba(15, 21, 34, 0.88)', accent, 2);

  // 人设代码胶囊
  fillCard(ctx, 96, 162, 260, 38, 19, 'rgba(0, 229, 255, 0.1)', accent, 1.4);
  ctx.font = `700 17px ${FONT_MONO}`;
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.fillText(persona.badgeCode || 'VIBE // 2026', 226, 187);

  // 隐私保护标章
  const privLabel = anonymize
    ? (isZh ? '隐私打码：开' : 'PRIVACY MASK: ON')
    : (isZh ? '项目原名模式' : 'PROJECT NAMES: ON');
  fillCard(ctx, 742, 162, 242, 38, 19, 'rgba(16, 185, 129, 0.12)', 'rgba(16, 185, 129, 0.4)', 1.2);
  ctx.font = `700 16px ${FONT_SANS}`;
  ctx.fillStyle = '#6EE7B7';
  ctx.textAlign = 'center';
  ctx.fillText(privLabel, 863, 187);

  const mainTitle = isZh ? (persona.titleZh || '2026 赛博新势力') : (persona.titleEn || 'Vibe Rookie');
  const subTitle = isZh ? (persona.titleEn || '') : (persona.titleZh || '');
  const tagline = isZh ? (persona.taglineZh || '') : (persona.taglineEn || '');

  drawFittedText(ctx, mainTitle, 96, 268, 888, {
    weight: 900,
    maxSize: 60,
    minSize: 34,
    color: '#F3F6FC',
  });

  drawFittedText(ctx, subTitle, 96, 310, 888, {
    weight: 700,
    family: FONT_MONO,
    maxSize: 24,
    minSize: 16,
    color: accent,
  });

  drawWrappedText(ctx, tagline, 96, 354, 888, 32, 2, {
    weight: 500,
    size: 22,
    color: '#A2B0CA',
  });

  // 3 条毒舌金句胶囊
  const roasts = (isZh ? persona.roastsZh : persona.roastsEn) || [];
  const roastY = 418;
  const roastW = 286;
  const roastGap = 16;
  for (let i = 0; i < 3; i += 1) {
    const rx = 96 + i * (roastW + roastGap);
    fillCard(ctx, rx, roastY, roastW, 102, 16, 'rgba(8, 12, 22, 0.85)', 'rgba(148, 163, 184, 0.22)', 1.2);
    drawWrappedText(ctx, `“${roasts[i] || ''}”`, rx + 16, roastY + 34, roastW - 32, 28, 3, {
      weight: 600,
      size: 18,
      color: '#E5ECF8',
    });
  }

  // 3. 核心 KPI 2×2 仪表盘 (y: 578..856)
  const kpis = [
    {
      label: isZh ? '2026 估算总 Token' : 'ANNUAL TOTAL TOKENS',
      value: formatCompact(summary.totalTokens),
      sub: `${isZh ? '缓存等效省下 (API Equiv.)' : 'Cache Saved (API Equiv.)'} $${(summary.estimatedSavedUsd || 0).toFixed(0)}`,
      color: '#00E5FF',
    },
    {
      label: isZh ? 'AI 协作会话 / 活跃天' : 'SESSIONS / ACTIVE DAYS',
      value: `${summary.totalSessions || 0} / ${summary.activeDays || 0}d`,
      sub: `${isZh ? '最长连肝' : 'Max Streak'} ${summary.longestStreakDays || 0}${isZh ? ' 天' : 'd'}`,
      color: '#F3F6FC',
    },
    {
      label: isZh ? '最肝的一天' : 'PEAK CODING DAY',
      value: report?.peakDay?.date || '--',
      sub: `${formatCompact(report?.peakDay?.tokens || 0)} tokens`,
      color: '#FFB020',
    },
    {
      label: isZh ? '缓存命中 / 咖啡杯数' : 'CACHE HIT / COFFEES',
      value: `${Math.round((summary.cacheHitRate || 0) * 100)}% · ${summary.coffeeCups || 0}☕`,
      sub: `${isZh ? '深夜 0–5 点占比' : '00–05 Late Night'} ${Math.round((summary.lateNightShare || 0) * 100)}%`,
      color: '#10B981',
    },
  ];

  kpis.forEach((kpi, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const kx = 60 + col * 490;
    const ky = 578 + row * 144;
    fillCard(ctx, kx, ky, 470, 126, 20, 'rgba(17, 23, 38, 0.85)', 'rgba(148, 163, 184, 0.18)', 1.3);

    ctx.font = `600 18px ${FONT_SANS}`;
    ctx.fillStyle = '#9AA6BF';
    ctx.textAlign = 'left';
    ctx.fillText(kpi.label, kx + 24, ky + 38);

    drawFittedText(ctx, kpi.value, kx + 24, ky + 84, 422, {
      weight: 800,
      family: FONT_MONO,
      maxSize: 38,
      minSize: 22,
      color: kpi.color,
    });

    drawFittedText(ctx, kpi.sub, kx + 24, ky + 112, 422, {
      weight: 500,
      family: FONT_MONO,
      maxSize: 15,
      minSize: 12,
      color: '#6F7F9E',
    });
  });

  // 4. 24 小时作息霓虹脉冲 (y: 882..1110)
  fillCard(ctx, 60, 882, 960, 226, 22, 'rgba(17, 23, 38, 0.85)', 'rgba(148, 163, 184, 0.18)', 1.3);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = '#F3F6FC';
  ctx.textAlign = 'left';
  ctx.fillText(isZh ? '24 小时赛博作息脉冲（橙色为凌晨 00–05 点）' : '24-HOUR CODING PULSE (AMBER = 00–05 LATE NIGHT)', 90, 922);

  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillStyle = '#FFB020';
  ctx.textAlign = 'right';
  ctx.fillText(`${isZh ? '最晚写码' : 'LATEST'}: ${summary.latestCodingTime || '--:--'}`, 990, 922);

  const hourly = Array.isArray(report?.hourly) ? report.hourly : [];
  const maxHourVal = Math.max(1, ...hourly.map((h) => h.events || h.tokens || 0));
  const chartX = 90;
  const chartBottom = 1068;
  const chartH = 114;
  const barW = 28;
  const barGap = 10;

  for (let h = 0; h < 24; h += 1) {
    const item = hourly[h] || { events: 0, tokens: 0, isLateNight: h < 5 };
    const val = item.events || item.tokens || 0;
    const ratio = val > 0 ? Math.max(0.08, val / maxHourVal) : 0.05;
    const bh = Math.round(chartH * ratio);
    const bx = chartX + h * (barW + barGap);
    const by = chartBottom - bh;

    fillCard(ctx, bx, chartBottom - chartH, barW, chartH, 6, 'rgba(30, 41, 59, 0.5)', null);
    fillCard(ctx, bx, by, barW, bh, 6, item.isLateNight ? '#FFB020' : '#00E5FF', null);

    if (h % 3 === 0) {
      ctx.font = `600 14px ${FONT_MONO}`;
      ctx.fillStyle = '#6F7F9E';
      ctx.textAlign = 'center';
      ctx.fillText(String(h).padStart(2, '0'), bx + barW / 2, 1094);
    }
  }

  // 5. 多工具占比条 & Top 项目 (y: 1134..1314)
  fillCard(ctx, 60, 1134, 960, 178, 22, 'rgba(17, 23, 38, 0.85)', 'rgba(148, 163, 184, 0.18)', 1.3);
  ctx.font = `700 20px ${FONT_SANS}`;
  ctx.fillStyle = '#F3F6FC';
  ctx.textAlign = 'left';
  ctx.fillText(isZh ? '主力 AI 工具占比 & 高频项目' : 'TOP AI TOOLS & ACTIVE REPOS', 90, 1172);

  const tools = Array.isArray(report?.tools) ? report.tools.slice(0, 5) : [];
  const barTotalW = 900;
  let segX = 90;
  fillCard(ctx, 90, 1190, barTotalW, 18, 9, 'rgba(30, 41, 59, 0.7)', null);

  tools.forEach((tool) => {
    const segW = Math.max(12, Math.round(barTotalW * (tool.share || 0)));
    const drawW = Math.min(segW, 90 + barTotalW - segX);
    if (drawW > 0) {
      fillCard(ctx, segX, 1190, drawW, 18, 6, tool.color || '#00E5FF', null);
      segX += drawW + 3;
    }
  });

  // 工具图例（一行内防溢出，最大余数法凑齐 100%）
  let legX = 90;
  const legendTools = tools.slice(0, 4);
  const useExactReportPct = legendTools.length === (report?.tools || []).length && legendTools.every((t) => Number.isInteger(t.sharePercent));
  const legendPcts = useExactReportPct
    ? legendTools.map((t) => t.sharePercent)
    : allocateIntPercentages(legendTools);
  legendTools.forEach((tool, idx) => {
    const txt = `${tool.shortName} ${legendPcts[idx]}%`;
    ctx.fillStyle = tool.color || '#00E5FF';
    ctx.beginPath();
    ctx.arc(legX + 6, 1236, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `600 17px ${FONT_MONO}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.textAlign = 'left';
    ctx.fillText(txt, legX + 18, 1242);
    legX += ctx.measureText(txt).width + 42;
  });

  const topProjects = (report?.projects || []).slice(0, 3).map((p) => (anonymize ? p.anonymousName : p.name));
  const projLine = topProjects.length > 0
    ? `${isZh ? 'Top 项目' : 'Top Projects'}: ${topProjects.join('  ·  ')}`
    : (isZh ? '100% 本地只读离线统计' : '100% Local Offline Analytics');

  drawFittedText(ctx, projLine, 90, 1288, 900, {
    weight: 600,
    family: FONT_MONO,
    maxSize: 18,
    minSize: 14,
    color: '#9AA6BF',
  });

  // 6. 底部落款与 API 参考价口径注脚 (y: 1350..1404)
  ctx.font = `700 20px ${FONT_MONO}`;
  ctx.fillStyle = '#00E5FF';
  ctx.textAlign = 'left';
  ctx.fillText('npx @bphy2/vibe-wrapped', 64, 1368);

  ctx.font = `500 17px ${FONT_SANS}`;
  ctx.fillStyle = '#6F7F9E';
  ctx.textAlign = 'right';
  ctx.fillText(
    isZh ? '100% 本地离线只读 · 零网络外发 · MIT 开源' : '100% Local Read-Only · Zero Telemetry · MIT Open Source',
    width - 64,
    1368
  );

  drawFittedText(
    ctx,
    isZh
      ? '按 2026-12 公开 API 单价折算，包月订阅用户显示为等价算力价值'
      : 'Calculated at Dec 2026 public API rates; subscription users see equivalent compute value',
    width - 64,
    1398,
    width - 128,
    {
      weight: 500,
      family: FONT_SANS,
      maxSize: 13,
      minSize: 11,
      align: 'right',
      color: '#5B6A86',
    }
  );

  return canvas;
}

/**
 * 绘制横版分享卡片 16:9 (1600 × 900)
 */
export function renderHorizontalPosterCanvas(report, options = {}) {
  const width = 1600;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  const isZh = options.lang !== 'en';
  const anonymize = Boolean(options.anonymize);
  const year = report?.meta?.year || 2026;
  const summary = report?.summary || {};
  const persona = report?.persona || {};
  const audit = report?.privacyAudit || { grade: 'A', score: 100 };
  const accent = persona.accentColor || '#00E5FF';

  paintCyberBackground(ctx, width, height, accent);

  // ==================== 左栏 (x: 64..826) ====================
  ctx.fillStyle = '#00E5FF';
  ctx.beginPath();
  ctx.arc(76, 84, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.font = `800 22px ${FONT_MONO}`;
  ctx.fillStyle = '#F3F6FC';
  ctx.textAlign = 'left';
  ctx.fillText(`VIBEWRAPPED // ${year}`, 96, 92);

  // 人设编号胶囊
  fillCard(ctx, 64, 132, 250, 38, 19, 'rgba(0, 229, 255, 0.1)', accent, 1.5);
  ctx.font = `700 17px ${FONT_MONO}`;
  ctx.fillStyle = accent;
  ctx.textAlign = 'center';
  ctx.fillText(persona.badgeCode || 'VIBE // 2026', 189, 157);

  // 隐私保护状态胶囊
  fillCard(ctx, 330, 132, 210, 38, 19, 'rgba(16, 185, 129, 0.12)', 'rgba(16, 185, 129, 0.4)', 1.2);
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.fillStyle = '#6EE7B7';
  ctx.textAlign = 'center';
  ctx.fillText(
    anonymize ? (isZh ? '隐私打码：开' : 'PRIVACY: ON') : (isZh ? '原名展示' : 'NAMES: ON'),
    435,
    157
  );

  const mainTitle = isZh ? (persona.titleZh || '2026 赛博新势力') : (persona.titleEn || 'Vibe Rookie');
  const subTitle = isZh ? (persona.titleEn || '') : (persona.titleZh || '');
  const tagline = isZh ? (persona.taglineZh || '') : (persona.taglineEn || '');

  drawFittedText(ctx, mainTitle, 64, 246, 760, {
    weight: 900,
    maxSize: 58,
    minSize: 34,
    color: '#F3F6FC',
  });

  drawFittedText(ctx, subTitle, 64, 286, 760, {
    weight: 700,
    family: FONT_MONO,
    maxSize: 22,
    minSize: 16,
    color: accent,
  });

  drawWrappedText(ctx, tagline, 64, 332, 740, 30, 2, {
    weight: 500,
    size: 21,
    color: '#A2B0CA',
  });

  // 3 条毒舌金句条
  const roasts = (isZh ? persona.roastsZh : persona.roastsEn) || [];
  for (let i = 0; i < 3; i += 1) {
    const ry = 408 + i * 74;
    fillCard(ctx, 64, ry, 756, 60, 14, 'rgba(15, 21, 34, 0.88)', 'rgba(148, 163, 184, 0.2)', 1.2);
    ctx.fillStyle = accent;
    drawRoundedRect(ctx, 78, ry + 18, 5, 24, 2.5);
    ctx.fill();
    drawFittedText(ctx, roasts[i] || '', 98, ry + 37, 704, {
      weight: 600,
      maxSize: 20,
      minSize: 15,
      color: '#E5ECF8',
    });
  }

  // 工具胶囊墙（最大余数法凑齐 100%）
  const tools = Array.isArray(report?.tools) ? report.tools.slice(0, 4) : [];
  const useExactWidePct = tools.length === (report?.tools || []).length && tools.every((t) => Number.isInteger(t.sharePercent));
  const wideToolPcts = useExactWidePct ? tools.map((t) => t.sharePercent) : allocateIntPercentages(tools);
  let px = 64;
  tools.forEach((tool, idx) => {
    const label = `${tool.shortName} ${wideToolPcts[idx]}%`;
    ctx.font = `700 16px ${FONT_MONO}`;
    const pw = Math.min(200, Math.max(120, ctx.measureText(label).width + 40));
    if (px + pw <= 824) {
      fillCard(ctx, px, 656, pw, 42, 21, 'rgba(17, 23, 38, 0.9)', 'rgba(148, 163, 184, 0.24)', 1.2);
      ctx.fillStyle = tool.color || '#00E5FF';
      ctx.beginPath();
      ctx.arc(px + 18, 677, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F3F6FC';
      ctx.textAlign = 'left';
      ctx.fillText(label, px + 32, 683);
      px += pw + 12;
    }
  });

  // Top 项目与开源落款
  const topProjects = (report?.projects || []).slice(0, 3).map((p) => (anonymize ? p.anonymousName : p.name));
  if (topProjects.length > 0) {
    drawFittedText(ctx, `${isZh ? '高频项目' : 'TOP REPOS'}: ${topProjects.join(' · ')}`, 64, 756, 756, {
      weight: 600,
      family: FONT_MONO,
      maxSize: 17,
      minSize: 13,
      color: '#8B9BB8',
    });
  }

  ctx.font = `700 20px ${FONT_MONO}`;
  ctx.fillStyle = '#00E5FF';
  ctx.textAlign = 'left';
  ctx.fillText('npx @bphy2/vibe-wrapped  ·  100% Local Read-Only', 64, 814);

  drawFittedText(
    ctx,
    isZh
      ? '按 2026-12 公开 API 单价折算，包月订阅用户显示为等价算力价值'
      : 'Dec 2026 public API rates · Subscription users see API equiv. compute value',
    64,
    844,
    756,
    {
      weight: 500,
      family: FONT_SANS,
      maxSize: 13,
      minSize: 11,
      align: 'left',
      color: '#5B6A86',
    }
  );

  // ==================== 右栏 (x: 860..1536) ====================
  // 1. 英雄 Token 卡片
  fillCard(ctx, 860, 64, 676, 174, 24, 'rgba(15, 21, 34, 0.9)', 'rgba(0, 229, 255, 0.38)', 1.8);
  ctx.font = `700 18px ${FONT_SANS}`;
  ctx.fillStyle = '#9AA6BF';
  ctx.textAlign = 'left';
  ctx.fillText(isZh ? '2026 年度估算总 Token' : '2026 ESTIMATED TOTAL TOKENS', 892, 108);

  drawFittedText(ctx, formatCompact(summary.totalTokens), 892, 186, 400, {
    weight: 900,
    family: FONT_MONO,
    maxSize: 66,
    minSize: 38,
    color: '#00E5FF',
  });

  // 右侧安全等级圆章
  const gradeColor = getGradeColor(audit.grade);
  fillCard(ctx, 1344, 92, 160, 118, 20, 'rgba(8, 12, 22, 0.85)', gradeColor, 2);
  ctx.font = `900 50px ${FONT_MONO}`;
  ctx.fillStyle = gradeColor;
  ctx.textAlign = 'center';
  ctx.fillText(audit.grade || 'A', 1424, 158);
  ctx.font = `600 14px ${FONT_SANS}`;
  ctx.fillStyle = '#A2B0CA';
  ctx.fillText(isZh ? '配置安全体检' : 'CONFIG AUDIT', 1424, 190);

  // 2. 3 格核心统计卡 (y: 260..396)
  const miniStats = [
    { label: isZh ? 'AI 会话数' : 'SESSIONS', val: String(summary.totalSessions || 0), color: '#F3F6FC' },
    { label: isZh ? '最长连肝' : 'MAX STREAK', val: `${summary.longestStreakDays || 0}${isZh ? '天' : 'd'}`, color: '#FFB020' },
    { label: isZh ? '缓存命中率' : 'CACHE HIT', val: `${Math.round((summary.cacheHitRate || 0) * 100)}%`, color: '#10B981' },
  ];

  miniStats.forEach((st, idx) => {
    const sx = 860 + idx * 232;
    fillCard(ctx, sx, 260, 212, 134, 20, 'rgba(17, 23, 38, 0.86)', 'rgba(148, 163, 184, 0.18)', 1.2);
    ctx.font = `600 16px ${FONT_SANS}`;
    ctx.fillStyle = '#9AA6BF';
    ctx.textAlign = 'left';
    ctx.fillText(st.label, sx + 20, 300);
    drawFittedText(ctx, st.val, sx + 20, 362, 172, {
      weight: 800,
      family: FONT_MONO,
      maxSize: 38,
      minSize: 22,
      color: st.color,
    });
  });

  // 3. 12 个月算力脉冲图 (y: 416..668)
  fillCard(ctx, 860, 416, 676, 250, 22, 'rgba(17, 23, 38, 0.86)', 'rgba(148, 163, 184, 0.18)', 1.2);
  ctx.font = `700 18px ${FONT_SANS}`;
  ctx.fillStyle = '#F3F6FC';
  ctx.textAlign = 'left';
  ctx.fillText(isZh ? '12 个月算力脉冲 (1–12月)' : 'MONTHLY COMPUTE PULSE (JAN–DEC)', 890, 456);

  ctx.font = `600 16px ${FONT_MONO}`;
  ctx.fillStyle = '#FFB020';
  ctx.textAlign = 'right';
  ctx.fillText(`${isZh ? '凌晨 0–5 点' : '00–05 NIGHT'}: ${Math.round((summary.lateNightShare || 0) * 100)}%`, 1506, 456);

  const monthly = Array.isArray(report?.monthly) ? report.monthly : [];
  const maxMonth = Math.max(1, ...monthly.map((m) => m.tokens || m.events || 0));
  const mBaseX = 890;
  const mBottomY = 618;
  const mChartH = 132;
  const mBarW = 36;
  const mGap = 16;

  for (let i = 0; i < 12; i += 1) {
    const m = monthly[i] || { tokens: 0, events: 0 };
    const val = m.tokens || m.events || 0;
    const ratio = val > 0 ? Math.max(0.08, val / maxMonth) : 0.05;
    const bh = Math.round(mChartH * ratio);
    const bx = mBaseX + i * (mBarW + mGap);
    const by = mBottomY - bh;

    fillCard(ctx, bx, mBottomY - mChartH, mBarW, mChartH, 7, 'rgba(30, 41, 59, 0.5)', null);
    fillCard(ctx, bx, by, mBarW, bh, 7, val === maxMonth && val > 0 ? '#FFB020' : '#00E5FF', null);

    ctx.font = `600 14px ${FONT_MONO}`;
    ctx.fillStyle = '#6F7F9E';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), bx + mBarW / 2, 646);
  }

  // 4. 底部双彩蛋卡 (y: 688..836)
  fillCard(ctx, 860, 688, 328, 148, 20, 'rgba(17, 23, 38, 0.86)', 'rgba(255, 176, 32, 0.34)', 1.3);
  ctx.font = `600 16px ${FONT_SANS}`;
  ctx.fillStyle = '#FFB020';
  ctx.textAlign = 'left';
  ctx.fillText(isZh ? '最肝的一天' : 'PEAK DAY', 884, 726);
  drawFittedText(ctx, report?.peakDay?.date || '--', 884, 774, 280, {
    weight: 800,
    family: FONT_MONO,
    maxSize: 32,
    minSize: 20,
    color: '#F3F6FC',
  });
  ctx.font = `600 16px ${FONT_MONO}`;
  ctx.fillStyle = '#9AA6BF';
  ctx.fillText(`${formatCompact(report?.peakDay?.tokens || 0)} tokens`, 884, 810);

  fillCard(ctx, 1208, 688, 328, 148, 20, 'rgba(17, 23, 38, 0.86)', 'rgba(16, 185, 129, 0.32)', 1.3);
  drawFittedText(
    ctx,
    isZh ? '缓存等效省下 (API Equiv.) / 咖啡' : 'CACHE SAVED (API EQUIV.) / COFFEES',
    1232,
    726,
    280,
    {
      weight: 600,
      family: FONT_SANS,
      maxSize: 15,
      minSize: 11,
      color: '#10B981',
    }
  );
  drawFittedText(ctx, `$${(summary.estimatedSavedUsd || 0).toFixed(0)} · ${summary.coffeeCups || 0}☕`, 1232, 774, 280, {
    weight: 800,
    family: FONT_MONO,
    maxSize: 32,
    minSize: 20,
    color: '#F3F6FC',
  });
  ctx.font = `600 16px ${FONT_MONO}`;
  ctx.fillStyle = '#9AA6BF';
  ctx.fillText(`${isZh ? '最晚时刻' : 'Latest'}: ${summary.latestCodingTime || '--:--'}`, 1232, 810);

  return canvas;
}

/**
 * 触发浏览器端原生 PNG 文件下载（0 跨域报错）
 */
export function downloadPosterPng(report, mode = 'vertical', options = {}) {
  const canvas =
    mode === 'horizontal'
      ? renderHorizontalPosterCanvas(report, options)
      : renderVerticalPosterCanvas(report, options);

  const year = report?.meta?.year || 2026;
  const suffix = mode === 'horizontal' ? '16x9' : '3x4';
  const fileName = `vibewrapped-${year}-${suffix}.png`;

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        resolve({ fileName, width: canvas.width, height: canvas.height });
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      resolve({ fileName, width: canvas.width, height: canvas.height });
    }, 'image/png');
  });
}
