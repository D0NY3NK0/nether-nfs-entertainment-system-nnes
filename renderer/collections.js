'use strict';
/* Platform filter data and the Collections tab. */
const INFO = { byId: {}, asked: new Set(), hasKey: true, region: 'HR', cols: {}, showOne: false, timer: null };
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
  INFO.timer = setTimeout(() => { if (S.view === 'library') { fillPlatforms(); if ((S.f.platform || 'all') !== 'all') drawGrid(); } if (S.view === 'collections') collectionsDraw(); }, 150);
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
function onPlatform(it) {
  const f = S.f.platform || 'all'; if (f === 'all') return true;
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
function collectionsView() {
  $('#view').innerHTML = '<div id="cols"></div>';
  $('#view').onclick = e => {
    const one = e.target.closest('[data-showone]'); if (one) { INFO.showOne = one.checked; return collectionsDraw(); }
    const c = e.target.closest('[data-own]'); if (c) itemMenu(c.dataset.own);
  };
  wantInfo(); collectionsDraw();
}
function collectionsDraw() {
  const box = document.querySelector('#cols'); if (!box) return;
  if (!INFO.hasKey) { box.innerHTML = '<div class="empty"><b>Collections need a TMDB key</b>Add it in Settings, under Online services.</div>'; return; }
  const all = ownedCollections(), list = all.filter(c => INFO.showOne || c.owned.size > 1).sort((a, b) => a.name.localeCompare(b.name));
  const waiting = S.items.some(i => i.meta && i.meta.imdbId && !INFO.byId[i.meta.imdbId]);
  box.innerHTML = `<div class="bar"><h2 class="grow">Collections <small>${list.length}</small></h2><label class="inl"><input type="checkbox" data-showone ${INFO.showOne ? 'checked' : ''}> Also show collections where I have only one film</label></div>
    ${waiting ? '<p class="note">Still reading title details from TMDB; more may appear.</p>' : ''}
    ${list.length ? list.map(colPanel).join('') : waiting ? '' : '<div class="empty">No collections yet: they appear when you have two or more films of one series.</div>'}
    <p class="note brands">${brand('tmdb')} ${TMDB_NOTE}</p>`;
  for (const c of list) if (!INFO.cols[c.id]) {
    INFO.cols[c.id] = { loading: true };
    api.collection(c.id).then(r => { INFO.cols[c.id] = r; infoChanged(); }, e => { INFO.cols[c.id] = { error: e.message }; infoChanged(); });
  }
}
function colPanel(c) {
  const full = INFO.cols[c.id] || {}, owned = [...c.owned.entries()];
  const total = owned.reduce((n, [, o]) => n + (o.runtime || 0), 0), unknown = owned.filter(([, o]) => !o.runtime).length;
  const parts = full.parts || owned.map(([id, o]) => ({ id, title: o.it.title, date: o.it.year ? String(o.it.year) : '', poster: o.it.meta.poster }));
  const have = parts.filter(p => c.owned.has(p.id)).length;
  return `<section class="panel"><h3>${esc(c.name)}</h3>
    <p class="note">${full.parts ? `${have} of ${parts.length} films` : `${owned.length} films`} &middot; marathon: <b>${total ? hours(total) : 'unknown'}</b>${unknown && total ? ` (${unknown} without a running time)` : ''}${full.error ? ` &middot; <span class="bad">${esc(full.error)}</span>` : ''}</p>
    <div class="colrow">${parts.map(p => { const o = c.owned.get(p.id); return `<button class="colitem${o ? '' : ' miss'}" ${o ? `data-own="${esc(o.it.id)}"` : 'disabled'} title="${esc(p.title)}">
      ${p.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(p.poster)}" alt="">` : '<span class="noposter">No poster</span>'}<b>${esc(p.title)}</b><small>${esc(String(p.date || '').slice(0, 4))}${o ? (o.runtime ? ' &middot; ' + hours(o.runtime) : '') : ' &middot; missing'}</small></button>`; }).join('')}</div></section>`;
}
api.onTitleInfo(batch => { Object.assign(INFO.byId, batch); infoChanged(); });
api.onTitleInfoError(msg => toast('Title details: ' + msg, true));
