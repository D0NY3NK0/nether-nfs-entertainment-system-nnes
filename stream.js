'use strict';
/* Local streaming: serves files that NNES reads over NFS as http://127.0.0.1:<port>/s/<token>/<name> with Range support, so any
   player (VLC, MPC-HC, mpv...) can play and seek without an NFS client. Loopback only, one random token per file and play. */
const http = require('http'), crypto = require('crypto');

const MIME = { mkv: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', wmv: 'video/x-ms-wmv',
  ts: 'video/mp2t', webm: 'video/webm', srt: 'application/x-subrip', vtt: 'text/vtt', ass: 'text/x-ssa', ssa: 'text/x-ssa', sub: 'text/plain' };
const mimeOf = name => MIME[String(name).slice(String(name).lastIndexOf('.') + 1).toLowerCase()] || 'application/octet-stream';
const CHUNK = 1024 * 1024, MAX_TOKENS = 500;

// "bytes=a-b" | "bytes=a-" | "bytes=-n"  ->  [start, end] or null (not satisfiable) or undefined (no/ignored range)
function parseRange(h, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(h || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return undefined;
  let a, b;
  if (m[1] === '') { const n = +m[2]; if (!n) return null; a = Math.max(0, size - n); b = size - 1; }
  else { a = +m[1]; b = m[2] === '' ? size - 1 : Math.min(+m[2], size - 1); }
  return a > b || a >= size ? null : [a, b];
}

function make(log = () => {}) {
  let server = null, port = 0;
  const tokens = new Map();

  async function handle(req, res) {
    const m = /^\/s\/([0-9a-f]{32})\/[^/]*$/.exec((req.url || '').split('?')[0]);
    const entry = m && tokens.get(m[1]);
    // The Host check stops a web page from reaching this server through DNS tricks
    if (!entry || !/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host || '')) { res.writeHead(404); return res.end(); }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    let src;
    log(`${req.method} ${req.url.slice(0, 80)} range=${req.headers.range || '-'} ua=${(req.headers['user-agent'] || '-').slice(0, 40)}`);
    try { src = await entry.open(); } catch (e) { log('open failed: ' + e.message); res.writeHead(502, { 'Content-Type': 'text/plain' }); return res.end('Cannot read the file from the server: ' + e.message); }
    let closed = false; res.on('close', () => { closed = true; });
    try {
      const size = src.size, r = parseRange(req.headers.range, size);
      const head = { 'Content-Type': entry.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
      if (r === null) { res.writeHead(416, { ...head, 'Content-Range': `bytes */${size}` }); return res.end(); }
      const [a, b] = r || [0, size - 1];
      if (r) { res.writeHead(206, { ...head, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 }); }
      else res.writeHead(200, { ...head, 'Content-Length': size });
      if (req.method === 'HEAD' || size === 0) return res.end();
      let pos = a;
      while (pos <= b && !closed) {
        const buf = await src.read(pos, Math.min(CHUNK, b - pos + 1));
        if (!buf.length) break;
        pos += buf.length;
        if (!res.write(buf) && !closed) await new Promise(ok => { const d = () => { res.off('drain', d); res.off('close', d); ok(); }; res.on('drain', d); res.on('close', d); });
      }
      res.end();
    } catch (e) { log('read failed: ' + e.message); res.destroy(); }      // mid-stream failure: cut the connection so the player notices
    finally { try { src.close(); } catch { /* already closed */ } }
  }

  return {
    async start() {
      if (server) return port;
      server = http.createServer((q, s) => { handle(q, s).catch(() => { try { s.destroy(); } catch { /* gone */ } }); });
      await new Promise((ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', ok); });
      port = server.address().port; return port;
    },
    // entry: { open: async () => ({ size, read(offset, len) -> Buffer, close() }), mime }
    url(entry, name) {
      if (!server) throw new Error('Stream server not started');
      const t = crypto.randomBytes(16).toString('hex');
      tokens.set(t, entry); if (tokens.size > MAX_TOKENS) tokens.delete(tokens.keys().next().value);
      return `http://127.0.0.1:${port}/s/${t}/${encodeURIComponent(name)}`;
    },
    clear() { tokens.clear(); },
    stop() { tokens.clear(); if (server) { server.close(); server.closeAllConnections && server.closeAllConnections(); server = null; } }
  };
}
module.exports = { make, mimeOf, parseRange };
