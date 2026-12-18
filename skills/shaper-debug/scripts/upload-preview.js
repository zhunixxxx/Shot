#!/usr/bin/env node
/**
 * 打包本地 H5 产物（或单个 HTML/ZIP 文件），通过 Shaper MCP 端点上传校验并生成最新预览链接。
 *
 * 用法：
 *   node skills/shaper-debug/scripts/upload-preview.js [--source <目录|index.html|包.zip>] [--project-id <appId>]
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const SKIP_DIRS = new Set(['.git', 'node_modules', 'skills', 'activity', '__MACOSX', '__pycache__', '.material-library']);
const SKIP_FILES = new Set(['.DS_Store', 'Thumbs.db', 'credentials.json', 'activity.json', 'debug-context.json', 'debug-logs.json']);
const SKIP_EXTS = new Set(['.zip', '.pyc', '.map']);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >>> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time: time & 0xffff, date: day & 0xffff };
}

function collectZipFiles(rootDir) {
  const files = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name);
        continue;
      }
      if (!entry.isFile()) continue;
      if (SKIP_FILES.has(entry.name)) continue;
      if (SKIP_EXTS.has(path.extname(entry.name).toLowerCase())) continue;
      const abs = path.join(dir, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      files.push({ name, buffer: fs.readFileSync(abs), date: fs.statSync(abs).mtime });
    }
  };
  walk(rootDir, '');
  return files;
}

function buildZipBuffer(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const data = zlib.deflateRawSync(file.buffer, { level: 9 });
    const crc = crc32(file.buffer);
    const { time, date } = dosDateTime(file.date);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(file.buffer.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(file.buffer.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, centralDir, eocd]);
}

function parseOptions(argv) {
  const result = {};
  const allowed = new Set(['source', 'project-id', 'help']);
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i];
    if (!raw.startsWith('--')) throw new Error(`不支持的参数：${raw}`);
    const key = raw.slice(2);
    if (!allowed.has(key)) throw new Error(`不支持的参数：${raw}`);
    if (key === 'help') {
      result.help = true;
    } else {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`参数 --${key} 缺少值`);
      result[key] = argv[++i];
    }
  }
  return result;
}

function resolveUploadSource(root, explicitSource) {
  let targetPath;
  if (explicitSource) {
    targetPath = path.resolve(process.cwd(), explicitSource);
    if (!fs.existsSync(targetPath)) throw new Error(`找不到上传源：${targetPath}`);
  } else {
    const h5Index = path.join(root, 'h5', 'index.html');
    const distIndex = path.join(root, 'dist', 'index.html');
    const rootIndex = path.join(root, 'index.html');
    if (fs.existsSync(h5Index)) targetPath = path.join(root, 'h5');
    else if (fs.existsSync(distIndex)) targetPath = path.join(root, 'dist');
    else if (fs.existsSync(rootIndex)) targetPath = root;
    else throw new Error('未找到 h5/index.html、dist/index.html 或 index.html，请通过 --source 指定目录、HTML 或 ZIP 文件');
  }

  const stat = fs.statSync(targetPath);
  if (stat.isDirectory()) {
    const files = collectZipFiles(targetPath);
    if (!files.some((item) => item.name === 'index.html')) {
      throw new Error(`目录 ${targetPath} 根目录缺少 index.html`);
    }
    return {
      filename: 'shaper-preview.zip',
      mimeType: 'application/zip',
      content: buildZipBuffer(files),
      sourcePath: targetPath,
      fileCount: files.length,
    };
  }

  const ext = path.extname(targetPath).toLowerCase();
  if (ext === '.html' || ext === '.htm') {
    return {
      filename: 'index.html',
      mimeType: 'text/html',
      content: fs.readFileSync(targetPath),
      sourcePath: targetPath,
      fileCount: 1,
    };
  }
  if (ext === '.zip') {
    return {
      filename: path.basename(targetPath),
      mimeType: 'application/zip',
      content: fs.readFileSync(targetPath),
      sourcePath: targetPath,
      fileCount: null,
    };
  }
  throw new Error('仅支持目录、.html/.htm 或 .zip 文件作为 --source');
}

async function callMcpTool(endpointUrl, headers, name, args, id) {
  const response = await fetch(endpointUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.timeout(60000),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`HTTP ${response.status}：Shaper 上传接口暂不可用`);
  }
  if (!response.ok || payload.error) {
    throw new Error((payload.error && payload.error.message) || `HTTP ${response.status}：${name} 调用失败`);
  }
  const text = payload.result && payload.result.content && payload.result.content[0] && payload.result.content[0].text;
  let data = {};
  if (typeof text === 'string') {
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
  }
  if (payload.result && payload.result.isError) {
    const msg = data.message || data.code || `${name} 执行失败`;
    const err = new Error(msg);
    err.code = data.code || 'SHAPER_TOOL_FAILED';
    err.detail = data;
    throw err;
  }
  return data;
}

const TRANSMIT_V3_ORIGIN = 'https://games.mobileapi.hupu.com';

function buildAppPreviewUrl(previewUrl, fullscreen = 1) {
  if (!previewUrl) return null;
  try {
    const normalized = new URL(previewUrl);
    if (normalized.protocol !== 'http:' && normalized.protocol !== 'https:') return null;
    const schema = `huputiyu://webview/openencodeurl?fullscreen=${fullscreen}&url=${encodeURIComponent(normalized.href)}`;
    const launchUrl = new URL('/s', TRANSMIT_V3_ORIGIN);
    launchUrl.searchParams.set('u', 'transmitV3');
    launchUrl.searchParams.set('biz_code', 'default');
    launchUrl.searchParams.set('schema', schema);
    return launchUrl.href;
  } catch {
    return null;
  }
}

async function main() {
  const flags = parseOptions(process.argv.slice(2));
  if (flags.help) {
    console.log('用法：upload-preview.js [--source <目录|index.html|包.zip>] [--project-id <appId>]');
    return;
  }

  const root = path.resolve(__dirname, '../../..');
  const credentials = JSON.parse(fs.readFileSync(path.join(root, 'credentials.json'), 'utf8'));
  const activity = fs.existsSync(path.join(root, 'activity.json'))
    ? JSON.parse(fs.readFileSync(path.join(root, 'activity.json'), 'utf8'))
    : {};
  const projectId = flags['project-id'] || activity.activityId;
  const base = credentials.aiGameServerUrl || credentials.shaperServerUrl;
  const token = process.env.SHAPER_AUTH_TOKEN || credentials.authorizationToken || credentials.shaperToken;
  if (!projectId || !base || !token) {
    throw new Error('工作区缺少项目绑定或授权凭据（activity.json / credentials.json），请回 Shaper 重新下载技能包');
  }

  const source = resolveUploadSource(root, flags.source);
  const sha256 = crypto.createHash('sha256').update(source.content).digest('hex');
  const requestKey = `preview-${sha256.slice(0, 16)}-${Date.now().toString(36)}`;
  const mcpUrl = new URL('/api/v1/mcp/shaper', base).href;
  const mcpHeaders = { 'x-shaper-token': token, 'x-shaper-project-id': projectId };

  const prepared = await callMcpTool(mcpUrl, mcpHeaders, 'upload_prepare', {
    filename: source.filename,
    sha256,
    requestKey,
  }, 1);
  if (!prepared.uploadId) {
    throw new Error('upload_prepare 未返回 uploadId');
  }

  if (prepared.status === 'pending' && prepared.uploadUrl) {
    const form = new FormData();
    form.append(prepared.multipartField || 'file', new Blob([source.content], { type: source.mimeType }), source.filename);
    const uploadResponse = await fetch(prepared.uploadUrl, {
      method: prepared.method || 'POST',
      body: form,
      signal: AbortSignal.timeout(120000),
    });
    const uploadText = await uploadResponse.text();
    let uploadPayload = {};
    try { uploadPayload = JSON.parse(uploadText); } catch {}
    if (!uploadResponse.ok) {
      throw new Error(uploadPayload.message || uploadPayload.code || `源包上传失败（HTTP ${uploadResponse.status}）`);
    }
  }

  const completed = await callMcpTool(mcpUrl, mcpHeaders, 'upload_complete', {
    uploadId: prepared.uploadId,
  }, 2);
  const validation = completed.validation || null;
  const decision = validation && validation.data && validation.data.decision;
  const blocked = Boolean((validation && validation.validationStatus === 'failed') || decision === 'blocked');

  const summary = {
    ok: !blocked,
    projectId: completed.projectId || projectId,
    versionId: completed.versionId || null,
    uploadId: completed.uploadId || prepared.uploadId,
    previewUrl: completed.previewUrl || null,
    appPreviewUrl: completed.appPreviewUrl || buildAppPreviewUrl(completed.previewUrl),
    expiresInSeconds: completed.expiresInSeconds || null,
    validation: validation
      ? {
          status: validation.status || null,
          validationStatus: validation.validationStatus || null,
          decision: decision || null,
          summary: (validation.data && validation.data.summary) || null,
          findings: (validation.data && validation.data.findings) || [],
        }
      : null,
  };

  console.log(JSON.stringify(summary, null, 2));
  if (blocked) {
    process.exitCode = 2;
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, code: error.code || 'UPLOAD_PREVIEW_FAILED', message: error.message }, null, 2));
  process.exitCode = 1;
});
