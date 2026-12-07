/**
 * Git 提交兜底适配器
 * 严格使用 execFileSync('git', [...]) 参数数组（严禁 shell 拼接防命令注入）
 * 统计指定年份的提交节律、增删代码行数与活跃高峰时段。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createNormalizedEvent, toSafeNonNegativeInt } from '../core/schema.js';
import { createEmptyAdapterResult, extractProjectFromPath, toValidIsoTimestamp } from './base.js';

const COMMIT_MARKER = '___VIBE_COMMIT___';

export function scanGitFallback(options = {}) {
  const result = createEmptyAdapterResult('git');
  const rawDir = options.gitDir;
  if (!rawDir || typeof rawDir !== 'string') {
    return result;
  }

  const targetDir = path.resolve(rawDir);
  result.meta.scannedPaths = [targetDir];
  if (!fs.existsSync(targetDir)) {
    result.notices.push({
      code: 'GIT_DIR_NOT_FOUND',
      tool: 'git',
      messageZh: '指定的 Git 目录不存在，已跳过 Git 统计。',
      messageEn: 'Specified Git directory does not exist; skipped Git fallback scan.',
    });
    return result;
  }

  const year = Number.isInteger(options.year) && options.year >= 2020 && options.year <= 2100
    ? options.year
    : 2026;

  let stdout = '';
  try {
    stdout = execFileSync(
      'git',
      [
        '-C',
        targetDir,
        'log',
        `--since=${year}-01-01T00:00:00`,
        `--until=${year}-12-31T23:59:59`,
        `--format=${COMMIT_MARKER}%H|%aI`,
        '--numstat',
      ],
      {
        encoding: 'utf8',
        timeout: 15000,
        maxBuffer: 16 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
  } catch {
    result.notices.push({
      code: 'GIT_UNAVAILABLE',
      tool: 'git',
      messageZh: '目标目录不是有效 Git 仓库或未安装 git 命令，已跳过 Git 统计。',
      messageEn: 'Target path is not a Git repository or git is unavailable; skipped Git fallback.',
    });
    return result;
  }

  const projectName = extractProjectFromPath(targetDir);
  const lines = stdout.split(/\r?\n/);

  let currentCommit = null;
  const commits = [];

  for (const line of lines) {
    if (line.startsWith(COMMIT_MARKER)) {
      if (currentCommit) commits.push(currentCommit);
      const rest = line.slice(COMMIT_MARKER.length);
      const [hash, isoDate] = rest.split('|');
      currentCommit = {
        hash: (hash || '').trim(),
        timestamp: toValidIsoTimestamp(isoDate),
        linesAdded: 0,
        linesDeleted: 0,
      };
      continue;
    }

    if (currentCommit && line.trim()) {
      const parts = line.split('\t');
      if (parts.length >= 2) {
        const added = Number.parseInt(parts[0], 10);
        const deleted = Number.parseInt(parts[1], 10);
        if (Number.isFinite(added) && added > 0) currentCommit.linesAdded += added;
        if (Number.isFinite(deleted) && deleted > 0) currentCommit.linesDeleted += deleted;
      }
    }
  }
  if (currentCommit) commits.push(currentCommit);

  if (commits.length === 0) {
    return result;
  }

  result.detected = true;
  result.filesScanned = commits.length;

  let totalAdded = 0;
  let totalDeleted = 0;

  for (const commit of commits) {
    if (!commit.timestamp) continue;
    totalAdded += commit.linesAdded;
    totalDeleted += commit.linesDeleted;

    // 按提交改动规模提供估算 Token 以便在纯 Git 兜底模式下热力图/节奏图正常着色
    const changedLines = commit.linesAdded + commit.linesDeleted;
    const estTokens = Math.max(120, Math.min(50000, changedLines * 18));

    result.events.push(
      createNormalizedEvent({
        tool: 'git',
        sessionId: `git:${commit.hash.slice(0, 12) || commit.timestamp}`,
        timestamp: commit.timestamp,
        model: 'git-commit',
        project: projectName,
        inputTokens: Math.round(estTokens * 0.35),
        outputTokens: Math.round(estTokens * 0.65),
        cacheReadTokens: 0,
        cacheCreationTokens: 0,
        estimated: true,
        turns: 1,
        linesAdded: toSafeNonNegativeInt(commit.linesAdded),
        linesDeleted: toSafeNonNegativeInt(commit.linesDeleted),
      })
    );
  }

  result.meta.commitCount = result.events.length;
  result.meta.linesAdded = totalAdded;
  result.meta.linesDeleted = totalDeleted;
  return result;
}
