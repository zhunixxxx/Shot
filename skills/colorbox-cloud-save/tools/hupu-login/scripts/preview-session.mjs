#!/usr/bin/env node
/**
 * Local Hupu player test login and preview health probe (zero dependencies, Node 22+).
 * Subcommands: check | login | open | clear
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const HUPU_LOGIN_URL = 'https://passport.hupu.com/v2/login?pcPhone=1&jumpurl=https://www.hupu.com';
export const HUPU_USER_VERIFY_URL = 'https://m.hupu.com/api/v2/user';

export function resolveLoginDir() {
  return process.env.HUPU_LOGIN_DIR ? resolve(process.env.HUPU_LOGIN_DIR) : join(homedir(), '.hupu-login');
}

export function isHupuDomain(domain) {
  const normalized = String(domain || '').replace(/^\.+/, '').toLowerCase();
  return normalized === 'hupu.com' || normalized.endsWith('.hupu.com');
}

export function isCookieLive(cookie, nowSeconds = Date.now() / 1000) {
  if (typeof cookie?.expires !== 'number' || !Number.isFinite(cookie.expires) || cookie.expires <= 0) return true;
  return cookie.expires > nowSeconds + 30;
}

export function filterLiveHupuCookies(record, nowSeconds = Date.now() / 1000) {
  if (!record || typeof record !== 'object' || record.version !== 1 || !Array.isArray(record.cookies)) return [];
  return record.cookies.filter(cookie =>
    cookie && typeof cookie === 'object'
    && typeof cookie.name === 'string' && typeof cookie.value === 'string'
    && typeof cookie.domain === 'string' && isHupuDomain(cookie.domain)
    && isCookieLive(cookie, nowSeconds));
}

export function cookiesForUrl(cookies, rawUrl) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !isHupuDomain(host) || parsed.username || parsed.password) {
    throw new Error('--url 必须是 https://hupu.com 或其子域的 URL');
  }
  const requestPath = parsed.pathname || '/';
  return cookies
    .filter(cookie => {
      const domain = cookie.domain.toLowerCase();
      const cookieHost = domain.replace(/^\.+/, '');
      if (!(host === cookieHost || (domain.startswith ? domain.startswith('.') : domain.startsWith('.')) && host.endsWith('.' + cookieHost))) return false;
      const cookiePath = cookie.path || '/';
      if (!cookiePath.startsWith('/')) return false;
      return requestPath === cookiePath || (requestPath.startsWith(cookiePath) && (cookiePath.endsWith('/') || requestPath.slice(cookiePath.length).startsWith('/')));
    })
    .sort((a, b) => (b.path || '/').length - (a.path || '/').length);
}

export function hasAuthCookie(cookies) {
  return cookies.some(c => String(c.name || '').toLowerCase() === 'u' && Boolean(c.value));
}

export function validatePreviewOpenUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.username || parsed.password) throw new Error('预览 URL 不能包含用户名或密码');
  const host = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'https:' && isHupuDomain(host)) return parsed.href;
  if (parsed.protocol === 'http:' && (isHupuDomain(host) || host === '127.0.0.1' || host === 'localhost')) return parsed.href;
  throw new Error('预览 URL 必须是 hupu.com 域或本地回环（http://127.0.0.1 / http://localhost）的 URL');
}

async function atomicWriteJson(filePath, value) {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  try { if ((await lstat(filePath)).isSymbolicLink()) throw new Error(`拒绝写入符号链接: ${filePath}`); }
  catch (err) { if (err?.code !== 'ENOENT') throw err; }
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await rename(tmp, filePath);
    if (process.platform !== 'win32') await chmod(filePath, 0o600);
  } finally { await rm(tmp, { force: true }); }
}

async function readCookieFile(cookiePath) {
  try {
    const parsed = JSON.parse(await readFile(cookiePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1 || !Array.isArray(parsed.cookies)) {
      throw new Error('本地虎扑凭证格式无效');
    }
    return parsed;
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

export async function verifyHupuSession(cookies, fetchImpl = fetch, timeoutMs = 8000) {
  let selected;
  try { selected = cookiesForUrl(cookies, HUPU_USER_VERIFY_URL); }
  catch (err) { return { status: 'unauthenticated', reason: err instanceof Error ? err.message : String(err) }; }
  if (!hasAuthCookie(selected)) return { status: 'unauthenticated', reason: '未找到有效的本地虎扑登录凭证' };
  const cookieHeader = selected.map(c => `${c.name}=${c.value}`).join('; ');
  try {
    const res = await fetchImpl(HUPU_USER_VERIFY_URL, {
      method: 'GET',
      headers: { Cookie: cookieHeader, Accept: 'application/json', 'Cache-Control': 'no-store' },
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if ((res.status >= 300 && res.status < 400) || res.status === 401 || res.status === 403) {
      return { status: 'unauthenticated', reason: `服务端未认证或凭证已失效 (HTTP ${res.status})` };
    }
    if (!res.ok) return { status: 'error', reason: `服务端校验失败 (HTTP ${res.status})` };
    const payload = await res.json();
    const uid = payload?.data?.uid;
    const valid = (typeof uid === 'string' && !['', '0'].includes(uid.trim())) || (typeof uid === 'number' && Number.isInteger(uid) && uid > 0);
    return valid ? { status: 'ok', reason: 'ok' } : { status: 'unauthenticated', reason: '服务端未返回有效登录用户' };
  } catch (err) {
    return { status: 'error', reason: `登录态校验请求失败: ${err instanceof Error ? err.message : String(err)}` };
  }
}

function choosePort() {
  return new Promise((resolvePort, rejectPort) => {
    const srv = createServer();
    srv.once('error', rejectPort);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(err => err ? rejectPort(err) : resolvePort(typeof addr === 'object' && addr ? addr.port : 0));
    });
  });
}

function findChromeBinary() {
  const winRoots = [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']].filter(Boolean);
  const candidates = [
    process.env.HUPU_CHROME_BIN,
    ...winRoots.flatMap(r => [join(r, 'Google/Chrome/Application/chrome.exe'), join(r, 'Microsoft/Edge/Application/msedge.exe')]),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  const hit = candidates.find(p => existsSync(p));
  if (!hit) throw new Error('未找到 Chrome、Chromium 或 Edge，请安装浏览器或设置 HUPU_CHROME_BIN');
  return hit;
}

export function sanitizeConsoleError(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/hermes\.hupu\.com\/h\.gif/i.test(text)) return null;
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

class CdpClient {
  constructor(ws, debugPort, wsUrl, targetId = null) {
    this.ws = ws;
    this.debugPort = debugPort;
    this.wsUrl = wsUrl;
    this.targetId = targetId;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', event => {
      try {
        const msg = JSON.parse(String(event.data));
        if (typeof msg.id === 'number') {
          const entry = this.pending.get(msg.id);
          if (!entry) return;
          this.pending.delete(msg.id);
          if (msg.error) entry.reject(new Error(`CDP ${msg.error.message || JSON.stringify(msg.error)}`));
          else entry.resolve(msg.result || {});
        } else if (msg.method) {
          for (const fn of this.listeners) fn(msg.method, msg.params);
        }
      } catch { /* ignore */ }
    });
    ws.addEventListener('close', () => {
      for (const entry of this.pending.values()) entry.reject(new Error('CDP 连接已关闭'));
      this.pending.clear();
    });
  }
  static async connect(wsUrl, debugPort, targetId = null) {
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new Error('CDP WebSocket 连接超时')), 5000);
      ws.addEventListener('open', () => { clearTimeout(t); res(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(t); rej(new Error('CDP WebSocket 连接失败')); }, { once: true });
    });
    return new CdpClient(ws, debugPort, wsUrl, targetId);
  }
  onEvent(fn) { this.listeners.push(fn); }
  call(method, params = {}, timeoutMs = 10000) {
    if (this.ws.readyState !== WebSocket.OPEN) return Promise.reject(new Error('CDP 连接已关闭'));
    const id = ++this.nextId;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pending.delete(id); rej(new Error(`CDP ${method} 超时`)); }, timeoutMs);
      this.pending.set(id, { resolve: v => { clearTimeout(t); res(v); }, reject: e => { clearTimeout(t); rej(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function fetchJson(url, method = 'GET', timeoutMs = 1500) {
  const res = await fetch(url, { method, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function waitForJson(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try { return await fetchJson(url, 'GET', 1500); }
    catch (err) { lastErr = err; await new Promise(r => setTimeout(r, 200)); }
  }
  throw new Error(`Chrome DevTools 未就绪: ${lastErr?.message || lastErr}`);
}

function pickPageTarget(targets) {
  if (!Array.isArray(targets)) return null;
  const pages = targets.filter(t => t && t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string');
  return pages.find(t => typeof t.url === 'string' && (t.url.startsWith('http://') || t.url.startsWith('https://') || t.url === 'about:blank')) || pages[0] || null;
}

async function startOrReuseBrowser(loginDir, clearCookies, newTab = false) {
  const profileDir = join(loginDir, 'chrome-profile');
  const sessionFile = join(loginDir, 'browser-session.json');
  await mkdir(loginDir, { recursive: true, mode: 0o700 });
  await mkdir(profileDir, { recursive: true, mode: 0o700 });
  try {
    const info = JSON.parse(await readFile(sessionFile, 'utf8'));
    if (typeof info.port === 'number' && info.port > 0) {
      let page = null;
      if (newTab) {
        try { page = await fetchJson(`http://127.0.0.1:${info.port}/json/new?about:blank`, 'PUT', 2000); }
        catch { page = null; }
      }
      if (!page?.webSocketDebuggerUrl) {
        const targets = await fetchJson(`http://127.0.0.1:${info.port}/json/list`, 'GET', 1000);
        page = pickPageTarget(targets) || await fetchJson(`http://127.0.0.1:${info.port}/json/new?about:blank`, 'PUT', 2000);
      }
      if (page?.webSocketDebuggerUrl) {
        const client = await CdpClient.connect(page.webSocketDebuggerUrl, info.port, page.id || null);
        await client.call('Network.enable');
        if (clearCookies) await client.call('Network.clearBrowserCookies');
        return { child: null, client };
      }
    }
  } catch { await rm(sessionFile, { force: true }); }

  const port = await choosePort();
  const child = spawn(findChromeBinary(), [
    `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-sync', 'about:blank',
  ], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  try {
    await waitForJson(`http://127.0.0.1:${port}/json/version`);
    const page = pickPageTarget(await waitForJson(`http://127.0.0.1:${port}/json/list`));
    if (!page) throw new Error('Chrome 未提供页面 target');
    const client = await CdpClient.connect(page.webSocketDebuggerUrl, port, page.id || null);
    await client.call('Network.enable');
    if (clearCookies) await client.call('Network.clearBrowserCookies');
    await atomicWriteJson(sessionFile, { port, pid: child.pid ?? null });
    return { child, client };
  } catch (err) {
    try { child.kill(); } catch { /* ignore */ }
    throw err;
  }
}

async function openOnClient(client, targetUrl, cookies, probeCloudSave) {
  const crossSiteCompat = new URL(targetUrl).protocol === 'http:';
  const consoleErrors = [];
  const pushConsoleError = raw => {
    const cleaned = sanitizeConsoleError(raw);
    if (cleaned && !consoleErrors.includes(cleaned)) consoleErrors.push(cleaned);
  };
  await client.call('Runtime.enable');
  await client.call('Log.enable').catch(() => {});
  client.onEvent((method, params) => {
    if (method === 'Runtime.exceptionThrown') {
      pushConsoleError(params?.exceptionDetails?.exception?.description || params?.exceptionDetails?.text);
    } else if (method === 'Log.entryAdded' && params?.entry?.level === 'error') {
      pushConsoleError(params?.entry?.text);
    }
  });
  for (const cookie of cookies) {
    if (!isHupuDomain(cookie.domain) || !isCookieLive(cookie)) continue;
    const params = { name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path || '/' };
    if (crossSiteCompat) { params.secure = true; params.sameSite = 'None'; }
    else {
      if (typeof cookie.secure === 'boolean') params.secure = cookie.secure;
      if (['Strict', 'Lax', 'None'].includes(cookie.sameSite)) params.sameSite = cookie.sameSite;
    }
    if (typeof cookie.httpOnly === 'boolean') params.httpOnly = cookie.httpOnly;
    if (typeof cookie.expires === 'number' && cookie.expires > 0) params.expires = cookie.expires;
    await client.call('Network.setCookie', params);
  }
  await client.call('Page.enable');
  try { await client.call('Page.bringToFront'); } catch { /* ignore */ }
  const nav = await client.call('Page.navigate', { url: targetUrl });
  if (nav?.errorText) throw new Error(`打开页面失败: ${nav.errorText}`);
  const deadline = Date.now() + 15000;
  const targetBase = targetUrl.split('#', 1)[0];
  while (Date.now() < deadline) {
    const frame = (await client.call('Page.getFrameTree'))?.frameTree?.frame || {};
    const ready = (nav?.loaderId ? frame.loaderId === nav.loaderId && frame.url && frame.url !== 'about:blank' : (frame.url || '').split('#', 1)[0] === targetBase);
    if (ready) {
      const state = await client.call('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }).catch(() => null);
      if (state?.result?.value === 'complete') break;
    }
    await new Promise(r => setTimeout(r, 150));
  }

  let snapshot = null;
  const probeDeadline = Date.now() + 4000;
  while (Date.now() < probeDeadline) {
    const ev = await client.call('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(() => {
        const iframe = document.querySelector('iframe');
        let win = window, iframeLoaded = false;
        if (iframe) { try { if (iframe.contentWindow && iframe.contentDocument?.readyState === 'complete') { win = iframe.contentWindow; iframeLoaded = true; } } catch {} }
        const sdk = win.ColorboxAI ?? win.ShaperAI ?? window.ColorboxAI ?? window.ShaperAI;
        const sdkGlobal = (win.ColorboxAI || window.ColorboxAI) ? 'ColorboxAI' : ((win.ShaperAI || window.ShaperAI) ? 'ShaperAI' : null);
        let sdkVersion = win.__COLORBOX_AI_SDK_VERSION__ ?? window.__COLORBOX_AI_SDK_VERSION__ ?? null;
        if (!sdkVersion) {
          const doc = iframeLoaded && iframe?.contentDocument ? iframe.contentDocument : document;
          for (const s of doc.querySelectorAll('script[src]')) {
            const m = s.getAttribute('src')?.match(/colorbox-ai[_-]v?([0-9]+\\.[0-9]+\\.[0-9]+(?:-[A-Za-z0-9.]+)?)/);
            if (m) { sdkVersion = m[1]; break; }
          }
        }
        return { iframeExpected: Boolean(iframe), iframeLoaded, sdkDetected: Boolean(sdk), sdkGlobal, sdkVersion, cloudSaveAvailable: Boolean(sdk?.cloudSave?.load) };
      })()`,
    }).catch(() => null);
    snapshot = ev?.result?.value || null;
    if (snapshot?.sdkDetected && (!snapshot.iframeExpected || snapshot.iframeLoaded)) break;
    await new Promise(r => setTimeout(r, 250));
  }

  let cloudSaveLoad;
  if (probeCloudSave && snapshot?.cloudSaveAvailable) {
    const probed = await client.call('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const iframe = document.querySelector('iframe');
        let win = window;
        try { if (iframe?.contentWindow) win = iframe.contentWindow; } catch {}
        const sdk = win.ColorboxAI ?? win.ShaperAI ?? window.ColorboxAI ?? window.ShaperAI;
        const res = await sdk.cloudSave.load({ slot: 1 });
        return { code: Number(res?.code ?? 500), hasData: res?.data !== null && res?.data !== undefined && res?.data !== '', ...(res?.code !== 200 && res?.message ? { message: String(res.message) } : {}) };
      })()`,
    }, 8000).catch(err => ({ result: { value: { code: 500, hasData: false, message: err?.message || String(err) } } }));
    cloudSaveLoad = probed?.result?.value;
  }

  const { debugPort, wsUrl, targetId } = client;
  client.close();
  return {
    ok: true,
    action: 'open',
    authenticated: true,
    openedUrl: targetUrl,
    debugPort,
    ...(targetId ? { targetId } : {}),
    wsUrl,
    httpCookieCompat: crossSiteCompat,
    probe: {
      sdkDetected: Boolean(snapshot?.sdkDetected),
      sdkGlobal: snapshot?.sdkGlobal ?? null,
      sdkVersion: snapshot?.sdkVersion ?? null,
      iframeLoaded: Boolean(snapshot?.iframeLoaded),
      cloudSaveAvailable: Boolean(snapshot?.cloudSaveAvailable),
      ...(cloudSaveLoad ? { cloudSaveLoad } : {}),
      consoleErrors: consoleErrors.slice(0, 10),
    },
  };
}

export async function runSessionCommand(args, deps = {}) {
  const loginDir = resolveLoginDir();
  const cookiePath = join(loginDir, 'cookies.json');
  const fetchImpl = deps.fetchImpl || fetch;
  const cmd = args.command;

  if (cmd === 'clear') {
    await rm(join(loginDir, 'browser-session.json'), { force: true });
    await rm(cookiePath, { force: true });
    await rm(join(loginDir, 'chrome-profile'), { recursive: true, force: true });
    return { exitCode: 0, result: { ok: true, action: 'clear', authenticated: false, cleared: true } };
  }

  const checkStored = async () => {
    let record = null;
    try { record = await readCookieFile(cookiePath); }
    catch (err) { return { status: 'unauthenticated', reason: err.message, cookies: [] }; }
    const live = filterLiveHupuCookies(record);
    let hasMain = false;
    try { hasMain = hasAuthCookie(cookiesForUrl(live, 'https://www.hupu.com/')); } catch { hasMain = false; }
    if (!record || !hasMain) return { status: 'unauthenticated', reason: '未找到有效的本地虎扑登录凭证', cookies: [] };
    const verified = await verifyHupuSession(live, fetchImpl);
    return { status: verified.status, reason: verified.reason, cookies: live };
  };

  if (cmd === 'check') {
    const s = await checkStored();
    if (s.status === 'error') return { exitCode: 1, result: { ok: false, action: 'check', authenticated: false, verified: false, needsLogin: false, checkError: true, error: s.reason } };
    if (s.status !== 'ok') return { exitCode: 2, result: { ok: true, action: 'check', authenticated: false, verified: false, needsLogin: true, checkError: false, reason: s.reason } };
    return { exitCode: 0, result: { ok: true, action: 'check', authenticated: true, verified: true, needsLogin: false, checkError: false, cookieCount: s.cookies.length } };
  }

  const openUrl = args.openUrl ? validatePreviewOpenUrl(args.openUrl) : undefined;
  const probe = !args.noProbe;

  if (cmd === 'open') {
    if (!openUrl) throw new Error('open 命令必须提供 --url <previewUrl>');
    const s = await checkStored();
    if (s.status === 'error') return { exitCode: 1, result: { ok: false, action: 'open', authenticated: false, error: s.reason } };
    if (s.status !== 'ok') return { exitCode: 2, result: { ok: false, action: 'open', authenticated: false, needsLogin: true, reason: s.reason } };
    const { client } = await startOrReuseBrowser(loginDir, false, true);
    return { exitCode: 0, result: await openOnClient(client, openUrl, s.cookies, probe) };
  }

  if (cmd === 'login') {
    const timeout = args.timeout ?? 300;
    if (timeout < 10 || timeout > 1800) throw new Error('--timeout 必须在 10 到 1800 秒之间');
    if (!args.force) {
      const s = await checkStored();
      if (s.status === 'ok') {
        if (openUrl) {
          const { client } = await startOrReuseBrowser(loginDir, false, true);
          return { exitCode: 0, result: await openOnClient(client, openUrl, s.cookies, probe) };
        }
        return { exitCode: 0, result: { ok: true, action: 'login', authenticated: true, reused: true, verified: true, cookieCount: s.cookies.length } };
      }
    } else {
      await rm(cookiePath, { force: true });
    }
    const { child, client } = await startOrReuseBrowser(loginDir, Boolean(args.force));
    let keepOpen = false;
    try {
      await client.call('Page.enable');
      try { await client.call('Page.bringToFront'); } catch { /* ignore */ }
      await client.call('Page.navigate', { url: HUPU_LOGIN_URL });
      const deadline = Date.now() + timeout * 1000;
      while (Date.now() < deadline) {
        if (child && child.exitCode !== null) throw new Error('登录窗口已关闭');
        const pageUrl = (await client.call('Page.getFrameTree'))?.frameTree?.frame?.url || '';
        let parsed = null;
        try { parsed = new URL(pageUrl); } catch { /* ignore */ }
        const allCookies = (await client.call('Network.getAllCookies'))?.cookies || [];
        const hupuCookies = allCookies.filter(c => typeof c.domain === 'string' && isHupuDomain(c.domain));
        let okForPage = false;
        if (parsed && parsed.protocol === 'https:' && isHupuDomain(parsed.hostname) && parsed.hostname.toLowerCase() !== 'passport.hupu.com') {
          try { okForPage = hasAuthCookie(cookiesForUrl(hupuCookies, parsed.href)); } catch { okForPage = false; }
        }
        if (okForPage) {
          await atomicWriteJson(cookiePath, { version: 1, savedAt: new Date().toISOString(), source: 'hupu-login', cookies: hupuCookies });
          if (openUrl) {
            keepOpen = true;
            return { exitCode: 0, result: await openOnClient(client, openUrl, hupuCookies, probe) };
          }
          return { exitCode: 0, result: { ok: true, action: 'login', authenticated: true, reused: false, verified: true, cookieCount: hupuCookies.length } };
        }
        await new Promise(r => setTimeout(r, 800));
      }
      throw new Error('等待虎扑登录超时');
    } finally {
      if (!keepOpen) {
        client.close();
        if (child && child.exitCode === null) { try { child.kill('SIGTERM'); } catch { /* ignore */ } }
      }
    }
  }

  throw new Error(`未知子命令: ${cmd}（支持 check | login | open | clear）`);
}

const HELP_TEXT = `用法: node preview-session.mjs <command> [options]

Commands:
  check                               只读检查并向虎扑接口核验本地凭证（不拉起浏览器）
  open   --url <url> [--no-probe]     新开独立标签页注入登录态打开预览，并探活 SDK 与 cloudSave.load
  login  [--force] [--open-url <url>] [--no-probe] [--timeout 300]
                                      拉起独立 Chrome 登录虎扑并保存凭证（可顺带打开预览）
  clear                               清除本地凭证和独立 chrome-profile
`;

function parseCliArgs(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h') || argv[0] === 'help') {
    return { help: true };
  }
  const [command, ...rest] = argv;
  const parsed = { command, force: false, noProbe: false };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--force') parsed.force = true;
    else if (arg === '--no-probe') parsed.noProbe = true;
    else if ((arg === '--url' || arg === '--open-url') && rest[i + 1]) parsed.openUrl = rest[++i];
    else if (arg === '--timeout' && rest[i + 1]) parsed.timeout = Number(rest[++i]);
    else throw new Error(`未知或缺少参数值的选项: ${arg}`);
  }
  return parsed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cliArgs = parseCliArgs(process.argv.slice(2));
  if (cliArgs.help) {
    process.stdout.write(HELP_TEXT);
  } else {
    runSessionCommand(cliArgs)
      .then(({ exitCode, result }) => {
        const stream = exitCode === 1 ? process.stderr : process.stdout;
        stream.write(JSON.stringify(result) + '\n');
        process.exitCode = exitCode;
      })
      .catch(err => {
        process.stderr.write(JSON.stringify({ ok: false, authenticated: false, error: err instanceof Error ? err.message : String(err) }) + '\n');
        process.exitCode = 1;
      });
  }
}
