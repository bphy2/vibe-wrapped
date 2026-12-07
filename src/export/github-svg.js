/**
 * GitHub README 嵌入式 800×260 纯字符串 SVG 徽章生成器
 * 采用结构化 XML 节点构造器（自动全量属性与文本转义），零外部图片、零外链字体、支持 dark / light 双主题与中英双语。
 */

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatCompactNumber(num) {
  const n = Number(num || 0);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

function getGradeColor(grade) {
  switch (grade) {
    case 'A':
      return '#10B981';
    case 'B':
      return '#38BDF8';
    case 'C':
      return '#F59E0B';
    case 'D':
      return '#FB923C';
    default:
      return '#F43F5E';
  }
}

/**
 * 结构化 XML 节点序列化，对所有属性与文本节点强制执行 XML 转义
 */
function xmlNode(tag, attrs = {}, children = null) {
  const attrParts = [];
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null) continue;
    attrParts.push(`${key}="${escapeXml(val)}"`);
  }
  const openTag = attrParts.length > 0 ? `<${tag} ${attrParts.join(' ')}` : `<${tag}`;
  if (children === null || children === undefined) {
    return `${openTag} />`;
  }
  const body = Array.isArray(children)
    ? children.filter(Boolean).join('\n  ')
    : escapeXml(children);
  return `${openTag}>${body}</${tag}>`;
}

const FONT_SANS = "system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif";
const FONT_MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';

export function generateGitHubSvg(report, options = {}) {
  const theme = options.theme === 'light' ? 'light' : 'dark';
  const lang = options.lang === 'en' ? 'en' : 'zh';
  const isZh = lang === 'zh';
  const anonymize = Boolean(options.anonymize);

  const palette =
    theme === 'light'
      ? {
          bgStart: '#F8FAFC',
          bgEnd: '#EEF2F7',
          cardBg: '#FFFFFF',
          border: '#CBD5E1',
          textPrimary: '#0F172A',
          textSecondary: '#475569',
          textMuted: '#64748B',
          barTrack: '#E2E8F0',
          barFill: '#0284C7',
          accent: '#0284C7',
          accentAmber: '#D97706',
          pillBg: '#F1F5F9',
        }
      : {
          bgStart: '#0A0D14',
          bgEnd: '#111827',
          cardBg: '#111623',
          border: '#232D42',
          textPrimary: '#F3F6FC',
          textSecondary: '#9AA6BF',
          textMuted: '#687694',
          barTrack: '#1C2436',
          barFill: '#00E5FF',
          accent: '#00E5FF',
          accentAmber: '#FFB020',
          pillBg: '#171E2E',
        };

  const year = report?.meta?.year || 2026;
  const summary = report?.summary || {};
  const persona = report?.persona || {};
  const audit = report?.privacyAudit || { grade: 'A', score: 100 };
  const monthly = Array.isArray(report?.monthly) ? report.monthly : [];
  const tools = Array.isArray(report?.tools) ? report.tools.slice(0, 4) : [];
  const topProject =
    Array.isArray(report?.projects) && report.projects[0]
      ? anonymize
        ? report.projects[0].anonymousName
        : report.projects[0].name
      : null;

  const personaTitle = isZh
    ? persona.titleZh || '2026 赛博新势力'
    : persona.titleEn || 'Vibe Rookie';
  const personaSub = isZh ? persona.titleEn || '' : persona.taglineEn || '';
  const personaAccent = persona.accentColor || palette.accent;
  const gradeColor = getGradeColor(audit.grade);

  const labelTokens = isZh ? '年度估算 Token' : 'TOTAL TOKENS';
  const labelSessions = isZh ? 'AI 协作会话' : 'SESSIONS';
  const labelStreak = isZh ? '最长连肝' : 'MAX STREAK';
  const labelCache = isZh ? '缓存命中 / 等效省下' : 'CACHE HIT / EQUIV.';
  const labelAudit = isZh ? '配置安全' : 'AUDIT';
  const labelMonthly = isZh ? '月度算力波形 (1–12月)' : 'MONTHLY COMPUTE PULSE (JAN–DEC)';
  const streakVal = isZh ? `${summary.longestStreakDays || 0} 天` : `${summary.longestStreakDays || 0}d`;
  const savedUsd = Math.round(Number(summary.estimatedSavedUsd || 0));
  const savedLabel = savedUsd >= 1000 ? `$${formatCompactNumber(savedUsd)}` : `$${savedUsd}`;
  const cacheVal = savedUsd > 0
    ? `${Math.round((summary.cacheHitRate || 0) * 100)}% · ${savedLabel}`
    : `${Math.round((summary.cacheHitRate || 0) * 100)}%`;
  const cacheFontSize = cacheVal.length > 10 ? 13 : 15;
  const subtitleRight = topProject
    ? isZh
      ? `Top 项目: ${topProject}`
      : `Top Repo: ${topProject}`
    : '100% Local · Zero Telemetry';

  // 12 个月算力脉冲柱状图节点
  const maxMonthVal = Math.max(1, ...monthly.map((m) => m.tokens || m.events || 0));
  const chartX = 456;
  const chartY = 82;
  const chartHeight = 76;
  const barWidth = 18;
  const barGap = 8;

  const monthBarNodes = [];
  for (let idx = 0; idx < 12; idx += 1) {
    const m = monthly[idx] || { tokens: 0, events: 0 };
    const val = m.tokens || m.events || 0;
    const ratio = val > 0 ? Math.max(0.08, val / maxMonthVal) : 0.05;
    const h = Math.round(chartHeight * ratio);
    const x = chartX + idx * (barWidth + barGap);
    const y = chartY + (chartHeight - h);
    const fill = val === maxMonthVal && val > 0 ? palette.accentAmber : palette.barFill;
    const opacity = val > 0 ? (0.45 + 0.55 * ratio).toFixed(2) : '0.25';

    monthBarNodes.push(
      xmlNode('rect', { x, y: chartY, width: barWidth, height: chartHeight, rx: 4, fill: palette.barTrack }),
      xmlNode('rect', { x, y, width: barWidth, height: h, rx: 4, fill, opacity }),
      xmlNode(
        'text',
        {
          x: x + barWidth / 2,
          y: chartY + chartHeight + 15,
          'text-anchor': 'middle',
          'font-size': 9,
          fill: palette.textMuted,
          'font-family': FONT_MONO,
        },
        String(idx + 1)
      )
    );
  }

  // 工具胶囊节点
  let pillCursorX = 456;
  const toolPillNodes = [];
  for (const tool of tools) {
    const label = String(tool.shortName || tool.name || '');
    const pillWidth = Math.max(54, Math.min(96, label.length * 7.5 + 22));
    const x = pillCursorX;
    pillCursorX += pillWidth + 8;
    if (x + pillWidth > 774) break;
    toolPillNodes.push(
      xmlNode('rect', {
        x,
        y: 198,
        width: pillWidth,
        height: 24,
        rx: 12,
        fill: palette.pillBg,
        stroke: palette.border,
        'stroke-width': 1,
      }),
      xmlNode('circle', { cx: x + 11, cy: 210, r: 3.5, fill: tool.color || palette.accent }),
      xmlNode(
        'text',
        {
          x: x + 20,
          y: 214,
          'font-size': 11,
          'font-weight': 600,
          fill: palette.textPrimary,
          'font-family': FONT_SANS,
        },
        label
      )
    );
  }

  const defsNode = xmlNode('defs', {}, [
    xmlNode('linearGradient', { id: 'vw-bg', x1: 0, y1: 0, x2: 1, y2: 1 }, [
      xmlNode('stop', { offset: '0%', 'stop-color': palette.bgStart }),
      xmlNode('stop', { offset: '100%', 'stop-color': palette.bgEnd }),
    ]),
    xmlNode('linearGradient', { id: 'vw-accent-line', x1: 0, y1: 0, x2: 1, y2: 0 }, [
      xmlNode('stop', { offset: '0%', 'stop-color': personaAccent }),
      xmlNode('stop', { offset: '55%', 'stop-color': palette.accent }),
      xmlNode('stop', { offset: '100%', 'stop-color': palette.accentAmber }),
    ]),
  ]);

  const svgRoot = xmlNode(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: 800,
      height: 260,
      viewBox: '0 0 800 260',
      role: 'img',
      'aria-label': `VibeWrapped ${year} AI Coding Summary`,
    },
    [
      defsNode,
      xmlNode('rect', { x: 1, y: 1, width: 798, height: 258, rx: 18, fill: 'url(#vw-bg)', stroke: palette.border, 'stroke-width': 1.5 }),
      xmlNode('rect', { x: 24, y: 1, width: 220, height: 3, rx: 1.5, fill: 'url(#vw-accent-line)' }),
      xmlNode('text', { x: 28, y: 38, 'font-size': 12, 'font-weight': 700, 'letter-spacing': 1.8, fill: palette.accent, 'font-family': FONT_MONO }, `VIBEWRAPPED ${year}`),
      xmlNode('rect', { x: 180, y: 24, width: 118, height: 20, rx: 10, fill: palette.pillBg, stroke: personaAccent, 'stroke-opacity': 0.55 }),
      xmlNode('text', { x: 239, y: 38, 'text-anchor': 'middle', 'font-size': 10, 'font-weight': 700, fill: personaAccent, 'font-family': FONT_MONO }, persona.badgeCode || 'VIBE // 2026'),
      xmlNode('text', { x: 28, y: 80, 'font-size': 27, 'font-weight': 800, fill: palette.textPrimary, 'font-family': FONT_SANS }, personaTitle),
      xmlNode('text', { x: 28, y: 102, 'font-size': 12, fill: palette.textSecondary, 'font-family': FONT_SANS }, personaSub),

      // 左侧核心 KPI
      xmlNode('rect', { x: 28, y: 122, width: 184, height: 52, rx: 10, fill: palette.cardBg, stroke: palette.border }),
      xmlNode('text', { x: 42, y: 140, 'font-size': 10, 'font-weight': 600, fill: palette.textMuted, 'font-family': FONT_SANS }, labelTokens),
      xmlNode('text', { x: 42, y: 164, 'font-size': 20, 'font-weight': 800, fill: palette.accent, 'font-family': FONT_MONO }, formatCompactNumber(summary.totalTokens || 0)),

      xmlNode('rect', { x: 224, y: 122, width: 184, height: 52, rx: 10, fill: palette.cardBg, stroke: palette.border }),
      xmlNode('text', { x: 238, y: 140, 'font-size': 10, 'font-weight': 600, fill: palette.textMuted, 'font-family': FONT_SANS }, labelSessions),
      xmlNode('text', { x: 238, y: 164, 'font-size': 20, 'font-weight': 800, fill: palette.textPrimary, 'font-family': FONT_MONO }, String(summary.totalSessions || 0)),

      xmlNode('rect', { x: 28, y: 184, width: 118, height: 48, rx: 10, fill: palette.cardBg, stroke: palette.border }),
      xmlNode('text', { x: 40, y: 201, 'font-size': 10, 'font-weight': 600, fill: palette.textMuted, 'font-family': FONT_SANS }, labelStreak),
      xmlNode('text', { x: 40, y: 222, 'font-size': 15, 'font-weight': 700, fill: palette.accentAmber, 'font-family': FONT_MONO }, streakVal),

      xmlNode('rect', { x: 156, y: 184, width: 118, height: 48, rx: 10, fill: palette.cardBg, stroke: palette.border }),
      xmlNode('text', { x: 168, y: 201, 'font-size': 10, 'font-weight': 600, fill: palette.textMuted, 'font-family': FONT_SANS }, labelCache),
      xmlNode('text', { x: 168, y: 222, 'font-size': cacheFontSize, 'font-weight': 700, fill: '#10B981', 'font-family': FONT_MONO }, cacheVal),

      xmlNode('rect', { x: 284, y: 184, width: 124, height: 48, rx: 10, fill: palette.cardBg, stroke: palette.border }),
      xmlNode('text', { x: 296, y: 201, 'font-size': 10, 'font-weight': 600, fill: palette.textMuted, 'font-family': FONT_SANS }, labelAudit),
      xmlNode('text', { x: 296, y: 222, 'font-size': 15, 'font-weight': 800, fill: gradeColor, 'font-family': FONT_MONO }, `GRADE ${audit.grade || 'A'}`),

      // 分隔线
      xmlNode('line', { x1: 432, y1: 26, x2: 432, y2: 234, stroke: palette.border, 'stroke-dasharray': '3 4' }),

      // 右侧 12 月算力脉冲与工具墙
      xmlNode('text', { x: 456, y: 42, 'font-size': 11, 'font-weight': 700, 'letter-spacing': 0.8, fill: palette.textSecondary, 'font-family': FONT_SANS }, labelMonthly),
      xmlNode('text', { x: 456, y: 60, 'font-size': 11, fill: palette.textMuted, 'font-family': FONT_MONO }, subtitleRight),
      xmlNode('g', {}, monthBarNodes),
      xmlNode('g', {}, toolPillNodes),
      xmlNode('text', { x: 456, y: 244, 'font-size': 10, fill: palette.textMuted, 'font-family': FONT_MONO }, 'npx @bphy2/vibe-wrapped  ·  100% local read-only'),
    ]
  );

  return `<?xml version="1.0" encoding="UTF-8"?>\n${svgRoot}`;
}
