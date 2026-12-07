/**
 * VibeWrapped 2026 前端交互控制器
 * - 严格 0 innerHTML（纯 DOM / SVG NS 节点构造），从根源杜绝 XSS
 * - 6 屏流畅故事流（滚轮 / 键盘 / 进度点 / 翻页按钮）
 * - 实时中英双语切换 + 实时隐私打码切换（Project Alpha / Beta）
 */

import { downloadPosterPng } from '/poster-canvas.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const I18N = {
  zh: {
    nav0: '开场总览',
    nav1: '算力热力',
    nav2: '作息时钟',
    nav3: '工具模型',
    nav4: '安全体检',
    nav5: '年度人设',
    p1Eyebrow: '2026 AI 编程年度报告 · 100% 本地只读',
    p1Subtitle: '这一年，你与 AI 并肩烧过的总估算算力',
    p1Sessions: 'AI 协作会话数',
    p1ActiveDays: '年度活跃天数',
    p1Streak: '最长连续肝码',
    p1ToolWall: '识别到的 AI 编程装备墙',
    scrollHint: '滚轮向下或按 ↓ 键开启 2026 年度故事',
    p2Eyebrow: '02 // COMPUTE HEATMAP',
    p2Title: '全年 52 周算力热力图',
    less: '低',
    more: '高',
    p2MonthlyTitle: '12 个月算力脉冲',
    p2PeakBadge: '最肝的一天',
    p3Eyebrow: '03 // CIRCADIAN CODING CLOCK',
    p3Title: '24 小时赛博作息时钟',
    p3NightLegend: '凌晨 00:00–05:00',
    p3DayLegend: '常规活跃时段',
    p3NightRatio: '凌晨 0–5 点深夜占比',
    p3LatestTime: '最晚一次写码时刻',
    p3WeekendRatio: '周末突击占比',
    p3WeekendSub: '周六与周日活跃事件比例',
    p3HourlyTitle: '24h 活跃波形分布',
    p4Eyebrow: '04 // STACK & EFFICIENCY',
    p4Title: '工具偏好、缓存命中与咖啡账单',
    p4ModelsTitle: '主力模型排行',
    p4ByTokens: '按 Token 占比',
    p4ProjectsTitle: '高频项目阵地',
    p4CacheHit: '缓存命中率',
    p4SavedUsd: '缓存等效省下（API Equiv.）',
    p4EstCost: 'API 等价估值（API Equiv.）',
    p4CoffeeLabel: 'API 等价算力约合请 AI 喝了',
    p4CoffeeUnit: '杯精品拿铁',
    p4CoffeeNote: '按 $4.50 / 杯估算（基于 2026-12 公开 API 单价）',
    pricingFootnote: '按 2026-12 公开 API 单价折算，包月订阅用户显示为等价算力价值',
    p5Eyebrow: '05 // LOCAL PRIVACY & CONFIG AUDIT',
    p5Title: '本机 AI 工具配置安全体检彩蛋',
    p5ZeroNet: '100% 本地只读 · 零网络外发',
    p5Files: '已检配置',
    p5Secrets: '明文 Key',
    p5DupMcp: '重复 MCP',
    p5RiskyPerm: '高危免审',
    p5FindingsTitle: '脱敏风险项清单',
    p5MaskRule: '明文密钥永不回显',
    p6Eyebrow: '06 // YOUR 2026 CYBER PERSONA',
    btnVertical: '下载小红书竖版海报 (3:4)',
    btnHorizontal: '下载横版卡片 (16:9)',
    btnCopySvg: '复制 GitHub README SVG 代码',
    downloadSvgDirect: '直接下载 .svg 文件',
    privacyOn: '隐私打码：开',
    privacyOff: '隐私打码：关',
    tagAnonOn: '已匿名化 (Project Alpha...)',
    tagAnonOff: '原名模式（点击顶部可打码）',
    cleanTitle: '体检全部绿灯通过',
    cleanDesc: '未在受检的本地 AI 工具配置中发现明文 API Key 或高危免审配置。',
    toastVertical: '已导出小红书 3:4 高清海报 (1080×1440 PNG)',
    toastHorizontal: '已导出横版 16:9 高清卡片 (1600×900 PNG)',
    toastSvgCopied: '已复制 800×260 GitHub README SVG 代码到剪贴板',
    toastSvgFallback: '剪贴板权限受限，已改为直接下载 .svg 文件',
    toastPrivacyOn: '隐私打码已开启：项目名已切换为 Project Alpha / Beta',
    toastPrivacyOff: '隐私打码已关闭：已恢复真实项目名称显示',
    noData: '暂无本年度日志数据',
  },
  en: {
    nav0: 'Overview',
    nav1: 'Heatmap',
    nav2: 'Clock',
    nav3: 'Stack',
    nav4: 'Audit',
    nav5: 'Persona',
    p1Eyebrow: '2026 AI CODING YEAR-IN-REVIEW · 100% LOCAL READ-ONLY',
    p1Subtitle: 'Estimated AI compute you shipped with throughout the year',
    p1Sessions: 'AI Coding Sessions',
    p1ActiveDays: 'Active Coding Days',
    p1Streak: 'Longest Streak',
    p1ToolWall: 'Detected AI Coding Tool Wall',
    scrollHint: 'Scroll down or press ↓ to explore your 2026 story',
    p2Eyebrow: '02 // COMPUTE HEATMAP',
    p2Title: '52-Week Annual Compute Heatmap',
    less: 'Less',
    more: 'More',
    p2MonthlyTitle: '12-Month Compute Pulse',
    p2PeakBadge: 'MOST INTENSE DAY',
    p3Eyebrow: '03 // CIRCADIAN CODING CLOCK',
    p3Title: '24-Hour Cyber Coding Clock',
    p3NightLegend: 'Late Night 00:00–05:00',
    p3DayLegend: 'Standard Active Hours',
    p3NightRatio: '00:00–05:00 Late-Night Share',
    p3LatestTime: 'Latest Coding Timestamp',
    p3WeekendRatio: 'Weekend Shipper Share',
    p3WeekendSub: 'Activity ratio on Saturday & Sunday',
    p3HourlyTitle: '24h Activity Waveform',
    p4Eyebrow: '04 // STACK & EFFICIENCY',
    p4Title: 'Tool Stack, Cache Efficiency & Coffee Tab',
    p4ModelsTitle: 'Top Models',
    p4ByTokens: 'By token share',
    p4ProjectsTitle: 'Top Active Projects',
    p4CacheHit: 'Cache Hit Rate',
    p4SavedUsd: 'Cache Saved (API Equiv.)',
    p4EstCost: 'Annual Value (API Equiv.)',
    p4CoffeeLabel: 'API equiv. compute ≈ buying AI',
    p4CoffeeUnit: 'craft lattes',
    p4CoffeeNote: 'Converted at $4.50 / cup using Dec 2026 public API rates',
    pricingFootnote: 'Calculated at Dec 2026 public API rates; subscription users see equivalent compute value',
    p5Eyebrow: '05 // LOCAL PRIVACY & CONFIG AUDIT',
    p5Title: 'Local AI Config Security Health Check',
    p5ZeroNet: '100% Local Read-Only · Zero Outbound',
    p5Files: 'Configs',
    p5Secrets: 'Plain Keys',
    p5DupMcp: 'Dup MCPs',
    p5RiskyPerm: 'Risky Flags',
    p5FindingsTitle: 'Redacted Findings',
    p5MaskRule: 'Secrets are strictly masked',
    p6Eyebrow: '06 // YOUR 2026 CYBER PERSONA',
    btnVertical: 'Download Vertical Poster (3:4)',
    btnHorizontal: 'Download Wide Card (16:9)',
    btnCopySvg: 'Copy GitHub README SVG Code',
    downloadSvgDirect: 'Download .svg directly',
    privacyOn: 'Privacy Mask: ON',
    privacyOff: 'Privacy Mask: OFF',
    tagAnonOn: 'Anonymized (Project Alpha...)',
    tagAnonOff: 'Real project names visible',
    cleanTitle: 'All Local Checks Passed',
    cleanDesc: 'Zero plaintext API keys or risky auto-approve flags found in scanned configs.',
    toastVertical: 'Exported 3:4 Vertical Poster (1080×1440 PNG)',
    toastHorizontal: 'Exported 16:9 Wide Card (1600×900 PNG)',
    toastSvgCopied: 'Copied 800×260 GitHub README SVG code to clipboard',
    toastSvgFallback: 'Clipboard unavailable — downloaded .svg file instead',
    toastPrivacyOn: 'Privacy Mask ON: projects switched to Project Alpha / Beta',
    toastPrivacyOff: 'Privacy Mask OFF: displaying real project names',
    noData: 'No coding activity recorded for this year yet',
  },
};

const state = {
  report: null,
  slideIndex: 0,
  totalSlides: 6,
  lang: 'zh',
  anonymize: true,
  wheelLocked: false,
  tokenAnimated: false,
  toastTimer: null,
};

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined) node.textContent = textContent;
  return node;
}

function svgEl(tag, attrs = {}, textContent) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (textContent !== undefined) node.textContent = String(textContent);
  return node;
}

function t(key) {
  return (I18N[state.lang] && I18N[state.lang][key]) || key;
}

function formatCompact(num) {
  const n = Number(num || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function formatWithCommas(num) {
  return Math.round(Number(num || 0)).toLocaleString('en-US');
}

function showToast(msg) {
  const node = $('#toast');
  if (!node) return;
  node.textContent = msg;
  node.classList.remove('hidden');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => node.classList.add('hidden'), 2800);
}

function goToSlide(nextIndex) {
  const clamped = Math.max(0, Math.min(state.totalSlides - 1, nextIndex));
  state.slideIndex = clamped;

  const deck = $('#deck');
  if (deck) {
    deck.style.transform = `translate3d(0, -${clamped * 100}%, 0)`;
  }

  $$('.nav-dot').forEach((dot, idx) => {
    dot.classList.toggle('active', idx === clamped);
  });

  const pager = $('#pager-count');
  if (pager) pager.textContent = `${String(clamped + 1).padStart(2, '0')} / 0${state.totalSlides}`;

  const prevBtn = $('#btn-prev');
  const nextBtn = $('#btn-next');
  if (prevBtn) prevBtn.disabled = clamped === 0;
  if (nextBtn) nextBtn.disabled = clamped === state.totalSlides - 1;
}

function animateCounter(node, targetValue) {
  if (!node) return;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || state.tokenAnimated || targetValue <= 0) {
    node.textContent = formatWithCommas(targetValue);
    state.tokenAnimated = true;
    return;
  }

  state.tokenAnimated = true;
  const duration = 950;
  const start = performance.now();

  function tick(now) {
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    node.textContent = formatWithCommas(Math.round(targetValue * eased));
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      node.textContent = formatWithCommas(targetValue);
    }
  }
  requestAnimationFrame(tick);
}

function applyI18nText() {
  document.documentElement.lang = state.lang === 'zh' ? 'zh-CN' : 'en';
  $$('[data-i18n]').forEach((node) => {
    const key = node.getAttribute('data-i18n');
    if (key) node.textContent = t(key);
  });

  const langBtnLabel = $('#lang-label');
  if (langBtnLabel) {
    langBtnLabel.textContent = state.lang === 'zh' ? '中文 / EN' : 'EN / 中文';
  }
}

function updatePrivacyButtons() {
  const label = state.anonymize ? t('privacyOn') : t('privacyOff');
  const hudBtn = $('#btn-privacy-hud');
  const hudLbl = $('#privacy-hud-label');
  const p6Btn = $('#btn-privacy-p6');
  const p6Lbl = $('#p6-privacy-btn-label');
  const p6Chip = $('#p6-privacy-chip');
  const p4Tag = $('#p4-privacy-tag');

  if (hudLbl) hudLbl.textContent = label;
  if (p6Lbl) p6Lbl.textContent = label;
  if (p6Chip) p6Chip.textContent = label;

  if (hudBtn) {
    hudBtn.classList.toggle('active', state.anonymize);
    hudBtn.setAttribute('aria-pressed', String(state.anonymize));
  }
  if (p6Btn) {
    p6Btn.classList.toggle('off', !state.anonymize);
    p6Btn.setAttribute('aria-pressed', String(state.anonymize));
  }
  if (p4Tag) {
    p4Tag.textContent = state.anonymize ? t('tagAnonOn') : t('tagAnonOff');
    p4Tag.classList.toggle('off', !state.anonymize);
  }

  const svgLink = $('#link-download-svg');
  if (svgLink) {
    const year = state.report?.meta?.year || 2026;
    svgLink.href = `/api/badge.svg?theme=dark&lang=${state.lang}&anonymize=${state.anonymize ? '1' : '0'}`;
    svgLink.download = `vibewrapped-${year}-badge.svg`;
  }
}

function renderNotices(report) {
  const notices = Array.isArray(report.notices) ? report.notices : [];
  const btn = $('#hud-notice-btn');
  const label = $('#hud-notice-label');
  const pop = $('#notice-popover');

  if (!btn || !label || !pop) return;
  if (notices.length === 0) {
    btn.classList.add('hidden');
    pop.classList.add('hidden');
    return;
  }

  btn.classList.remove('hidden');
  label.textContent = state.lang === 'zh'
    ? `${notices.length} 条扫描提示`
    : `${notices.length} Scan Notice(s)`;

  const children = notices.map((n) => el('p', '', state.lang === 'zh' ? n.messageZh : n.messageEn));
  pop.replaceChildren(...children);
}

function renderP1(report) {
  const summary = report.summary;
  const year = report.meta.year;

  $('#hud-year').textContent = String(year);
  const modeEl = $('#hud-mode');
  if (report.meta.isDemo) {
    modeEl.textContent = 'DEMO MODE';
    modeEl.classList.add('demo');
  } else {
    modeEl.textContent = state.lang === 'zh' ? '100% 本地只读' : 'LOCAL READ-ONLY';
    modeEl.classList.remove('demo');
  }

  animateCounter($('#p1-total-tokens'), summary.totalTokens);
  $('#p1-token-unit').textContent = report.meta.hasEstimatedData
    ? (state.lang === 'zh' ? 'TOKENS（含部分字符估算）' : 'TOKENS (INCLUDES ESTIMATES)')
    : 'TOKENS';
  $('#p1-sessions').textContent = formatWithCommas(summary.totalSessions);
  $('#p1-active-days').textContent = state.lang === 'zh'
    ? `${summary.activeDays} 天`
    : `${summary.activeDays}d`;
  $('#p1-streak').textContent = state.lang === 'zh'
    ? `${summary.longestStreakDays} 天`
    : `${summary.longestStreakDays}d`;

  const wall = $('#p1-tool-wall');
  const tiles = (report.toolWall || []).map((tool) => {
    const tile = el('div', `tool-tile${tool.detected || tool.activeInYear ? ' active' : ''}`);
    tile.style.setProperty('--tile-color', tool.color || '#00E5FF');
    const circle = el('div', 'tool-badge-circle', tool.badge || 'AI');
    const name = el('div', 'tool-tile-name', tool.shortName || tool.name);
    const subText = tool.activeInYear
      ? formatCompact(tool.tokens)
      : tool.detected
        ? (state.lang === 'zh' ? '已检出' : 'Detected')
        : (state.lang === 'zh' ? '未发现' : 'Not found');
    const sub = el('div', 'tool-tile-sub', subText);
    tile.append(circle, name, sub);
    return tile;
  });
  wall.replaceChildren(...tiles);
}

function renderP2(report) {
  const svg = $('#p2-heatmap-svg');
  const tooltip = $('#p2-tooltip');
  const weeks = report.heatmap?.weeks || [];
  const colors = ['#161d2d', '#0d4a5e', '#008ca8', '#00cce8', '#ffb020'];
  const monthNames = state.lang === 'zh'
    ? ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月']
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const cell = 12;
  const gap = 3;
  const leftPad = 32;
  const topPad = 24;
  const totalWidth = leftPad + weeks.length * (cell + gap) + 8;
  svg.setAttribute('viewBox', `0 0 ${totalWidth} 142`);

  const frag = document.createDocumentFragment();
  const dayLabels = state.lang === 'zh'
    ? [{ row: 1, txt: '一' }, { row: 3, txt: '三' }, { row: 5, txt: '五' }]
    : [{ row: 1, txt: 'Mon' }, { row: 3, txt: 'Wed' }, { row: 5, txt: 'Fri' }];

  dayLabels.forEach((d) => {
    const y = topPad + d.row * (cell + gap) + 10;
    frag.appendChild(
      svgEl('text', { x: 4, y, 'font-size': 10, fill: '#6f7f9e', 'font-family': 'ui-monospace, monospace' }, d.txt)
    );
  });

  let lastLabeledMonth = 0;
  weeks.forEach((week, wIdx) => {
    const x = leftPad + wIdx * (cell + gap);
    const firstInYear = week.find((d) => d.inYear && d.date.endsWith('-01')) || (wIdx === 0 ? week.find((d) => d.inYear) : null);
    if (firstInYear && firstInYear.month !== lastLabeledMonth) {
      lastLabeledMonth = firstInYear.month;
      frag.appendChild(
        svgEl('text', { x, y: 14, 'font-size': 10, fill: '#8b9bb8', 'font-family': 'system-ui, sans-serif' }, monthNames[firstInYear.month - 1])
      );
    }

    week.forEach((day, rIdx) => {
      if (!day.inYear) return;
      const y = topPad + rIdx * (cell + gap);
      const fill = colors[Math.max(0, Math.min(4, day.level))];
      frag.appendChild(
        svgEl('rect', {
          class: 'hm-cell',
          x,
          y,
          width: cell,
          height: cell,
          rx: 2.5,
          fill,
          'data-date': day.date,
          'data-tokens': day.tokens,
          'data-sessions': day.sessions,
        })
      );
    });
  });

  svg.replaceChildren(frag);

  svg.onmousemove = (e) => {
    const target = e.target;
    if (target && target.classList && target.classList.contains('hm-cell')) {
      const date = target.getAttribute('data-date');
      const tokens = Number(target.getAttribute('data-tokens') || 0);
      const sessions = Number(target.getAttribute('data-sessions') || 0);
      tooltip.textContent = state.lang === 'zh'
        ? `${date}  ·  ${formatCompact(tokens)} tokens  ·  ${sessions} 次会话`
        : `${date}  ·  ${formatCompact(tokens)} tokens  ·  ${sessions} session(s)`;
      tooltip.classList.remove('hidden');
    }
  };
  svg.onmouseleave = () => tooltip.classList.add('hidden');

  // 12 个月迷你柱状图
  const monthly = report.monthly || [];
  const maxMonthVal = Math.max(1, ...monthly.map((m) => m.tokens || m.events || 0));
  const peakMonth = monthly.reduce(
    (best, cur) => ((cur.tokens || 0) > (best.tokens || 0) ? cur : best),
    monthly[0] || { labelZh: '--', labelEn: '--', tokens: 0 }
  );
  $('#p2-monthly-peak').textContent = state.lang === 'zh'
    ? `峰值月：${peakMonth.labelZh} (${formatCompact(peakMonth.tokens)})`
    : `Peak: ${peakMonth.labelEn} (${formatCompact(peakMonth.tokens)})`;

  const barsEl = $('#p2-monthly-bars');
  const cols = monthly.map((m) => {
    const val = m.tokens || m.events || 0;
    const pct = val > 0 ? Math.max(8, Math.round((val / maxMonthVal) * 100)) : 4;
    const isPeak = val === maxMonthVal && val > 0;
    const col = el('div', 'm-col');
    col.title = `${state.lang === 'zh' ? m.labelZh : m.labelEn}: ${formatCompact(m.tokens)} tokens`;
    const track = el('div', 'm-bar-track');
    const fill = el('div', `m-bar-fill${isPeak ? ' peak' : ''}`);
    fill.style.height = `${pct}%`;
    track.appendChild(fill);
    const lbl = el('span', 'm-label', String(m.month));
    col.append(track, lbl);
    return col;
  });
  barsEl.replaceChildren(...cols);

  const peak = report.peakDay || {};
  $('#p2-peak-date').textContent = peak.date || '--';
  $('#p2-peak-tokens').textContent = peak.date ? `${formatCompact(peak.tokens)} tokens` : t('noData');
  $('#p2-peak-meta').textContent = peak.date
    ? (state.lang === 'zh'
        ? `当日共 ${peak.sessions} 次会话 · 占全年总算力 ${(peak.share * 100).toFixed(1)}%`
        : `${peak.sessions} session(s) · ${(peak.share * 100).toFixed(1)}% of annual total`)
    : '';
}

function renderP3(report) {
  const hourly = report.hourly || [];
  const summary = report.summary;
  const svg = $('#p3-clock-svg');
  const readout = $('#p3-clock-readout');

  const cx = 190;
  const cy = 190;
  const innerR = 66;
  const maxBarR = 78;
  const maxVal = Math.max(1, ...hourly.map((h) => h.events || h.tokens || 0));

  const frag = document.createDocumentFragment();
  frag.appendChild(svgEl('circle', { cx, cy, r: innerR, fill: 'rgba(11,15,25,0.85)', stroke: 'rgba(148,163,184,0.22)', 'stroke-width': 1.2 }));
  frag.appendChild(svgEl('circle', { cx, cy, r: innerR + maxBarR, fill: 'none', stroke: 'rgba(148,163,184,0.12)', 'stroke-dasharray': '3 4' }));

  const startRad = (-90 * Math.PI) / 180;
  const endRad = ((-90 + 5 * 15) * Math.PI) / 180;
  const arcR = innerR + maxBarR + 8;
  const ax1 = cx + arcR * Math.cos(startRad);
  const ay1 = cy + arcR * Math.sin(startRad);
  const ax2 = cx + arcR * Math.cos(endRad);
  const ay2 = cy + arcR * Math.sin(endRad);
  frag.appendChild(
    svgEl('path', {
      d: `M ${ax1.toFixed(1)} ${ay1.toFixed(1)} A ${arcR} ${arcR} 0 0 1 ${ax2.toFixed(1)} ${ay2.toFixed(1)}`,
      fill: 'none',
      stroke: '#FFB020',
      'stroke-width': 3.5,
      'stroke-linecap': 'round',
      opacity: 0.85,
    })
  );

  hourly.forEach((h) => {
    const val = h.events || h.tokens || 0;
    const ratio = val > 0 ? Math.max(0.1, val / maxVal) : 0.05;
    const len = maxBarR * ratio;
    const angleDeg = -90 + h.hour * 15 + 7.5;
    const rad = (angleDeg * Math.PI) / 180;

    const x1 = cx + (innerR + 5) * Math.cos(rad);
    const y1 = cy + (innerR + 5) * Math.sin(rad);
    const x2 = cx + (innerR + 5 + len) * Math.cos(rad);
    const y2 = cy + (innerR + 5 + len) * Math.sin(rad);
    const stroke = h.isLateNight ? '#FFB020' : '#00E5FF';
    const opacity = val > 0 ? (0.45 + 0.55 * ratio).toFixed(2) : '0.18';

    const line = svgEl('line', {
      class: 'clock-spoke',
      x1: x1.toFixed(1),
      y1: y1.toFixed(1),
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      stroke,
      'stroke-width': 7.5,
      'stroke-linecap': 'round',
      opacity,
      'data-hour': h.hour,
      'data-events': h.events,
      'data-tokens': h.tokens,
    });
    line.style.cursor = 'pointer';
    frag.appendChild(line);

    if (h.hour % 3 === 0) {
      const lblR = innerR + maxBarR + 24;
      const lx = cx + lblR * Math.cos((-90 + h.hour * 15) * (Math.PI / 180));
      const ly = cy + lblR * Math.sin((-90 + h.hour * 15) * (Math.PI / 180)) + 4;
      frag.appendChild(
        svgEl(
          'text',
          {
            x: lx.toFixed(1),
            y: ly.toFixed(1),
            'text-anchor': 'middle',
            'font-size': 11,
            fill: h.hour < 6 ? '#FFB020' : '#8b9bb8',
            'font-family': 'ui-monospace, monospace',
          },
          String(h.hour).padStart(2, '0')
        )
      );
    }
  });

  const peakHourStr = `${String(summary.peakHour || 0).padStart(2, '0')}:00`;
  frag.appendChild(
    svgEl(
      'text',
      { x: cx, y: cy - 6, 'text-anchor': 'middle', 'font-size': 11, fill: '#8b9bb8', 'font-family': 'system-ui, sans-serif' },
      state.lang === 'zh' ? '最高峰时段' : 'PEAK HOUR'
    )
  );
  frag.appendChild(
    svgEl(
      'text',
      { x: cx, y: cy + 20, 'text-anchor': 'middle', 'font-size': 24, 'font-weight': 800, fill: '#F3F6FC', 'font-family': 'ui-monospace, monospace' },
      peakHourStr
    )
  );

  svg.replaceChildren(frag);
  readout.textContent = state.lang === 'zh'
    ? '悬停钟盘指针查看各小时算力详情'
    : 'Hover any radial bar to inspect hourly compute';

  svg.onmousemove = (e) => {
    const node = e.target;
    if (node && node.classList && node.classList.contains('clock-spoke')) {
      const hr = String(node.getAttribute('data-hour')).padStart(2, '0');
      const evs = node.getAttribute('data-events');
      const tok = formatCompact(node.getAttribute('data-tokens'));
      readout.textContent = state.lang === 'zh'
        ? `${hr}:00–${hr}:59  ·  ${evs} 次调用  ·  ${tok} tokens`
        : `${hr}:00–${hr}:59  ·  ${evs} events  ·  ${tok} tokens`;
    }
  };

  const nightPct = (summary.lateNightShare * 100).toFixed(1);
  $('#p3-night-share').textContent = `${nightPct}%`;
  $('#p3-night-bar').style.width = `${Math.min(100, Number(nightPct))}%`;
  $('#p3-night-sub').textContent = Number(nightPct) >= 25
    ? (state.lang === 'zh' ? '已达「深夜赛博监工」线（≥ 25%），记得早点休息！' : 'Crossed the 25% Night Owl threshold — protect your sleep!')
    : (state.lang === 'zh' ? '作息相对克制，大多数代码在清醒时段完成' : 'Balanced schedule — most sessions stay out of deep-night hours');

  $('#p3-latest-time').textContent = summary.latestCodingTime || '--:--';
  $('#p3-latest-sub').textContent = summary.hasLateNightSession
    ? (state.lang === 'zh' ? '深夜 00:00–04:59 区间内最晚记录' : 'Latest activity recorded between 00:00 and 04:59')
    : (state.lang === 'zh' ? '全天最晚活跃记录（无凌晨熬夜）' : 'Latest daytime/evening record (zero after-midnight grind)');

  $('#p3-weekend-share').textContent = `${(summary.weekendShare * 100).toFixed(1)}%`;
  $('#p3-peak-hour').textContent = state.lang === 'zh' ? `峰值 ${peakHourStr}` : `Peak ${peakHourStr}`;

  const miniBars = $('#p3-hourly-bars');
  const bars = hourly.map((h) => {
    const val = h.events || h.tokens || 0;
    const pct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 5;
    const div = el('div', `h-bar${h.isLateNight ? ' night' : ''}`);
    div.style.height = `${pct}%`;
    div.title = `${h.label}: ${h.events} events / ${formatCompact(h.tokens)} tokens`;
    return div;
  });
  miniBars.replaceChildren(...bars);
}

function buildRankItem(nameText, valText, pct, customGradient) {
  const row = el('div', 'rank-item');
  const header = el('div', 'rank-row');
  header.append(el('span', 'rank-name mono', nameText), el('span', 'rank-val', valText));
  const bg = el('div', 'rank-bar-bg');
  const fill = el('div', 'rank-bar-fill');
  fill.style.width = `${pct}%`;
  if (customGradient) fill.style.background = customGradient;
  bg.appendChild(fill);
  row.append(header, bg);
  return row;
}

function renderP4(report) {
  const tools = report.tools || [];
  const bar = $('#p4-tool-stack-bar');
  const legend = $('#p4-tool-stack-legend');

  if (tools.length === 0) {
    bar.replaceChildren();
    legend.replaceChildren(el('span', 'muted', t('noData')));
  } else {
    const segs = [];
    const legendItems = [];
    tools.forEach((tool) => {
      const seg = el('div', 'stack-seg');
      seg.style.width = `${Math.max(2, tool.share * 100)}%`;
      seg.style.background = tool.color || '#00E5FF';
      const pctText = typeof tool.sharePercent1dp === 'number'
        ? `${tool.sharePercent1dp.toFixed(1)}%`
        : `${(tool.share * 100).toFixed(1)}%`;
      seg.title = `${tool.name}: ${pctText}`;
      segs.push(seg);

      const item = el('span', 'stack-legend-item');
      const dot = el('i', 'stack-dot');
      dot.style.background = tool.color || '#00E5FF';
      item.append(dot, el('strong', '', tool.name), document.createTextNode(' '), el('span', 'mono', pctText));
      legendItems.push(item);
    });
    bar.replaceChildren(...segs);
    legend.replaceChildren(...legendItems);
  }

  const modelsEl = $('#p4-models-list');
  const models = (report.models || []).slice(0, 4);
  if (models.length === 0) {
    modelsEl.replaceChildren(el('div', 'muted', t('noData')));
  } else {
    modelsEl.replaceChildren(
      ...models.map((m) =>
        buildRankItem(m.model, `${formatCompact(m.tokens)} (${(m.share * 100).toFixed(1)}%)`, Math.max(3, Math.round(m.share * 100)))
      )
    );
  }

  const projEl = $('#p4-projects-list');
  const projects = (report.projects || []).slice(0, 4);
  if (projects.length === 0) {
    projEl.replaceChildren(el('div', 'muted', t('noData')));
  } else {
    projEl.replaceChildren(
      ...projects.map((p) =>
        buildRankItem(
          state.anonymize ? p.anonymousName : p.name,
          `${formatCompact(p.tokens)} · ${p.sessions}s`,
          Math.max(3, Math.round(p.share * 100)),
          'linear-gradient(90deg,#10b981,#00e5ff)'
        )
      )
    );
  }

  const rate = report.summary.cacheHitRate || 0;
  const circumference = 2 * Math.PI * 56;
  const offset = circumference * (1 - Math.max(0, Math.min(1, rate)));
  const arc = $('#p4-cache-arc');
  if (arc) arc.style.strokeDashoffset = offset.toFixed(1);

  $('#p4-cache-rate').textContent = `${Math.round(rate * 100)}%`;
  $('#p4-saved-usd').textContent = `$${(report.summary.estimatedSavedUsd || 0).toFixed(2)}`;
  $('#p4-est-cost').textContent = `$${(report.summary.estimatedCostUsd || 0).toFixed(2)}`;
  $('#p4-coffee-cups').textContent = formatWithCommas(report.summary.coffeeCups || 0);
}

function renderP5(report) {
  const audit = report.privacyAudit || { grade: 'A', score: 100, findings: [] };
  const gradeColorMap = { A: '#10B981', B: '#38BDF8', C: '#FFB020', D: '#FB923C', E: '#FF4D6D', F: '#FF4D6D' };
  const color = gradeColorMap[audit.grade] || '#10B981';

  const ring = $('#p5-grade-ring');
  ring.style.borderColor = color;
  ring.style.boxShadow = `0 0 32px ${color}33`;

  const gradeEl = $('#p5-grade');
  gradeEl.textContent = audit.grade || 'A';
  gradeEl.style.color = color;

  $('#p5-score').textContent = `${audit.score ?? 100} / 100`;
  $('#p5-summary').textContent = state.lang === 'zh' ? audit.summaryZh : audit.summaryEn;

  $('#p5-files-scanned').textContent = String(audit.filesScanned || 0);
  $('#p5-secrets-count').textContent = String(audit.secretCount || 0);
  $('#p5-dup-mcp').textContent = String(audit.duplicateMcpCount || 0);
  $('#p5-risky-perm').textContent = String(audit.riskyPermissionCount || 0);

  const list = $('#p5-findings-list');
  if (!audit.findings || audit.findings.length === 0) {
    const cleanBox = el('div', 'audit-clean-box');
    cleanBox.append(el('strong', '', `✓ ${t('cleanTitle')}`), el('span', '', t('cleanDesc')));
    list.replaceChildren(cleanBox);
    return;
  }

  const items = audit.findings.map((f) => {
    const item = el('div', `finding-item sev-${f.severity || 'medium'}`);
    const top = el('div', 'finding-top');
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    top.append(
      el('span', 'sev-pill', `${f.severity || 'info'} · ${f.tool || 'config'}`),
      el('span', 'finding-loc', loc)
    );
    const desc = el('div', 'finding-desc', state.lang === 'zh' ? f.titleZh : f.titleEn);
    item.append(top, desc);
    return item;
  });
  list.replaceChildren(...items);
}

function renderP6(report) {
  const persona = report.persona || {};
  const summary = report.summary || {};
  const card = $('#p6-persona-card');
  const accent = persona.accentColor || '#00E5FF';

  document.documentElement.style.setProperty('--persona-accent', accent);
  if (card) card.style.borderColor = accent;

  $('#p6-badge-code').textContent = persona.badgeCode || 'VIBE // 2026';
  $('#p6-title').textContent = state.lang === 'zh' ? persona.titleZh : persona.titleEn;
  $('#p6-subtitle').textContent = state.lang === 'zh' ? persona.titleEn : persona.titleZh;
  $('#p6-tagline').textContent = state.lang === 'zh' ? persona.taglineZh : persona.taglineEn;

  const roastsEl = $('#p6-roasts');
  const roasts = (state.lang === 'zh' ? persona.roastsZh : persona.roastsEn) || [];
  roastsEl.replaceChildren(...roasts.slice(0, 3).map((line) => el('div', 'roast-chip', `“${line}”`)));

  const metricsEl = $('#p6-metrics-row');
  const topProj = report.projects && report.projects[0]
    ? (state.anonymize ? report.projects[0].anonymousName : report.projects[0].name)
    : '--';
  const metricDefs = [
    { k: state.lang === 'zh' ? '年度总 Token' : 'TOTAL TOKENS', v: formatCompact(summary.totalTokens) },
    { k: state.lang === 'zh' ? '缓存命中率' : 'CACHE HIT', v: `${Math.round((summary.cacheHitRate || 0) * 100)}%` },
    { k: state.lang === 'zh' ? '安全评级' : 'AUDIT GRADE', v: `GRADE ${report.privacyAudit?.grade || 'A'}` },
    { k: state.lang === 'zh' ? '头号项目' : 'TOP PROJECT', v: topProj },
  ];
  metricsEl.replaceChildren(
    ...metricDefs.map((it) => {
      const cell = el('div', 'pm-cell');
      cell.append(el('span', 'pm-k', it.k), el('span', 'pm-v', it.v));
      return cell;
    })
  );

  $('#p6-trigger').textContent = state.lang === 'zh'
    ? `判定依据：${persona.triggerZh || ''}`
    : `Rule matched: ${persona.triggerEn || ''}`;
}

function renderAll() {
  if (!state.report) return;
  applyI18nText();
  updatePrivacyButtons();
  renderNotices(state.report);
  renderP1(state.report);
  renderP2(state.report);
  renderP3(state.report);
  renderP4(state.report);
  renderP5(state.report);
  renderP6(state.report);
}

function togglePrivacy() {
  state.anonymize = !state.anonymize;
  renderAll();
  showToast(state.anonymize ? t('toastPrivacyOn') : t('toastPrivacyOff'));
}

function toggleLang() {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  renderAll();
}

async function copyGitHubSvg() {
  const url = `/api/badge.svg?theme=dark&lang=${state.lang}&anonymize=${state.anonymize ? '1' : '0'}`;
  const res = await fetch(url);
  const svgText = await res.text();

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(svgText);
      showToast(t('toastSvgCopied'));
      return;
    }
  } catch {
    // 降级触发下载
  }

  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = `vibewrapped-${state.report?.meta?.year || 2026}-badge.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1200);
  showToast(t('toastSvgFallback'));
}

function bindEvents() {
  $('#btn-lang-toggle')?.addEventListener('click', toggleLang);
  $('#btn-privacy-hud')?.addEventListener('click', togglePrivacy);
  $('#btn-privacy-p6')?.addEventListener('click', togglePrivacy);

  $('#btn-prev')?.addEventListener('click', () => goToSlide(state.slideIndex - 1));
  $('#btn-next')?.addEventListener('click', () => goToSlide(state.slideIndex + 1));

  $$('.nav-dot').forEach((dot) => {
    dot.addEventListener('click', () => {
      const idx = Number(dot.getAttribute('data-slide') || 0);
      goToSlide(idx);
    });
  });

  $('#hud-notice-btn')?.addEventListener('click', () => {
    const pop = $('#notice-popover');
    const expanded = !pop.classList.toggle('hidden');
    $('#hud-notice-btn').setAttribute('aria-expanded', String(expanded));
  });

  $('#btn-export-vertical')?.addEventListener('click', async () => {
    if (!state.report) return;
    await downloadPosterPng(state.report, 'vertical', {
      lang: state.lang,
      anonymize: state.anonymize,
    });
    showToast(t('toastVertical'));
  });

  $('#btn-export-horizontal')?.addEventListener('click', async () => {
    if (!state.report) return;
    await downloadPosterPng(state.report, 'horizontal', {
      lang: state.lang,
      anonymize: state.anonymize,
    });
    showToast(t('toastHorizontal'));
  });

  $('#btn-copy-svg')?.addEventListener('click', () => {
    copyGitHubSvg().catch(() => {});
  });

  window.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) < 18) return;
      const scrollable = e.target.closest('.findings-list, .slide-inner');
      if (scrollable && scrollable.scrollHeight > scrollable.clientHeight + 4) {
        const atTop = scrollable.scrollTop <= 0;
        const atBottom = scrollable.scrollTop + scrollable.clientHeight >= scrollable.scrollHeight - 2;
        if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atBottom)) {
          return;
        }
      }

      if (state.wheelLocked) return;
      state.wheelLocked = true;
      goToSlide(state.slideIndex + (e.deltaY > 0 ? 1 : -1));
      setTimeout(() => {
        state.wheelLocked = false;
      }, 520);
    },
    { passive: true }
  );

  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
      e.preventDefault();
      goToSlide(state.slideIndex + 1);
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      e.preventDefault();
      goToSlide(state.slideIndex - 1);
    } else if (e.key >= '1' && e.key <= '6') {
      goToSlide(Number(e.key) - 1);
    }
  });
}

async function init() {
  bindEvents();
  goToSlide(0);
  try {
    const res = await fetch('/api/report');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.report = await res.json();
    renderAll();
  } catch (err) {
    showToast(`Failed to load local report: ${err.message}`);
  }
}

init();
