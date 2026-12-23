'use strict';
/* Platform filter data and the Collections tab. */
const INFO = { byId: {}, asked: new Set(), hasKey: true, region: 'HR', cols: {}, timer: null };
const infoOf = it => (it && it.meta && it.meta.imdbId ? INFO.byId[it.meta.imdbId] : null);
async function wantInfo() {
  const ids = [...new Set(S.items.map(i => i.meta && i.meta.imdbId).filter(Boolean))].filter(id => !INFO.asked.has(id));
  if (!ids.length) return;
  ids.forEach(id => INFO.asked.add(id));
  try {
    const r = await api.titleInfo(ids);
    INFO.hasKey = r.hasKey; INFO.region = r.region; Object.assign(INFO.byId, r.info);
    if (!r.hasKey) ids.forEach(id => INFO.asked.delete(id));          // ask again once a key is there
    infoChanged();
  } catch { ids.forEach(id => INFO.asked.delete(id)); }
}
// redraw what depends on it, without doing so for every small group that arrives
function infoChanged() {
  clearTimeout(INFO.timer);
  INFO.timer = setTimeout(() => { if (S.view === 'library') { fillPlatforms(); if ((S.f.platform || 'all') !== 'all') drawGrid(); } if (S.view === 'collections') collectionsDraw(); if (S.view === 'suggest') suggestPicks(); }, 150);
}
function platformOptions() {
  const made = {}, streams = {};
  for (const it of S.items) { const i = infoOf(it); if (!i) continue; (i.made || []).forEach(n => { made[n] = (made[n] || 0) + 1; }); (i.streams || []).forEach(n => { streams[n] = (streams[n] || 0) + 1; }); }
  const group = (label, key, map) => { const names = Object.keys(map).sort((a, b) => map[b] - map[a] || a.localeCompare(b));
    return names.length ? `<optgroup label="${esc(label)}">${names.map(n => `<option value="${esc(key + ':' + n)}">${esc(n)} (${map[n]})</option>`).join('')}</optgroup>` : ''; };
  return '<option value="all">All</option>' + group('Made by', 'm', made) + group('Streaming in ' + INFO.region, 's', streams);
}
function fillPlatforms() {
  const sel = document.querySelector('#fp'); if (!sel || document.activeElement === sel) return;
  sel.innerHTML = platformOptions(); sel.value = S.f.platform || 'all';
  if (sel.value !== (S.f.platform || 'all')) sel.value = 'all';
  const note = document.querySelector('#fpnote');
  if (note) note.textContent = INFO.hasKey ? 'Platform data: TMDB; streaming availability by JustWatch.' : 'Add a TMDB key in Settings to filter by platform.';
}
function onPlatform(it, f = S.f.platform || 'all') {
  if (f === 'all') return true;
  const i = infoOf(it), [kind, name] = [f[0], f.slice(2)];
  return !!i && ((kind === 'm' ? i.made : i.streams) || []).includes(name);
}
// the lines in a title's details window
function platformLine(it) {
  const i = infoOf(it); if (!i || (!(i.made || []).length && !(i.streams || []).length)) return '';
  return `<p class="note plat">${(i.made || []).length ? `Made by: <b>${i.made.map(esc).join(', ')}</b>` : ''}${(i.streams || []).length ? `${(i.made || []).length ? ' &middot; ' : ''}Streaming in ${esc(INFO.region)}: <b>${i.streams.map(esc).join(', ')}</b> <small>(JustWatch)</small>` : ''}</p>`;
}
const hours = min => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);
function ownedCollections() {
  const map = new Map();
  for (const it of S.items) {
    const i = infoOf(it); if (!i || !i.collection || it.type !== 'movie') continue;
    let c = map.get(i.collection.id); if (!c) map.set(i.collection.id, c = { id: i.collection.id, name: i.collection.name, owned: new Map() });
    if (!c.owned.has(i.id)) c.owned.set(i.id, { it, runtime: i.runtime });          // two copies of one film count once
  }
  return [...map.values()];
}
/* ---- the Collections tab ---- */
const CF = { q: '', genre: 'all', quality: 'all', platform: 'all', sub: 'all', show: 'all', sort: 'name', one: false };
const colSeen = new Set(), colQueue = [];
let colActive = 0, colList = [];
// details of each series, a few at a time
function wantCollection(id) {
  if (INFO.cols[id]) return;
  INFO.cols[id] = { loading: true }; colQueue.push(id); colPump();
}
function colPump() {
  while (colActive < 4 && colQueue.length) {
    const id = colQueue.shift(); colActive++;
    api.collection(id).then(r => { INFO.cols[id] = r; }, e => { INFO.cols[id] = { error: e.message }; }).then(() => { colActive--; colPump(); infoChanged(); });
  }
}
// what there is to show: the series with their films, spin-offs joined to the main one, single films left out
function collectionList() {
  const map = new Map(ownedCollections().map(c => [c.id, { ...c, extra: [] }]));
  for (const c of [...map.values()]) {
    wantCollection(c.id);
    const full = INFO.cols[c.id];
    if (!full.mergeInto) continue;
    let to = map.get(full.mergeInto);
    if (!to) map.set(full.mergeInto, to = { id: full.mergeInto, name: full.mergeName, owned: new Map(), extra: [] });
    wantCollection(to.id);
    c.owned.forEach((v, k) => to.owned.set(k, v)); to.extra.push(...full.parts); map.delete(c.id);
  }
  const out = [];
  for (const c of map.values()) {
    const full = INFO.cols[c.id];
    if (full.loading) continue;
    const parts = new Map([...(full.parts || []), ...c.extra].map(p => [p.id, p]));
    if (full.error) c.owned.forEach((o, id) => parts.set(id, { id, title: o.it.title, date: o.it.year ? String(o.it.year) : '', poster: o.it.meta.poster }));
    if (parts.size < 2) continue;                                     // one film is not a series
    c.parts = [...parts.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    c.have = c.parts.filter(p => c.owned.has(p.id)).length;
    const owned = [...c.owned.values()];
    c.total = owned.reduce((n, o) => n + (o.runtime || 0), 0); c.unknown = owned.filter(o => !o.runtime).length;
    const scores = owned.map(o => (scoreOf(o.it.meta) || {}).v).filter(v => v != null);
    c.score = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    c.error = full.error;
    out.push(c);
  }
  return out;
}
function collectionFilter(list) {
  const q = CF.q.toLowerCase();
  const ok = it => (CF.genre === 'all' || ((it.meta && it.meta.genres) || []).includes(CF.genre)) && (CF.quality === 'all' || it.quality === CF.quality)
    && onPlatform(it, CF.platform) && (CF.sub === 'all' || (CF.sub === 'none' ? lacksSubs(it) : it.subs.includes(CF.sub)));
  const cmp = { name: (a, b) => a.name.localeCompare(b.name), nnes: (a, b) => (b.score || 0) - (a.score || 0), long: (a, b) => b.total - a.total, owned: (a, b) => b.have - a.have }[CF.sort];
  return list.filter(c => (CF.one || c.have > 1) && (CF.show === 'all' || (CF.show === 'complete') === (c.have === c.parts.length))
    && (!q || c.name.toLowerCase().includes(q) || c.parts.some(p => p.title.toLowerCase().includes(q)))
    && [...c.owned.values()].some(o => ok(o.it))).sort((a, b) => cmp(a, b) || a.name.localeCompare(b.name));
}
function collectionsView() {
  if (!S.items.length) { $('#view').innerHTML = '<div class="empty">The library is empty. Press Rescan.</div>'; return; }
  const sel = (key, label, opts) => `<label>${label}<select data-cf="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${v === CF[key] ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const genres = [...new Set(S.items.filter(i => i.type === 'movie').flatMap(i => (i.meta && i.meta.genres) || []))].sort();
  $('#view').innerHTML = `<div class="bar"><label class="grow">Search<input data-cf="q" placeholder="Collection or film" value="${esc(CF.q)}"></label>
    ${sel('genre', 'Genre', [['all', 'All genres'], ...genres.map(g => [g, g])])}
    ${sel('quality', 'Quality', [['all', 'Any'], ['4K', '4K'], ['1080p', '1080p'], ['720p', '720p'], ['SD', 'SD']])}
    <label>Platform<select data-cf="platform" id="cfp"></select></label>
    ${sel('sub', 'Subtitles', [['all', 'Any'], ...mySubs().map(k => [k, LANGS.name(k)]), ['none', 'None']])}
    ${sel('show', 'Show', [['all', 'All'], ['complete', 'Complete'], ['missing', 'With missing films']])}
    ${sel('sort', 'Sort by', [['name', 'Name'], ['nnes', 'NNES score'], ['long', 'Marathon length'], ['owned', 'Films I have']])}
    <button class="btn primary pickme" data-colpick title="A random collection from what the filters show">Pick me something</button>
    <span class="count" id="colcnt"></span><label class="inl"><input type="checkbox" data-cf="one" ${CF.one ? 'checked' : ''}> Also series where I own only one film</label></div>
    <div id="cols"></div>`;
  $('#view').oninput = e => { const k = e.target.dataset.cf; if (!k) return; CF[k] = k === 'one' ? e.target.checked : e.target.value; collectionsDraw(); };
  $('#view').onclick = e => {
    if (e.target.closest('[data-colpick]')) return collectionPick();
    const c = e.target.closest('[data-own]'); if (c) itemMenu(c.dataset.own);
  };
  wantPop(S.items); wantInfo(); collectionsDraw();
}
function collectionsDraw() {
  const box = document.querySelector('#cols'); if (!box) return;
  if (!INFO.hasKey) { box.innerHTML = '<div class="empty"><b>Collections need a TMDB key</b>Add it in Settings, under Online services.</div>'; return; }
  const pf = document.querySelector('#cfp');
  if (pf && document.activeElement !== pf) { pf.innerHTML = platformOptions(); pf.value = CF.platform; if (pf.value !== CF.platform) pf.value = CF.platform = 'all'; }
  colList = collectionFilter(collectionList());
  const waiting = colActive || colQueue.length || S.items.some(i => i.meta && i.meta.imdbId && !INFO.byId[i.meta.imdbId]);
  document.querySelector('#colcnt').textContent = `${colList.length} collection${colList.length === 1 ? '' : 's'}`;
  box.innerHTML = `${waiting ? '<p class="note">Still reading title details from TMDB; more may appear.</p>' : ''}
    ${colList.length ? colList.map(colPanel).join('') : waiting ? '' : '<div class="empty"><b>Nothing to show</b>Collections appear when you have two or more films of one series. Loosen the filters.</div>'}
    <p class="note brands">${brand('tmdb')} ${TMDB_NOTE} Streaming availability by JustWatch.</p>`;
}
const colFilm = (c, p) => { const o = c.owned.get(p.id); return `<button class="colitem${o ? '' : ' miss'}" ${o ? `data-own="${esc(o.it.id)}"` : 'disabled'} title="${esc(p.title)}">
  ${p.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(p.poster)}" alt="">` : '<span class="noposter">No poster</span>'}<b>${esc(p.title)}</b><small>${esc(String(p.date || '').slice(0, 4))}${o ? (o.runtime ? ' &middot; ' + hours(o.runtime) : '') : ' &middot; missing'}</small></button>`; };
const colSummary = c => `${c.have} of ${c.parts.length} films &middot; marathon: <b>${c.total ? hours(c.total) : 'unknown'}</b>${c.unknown && c.total ? ` (${c.unknown} without a running time)` : ''}`;
function colPanel(c) {
  return `<section class="panel"><h3>${esc(c.name)}</h3><p class="note">${colSummary(c)}${c.error ? ` &middot; <span class="bad">${esc(c.error)}</span>` : ''}</p>
    <div class="colrow">${c.parts.map(p => colFilm(c, p)).join('')}</div></section>`;
}
// "Pick me something" for a marathon
function collectionPick() {
  const M = openModal(); let cur = null;
  const show = () => {
    cur = NNES_SCORE.pickOne(colList, c => c.score, colSeen);
    if (!cur) return M.set(`${head('Pick me a marathon')}<p class="note">No collection matches your filters. Loosen them and try again.</p>`);
    M.set(`${head('Marathon: ' + cur.name)}<p class="note">${colSummary(cur)} &middot; picked from ${colList.length}</p>
      <div class="colrow">${cur.parts.map(p => colFilm(cur, p)).join('')}</div><div class="acts"><button class="btn primary" data-again>Pick another</button></div>`);
  };
  M.dlg.addEventListener('click', e => {
    if (e.target.closest('[data-again]')) return show();
    const f = e.target.closest('[data-own]'); if (f) { M.close(); itemMenu(f.dataset.own); }
  });
  show();
}
api.onTitleInfo(batch => { Object.assign(INFO.byId, batch); infoChanged(); });
api.onTitleInfoError(msg => toast('Title details: ' + msg, true));
