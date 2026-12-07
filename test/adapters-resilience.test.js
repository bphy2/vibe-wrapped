import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scanCodexCli } from '../src/adapters/codex-cli.js';
import { scanCursor } from '../src/adapters/cursor.js';
import { scanDeepSeekHarness } from '../src/adapters/deepseek-harness.js';
import { scanGeminiCli } from '../src/adapters/gemini-cli.js';
import { scanGitFallback } from '../src/adapters/git-fallback.js';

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
