/**
 * --demo 模式确定性模拟报告生成器
 * 通过真实 aggregateReport 管线聚合，供演示、截屏与零历史日志用户体验。
 */

import { aggregateReport } from '../core/aggregator.js';
import { createNormalizedEvent } from '../core/schema.js';

function createRng(seed = 20261207) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function buildDemoReport(options = {}) {
  const year = Number.isInteger(options.year) ? options.year : 2026;
  const rng = createRng(year * 10007 + 42);

  const demoTools = [
    { tool: 'claude-code', model: 'claude-sonnet-4-5', weight: 0.48, cacheRatio: 0.78 },
    { tool: 'codex-cli', model: 'gpt-5-codex', weight: 0.24, cacheRatio: 0.62 },
    { tool: 'gemini-cli', model: 'gemini-2.5-pro', weight: 0.16, cacheRatio: 0.45 },
    { tool: 'cursor', model: 'claude-sonnet-4-5', weight: 0.12, cacheRatio: 0.52 },
  ];

  const demoProjects = [
    'hyper-editor',
    'vibe-wrapped',
    'rust-kv-engine',
    'pixel-shader-lab',
    'cli-toolkit',
    'local-rag-notes',
  ];

  // 偏深夜与晚间高峰的 24 小时权重，营造真实程序员节奏
  const hourWeights = [
    2.6, 2.9, 2.4, 1.5, 0.7, 0.2,
    0.2, 0.4, 1.0, 2.2, 3.2, 3.0,
    1.8, 2.4, 3.4, 3.8, 3.6, 2.8,
    2.1, 2.5, 3.9, 4.5, 4.4, 3.8,
  ];
  const hourTotalWeight = hourWeights.reduce((a, b) => a + b, 0);

  function pickHour() {
    let r = rng() * hourTotalWeight;
    for (let h = 0; h < 24; h += 1) {
      r -= hourWeights[h];
      if (r <= 0) return h;
    }
    return 22;
  }

  function pickTool() {
    let r = rng();
    for (const item of demoTools) {
      r -= item.weight;
      if (r <= 0) return item;
    }
    return demoTools[0];
  }

  const events = [];
  const startUtc = Date.UTC(year, 0, 1);
  const endUtc = Date.UTC(year, 11, 7); // 覆盖至当年 12 月初
  let sessionCounter = 0;

  for (let ms = startUtc; ms <= endUtc; ms += 86400000) {
    const dt = new Date(ms);
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const dayOfWeek = dt.getUTCDay();
    const isOctoberStreak = m === 10 && d >= 1 && d <= 28; // 构造 28 天连肝高光

    // 平日活跃率 ~76%，周末 ~64%，10 月连续活跃
    const activeProb = isOctoberStreak ? 1.0 : dayOfWeek === 0 || dayOfWeek === 6 ? 0.64 : 0.78;
    if (rng() > activeProb) continue;

    // 10 月 24 日程序员节设置一个单日爆肝峰值
    const isPeakFestival = m === 10 && d === 24;
    const sessionsToday = isPeakFestival ? 9 : 1 + Math.floor(rng() * 3);

    for (let s = 0; s < sessionsToday; s += 1) {
      sessionCounter += 1;
      const picked = pickTool();
      const project = demoProjects[Math.floor(rng() * demoProjects.length)];
      const hour = isPeakFestival && s === 0 ? 3 : pickHour();
      const minute = Math.floor(rng() * 60);
      const turnsInSession = isPeakFestival ? 6 : 2 + Math.floor(rng() * 3);

      for (let t = 0; t < turnsInSession; t += 1) {
        const turnMinute = (minute + t * 4) % 60;
        const turnHour = (hour + Math.floor((minute + t * 4) / 60)) % 24;
        // 使用 +08:00 固定格式，并在聚合时对齐本地偏移确保演示体验稳定
        const iso = `${year}-${pad2(m)}-${pad2(d)}T${pad2(turnHour)}:${pad2(turnMinute)}:18+08:00`;

        const scale = isPeakFestival ? 3.2 : 0.7 + rng() * 1.4;
        const rawInput = Math.round((14000 + rng() * 32000) * scale);
        const cacheRead = Math.round(rawInput * picked.cacheRatio);
        const input = Math.max(1200, rawInput - cacheRead);
        const cacheCreate = Math.round(input * 0.22);
        const output = Math.round((1800 + rng() * 4800) * scale);

        events.push(
          createNormalizedEvent({
            tool: picked.tool,
            sessionId: `demo-${picked.tool}-${sessionCounter}`,
            timestamp: iso,
            model: picked.model,
            project,
            inputTokens: input,
            outputTokens: output,
            cacheReadTokens: cacheRead,
            cacheCreationTokens: cacheCreate,
            estimated: false,
            turns: 1,
          })
        );
      }
    }
  }

  const demoPrivacyAudit = {
    grade: 'B',
    score: 85,
    filesScanned: 6,
    rulesFound: 2,
    totalMcpCount: 7,
    duplicateMcpCount: 2,
    secretCount: 0,
    riskyPermissionCount: 1,
    totalFindings: 2,
    findings: [
      {
        severity: 'medium',
        category: 'risky_permission',
        tool: 'codex-cli',
        file: '~/.codex/config.toml',
        line: 14,
        rule: 'approval-never',
        titleZh: '命令审批策略设为从不确认（approval_policy = never）',
        titleEn: 'Approval policy set to never in local config',
      },
      {
        severity: 'low',
        category: 'duplicate_mcp',
        tool: 'multi-tool',
        file: '2 MCP(s)',
        line: 0,
        rule: 'duplicate-mcp',
        titleZh: '检测到 2 个 MCP Server 在多个配置中被重复注册，可能拖慢上下文加载',
        titleEn: '2 MCP server(s) registered across multiple configs — may bloat context',
      },
    ],
    summaryZh: '已只读体检 6 份本地配置，未检出明文 API Key，发现 2 项中低风险配置建议优化。',
    summaryEn: 'Read-only audit of 6 configs found zero plaintext API keys and 2 low/medium optimization tips.',
  };

  const notices = [
    {
      code: 'DEMO_MODE',
      tool: 'system',
      messageZh: '当前为 --demo 模拟演示模式（不含本机真实日志），直接运行 npx @bphy2/vibe-wrapped 即可本地离线扫描你的 2026 数据。',
      messageEn: 'Viewing --demo preview data. Run `npx @bphy2/vibe-wrapped` locally to scan your own 2026 coding logs offline.',
    },
    {
      code: 'CODEX_ZST_ARCHIVE',
      tool: 'codex-cli',
      count: 4,
      messageZh: '演示提示：检测到 4 个 Codex .jsonl.zst 压缩归档会话（安全跳过不阻塞）',
      messageEn: 'Demo notice: detected 4 compressed Codex (.jsonl.zst) archives — skipped safely.',
    },
  ];

  return aggregateReport({
    year,
    events,
    adapterSummaries: [
      { tool: 'claude-code', detected: true, filesScanned: 68, corruptedLines: 0 },
      { tool: 'codex-cli', detected: true, filesScanned: 41, corruptedLines: 2 },
      { tool: 'gemini-cli', detected: true, filesScanned: 24, corruptedLines: 0 },
      { tool: 'cursor', detected: true, filesScanned: 19, corruptedLines: 0 },
      { tool: 'deepseek-harness', detected: false, filesScanned: 0, corruptedLines: 0 },
    ],
    privacyAudit: demoPrivacyAudit,
    notices,
    isDemo: true,
    timezoneOffsetMinutes: 480,
  });
}
