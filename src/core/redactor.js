/**
 * 强制脱敏锁：
 * 1. 密钥/Token 检测与掩码器（绝不向终端、日志或前端回显任何明文密钥）
 * 2. 项目名确定性匿名化（Project Alpha / Beta / Gamma ...）
 * 3. 本机路径脱敏展示
 */

import os from 'node:os';

const SECRET_RULES = [
  {
    id: 'anthropic-key',
    label: 'Anthropic API Key',
    prefixKeep: 7,
    regex: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g,
  },
  {
    id: 'openai-key',
    label: 'OpenAI / Compatible API Key',
    prefixKeep: 3,
    regex: /\bsk-(?:proj-|svcacct-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g,
  },
  {
    id: 'github-pat',
    label: 'GitHub Personal Access Token',
    prefixKeep: 4,
    regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  },
  {
    id: 'github-fine-pat',
    label: 'GitHub Fine-Grained Token',
    prefixKeep: 11,
    regex: /\bgithub_pat_[A-Za-z0-9_]{24,}\b/g,
  },
  {
    id: 'google-api-key',
    label: 'Google / Gemini API Key',
    prefixKeep: 4,
    regex: /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  },
  {
    id: 'aws-access-key',
    label: 'AWS Access Key ID',
    prefixKeep: 4,
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: 'slack-token',
    label: 'Slack Token',
    prefixKeep: 5,
    regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
  },
  {
    id: 'huggingface-token',
    label: 'HuggingFace Token',
    prefixKeep: 3,
    regex: /\bhf_[A-Za-z0-9]{20,}\b/g,
  },
  {
    id: 'generic-secret-assign',
    label: 'Plaintext API Key / Token Assignment',
    prefixKeep: 3,
    captureGroup: 1,
    regex: /(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|bearer)\s*["']?\s*[:=]\s*["']?([A-Za-z0-9_\-.]{20,})["']?/gi,
  },
];

const PLACEHOLDER_RE = /^(?:your[_-]|example|placeholder|changeme|replace|dummy|test[_-]?key|xxx+|sk-xxx|null|undefined|true|false|\$\{.+|\$[A-Z0-9_]+)$/i;

const GREEK_CODENAMES = [
  'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta',
  'Iota', 'Kappa', 'Lambda', 'Mu', 'Nu', 'Xi', 'Omicron', 'Pi',
  'Rho', 'Sigma', 'Tau', 'Upsilon', 'Phi', 'Chi', 'Psi', 'Omega',
];

/**
 * 将单个密钥字符串安全脱敏为 `prefix****last4` 形式。
 * 保证永远不泄漏中间明文或过长前后缀。
 */
export function maskSecret(rawSecret, preferredPrefixLen = 3) {
  if (!rawSecret || typeof rawSecret !== 'string') return '****';
  const secret = rawSecret.trim();
  if (secret.length <= 8) {
    return `${secret.slice(0, Math.min(2, secret.length))}****`;
  }

  let prefixLen = preferredPrefixLen;
  if (secret.startsWith('sk-ant-')) prefixLen = 7;
  else if (secret.startsWith('sk-')) prefixLen = 3;
  else if (secret.startsWith('github_pat_')) prefixLen = 11;
  else if (/^(?:ghp|gho|ghu|ghs|ghr)_/.test(secret)) prefixLen = 4;
  else if (secret.startsWith('AIza')) prefixLen = 4;
  else if (/^(?:AKIA|ASIA)/.test(secret)) prefixLen = 4;

  const maxPrefix = Math.min(prefixLen, Math.max(2, secret.length - 8));
  const suffixLen = secret.length >= 16 ? 4 : 2;
  const prefix = secret.slice(0, maxPrefix);
  const suffix = secret.slice(-suffixLen);
  return `${prefix}****${suffix}`;
}

function isLikelyPlaceholder(candidate) {
  if (!candidate || candidate.length < 16) return true;
  if (PLACEHOLDER_RE.test(candidate)) return true;
  // 过滤纯重复字符或纯数字
  if (/^(.)\1+$/.test(candidate)) return true;
  if (/^\d+$/.test(candidate)) return true;
  // 过滤 URL 或纯文件路径
  if (/^(?:https?:\/\/|\/|[A-Za-z]:\\)/.test(candidate)) return true;
  return false;
}

/**
 * 逐行扫描文本中的明文密钥。
 * 返回结果严格只包含 rule / label / line / masked，绝不包含原文。
 */
export function scanTextForSecrets(text) {
  if (!text || typeof text !== 'string') return [];
  const findings = [];
  const lines = text.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || line.length > 16384) continue;

    const seenOnLine = new Set();

    for (const rule of SECRET_RULES) {
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(line)) !== null) {
        const candidate = rule.captureGroup ? match[rule.captureGroup] : match[0];
        if (!candidate || isLikelyPlaceholder(candidate)) continue;
        // 避免 generic-secret-assign 对同一密钥重复命中更精确的规则
        if (seenOnLine.has(candidate)) continue;
        seenOnLine.add(candidate);

        findings.push({
          rule: rule.id,
          label: rule.label,
          line: i + 1,
          masked: maskSecret(candidate, rule.prefixKeep),
        });
      }
    }
  }

  return findings;
}

/**
 * 将文本中所有匹配到的密钥替换为脱敏掩码。
 */
export function redactText(text) {
  if (!text || typeof text !== 'string') return '';
  let result = text;
  for (const rule of SECRET_RULES) {
    rule.regex.lastIndex = 0;
    result = result.replace(rule.regex, (fullMatch, captured) => {
      const target = rule.captureGroup ? captured : fullMatch;
      if (!target || isLikelyPlaceholder(target)) return fullMatch;
      const masked = maskSecret(target, rule.prefixKeep);
      if (rule.captureGroup) {
        return fullMatch.replace(target, masked);
      }
      return masked;
    });
  }
  return result;
}

/**
 * 项目名确定性匿名化器：Alpha / Beta / Gamma ...
 */
export function createProjectAnonymizer() {
  const map = new Map();

  function getAlias(projectName) {
    const key = String(projectName || 'workspace').trim() || 'workspace';
    if (map.has(key)) return map.get(key);
    const idx = map.size;
    const alias = idx < GREEK_CODENAMES.length
      ? `Project ${GREEK_CODENAMES[idx]}`
      : `Project #${idx + 1}`;
    map.set(key, alias);
    return alias;
  }

  return {
    anonymize: getAlias,
    entries: () => Array.from(map.entries()),
  };
}

/**
 * 对文件路径做用户目录脱敏，避免暴露本机绝对路径与用户名
 */
export function sanitizeDisplayPath(filePath, customHomeDir) {
  if (!filePath || typeof filePath !== 'string') return '';
  const home = (customHomeDir || os.homedir() || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const normalized = filePath.replace(/\\/g, '/');

  if (home && normalized.toLowerCase().startsWith(home.toLowerCase())) {
    const rest = normalized.slice(home.length);
    return `~${rest.startsWith('/') ? rest : `/${rest}`}`;
  }

  // 兜底隐藏 Windows / Unix 用户名路径段
  return normalized
    .replace(/^[A-Za-z]:\/Users\/[^/]+/i, '~')
    .replace(/^\/(?:Users|home)\/[^/]+/i, '~');
}
