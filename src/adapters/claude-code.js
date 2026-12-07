/**
 * Claude Code 日志适配器
 * 扫描路径：~/.claude/projects/<project>/*.jsonl（兼容 CLAUDE_CONFIG_DIR 环境变量）
 * 防重复计数铁律：按 entry.requestId || entry.message?.id 使用 Map 去重，
 * 同一请求保留 output_tokens 最大或最后出现的记录，杜绝流式中间帧虚高。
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

export function resolveClaudeProjectsDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'projects');
}

/**
 * 修正 projects/[proj]/[sess]/subagents/*.jsonl 等深层路径缺少 entry.cwd 时的项目名回溯：
 * 优先取 projectsDir 下的第一段目录名作为 [proj]；兜底向上跳过 subagents 与 sessionId 目录。
 */
function extractClaudeFallbackProject(projectsDir, filePath) {
  const rel = path.relative(projectsDir, filePath).replace(/\\/g, '/');
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    const parts = rel.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return extractProjectFromPath(parts[0]);
    }
  }

  let dir = path.dirname(filePath);
  if (path.basename(dir).toLowerCase() === 'subagents') {
    dir = path.dirname(path.dirname(dir));
  }
  return extractProjectFromPath(path.basename(dir));
}

export async function scanClaudeCode(options = {}) {
  const result = createEmptyAdapterResult('claude-code');
  const projectsDir = resolveClaudeProjectsDir(options);
  result.meta.scannedPaths = [projectsDir];

  const dirStat = await safeStat(projectsDir);

  if (!dirStat || !dirStat.isDirectory()) {
    return result;
  }

  const { files } = await walkFiles(projectsDir, {
    match: (name) => name.endsWith('.jsonl'),
    maxDepth: 6,
    maxFiles: 4000,
  });

  if (files.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = files.length;

  // 全局去重 Map：key = requestId || message.id || fallbackKey
  const dedupMap = new Map();

  for (const filePath of files) {
    const fallbackProject = extractClaudeFallbackProject(projectsDir, filePath);
    const fallbackSession = path.basename(filePath, '.jsonl');
    const fileStat = await safeStat(filePath);
    const fallbackDate = fileStat ? fileStat.mtime : null;

    const streamStats = await readJsonlStream(filePath, (entry, lineNo) => {
      const msg = entry.message && typeof entry.message === 'object' ? entry.message : null;
      const usage = msg?.usage || entry.usage;
      if (!usage || typeof usage !== 'object') return;

      const inputTokens = toSafeNonNegativeInt(usage.input_tokens ?? usage.inputTokens);
      const outputTokens = toSafeNonNegativeInt(usage.output_tokens ?? usage.outputTokens);
      const cacheReadTokens = toSafeNonNegativeInt(
        usage.cache_read_input_tokens ?? usage.cacheReadInputTokens ?? usage.cache_read_tokens
      );
      const cacheCreationTokens = toSafeNonNegativeInt(
        usage.cache_creation_input_tokens ?? usage.cacheCreationInputTokens ?? usage.cache_creation_tokens
      );

      if (inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens === 0) {
        return;
      }

      const timestamp = toValidIsoTimestamp(
        entry.timestamp || msg?.timestamp || entry.createdAt,
        fallbackDate
      );
      if (!timestamp) return;

      const model = msg?.model || entry.model || 'unknown';
      const sessionId = entry.sessionId || entry.session_id || fallbackSession;
      const project = entry.cwd
        ? extractProjectFromPath(entry.cwd)
        : fallbackProject;

      const dedupId = entry.requestId || entry.request_id || msg?.id || null;
      const mapKey = dedupId ? `id:${dedupId}` : `line:${filePath}:${lineNo}`;

      const candidate = createNormalizedEvent({
        tool: 'claude-code',
        sessionId,
        requestId: dedupId || undefined,
        timestamp,
        model,
        project,
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheCreationTokens,
        estimated: false,
        turns: 1,
      });

      const existing = dedupMap.get(mapKey);
      if (!existing) {
        dedupMap.set(mapKey, candidate);
        return;
      }

      // 同一请求：保留 outputTokens 更大的记录；若 outputTokens 相同则保留后出现的记录
      if (candidate.outputTokens >= existing.outputTokens) {
        dedupMap.set(mapKey, candidate);
      }
    });

    result.corruptedLines += streamStats.corruptedLines;
  }

  result.events = Array.from(dedupMap.values());
  result.meta.deduplicatedCount = dedupMap.size;
  return result;
}
