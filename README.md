# VibeWrapped 2026

> **100% Local-Only, Zero-Dependency AI Coding Year-in-Review CLI & Poster Generator.**
>
> Run one command to turn your local 2026 AI coding sessions (Claude Code, Codex CLI, Gemini CLI, Cursor, DeepSeek Harness, or Git fallback) into an interactive 6-screen story, a read-only config security audit, an embeddable GitHub README SVG badge, and crisp high-DPI PNG posters.

[中文文档](./README.zh-CN.md)

<p align="center">
  <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/demo-badge-en.svg" alt="VibeWrapped 2026 Live SVG Badge (Demo)" width="800" />
</p>

## Live Preview (`--demo --anonymize`)

| Interactive 6-Screen Web UI (Overview) | Persona Card & Export Panel |
| :---: | :---: |
| <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/ui-p1-overview.png" alt="VibeWrapped 2026 P1 Overview" width="100%" /> | <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/ui-p6-persona.png" alt="VibeWrapped 2026 P6 Persona" width="100%" /> |

### Exportable High-DPI Canvas Posters (16:9 Wide & 3:4 Vertical)

<table>
  <tr>
    <td width="64%" align="center">
      <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/poster-16x9.png" alt="VibeWrapped 2026 16:9 Wide Share Card" width="100%" />
      <br /><sub>16:9 Wide Share Card (<code>1600×900</code> PNG · Native Canvas 2D)</sub>
    </td>
    <td width="36%" align="center">
      <img src="https://raw.githubusercontent.com/bphy2/vibe-wrapped/main/docs/assets/poster-3x4.png" alt="VibeWrapped 2026 3:4 Vertical Poster" width="100%" />
      <br /><sub>3:4 Vertical Poster (<code>1080×1440</code> PNG · Native Canvas 2D)</sub>
    </td>
  </tr>
</table>

## Quick Start

```bash
npx @bphy2/vibe-wrapped
```

Want to explore the full 6-screen interactive UI and poster exports without scanning your own files?

```bash
npx @bphy2/vibe-wrapped --demo --anonymize
```

## Highlights

- **100% Local Read-Only & Zero Telemetry**: Never sends a single byte over the network. No analytics, no external CDN fonts, strict local CSP (`default-src 'self'`), and read-only streaming file parsers.
- **Zero Native C++ Dependencies**: Pure ESM Node.js (`>= 20`) with `0` runtime dependencies — no `node-gyp`, no `better-sqlite3`, no `node-canvas`. Works cleanly out of the box on Windows, macOS, and Linux.
- **Multi-Agent Log Support**:
  - **Claude Code** (`~/.claude/projects/**/*.jsonl`, streaming deduplication by `requestId` / `message.id` & `subagents` project recovery)
  - **Codex CLI** (`~/.codex/sessions/` & `~/.codex/archived_sessions/`, corrupted-line resilience & zero-dep `.jsonl.zst` multi-frame decompression)
  - **Gemini CLI** (`~/.gemini/tmp/*/chats/*.{json,jsonl}`, exact usage + graceful estimation fallback)
  - **Cursor** (`~/.cursor/projects/*/agent-transcripts/**/*.jsonl` & `~/.cursor/plans/*.plan.md`)
  - **DeepSeek Harness** (`~/.dsh/sessions/` including DSH v4 multi-frame `.jsonl.zstd` & `~/.dsh/profiles/`)
  - **Git Fallback** (`--git <repo>` commit rhythm & LOC stats via safe `execFileSync`)
- **Dec 2026 Public API Pricing (`API Equiv.`) & DeepSeek Peak/Off-Peak Discount**:
  - Updated with Dec 2026 public API rates across OpenAI GPT-6/5/Codex, Anthropic Claude 5.5/Fable 5.2, Google Gemini 4/3.8, and DeepSeek V4 (with automatic UTC peak vs. off-peak/weekend 50% discount) to compute **API Equivalent Value** and **Cache Savings (API Equiv.)** — subscription users see equivalent compute value.
- **Built-in Privacy Lock**:
  - One-click **Project Anonymization** (`Project Alpha / Beta / Gamma`) across the UI, SVG badge, and exported PNG posters.
  - Read-only **Config Security Audit (A–F)** that masks detected keys (`sk-****9a2f`) and never echoes plaintext secrets.
- **Crisp Native Exports**:
  - **3:4 Vertical Poster** (`1080×1440` PNG via HTML5 Canvas 2D)
  - **16:9 Wide Share Card** (`1600×900` PNG via HTML5 Canvas 2D)
  - **800×260 GitHub README SVG Badge** (dark & light themes, EN / 中文)

## CLI Options

```text
Usage:
  npx @bphy2/vibe-wrapped [options]

Options:
  --year <YYYY>         Target report year (default: 2026)
  --demo                Launch with deterministic demo data
  --doctor              Print per-tool scan paths, matched files, and parsed events
  --no-open             Start local server without opening browser
  --git <dir>           Include Git commit rhythm & LOC stats from a local repo
  --export-svg <path>   Write 800x260 GitHub README SVG badge to file
  --export-only         Exit immediately after exporting SVG
  --theme <dark|light>  Theme for exported SVG badge (default: dark)
  --lang <zh|en>        Language for exported SVG badge (default: zh)
  --anonymize           Force anonymized project names (Project Alpha / Beta)
  --port <n>            Bind local server on 127.0.0.1:<n> (default: random)
  --json                Print aggregated report JSON to stdout and exit
```

## GitHub README SVG Badge Example

Generate your static badge locally and commit it to your profile repository:

```bash
npx @bphy2/vibe-wrapped --export-svg ./vibewrapped-2026.svg --export-only --lang en --anonymize
```

Then embed it in your `README.md`:

```markdown
![My 2026 AI Coding Wrapped](./vibewrapped-2026.svg)
```

## Development & Tests

```bash
npm test
```

## Contributing: Add a New Tool Adapter in ~50 Lines (PRs Welcome!)

We welcome PRs adding local read-only adapters for **Kimi Code**, **Qwen Code**, **OpenCode**, **Windsurf**, **Aider**, **Cline / Roo Code**, **Continue**, and other AI coding tools!

Every adapter must remain **100% read-only**, **zero external dependencies**, and **never throw** when directories are missing or log lines are malformed.

### 1. Create `src/adapters/<tool-id>.js`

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

### 2. Register in 2 Places & Add a Test

1. Add tool metadata (`id`, `name`, `shortName`, `color`, `badge`, `isAiTool: true`) to `SUPPORTED_TOOLS` in `src/core/schema.js`.
2. Wire `scanMyTool().catch(...)` into `collectLocalReport()` inside `bin/cli.js`.
3. Add a unit test using synthetic fixture files under `test/` and make sure `npm test` passes with zero external network calls.

## License

[MIT](./LICENSE)
