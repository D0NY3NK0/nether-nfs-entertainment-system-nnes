'use strict';
/* Rotten Tomatoes audience score (Popcornmeter) through MDBList, with the person's own key. Looked up by IMDb id and
   cached for 7 days, which is the longest MDBList allows for personal use. */
const https = require('https');
const KEEP = 7 * 864e5;

const defaultGet = url => new Promise((res, rej) => {
  https.get(url, { timeout: 10000, headers: { 'User-Agent': 'NNES' } }, r => {
    let b = ''; r.on('data', c => b += c);
    r.on('end', () => { let body = null; try { body = JSON.parse(b); } catch { /* not JSON */ } res({ status: r.statusCode, body }); });
  }).on('error', rej).on('timeout', function () { this.destroy(new Error('MDBList did not answer')); });
});
const scoreOf = body => {
  const r = ((body && body.ratings) || []).find(x => x.source === 'popcorn' || x.source === 'tomatoesaudience');
  const raw = r ? (r.value != null ? r.value : r.score) : null, v = raw == null || raw === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v) : null;
};
// one score: { v } (null when the title has none), or an error with .fatal when asking again is pointless today
async function lookup(get, key, id, type) {
  const r = await get(`https://api.mdblist.com/imdb/${type}/${encodeURIComponent(id)}?apikey=${encodeURIComponent(key)}`);
  if (r.status === 200 && r.body) return { v: scoreOf(r.body) };
  if (r.status === 404) return { v: null };
  const e = new Error(r.status === 401 || r.status === 403 ? 'MDBList does not accept the API key. Check it in Settings.'
    : r.status === 429 ? 'MDBList daily limit reached. Audience scores continue tomorrow.' : 'MDBList answered with error ' + r.status);
  e.fatal = true;
  throw e;
}
// store: an object kept on disk by the caller. want() returns what is known now and fetches the rest in the background.
function make({ store, save, key, send, get = defaultGet }) {
  const queue = new Map();
  let running = false, pauseUntil = 0, lastKey = '', timer = null;
  const fresh = id => store()[id] && Date.now() - store()[id].at < KEEP;
  async function work() {
    if (running) return;
    running = true;
    let n = 0;
    try {
      for (const [id, type] of queue) {
        if (Date.now() < pauseUntil || !key()) break;
        const { v } = await lookup(get, key(), id, type);
        store()[id] = { v, at: Date.now() }; queue.delete(id);
        send('pop', { [id]: v });
        if (++n % 20 === 0) save();
      }
    } catch (e) {
      pauseUntil = Date.now() + (e.fatal ? 36e5 : 6e4);
      send('pop-error', e.message);
      clearTimeout(timer); timer = setTimeout(work, pauseUntil - Date.now() + 100); if (timer.unref) timer.unref();   // try the rest later
    } finally { running = false; if (n) save(); }
  }
  return {
    want(list) {
      const k = key(), out = {};
      if (k !== lastKey) { lastKey = k; pauseUntil = 0; }          // a new key is tried at once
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
module.exports = { make, scoreOf, lookup };
