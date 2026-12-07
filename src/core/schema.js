/**
 * 统一事件模型、工具元数据与估算定价表（零外部依赖，纯本地计算）
 */

export const SUPPORTED_TOOLS = {
  'claude-code': {
    id: 'claude-code',
    name: 'Claude Code',
    shortName: 'Claude',
    color: '#D97757',
    badge: 'CC',
    isAiTool: true,
  },
  'codex-cli': {
    id: 'codex-cli',
    name: 'Codex CLI',
    shortName: 'Codex',
    color: '#10B981',
    badge: 'CX',
    isAiTool: true,
  },
  'gemini-cli': {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    shortName: 'Gemini',
    color: '#38BDF8',
    badge: 'GM',
    isAiTool: true,
  },
  cursor: {
    id: 'cursor',
    name: 'Cursor',
    shortName: 'Cursor',
    color: '#A78BFA',
    badge: 'CR',
    isAiTool: true,
  },
  'deepseek-harness': {
    id: 'deepseek-harness',
    name: 'DeepSeek Harness',
    shortName: 'DeepSeek',
    color: '#60A5FA',
    badge: 'DS',
    isAiTool: true,
  },
  git: {
    id: 'git',
    name: 'Git Commits',
    shortName: 'Git',
    color: '#F59E0B',
    badge: 'GT',
    isAiTool: false,
  },
};

/**
 * 每百万 Token 的参考单价（美元），仅用于估算消耗与缓存节省金额。
 * input: 常规输入, output: 输出, cacheRead: 缓存命中读取, cacheWrite: 缓存写入
 */
const MODEL_PRICING_RULES = [
  { match: /opus/i, input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
  { match: /sonnet/i, input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  { match: /haiku/i, input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1.0 },
  { match: /gpt-5|o3(?!-mini)|codex-max/i, input: 5, output: 20, cacheRead: 0.5, cacheWrite: 5 },
  { match: /gpt-4\.1|gpt-4o|codex/i, input: 2.5, output: 10, cacheRead: 0.25, cacheWrite: 2.5 },
  { match: /o4-mini|o3-mini|mini/i, input: 1.1, output: 4.4, cacheRead: 0.275, cacheWrite: 1.1 },
  { match: /gemini.*pro/i, input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 1.25 },
  { match: /gemini.*flash/i, input: 0.15, output: 0.6, cacheRead: 0.0375, cacheWrite: 0.15 },
  { match: /deepseek.*r1|reasoner/i, input: 0.55, output: 2.19, cacheRead: 0.14, cacheWrite: 0.55 },
  { match: /deepseek/i, input: 0.27, output: 1.1, cacheRead: 0.07, cacheWrite: 0.27 },
];

const DEFAULT_PRICING = {
  input: 2.5,
  output: 10,
  cacheRead: 0.25,
  cacheWrite: 3.0,
};

export const COFFEE_PRICE_USD = 4.5;

export function getModelPricing(modelName = '') {
  const normalized = String(modelName || '').trim();
  for (const rule of MODEL_PRICING_RULES) {
    if (rule.match.test(normalized)) {
      return rule;
    }
  }
  return DEFAULT_PRICING;
}

/**
 * 清洗并规范化单条事件记录，确保数值安全非负
 */
export function createNormalizedEvent(raw = {}) {
  const tool = SUPPORTED_TOOLS[raw.tool] ? raw.tool : 'claude-code';
  const inputTokens = toSafeNonNegativeInt(raw.inputTokens);
  const outputTokens = toSafeNonNegativeInt(raw.outputTokens);
  const cacheReadTokens = toSafeNonNegativeInt(raw.cacheReadTokens);
  const cacheCreationTokens = toSafeNonNegativeInt(raw.cacheCreationTokens);
  const turns = Math.max(1, toSafeNonNegativeInt(raw.turns || 1));

  return {
    tool,
    sessionId: String(raw.sessionId || 'default-session'),
    requestId: raw.requestId ? String(raw.requestId) : undefined,
    timestamp: String(raw.timestamp || ''),
    model: normalizeModelName(raw.model),
    project: normalizeProjectLabel(raw.project),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    estimated: Boolean(raw.estimated),
    turns,
    linesAdded: toSafeNonNegativeInt(raw.linesAdded),
    linesDeleted: toSafeNonNegativeInt(raw.linesDeleted),
  };
}

export function normalizeModelName(model) {
  if (!model || typeof model !== 'string') return 'unknown';
  const cleaned = model.trim().replace(/^models\//i, '');
  return cleaned || 'unknown';
}

export function normalizeProjectLabel(project) {
  if (!project || typeof project !== 'string') return 'workspace';
  const cleaned = project.trim().replace(/[<>:"/\\|?*\x00-\x1f]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 64) || 'workspace';
}

export function toSafeNonNegativeInt(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num);
}
