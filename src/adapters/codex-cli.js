/**
 * Codex CLI 日志适配器
 * 扫描路径：~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl（兼容 CODEX_HOME 环境变量）
 * 特性：流式容错忽略损坏行；检测 .jsonl.zst 压缩归档会话并在页面温和提示数量，绝不崩溃。
 */

import os from 'node:os';
import path from 'node:path';
import { createNormalizedEvent, toSafeNonNegativeInt } from '../core/schema.js';
import {
  createEmptyAdapterResult,
  extractProjectFromPath,
  readJsonlStream,
  safeStat,
  toValidIsoTimestamp,
  walkFiles,
} from './base.js';

export function resolveCodexSessionsDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
  return path.join(codexHome, 'sessions');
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
  const sessionsDir = resolveCodexSessionsDir(options);
  const dirStat = await safeStat(sessionsDir);

  if (!dirStat || !dirStat.isDirectory()) {
    return result;
  }

  const { files } = await walkFiles(sessionsDir, {
    match: (name) => name.endsWith('.jsonl') || name.endsWith('.jsonl.zst'),
    maxDepth: 6,
    maxFiles: 5000,
  });

  const jsonlFiles = files.filter((f) => f.endsWith('.jsonl'));
  const zstFiles = files.filter((f) => f.endsWith('.jsonl.zst'));

  if (jsonlFiles.length === 0 && zstFiles.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = jsonlFiles.length;
  result.meta.zstArchiveCount = zstFiles.length;

  if (zstFiles.length > 0) {
    result.notices.push({
      code: 'CODEX_ZST_ARCHIVE',
      tool: 'codex-cli',
      count: zstFiles.length,
      messageZh: `检测到 Codex CLI 存在 ${zstFiles.length} 个 .jsonl.zst 压缩归档会话（已跳过解压，其余明文会话统计不受影响）`,
      messageEn: `Detected ${zstFiles.length} compressed Codex CLI (.jsonl.zst) archived session(s) — skipped safely without blocking the report.`,
    });
  }

  for (const filePath of jsonlFiles) {
    const fileStat = await safeStat(filePath);
    const fallbackDate = fileStat ? fileStat.mtime : null;
    let sessionId = path.basename(filePath, '.jsonl');
    let currentModel = 'codex';
    let currentProject = 'workspace';

    // 记录同一会话中累计 total_token_usage 上一次的值，防止累计帧重复叠加
    let prevTotal = null;

    const streamStats = await readJsonlStream(filePath, (entry) => {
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

    result.corruptedLines += streamStats.corruptedLines;
  }

  return result;
}
