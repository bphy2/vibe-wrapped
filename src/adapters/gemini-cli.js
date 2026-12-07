/**
 * Gemini CLI 日志适配器
 * 扫描路径：~/.gemini/tmp/<project-hash>/chats/*.{json,jsonl}（兼容 GEMINI_CLI_HOME 环境变量）
 * 严格限定只扫描 tmp 子目录下的 chats 目录；兼容单文件 JSON 与追加式 JSONL，
 * 若缺少精确 Token 字段则按字符降级估算并显式标记 estimated: true。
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

export function resolveGeminiTmpDir(options = {}) {
  if (options.baseDir) return options.baseDir;
  const geminiHome = process.env.GEMINI_CLI_HOME || path.join(os.homedir(), '.gemini');
  return path.join(geminiHome, 'tmp');
}

function isGeminiChatFile(fileName, fullPath) {
  if (!fileName.endsWith('.json') && !fileName.endsWith('.jsonl')) return false;
  const parentDir = path.basename(path.dirname(fullPath));
  return parentDir === 'chats';
}

function parseGeminiUsage(record) {
  const meta = record?.usageMetadata || record?.usage_metadata;
  if (meta && typeof meta === 'object') {
    const prompt = toSafeNonNegativeInt(meta.promptTokenCount ?? meta.prompt_token_count);
    const cached = toSafeNonNegativeInt(
      meta.cachedContentTokenCount ?? meta.cached_content_token_count
    );
    const output = toSafeNonNegativeInt(
      (meta.candidatesTokenCount ?? meta.candidates_token_count ?? 0) +
        (meta.thoughtsTokenCount ?? meta.thoughts_token_count ?? 0)
    );
    const input = prompt >= cached ? prompt - cached : prompt;
    if (input + output + cached > 0) {
      return {
        inputTokens: input,
        outputTokens: output,
        cacheReadTokens: cached,
        cacheCreationTokens: 0,
        estimated: false,
      };
    }
  }

  const tokens = record?.tokens || record?.usage;
  if (tokens && typeof tokens === 'object') {
    const input = toSafeNonNegativeInt(tokens.input ?? tokens.input_tokens ?? tokens.prompt);
    const cached = toSafeNonNegativeInt(tokens.cached ?? tokens.cache_read_input_tokens);
    const output = toSafeNonNegativeInt(
      (tokens.output ?? tokens.output_tokens ?? 0) + (tokens.thoughts ?? 0)
    );
    if (input + output + cached > 0) {
      return {
        inputTokens: input >= cached && tokens.input !== undefined ? input : input,
        outputTokens: output,
        cacheReadTokens: cached,
        cacheCreationTokens: 0,
        estimated: false,
      };
    }
  }

  return null;
}

function buildMessageEvent(msg, ctx) {
  if (!msg || typeof msg !== 'object') return null;

  const timestamp = toValidIsoTimestamp(
    msg.timestamp || msg.createdAt || msg.time || ctx.defaultTimestamp,
    ctx.fallbackDate
  );
  if (!timestamp) return null;

  const model = msg.model || msg.modelName || ctx.defaultModel || 'gemini';
  const exactUsage = parseGeminiUsage(msg);

  if (exactUsage) {
    return createNormalizedEvent({
      tool: 'gemini-cli',
      sessionId: ctx.sessionId,
      timestamp,
      model,
      project: ctx.project,
      ...exactUsage,
      turns: 1,
    });
  }

  // 仅当存在文本内容时降级估算
  const text = extractTextContent(msg.content ?? msg.parts ?? msg.text ?? msg.message);
  if (!text) return null;

  const est = estimateTokensFromText(text);
  const role = String(msg.type || msg.role || '').toLowerCase();
  const isModelReply = role === 'gemini' || role === 'model' || role === 'assistant';

  return createNormalizedEvent({
    tool: 'gemini-cli',
    sessionId: ctx.sessionId,
    timestamp,
    model,
    project: ctx.project,
    inputTokens: isModelReply ? 0 : est,
    outputTokens: isModelReply ? est : 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
    estimated: true,
    turns: 1,
  });
}

export async function scanGeminiCli(options = {}) {
  const result = createEmptyAdapterResult('gemini-cli');
  const tmpDir = resolveGeminiTmpDir(options);
  result.meta.scannedPaths = [tmpDir];

  const dirStat = await safeStat(tmpDir);

  if (!dirStat || !dirStat.isDirectory()) {
    return result;
  }

  const { files } = await walkFiles(tmpDir, {
    match: isGeminiChatFile,
    maxDepth: 4,
    maxFiles: 4000,
  });

  if (files.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = files.length;

  for (const filePath of files) {
    const fileStat = await safeStat(filePath);
    const fallbackDate = fileStat ? fileStat.mtime : null;
    const projectHashDir = path.basename(path.dirname(path.dirname(filePath)));
    const fallbackProject = projectHashDir ? `gemini-${projectHashDir.slice(0, 8)}` : 'gemini-workspace';
    const baseSession = path.basename(filePath, path.extname(filePath));

    if (filePath.endsWith('.jsonl')) {
      const streamStats = await readJsonlStream(filePath, (entry) => {
        const project = entry.projectRoot
          ? extractProjectFromPath(entry.projectRoot)
          : fallbackProject;
        const ev = buildMessageEvent(entry, {
          sessionId: entry.sessionId || baseSession,
          project,
          defaultModel: entry.model || 'gemini',
          defaultTimestamp: entry.timestamp,
          fallbackDate,
        });
        if (ev) result.events.push(ev);
      });
      result.corruptedLines += streamStats.corruptedLines;
      continue;
    }

    // 单文件 JSON
    const raw = await safeReadText(filePath);
    if (!raw) continue;

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      result.corruptedLines += 1;
      continue;
    }

    const sessionId = data?.sessionId || data?.id || baseSession;
    const project = data?.projectRoot || data?.cwd
      ? extractProjectFromPath(data.projectRoot || data.cwd)
      : fallbackProject;
    const defaultTimestamp = data?.startTime || data?.lastUpdated || data?.timestamp;
    const defaultModel = data?.model || 'gemini';

    const messages = Array.isArray(data)
      ? data
      : Array.isArray(data?.messages)
        ? data.messages
        : Array.isArray(data?.history)
          ? data.history
          : [];

    for (const msg of messages) {
      const ev = buildMessageEvent(msg, {
        sessionId,
        project,
        defaultModel,
        defaultTimestamp,
        fallbackDate,
      });
      if (ev) result.events.push(ev);
    }
  }

  return result;
}
