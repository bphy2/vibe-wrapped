import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scanClaudeCode } from '../src/adapters/claude-code.js';

test('Claude Code adapter deduplicates streaming frames by requestId and message.id', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-claude-'));
  try {
    const projectDir = path.join(tmpDir, 'C--Users-dev-projects-hyper-editor');
    await fsp.mkdir(projectDir, { recursive: true });

    const lines = [
      // 同一 requestId 的 3 个流式中间帧：最终应仅保留 output_tokens 最大的 820（若相同取最后出现）
      JSON.stringify({
        requestId: 'req_001',
        sessionId: 'sess_a',
        timestamp: '2026-06-15T14:20:01.000Z',
        cwd: '/workspace/hyper-editor',
        message: {
          id: 'msg_001',
          model: 'claude-sonnet-4-5',
          usage: {
            input_tokens: 1200,
            output_tokens: 120,
            cache_read_input_tokens: 8000,
            cache_creation_input_tokens: 400,
          },
        },
      }),
      JSON.stringify({
        requestId: 'req_001',
        sessionId: 'sess_a',
        timestamp: '2026-06-15T14:20:04.000Z',
        cwd: '/workspace/hyper-editor',
        message: {
          id: 'msg_001',
          model: 'claude-sonnet-4-5',
          usage: {
            input_tokens: 1200,
            output_tokens: 820,
            cache_read_input_tokens: 8000,
            cache_creation_input_tokens: 400,
          },
        },
      }),
      // 乱序较小帧不应覆盖更大的 820
      JSON.stringify({
        requestId: 'req_001',
        sessionId: 'sess_a',
        timestamp: '2026-06-15T14:20:02.000Z',
        cwd: '/workspace/hyper-editor',
        message: {
          id: 'msg_001',
          model: 'claude-sonnet-4-5',
          usage: {
            input_tokens: 1200,
            output_tokens: 300,
            cache_read_input_tokens: 8000,
            cache_creation_input_tokens: 400,
          },
        },
      }),
      // 仅按 message.id 去重（无 requestId）
      JSON.stringify({
        sessionId: 'sess_a',
        timestamp: '2026-06-15T14:25:00.000Z',
        message: {
          id: 'msg_only_002',
          model: 'claude-opus-4-1',
          usage: { input_tokens: 500, output_tokens: 100 },
        },
      }),
      JSON.stringify({
        sessionId: 'sess_a',
        timestamp: '2026-06-15T14:25:03.000Z',
        message: {
          id: 'msg_only_002',
          model: 'claude-opus-4-1',
          usage: { input_tokens: 500, output_tokens: 450 },
        },
      }),
      // 故意写入损坏的 JSONL 行，验证容错不崩溃
      '{ broken json line without closing brace',
      'not even json at all',
      // 无 usage 的非计费行应忽略
      JSON.stringify({ type: 'system', timestamp: '2026-06-15T14:26:00.000Z', content: 'ping' }),
    ];

    await fsp.writeFile(path.join(projectDir, 'sess_a.jsonl'), `${lines.join('\n')}\n`, 'utf8');

    const res = await scanClaudeCode({ baseDir: tmpDir });

    assert.equal(res.detected, true);
    assert.equal(res.filesScanned, 1);
    assert.equal(res.corruptedLines, 2);
    assert.equal(res.events.length, 2, 'Should deduplicate 5 streaming frames into 2 unique requests');

    const req1 = res.events.find((e) => e.requestId === 'req_001');
    assert.ok(req1);
    assert.equal(req1.outputTokens, 820);
    assert.equal(req1.inputTokens, 1200);
    assert.equal(req1.cacheReadTokens, 8000);
    assert.equal(req1.cacheCreationTokens, 400);
    assert.equal(req1.project, 'hyper-editor');

    const req2 = res.events.find((e) => e.requestId === 'msg_only_002');
    assert.ok(req2);
    assert.equal(req2.outputTokens, 450);
    assert.equal(req2.model, 'claude-opus-4-1');
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Claude Code adapter handles missing directory gracefully without throwing', async () => {
  const nonExistent = path.join(os.tmpdir(), `vw-does-not-exist-${Date.now()}`);
  const res = await scanClaudeCode({ baseDir: nonExistent });
  assert.equal(res.detected, false);
  assert.deepEqual(res.events, []);
});

test('Claude Code adapter recovers project name from subagents nested path when entry.cwd is missing', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-claude-sub-'));
  try {
    const subagentsDir = path.join(
      tmpDir,
      'C--Users-dev-projects-subagent-repo',
      'sess-uuid-42',
      'subagents'
    );
    await fsp.mkdir(subagentsDir, { recursive: true });

    const line = JSON.stringify({
      requestId: 'req_sub_001',
      sessionId: 'sess-uuid-42',
      timestamp: '2026-07-02T11:00:00.000Z',
      message: {
        id: 'msg_sub_001',
        model: 'claude-sonnet-4-5',
        usage: { input_tokens: 600, output_tokens: 220 },
      },
    });
    await fsp.writeFile(path.join(subagentsDir, 'agent-worker-1.jsonl'), `${line}\n`, 'utf8');

    const res = await scanClaudeCode({ baseDir: tmpDir });
    assert.equal(res.detected, true);
    assert.equal(res.events.length, 1);
    assert.equal(
      res.events[0].project,
      'subagent-repo',
      'Should skip subagents and sessionId directories to extract real project name'
    );
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});
