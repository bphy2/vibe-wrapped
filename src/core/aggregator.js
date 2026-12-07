/**
 * 年度指标聚合引擎
 * 负责将多源标准化事件聚合为：总 Token、估算费用与缓存节省、52/53 周热力图、
 * 24 小时作息时钟、跨夜与连续活跃天数、工具/模型/项目分布及年度人设判定。
 */

import { evaluatePersona } from './persona.js';
import { createProjectAnonymizer } from './redactor.js';
import { COFFEE_PRICE_USD, SUPPORTED_TOOLS, getModelPricing } from './schema.js';

const MONTH_LABELS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LABELS_ZH = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * 将 ISO 时间按固定时区偏移（分钟，如 UTC+8 = +480）转换为本地年月日时分星期
 */
export function toLocalDateParts(isoString, timezoneOffsetMinutes) {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return null;

  const offsetMin =
    typeof timezoneOffsetMinutes === 'number' && Number.isFinite(timezoneOffsetMinutes)
      ? timezoneOffsetMinutes
      : -date.getTimezoneOffset();

  const shifted = new Date(date.getTime() + offsetMin * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const weekday = shifted.getUTCDay(); // 0 = Sun, 6 = Sat
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();

  return {
    year,
    month,
    day,
    weekday,
    hour,
    minute,
    dateKey: `${year}-${pad2(month)}-${pad2(day)}`,
    timeText: `${pad2(hour)}:${pad2(minute)}`,
    minuteOfDay: hour * 60 + minute,
  };
}

function daysInYear(year) {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return isLeap ? 366 : 365;
}

/**
 * 计算按本地日期升序排列的最长连续活跃天数
 */
export function computeLongestStreak(dateKeys) {
  if (!dateKeys || dateKeys.length === 0) return 0;
  const uniqueSorted = Array.from(new Set(dateKeys)).sort();
  let longest = 1;
  let current = 1;

  const parseDayNumber = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  };

  for (let i = 1; i < uniqueSorted.length; i += 1) {
    const diff = parseDayNumber(uniqueSorted[i]) - parseDayNumber(uniqueSorted[i - 1]);
    if (diff === 1) {
      current += 1;
      if (current > longest) longest = current;
    } else if (diff > 1) {
      current = 1;
    }
  }
  return longest;
}

/**
 * 构建 GitHub 风格全年贡献热力图（周日到周六列排布，覆盖整个目标年份）
 */
function buildAnnualHeatmap(year, dailyStatsMap) {
  const jan1 = new Date(Date.UTC(year, 0, 1));
  const dec31 = new Date(Date.UTC(year, 11, 31));

  // 向前对齐到周日，向后对齐到周六
  const startUtc = new Date(jan1.getTime() - jan1.getUTCDay() * 86400000);
  const endUtc = new Date(dec31.getTime() + (6 - dec31.getUTCDay()) * 86400000);

  const nonZeroTotals = Array.from(dailyStatsMap.values())
    .map((d) => d.tokens)
    .filter((v) => v > 0)
    .sort((a, b) => a - b);

  const quantile = (q) => {
    if (nonZeroTotals.length === 0) return 0;
    const idx = Math.min(nonZeroTotals.length - 1, Math.floor(nonZeroTotals.length * q));
    return nonZeroTotals[idx];
  };

  const q1 = quantile(0.25);
  const q2 = quantile(0.5);
  const q3 = quantile(0.8);

  const getLevel = (tokens) => {
    if (tokens <= 0) return 0;
    if (tokens <= q1) return 1;
    if (tokens <= q2) return 2;
    if (tokens <= q3) return 3;
    return 4;
  };

  const weeks = [];
  let currentWeek = [];
  let cursor = startUtc.getTime();
  const endMs = endUtc.getTime();

  while (cursor <= endMs) {
    const dt = new Date(cursor);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const dateKey = `${y}-${pad2(m)}-${pad2(d)}`;
    const inYear = y === year;
    const stat = inYear ? dailyStatsMap.get(dateKey) : null;
    const tokens = stat ? stat.tokens : 0;
    const sessions = stat ? stat.sessions.size : 0;

    currentWeek.push({
      date: dateKey,
      month: m,
      inYear,
      tokens,
      sessions,
      level: inYear ? getLevel(tokens) : -1,
    });

    if (currentWeek.length === 7) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
    cursor += 86400000;
  }

  return {
    totalDaysInYear: daysInYear(year),
    weekCount: weeks.length,
    weeks,
  };
}

/**
 * 最大余数法（Hamilton Method）：将一组非负权重按指定精度（默认 0 位整数，1 位小数传 decimals = 1）
 * 严格分配至总和为 100，杜绝四舍五入出现 99% 或 101%。
 */
export function allocatePercentages(weights, decimals = 0) {
  if (!Array.isArray(weights) || weights.length === 0) return [];
  const scale = 10 ** decimals;
  const targetUnits = 100 * scale;
  const safeWeights = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const total = safeWeights.reduce((acc, v) => acc + v, 0);
  if (total <= 0) return safeWeights.map(() => 0);

  const exact = safeWeights.map((w, idx) => {
    const scaled = (w / total) * targetUnits;
    const floored = Math.floor(scaled);
    return { idx, floored, remainder: scaled - floored };
  });

  let remaining = targetUnits - exact.reduce((acc, item) => acc + item.floored, 0);
  const byRemainder = [...exact].sort((a, b) => b.remainder - a.remainder || a.idx - b.idx);
  for (let i = 0; i < remaining && i < byRemainder.length; i += 1) {
    byRemainder[i].floored += 1;
  }

  const out = new Array(weights.length);
  for (const item of exact) {
    out[item.idx] = decimals === 0 ? item.floored : Number((item.floored / scale).toFixed(decimals));
  }
  return out;
}

/**
 * 计算按真实 UTC 时间戳判定的峰谷折扣倍率（面向带 offPeakMultiplier 的 DeepSeek V4 等模型）：
 * - 高峰时段（原价 1.0x）：周一至周五 01:00–04:00 UTC 或 06:00–10:00 UTC
 * - 非高峰时段及周末全天：应用 pricing.offPeakMultiplier（如 0.5）
 */
export function getTimeOfDayMultiplier(isoTimestamp, pricing) {
  if (
    !pricing ||
    typeof pricing.offPeakMultiplier !== 'number' ||
    !Number.isFinite(pricing.offPeakMultiplier) ||
    pricing.offPeakMultiplier <= 0 ||
    pricing.offPeakMultiplier >= 1
  ) {
    return 1;
  }

  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return 1;

  const utcDay = dt.getUTCDay(); // 0=Sun, 1..5=Mon..Fri, 6=Sat
  const utcHour = dt.getUTCHours(); // 0..23
  const isWeekday = utcDay >= 1 && utcDay <= 5;
  const isPeakHour = (utcHour >= 1 && utcHour < 4) || (utcHour >= 6 && utcHour < 10);

  return isWeekday && isPeakHour ? 1 : pricing.offPeakMultiplier;
}

/**
 * 聚合全部事件与体检结果，输出前端与 SVG 共享的完整年度报告 JSON
 */
export function aggregateReport(options = {}) {
  const year = Number.isInteger(options.year) ? options.year : 2026;
  const rawEvents = Array.isArray(options.events) ? options.events : [];
  const adapterSummaries = Array.isArray(options.adapterSummaries) ? options.adapterSummaries : [];
  const notices = Array.isArray(options.notices) ? [...options.notices] : [];
  const privacyAudit = options.privacyAudit || {
    grade: 'A',
    score: 100,
    filesScanned: 0,
    rulesFound: 0,
    totalMcpCount: 0,
    duplicateMcpCount: 0,
    secretCount: 0,
    riskyPermissionCount: 0,
    totalFindings: 0,
    findings: [],
    summaryZh: '未发现本地高危配置。',
    summaryEn: 'No high-risk local configs detected.',
  };
  const isDemo = Boolean(options.isDemo);
  const timezoneOffsetMinutes = options.timezoneOffsetMinutes;

  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheCreationTokens = 0;
  let estimatedEvents = 0;
  let totalLinesAdded = 0;
  let totalLinesDeleted = 0;
  let estimatedCostUsd = 0;
  let estimatedSavedUsd = 0;

  const globalSessions = new Set();
  const dailyMap = new Map();
  const monthlyArr = Array.from({ length: 12 }, (_, idx) => ({
    month: idx + 1,
    labelEn: MONTH_LABELS_EN[idx],
    labelZh: MONTH_LABELS_ZH[idx],
    tokens: 0,
    events: 0,
    sessionsSet: new Set(),
  }));
  const hourlyArr = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${pad2(hour)}:00`,
    tokens: 0,
    events: 0,
    sessionsSet: new Set(),
    isLateNight: hour >= 0 && hour < 5,
  }));

  const toolMap = new Map();
  const modelMap = new Map();
  const projectMap = new Map();

  let filteredEventCount = 0;
  let lateNightEvents = 0;
  let weekendEvents = 0;

  // 深夜最晚时刻：优先统计 00:00–04:59 内最晚分钟数；若无深夜记录，取全天最晚时刻
  let latestNightMinute = -1;
  let latestNightTime = null;
  let latestAnyMinute = -1;
  let latestAnyTime = null;

  for (const ev of rawEvents) {
    const parts = toLocalDateParts(ev.timestamp, timezoneOffsetMinutes);
    if (!parts || parts.year !== year) continue;

    filteredEventCount += 1;

    const evInput = ev.inputTokens || 0;
    const evOutput = ev.outputTokens || 0;
    const evCacheRead = ev.cacheReadTokens || 0;
    const evCacheCreate = ev.cacheCreationTokens || 0;
    const evTotal = evInput + evOutput + evCacheRead + evCacheCreate;

    inputTokens += evInput;
    outputTokens += evOutput;
    cacheReadTokens += evCacheRead;
    cacheCreationTokens += evCacheCreate;
    if (ev.estimated) estimatedEvents += 1;
    totalLinesAdded += ev.linesAdded || 0;
    totalLinesDeleted += ev.linesDeleted || 0;

    // 成本与缓存节省估算（支持带 offPeakMultiplier 的真实 UTC 峰谷折算）
    const pricing = getModelPricing(ev.model);
    const rateMultiplier = getTimeOfDayMultiplier(ev.timestamp, pricing);
    const evCost =
      ((evInput / 1e6) * pricing.input +
        (evOutput / 1e6) * pricing.output +
        (evCacheRead / 1e6) * pricing.cacheRead +
        (evCacheCreate / 1e6) * pricing.cacheWrite) *
      rateMultiplier;
    const evSaved =
      (evCacheRead / 1e6) * Math.max(0, pricing.input - pricing.cacheRead) * rateMultiplier;
    estimatedCostUsd += evCost;
    estimatedSavedUsd += evSaved;

    const sessionKey = `${ev.tool}:${ev.sessionId}`;
    globalSessions.add(sessionKey);

    // 每日聚合
    let dayStat = dailyMap.get(parts.dateKey);
    if (!dayStat) {
      dayStat = { date: parts.dateKey, tokens: 0, events: 0, sessions: new Set() };
      dailyMap.set(parts.dateKey, dayStat);
    }
    dayStat.tokens += evTotal;
    dayStat.events += 1;
    dayStat.sessions.add(sessionKey);

    // 每月聚合
    const monthBucket = monthlyArr[parts.month - 1];
    monthBucket.tokens += evTotal;
    monthBucket.events += 1;
    monthBucket.sessionsSet.add(sessionKey);

    // 24h 聚合
    const hourBucket = hourlyArr[parts.hour];
    hourBucket.tokens += evTotal;
    hourBucket.events += 1;
    hourBucket.sessionsSet.add(sessionKey);

    if (parts.hour >= 0 && parts.hour < 5) {
      lateNightEvents += 1;
      if (parts.minuteOfDay > latestNightMinute) {
        latestNightMinute = parts.minuteOfDay;
        latestNightTime = parts.timeText;
      }
    }
    if (parts.minuteOfDay > latestAnyMinute) {
      latestAnyMinute = parts.minuteOfDay;
      latestAnyTime = parts.timeText;
    }

    if (parts.weekday === 0 || parts.weekday === 6) {
      weekendEvents += 1;
    }

    // 工具聚合
    let tStat = toolMap.get(ev.tool);
    if (!tStat) {
      const meta = SUPPORTED_TOOLS[ev.tool] || {
        id: ev.tool,
        name: ev.tool,
        shortName: ev.tool,
        color: '#00E5FF',
        badge: 'AI',
        isAiTool: true,
      };
      tStat = {
        ...meta,
        tokens: 0,
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        events: 0,
        sessionsSet: new Set(),
        costUsd: 0,
      };
      toolMap.set(ev.tool, tStat);
    }
    tStat.tokens += evTotal;
    tStat.inputTokens += evInput;
    tStat.outputTokens += evOutput;
    tStat.cacheReadTokens += evCacheRead;
    tStat.events += 1;
    tStat.sessionsSet.add(sessionKey);
    tStat.costUsd += evCost;

    // 模型聚合
    const modelName = ev.model || 'unknown';
    let mStat = modelMap.get(modelName);
    if (!mStat) {
      mStat = { model: modelName, tokens: 0, events: 0, tool: ev.tool };
      modelMap.set(modelName, mStat);
    }
    mStat.tokens += evTotal;
    mStat.events += 1;

    // 项目聚合
    const projName = ev.project || 'workspace';
    let pStat = projectMap.get(projName);
    if (!pStat) {
      pStat = { name: projName, tokens: 0, events: 0, sessionsSet: new Set() };
      projectMap.set(projName, pStat);
    }
    pStat.tokens += evTotal;
    pStat.events += 1;
    pStat.sessionsSet.add(sessionKey);
  }

  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;
  const totalInputPool = inputTokens + cacheReadTokens + cacheCreationTokens;
  const cacheHitRate = totalInputPool > 0 ? cacheReadTokens / totalInputPool : 0;
  const lateNightShare = filteredEventCount > 0 ? lateNightEvents / filteredEventCount : 0;
  const weekendShare = filteredEventCount > 0 ? weekendEvents / filteredEventCount : 0;

  // 寻找最肝的一天
  let peakDay = { date: null, tokens: 0, sessions: 0, events: 0, share: 0 };
  for (const dayStat of dailyMap.values()) {
    if (
      dayStat.tokens > peakDay.tokens ||
      (dayStat.tokens === peakDay.tokens && dayStat.events > peakDay.events)
    ) {
      peakDay = {
        date: dayStat.date,
        tokens: dayStat.tokens,
        sessions: dayStat.sessions.size,
        events: dayStat.events,
        share: totalTokens > 0 ? dayStat.tokens / totalTokens : 0,
      };
    }
  }

  const activeDateKeys = Array.from(dailyMap.keys());
  const activeDays = activeDateKeys.length;
  const longestStreakDays = computeLongestStreak(activeDateKeys);

  // 24h 高峰小时
  let peakHour = 0;
  let peakHourScore = -1;
  const hourly = hourlyArr.map((h) => {
    const score = h.events > 0 ? h.events : h.tokens;
    if (score > peakHourScore) {
      peakHourScore = score;
      peakHour = h.hour;
    }
    return {
      hour: h.hour,
      label: h.label,
      tokens: h.tokens,
      events: h.events,
      sessions: h.sessionsSet.size,
      isLateNight: h.isLateNight,
    };
  });

  const monthly = monthlyArr.map((m) => ({
    month: m.month,
    labelEn: m.labelEn,
    labelZh: m.labelZh,
    tokens: m.tokens,
    events: m.events,
    sessions: m.sessionsSet.size,
  }));

  const rawTools = Array.from(toolMap.values())
    .map((t) => ({
      id: t.id,
      name: t.name,
      shortName: t.shortName,
      color: t.color,
      badge: t.badge,
      isAiTool: t.isAiTool,
      tokens: t.tokens,
      inputTokens: t.inputTokens,
      outputTokens: t.outputTokens,
      cacheReadTokens: t.cacheReadTokens,
      events: t.events,
      sessions: t.sessionsSet.size,
      share: totalTokens > 0 ? t.tokens / totalTokens : filteredEventCount > 0 ? t.events / filteredEventCount : 0,
      costUsd: Number(t.costUsd.toFixed(2)),
    }))
    .sort((a, b) => b.tokens - a.tokens || b.events - a.events);

  const toolWeights = rawTools.map((t) => (totalTokens > 0 ? t.tokens : t.events));
  const toolPctInts = allocatePercentages(toolWeights, 0);
  const toolPctTenths = allocatePercentages(toolWeights, 1);
  const tools = rawTools.map((t, idx) => ({
    ...t,
    sharePercent: toolPctInts[idx],
    sharePercent1dp: toolPctTenths[idx],
  }));

  // 重度使用 AI 工具数量判定（至少 3% 份额或 ≥ 5 个会话，且属于 AI 工具）
  const heavyAiTools = tools.filter((t) => t.isAiTool && (t.share >= 0.03 || t.sessions >= 5));

  const models = Array.from(modelMap.values())
    .map((m) => ({
      model: m.model,
      tool: m.tool,
      tokens: m.tokens,
      events: m.events,
      share: totalTokens > 0 ? m.tokens / totalTokens : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.events - a.events)
    .slice(0, 8);

  // 项目分布同时输出真实名与确定性匿名代号（Project Alpha / Beta ...）
  const anonymizer = createProjectAnonymizer();
  const projects = Array.from(projectMap.values())
    .sort((a, b) => b.tokens - a.tokens || b.events - a.events)
    .slice(0, 8)
    .map((p) => ({
      name: p.name,
      anonymousName: anonymizer.anonymize(p.name),
      tokens: p.tokens,
      events: p.events,
      sessions: p.sessionsSet.size,
      share: totalTokens > 0 ? p.tokens / totalTokens : 0,
    }));

  // 全部支持工具的检测状态（供 P1 工具徽标墙渲染）
  const detectedToolIds = new Set(tools.map((t) => t.id));
  for (const s of adapterSummaries) {
    if (s.detected) detectedToolIds.add(s.tool);
  }
  const toolWall = Object.values(SUPPORTED_TOOLS).map((toolMeta) => {
    const active = tools.find((t) => t.id === toolMeta.id);
    return {
      ...toolMeta,
      detected: detectedToolIds.has(toolMeta.id),
      activeInYear: Boolean(active && active.events > 0),
      tokens: active ? active.tokens : 0,
      sessions: active ? active.sessions : 0,
    };
  });

  const persona = evaluatePersona({
    totalTokens,
    heavyAiToolCount: heavyAiTools.length,
    lateNightShare,
    cacheHitRate,
    peakDayShare: peakDay.share,
    activeDays,
    weekendShare,
    longestStreakDays,
  });

  const heatmap = buildAnnualHeatmap(year, dailyMap);

  return {
    meta: {
      schemaVersion: '1.0',
      year,
      generatedAt: new Date().toISOString(),
      isDemo,
      hasEstimatedData: estimatedEvents > 0,
      empty: filteredEventCount === 0,
      corruptedLinesSkipped: adapterSummaries.reduce((acc, s) => acc + (s.corruptedLines || 0), 0),
      filesScanned: adapterSummaries.reduce((acc, s) => acc + (s.filesScanned || 0), 0),
    },
    summary: {
      totalTokens,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      cacheCreationTokens,
      totalSessions: globalSessions.size,
      totalEvents: filteredEventCount,
      estimatedEvents,
      activeDays,
      longestStreakDays,
      cacheHitRate: Number(cacheHitRate.toFixed(4)),
      estimatedCostUsd: Number(estimatedCostUsd.toFixed(2)),
      estimatedSavedUsd: Number(estimatedSavedUsd.toFixed(2)),
      coffeeCups: Math.round(estimatedCostUsd / COFFEE_PRICE_USD),
      lateNightShare: Number(lateNightShare.toFixed(4)),
      weekendShare: Number(weekendShare.toFixed(4)),
      latestCodingTime: latestNightTime || latestAnyTime || '--:--',
      hasLateNightSession: Boolean(latestNightTime),
      peakHour,
      linesAdded: totalLinesAdded,
      linesDeleted: totalLinesDeleted,
      heavyAiToolCount: heavyAiTools.length,
    },
    peakDay,
    heatmap,
    monthly,
    hourly,
    toolWall,
    tools,
    models,
    projects,
    privacyAudit,
    persona,
    notices,
  };
}
