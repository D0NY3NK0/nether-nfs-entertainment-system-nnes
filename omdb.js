'use strict';
/* OMDb access: automatic matching (with an exact-title check, so "300" does not become "300 km/h"), manual search for the Assist dialog. */
const https = require('https');

const defaultGet = url => new Promise((res, rej) => {
  https.get(url, { timeout: 10000 }, r => {
    let b = ''; r.on('data', c => b += c);
    r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('timeout')); });
});

const ROMAN = { ii: 2, iii: 3, iv: 4, vi: 6, vii: 7, viii: 8, ix: 9 };
// Normal form used for comparing titles: no case, accents, apostrophes or punctuation; "&" = "and"; roman numerals = digits; no leading article.
function norm(s) {
  let t = String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['\u2019`]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  t = t.replace(/\bepisode (i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/g, (m, r) => 'episode ' + ({ i: 1, v: 5, x: 10 }[r] || ROMAN[r]));
  t = t.split(' ').map(w => ROMAN[w] || w).join(' ');
  return t.replace(/^(the|a|an) /, '');
}
function lev(a, b) {
  if (a === b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/* How well does an OMDb title fit what the file name says? 0 exact, 1 ends with it ("Star Wars: Episode I - The Phantom Menace"
   for "Episode 1 - The Phantom Menace"), 2+ a typo or two, Infinity no. */
function tier(candidate, wants) {
  const c = norm(candidate); let best = Infinity;
  for (const n of wants) {
    if (!n) continue;
    if (c === n) best = Math.min(best, 0);
    else if (n.includes(' ') && c.endsWith(' ' + n)) best = Math.min(best, 1);
    else if (n.length >= 6) { const d = lev(c, n); if (d <= Math.max(1, Math.floor(n.length / 8))) best = Math.min(best, 2 + d / 10); }
  }
  return best;
}
const EP = /^episode\s+[0-9ivx]+\s*[-:.\u2013]?\s*/i;
/* Titles to wish for (compared against results) and queries to try (sent to OMDb), most promising first. */
function variants(it) {
  const base = String(it.title || '').replace(/\s+/g, ' ').trim();
  const wants = [base], queries = [base];
  const stripped = base.replace(EP, '').trim();
  if (stripped && stripped !== base) {
    if (it.dir && norm(it.dir) && !/^(movies?|films?|season|series)$/i.test(it.dir)) { const c = `${it.dir}: ${base}`; wants.unshift(c); queries.unshift(c); }
    wants.push(stripped); queries.push(stripped);
  }
  // "Mommas" -> "Momma's": OMDb search is word based, so a missing apostrophe hides the title
  const toks = base.split(' '), cand = toks.map((w, i) => /^[A-Za-z]{3,}s$/.test(w) && !/ss$/i.test(w) ? i : -1).filter(i => i >= 0);
  for (const i of cand.slice(0, 2)) { const t = toks.slice(); t[i] = t[i].slice(0, -1) + "'s"; queries.push(t.join(' ')); }
  return { wants: [...new Set(wants.map(norm))], queries: [...new Set(queries)].slice(0, 4) };
}
const ok = v => v && v !== 'N/A';
const votes = r => parseInt(String(r.imdbVotes || '0').replace(/,/g, ''), 10) || 0;

// Cast, director and so on come with the same response, so a fresh lookup gets them at no extra cost.
const list = v => (ok(v) ? String(v).split(/,\s*/).filter(Boolean) : []);
function extraOf(r) {
  const x = { full: true, directors: list(r.Director), cast: list(r.Actors), writers: list(r.Writer).map(w => w.replace(/\s*\(.*?\)\s*/g, '').trim()).filter(Boolean) };
  for (const [k, f] of [['plot', 'Plot'], ['runtime', 'Runtime'], ['rated', 'Rated'], ['awards', 'Awards'], ['country', 'Country'], ['language', 'Language']]) if (ok(r[f])) x[k] = r[f];
  return x;
}
function toMeta(r, fuzzy) {
  const rt = (r.Ratings || []).find(x => x.Source === 'Rotten Tomatoes');
  const m = { found: true, imdbId: r.imdbID, title: r.Title, year: parseInt(r.Year, 10) || null, poster: ok(r.Poster) ? r.Poster : null,
    imdb: ok(r.imdbRating) ? parseFloat(r.imdbRating) : null, rt: rt ? parseInt(rt.Value, 10) : null,
    genres: ok(r.Genre) ? r.Genre.split(', ') : [], ...(r.Plot !== undefined || r.Actors !== undefined ? extraOf(r) : {}) };
  if (fuzzy) m.fuzzy = true;
  return m;
}

function make(get = defaultGet) {
  const call = (key, params) => get('https://www.omdbapi.com/?' + new URLSearchParams({ apikey: key, ...params }));
  const guard = r => { if (r.Response === 'False' && /limit|invalid api/i.test(r.Error || '')) throw new Error(r.Error); return r; };
  const typeOf = t => (t === 'show' || t === 'series') ? 'series' : t === 'movie' ? 'movie' : undefined;
  const withType = (p, t) => (typeOf(t) ? { ...p, type: typeOf(t) } : p);

  // it: { title, year, type: 'movie' | 'show', dir? (folder name, helps with "Episode 1 - ..." files) }
  async function lookup(key, it) {
    const { wants, queries } = variants(it);
    const yearOk = r => { const y = parseInt(r.Year, 10); return !it.year || !y || Math.abs(y - it.year) <= 1; };
    let spent = 0;     // one title never costs more than MAX_CALLS requests, however hard it is to match
    const MAX_CALLS = 6, ask = async p => { spent++; return guard(await call(key, p)); };
    const first = await ask(withType({ t: queries[0], ...(it.year ? { y: it.year } : {}) }, it.type));
    if (first.Response !== 'False' && tier(first.Title, wants) <= 1) return toMeta(first);
    // Not found by exact title: search with several spellings and keep every result that fits the file name.
    const found = new Map();
    const plan = [];
    if (it.year) plan.push([queries[0], it.year]);
    queries.forEach(q => plan.push([q, null]));
    for (const [q, y] of plan) {
      if (spent >= MAX_CALLS - 2) break;      // keep room for the detail requests below
      const s = await ask(withType({ s: q, ...(y ? { y } : {}) }, it.type));
      for (const x of (s.Search || [])) { const t = tier(x.Title, wants); if (t < Infinity && !found.has(x.imdbID)) found.set(x.imdbID, { ...x, t }); }
      if ([...found.values()].some(x => x.t <= 1)) break;
    }
    const list = [...found.values()].sort((a, b) => Math.floor(a.t) - Math.floor(b.t) || (yearOk(a) ? 0 : 1) - (yearOk(b) ? 0 : 1) || a.t - b.t);
    if (list.length) {
      const best = list[0], pool = list.filter(x => Math.floor(x.t) === Math.floor(best.t) && yearOk(x) === yearOk(best)).slice(0, 2), full = [];
      for (const h of pool) { if (spent >= MAX_CALLS) break; const d = await ask({ i: h.imdbID }); if (d.Response !== 'False') full.push(d); }
      full.sort((a, b) => votes(b) - votes(a));
      if (full.length) return toMeta(full[0], best.t >= 2);
    }
    if (first.Response !== 'False') return toMeta(first, true);   // loose match: flagged so the UI can suggest Assist
    return { found: false };
  }

  async function search(key, { query, year, type, page }) {
    const p = withType({ s: String(query || '').trim(), ...(year ? { y: year } : {}), ...(page > 1 ? { page } : {}) }, type);
    if (!p.s) return { results: [], total: 0 };
    let r = await call(key, p);
    if (r.Response === 'False') {   // nothing: retry with other spellings (missing apostrophe, "Episode 1 - " prefix)
      guard(r);
      if (!(page > 1)) for (const q of variants({ title: p.s }).queries.slice(1, 3)) { const r2 = guard(await call(key, { ...p, s: q })); if (r2.Response !== 'False') { r = r2; break; } }
    }
    if (r.Response === 'False') return { results: [], total: 0, note: r.Error };
    return { total: parseInt(r.totalResults, 10) || r.Search.length,
      results: r.Search.map(x => ({ imdbId: x.imdbID, title: x.Title, year: x.Year, type: x.Type, poster: ok(x.Poster) ? x.Poster : null })) };
  }

  async function details(key, imdbId) {
    if (!/^tt\d+$/.test(imdbId)) throw new Error('Bad IMDb id');
    const r = guard(await call(key, { i: imdbId }));
    if (r.Response === 'False') throw new Error(r.Error || 'Not found');
    return toMeta(r);
  }
  return { lookup, search, details };
}

module.exports = { make, norm, toMeta, extraOf, tier, variants, defaultGet };
