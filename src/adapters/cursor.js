/**
 * Cursor 日志适配器（纯文本零原生编译依赖）
 * 扫描路径：
 *   1. ~/.cursor/projects/[slug]/agent-transcripts/**\/*.jsonl（兼容平铺与嵌套 <id> 子目录）
 *   2. ~/.cursor/plans/*.plan.md
 * 严禁引入外部 C++ SQLite 包。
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

export function resolveCursorRootDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  return path.join(os.homedir(), '.cursor');
}

function getPathSegments(filePath) {
  return String(filePath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
}

function isAgentTranscript(fileName, fullPath) {
  if (!fileName.endsWith('.jsonl')) return false;
  const dirSegments = getPathSegments(path.dirname(fullPath));
  return dirSegments.includes('agent-transcripts');
}

function extractCursorFallbackProject(filePath) {
  const dirSegments = getPathSegments(path.dirname(filePath));
  const atIdx = dirSegments.lastIndexOf('agent-transcripts');
  if (atIdx >= 1) {
    return extractProjectFromPath(dirSegments[atIdx - 1]);
  }
  const parentDir = path.basename(path.dirname(path.dirname(filePath)));
  return extractProjectFromPath(parentDir);
}

export async function scanCursor(options = {}) {
  const result = createEmptyAdapterResult('cursor');
  const cursorRoot = resolveCursorRootDir(options);
  const projectsDir = path.join(cursorRoot, 'projects');
  const plansDir = path.join(cursorRoot, 'plans');
  result.meta.scannedPaths = [projectsDir, plansDir];

  const rootStat = await safeStat(cursorRoot);
  if (!rootStat || !rootStat.isDirectory()) {
    return result;
  }

  const { files: transcriptFiles } = await walkFiles(projectsDir, {
    match: isAgentTranscript,
    maxDepth: 6,
    maxFiles: 4000,
  });

  const { files: planFiles } = await walkFiles(plansDir, {
    match: (name) => name.endsWith('.plan.md') || name.endsWith('.md'),
    maxDepth: 2,
    maxFiles: 1000,
  });

  if (transcriptFiles.length === 0 && planFiles.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = transcriptFiles.length + planFiles.length;
  result.meta.transcriptFiles = transcriptFiles.length;
  result.meta.planFiles = planFiles.length;

  for (const filePath of transcriptFiles) {
    const fileStat = await safeStat(filePath);
    const fallbackDate = fileStat ? fileStat.mtime : null;
    const fallbackProject = extractCursorFallbackProject(filePath);
    const sessionId = path.basename(filePath, '.jsonl');

    const streamStats = await readJsonlStream(filePath, (entry) => {
      const timestamp = toValidIsoTimestamp(
        entry.timestamp || entry.createdAt || entry.time,
        fallbackDate
      );
      if (!timestamp) return;

      const model = entry.model || entry.message?.model || 'cursor-agent';
      const usage = entry.usage || entry.message?.usage;

      if (usage && typeof usage === 'object') {
        const inputTokens = toSafeNonNegativeInt(usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens);
        const outputTokens = toSafeNonNegativeInt(usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens);
        const cacheReadTokens = toSafeNonNegativeInt(usage.cache_read_input_tokens ?? usage.cached_tokens);
        const cacheCreationTokens = toSafeNonNegativeInt(usage.cache_creation_input_tokens);

        if (inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens > 0) {
          result.events.push(
            createNormalizedEvent({
              tool: 'cursor',
              sessionId: entry.sessionId || sessionId,
              timestamp,
              model,
              project: entry.cwd ? extractProjectFromPath(entry.cwd) : fallbackProject,
              inputTokens,
              outputTokens,
              cacheReadTokens,
              cacheCreationTokens,
              estimated: false,
              turns: 1,
            })
          );
          return;
        }
      }

      const text = extractTextContent(entry.message?.content ?? entry.content ?? entry.text);
      if (!text) return;

      const est = estimateTokensFromText(text);
      const role = String(entry.role || entry.message?.role || entry.type || '').toLowerCase();
      const isAssistant = role === 'assistant' || role === 'model';

      result.events.push(
        createNormalizedEvent({
          tool: 'cursor',
          sessionId: entry.sessionId || sessionId,
          timestamp,
          model,
          project: entry.cwd ? extractProjectFromPath(entry.cwd) : fallbackProject,
          inputTokens: isAssistant ? 0 : est,
          outputTokens: isAssistant ? est : 0,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          estimated: true,
          turns: 1,
        })
      );
    });

    result.corruptedLines += streamStats.corruptedLines;
  }

  for (const planPath of planFiles) {
    const stat = await safeStat(planPath);
    if (!stat) continue;
    const text = await safeReadText(planPath, 1024 * 1024);
    if (!text) continue;
    const timestamp = toValidIsoTimestamp(stat.mtime);
    if (!timestamp) continue;

    const est = estimateTokensFromText(text);
    const planSlug = path.basename(planPath, path.extname(planPath)).replace(/\.plan$/i, '');

    result.events.push(
      createNormalizedEvent({
        tool: 'cursor',
        sessionId: `plan:${planSlug}`,
        timestamp,
        model: 'cursor-plan',
        project: planSlug || 'cursor-plan',
        inputTokens: Math.round(est * 0.4),
        outputTokens: Math.round(est * 0.6),
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        estimated: true,
        turns: 1,
      })
    );
  }

  return result;
}
