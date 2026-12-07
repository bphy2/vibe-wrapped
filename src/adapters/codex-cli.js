/**
 * Codex CLI 日志适配器
 * 扫描路径：~/.codex/sessions/ 与 ~/.codex/archived_sessions/（兼容 CODEX_HOME 环境变量）
 * 特性：流式容错忽略损坏行；复用零依赖多帧 Zstd 解析器直接读取 .jsonl.zst / .jsonl.zstd 归档会话，
 * 若遇低版本 Node 不支持或无法解压的压缩文件则温和提示，绝不崩溃。
 */

import os from 'node:os';
import path from 'node:path';
import { createNormalizedEvent, toSafeNonNegativeInt } from '../core/schema.js';
import {
  createEmptyAdapterResult,
  extractProjectFromPath,
  isZstdFile,
  readAutoJsonlStream,
  safeStat,
  toValidIsoTimestamp,
  walkFiles,
} from './base.js';

export function resolveCodexSessionsDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  const codexHome = options.codexHome || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  return path.join(codexHome, 'sessions');
}

export function resolveCodexScanDirs(options = {}) {
  if (options.codexHome) {
    return [
      path.join(options.codexHome, 'sessions'),
      path.join(options.codexHome, 'archived_sessions'),
    ];
  }
  if (options.baseDir) {
    const dirs = [options.baseDir];
    if (options.archivedDir) {
      dirs.push(options.archivedDir);
    } else if (path.basename(options.baseDir).toLowerCase() === 'sessions') {
      dirs.push(path.join(path.dirname(options.baseDir), 'archived_sessions'));
    }
    return dirs;
  }
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  return [
    path.join(codexHome, 'sessions'),
    path.join(codexHome, 'archived_sessions'),
  ];
}

function isCodexSessionFile(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('.jsonl') || lower.endsWith('.jsonl.zst') || lower.endsWith('.jsonl.zstd');
}

function stripCodexExtension(filePath) {
  return path.basename(filePath).replace(/\.(?:jsonl\.zstd|jsonl\.zst|jsonl)$/i, '');
}

function parseUsageFields(usageObj) {
  if (!usageObj || typeof usageObj !== 'object') return null;

  const rawInput = toSafeNonNegativeInt(
    usageObj.input_tokens ?? usageObj.prompt_tokens ?? usageObj.inputTokens
  );
  const cachedInput = toSafeNonNegativeInt(
    usageObj.cached_input_tokens ??
      usageObj.cache_read_input_tokens ??
      usageObj.cachedInputTokens ??
      usageObj.input_tokens_details?.cached_tokens
  );
  const outputTokens = toSafeNonNegativeInt(
    usageObj.output_tokens ?? usageObj.completion_tokens ?? usageObj.outputTokens
  );
  const reasoningTokens = toSafeNonNegativeInt(
    usageObj.reasoning_output_tokens ?? usageObj.output_tokens_details?.reasoning_tokens
  );

  // OpenAI/Codex 的 input_tokens 常包含 cached_input_tokens，避免重复计入总 Token
  const nonCachedInput = rawInput >= cachedInput ? rawInput - cachedInput : rawInput;
  const effectiveOutput = outputTokens > 0 ? outputTokens : reasoningTokens;

  if (nonCachedInput + cachedInput + effectiveOutput === 0) {
    return null;
  }

  return {
    inputTokens: nonCachedInput,
    outputTokens: effectiveOutput,
    cacheReadTokens: cachedInput,
    cacheCreationTokens: 0,
  };
}

export async function scanCodexCli(options = {}) {
  const result = createEmptyAdapterResult('codex-cli');
  const scanDirs = resolveCodexScanDirs(options);
  result.meta.scannedPaths = scanDirs;

  const seenPaths = new Set();
  const files = [];

  for (const dir of scanDirs) {
    const dirStat = await safeStat(dir);
    if (!dirStat || !dirStat.isDirectory()) continue;

    const { files: dirFiles } = await walkFiles(dir, {
      match: isCodexSessionFile,
      maxDepth: 6,
      maxFiles: 5000,
    });

    for (const filePath of dirFiles) {
      const key = path.resolve(filePath);
      if (!seenPaths.has(key)) {
        seenPaths.add(key);
        files.push(filePath);
      }
    }
  }

  if (files.length === 0) {
    return result;
  }

  const zstFiles = files.filter((f) => isZstdFile(f));

  result.detected = true;
  result.filesScanned = files.length;
  result.meta.zstArchiveCount = zstFiles.length;

  let zstParsedCount = 0;
  let zstSkippedCount = 0;
  let zstdUnsupported = false;

  for (const filePath of files) {
    const fileStat = await safeStat(filePath);
    const fallbackDate = fileStat ? fileStat.mtime : null;
    const compressed = isZstdFile(filePath);
    let sessionId = stripCodexExtension(filePath);
    let currentModel = 'codex';
    let currentProject = 'workspace';

    // 记录同一会话中累计 total_token_usage 上一次的值，防止累计帧重复叠加
    let prevTotal = null;

    const streamStats = await readAutoJsonlStream(filePath, (entry) => {
      if (entry.type === 'session_meta' && entry.payload) {
        if (entry.payload.id) sessionId = String(entry.payload.id);
        if (entry.payload.cwd) currentProject = extractProjectFromPath(entry.payload.cwd);
        if (entry.payload.model) currentModel = String(entry.payload.model);
        return;
      }

      if (entry.type === 'turn_context' && entry.payload) {
        if (entry.payload.cwd) currentProject = extractProjectFromPath(entry.payload.cwd);
        if (entry.payload.model) currentModel = String(entry.payload.model);
        return;
      }

      if (entry.cwd) currentProject = extractProjectFromPath(entry.cwd);
      if (entry.model) currentModel = String(entry.model);

      let usage = null;
      const payload = entry.payload && typeof entry.payload === 'object' ? entry.payload : null;

      if (entry.type === 'event_msg' && payload?.type === 'token_count') {
        const info = payload.info || payload;
        if (info?.last_token_usage) {
          usage = parseUsageFields(info.last_token_usage);
        } else if (info?.total_token_usage) {
          const total = parseUsageFields(info.total_token_usage);
          if (total) {
            if (prevTotal) {
              const delta = {
                inputTokens: Math.max(0, total.inputTokens - prevTotal.inputTokens),
                outputTokens: Math.max(0, total.outputTokens - prevTotal.outputTokens),
                cacheReadTokens: Math.max(0, total.cacheReadTokens - prevTotal.cacheReadTokens),
                cacheCreationTokens: 0,
              };
              if (delta.inputTokens + delta.outputTokens + delta.cacheReadTokens > 0) {
                usage = delta;
              }
            } else {
              usage = total;
            }
            prevTotal = total;
          }
        } else {
          usage = parseUsageFields(info);
        }
      } else if (entry.token_count && typeof entry.token_count === 'object') {
        usage = parseUsageFields(entry.token_count);
      } else if (entry.usage && typeof entry.usage === 'object') {
        usage = parseUsageFields(entry.usage);
      } else if (payload?.usage && typeof payload.usage === 'object') {
        usage = parseUsageFields(payload.usage);
      }

      if (!usage) return;

      const timestamp = toValidIsoTimestamp(
        entry.timestamp || payload?.timestamp || entry.created_at,
        fallbackDate
      );
      if (!timestamp) return;

      result.events.push(
        createNormalizedEvent({
          tool: 'codex-cli',
          sessionId: entry.session_id || sessionId,
          timestamp,
          model: entry.model || payload?.model || currentModel,
          project: currentProject,
          ...usage,
          estimated: false,
          turns: 1,
        })
      );
    });

    if (compressed) {
      if (streamStats.zstdUnsupported) {
        zstdUnsupported = true;
        zstSkippedCount += 1;
      } else if (streamStats.unreadable) {
        zstSkippedCount += 1;
      } else {
        zstParsedCount += 1;
      }
    }

    result.corruptedLines += streamStats.corruptedLines;
  }

  result.meta.zstParsedCount = zstParsedCount;
  result.meta.zstSkippedCount = zstSkippedCount;

  if (zstSkippedCount > 0) {
    result.notices.push({
      code: 'CODEX_ZST_ARCHIVE',
      tool: 'codex-cli',
      count: zstSkippedCount,
      messageZh: zstdUnsupported
        ? `检测到 Codex CLI 存在 ${zstSkippedCount} 个 .jsonl.zst 压缩归档会话，当前 Node ${process.version} 不支持内置 Zstd（升级至 Node >= 22.15 即可自动解析，其余明文会话不受影响）`
        : `检测到 Codex CLI 存在 ${zstSkippedCount} 个未能解压的 .jsonl.zst 压缩归档会话（已安全跳过，其余会话统计不受影响）`,
      messageEn: zstdUnsupported
        ? `Detected ${zstSkippedCount} compressed Codex CLI (.jsonl.zst) archive(s), but Node ${process.version} lacks built-in Zstd support (upgrade to Node >= 22.15 to parse automatically).`
        : `Detected ${zstSkippedCount} unreadable Codex CLI (.jsonl.zst) compressed archive(s) — skipped safely without blocking the report.`,
    });
  }

  return result;
}
