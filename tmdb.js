'use strict';
/* TMDB (optional, with the person's own key): cast and director, what is in cinemas and on TV, the release calendar and
   missing episodes. Answers are kept for a while so that opening a tab twice costs nothing. */
const https = require('https');
const DAY = 864e5;
const { platforms, seasonTags } = require('./platforms');

const defaultGet = (url, headers) => new Promise((res, rej) => {
  https.get(url, { timeout: 12000, headers: { 'User-Agent': 'NNES', Accept: 'application/json', ...headers } }, r => {
    let b = ''; r.on('data', c => { b += c; });
    r.on('end', () => { let body = null; try { body = JSON.parse(b); } catch { /* not JSON */ } res({ status: r.statusCode, body }); });
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('TMDB did not answer')); });
});
const art = (p, w) => (/^\/[\w-]+\.(jpg|png)$/.test(p || '') ? `https://image.tmdb.org/t/p/${w}${p}` : null);
const date = d => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d : null);
const card = (x, show) => ({ id: x.id, show, title: (show ? x.name : x.title) || '', date: date(show ? x.first_air_date : x.release_date), poster: art(x.poster_path, 'w342'), plot: x.overview || '' });

function make({ key, store, save, get = defaultGet, now = Date.now }) {
  async function call(path, params = {}, keep = DAY) {
    const k = String(key() || '');
    if (!k) throw new Error('Add your TMDB API key in Settings first.');
    const q = new URLSearchParams(params).toString(), id = path + '?' + q, hit = store()[id];
    if (keep && hit && now() - hit.at < keep) return hit.v;
    const token = k.startsWith('eyJ');                    // TMDB hands out both a short key and a long "read access token"
    const r = await get(`https://api.themoviedb.org/3${path}?${q}${token ? '' : (q ? '&' : '') + 'api_key=' + encodeURIComponent(k)}`, token ? { Authorization: 'Bearer ' + k } : {});
    if (r.status !== 200 || !r.body) throw new Error(r.status === 401 ? 'TMDB does not accept the API key. Check it in Settings.' : r.status === 429 ? 'TMDB asks to slow down. Try again in a minute.' : 'TMDB answered with error ' + r.status);
    if (keep) store()[id] = { at: now(), v: r.body };         // keep 0: the caller stores only what it needs
    return r.body;
  }
  // only what is used is worth keeping on disk
  async function find(imdbId) {
    if (!/^tt\d{5,10}$/.test(String(imdbId))) return null;
    const r = await call('/find/' + imdbId, { external_source: 'imdb_id' }, 30 * DAY);
    return (r.movie_results || [])[0] ? { id: r.movie_results[0].id, show: false } : (r.tv_results || [])[0] ? { id: r.tv_results[0].id, show: true } : null;
  }
  async function poster(imdbId) {
    if (!/^tt\d{5,10}$/.test(String(imdbId))) return null;
    const r = await call('/find/' + imdbId, { external_source: 'imdb_id' }, 30 * DAY);
    return art(((r.movie_results || [])[0] || (r.tv_results || [])[0] || {}).poster_path, 'w185');
  }
  async function credits(imdbId) {
    const f = await find(imdbId);
    if (!f) return null;
    const d = await call(`/${f.show ? 'tv' : 'movie'}/${f.id}`, { append_to_response: 'credits' }, 7 * DAY);
    const cast = ((d.credits || {}).cast || []).slice(0, 5).map(x => x.name);
    const crew = (d.credits || {}).crew || [], uniq = a => [...new Set(a)];
    return { cast, directors: uniq(f.show ? (d.created_by || []).map(x => x.name) : crew.filter(x => x.job === 'Director').map(x => x.name)),
      writers: uniq(crew.filter(x => x.department === 'Writing').map(x => x.name)).slice(0, 4) };
  }
  // everything the Library needs about one title, in two requests; the caller keeps the result
  async function info(imdbId, region) {
    const f = await find(imdbId);
    if (!f) return { none: true, tags: [] };
    const d = await call(`/${f.show ? 'tv' : 'movie'}/${f.id}`, { append_to_response: 'watch/providers,keywords' }, 0);
    const c = d.belongs_to_collection;
    return { id: f.id, show: f.show, ...platforms(d, f.show, region), tags: seasonTags(d), collection: c ? { id: c.id, name: c.name } : null, runtime: d.runtime || null };
  }
  // the released films of one collection, in release order
  async function collection(id) {
    const d = await call('/collection/' + Number(id), {}, 7 * DAY), today = new Date(now()).toISOString().slice(0, 10);
    const out = { name: d.name || '', parts: (d.parts || []).map(x => card(x, false)).filter(x => x.date && x.date <= today).sort((a, b) => a.date.localeCompare(b.date)) };
    // TMDB gives some spin-offs a series of their own ("Alien: Romulus"): with one film in it, it belongs to the main one
    const prefix = out.parts.length === 1 && /^([^:]{3,}):/.exec(out.parts[0].title);
    if (prefix) {
      const want = prefix[1].trim() + ' Collection';
      const hit = ((await call('/search/collection', { query: prefix[1].trim() }, 7 * DAY)).results || []).find(x => String(x.name).toLowerCase() === want.toLowerCase());
      if (hit && hit.id !== Number(id)) Object.assign(out, { mergeInto: hit.id, mergeName: hit.name });
    }
    return out;
  }
  // what people are watching this week
  async function trending() {
    const [m, t] = [await list('/trending/movie/week', {}, false), await list('/trending/tv/week', {}, true)];
    return { movies: m, shows: t };
  }
  const list = async (path, params, show) => ((await call(path, params)).results || []).map(x => card(x, show)).filter(x => x.title);
  const cinemas = region => list('/movie/now_playing', { region, page: 1 }, false);
  // series that start soon: brand new ones, and new seasons of popular ones
  async function premieres() {
    const day = d => new Date(now() + d * DAY).toISOString().slice(0, 10);
    const found = [];
    for (let page = 1; page <= 3; page++) {
      const r = await list('/discover/tv', { 'first_air_date.gte': day(-14), 'first_air_date.lte': day(120), sort_by: 'popularity.desc', page }, true);
      found.push(...r.map(x => ({ ...x, season: 1 })));
      if (r.length < 20) break;
    }
    const running = await list('/discover/tv', { 'air_date.gte': day(0), 'air_date.lte': day(60), 'first_air_date.lte': day(-180), sort_by: 'popularity.desc', page: 1 }, true);
    for (const x of running.slice(0, 20)) {
      const d = await call('/tv/' + x.id), n = d.next_episode_to_air;
      if (n && n.episode_number === 1 && n.season_number > 1 && date(n.air_date)) found.push({ ...x, date: n.air_date, season: n.season_number });
    }
    const seen = new Set();
    return found.filter(x => x.date && !seen.has(x.id) && seen.add(x.id)).sort((a, b) => a.date.localeCompare(b.date));
  }
  // one month of releases, month as "2027-01"
  async function calendar(month, region) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('Bad month');
    const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate(), from = month + '-01', to = `${month}-${last}`;
    const [movies, shows] = await Promise.all([
      list('/discover/movie', { region, 'release_date.gte': from, 'release_date.lte': to, with_release_type: '2|3', sort_by: 'popularity.desc' }, false),
      list('/discover/tv', { 'first_air_date.gte': from, 'first_air_date.lte': to, sort_by: 'popularity.desc' }, true)]);
    // the listed date of a re-release can be the original one: keep what really falls in this month
    return [...movies, ...shows].filter(x => x.date && x.date >= from && x.date <= to);
  }
  async function series(imdbId) {
    const f = await find(imdbId);
    if (!f || !f.show) return null;
    const d = await call('/tv/' + f.id);
    return { id: f.id, name: d.name, status: d.status, last: d.last_episode_to_air || null, next: d.next_episode_to_air || null,
      seasons: (d.seasons || []).filter(s => s.season_number > 0).map(s => ({ n: s.season_number, count: s.episode_count })) };
  }
  return { info, collection, trending, poster, credits, cinemas, premieres, calendar, series };
}

/* ---------- which episodes are here ---------- */
// season and episode numbers of a file; "01 Title.mkv" takes its season from the folder
function episodesOf(rel) {
  const name = rel.slice(rel.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '').replace(/[._]/g, ' ');
  let m = name.match(/\bS(\d{1,2})\s?((?:-?\s?E\d{1,3})+)/i);
  if (m) {
    const eps = m[2].match(/\d+/g).map(Number);
    if (eps.length === 2 && /-/.test(m[2]) && eps[1] - eps[0] < 10) for (let e = eps[0] + 1; e < eps[1]; e++) eps.push(e);
    return eps.map(e => [+m[1], e]);
  }
  m = name.match(/\b(\d{1,2})x(\d{2})\b/i);
  if (m) return [[+m[1], +m[2]]];
  m = name.match(/^\s*(?:e(?:p(?:isode)?)?\s?)?(\d{1,3})\b/i);
  if (!m) return [];
  const s = rel.match(/(?:season|series|sezona|^s|\/s)[ ._-]?(\d{1,2})(?=[ ._/-])/i);
  return [[s ? +s[1] : 1, +m[1]]];
}
// what has aired but is not on the server
function missing(info, files) {
  const have = new Map();
  for (const rel of files) for (const [s, e] of episodesOf(rel)) { if (!have.has(s)) have.set(s, new Set()); have.get(s).add(e); }
  if (!have.size || !info.last) return { gaps: [], unsure: true };
  const gaps = []; let unsure = false;
  for (const s of info.seasons) {
    const aired = s.n < info.last.season_number ? s.count : s.n === info.last.season_number ? info.last.episode_number : 0;
    if (!aired) continue;
    const got = have.get(s.n) || new Set();
    if ([...got].some(e => e > s.count)) { unsure = true; continue; }     // numbered differently (for example straight through)
    const lost = []; for (let e = 1; e <= aired; e++) if (!got.has(e)) lost.push(e);
    if (lost.length) gaps.push({ season: s.n, all: lost.length === aired, episodes: lost });
  }
  return { gaps, unsure };
}
module.exports = { make, episodesOf, missing };
