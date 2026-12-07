import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runPrivacyAudit } from '../src/core/privacy-audit.js';
import {
  createProjectAnonymizer,
  maskSecret,
  redactText,
  sanitizeDisplayPath,
  scanTextForSecrets,
} from '../src/core/redactor.js';

test('redactor masks sk-/ghp_/AIza/AKIA secrets and never leaks raw or middle substrings', () => {
  // 动态拼装合成密钥样本，验证检测与掩码绝不回显原文
  const fakeOpenAi = ['sk', 'proj', 'XyZ9876543210MiddlePart9a2f'].join('-');
  const fakeAnthropic = ['sk', 'ant', 'api03SecretMiddleChunk77b1'].join('-');
  const fakeGithub = ['ghp', 'SyntheticGitHubSecretToken88c4'].join('_');
  const fakeGoogle = ['AIza', 'SySyntheticGoogleApiKeyValue55d9'].join('');
  const fakeAws = ['AKIA', 'SYNT000012345678'].join('');

  const sampleText = [
    `OPENAI_API_KEY="${fakeOpenAi}"`,
    `ANTHROPIC_API_KEY="${fakeAnthropic}"`,
    `GITHUB_TOKEN="${fakeGithub}"`,
    `GEMINI_API_KEY="${fakeGoogle}"`,
    `AWS_ACCESS_KEY_ID="${fakeAws}"`,
  ].join('\n');

  const findings = scanTextForSecrets(sampleText);
  assert.equal(findings.length, 5, 'Should detect all 5 secret patterns');

  const serializedFindings = JSON.stringify(findings);
  const redacted = redactText(sampleText);

  for (const raw of [fakeOpenAi, fakeAnthropic, fakeGithub, fakeGoogle, fakeAws]) {
    const midSlice = raw.slice(8, 16);
    assert.equal(serializedFindings.includes(raw), false, 'Findings JSON must never contain raw secret');
    assert.equal(serializedFindings.includes(midSlice), false, 'Findings JSON must never contain middle slice');
    assert.equal(redacted.includes(raw), false, 'Redacted text must never contain raw secret');
    assert.equal(redacted.includes(midSlice), false, 'Redacted text must never contain middle slice');
  }

  assert.match(maskSecret(fakeOpenAi), /^sk-\*\*\*\*9a2f$/);
  assert.match(maskSecret(fakeAnthropic), /^sk-ant-\*\*\*\*77b1$/);
  assert.match(maskSecret(fakeGithub), /^ghp_\*\*\*\*88c4$/);
  assert.match(maskSecret(fakeGoogle), /^AIza\*\*\*\*55d9$/);
});

test('project anonymizer deterministically maps real names to Project Alpha / Beta', () => {
  const anonymizer = createProjectAnonymizer();
  assert.equal(anonymizer.anonymize('secret-client-repo'), 'Project Alpha');
  assert.equal(anonymizer.anonymize('internal-billing'), 'Project Beta');
  assert.equal(anonymizer.anonymize('secret-client-repo'), 'Project Alpha');
  assert.equal(anonymizer.anonymize('next-app'), 'Project Gamma');
});

test('privacy audit detects plaintext secret, risky flags, and duplicate MCPs without leaking secret values', async () => {
  const tmpHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-audit-'));
  try {
    const claudeDir = path.join(tmpHome, '.claude');
    const codexDir = path.join(tmpHome, '.codex');
    await fsp.mkdir(claudeDir, { recursive: true });
    await fsp.mkdir(codexDir, { recursive: true });

    const fakeKey = ['sk', 'LiveSyntheticSecretValue12349a2f'].join('-');
    await fsp.writeFile(
      path.join(claudeDir, 'settings.json'),
      JSON.stringify(
        {
          env: { OPENAI_API_KEY: fakeKey },
          dangerouslySkipPermissions: true,
          mcpServers: {
            filesystem: { command: 'npx' },
            github: { command: 'npx' },
          },
        },
        null,
        2
      ),
      'utf8'
    );

    await fsp.writeFile(
      path.join(codexDir, 'config.toml'),
      [
        'approval_policy = "never"',
        '[mcp_servers.filesystem]',
        'command = "npx"',
      ].join('\n'),
      'utf8'
    );

    const audit = await runPrivacyAudit({
      homeDir: tmpHome,
      claudeDir,
      codexDir,
      geminiDir: path.join(tmpHome, '.gemini'),
      cursorDir: path.join(tmpHome, '.cursor'),
      dshDir: path.join(tmpHome, '.dsh'),
    });

    assert.equal(audit.filesScanned, 2);
    assert.equal(audit.secretCount, 1);
    assert.equal(audit.riskyPermissionCount, 2);
    assert.equal(audit.duplicateMcpCount, 1);
    assert.ok(['D', 'E', 'F'].includes(audit.grade), `Expected low grade, got ${audit.grade}`);

    const jsonStr = JSON.stringify(audit);
    assert.equal(jsonStr.includes(fakeKey), false, 'Audit report must never contain raw secret');
    assert.equal(jsonStr.includes('SyntheticSecret'), false, 'Audit report must never leak middle secret text');
    assert.ok(jsonStr.includes('sk-****9a2f'), 'Audit report should contain masked token');
    assert.equal(sanitizeDisplayPath(path.join(claudeDir, 'settings.json'), tmpHome), '~/.claude/settings.json');
  } finally {
    await fsp.rm(tmpHome, { recursive: true, force: true });
  }
});
