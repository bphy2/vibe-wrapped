import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const CLI_PATH = path.join(REPO_ROOT, 'bin', 'cli.js');

async function walkSourceFiles(dir, out = []) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'test' || entry.name === 'docs') continue;
      await walkSourceFiles(full, out);
    } else if (/\.(?:js|mjs|html|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('CLI --demo --no-open --export-svg boots within 3s, exports valid SVG, and serves local endpoints', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-smoke-'));
  const svgOut = path.join(tmpDir, 'demo-badge.svg');
  const startMs = Date.now();

  const child = spawn(
    process.execPath,
    [CLI_PATH, '--demo', '--no-open', '--export-svg', svgOut, '--port', '9421'],
    {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stdout = '';
  let stderr = '';

  try {
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`CLI did not become ready within 5s. stdout=${stdout} stderr=${stderr}`));
      }, 5000);

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8');
        const match = stdout.match(/http:\/\/127\.0\.0\.1:\d+/);
        if (match) {
          clearTimeout(timer);
          resolve(match[0]);
        }
      });

      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });

      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`CLI exited prematurely with code ${code}. stderr=${stderr}`));
      });
    });

    const elapsedMs = Date.now() - startMs;
    assert.ok(elapsedMs < 3000, `Expected startup < 3000ms, got ${elapsedMs}ms`);
    assert.equal(stderr.trim(), '', 'Expected zero stderr output');

    // 验证 SVG 已落盘且结构合法
    const svgContent = await fsp.readFile(svgOut, 'utf8');
    assert.ok(svgContent.includes('<svg ') && svgContent.includes('</svg>'));
    assert.ok(svgContent.includes('width="800" height="260"'));

    // 验证本地 Web 路由全部返回 200 且含严格 CSP
    const htmlRes = await fetch(`${url}/`);
    assert.equal(htmlRes.status, 200);
    assert.ok((htmlRes.headers.get('content-security-policy') || '').includes("default-src 'self'"));
    const html = await htmlRes.text();
    assert.ok(html.includes('VibeWrapped 2026'));

    const reportRes = await fetch(`${url}/api/report`);
    assert.equal(reportRes.status, 200);
    const report = await reportRes.json();
    assert.equal(report.meta.isDemo, true);
    assert.ok(report.summary.totalTokens > 0);
    assert.ok(report.persona && report.persona.id);

    const badgeRes = await fetch(`${url}/api/badge.svg?theme=light&lang=en&anonymize=1`);
    assert.equal(badgeRes.status, 200);
    const badgeSvg = await badgeRes.text();
    assert.ok(badgeSvg.includes('Project Alpha'));
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      child.once('exit', resolve);
      setTimeout(resolve, 1000);
    });
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});

test('Static hygiene scan: zero outbound external URLs and zero hardcoded personal paths in source', async () => {
  const sourceFiles = await walkSourceFiles(REPO_ROOT);
  assert.ok(sourceFiles.length >= 10);

  for (const file of sourceFiles) {
    const content = await fsp.readFile(file, 'utf8');
    // 允许 SVG XML 命名空间 http://www.w3.org/2000/svg 与本地回环 http://127.0.0.1 及正则注释示例
    const stripped = content
      .replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')
      .replace(/http:\/\/127\.0\.0\.1(?::\d+)?/g, '')
      .replace(/http:\/\/\$\{host\}/g, '')
      .replace(/https\?:\\\/\\\//g, '');

    assert.equal(
      /https?:\/\//i.test(stripped),
      false,
      `Found unexpected external URL in ${path.relative(REPO_ROOT, file)}`
    );

    assert.equal(
      /[A-Za-z]:\\Users\\|\/Users\/[a-z0-9._-]+\//i.test(content),
      false,
      `Found hardcoded personal user path in ${path.relative(REPO_ROOT, file)}`
    );
  }
});

test('CLI --version reports 1.1.0 and --doctor prints sanitized adapter diagnostics cleanly', async () => {
  const versionOut = execFileSync(process.execPath, [CLI_PATH, '--version'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 10000,
  }).trim();
  assert.equal(versionOut, '1.1.0');

  const fakeHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'vw-doctor-home-'));
  try {
    const cleanEnv = {
      ...process.env,
      HOME: fakeHome,
      USERPROFILE: fakeHome,
      CLAUDE_CONFIG_DIR: '',
      CODEX_HOME: '',
      GEMINI_CLI_HOME: '',
    };

    const textOut = execFileSync(process.execPath, [CLI_PATH, '--doctor'], {
      cwd: REPO_ROOT,
      env: cleanEnv,
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.ok(textOut.includes('Adapter Diagnostics (--doctor)'));
    assert.ok(textOut.includes('Built-in Zstd:'));
    assert.ok(textOut.includes('Claude Code'));
    assert.ok(textOut.includes('Codex CLI'));
    assert.ok(textOut.includes('Gemini CLI'));
    assert.ok(textOut.includes('Cursor'));
    assert.ok(textOut.includes('DeepSeek Harness'));
    assert.ok(textOut.includes('~/.dsh/sessions'));

    const jsonOut = execFileSync(process.execPath, [CLI_PATH, '--doctor', '--json'], {
      cwd: REPO_ROOT,
      env: cleanEnv,
      encoding: 'utf8',
      timeout: 15000,
    });
    const parsed = JSON.parse(jsonOut);
    assert.equal(parsed.version, '1.1.0');
    assert.equal(parsed.zstdSupported, true);
    assert.equal(parsed.adapters.length, 5);
    assert.ok(
      parsed.adapters.find((a) => a.tool === 'codex-cli')?.probePaths.some((p) => p.path.includes('archived_sessions')),
      'Codex doctor output should include archived_sessions probe path'
    );
  } finally {
    await fsp.rm(fakeHome, { recursive: true, force: true });
  }
});
