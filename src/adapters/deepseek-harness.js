/**
 * DeepSeek Harness 日志适配器
 * 严格限定仅只读扫描 ~/.dsh/sessions/ 与 ~/.dsh/profiles/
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
  readJsonlStream,
  safeReadText,
  safeStat,
  toValidIsoTimestamp,
  walkFiles,
} from './base.js';

export function resolveDshRootDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  return path.join(os.homedir(), '.dsh');
}

function parseDshUsage(entry) {
  const usage = entry?.usage || entry?.message?.usage || entry?.tokens;
  if (!usage || typeof usage !== 'object') return null;

  const inputTokens = toSafeNonNegativeInt(usage.prompt_tokens ?? usage.input_tokens ?? usage.input);
  const outputTokens = toSafeNonNegativeInt(
    usage.completion_tokens ?? usage.output_tokens ?? usage.output
  );
  const cacheReadTokens = toSafeNonNegativeInt(
    usage.prompt_cache_hit_tokens ?? usage.cache_read_input_tokens ?? usage.cached
  );

  if (inputTokens + outputTokens + cacheReadTokens === 0) return null;
  const nonCachedInput = inputTokens >= cacheReadTokens ? inputTokens - cacheReadTokens : inputTokens;

  return {
    inputTokens: nonCachedInput,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens: 0,
    estimated: false,
  };
}

export async function scanDeepSeekHarness(options = {}) {
  const result = createEmptyAdapterResult('deepseek-harness');
  const dshRoot = resolveDshRootDir(options);
  const rootStat = await safeStat(dshRoot);

  if (!rootStat || !rootStat.isDirectory()) {
    return result;
  }

  const sessionsDir = path.join(dshRoot, 'sessions');
  const profilesDir = path.join(dshRoot, 'profiles');

  const { files: sessionFiles } = await walkFiles(sessionsDir, {
    match: (name) => name.endsWith('.jsonl') || name.endsWith('.json'),
    maxDepth: 5,
    maxFiles: 3000,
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

  for (const filePath of sessionFiles) {
    const stat = await safeStat(filePath);
    const fallbackDate = stat ? stat.mtime : null;
    const baseSession = path.basename(filePath, path.extname(filePath));

    if (filePath.endsWith('.jsonl')) {
      const streamStats = await readJsonlStream(filePath, (entry) => {
        const ts = toValidIsoTimestamp(entry.timestamp || entry.createdAt || entry.time, fallbackDate);
        if (!ts) return;

        const usage = parseDshUsage(entry);
        const model = entry.model || entry.message?.model || 'deepseek-chat';
        const project = entry.cwd ? extractProjectFromPath(entry.cwd) : 'dsh-workspace';

        if (usage) {
          result.events.push(
            createNormalizedEvent({
              tool: 'deepseek-harness',
              sessionId: entry.sessionId || baseSession,
              timestamp: ts,
              model,
              project,
              ...usage,
              turns: 1,
            })
          );
          return;
        }

        const text = extractTextContent(entry.message?.content ?? entry.content ?? entry.text);
        if (!text) return;
        const est = estimateTokensFromText(text);
        const role = String(entry.role || entry.message?.role || '').toLowerCase();
        const isAssistant = role === 'assistant';

        result.events.push(
          createNormalizedEvent({
            tool: 'deepseek-harness',
            sessionId: entry.sessionId || baseSession,
            timestamp: ts,
            model,
            project,
            inputTokens: isAssistant ? 0 : est,
            outputTokens: isAssistant ? est : 0,
            estimated: true,
            turns: 1,
          })
        );
      });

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
    const defaultTs = data?.timestamp || data?.createdAt || data?.updatedAt;

    for (const msg of messages) {
      const ts = toValidIsoTimestamp(msg?.timestamp || defaultTs, fallbackDate);
      if (!ts) continue;
      const usage = parseDshUsage(msg);
      if (usage) {
        result.events.push(
          createNormalizedEvent({
            tool: 'deepseek-harness',
            sessionId,
            timestamp: ts,
            model: msg.model || defaultModel,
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
            model: msg.model || defaultModel,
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

  return result;
}
