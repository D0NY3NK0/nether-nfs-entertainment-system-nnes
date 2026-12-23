'use strict';
/* Rotten Tomatoes audience score (Popcornmeter) through MDBList, with the person's own key. Looked up by IMDb id and
   cached for 7 days, which is the longest MDBList allows for personal use. */
const https = require('https');
const { tier, variants } = require('./match');
const KEEP = 7 * 864e5, KEEP_NONE = 864e5;                 // a missing score is asked for again the next day

const defaultGet = url => new Promise((res, rej) => {
  https.get(url, { timeout: 10000, headers: { 'User-Agent': 'NNES' } }, r => {
    let b = ''; r.on('data', c => b += c);
    r.on('end', () => { let body = null; try { body = JSON.parse(b); } catch { /* not JSON */ } res({ status: r.statusCode, body, retryAfter: r.headers['retry-after'],
      limit: r.headers['x-ratelimit-limit'], remaining: r.headers['x-ratelimit-remaining'] }); });
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('MDBList did not answer')); });
});
const scoreOf = body => {
  const r = ((body && body.ratings) || []).find(x => x.source === 'popcorn' || x.source === 'tomatoesaudience');
  const raw = r ? (r.value != null ? r.value : r.score) : null, v = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : null;
};
// only a YouTube page is ever opened, whatever the reply says
const trailerOf = u => (/^https:\/\/(www\.youtube\.com\/watch\?v=|youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{6,20}$/.test(String(u || '')) ? String(u) : null);
// backdrop pictures only from TMDB's picture server, at a sensible width
function artOf(u) {
  const m = /^https:\/\/image\.tmdb\.org\/t\/p\/[\w]+\/([\w-]+\.(?:jpg|png))$/.exec(String(u || ''));
  return m ? 'https://image.tmdb.org/t/p/w1280/' + m[1] : null;
}
const GENRE_NAMES = { 'science fiction': 'Sci-Fi', 'science-fiction': 'Sci-Fi', 'sci-fi': 'Sci-Fi' };
// MDBList's answer about one title in the shape the library keeps
function toMeta(b, fuzzy) {
  const ids = b.ids || {}, imdb = (b.ratings || []).find(x => x.source === 'imdb');
  const poster = /^https:\/\/image\.tmdb\.org\/t\/p\/\w+\/([\w-]+\.(?:jpg|png))$/.exec(b.poster || '');
  const genres = (b.genres || []).map(g => String((g && g.title) || g || '')).filter(Boolean).map(g => GENRE_NAMES[g.toLowerCase()] || g[0].toUpperCase() + g.slice(1));
  const m = { found: true, imdbId: ids.imdb || ids.imdbid || null, title: b.title, year: parseInt(b.year, 10) || null,
    poster: poster ? 'https://image.tmdb.org/t/p/w342/' + poster[1] : null, imdb: imdb && imdb.value != null ? Number(imdb.value) : null,
    genres: [...new Set(genres)], full: true };
  if (b.description) m.plot = b.description;
  if (b.runtime) m.runtime = b.runtime + ' min';
  if (b.certification) m.rated = b.certification;
  if (fuzzy) m.fuzzy = true;
  return m;
}
const kind = t => (t === 'show' || t === 'series' ? 'show' : t === 'movie' ? 'movie' : 'any');
// one score: { v } (null when MDBList has none). Errors with .stop end the run; others only skip that title.
// Only a real answer about the title may be cached: an error message sent with status 200 is not "no score".
async function lookup(get, key, id, type, count = () => {}) {
  const r = await get(`https://api.mdblist.com/imdb/${type}/${encodeURIComponent(id)}?apikey=${encodeURIComponent(key)}`);
  count(r);
  const body = r.body || {}, said = String(body.error || body.message || body.detail || '').slice(0, 120);
  if (r.status === 200 && Array.isArray(body.ratings)) return { v: scoreOf(body), s: body.ratings.map(x => x && x.source), t: trailerOf(body.trailer), b: artOf(body.backdrop), body };
  if (r.status === 404) return { v: null, s: null };
  const limit = r.status === 429 || /limit/i.test(said), refused = r.status === 401 || r.status === 403 || /api ?key/i.test(said);
  const e = new Error(limit ? 'MDBList limit reached' + (said ? ` (${said})` : '') : refused ? 'MDBList does not accept the API key. Check it in Settings.'
    : `MDBList answered with error ${r.status}${said ? ': ' + said : ''}`);
  e.stop = limit || refused;
  if (e.stop) e.wait = Number(r.retryAfter) > 0 ? Number(r.retryAfter) * 1000 : 36e5;
  throw e;
}
// store: an object kept on disk by the caller. want() returns what is known now and fetches the rest in the background.
// Today's requests as MDBList reports them (the whole account, so other apps count too). Resets at 00:00 UTC.
const today = () => new Date().toISOString().slice(0, 10);
function make({ store, save, key, send, usage = () => ({}), saveUsage = () => {}, get = defaultGet }) {
  const quota = () => { const u = usage(); return u.day === today() && u.limit ? { used: u.used, limit: u.limit } : null; };
  const count = r => {
    const limit = Number(r.limit), left = Number(r.remaining);
    if (r.limit == null || r.remaining == null || !(limit > 0) || !(left >= 0)) return;
    Object.assign(usage(), { day: today(), limit, used: Math.max(0, limit - left) });
    saveUsage(); send('pop-quota', quota());
  };
  const queue = new Map();
  let running = false, pauseUntil = 0, lastKey = '', timer = null, problem = '';
  // "no score" entries from 1.20.0 (without ok) may have been error messages: ask again
  const fresh = id => { const e = store()[id]; return !!e && (e.v != null ? Date.now() - e.at < KEEP : e.ok === 1 && Date.now() - e.at < KEEP_NONE); };
  const status = () => send('pop-status', { waiting: queue.size, problem, until: pauseUntil });
  const later = ms => { pauseUntil = Date.now() + ms; clearTimeout(timer); timer = setTimeout(work, ms + 100); if (timer.unref) timer.unref(); };
  async function work() {
    if (running || Date.now() < pauseUntil) return;
    running = true;
    let n = 0, inARow = 0;
    const tried = new Set();
    try {
      for (const [id, type] of queue) {
        if (!key() || tried.has(id)) break;                            // a skipped title went to the back: next round
        tried.add(id);
        try {
          const { v, s, t, b } = await lookup(get, key(), id, type, count);
          store()[id] = v == null ? { v, at: Date.now(), ok: 1, s, t, b } : { v, at: Date.now(), t, b };
          queue.delete(id); inARow = 0; problem = '';
          send('pop', { [id]: v });
          if (++n % 20 === 0) save();
        } catch (e) {
          problem = e.message;
          if (e.stop) { later(e.wait); break; }
          queue.delete(id); queue.set(id, type);                       // one bad title must not hold up the others
          if (++inARow >= 5) { later(6e4); break; }
        }
        if (n % 10 === 0) status();
      }
      if (queue.size && Date.now() >= pauseUntil) later(6e5);
    } finally { running = false; if (n) save(); status(); }
  }
  async function ask(path, params) {
    if (!key()) throw Object.assign(new Error('Add your MDBList API key in Settings first.'), { stop: true });
    const r = await get(`https://api.mdblist.com${path}?${new URLSearchParams({ ...params, apikey: key() })}`);
    count(r);
    const body = r.body || {}, said = String(body.error || body.message || body.detail || '').slice(0, 120);
    if (r.status === 200 && Array.isArray(body.search)) return body.search;
    const limit = r.status === 429 || /limit/i.test(said);
    throw Object.assign(new Error(limit ? 'MDBList limit reached' + (said ? ` (${said})` : '') : r.status === 401 || r.status === 403 ? 'MDBList does not accept the API key. Check it in Settings.' : `MDBList answered with error ${r.status}${said ? ': ' + said : ''}`), { stop: limit || r.status === 401 || r.status === 403 });
  }
  const idOf = x => (x.ids && (x.ids.imdbid || x.ids.imdb)) || null;
  // everything about one title; the score, trailer and backdrop that come along are kept too, so they cost nothing later
  async function details(id, type, fuzzy) {
    if (!/^tt\d{5,10}$/.test(String(id))) throw new Error('Bad IMDb id');
    const order = kind(type) === 'show' ? ['show', 'movie'] : ['movie', 'show'];
    for (const k of order) {
      const { v, s, t, b, body } = await lookup(get, key(), id, k, count);
      if (!body) continue;
      store()[id] = v == null ? { v, at: Date.now(), ok: 1, s, t, b } : { v, at: Date.now(), t, b };
      save(); send('pop', { [id]: v });
      return toMeta(body, fuzzy);
    }
    throw new Error('MDBList does not know ' + id);
  }
  return {
    quota,
    details,
    // automatic matching of one library item: { title, year, type, dir }
    async lookup(it) {
      const { wants, queries } = variants(it);
      const yearOk = x => !it.year || !x.year || Math.abs(x.year - it.year) <= 1;
      const found = new Map();
      let loose = null, spent = 0;
      const plan = [...(it.year ? [[queries[0], it.year]] : []), ...queries.map(q => [q, null])];
      for (const [q, y] of plan) {
        if (spent >= 4) break;                                       // a hard title never costs more than this
        spent++;
        const hits = (await ask('/search/' + kind(it.type), { query: q, ...(y ? { year: y } : {}) })).filter(idOf);
        loose = loose || hits.find(yearOk) || null;
        for (const x of hits) { const t = tier(x.title, wants); if (t < Infinity && !found.has(idOf(x))) found.set(idOf(x), { ...x, t }); }
        if ([...found.values()].some(x => x.t <= 1 && yearOk(x))) break;
      }
      const best = [...found.values()].sort((a, b) => (yearOk(a) ? 0 : 1) - (yearOk(b) ? 0 : 1) || Math.floor(a.t) - Math.floor(b.t) || (b.score || 0) - (a.score || 0))[0];
      if (best) return details(idOf(best), it.type, best.t >= 2 || !yearOk(best));
      if (loose) return details(idOf(loose), it.type, true);          // loose match: flagged so the UI suggests Assist
      return { found: false };
    },
    // Assist: the person searches by hand
    async search({ query, year, type }) {
      const q = String(query || '').trim();
      if (!q) return { results: [], total: 0 };
      const hits = (await ask('/search/' + kind(type), { query: q, ...(year ? { year } : {}) })).filter(idOf);
      return { total: hits.length, results: hits.map(x => ({ imdbId: idOf(x), title: x.title, year: String(x.year || ''), type: x.type === 'show' ? 'series' : 'movie', poster: null })) };
    },
    // the trailer and the backdrop picture come with the same answer; asked once if the saved one is from before they were kept
    async extra(id, show, field) {
      if (!/^tt\d{5,10}$/.test(String(id))) return null;
      if ((!store()[id] || store()[id][field] === undefined) && key() && Date.now() >= pauseUntil) await this.check(id, show);
      return (store()[id] && store()[id][field]) || null;
    },
    trailer(id, show) { return this.extra(id, show, 't'); },
    art(id, show) { return this.extra(id, show, 'b'); },
    // the person clicked one title without a score: ask now and say what came back
    async check(id, show) {
      if (!key()) return { message: 'Add an MDBList API key in Settings first.' };
      if (!/^tt\d{5,10}$/.test(String(id))) return { message: 'This title is not matched to IMDb. Use Assist to match it.' };
      try {
        const { v, s, t, b } = await lookup(get, key(), id, show ? 'show' : 'movie', count);
        store()[id] = v == null ? { v, at: Date.now(), ok: 1, s, t, b } : { v, at: Date.now(), t, b };
        queue.delete(id); problem = ''; save(); send('pop', { [id]: v }); status();
        return { v, message: v != null ? `Audience score: ${v}%` : s ? `MDBList has no audience score for ${id}. It sent: ${s.join(', ') || 'no ratings at all'}.`
          : `MDBList does not know ${id} as a ${show ? 'series' : 'movie'}.` };
      } catch (e) { return { message: `${id}: ${e.message}` }; }
    },
    want(list) {
      const k = key(), out = {};
      if (k !== lastKey) { lastKey = k; pauseUntil = 0; problem = ''; }          // a new key is tried at once
      for (const x of Array.isArray(list) ? list.slice(0, 20000) : []) {
        if (!x || !/^tt\d{5,10}$/.test(x.id)) continue;
        if (fresh(x.id)) out[x.id] = store()[x.id].v;
        else if (k) queue.set(x.id, x.show ? 'show' : 'movie');
      }
      if (k && queue.size) work();
      return out;
    }
  };
}
module.exports = { make, toMeta, scoreOf, lookup, trailerOf, artOf };
