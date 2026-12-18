'use strict';
/* OpenSubtitles.com REST API v1 client. Searching is free; every /download uses one unit of the daily quota.
   `request` is injectable so tests can run against a local mock. Nothing here touches the disk. */
const https = require('https'), http = require('http');

const HOST_OK = /^[a-z0-9.-]+\.opensubtitles\.com$/i;        // the login reply names the host to use; never send the key anywhere else
const LANGS = require('./renderer/langs.js').fromOs;               // API language code -> NNES language key

class OsError extends Error { constructor(msg, code, extra) { super(msg); this.code = code; Object.assign(this, extra); } }

function rawRequest(method, url, { headers = {}, body } = {}, hops = 0) {
  return new Promise((resolve, reject) => {
    const u = new URL(url), mod = u.protocol === 'http:' ? http : https;
    const req = mod.request(u, { method, headers, timeout: 25000 }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 3) {
        res.resume();
        const to = new URL(res.headers.location, u);
        // Same server (for example the API normalising the query string): repeat the request WITH its headers, or the key goes missing and
        // the API answers 403. Another server (the download link): plain GET with only the User-Agent, so the key never leaves OpenSubtitles.
        if (to.host === u.host) {
          const keep = [307, 308].includes(res.statusCode) || method === 'GET';
          return resolve(rawRequest(keep ? method : 'GET', to.toString(), keep ? { headers, body } : { headers: Object.fromEntries(Object.entries(headers).filter(([k]) => !/^content-/i.test(k))) }, hops + 1));
        }
        return resolve(rawRequest('GET', to.toString(), { headers: { 'User-Agent': headers['User-Agent'] } }, hops + 1));
      }
      const c = []; res.on('data', d => c.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
    });
    req.on('timeout', () => req.destroy(new Error('OpenSubtitles did not answer in time')));
    req.on('error', e => reject(new OsError('Cannot reach OpenSubtitles: ' + e.message, 'net')));
    if (body) req.write(body);
    req.end();
  });
}

/* OpenSubtitles "moviehash": file size + 64-bit little-endian sum of the first and last 64 KiB, as 16 hex digits.
   `src` = { size, read(offset, length) -> Buffer }. */
async function movieHash(src) {
  const CH = 65536;
  if (src.size < CH * 2) return null;                          // the API needs files of at least 128 KiB
  let h = BigInt(src.size);
  for (const off of [0, src.size - CH]) {
    const b = await src.read(off, CH);
    if (b.length !== CH) return null;
    for (let i = 0; i < CH; i += 8) h = (h + b.readBigUInt64LE(i)) & 0xFFFFFFFFFFFFFFFFn;
  }
  return h.toString(16).padStart(16, '0');
}

// season / episode out of a file name: S01E02, 1x02, "Season 1 Episode 2", or a leading number ("02 Title")
function epOf(name) {
  const b = String(name).replace(/\.[^.]+$/, '');
  let m = /s(\d{1,2})[ ._-]?e(\d{1,3})/i.exec(b) || /\b(\d{1,2})x(\d{2,3})\b/i.exec(b);
  if (m) return { season: +m[1], episode: +m[2] };
  m = /season[ ._-]?(\d{1,2}).*?episode[ ._-]?(\d{1,3})/i.exec(b);
  if (m) return { season: +m[1], episode: +m[2] };
  m = /^(\d{1,3})[ ._-]+\D/.exec(b);
  return m ? { season: 1, episode: +m[1] } : null;
}

const tokens = s => String(s || '').toLowerCase().replace(/\.[^.]+$/, '').split(/[^a-z0-9]+/).filter(t => t.length > 1);
function similarity(a, b) {
  const x = new Set(tokens(a)), y = tokens(b); if (!x.size || !y.length) return 0;
  return y.filter(t => x.has(t)).length / Math.max(x.size, y.length);
}

// best subtitle first: exact file match (hash), then similar release name, then trusted/popular; machine translations last
function rank(list, videoName) {
  const score = c => (c.hash ? 1000 : 0) + similarity(videoName, c.release || c.fileName) * 100 + (c.trusted ? 30 : 0)
    + Math.min(c.downloads || 0, 100000) / 1000 + (c.rating || 0) * 2 - (c.machine ? 200 : 0) - (c.hi ? 15 : 0) - (c.foreignOnly ? 300 : 0);
  return list.map(c => ({ ...c, score: Math.round(score(c) * 10) / 10 })).sort((a, b) => b.score - a.score);
}

// subtitle bytes -> UTF-8 text. Old Croatian files are often Windows-1250.
function decodeSub(buf) {
  if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) buf = buf.subarray(3);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch {
    // Croatian files come as Windows-1250 (s caron 0x9A, z caron 0x9E) or ISO-8859-2 (0xB9, 0xBE). Those bytes are control codes in the other set, so counting them tells which it is.
    let w = 0, l = 0; for (const b of buf) { if (b === 0x8A || b === 0x8E || b === 0x9A || b === 0x9E) w++; else if (b === 0xA9 || b === 0xAE || b === 0xB9 || b === 0xBE) l++; }
    text = new TextDecoder(l > w ? 'iso-8859-2' : 'windows-1250').decode(buf);
  }
  if (!/-->/.test(text) || text.length > 3e6) throw new OsError('The downloaded file does not look like a subtitle', 'format');
  return text;
}

function make({ apiKey, version = '1', base = 'https://api.opensubtitles.com', request = rawRequest, gap = 300, log = () => {} }) {
  const UA = 'NNES v' + version;
  let host = base, last = 0, lastUrl = '';
  const hdr = (token, json) => ({ 'Api-Key': apiKey, 'User-Agent': UA, Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) });
  const pace = async () => { const w = last + gap - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); last = Date.now(); };   // the API allows 40 requests per 10 s
  const json = r => { try { return JSON.parse(r.body.toString('utf8')); } catch { return {}; } };
  function fail(r, what) {
    const j = json(r), msg = j.message || j.error || '';
    log(`${what}: HTTP ${r.status} ${r.body.toString('utf8').slice(0, 300).replace(/\s+/g, ' ')} | request: ${lastUrl}`);       // the URL and reply only; headers (the API key) are never logged
    if (r.status === 401) return new OsError('OpenSubtitles refused the login or API key' + (msg ? ': ' + msg : ''), 'auth');
    if (r.status === 403) return new OsError(`OpenSubtitles did not recognise the API key during ${what} (HTTP 403${msg ? ': ' + msg : ''}). The Api-Key header must hold the key of your consumer (opensubtitles.com/consumers), not your password or login token. Press Test in Settings to compare the key's length and first and last characters.`, 'auth');
    if (r.status === 406) return new OsError('OpenSubtitles daily download limit reached' + (msg ? ' (' + msg + ')' : ''), 'quota', { resetAt: j.reset_time_utc || null, remaining: 0 });
    if (r.status === 429) return new OsError('OpenSubtitles asked us to slow down. Try again in a minute.', 'rate');
    return new OsError(`OpenSubtitles ${what} failed (HTTP ${r.status}${msg ? ': ' + msg : ''})`, 'http');
  }

  return {
    async login(username, password) {
      await pace();
      const r = await request('POST', host + '/api/v1/login', { headers: hdr(null, true), body: JSON.stringify({ username, password }) });
      if (r.status !== 200) throw fail(r, 'login');
      const j = json(r); if (!j.token) throw new OsError('OpenSubtitles login gave no token', 'auth');
      if (j.base_url && HOST_OK.test(String(j.base_url).replace(/^https?:\/\//, ''))) host = 'https://' + String(j.base_url).replace(/^https?:\/\//, '');
      const u = j.user || {};
      return { token: j.token, baseUrl: host, allowed: u.allowed_downloads ?? null, vip: !!u.vip, level: u.level || null };
    },
    // Free checks, no download quota: is the API key accepted, and (with a login token) what does the account allow?
    async check(token) {
      await pace();
      // a real (free) search: the info endpoints do not check the key, so they would say "fine" for a wrong key
      lastUrl = '/api/v1/subtitles?imdb_id=133093&languages=en';
      const r = await request('GET', host + lastUrl, { headers: hdr(null) });
      if (r.status !== 200) throw fail(r, 'the API key check');
      let user = null;
      if (token) {
        await pace();
        const u = await request('GET', host + '/api/v1/infos/user', { headers: hdr(token) });
        if (u.status !== 200) throw fail(u, 'the account check');
        const j = json(u), d = j.data || j;
        user = { allowed: d.allowed_downloads ?? null, remaining: d.remaining_downloads ?? null, level: d.level || null, vip: !!d.vip };
      }
      return { keyOk: true, user };
    },
    useHost(h) { if (HOST_OK.test(String(h || '').replace(/^https?:\/\//, ''))) host = 'https://' + String(h).replace(/^https?:\/\//, ''); },
    // params: imdb_id (digits), query, year, type, parent_imdb_id, season_number, episode_number, moviehash, languages
    async search(params, token) {
      await pace();
      const q = Object.keys(params).filter(k => params[k] !== undefined && params[k] !== null && params[k] !== '').sort().map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(params[k]).toLowerCase()).replace(/%2C/gi, ',')).join('&');     // commas stay literal, as the API's own examples show
      lastUrl = '/api/v1/subtitles?' + q;
      const r = await request('GET', host + lastUrl, { headers: hdr(token) });
      if (r.status !== 200) throw fail(r, 'search');
      return (json(r).data || []).map(d => {
        const a = d.attributes || {}, f = (a.files || [])[0] || {};
        return { id: a.subtitle_id || d.id, fileId: f.file_id, fileName: f.file_name || '', release: a.release || '', language: a.language, group: LANGS[a.language] || null,
          downloads: a.download_count || 0, rating: a.ratings || 0, votes: a.votes || 0, hi: !!a.hearing_impaired, hash: !!a.moviehash_match,
          trusted: !!a.from_trusted, machine: !!(a.machine_translated || a.ai_translated), foreignOnly: !!a.foreign_parts_only, fps: a.fps || null, uploader: (a.uploader || {}).name || '' };
      }).filter(c => c.fileId && c.group);
    },
    // one download = one unit of quota. Returns { data: Buffer, fileName, remaining, resetAt }
    async download(fileId, token) {
      await pace();
      lastUrl = '/api/v1/download';
      const r = await request('POST', host + '/api/v1/download', { headers: hdr(token, true), body: JSON.stringify({ file_id: +fileId, sub_format: 'srt' }) });
      if (r.status !== 200) throw fail(r, 'download');
      const j = json(r); if (!j.link) throw new OsError('OpenSubtitles gave no download link' + (j.message ? ': ' + j.message : ''), 'http');
      const got = { fileName: j.file_name || '', remaining: Number.isFinite(j.remaining) ? j.remaining : null, resetAt: j.reset_time_utc || null };
      const f = await request('GET', j.link, { headers: { 'User-Agent': UA } });
      if (f.status !== 200 || !f.body.length) throw new OsError('The download link failed (HTTP ' + f.status + '). The download was counted.', 'http', got);
      return { data: f.body, ...got };
    }
  };
}
module.exports = { rawRequest, make, movieHash, epOf, rank, decodeSub, similarity, OsError, LANGS };
