'use strict';
/* Fetches MediaInfo CLI (BSD-2-Clause, MediaArea) so users do not have to install anything.
   Used by scripts/fetch-mediainfo.js at build time and by the "Download" button in Settings. */
const fs = require('fs'), os = require('os'), path = require('path'), https = require('https');
const { execFile } = require('child_process');

const FALLBACK = ['25.09', '25.07', '25.04'];

function get(url, hops = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, { timeout: 30000, headers: { 'User-Agent': 'NNES' } }, r => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location && hops > 0) { r.resume(); return resolve(get(new URL(r.headers.location, url).href, hops - 1)); }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error('HTTP ' + r.statusCode)); }
      const parts = []; r.on('data', d => parts.push(d)); r.on('end', () => resolve(Buffer.concat(parts)));
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('timeout')); });
  });
}

async function latestVersions() {
  const out = [];
  try {
    const html = (await get('https://mediaarea.net/en/MediaInfo/Download/Windows')).toString();
    const vs = [...new Set([...html.matchAll(/MediaInfo_CLI_(\d+\.\d+(?:\.\d+)?)_Windows_x64\.zip/g)].map(m => m[1]))];
    vs.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    out.push(...vs);
  } catch { /* page unreachable: use the pinned fallbacks */ }
  return [...out, ...FALLBACK.filter(v => !out.includes(v))];
}

const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true }, e => (e ? rej(e) : res())));
async function extractZip(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  try { await run('tar', ['-xf', zip, '-C', dest]); }            // bsdtar ships with Windows 10/11
  catch { await run('unzip', ['-o', zip, '-d', dest]); }
}
function findFile(dir, name) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
    else if (e.name.toLowerCase() === name.toLowerCase()) return p;
  }
  return null;
}

// Downloads and unpacks into destDir; returns the path to MediaInfo.exe
async function installMediaInfo(destDir, log = () => {}) {
  let lastErr;
  for (const v of await latestVersions()) {
    const url = `https://mediaarea.net/download/binary/mediainfo/${v}/MediaInfo_CLI_${v}_Windows_x64.zip`;
    try {
      log(`Downloading MediaInfo ${v}...`);
      const buf = await get(url);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nnes-mi-')), zip = path.join(tmp, 'mi.zip');
      fs.writeFileSync(zip, buf);
      await extractZip(zip, path.join(tmp, 'x'));
      const exe = findFile(path.join(tmp, 'x'), 'MediaInfo.exe');
      if (!exe) throw new Error('MediaInfo.exe not found in the download');
      fs.mkdirSync(destDir, { recursive: true });
      for (const f of fs.readdirSync(path.dirname(exe))) fs.copyFileSync(path.join(path.dirname(exe), f), path.join(destDir, f));
      fs.rmSync(tmp, { recursive: true, force: true });
      return path.join(destDir, 'MediaInfo.exe');
    } catch (e) { lastErr = e; }
  }
  throw new Error('Could not download MediaInfo (' + (lastErr ? lastErr.message : 'no version found') + '). Download "MediaInfo CLI" for Windows from mediaarea.net and put MediaInfo.exe in the folder given in Settings.');
}

/* FFmpeg (LGPL build, BtbN) for EAC3 conversion and aria2 (GPL) for torrents: downloaded only when the user asks. */
const EXTRA = {
  ffmpeg: { url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl.zip', files: ['ffmpeg.exe', 'ffprobe.exe'] },
  aria2: { url: 'https://github.com/aria2/aria2/releases/download/release-1.37.0/aria2-1.37.0-win-64bit-build1.zip', files: ['aria2c.exe'] }
};
async function installExtra(name, destDir) {
  const x = EXTRA[name];
  if (!x) throw new Error('Unknown tool');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nnes-dl-')), zip = path.join(tmp, 'a.zip');
  try {
    fs.writeFileSync(zip, await get(x.url));
    await extractZip(zip, path.join(tmp, 'x'));
    fs.mkdirSync(destDir, { recursive: true });
    for (const f of x.files) { const p = findFile(path.join(tmp, 'x'), f); if (!p) throw new Error(f + ' not found in the download'); fs.copyFileSync(p, path.join(destDir, f)); }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

module.exports = { installExtra, installMediaInfo, extractZip, findFile };
