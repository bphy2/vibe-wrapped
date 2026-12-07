import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateReport, allocatePercentages, computeLongestStreak, toLocalDateParts } from '../src/core/aggregator.js';
import { PERSONA_CATALOG, evaluatePersona } from '../src/core/persona.js';
import { createNormalizedEvent } from '../src/core/schema.js';
import { generateGitHubSvg } from '../src/export/github-svg.js';

test('aggregator handles UTC+8 cross-midnight & cross-year timezone boundaries accurately', () => {
  // 2025-12-31T16:30:00Z 在 UTC+8 是 2026-01-01 00:30（跨年进入 2026 且属于凌晨 00-05 深夜）
  const localParts = toLocalDateParts('2025-12-31T16:30:00.000Z', 480);
  assert.equal(localParts.year, 2026);
  assert.equal(localParts.dateKey, '2026-01-01');
  assert.equal(localParts.hour, 0);
  assert.equal(localParts.timeText, '00:30');

  const events = [
    createNormalizedEvent({
      tool: 'claude-code',
      sessionId: 's1',
      timestamp: '2025-12-31T16:30:00.000Z', // UTC+8 => 2026-01-01 00:30
      model: 'claude-sonnet-4-5',
      project: 'alpha-repo',
      inputTokens: 1000,
      outputTokens: 500,
      cacheReadTokens: 8500,
    }),
    createNormalizedEvent({
      tool: 'claude-code',
      sessionId: 's2',
      timestamp: '2026-01-01T18:45:00.000Z', // UTC+8 => 2026-01-02 02:45
      model: 'claude-sonnet-4-5',
      project: 'alpha-repo',
      inputTokens: 2000,
      outputTokens: 1000,
      cacheReadTokens: 10000,
    }),
    createNormalizedEvent({
      tool: 'claude-code',
      sessionId: 's3',
      timestamp: '2025-12-31T15:59:00.000Z', // UTC+8 => 2025-12-31 23:59 (应被 2026 年报告排除)
      model: 'claude-sonnet-4-5',
      project: 'old-repo',
      inputTokens: 999999,
      outputTokens: 999999,
    }),
  ];

  const report = aggregateReport({ year: 2026, events, timezoneOffsetMinutes: 480 });

  assert.equal(report.summary.totalEvents, 2);
  assert.equal(report.summary.activeDays, 2);
  assert.equal(report.summary.longestStreakDays, 2);
  assert.equal(report.summary.lateNightShare, 1);
  assert.equal(report.summary.latestCodingTime, '02:45');
  assert.equal(report.summary.totalTokens, 23000);
  assert.equal(report.projects[0].name, 'alpha-repo');
  assert.equal(report.projects[0].anonymousName, 'Project Alpha');
});

test('computeLongestStreak accurately crosses month boundaries', () => {
  const days = ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02', '2026-02-10', '2026-02-11'];
  assert.equal(computeLongestStreak(days), 4);
});

test('allocatePercentages uses largest-remainder method so tool shares always sum to 100%', () => {
  // 48.0 / 26.6 / 14.9 / 10.5：普通四舍五入会变成 48+27+15+11=101，最大余数法严格等于 100
  const balanced = allocatePercentages([480, 266, 149, 105], 0);
  assert.deepEqual(balanced, [48, 27, 15, 10]);
  assert.equal(balanced.reduce((a, b) => a + b, 0), 100);

  // 三等分 1:1:1 => 34 + 33 + 33 = 100
  const thirds = allocatePercentages([1, 1, 1], 0);
  assert.deepEqual(thirds, [34, 33, 33]);
  assert.equal(thirds.reduce((a, b) => a + b, 0), 100);

  // 一位小数同样严格加总为 100.0
  const thirds1dp = allocatePercentages([1, 1, 1], 1);
  assert.equal(Number(thirds1dp.reduce((a, b) => a + b, 0).toFixed(1)), 100.0);
});

test('persona engine deterministically resolves all 8 bilingual personas', () => {
  assert.equal(PERSONA_CATALOG.length, 8);

  assert.equal(evaluatePersona({ totalTokens: 120_000_000 }).id, 'token-incinerator');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, heavyAiToolCount: 3 }).id, 'polyglot-commander');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, heavyAiToolCount: 1, lateNightShare: 0.3 }).id, 'night-owl-conductor');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, cacheHitRate: 0.72 }).id, 'cache-wizard');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, peakDayShare: 0.22, activeDays: 10 }).id, 'sprint-architect');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, weekendShare: 0.48 }).id, 'weekend-shipper');
  assert.equal(evaluatePersona({ totalTokens: 5_000_000, longestStreakDays: 25 }).id, 'steady-craftsperson');
  assert.equal(evaluatePersona({ totalTokens: 12_000 }).id, 'vibe-rookie');
});

test('GitHub SVG generator outputs valid 800x260 dark & light SVG and escapes XML characters', () => {
  const events = [
    createNormalizedEvent({
      tool: 'claude-code',
      sessionId: 's1',
      timestamp: '2026-07-10T10:00:00.000Z',
      model: 'claude-sonnet-4-5',
      project: 'rock&roll<app>',
      inputTokens: 5000,
      outputTokens: 2000,
      cacheReadTokens: 15000,
    }),
  ];
  const report = aggregateReport({ year: 2026, events, timezoneOffsetMinutes: 0 });

  const darkSvg = generateGitHubSvg(report, { theme: 'dark', lang: 'zh', anonymize: false });
  assert.ok(darkSvg.startsWith('<?xml version="1.0"'));
  assert.ok(darkSvg.includes('width="800" height="260"'));
  assert.ok(darkSvg.includes('rock&amp;roll'));
  assert.equal(darkSvg.includes('https://'), false, 'SVG must not include external links');

  const lightAnonSvg = generateGitHubSvg(report, { theme: 'light', lang: 'en', anonymize: true });
  assert.ok(lightAnonSvg.includes('#F8FAFC'));
  assert.ok(lightAnonSvg.includes('Project Alpha'));
  assert.equal(lightAnonSvg.includes('rock&amp;roll'), false, 'Anonymized SVG must hide real project name');
});
