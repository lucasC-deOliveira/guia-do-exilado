'use strict';
/** Build import (PoB2 XML, export code or pobb.in link), saved as XML in the app's builds folder. */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MAX_POBBIN_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_XML_BYTES = 20 * 1024 * 1024;
const ALLOWED_POBBIN_HOSTS = new Set(['pobb.in', 'www.pobb.in']);

async function fetchPobbinXml(rawUrl) {
  let current;
  try {
    current = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid pobb.in URL');
  }
  if (current.protocol !== 'https:') {
    throw new Error('Only https://pobb.in URLs are supported');
  }
  if (!ALLOWED_POBBIN_HOSTS.has(current.hostname.toLowerCase())) {
    throw new Error(`Host '${current.hostname}' is not allowed; expected pobb.in`);
  }
  let cleanPath = current.pathname.replace(/^\/+|\/+$/g, '');
  if (!cleanPath) throw new Error('Missing build ID in pobb.in URL');
  if (!cleanPath.endsWith('/raw')) cleanPath = `${cleanPath}/raw`;

  let targetUrl = `https://pobb.in/${cleanPath}`;
  for (let hops = 0; hops < 4; hops++) {
    const resp = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: { 'User-Agent': 'GuiaDoExilado-PoB/1.0' },
      signal: AbortSignal.timeout(10000),
    });

    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) throw new Error(`HTTP ${resp.status} redirect without location`);
      const nextUrl = new URL(loc, targetUrl);
      if (nextUrl.protocol !== 'https:' || !ALLOWED_POBBIN_HOSTS.has(nextUrl.hostname.toLowerCase())) {
        throw new Error(`Redirect to disallowed host blocked: ${nextUrl.hostname || loc}`);
      }
      targetUrl = nextUrl.toString();
      continue;
    }

    if (!resp.ok) {
      throw new Error(`pobb.in responded with HTTP ${resp.status}`);
    }

    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength > MAX_POBBIN_BYTES) {
      throw new Error('Downloaded pobb.in payload exceeds 5 MB limit');
    }
    return Buffer.from(arrayBuf).toString('utf8');
  }
  throw new Error('Too many redirects from pobb.in');
}

function decodePobCode(code) {
  const compact = String(code || '').replace(/\s+/g, '');
  if (!compact) throw new Error('PoB export code is empty');
  let normalized = compact.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/=]+$/.test(normalized)) {
    throw new Error('Invalid characters in PoB export code');
  }
  const pad = (4 - (normalized.length % 4)) % 4;
  if (pad) normalized += '='.repeat(pad);

  const raw = Buffer.from(normalized, 'base64');
  const xmlBuf = zlib.inflateSync(raw, { maxOutputLength: MAX_IMPORT_XML_BYTES });
  return xmlBuf.toString('utf8');
}

function decodeXmlAttr(val) {
  return String(val || '')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAndExtractBuildMeta(xmlText) {
  const stripped = String(xmlText || '').trim();
  const rootMatch = stripped.match(/^\s*(?:<\?xml[\s\S]*?\?>\s*)?<([A-Za-z_][\w:-]*)\b/);
  const rawTag = rootMatch ? rootMatch[1].split(':').pop() : '';
  if (rawTag !== 'PathOfBuilding' && rawTag !== 'PathOfBuilding2') {
    throw new Error(`Invalid PoB XML root element: ${rawTag || 'unknown'}`);
  }
  if (!new RegExp(`</(?:[A-Za-z_][\\w:-]*:)?${rawTag}>\\s*$`).test(stripped)) {
    throw new Error(`Malformed PoB XML: missing closing </${rawTag}>`);
  }

  const buildTagMatch = stripped.match(/<Build\b([^>]*)\/?>/i);
  const attrsText = buildTagMatch?.[1] || '';
  const readAttr = (name) => {
    const m = attrsText.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
    return decodeXmlAttr((m?.[1] ?? m?.[2] ?? '').trim());
  };

  const className = readAttr('className');
  const ascendancy = readAttr('ascendClassName');
  const level = readAttr('level');
  const mainSocketGroup = readAttr('mainSocketGroup');
  const targetVersion = readAttr('targetVersion');
  const displayClass = ascendancy && ascendancy.toLowerCase() !== 'none' ? ascendancy : className;
  const parts = [displayClass, level ? `Lv ${level}` : ''].filter(Boolean);
  const suggestedName = parts.length ? parts.join(' · ') : 'Imported PoB2 Build';

  return {
    xmlBytes: Buffer.from(stripped, 'utf8'),
    meta: {
      className,
      ascendClassName: ascendancy,
      level,
      mainSocketGroup,
      targetVersion,
      suggestedName,
    },
  };
}

function atomicWriteBytes(destPath, data) {
  const resolved = path.resolve(destPath);
  const dir = path.dirname(resolved);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.pob-import-${process.pid}-${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, resolved);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      /* ignore */
    }
    throw err;
  }
  return resolved;
}

async function importPobCode(rawInput, destPath = '') {
  const input = String(rawInput || '').trim();
  if (!input) {
    throw new Error('No PoB2 code, XML, or pobb.in link was provided.');
  }

  let sourceKind = 'code';
  let xmlText = '';
  if (/^https?:\/\//i.test(input)) {
    sourceKind = 'pobbin';
    xmlText = await fetchPobbinXml(input);
  } else if (input.startsWith('<')) {
    sourceKind = 'xml';
    xmlText = input;
  } else {
    sourceKind = 'code';
    xmlText = decodePobCode(input);
  }

  const { xmlBytes, meta } = parseAndExtractBuildMeta(xmlText);
  const result = {
    xml_path: '',
    bytes: xmlBytes.length,
    source_kind: sourceKind,
    meta,
  };
  const cleanDest = String(destPath || '').trim();
  if (cleanDest) {
    result.xml_path = atomicWriteBytes(cleanDest, xmlBytes);
  } else {
    result.xml = xmlBytes.toString('utf8');
  }
  return result;
}

function pobBinLaunchUri(source) {
  try {
    const url = new URL(source);
    if (url.protocol !== 'https:' || !ALLOWED_POBBIN_HOSTS.has(url.hostname) ||
        url.username || url.password || url.port) return null;
    const match = /^\/([\w-]{1,128})(?:\/raw)?\/?$/.exec(url.pathname);
    return match ? `pob2://pobbin/${match[1]}` : null;
  } catch {
    return null;
  }
}

async function publishPobCode(code, request = fetch) {
  const response = await request('https://pobb.in/pob/', {
    method: 'POST',
    body: code,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`pobb.in returned HTTP ${response.status}`);
  const id = (await response.text()).trim();
  if (!/^[\w-]{1,128}$/.test(id)) throw new Error('Invalid pobb.in build ID');
  return `pob2://pobbin/${id}`;
}

module.exports = { importPobCode, pobBinLaunchUri, publishPobCode };
