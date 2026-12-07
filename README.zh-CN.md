# VibeWrapped 2026

> **100% 本地只读、零外部依赖的 2026 AI 编程年度报告 CLI 与高清海报生成器。**
>
> 一行命令，3 秒内将你本机的 AI 编程日志（Claude Code / Codex CLI / Gemini CLI / Cursor / DeepSeek Harness，或 Git 提交兜底）转化为 6 屏沉浸式赛博年度报告、本地配置安全体检、GitHub README SVG 徽章，以及一键可发小红书 / X / 掘金的高清 PNG 海报。

[English README](./README.md)

<p align="center">
  <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/demo-badge.svg" alt="VibeWrapped 2026 活体 SVG 徽章示例（脱敏演示数据）" width="800" />
</p>

## 效果实景预览（`--demo --anonymize` 脱敏演示）

| 6 屏赛博故事流 · 开场总览 (P1) | 年度赛博人设卡 & 一键导出面板 (P6) |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/ui-p1-overview.png" alt="VibeWrapped 2026 P1 开场总览" width="100%" /> | <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/ui-p6-persona.png" alt="VibeWrapped 2026 P6 年度人设卡" width="100%" /> |

### 原生 Canvas 2D 高清海报导出（16:9 横版卡片 & 3:4 小红书竖版）

<table>
  <tr>
    <td width="64%" align="center">
      <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/poster-16x9.png" alt="VibeWrapped 2026 16:9 横版分享卡片" width="100%" />
      <br /><sub>16:9 横版分享卡片（<code>1600×900</code> PNG · 原生 Canvas 2D 矢量级绘制）</sub>
    </td>
    <td width="36%" align="center">
      <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/poster-3x4.png" alt="VibeWrapped 2026 3:4 小红书竖版海报" width="100%" />
      <br /><sub>3:4 小红书竖版海报（<code>1080×1440</code> PNG · 隐私打码默认开启）</sub>
    </td>
  </tr>
</table>

## 一键上手

```bash
npx @bphy2/vibe-wrapped
```

想先体验完整 6 屏效果与海报导出，不扫描本机文件？直接跑脱敏演示模式：

```bash
npx @bphy2/vibe-wrapped --demo --anonymize
```

## 核心特性

- **零外发、100% 本地只读**：运行全程零外部网络请求（无遥测、无埋点、无外链 Google Fonts，HTTP 响应启用严格 `Content-Security-Policy: default-src 'self'`），对所有本地日志严格流式只读，绝不修改原文件。
- **零原生 C++ 编译依赖**：纯 ESM Node.js（`>= 20`），`0` 运行时第三方依赖，不依赖 `node-gyp` / `better-sqlite3` / `node-canvas`，Windows / macOS / Linux 一键跑通 0 报错。
- **多工具原生解析与容错**：
  - **Claude Code**：流式扫描 `~/.claude/projects/**/*.jsonl`，按 `requestId` / `message.id` 严格去重并兼容 `subagents` 子目录项目名回溯，避免流式中间帧导致 Token 虚高。
  - **Codex CLI**：同时扫描 `~/.codex/sessions/` 与 `~/.codex/archived_sessions/`，自动忽略损坏行，基于 Node 内置 `zlib` 零依赖直解 `.jsonl.zst` 压缩归档会话。
  - **Gemini CLI**：扫描 `~/.gemini/tmp/*/chats/*.{json,jsonl}`，支持精确 `usageMetadata` 与字符估算降级。
  - **Cursor**：纯文本扫描 `~/.cursor/projects/*/agent-transcripts/**/*.jsonl`（兼容嵌套子目录）与 `~/.cursor/plans/*.plan.md`。
  - **DeepSeek Harness**：只读扫描 `~/.dsh/sessions/`（含 DSH v4 多帧 `.jsonl.zstd` 压缩会话）与 `~/.dsh/profiles/`。
  - **Git 提交兜底**：支持 `--git <仓库目录>` 统计 2026 提交高峰时段、连肝天数与代码行数。
- **2026-12 最新 API 等价估值与 DeepSeek 峰谷 5 折计费（API Equiv.）**：
  - 全面对齐 2026 年 12 月四大厂官方 API 单价（覆盖 OpenAI GPT-6/5/Codex、Anthropic Claude 5.5/Fable 5.2、Google Gemini 4/3.8、DeepSeek V4 等），对 DeepSeek V4 按真实 UTC 时间戳自动区分工作日高峰与闲时/周末 5 折；清晰区分按量 API 与包月订阅口径——包月订阅用户展示为**等价算力价值**与**缓存等效省下**。
- **强制隐私脱敏锁**：
  - 全站与导出海报/SVG 一键切换 **「隐私打码（Project Alpha / Beta）」**，发社交媒体不露私密项目名。
  - 本地配置安全体检（A–F 评级）检出疑似明文密钥时**绝不回显明文**，仅显示脱敏掩码（如 `sk-****9a2f`）与脱敏路径行号。
- **8 种确定性年度赛博人设 + 高清出图**：
  - 内置「凌晨三点的赛博监工」「极品缓存抠门大师」「多模型端水大师」「工业级 Token 焚化炉」等 8 种双语人设与毒舌金句。
  - 浏览器端原生 Canvas 2D 矢量级绘制：**小红书 3:4 竖版海报 (`1080×1440`)**、**16:9 横版分享卡 (`1600×900`)**、**800×260 GitHub README 暗黑/浅色 SVG 徽章**。

## 常用命令行参数

```bash
# 诊断各工具探测路径、命中文件数与解析事件数
npx @bphy2/vibe-wrapped --doctor

# 指定年份（默认 2026）
npx @bphy2/vibe-wrapped --year 2026

# 模拟演示模式 + 导出 GitHub SVG 徽章（不自动弹窗）
npx @bphy2/vibe-wrapped --demo --anonymize --no-open --export-svg ./demo-badge.svg

# 仅导出浅色英文脱敏版 SVG 徽章后立即退出
npx @bphy2/vibe-wrapped --export-svg ./badge.svg --export-only --theme light --lang en --anonymize

# 联合扫描本地 Git 仓库提交节律
npx @bphy2/vibe-wrapped --git ./my-project

# 输出脱敏聚合 JSON（供脚本管道使用）
npx @bphy2/vibe-wrapped --json --anonymize
```

## 嵌入 GitHub README 徽章

```markdown
![我的 2026 AI 编程年度报告](./vibewrapped-2026.svg)
```

## 运行单元测试

基于 Node 原生 `node --test`，零额外测试框架依赖：

```bash
npm test
```

## 参与贡献：50 行代码添加新工具适配器（欢迎 PR！）

欢迎社区开发者提交 PR，为 **Kimi Code / Qwen Code / OpenCode / Windsurf / Aider / Cline / Roo Code** 等更多 AI 编程工具补充本地适配器！

所有适配器须严格遵守 3 条铁律：**100% 本地只读**、**零外部依赖**、**缺失目录或损坏行绝不抛异常崩溃**。

### 第一步：新建 `src/adapters/<tool-id>.js`

```js
import os from 'node:os';
import path from 'node:path';
import { createNormalizedEvent, toSafeNonNegativeInt } from '../core/schema.js';
import {
  createEmptyAdapterResult,
  extractProjectFromPath,
  readJsonlStream,
  safeStat,
  toValidIsoTimestamp,
  walkFiles,
} from './base.js';

export async function scanMyTool(options = {}) {
  const result = createEmptyAdapterResult('my-tool');
  const rootDir = options.baseDir || path.join(os.homedir(), '.my-tool', 'sessions');
  const stat = await safeStat(rootDir);
  if (!stat || !stat.isDirectory()) return result;

  const { files } = await walkFiles(rootDir, { match: (name) => name.endsWith('.jsonl') });
  if (files.length === 0) return result;

  result.detected = true;
  result.filesScanned = files.length;

  for (const filePath of files) {
    const streamStats = await readJsonlStream(filePath, (entry) => {
      const timestamp = toValidIsoTimestamp(entry.timestamp);
      if (!timestamp || !entry.usage) return;

      result.events.push(
        createNormalizedEvent({
          tool: 'my-tool',
          sessionId: entry.sessionId || path.basename(filePath, '.jsonl'),
          timestamp,
          model: entry.model || 'unknown',
          project: extractProjectFromPath(entry.cwd || path.dirname(filePath)),
          inputTokens: toSafeNonNegativeInt(entry.usage.input_tokens),
          outputTokens: toSafeNonNegativeInt(entry.usage.output_tokens),
          cacheReadTokens: toSafeNonNegativeInt(entry.usage.cache_read_input_tokens),
          estimated: false,
        })
      );
    });
    result.corruptedLines += streamStats.corruptedLines;
  }

  return result;
}
```

### 第二步：2 处注册 + 补 1 个脱敏单测

1. 在 `src/core/schema.js` 的 `SUPPORTED_TOOLS` 中注册工具展示名、简称、主题色与 2 字母徽章。
2. 在 `bin/cli.js` 的 `collectLocalReport()` 中接入 `scanMyTool().catch(...)` 并发扫描。
3. 在 `test/` 下使用合成测试样本（严禁提交真实私人日志）补充单测并确保 `npm test` 全绿，即可直接提交 PR！

## 开源协议

[MIT](./LICENSE)
