import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import { isZstdSupported, readZstdJsonlStream } from '../src/adapters/base.js';
import { scanCodexCli } from '../src/adapters/codex-cli.js';
import { scanCursor } from '../src/adapters/cursor.js';
import { scanDeepSeekHarness } from '../src/adapters/deepseek-harness.js';
import { scanGeminiCli } from '../src/adapters/gemini-cli.js';
import { scanGitFallback } from '../src/adapters/git-fallback.js';
import { aggregateReport, getTimeOfDayMultiplier } from '../src/core/aggregator.js';
import { createNormalizedEvent, getModelPricing } from '../src/core/schema.js';

test('Codex CLI adapter skips corrupted lines, computes delta on cumulative totals, and reports .zst archive count', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-codex-'));
  try {
    const dayDir = path.join(tmpDir, '2026', '05', '12');
    await fsp.mkdir(dayDir, { recursive: true });

    const rolloutLines = [
      JSON.stringify({
        type: 'session_meta',
        timestamp: '2026-05-12T08:00:00.000Z',
        payload: { id: 'codex-sess-1', cwd: '/repo/cli-toolkit', model: 'gpt-5-codex' },
      }),
      '{ malformed jsonl line',
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-05-12T08:05:00.000Z',
        payload: {
          type: 'token_count',
          info: {
            last_token_usage: { input_tokens: 4000, cached_input_tokens: 2500, output_tokens: 600 },
          },
        },
      }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-05-12T08:10:00.000Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 5000, cached_input_tokens: 3000, output_tokens: 900 },
          },
        },
      }),
      JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-05-12T08:12:00.000Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: { input_tokens: 6200, cached_input_tokens: 3400, output_tokens: 1300 },
          },
        },
      }),
    ];

    await fsp.writeFile(path.join(dayDir, 'rollout-1.jsonl'), `${rolloutLines.join('\n')}\n`, 'utf8');
    await fsp.writeFile(path.join(dayDir, 'rollout-archived-1.jsonl.zst'), 'binary-placeholder', 'utf8');
    await fsp.writeFile(path.join(dayDir, 'rollout-archived-2.jsonl.zst'), 'binary-placeholder', 'utf8');

    const res = await scanCodexCli({ baseDir: tmpDir });
    assert.equal(res.detected, true);
    assert.equal(res.corruptedLines, 1);
    assert.equal(res.meta.zstArchiveCount, 2);
    assert.equal(res.notices.length, 1);
    assert.equal(res.notices[0].code, 'CODEX_ZST_ARCHIVE');
    assert.equal(res.events.length, 3);
    assert.equal(res.events[0].inputTokens, 1500);
    assert.equal(res.events[0].cacheReadTokens, 2500);
    assert.equal(res.events[2].outputTokens, 400, 'Should compute delta (1300 - 900) for cumulative total_token_usage');
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Gemini CLI, Cursor, and DeepSeek Harness adapters parse exact & estimated sessions cleanly', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-multi-'));
  try {
    // 1. Gemini CLI: single JSON with missing usage -> estimated: true + JSONL with exact usageMetadata
    const gemChats = path.join(tmpRoot, 'gem', 'projhash1234', 'chats');
    await fsp.mkdir(gemChats, { recursive: true });
    await fsp.writeFile(
      path.join(gemChats, 'session-1.json'),
      JSON.stringify({
        sessionId: 'gem-s1',
        startTime: '2026-04-03T11:00:00.000Z',
        messages: [
          { role: 'user', content: 'Help me refactor this TypeScript parser module cleanly.' },
          { role: 'model', content: 'Here is a cleaner modular parser implementation.' },
        ],
      }),
      'utf8'
    );
    await fsp.writeFile(
      path.join(gemChats, 'session-2.jsonl'),
      `${JSON.stringify({
        timestamp: '2026-04-04T12:00:00.000Z',
        model: 'gemini-2.5-pro',
        usageMetadata: { promptTokenCount: 2000, candidatesTokenCount: 500, cachedContentTokenCount: 800 },
      })}\n`,
      'utf8'
    );

    const gemRes = await scanGeminiCli({ baseDir: path.join(tmpRoot, 'gem') });
    assert.equal(gemRes.detected, true);
    assert.equal(gemRes.events.length, 3);
    assert.equal(gemRes.events.filter((e) => e.estimated).length, 2);
    assert.equal(gemRes.events.filter((e) => !e.estimated).length, 1);

    // 2. Cursor: agent-transcripts + plans (zero native sqlite)
    const curTranscript = path.join(tmpRoot, 'cursor', 'projects', 'demo-app', 'agent-transcripts');
    const curPlans = path.join(tmpRoot, 'cursor', 'plans');
    await fsp.mkdir(curTranscript, { recursive: true });
    await fsp.mkdir(curPlans, { recursive: true });
    await fsp.writeFile(
      path.join(curTranscript, 't1.jsonl'),
      `${JSON.stringify({ timestamp: '2026-08-15T20:00:00.000Z', role: 'assistant', content: 'Refactored layout successfully.' })}\n`,
      'utf8'
    );
    await fsp.writeFile(path.join(curPlans, 'roadmap.plan.md'), '# Plan\nBuild modular CLI without native addons.', 'utf8');

    const curRes = await scanCursor({ baseDir: path.join(tmpRoot, 'cursor') });
    assert.equal(curRes.detected, true);
    assert.equal(curRes.events.length, 2);

    // 3. DeepSeek Harness: sessions + profiles only
    const dshSessions = path.join(tmpRoot, 'dsh', 'sessions');
    const dshProfiles = path.join(tmpRoot, 'dsh', 'profiles');
    await fsp.mkdir(dshSessions, { recursive: true });
    await fsp.mkdir(dshProfiles, { recursive: true });
    await fsp.writeFile(
      path.join(dshProfiles, 'default.json'),
      JSON.stringify({ plugins: ['lint', 'test'], mcpServers: { docs: {}, git: {} } }),
      'utf8'
    );
    await fsp.writeFile(
      path.join(dshSessions, 's1.jsonl'),
      `${JSON.stringify({
        timestamp: '2026-09-01T10:00:00.000Z',
        model: 'deepseek-reasoner',
        usage: { prompt_tokens: 3000, completion_tokens: 700, prompt_cache_hit_tokens: 1800 },
      })}\n`,
      'utf8'
    );

    const dshRes = await scanDeepSeekHarness({ baseDir: path.join(tmpRoot, 'dsh') });
    assert.equal(dshRes.detected, true);
    assert.equal(dshRes.meta.profileCount, 1);
    assert.equal(dshRes.meta.pluginCount, 2);
    assert.equal(dshRes.meta.mcpCount, 2);
    assert.equal(dshRes.events.length, 1);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Git fallback adapter parses commits safely via execFileSync without shell injection', async () => {
  const tmpRepo = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-git-'));
  try {
    execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'dev@example.com'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Dev'], { cwd: tmpRepo, stdio: 'ignore' });
    await fsp.writeFile(path.join(tmpRepo, 'hello.js'), 'export const x = 1;\nexport const y = 2;\n', 'utf8');
    execFileSync('git', ['add', '.'], { cwd: tmpRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], {
      cwd: tmpRepo,
      stdio: 'ignore',
      env: {
        ...process.env,
        GIT_AUTHOR_DATE: '2026-06-01T02:15:00+08:00',
        GIT_COMMITTER_DATE: '2026-06-01T02:15:00+08:00',
      },
    });

    const res = scanGitFallback({ gitDir: tmpRepo, year: 2026 });
    assert.equal(res.detected, true);
    assert.equal(res.meta.commitCount, 1);
    assert.equal(res.meta.linesAdded, 2);
    assert.equal(res.events.length, 1);
    assert.equal(res.events[0].estimated, true);
  } finally {
    await fsp.rm(tmpRepo, { recursive: true, force: true });
  }
});

test('Multi-frame Zstd stream reader decompresses all concatenated frames and cross-frame split lines', async () => {
  assert.equal(isZstdSupported(), true, 'Test runtime should support built-in Node Zstd');
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-zstd-'));
  try {
    const line1 = `${JSON.stringify({ type: 'keep', n: 1 })}\n`;
    const line2Full = `${JSON.stringify({ type: 'keep', n: 2, note: 'split-across-frames' })}\n`;
    const splitAt = Math.floor(line2Full.length / 2);
    const noiseLine = `${JSON.stringify({ type: 'noise', payload: 'x'.repeat(4096) })}\n`;
    const line3 = `${JSON.stringify({ type: 'keep', n: 3 })}\n`;

    const multiFrameBuf = Buffer.concat([
      zlib.zstdCompressSync(Buffer.from(line1, 'utf8')),
      zlib.zstdCompressSync(Buffer.from(line2Full.slice(0, splitAt), 'utf8')),
      zlib.zstdCompressSync(Buffer.from(line2Full.slice(splitAt) + noiseLine, 'utf8')),
      zlib.zstdCompressSync(Buffer.from(line3, 'utf8')),
    ]);

    const zstdPath = path.join(tmpDir, 'multi-frame.jsonl.zstd');
    await fsp.writeFile(zstdPath, multiFrameBuf);

    const entries = [];
    const stats = await readZstdJsonlStream(
      zstdPath,
      (obj) => entries.push(obj),
      { lineFilter: (raw) => raw.includes('"keep"') }
    );

    assert.equal(stats.unreadable, false);
    assert.equal(stats.framesDecompressed, 4, 'All 4 concatenated Zstd frames must be decompressed');
    assert.equal(stats.skippedLines, 1, 'Noise line should be skipped before JSON.parse');
    assert.deepEqual(
      entries.map((e) => e.n),
      [1, 2, 3],
      'Should parse entries from frame 1, split frame 2+3, and frame 4'
    );
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('DeepSeek Harness adapter parses multi-frame .jsonl.zstd DSH v4 events and camelCase data.usage', async () => {
  assert.equal(isZstdSupported(), true);
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-dsh-v4-'));
  try {
    const sessDir = path.join(tmpRoot, 'sessions', '2026', '06');
    await fsp.mkdir(sessDir, { recursive: true });

    const frame1 = zlib.zstdCompressSync(
      Buffer.from(
        `${JSON.stringify({
          type: 'session',
          id: 'dsh-v4-sess-01',
          createdAt: '2026-06-20T09:00:00.000Z',
          cwd: '/workspace/vibe-engine',
        })}\n`,
        'utf8'
      )
    );

    const frame2 = zlib.zstdCompressSync(
      Buffer.from(
        `${JSON.stringify({
          type: 'request/header',
          time: '2026-06-20T09:01:00.000Z',
          data: { header: { config: { model: 'deepseek-reasoner' } } },
        })}\n`,
        'utf8'
      )
    );

    // 模拟超大 tool/result 噪声行 + 第 1 条计费行（disjoint totalTokens：inputTokens 不含 cacheReadTokens）
    const noiseToolResult = JSON.stringify({
      type: 'tool/result',
      time: '2026-06-20T09:01:30.000Z',
      data: { output: 'A'.repeat(200_000) },
    });
    const assistantMsg1 = JSON.stringify({
      type: 'assistant/message',
      time: '2026-06-20T09:02:00.000Z',
      data: {
        usage: {
          inputTokens: 1200,
          outputTokens: 450,
          cacheReadTokens: 8000,
          cacheWriteTokens: 300,
          totalTokens: 9950,
        },
      },
    });
    const frame3 = zlib.zstdCompressSync(
      Buffer.from(`${noiseToolResult}\n${assistantMsg1}\n`, 'utf8')
    );

    // 模拟 model/selection 切换模型 + 第 2 条计费行（included totalTokens：inputTokens 包含 cacheReadTokens）
    const modelSwitch = JSON.stringify({
      type: 'model/selection',
      time: '2026-06-20T09:04:00.000Z',
      data: { provider: 'deepseek-account', model: 'deepseek-v4-pro' },
    });
    const assistantMsg2 = JSON.stringify({
      type: 'assistant/message',
      time: '2026-06-20T09:05:00.000Z',
      data: {
        usage: {
          inputTokens: 5000,
          outputTokens: 500,
          cacheReadTokens: 3000,
          cacheWriteTokens: 0,
          totalTokens: 5500,
        },
      },
    });
    const frame4 = zlib.zstdCompressSync(
      Buffer.from(`${modelSwitch}\n${assistantMsg2}\n`, 'utf8')
    );

    const sessionZstd = path.join(sessDir, 'session-20260620.jsonl.zstd');
    await fsp.writeFile(sessionZstd, Buffer.concat([frame1, frame2, frame3, frame4]));

    const res = await scanDeepSeekHarness({ baseDir: tmpRoot });
    assert.equal(res.detected, true);
    assert.equal(res.filesScanned, 1);
    assert.equal(res.corruptedLines, 0);
    assert.equal(res.meta.zstdFiles, 1);
    assert.equal(res.meta.zstdParsedFiles, 1);
    assert.equal(res.events.length, 2, 'Should parse both assistant/message events across 4 Zstd frames');

    const [ev1, ev2] = res.events;
    assert.equal(ev1.sessionId, 'dsh-v4-sess-01');
    assert.equal(ev1.project, 'vibe-engine');
    assert.equal(ev1.model, 'deepseek-reasoner');
    assert.equal(ev1.inputTokens, 1200);
    assert.equal(ev1.outputTokens, 450);
    assert.equal(ev1.cacheReadTokens, 8000);
    assert.equal(ev1.cacheCreationTokens, 300);
    assert.equal(ev1.estimated, false);

    assert.equal(ev2.sessionId, 'dsh-v4-sess-01');
    assert.equal(ev2.model, 'deepseek-v4-pro');
    assert.equal(ev2.inputTokens, 2000, 'Should subtract cached tokens when inputTokens includes cacheReadTokens');
    assert.equal(ev2.cacheReadTokens, 3000);
    assert.equal(ev2.outputTokens, 500);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Cursor adapter matches nested agent-transcripts/<id>/*.jsonl and recovers project slug', async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-cursor-nested-'));
  try {
    const nestedDir = path.join(
      tmpRoot,
      'projects',
      'C--Users-dev-projects-nested-cursor-app',
      'agent-transcripts',
      '9f8e7d6c-session-id'
    );
    await fsp.mkdir(nestedDir, { recursive: true });
    await fsp.writeFile(
      path.join(nestedDir, 'transcript.jsonl'),
      `${JSON.stringify({
        timestamp: '2026-07-10T15:30:00.000Z',
        model: 'claude-4-sonnet',
        usage: { input_tokens: 900, output_tokens: 350, cache_read_input_tokens: 1200 },
      })}\n`,
      'utf8'
    );

    const res = await scanCursor({ baseDir: tmpRoot });
    assert.equal(res.detected, true);
    assert.equal(res.filesScanned, 1);
    assert.equal(res.events.length, 1);
    assert.equal(res.events[0].project, 'nested-cursor-app');
    assert.equal(res.events[0].inputTokens, 900);
    assert.equal(res.events[0].outputTokens, 350);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Codex CLI adapter scans archived_sessions and parses multi-frame .jsonl.zst archives', async () => {
  assert.equal(isZstdSupported(), true);
  const tmpCodexHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-codex-arch-'));
  try {
    const activeDir = path.join(tmpCodexHome, 'sessions', '2026', '05', '01');
    const archivedDir = path.join(tmpCodexHome, 'archived_sessions', '2026', '04', '10');
    await fsp.mkdir(activeDir, { recursive: true });
    await fsp.mkdir(archivedDir, { recursive: true });

    await fsp.writeFile(
      path.join(activeDir, 'rollout-active.jsonl'),
      `${JSON.stringify({
        type: 'session_meta',
        timestamp: '2026-05-01T10:00:00.000Z',
        payload: { id: 'codex-active-1', cwd: '/repo/active-app', model: 'gpt-5-codex' },
      })}\n${JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-05-01T10:05:00.000Z',
        payload: {
          type: 'token_count',
          info: { last_token_usage: { input_tokens: 1000, cached_input_tokens: 400, output_tokens: 200 } },
        },
      })}\n`,
      'utf8'
    );

    const archFrame1 = zlib.zstdCompressSync(
      Buffer.from(
        `${JSON.stringify({
          type: 'session_meta',
          timestamp: '2026-04-10T18:00:00.000Z',
          payload: { id: 'codex-arch-1', cwd: '/repo/archived-service', model: 'gpt-5-codex' },
        })}\n`,
        'utf8'
      )
    );
    const archFrame2 = zlib.zstdCompressSync(
      Buffer.from(
        `${JSON.stringify({
          type: 'event_msg',
          timestamp: '2026-04-10T18:05:00.000Z',
          payload: {
            type: 'token_count',
            info: { last_token_usage: { input_tokens: 3000, cached_input_tokens: 2000, output_tokens: 500 } },
          },
        })}\n`,
        'utf8'
      )
    );
    await fsp.writeFile(
      path.join(archivedDir, 'rollout-archived.jsonl.zst'),
      Buffer.concat([archFrame1, archFrame2])
    );

    const res = await scanCodexCli({ codexHome: tmpCodexHome });
    assert.equal(res.detected, true);
    assert.equal(res.filesScanned, 2);
    assert.equal(res.meta.zstArchiveCount, 1);
    assert.equal(res.meta.zstParsedCount, 1);
    assert.equal(res.meta.zstSkippedCount, 0);
    assert.equal(res.notices.length, 0, 'Successfully parsed .zst archives should not emit skip warnings');
    assert.equal(res.events.length, 2);

    const archEv = res.events.find((e) => e.sessionId === 'codex-arch-1');
    assert.ok(archEv, 'Should include event from archived_sessions/*.jsonl.zst');
    assert.equal(archEv.project, 'archived-service');
    assert.equal(archEv.inputTokens, 1000);
    assert.equal(archEv.cacheReadTokens, 2000);
    assert.equal(archEv.outputTokens, 500);
  } finally {
    await fsp.rm(tmpCodexHome, { recursive: true, force: true });
  }
});

test('getModelPricing resolves Dec 2026 pricing rules from newest/specific to legacy fallbacks', () => {
  // OpenAI GPT-6 / 5 / Legacy
  assert.deepEqual(
    { input: getModelPricing('gpt-6.1-astra').input, output: getModelPricing('gpt-6.1-astra').output, cacheRead: getModelPricing('gpt-6.1-astra').cacheRead },
    { input: 8, output: 40, cacheRead: 0.4 }
  );
  assert.equal(getModelPricing('gpt-6-sol').input, 2);
  assert.equal(getModelPricing('gpt-6-terra').input, 1);
  assert.equal(getModelPricing('gpt-6-luna').input, 0.1);
  assert.equal(getModelPricing('gpt-5.6').input, 5);
  assert.equal(getModelPricing('gpt-5.4').input, 1.85);
  assert.equal(getModelPricing('gpt-5-codex').input, 1.25);
  assert.equal(getModelPricing('gpt-4o').input, 2.5);
  assert.equal(getModelPricing('o3-mini').input, 1.1);

  // Anthropic Fable / Claude 5.x / Legacy 4.5
  assert.equal(getModelPricing('claude-fable-5.1').input, 10);
  assert.equal(getModelPricing('claude-fable-5.2').input, 8);
  assert.equal(getModelPricing('claude-opus-5.5').input, 4);
  assert.equal(getModelPricing('claude-sonnet-5.5').input, 2);
  assert.equal(getModelPricing('claude-haiku-5').input, 0.1);
  assert.equal(getModelPricing('claude-sonnet-4-5').input, 3, 'Legacy Claude 4.5 must still match Claude 3/4 rule');
  assert.equal(getModelPricing('claude-opus-4-1').input, 15);

  // Google Gemini 4 / 3.8 / Legacy
  assert.equal(getModelPricing('gemini-4-carbon').input, 4);
  assert.equal(getModelPricing('gemini-4-neon').input, 3);
  assert.equal(getModelPricing('gemini-3.8-flash-lite').input, 0.25);
  assert.equal(getModelPricing('gemini-3.8-flash').input, 1.0);
  assert.equal(getModelPricing('gemini-hydrogen').input, 1.0);
  assert.equal(getModelPricing('gemini-2.5-pro').input, 1.25);
  assert.equal(getModelPricing('gemini-2.5-flash').input, 0.15);

  // DeepSeek V4 with offPeakMultiplier & Legacy fallback
  const v4Pro = getModelPricing('deepseek-v4-pro');
  assert.equal(v4Pro.input, 1.32);
  assert.equal(v4Pro.output, 3.96);
  assert.equal(v4Pro.cacheRead, 0.044);
  assert.equal(v4Pro.offPeakMultiplier, 0.5);

  const flash = getModelPricing('deepseek-flash');
  assert.equal(flash.input, 0.30);
  assert.equal(flash.output, 1.20);
  assert.equal(flash.cacheRead, 0.006);
  assert.equal(flash.offPeakMultiplier, 0.5);

  const generic = getModelPricing('deepseek-chat');
  assert.equal(generic.input, 0.27);
  assert.equal(generic.offPeakMultiplier, undefined);
});

test('aggregator applies 0.5x off-peak/weekend UTC discount for DeepSeek V4 models accurately', () => {
  const flash = getModelPricing('deepseek-flash');
  // 2026-12-07 是周一：UTC 02:30 (高峰 01-04) & UTC 08:15 (高峰 06-10) -> 1.0x
  assert.equal(getTimeOfDayMultiplier('2026-12-07T02:30:00Z', flash), 1);
  assert.equal(getTimeOfDayMultiplier('2026-12-07T08:15:00Z', flash), 1);
  // 2026-12-07 周一午间休市 UTC 04:30 & 晚间 UTC 14:00 -> 0.5x
  assert.equal(getTimeOfDayMultiplier('2026-12-07T04:30:00Z', flash), 0.5);
  assert.equal(getTimeOfDayMultiplier('2026-12-07T14:00:00Z', flash), 0.5);
  // 2026-12-06 是周日：即使在 UTC 02:30 也全天 0.5x
  assert.equal(getTimeOfDayMultiplier('2026-12-06T02:30:00Z', flash), 0.5);
  // 非峰谷模型始终 1.0x
  assert.equal(getTimeOfDayMultiplier('2026-12-06T02:30:00Z', getModelPricing('gpt-5-codex')), 1);

  // 端到端聚合验证：1M input + 1M output + 10M cacheRead
  // 高峰：0.30 + 1.20 + 0.06 = $1.56；闲时：半价 $0.78；合计 $2.34
  const events = [
    createNormalizedEvent({
      tool: 'deepseek-harness',
      sessionId: 's-peak',
      timestamp: '2026-12-07T02:30:00.000Z',
      model: 'deepseek-flash',
      project: 'demo',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheReadTokens: 10_000_000,
    }),
    createNormalizedEvent({
      tool: 'deepseek-harness',
      sessionId: 's-offpeak',
      timestamp: '2026-12-06T02:30:00.000Z',
      model: 'deepseek-flash',
      project: 'demo',
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheReadTokens: 10_000_000,
    }),
  ];

  const report = aggregateReport({ year: 2026, events, timezoneOffsetMinutes: 480 });
  assert.equal(report.summary.estimatedCostUsd, 2.34);
  // 缓存省下：10M * (0.30 - 0.006) = $2.94（高峰）+ $1.47（闲时）= $4.41
  assert.equal(report.summary.estimatedSavedUsd, 4.41);
});
