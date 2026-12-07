/**
 * 适配器基础工具（100% 本地只读、防大文件 OOM 流式解析、容错不崩溃）
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';

/**
 * 递归只读遍历受控目录，安全跳过无权限/不存在目录与符号链接循环
 */
export async function walkFiles(rootDir, options = {}) {
  const {
    match = () => true,
    maxDepth = 6,
    maxFiles = 5000,
    skipDirs = new Set(['node_modules', '.git']),
  } = options;

  const files = [];
  const stats = { skippedDirs: 0, visitedDirs: 0 };
  const visitedRealDirs = new Set();

  async function visit(currentDir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return;

    let realDir = currentDir;
    try {
      realDir = await fsp.realpath(currentDir);
    } catch {
      stats.skippedDirs += 1;
      return;
    }

    if (visitedRealDirs.has(realDir)) return;
    visitedRealDirs.add(realDir);
    stats.visitedDirs += 1;

    let entries;
    try {
      entries = await fsp.readdir(currentDir, { withFileTypes: true });
    } catch {
      stats.skippedDirs += 1;
      return;
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        await visit(fullPath, depth + 1);
      } else if (entry.isFile()) {
        if (match(entry.name, fullPath)) {
          files.push(fullPath);
        }
      }
    }
  }

  if (rootDir) {
    await visit(rootDir, 0);
  }

  return { files, stats };
}

/**
 * 按行流式读取 JSONL 文件，防超大日志 OOM；损坏行自动计数跳过，绝不抛出未捕获异常
 */
export async function readJsonlStream(filePath, onEntry) {
  let lineCount = 0;
  let parsedCount = 0;
  let corruptedLines = 0;

  try {
    await fsp.access(filePath, fs.constants.R_OK);
  } catch {
    return { lineCount, parsedCount, corruptedLines, unreadable: true };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      resolve({ lineCount, parsedCount, corruptedLines, unreadable: false, ...extra });
    };

    let stream;
    try {
      stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 64 * 1024 });
    } catch {
      finish({ unreadable: true });
      return;
    }

    const rl = readline.createInterface({
      input: stream,
      crlfDelay: Infinity,
    });

    stream.on('error', () => {
      rl.close();
      finish({ unreadable: true });
    });

    rl.on('line', (rawLine) => {
      lineCount += 1;
      const trimmed = rawLine.trim();
      if (!trimmed) return;

      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        corruptedLines += 1;
        return;
      }

      if (parsed && typeof parsed === 'object') {
        parsedCount += 1;
        try {
          onEntry(parsed, lineCount);
        } catch {
          corruptedLines += 1;
        }
      }
    });

    rl.on('close', () => finish());
    rl.on('error', () => finish({ unreadable: true }));
  });
}

/**
 * 受控读取纯文本文件（限制最大字节数防异常巨型文件撑爆内存）
 */
export async function safeReadText(filePath, maxBytes = 8 * 1024 * 1024) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return await fsp.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

export async function safeStat(filePath) {
  try {
    return await fsp.stat(filePath);
  } catch {
    return null;
  }
}

/**
 * 解析 ISO 字符串或 Unix 时间戳（秒 / 毫秒）为合法 ISO 字符串
 */
export function toValidIsoTimestamp(raw, fallbackDate = null) {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString();
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
      return dt.toISOString();
    }
  }

  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      return toValidIsoTimestamp(Number(trimmed), fallbackDate);
    }
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
      return dt.toISOString();
    }
  }

  if (fallbackDate instanceof Date && !Number.isNaN(fallbackDate.getTime())) {
    return fallbackDate.toISOString();
  }

  return null;
}

/**
 * 字符级 Token 估算（仅在日志缺少精确 usage 字段时作为降级策略，调用方须标记 estimated: true）
 */
export function estimateTokensFromText(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let cjkCount = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f)
    ) {
      cjkCount += 1;
    }
  }
  const nonCjkCount = trimmed.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount * 0.7 + nonCjkCount / 4));
}

/**
 * 递归提取常见消息 content 字段中的纯文本长度用于估算
 */
export function extractTextContent(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          return item.text || item.content || item.input || '';
        }
        return '';
      })
      .join('\n');
  }
  if (typeof content === 'object') {
    return content.text || content.content || '';
  }
  return '';
}

/**
 * 安全提取项目名，兼容常规路径与 Claude/Cursor 编码目录名（如 C--Users-dev-my-repo）
 */
export function extractProjectFromPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return 'workspace';
  const normalized = rawPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalized.split('/').filter(Boolean).pop() || 'workspace';

  // 检测编码式目录名（例如 "C--Users-dev-projects-my-app" 或 "-Users-dev-my-app"）
  if (/^(?:[A-Za-z]--|-)(?:Users|home|workspace|root|var|opt|mnt)/i.test(base)) {
    const stripped = base
      .replace(/^[A-Za-z]--/i, '')
      .replace(/^-+/, '');
    const segments = stripped.split('-').filter(Boolean);
    // 跳过常见根目录段 Users/<name>/... 或 home/<name>/...
    let startIdx = 0;
    if (segments.length >= 2 && /^(?:users|home)$/i.test(segments[0])) {
      startIdx = 2;
    }
    const remaining = segments.slice(startIdx);
    // 若倒数前段是通用容器名（projects/work/code/repos/src），取其后半段
    const containerIdx = remaining.findIndex((seg) =>
      /^(?:projects|workspace|workspaces|repos|code|dev|github|desktop|documents)$/i.test(seg)
    );
    const tail = containerIdx >= 0 && containerIdx < remaining.length - 1
      ? remaining.slice(containerIdx + 1)
      : remaining.slice(-2);
    const label = tail.join('-').trim();
    return label || 'workspace';
  }

  return base;
}

export function createEmptyAdapterResult(tool) {
  return {
    tool,
    detected: false,
    filesScanned: 0,
    corruptedLines: 0,
    events: [],
    notices: [],
    meta: {},
  };
}
