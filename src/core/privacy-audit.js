/**
 * 轻量本地只读配置安全体检（A–F 评分）
 * 仅检查受控白名单中的 AI 编程工具配置文件：
 * - 明文 API Key / Token 检出（绝不保留或输出明文，仅记录脱敏掩码与路径行号）
 * - 高危免审/全放行权限配置检出
 * - 跨工具重复注册 MCP Server 数量体检
 */

import os from 'node:os';
import path from 'node:path';
import { safeReadText, safeStat, walkFiles } from '../adapters/base.js';
import { sanitizeDisplayPath, scanTextForSecrets } from './redactor.js';

const RISKY_PERMISSION_PATTERNS = [
  {
    id: 'skip-permissions',
    severity: 'high',
    regex: /"dangerouslySkipPermissions"\s*:\s*true|dangerously_skip_permissions\s*=\s*true/i,
    titleZh: '开启了跳过权限确认模式（dangerouslySkipPermissions）',
    titleEn: 'Skip-permissions mode enabled (dangerouslySkipPermissions)',
  },
  {
    id: 'danger-full-access',
    severity: 'high',
    regex: /sandbox_mode\s*=\s*["']danger-full-access["']|"sandboxMode"\s*:\s*["']danger-full-access["']/i,
    titleZh: '沙盒模式设为完全放行（danger-full-access）',
    titleEn: 'Sandbox set to danger-full-access',
  },
  {
    id: 'approval-never',
    severity: 'medium',
    regex: /approval_policy\s*=\s*["']never["']|"approvalPolicy"\s*:\s*["']never["']/i,
    titleZh: '命令审批策略设为从不确认（approval_policy = never）',
    titleEn: 'Approval policy set to never',
  },
  {
    id: 'yolo-mode',
    severity: 'medium',
    regex: /"yolo"\s*:\s*true|\byolo\s*=\s*true|"autoApprove"\s*:\s*true/i,
    titleZh: '开启了全自动免审开关（yolo / autoApprove）',
    titleEn: 'Unattended auto-approve / YOLO mode enabled',
  },
];

function extractMcpNamesFromJson(obj) {
  const names = [];
  if (!obj || typeof obj !== 'object') return names;
  if (obj.mcpServers && typeof obj.mcpServers === 'object' && !Array.isArray(obj.mcpServers)) {
    for (const key of Object.keys(obj.mcpServers)) {
      names.push(key);
    }
  }
  if (obj.mcp && obj.mcp.servers && typeof obj.mcp.servers === 'object') {
    for (const key of Object.keys(obj.mcp.servers)) {
      names.push(key);
    }
  }
  return names;
}

function extractMcpNamesFromToml(text) {
  const names = [];
  const regex = /^\s*\[mcp_servers\.([A-Za-z0-9_"-]+)\]/gm;
  let m;
  while ((m = regex.exec(text)) !== null) {
    names.push(m[1].replace(/^["']|["']$/g, ''));
  }
  return names;
}

function findLineNumber(text, regex) {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (regex.test(lines[i])) return i + 1;
  }
  return 1;
}

function scoreToGrade(score) {
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  if (score >= 50) return 'E';
  return 'F';
}

export async function runPrivacyAudit(options = {}) {
  const homeDir = options.homeDir || os.homedir();
  const claudeDir = options.claudeDir || process.env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude');
  const codexDir = options.codexDir || process.env.CODEX_HOME || path.join(homeDir, '.codex');
  const geminiDir = options.geminiDir || process.env.GEMINI_CLI_HOME || path.join(homeDir, '.gemini');
  const cursorDir = options.cursorDir || path.join(homeDir, '.cursor');
  const dshDir = options.dshDir || path.join(homeDir, '.dsh');

  const candidateFiles = [
    { tool: 'claude-code', filePath: path.join(claudeDir, 'settings.json') },
    { tool: 'claude-code', filePath: path.join(claudeDir, 'settings.local.json') },
    { tool: 'claude-code', filePath: path.join(claudeDir, 'mcp.json') },
    { tool: 'claude-code', filePath: path.join(homeDir, '.claude.json') },
    { tool: 'codex-cli', filePath: path.join(codexDir, 'config.toml') },
    { tool: 'codex-cli', filePath: path.join(codexDir, 'config.json') },
    { tool: 'gemini-cli', filePath: path.join(geminiDir, 'settings.json') },
    { tool: 'cursor', filePath: path.join(cursorDir, 'mcp.json') },
    { tool: 'cursor', filePath: path.join(cursorDir, 'cli-config.json') },
  ];

  // 受控加入 ~/.dsh/profiles/*.json
  const dshProfilesDir = path.join(dshDir, 'profiles');
  const dshStat = await safeStat(dshProfilesDir);
  if (dshStat && dshStat.isDirectory()) {
    const { files: profileFiles } = await walkFiles(dshProfilesDir, {
      match: (name) => name.endsWith('.json'),
      maxDepth: 2,
      maxFiles: 50,
    });
    for (const filePath of profileFiles) {
      candidateFiles.push({ tool: 'deepseek-harness', filePath });
    }
  }

  // 检查全局规则文件存在性（仅检查存在，不读取私密内容）
  const ruleCandidates = [
    path.join(claudeDir, 'CLAUDE.md'),
    path.join(codexDir, 'AGENTS.md'),
    path.join(geminiDir, 'GEMINI.md'),
  ];
  let rulesFound = 0;
  for (const rulePath of ruleCandidates) {
    const st = await safeStat(rulePath);
    if (st && st.isFile()) rulesFound += 1;
  }

  const findings = [];
  const mcpRegistry = new Map(); // serverName -> Set<displayPath>
  let filesScanned = 0;
  let secretCount = 0;
  let riskyPermissionCount = 0;

  for (const candidate of candidateFiles) {
    const content = await safeReadText(candidate.filePath, 1024 * 1024);
    if (content === null) continue;

    filesScanned += 1;
    const displayFile = sanitizeDisplayPath(candidate.filePath, homeDir);

    // 1. 明文密钥检测（绝不输出原文）
    const secrets = scanTextForSecrets(content);
    for (const secret of secrets) {
      secretCount += 1;
      findings.push({
        severity: 'high',
        category: 'plaintext_secret',
        tool: candidate.tool,
        file: displayFile,
        line: secret.line,
        masked: secret.masked,
        rule: secret.rule,
        titleZh: `配置文件中检测到疑似明文密钥（${secret.masked}）`,
        titleEn: `Potential plaintext secret detected (${secret.masked})`,
      });
    }

    // 2. 高危权限配置检测
    for (const pattern of RISKY_PERMISSION_PATTERNS) {
      if (pattern.regex.test(content)) {
        riskyPermissionCount += 1;
        findings.push({
          severity: pattern.severity,
          category: 'risky_permission',
          tool: candidate.tool,
          file: displayFile,
          line: findLineNumber(content, pattern.regex),
          rule: pattern.id,
          titleZh: pattern.titleZh,
          titleEn: pattern.titleEn,
        });
      }
    }

    // 3. MCP 注册数量与重复检测
    let mcpNames = [];
    if (candidate.filePath.endsWith('.json')) {
      try {
        mcpNames = extractMcpNamesFromJson(JSON.parse(content));
      } catch {
        // 畸形 JSON 优雅跳过
      }
    } else if (candidate.filePath.endsWith('.toml')) {
      mcpNames = extractMcpNamesFromToml(content);
    }

    for (const name of mcpNames) {
      const normalized = name.toLowerCase();
      if (!mcpRegistry.has(normalized)) {
        mcpRegistry.set(normalized, new Set());
      }
      mcpRegistry.get(normalized).add(displayFile);
    }
  }

  const duplicateMcps = [];
  for (const [name, sources] of mcpRegistry.entries()) {
    if (sources.size > 1) {
      duplicateMcps.push({ name, count: sources.size, files: Array.from(sources) });
    }
  }

  if (duplicateMcps.length > 0) {
    findings.push({
      severity: 'low',
      category: 'duplicate_mcp',
      tool: 'multi-tool',
      file: `${duplicateMcps.length} MCP(s)`,
      line: 0,
      rule: 'duplicate-mcp',
      titleZh: `检测到 ${duplicateMcps.length} 个 MCP Server 在多个配置中被重复注册，可能拖慢上下文加载`,
      titleEn: `${duplicateMcps.length} MCP server(s) registered across multiple configs — may bloat context`,
    });
  }

  const totalMcpCount = mcpRegistry.size;
  if (totalMcpCount > 12) {
    findings.push({
      severity: 'low',
      category: 'mcp_bloat',
      tool: 'multi-tool',
      file: `${totalMcpCount} MCPs`,
      line: 0,
      rule: 'mcp-bloat',
      titleZh: `全局共挂载 ${totalMcpCount} 个 MCP Server，建议精简以降低首轮 Token 消耗`,
      titleEn: `${totalMcpCount} MCP servers active — consider trimming to cut system prompt overhead`,
    });
  }

  // 透明确定性扣分模型
  let score = 100;
  score -= Math.min(60, secretCount * 25);
  score -= Math.min(30, riskyPermissionCount * 15);
  score -= Math.min(15, duplicateMcps.length * 5);
  if (totalMcpCount > 12) score -= 5;
  score = Math.max(0, Math.min(100, score));

  const grade = scoreToGrade(score);

  return {
    grade,
    score,
    filesScanned,
    rulesFound,
    totalMcpCount,
    duplicateMcpCount: duplicateMcps.length,
    secretCount,
    riskyPermissionCount,
    totalFindings: findings.length,
    findings: findings.slice(0, 20),
    summaryZh:
      filesScanned === 0
        ? '未检测到本地工具高危配置文件，默认满分通过。'
        : findings.length === 0
          ? `已只读体检 ${filesScanned} 份本地配置，未检出明文密钥与高危免审项，安全习惯极佳。`
          : `已只读体检 ${filesScanned} 份本地配置，发现 ${findings.length} 项待关注风险（所有敏感值已自动脱敏）。`,
    summaryEn:
      filesScanned === 0
        ? 'No high-risk local AI config files detected — clean baseline.'
        : findings.length === 0
          ? `Read-only audit of ${filesScanned} local config(s) passed with zero plaintext keys or risky flags.`
          : `Read-only audit of ${filesScanned} config(s) flagged ${findings.length} item(s) (all secrets masked).`,
  };
}
