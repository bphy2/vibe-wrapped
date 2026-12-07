/**
 * DeepSeek Harness 日志适配器
 * 严格限定仅只读扫描 ~/.dsh/sessions/ 与 ~/.dsh/profiles/
 * 兼容 DSH v4 多帧 Zstandard 压缩会话（.jsonl.zstd / .jsonl.zst）、明文 .jsonl 与单文件 .json，
 * 统计会话数、活跃时段、配置方案、插件与 MCP 数量，绝不越界扫描其它目录。
 */

import os from 'node:os';
import path from 'node:path';
import { createNormalizedEvent, toSafeNonNegativeInt } from '../core/schema.js';
import {
  createEmptyAdapterResult,
  estimateTokensFromText,
  extractProjectFromPath,
  extractTextContent,
  isZstdFile,
  readAutoJsonlStream,
  safeReadText,
  safeStat,
  toValidIsoTimestamp,
  walkFiles,
} from './base.js';

export function resolveDshRootDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  return path.join(os.homedir(), '.dsh');
}

function isDshSessionFile(name) {
  const lower = name.toLowerCase();
  return (
    lower.endsWith('.jsonl') ||
    lower.endsWith('.json') ||
    lower.endsWith('.jsonl.zstd') ||
    lower.endsWith('.jsonl.zst')
  );
}

function stripSessionExtension(filePath) {
  const base = path.basename(filePath);
  return base.replace(/\.(?:jsonl\.zstd|jsonl\.zst|jsonl|json)$/i, '');
}

/**
 * 大文件前置行字符串快筛：
 * DSH v4 会话中 95%+ 体积为 tool/result 或 delta 噪声行，
 * 在 JSON.parse 前按关键字段快筛，避免数十 MB 日志引发 OOM 或解析卡顿。
 */
function shouldParseDshLine(rawLine) {
  if (!rawLine) return false;
  // 含 DSH v4 结构化 type 字段时，仅放行关键元数据与计费事件行
  if (rawLine.includes('"type"')) {
    return (
      rawLine.includes('"session"') ||
      rawLine.includes('request/header') ||
      rawLine.includes('model/selection') ||
      rawLine.includes('assistant/message') ||
      rawLine.includes('"usage"') ||
      rawLine.includes('"tokens"')
    );
  }
  // 兼容不含 type 字段的传统简化 JSONL 日志
  return true;
}

function parseDshUsage(entry) {
  const usage = entry?.data?.usage || entry?.usage || entry?.message?.usage || entry?.tokens;
  if (!usage || typeof usage !== 'object') return null;

  const rawInput = toSafeNonNegativeInt(
    usage.inputTokens ?? usage.prompt_tokens ?? usage.input_tokens ?? usage.input
  );
  const outputTokens = toSafeNonNegativeInt(
    usage.outputTokens ?? usage.completion_tokens ?? usage.output_tokens ?? usage.output
  );
  const cacheReadTokens = toSafeNonNegativeInt(
    usage.cacheReadTokens ??
      usage.prompt_cache_hit_tokens ??
      usage.cache_read_input_tokens ??
      usage.cached_tokens ??
      usage.cached
  );
  const cacheCreationTokens = toSafeNonNegativeInt(
    usage.cacheWriteTokens ??
      usage.cache_creation_input_tokens ??
      usage.cacheCreationTokens ??
      usage.cache_write_tokens
  );
  const totalTokens = toSafeNonNegativeInt(usage.totalTokens ?? usage.total_tokens);

  if (rawInput + outputTokens + cacheReadTokens + cacheCreationTokens === 0) return null;

  // 智能判别 rawInput 是否已包含 cacheReadTokens，避免重复计入或误双扣
  let nonCachedInput = rawInput;
  if (cacheReadTokens > 0 && rawInput >= cacheReadTokens) {
    if (totalTokens > 0) {
      const sumDisjoint = rawInput + outputTokens + cacheReadTokens + cacheCreationTokens;
      const sumIncluded = rawInput + outputTokens + cacheCreationTokens;
      const sumPromptOnly = rawInput + outputTokens;
      if (Math.abs(sumDisjoint - totalTokens) <= 2) {
        nonCachedInput = rawInput;
      } else if (
        Math.abs(sumIncluded - totalTokens) <= 2 ||
        Math.abs(sumPromptOnly - totalTokens) <= 2
      ) {
        nonCachedInput = rawInput - cacheReadTokens;
      } else if (usage.prompt_tokens !== undefined) {
        nonCachedInput = rawInput - cacheReadTokens;
      }
    } else if (
      usage.prompt_tokens !== undefined ||
      usage.prompt_cache_hit_tokens !== undefined ||
      usage.input_tokens !== undefined
    ) {
      // 传统 OpenAI / DeepSeek 下划线格式中 prompt_tokens 包含 prompt_cache_hit_tokens
      nonCachedInput = rawInput - cacheReadTokens;
    }
  }

  return {
    inputTokens: nonCachedInput,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    estimated: false,
  };
}

function extractDshModel(entry) {
  return (
    entry?.data?.header?.config?.model ||
    entry?.data?.header?.model ||
    entry?.data?.model ||
    entry?.data?.request?.model ||
    entry?.data?.response?.model ||
    entry?.request?.model ||
    entry?.model ||
    entry?.message?.model ||
    null
  );
}

export async function scanDeepSeekHarness(options = {}) {
  const result = createEmptyAdapterResult('deepseek-harness');
  const dshRoot = resolveDshRootDir(options);
  const sessionsDir = path.join(dshRoot, 'sessions');
  const profilesDir = path.join(dshRoot, 'profiles');
  result.meta.scannedPaths = [sessionsDir, profilesDir];

  const rootStat = await safeStat(dshRoot);
  if (!rootStat || !rootStat.isDirectory()) {
    return result;
  }

  const { files: sessionFiles } = await walkFiles(sessionsDir, {
    match: isDshSessionFile,
    maxDepth: 6,
    maxFiles: 5000,
  });

  const { files: profileFiles } = await walkFiles(profilesDir, {
    match: (name) => name.endsWith('.json'),
    maxDepth: 2,
    maxFiles: 200,
  });

  if (sessionFiles.length === 0 && profileFiles.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = sessionFiles.length + profileFiles.length;

  // 统计 profiles 下的方案、插件与 MCP 数量（只取结构计数，不保留任何敏感字段值）
  let pluginCount = 0;
  let mcpCount = 0;

  for (const profilePath of profileFiles) {
    const raw = await safeReadText(profilePath, 512 * 1024);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.plugins)) pluginCount += parsed.plugins.length;
      if (parsed?.mcpServers && typeof parsed.mcpServers === 'object') {
        mcpCount += Object.keys(parsed.mcpServers).length;
      } else if (Array.isArray(parsed?.mcps)) {
        mcpCount += parsed.mcps.length;
      }
    } catch {
      result.corruptedLines += 1;
    }
  }

  result.meta.profileCount = profileFiles.length;
  result.meta.pluginCount = pluginCount;
  result.meta.mcpCount = mcpCount;

  let zstdFiles = 0;
  let zstdParsedFiles = 0;
  let zstdUnsupportedCount = 0;

  for (const filePath of sessionFiles) {
    const stat = await safeStat(filePath);
    const fallbackDate = stat ? stat.mtime : null;
    const baseSession = stripSessionExtension(filePath);
    const lowerPath = filePath.toLowerCase();
    const isJsonlLike =
      lowerPath.endsWith('.jsonl') ||
      lowerPath.endsWith('.jsonl.zstd') ||
      lowerPath.endsWith('.jsonl.zst');

    if (isJsonlLike) {
      const compressed = isZstdFile(filePath);
      if (compressed) zstdFiles += 1;

      let sessionId = baseSession;
      let currentProject = 'dsh-workspace';
      let currentModel = 'deepseek-chat';
      let sessionCreatedDate = fallbackDate;

      const streamStats = await readAutoJsonlStream(
        filePath,
        (entry) => {
          const entryType = typeof entry.type === 'string' ? entry.type : '';

          // DSH v4 会话头事件
          if (entryType === 'session') {
            const sid = entry.id || entry.sessionId || entry.data?.id;
            if (sid) sessionId = String(sid);
            const cwd = entry.cwd || entry.data?.cwd;
            if (cwd) currentProject = extractProjectFromPath(cwd);
            const headerModel = extractDshModel(entry);
            if (headerModel) currentModel = String(headerModel);
            const createdIso = toValidIsoTimestamp(
              entry.createdAt || entry.time || entry.timestamp || entry.data?.createdAt
            );
            if (createdIso) sessionCreatedDate = new Date(createdIso);
            return;
          }

          // DSH v4 请求头 / 模型切换事件：捕获当前模型与工作目录
          if (entryType === 'request/header' || entryType === 'model/selection') {
            const reqModel = extractDshModel(entry);
            if (reqModel) currentModel = String(reqModel);
            const cwd = entry.cwd || entry.data?.cwd;
            if (cwd) currentProject = extractProjectFromPath(cwd);
            return;
          }

          // 忽略其它已知非计费 DSH v4 事件，避免误按字符估算
          if (
            entryType &&
            entryType !== 'assistant/message' &&
            !entry.usage &&
            !entry.data?.usage &&
            !entry.message?.usage &&
            !entry.tokens
          ) {
            return;
          }

          const explicitCwd = entry.cwd || entry.data?.cwd;
          const project = explicitCwd ? extractProjectFromPath(explicitCwd) : currentProject;
          const detectedModel = extractDshModel(entry);
          if (detectedModel) currentModel = String(detectedModel);
          const model = detectedModel ? String(detectedModel) : currentModel;

          const ts = toValidIsoTimestamp(
            entry.time || entry.timestamp || entry.createdAt || entry.data?.time || entry.data?.timestamp,
            sessionCreatedDate || fallbackDate
          );
          if (!ts) return;

          const usage = parseDshUsage(entry);
          if (usage) {
            result.events.push(
              createNormalizedEvent({
                tool: 'deepseek-harness',
                sessionId: entry.sessionId || sessionId,
                timestamp: ts,
                model,
                project,
                ...usage,
                turns: 1,
              })
            );
            return;
          }

          // 缺少精确 usage 时，仅对传统消息或含正文内容的 assistant/message 降级字符估算
          const text = extractTextContent(
            entry.data?.content ?? entry.message?.content ?? entry.content ?? entry.text
          );
          if (!text) return;
          const est = estimateTokensFromText(text);
          const role = String(
            entry.role || entry.message?.role || (entryType === 'assistant/message' ? 'assistant' : '')
          ).toLowerCase();
          const isAssistant = role === 'assistant';

          result.events.push(
            createNormalizedEvent({
              tool: 'deepseek-harness',
              sessionId: entry.sessionId || sessionId,
              timestamp: ts,
              model,
              project,
              inputTokens: isAssistant ? 0 : est,
              outputTokens: isAssistant ? est : 0,
              estimated: true,
              turns: 1,
            })
          );
        },
        { lineFilter: shouldParseDshLine }
      );

      if (compressed) {
        if (streamStats.zstdUnsupported) {
          zstdUnsupportedCount += 1;
        } else if (!streamStats.unreadable) {
          zstdParsedFiles += 1;
        }
      }

      result.corruptedLines += streamStats.corruptedLines;
      continue;
    }

    const raw = await safeReadText(filePath, 4 * 1024 * 1024);
    if (!raw) continue;
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      result.corruptedLines += 1;
      continue;
    }

    const messages = Array.isArray(data)
      ? data
      : Array.isArray(data?.messages)
        ? data.messages
        : [];
    const sessionId = data?.sessionId || data?.id || baseSession;
    const project = data?.cwd ? extractProjectFromPath(data.cwd) : 'dsh-workspace';
    const defaultModel = data?.model || 'deepseek-chat';
    const defaultTs = data?.timestamp || data?.createdAt || data?.updatedAt || data?.time;

    for (const msg of messages) {
      const ts = toValidIsoTimestamp(msg?.time || msg?.timestamp || defaultTs, fallbackDate);
      if (!ts) continue;
      const usage = parseDshUsage(msg);
      if (usage) {
        result.events.push(
          createNormalizedEvent({
            tool: 'deepseek-harness',
            sessionId,
            timestamp: ts,
            model: extractDshModel(msg) || defaultModel,
            project,
            ...usage,
            turns: 1,
          })
        );
      } else {
        const text = extractTextContent(msg?.content ?? msg?.text);
        if (!text) continue;
        const est = estimateTokensFromText(text);
        const isAssistant = String(msg?.role || '').toLowerCase() === 'assistant';
        result.events.push(
          createNormalizedEvent({
            tool: 'deepseek-harness',
            sessionId,
            timestamp: ts,
            model: extractDshModel(msg) || defaultModel,
            project,
            inputTokens: isAssistant ? 0 : est,
            outputTokens: isAssistant ? est : 0,
            estimated: true,
            turns: 1,
          })
        );
      }
    }
  }

  result.meta.zstdFiles = zstdFiles;
  result.meta.zstdParsedFiles = zstdParsedFiles;
  if (zstdUnsupportedCount > 0) {
    result.notices.push({
      code: 'DSH_ZSTD_UNSUPPORTED',
      tool: 'deepseek-harness',
      count: zstdUnsupportedCount,
      messageZh: `检测到 DeepSeek Harness 存在 ${zstdUnsupportedCount} 个 .jsonl.zstd 压缩会话，当前 Node ${process.version} 不支持内置 Zstd，建议升级至 Node >= 22.15 即可自动解析。`,
      messageEn: `Found ${zstdUnsupportedCount} compressed DeepSeek Harness (.jsonl.zstd) session(s), but Node ${process.version} lacks built-in Zstd support. Upgrade to Node >= 22.15 to parse them automatically.`,
    });
  }

  return result;
}
