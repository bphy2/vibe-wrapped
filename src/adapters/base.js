/**
 * 适配器基础工具（100% 本地只读、防大文件 OOM 流式解析、多帧 Zstd 解压、容错不崩溃）
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { Readable } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import zlib from 'node:zlib';

const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const ZSTD_LARGE_FRAME_THRESHOLD = 4 * 1024 * 1024; // 单帧超过 4MB 切流式解压防 OOM
const MAX_JSONL_LINE_CHARS = 16 * 1024 * 1024; // 单行超过 16MB 跳过防异常大噪声行 OOM

/**
 * 检测当前 Node 运行时是否内置 Zstandard 支持（Node >= 22.15 / 24+ / 26+）
 */
export function isZstdSupported() {
  return (
    typeof zlib.zstdDecompressSync === 'function' &&
    typeof zlib.createZstdDecompress === 'function'
  );
}

/**
 * 检测文件后缀是否为 Zstd 压缩日志（.zstd 或 .zst）
 */
export function isZstdFile(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const lower = filePath.toLowerCase();
  return lower.endsWith('.zstd') || lower.endsWith('.zst');
}

/**
 * 递归只读遍历受控目录，安全跳过无权限/不存在目录与符号链接循环
 */
export async function walkFiles(rootDir, options = {}) {
  const {
    match = () => true,
    maxDepth = 6,
    maxFiles = 5000,
    skipDirs = new Set(['node_modules', '.git']),
  } = options;

  const files = [];
  const stats = { skippedDirs: 0, visitedDirs: 0 };
  const visitedRealDirs = new Set();

  async function visit(currentDir, depth) {
    if (depth > maxDepth || files.length >= maxFiles) return;

    let realDir = currentDir;
    try {
      realDir = await fsp.realpath(currentDir);
    } catch {
      stats.skippedDirs += 1;
      return;
    }

    if (visitedRealDirs.has(realDir)) return;
    visitedRealDirs.add(realDir);
    stats.visitedDirs += 1;

    let entries;
    try {
      entries = await fsp.readdir(currentDir, { withFileTypes: true });
    } catch {
      stats.skippedDirs += 1;
      return;
    }

    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name)) continue;
        await visit(fullPath, depth + 1);
      } else if (entry.isFile()) {
        if (match(entry.name, fullPath)) {
          files.push(fullPath);
        }
      }
    }
  }

  if (rootDir) {
    await visit(rootDir, 0);
  }

  return { files, stats };
}

/**
 * 按行流式读取明文 JSONL 文件，防超大日志 OOM；
 * 支持 options.lineFilter(rawLine) 在 JSON.parse 前执行低开销字符串快筛。
 */
export async function readJsonlStream(filePath, onEntry, options = {}) {
  const lineFilter = typeof options.lineFilter === 'function' ? options.lineFilter : null;
  let lineCount = 0;
  let parsedCount = 0;
  let corruptedLines = 0;
  let skippedLines = 0;

  try {
    await fsp.access(filePath, fs.constants.R_OK);
  } catch {
    return { lineCount, parsedCount, corruptedLines, skippedLines, unreadable: true };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (extra = {}) => {
      if (settled) return;
      settled = true;
      resolve({ lineCount, parsedCount, corruptedLines, skippedLines, unreadable: false, ...extra });
    };

    let stream;
    try {
      stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 64 * 1024 });
    } catch {
      finish({ unreadable: true });
      return;
    }

    const rl = readline.createInterface({
      input: stream,
      crlfDelay: Infinity,
    });

    stream.on('error', () => {
      rl.close();
      finish({ unreadable: true });
    });

    rl.on('line', (rawLine) => {
      lineCount += 1;
      if (!rawLine || rawLine.length > MAX_JSONL_LINE_CHARS) {
        if (rawLine) skippedLines += 1;
        return;
      }
      if (lineFilter && !lineFilter(rawLine)) {
        skippedLines += 1;
        return;
      }

      const trimmed = rawLine.trim();
      if (!trimmed) return;

      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        corruptedLines += 1;
        return;
      }

      if (parsed && typeof parsed === 'object') {
        parsedCount += 1;
        try {
          onEntry(parsed, lineCount);
        } catch {
          corruptedLines += 1;
        }
      }
    });

    rl.on('close', () => finish());
    rl.on('error', () => finish({ unreadable: true }));
  });
}

/**
 * 依据 RFC 8878 精确计算单个 Zstd 帧的字节结束位置，彻底免疫压缩 payload 内偶发撞魔数问题。
 * 若帧头畸形或被截断，返回 -1 交由调用方回退至魔数扫描容错。
 */
export function findZstdFrameEnd(buf, startOffset) {
  const len = buf.length;
  if (startOffset + 4 > len) return -1;

  // 1. 检测 Skippable Frame（小端 0x184D2A50..0x184D2A5F，即首字节 0x50..0x5F 后跟 2A 4D 18）
  if (
    (buf[startOffset] & 0xf0) === 0x50 &&
    buf[startOffset + 1] === 0x2a &&
    buf[startOffset + 2] === 0x4d &&
    buf[startOffset + 3] === 0x18
  ) {
    if (startOffset + 8 > len) return -1;
    const skipSize = buf.readUInt32LE(startOffset + 4);
    const end = startOffset + 8 + skipSize;
    return end <= len ? end : -1;
  }

  // 2. 标准 Zstd 帧魔数 0x28 0xB5 0x2F 0xFD
  if (
    buf[startOffset] !== 0x28 ||
    buf[startOffset + 1] !== 0xb5 ||
    buf[startOffset + 2] !== 0x2f ||
    buf[startOffset + 3] !== 0xfd
  ) {
    return -1;
  }

  let pos = startOffset + 4;
  if (pos >= len) return -1;

  const fhd = buf[pos];
  pos += 1;

  const fcsFlag = (fhd >>> 6) & 0x03;
  const singleSegment = (fhd >>> 5) & 0x01;
  const hasChecksum = (fhd >>> 2) & 0x01;
  const dictIdFlag = fhd & 0x03;

  // Window_Descriptor 仅在 Single_Segment_Flag === 0 时出现
  if (singleSegment === 0) {
    pos += 1;
  }

  // Dictionary_ID
  const dictBytes = dictIdFlag === 0 ? 0 : dictIdFlag === 1 ? 1 : dictIdFlag === 2 ? 2 : 4;
  pos += dictBytes;

  // Frame_Content_Size
  const fcsBytes =
    fcsFlag === 0 ? (singleSegment ? 1 : 0) : fcsFlag === 1 ? 2 : fcsFlag === 2 ? 4 : 8;
  pos += fcsBytes;

  if (pos > len) return -1;

  // 3. 遍历 Data_Block 直至 Last_Block === 1
  let blockGuard = 0;
  while (pos + 3 <= len) {
    blockGuard += 1;
    if (blockGuard > 500000) return -1;

    const bh = buf[pos] | (buf[pos + 1] << 8) | (buf[pos + 2] << 16);
    pos += 3;

    const lastBlock = bh & 0x01;
    const blockType = (bh >>> 1) & 0x03;
    const blockSize = bh >>> 3;

    if (blockType === 3) return -1; // Reserved block type (invalid frame)

    const payloadBytes = blockType === 1 ? 1 : blockSize; // RLE_Block 载荷恒为 1 字节
    pos += payloadBytes;
    if (pos > len) return -1;

    if (lastBlock === 1) {
      if (hasChecksum) {
        pos += 4;
        if (pos > len) return -1;
      }
      return pos;
    }
  }

  return -1;
}

/**
 * 从单个已解压块（支持跨帧残行拼接）按换行切行，执行行级快筛并触发 JSON 回调
 */
function createLineDispatcher(onEntry, lineFilter, counters) {
  const decoder = new StringDecoder('utf8');
  let carry = '';
  let dropCurrentOversizedLine = false;

  function processCompleteLine(rawLine) {
    counters.lineCount += 1;
    if (!rawLine || rawLine.length > MAX_JSONL_LINE_CHARS) {
      if (rawLine) counters.skippedLines += 1;
      return;
    }
    if (lineFilter && !lineFilter(rawLine)) {
      counters.skippedLines += 1;
      return;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) return;

    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      counters.corruptedLines += 1;
      return;
    }

    if (parsed && typeof parsed === 'object') {
      counters.parsedCount += 1;
      try {
        onEntry(parsed, counters.lineCount);
      } catch {
        counters.corruptedLines += 1;
      }
    }
  }

  function pushBuffer(chunkBuf) {
    if (!chunkBuf || chunkBuf.length === 0) return;
    const text = decoder.write(chunkBuf);
    if (!text) return;

    let start = 0;
    let nlIdx = text.indexOf('\n', start);

    while (nlIdx !== -1) {
      let segment = text.slice(start, nlIdx);
      if (segment.endsWith('\r')) segment = segment.slice(0, -1);

      if (dropCurrentOversizedLine) {
        counters.lineCount += 1;
        counters.skippedLines += 1;
        dropCurrentOversizedLine = false;
        carry = '';
      } else {
        const fullLine = carry ? carry + segment : segment;
        carry = '';
        processCompleteLine(fullLine);
      }

      start = nlIdx + 1;
      nlIdx = text.indexOf('\n', start);
    }

    const tail = text.slice(start);
    if (tail) {
      if (dropCurrentOversizedLine) {
        // 丢弃当前超长噪声行直到遇到换行符
      } else if (carry.length + tail.length > MAX_JSONL_LINE_CHARS) {
        dropCurrentOversizedLine = true;
        carry = '';
      } else {
        carry += tail;
      }
    }
  }

  function flush() {
    const rest = decoder.end();
    if (rest && !dropCurrentOversizedLine) {
      if (carry.length + rest.length <= MAX_JSONL_LINE_CHARS) {
        carry += rest;
      } else {
        dropCurrentOversizedLine = true;
        carry = '';
      }
    }

    if (dropCurrentOversizedLine) {
      counters.lineCount += 1;
      counters.skippedLines += 1;
      dropCurrentOversizedLine = false;
      carry = '';
      return;
    }

    if (carry) {
      const finalLine = carry.endsWith('\r') ? carry.slice(0, -1) : carry;
      carry = '';
      processCompleteLine(finalLine);
    }
  }

  return { pushBuffer, flush };
}

/**
 * 流式解压单个超大 Zstd 帧，避免将数十 MB 压缩帧一次性解压到内存中
 */
function decompressSingleFrameStreaming(frameBuf, onChunk) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    try {
      const dec = zlib.createZstdDecompress();
      dec.on('data', (chunk) => {
        try {
          onChunk(chunk);
        } catch {
          // 交由外层行回调容错计数
        }
      });
      dec.on('end', () => done(true));
      dec.on('error', () => done(false));
      Readable.from([frameBuf]).pipe(dec);
    } catch {
      done(false);
    }
  });
}

/**
 * 零依赖多帧 Zstd JSONL 流式按行读取器（兼容 Node >= 22.15 内置 node:zlib）
 * - 精准解析多帧拼接 Zstd（按 RFC 8878 帧边界逐帧推进，兼容 Node 22 单帧即止限制）
 * - 遇低版本 Node 无 zstd API 时优雅返回 zstdUnsupported: true，绝不崩溃
 * - 单帧超过 4MB 自动切换流式解压，配合 lineFilter 行级快筛确保 30MB+ 压缩文件低内存跑通
 */
export async function readZstdJsonlStream(filePath, onEntry, options = {}) {
  const lineFilter = typeof options.lineFilter === 'function' ? options.lineFilter : null;
  const maxCompressedBytes = options.maxCompressedBytes || 256 * 1024 * 1024;
  const counters = {
    lineCount: 0,
    parsedCount: 0,
    corruptedLines: 0,
    skippedLines: 0,
    framesDecompressed: 0,
    corruptedFrames: 0,
    unreadable: false,
    zstdUnsupported: false,
  };

  if (!isZstdSupported()) {
    counters.zstdUnsupported = true;
    counters.unreadable = true;
    return counters;
  }

  let rawBuf;
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size === 0 || stat.size > maxCompressedBytes) {
      counters.unreadable = stat ? stat.size > maxCompressedBytes : true;
      return counters;
    }
    rawBuf = await fsp.readFile(filePath);
  } catch {
    counters.unreadable = true;
    return counters;
  }

  // 检查是否包含合法 Zstd 魔数（过滤伪 .zst 占位文件，避免误计行错误）
  let offset = rawBuf.indexOf(ZSTD_MAGIC, 0);
  if (offset === -1) {
    counters.unreadable = true;
    return counters;
  }

  const dispatcher = createLineDispatcher(onEntry, lineFilter, counters);

  while (offset >= 0 && offset < rawBuf.length) {
    // 跳过 Skippable Frame（如存在）
    if (
      offset + 4 <= rawBuf.length &&
      (rawBuf[offset] & 0xf0) === 0x50 &&
      rawBuf[offset + 1] === 0x2a &&
      rawBuf[offset + 2] === 0x4d &&
      rawBuf[offset + 3] === 0x18
    ) {
      const skipEnd = findZstdFrameEnd(rawBuf, offset);
      if (skipEnd > offset) {
        offset = skipEnd;
        continue;
      }
      offset = rawBuf.indexOf(ZSTD_MAGIC, offset + 4);
      continue;
    }

    // 定位下一帧精确结束偏移
    let frameEnd = findZstdFrameEnd(rawBuf, offset);
    if (frameEnd === -1) {
      // 帧头畸形或截断时，回退至下一个 Zstd 魔数边界或文件尾尝试解压
      const nextMagic = rawBuf.indexOf(ZSTD_MAGIC, offset + 4);
      frameEnd = nextMagic !== -1 ? nextMagic : rawBuf.length;
    }

    const frameSlice = rawBuf.subarray(offset, frameEnd);
    let decompressedOk = false;

    if (frameSlice.length > ZSTD_LARGE_FRAME_THRESHOLD) {
      decompressedOk = await decompressSingleFrameStreaming(frameSlice, (chunk) => {
        dispatcher.pushBuffer(chunk);
      });
    } else {
      try {
        const plainChunk = zlib.zstdDecompressSync(frameSlice);
        dispatcher.pushBuffer(plainChunk);
        decompressedOk = true;
      } catch {
        decompressedOk = false;
      }
    }

    if (decompressedOk) {
      counters.framesDecompressed += 1;
      offset = frameEnd;
      // 若帧尾紧跟非魔数字节（如填充/噪声），跳到下一个有效魔数或 skippable 帧
      if (offset < rawBuf.length) {
        const isNextZstd =
          offset + 4 <= rawBuf.length &&
          rawBuf[offset] === 0x28 &&
          rawBuf[offset + 1] === 0xb5 &&
          rawBuf[offset + 2] === 0x2f &&
          rawBuf[offset + 3] === 0xfd;
        const isNextSkip =
          offset + 4 <= rawBuf.length &&
          (rawBuf[offset] & 0xf0) === 0x50 &&
          rawBuf[offset + 1] === 0x2a &&
          rawBuf[offset + 2] === 0x4d &&
          rawBuf[offset + 3] === 0x18;
        if (!isNextZstd && !isNextSkip) {
          offset = rawBuf.indexOf(ZSTD_MAGIC, offset);
        }
      }
    } else {
      counters.corruptedFrames += 1;
      offset = rawBuf.indexOf(ZSTD_MAGIC, offset + 4);
    }
  }

  dispatcher.flush();
  if (counters.framesDecompressed === 0) {
    counters.unreadable = true;
  }
  return counters;
}

/**
 * 统一 JSONL 读取入口：自动分派明文 .jsonl 与多帧压缩 .jsonl.zstd / .jsonl.zst
 */
export async function readAutoJsonlStream(filePath, onEntry, options = {}) {
  if (isZstdFile(filePath)) {
    return readZstdJsonlStream(filePath, onEntry, options);
  }
  return readJsonlStream(filePath, onEntry, options);
}

/**
 * 受控读取纯文本文件（限制最大字节数防异常巨型文件撑爆内存）
 */
export async function safeReadText(filePath, maxBytes = 8 * 1024 * 1024) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return await fsp.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

export async function safeStat(filePath) {
  try {
    return await fsp.stat(filePath);
  } catch {
    return null;
  }
}

/**
 * 解析 ISO 字符串或 Unix 时间戳（秒 / 毫秒）为合法 ISO 字符串
 */
export function toValidIsoTimestamp(raw, fallbackDate = null) {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString();
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const dt = new Date(ms);
    if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
      return dt.toISOString();
    }
  }

  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d{10,13}$/.test(trimmed)) {
      return toValidIsoTimestamp(Number(trimmed), fallbackDate);
    }
    const dt = new Date(trimmed);
    if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
      return dt.toISOString();
    }
  }

  if (fallbackDate instanceof Date && !Number.isNaN(fallbackDate.getTime())) {
    return fallbackDate.toISOString();
  }

  return null;
}

/**
 * 字符级 Token 估算（仅在日志缺少精确 usage 字段时作为降级策略，调用方须标记 estimated: true）
 */
export function estimateTokensFromText(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let cjkCount = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f)
    ) {
      cjkCount += 1;
    }
  }
  const nonCjkCount = trimmed.length - cjkCount;
  return Math.max(1, Math.ceil(cjkCount * 0.7 + nonCjkCount / 4));
}

/**
 * 递归提取常见消息 content 字段中的纯文本长度用于估算
 */
export function extractTextContent(content) {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          return item.text || item.content || item.input || '';
        }
        return '';
      })
      .join('\n');
  }
  if (typeof content === 'object') {
    return content.text || content.content || '';
  }
  return '';
}

/**
 * 安全提取项目名，兼容常规路径与 Claude/Cursor 编码目录名（如 C--Users-dev-my-repo）
 */
export function extractProjectFromPath(rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return 'workspace';
  const normalized = rawPath.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = normalized.split('/').filter(Boolean).pop() || 'workspace';

  // 检测编码式目录名（例如 "C--Users-dev-projects-my-app" 或 "-Users-dev-my-app"）
  if (/^(?:[A-Za-z]--|-)(?:Users|home|workspace|root|var|opt|mnt)/i.test(base)) {
    const stripped = base
      .replace(/^[A-Za-z]--/i, '')
      .replace(/^-+/, '');
    const segments = stripped.split('-').filter(Boolean);
    // 跳过常见根目录段 Users/<name>/... 或 home/<name>/...
    let startIdx = 0;
    if (segments.length >= 2 && /^(?:users|home)$/i.test(segments[0])) {
      startIdx = 2;
    }
    const remaining = segments.slice(startIdx);
    // 若倒数前段是通用容器名（projects/work/code/repos/src），取其后半段
    const containerIdx = remaining.findIndex((seg) =>
      /^(?:projects|workspace|workspaces|repos|code|dev|github|desktop|documents)$/i.test(seg)
    );
    const tail = containerIdx >= 0 && containerIdx < remaining.length - 1
      ? remaining.slice(containerIdx + 1)
      : remaining.slice(-2);
    const label = tail.join('-').trim();
    return label || 'workspace';
  }

  return base;
}

export function createEmptyAdapterResult(tool) {
  return {
    tool,
    detected: false,
    filesScanned: 0,
    corruptedLines: 0,
    events: [],
    notices: [],
    meta: {},
  };
}
