/**
 * 100% 本地只读静态 HTTP 服务（原生 node:http，零外部依赖）
 * 严格绑定 127.0.0.1，配置严格 CSP 禁止任何外部网络请求。
 */

import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateGitHubSvg } from '../export/github-svg.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, '../../web');

const STATIC_ROUTES = {
  '/': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/index.html': { file: 'index.html', contentType: 'text/html; charset=utf-8' },
  '/styles.css': { file: 'styles.css', contentType: 'text/css; charset=utf-8' },
  '/app.js': { file: 'app.js', contentType: 'application/javascript; charset=utf-8' },
  '/poster-canvas.js': { file: 'poster-canvas.js', contentType: 'application/javascript; charset=utf-8' },
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; '),
};

function sanitizeReportForApi(report, anonymize) {
  if (!anonymize) return report;
  return {
    ...report,
    projects: (report.projects || []).map((p) => ({
      ...p,
      name: p.anonymousName,
    })),
  };
}

export function openInBrowser(url) {
  try {
    const platform = process.platform;
    let cmd;
    let args;
    if (platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', url];
    } else if (platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }

    const child = spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

export async function startLocalServer(report, options = {}) {
  const host = '127.0.0.1';
  const requestedPort = Number.isInteger(options.port) && options.port >= 0 && options.port <= 65535
    ? options.port
    : 0;
  const defaultAnonymize = Boolean(options.anonymize);

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      const urlObj = new URL(req.url || '/', `http://${host}`);
      const pathname = urlObj.pathname;

      if (pathname === '/api/report') {
        const anonymize = urlObj.searchParams.get('anonymize') === '1' || defaultAnonymize;
        const payload = JSON.stringify(sanitizeReportForApi(report, anonymize));
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
        });
        res.end(method === 'HEAD' ? undefined : payload);
        return;
      }

      if (pathname === '/api/badge.svg') {
        const theme = urlObj.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const lang = urlObj.searchParams.get('lang') === 'en' ? 'en' : 'zh';
        const anonymize = urlObj.searchParams.get('anonymize') === '1' || defaultAnonymize;
        const svg = generateGitHubSvg(report, { theme, lang, anonymize });
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': 'image/svg+xml; charset=utf-8',
        });
        res.end(method === 'HEAD' ? undefined : svg);
        return;
      }

      const staticEntry = STATIC_ROUTES[pathname];
      if (staticEntry) {
        const fullPath = path.join(WEB_DIR, staticEntry.file);
        const content = await fsp.readFile(fullPath);
        res.writeHead(200, {
          ...SECURITY_HEADERS,
          'Content-Type': staticEntry.contentType,
        });
        res.end(method === 'HEAD' ? undefined : content);
        return;
      }

      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } catch {
      res.writeHead(500, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.off('error', reject);
      resolve();
    });
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort;
  const url = `http://${host}:${actualPort}`;

  return {
    server,
    host,
    port: actualPort,
    url,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}
