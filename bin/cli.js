#!/usr/bin/env node
/**
 * VibeWrapped 2026 CLI 入口
 * 零外部运行依赖、100% 本地只读，3 秒内生成年度 AI 编程报告、SVG 徽章并打开本地可视化面板。
 */

import { fileURLToPath } from 'node:url';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { isZstdSupported, safeStat } from '../src/adapters/base.js';
import { scanClaudeCode } from '../src/adapters/claude-code.js';
import { scanCodexCli } from '../src/adapters/codex-cli.js';
import { scanCursor } from '../src/adapters/cursor.js';
import { scanDeepSeekHarness } from '../src/adapters/deepseek-harness.js';
import { scanGeminiCli } from '../src/adapters/gemini-cli.js';
import { scanGitFallback } from '../src/adapters/git-fallback.js';
import { aggregateReport } from '../src/core/aggregator.js';
import { runPrivacyAudit } from '../src/core/privacy-audit.js';
import { sanitizeDisplayPath } from '../src/core/redactor.js';
import { buildDemoReport } from '../src/demo/mock-report.js';
import { formatCompactNumber, generateGitHubSvg } from '../src/export/github-svg.js';
import { openInBrowser, startLocalServer } from '../src/server/local-server.js';

const VERSION = '1.1.0';

const TOOL_LABELS = {
  'claude-code': 'Claude Code',
  'codex-cli': 'Codex CLI',
  'gemini-cli': 'Gemini CLI',
  cursor: 'Cursor',
  'deepseek-harness': 'DeepSeek Harness',
  git: 'Git Fallback',
};

function printHelp() {
  console.log(`
VibeWrapped ${VERSION} — 100% Local-Only AI Coding Year-in-Review

Usage:
  npx @bphy2/vibe-wrapped [options]

Options:
  --year <YYYY>         Target report year (default: 2026)
  --demo                Launch with realistic deterministic demo data
  --doctor              Print per-tool scan paths, matched files, and parsed events
  --no-open             Start local server without automatically opening browser
  --git <dir>           Include Git commit rhythm & LOC stats from a local repo
  --export-svg <path>   Write 800x260 GitHub README SVG badge to file
  --export-only         Exit immediately after exporting SVG (skip web server)
  --theme <dark|light>  Theme for exported SVG badge (default: dark)
  --lang <zh|en>        Language for exported SVG badge (default: zh)
  --anonymize           Force anonymized project names (Project Alpha / Beta)
  --port <n>            Bind local HTTP server on 127.0.0.1:<n> (default: random)
  --json                Print aggregated report JSON to stdout and exit
  -v, --version         Print CLI version
  -h, --help            Show this help message
`.trim());
}

export function parseCliArgs(argv) {
  const opts = {
    year: 2026,
    demo: false,
    doctor: false,
    noOpen: false,
    gitDir: null,
    exportSvg: null,
    exportOnly: false,
    theme: 'dark',
    lang: 'zh',
    anonymize: false,
    port: 0,
    json: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '--demo') {
      opts.demo = true;
    } else if (arg === '--doctor') {
      opts.doctor = true;
    } else if (arg === '--no-open') {
      opts.noOpen = true;
    } else if (arg === '--export-only') {
      opts.exportOnly = true;
    } else if (arg === '--anonymize') {
      opts.anonymize = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--year' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 2020 && parsed <= 2100) {
        opts.year = parsed;
      }
      i += 1;
    } else if (arg === '--git' && argv[i + 1]) {
      opts.gitDir = argv[i + 1];
      i += 1;
    } else if (arg === '--export-svg' && argv[i + 1]) {
      opts.exportSvg = argv[i + 1];
      i += 1;
    } else if (arg === '--theme' && argv[i + 1]) {
      opts.theme = argv[i + 1] === 'light' ? 'light' : 'dark';
      i += 1;
    } else if (arg === '--lang' && argv[i + 1]) {
      opts.lang = argv[i + 1] === 'en' ? 'en' : 'zh';
      i += 1;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsedPort = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsedPort) && parsedPort >= 0 && parsedPort <= 65535) {
        opts.port = parsedPort;
      }
      i += 1;
    }
  }

  return opts;
}

async function runAllAdapters(options = {}) {
  const year = options.year || 2026;
  const fallback = (tool) => ({
    tool,
    detected: false,
    filesScanned: 0,
    corruptedLines: 0,
    events: [],
    notices: [],
    meta: { scannedPaths: [] },
  });

  const [claudeRes, codexRes, geminiRes, cursorRes, dshRes] = await Promise.all([
    scanClaudeCode().catch(() => fallback('claude-code')),
    scanCodexCli().catch(() => fallback('codex-cli')),
    scanGeminiCli().catch(() => fallback('gemini-cli')),
    scanCursor().catch(() => fallback('cursor')),
    scanDeepSeekHarness().catch(() => fallback('deepseek-harness')),
  ]);

  const results = [claudeRes, codexRes, geminiRes, cursorRes, dshRes];
  if (options.gitDir) {
    results.push(scanGitFallback({ gitDir: options.gitDir, year }));
  }
  return results;
}

export async function runDoctor(options = {}) {
  const startedAt = Date.now();
  const year = options.year || 2026;
  const results = await runAllAdapters(options);
  const zstdSupported = isZstdSupported();

  const adapters = [];
  for (const res of results) {
    const rawPaths = Array.isArray(res.meta?.scannedPaths) ? res.meta.scannedPaths : [];
    const probePaths = [];
    for (const p of rawPaths) {
      const st = await safeStat(p);
      probePaths.push({
        path: sanitizeDisplayPath(p),
        exists: Boolean(st && st.isDirectory()),
      });
    }

    const totalEvents = Array.isArray(res.events) ? res.events.length : 0;
    const yearEvents = Array.isArray(res.events)
      ? res.events.filter((ev) => {
          const dt = new Date(ev.timestamp);
          return !Number.isNaN(dt.getTime()) && dt.getFullYear() === year;
        }).length
      : 0;

    adapters.push({
      tool: res.tool,
      label: TOOL_LABELS[res.tool] || res.tool,
      detected: Boolean(res.detected),
      filesScanned: res.filesScanned || 0,
      eventsParsed: totalEvents,
      eventsInYear: yearEvents,
      corruptedLines: res.corruptedLines || 0,
      probePaths,
      zstdFiles: res.meta?.zstdFiles ?? res.meta?.zstArchiveCount ?? 0,
      zstdParsed: res.meta?.zstdParsedFiles ?? res.meta?.zstParsedCount ?? 0,
      notices: Array.isArray(res.notices) ? res.notices : [],
    });
  }

  return {
    version: VERSION,
    nodeVersion: process.version,
    zstdSupported,
    year,
    elapsedMs: Date.now() - startedAt,
    adapters,
  };
}

function printDoctorReport(diag) {
  console.log('');
  console.log(`  VibeWrapped ${diag.version} — Adapter Diagnostics (--doctor)`);
  console.log(`  ─────────────────────────────────────────────────────────────`);
  console.log(
    `  Runtime : Node ${diag.nodeVersion}  |  Built-in Zstd: ${
      diag.zstdSupported ? 'supported' : 'unsupported (upgrade to Node >= 22.15)'
    }`
  );
  console.log(`  Target  : Year ${diag.year}  |  Scan time: ${diag.elapsedMs}ms`);
  console.log('');

  let totalFiles = 0;
  let totalEvents = 0;
  let totalYearEvents = 0;

  for (const item of diag.adapters) {
    totalFiles += item.filesScanned;
    totalEvents += item.eventsParsed;
    totalYearEvents += item.eventsInYear;

    const statusTag = item.detected ? '[FOUND]   ' : '[MISSING] ';
    const zstdNote =
      item.zstdFiles > 0 ? `  |  zstd: ${item.zstdParsed}/${item.zstdFiles} parsed` : '';
    const corruptNote =
      item.corruptedLines > 0 ? `  |  skipped bad lines: ${item.corruptedLines}` : '';

    console.log(`  ${statusTag}${item.label} (${item.tool})`);
    if (item.probePaths.length === 0) {
      console.log('    Paths  : (none)');
    } else {
      for (const entry of item.probePaths) {
        const mark = entry.exists ? 'exists' : 'not found';
        console.log(`    Path   : ${entry.path} [${mark}]`);
      }
    }
    console.log(
      `    Stats  : files=${item.filesScanned}  |  events=${item.eventsParsed}  |  year(${diag.year})=${item.eventsInYear}${zstdNote}${corruptNote}`
    );
    for (const notice of item.notices) {
      console.log(`    Notice : ${notice.messageEn || notice.messageZh}`);
    }
    console.log('');
  }

  console.log(
    `  Summary : files=${totalFiles}  |  events=${totalEvents}  |  year(${diag.year})=${totalYearEvents}`
  );
  if (totalYearEvents === 0) {
    console.log(
      `  Tip     : No events matched year ${diag.year}. Try --year YYYY, --demo, or --git [repo-dir].`
    );
  }
  console.log('');
}

export async function collectLocalReport(options = {}) {
  const year = options.year || 2026;

  if (options.demo) {
    return buildDemoReport({ year });
  }

  const [results, privacyAudit] = await Promise.all([
    runAllAdapters(options),
    runPrivacyAudit().catch(() => undefined),
  ]);

  const allEvents = [];
  const notices = [];
  const adapterSummaries = [];

  for (const res of results) {
    adapterSummaries.push({
      tool: res.tool,
      detected: Boolean(res.detected),
      filesScanned: res.filesScanned || 0,
      corruptedLines: res.corruptedLines || 0,
    });
    if (Array.isArray(res.events)) {
      allEvents.push(...res.events);
    }
    if (Array.isArray(res.notices)) {
      notices.push(...res.notices);
    }
  }

  const aiEventsInYear = allEvents.filter((ev) => {
    const dt = new Date(ev.timestamp);
    return !Number.isNaN(dt.getTime()) && dt.getFullYear() === year;
  });

  if (aiEventsInYear.length === 0 && !options.gitDir) {
    notices.push({
      code: 'NO_LOCAL_LOGS',
      tool: 'system',
      messageZh: `未在常见本地路径扫描到 ${year} 年 AI 编程日志。你可以加 --doctor 诊断探测路径，加 --demo 预览演示，或加 --git [dir] 启用 Git 提交兜底统计。`,
      messageEn: `No local ${year} AI coding logs found in default directories. Try --doctor to inspect scan paths, --demo for a preview, or --git [repo] for Git fallback stats.`,
    });
  }

  return aggregateReport({
    year,
    events: allEvents,
    adapterSummaries,
    privacyAudit,
    notices,
    isDemo: false,
  });
}

async function main() {
  const startedAt = Date.now();
  const opts = parseCliArgs(process.argv.slice(2));

  if (opts.help) {
    printHelp();
    return;
  }

  if (opts.version) {
    console.log(VERSION);
    return;
  }

  if (opts.doctor) {
    const diag = await runDoctor(opts);
    if (opts.json) {
      process.stdout.write(`${JSON.stringify(diag, null, 2)}\n`);
    } else {
      printDoctorReport(diag);
    }
    return;
  }

  const report = await collectLocalReport(opts);

  if (opts.exportSvg) {
    const targetPath = path.resolve(opts.exportSvg);
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    const svgContent = generateGitHubSvg(report, {
      theme: opts.theme,
      lang: opts.lang,
      anonymize: opts.anonymize,
    });
    await fsp.writeFile(targetPath, svgContent, 'utf8');
    if (!opts.json) {
      console.log(`[VibeWrapped] Exported SVG badge -> ${targetPath}`);
    }
  }

  if (opts.json) {
    const output = opts.anonymize
      ? {
          ...report,
          projects: report.projects.map((p) => ({ ...p, name: p.anonymousName })),
        }
      : report;
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
    return;
  }

  if (opts.exportOnly) {
    return;
  }

  const instance = await startLocalServer(report, {
    port: opts.port,
    anonymize: opts.anonymize,
  });

  const elapsedMs = Date.now() - startedAt;
  const detectedCount = report.toolWall.filter((t) => t.detected).length;

  console.log('');
  console.log(`  VibeWrapped ${report.meta.year} ${report.meta.isDemo ? '(DEMO MODE)' : '(LOCAL READ-ONLY)'}`);
  console.log(`  ─────────────────────────────────────────────`);
  console.log(`  Tokens   : ${formatCompactNumber(report.summary.totalTokens)}  |  Sessions: ${report.summary.totalSessions}`);
  console.log(`  Persona  : ${report.persona.titleZh} / ${report.persona.titleEn}`);
  console.log(`  Audit    : Grade ${report.privacyAudit.grade} (${report.privacyAudit.score}/100)  |  Tools Detected: ${detectedCount}`);
  console.log(`  Ready in : ${elapsedMs}ms`);
  console.log(`  Local UI : ${instance.url}`);
  console.log(`  Press Ctrl+C to stop.`);
  console.log('');

  if (!opts.noOpen) {
    openInBrowser(instance.url);
  }

  const shutdown = async () => {
    await instance.close();
    process.exit(0);
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error('[VibeWrapped] Unexpected error:', err?.message || err);
    process.exit(1);
  });
}
