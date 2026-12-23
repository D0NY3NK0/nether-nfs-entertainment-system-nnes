'use strict';
/* "Coming soon": in cinemas, series premieres, the release calendar, and episodes missing from series on the server (TMDB). */
const CS = { tab: 'cinemas', month: null, data: [], missing: null };
const TMDB_NOTE = 'This product uses the TMDB API but is not endorsed or certified by TMDB.';
const plainName = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an) /, '').trim();
const sources = () => `<p class="note brands">${brand('tmdb')} ${TMDB_NOTE}</p>`;
function inLibrary(x) {
  const n = plainName(x.title), y = +(x.date || '').slice(0, 4);
  return S.items.some(i => (i.type === 'show') === x.show && (plainName(i.title) === n || plainName(i.meta && i.meta.title) === n) && (x.show || !i.year || !y || Math.abs(i.year - y) <= 1));
}
const niceDate = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'date not set');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const shift = (m, by) => { const d = new Date(+m.slice(0, 4), +m.slice(5) - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

function comingView() {
  const v = $('#view');
  CS.month = CS.month || thisMonth();
  v.innerHTML = `<div class="bar tabs">${[['cinemas', 'In cinemas'], ['premieres', 'Series premieres'], ['calendar', 'Calendar'], ['missing', 'Missing episodes']].map(([k, t]) => `<button class="btn${k === CS.tab ? ' on' : ''}" data-cs="${k}">${t}</button>`).join('')}</div>
    <div id="cs"></div>${sources()}`;
  v.onclick = e => {
    const t = e.target.closest('[data-cs]'); if (t) { CS.tab = t.dataset.cs; return comingView(); }
    const m = e.target.closest('[data-month]'); if (m) { CS.month = shift(CS.month, +m.dataset.month); return loadComing(); }
    if (e.target.closest('[data-check]')) return checkMissing();
    const i = e.target.closest('[data-item]'); if (i) return comingDialog(CS.data[+i.dataset.item]);
    const o = e.target.closest('[data-own]'); if (o) return itemMenu(o.dataset.own);
  };
  loadComing();
}
async function loadComing() {
  const tab = CS.tab, month = CS.month, el = () => $('#cs');
  if (tab === 'missing') return drawMissing();
  el().innerHTML = `<div class="loading">${logo(5, true)}<p>Asking TMDB...</p></div>`;
  let data;
  try { data = await api.coming.list(tab, month); } catch (e) { if (el() && CS.tab === tab) el().innerHTML = `<div class="panel empty">${esc(e.message)}</div>`; return; }
  if (!el() || S.view !== 'coming' || CS.tab !== tab || CS.month !== month) return;      // the person moved on
  CS.data = data;
  if (tab === 'calendar') return drawCalendar();
  el().innerHTML = data.length ? `<div class="grid">${data.map((x, i) => `<article class="soon" data-item="${i}"><div class="poster">${x.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(x.poster)}" alt="">` : `<div class="noposter">${esc(x.title)}</div>`}${inLibrary(x) ? '<span class="have">IN LIBRARY</span>' : ''}</div>
    <h3>${esc(x.title)}</h3><small>${niceDate(x.date)}${x.season ? ' &middot; ' + (x.season > 1 ? 'Season ' + x.season : 'New series') : ''}</small></article>`).join('')}</div>` : '<div class="panel empty">TMDB lists nothing here.</div>';
}
function drawCalendar() {
  const [y, m] = CS.month.split('-').map(Number), first = (new Date(y, m - 1, 1).getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const today = new Date(), now = thisMonth() === CS.month ? today.getDate() : 0;
  const cell = d => {
    const key = `${CS.month}-${String(d).padStart(2, '0')}`, all = CS.data.map((x, i) => [x, i]).filter(([x]) => x.date === key);
    return `<div class="day${d === now ? ' today' : ''}"><b>${d}</b>${all.slice(0, 4).map(([x, i]) => `<button data-item="${i}" class="${x.show ? 'tv' : 'mv'}${inLibrary(x) ? ' own' : ''}" title="${esc(x.title)}">${esc(x.title)}</button>`).join('')}${all.length > 4 ? `<small>+${all.length - 4} more</small>` : ''}</div>`;
  };
  $('#cs').innerHTML = `<div class="calhead"><button class="btn sm" data-month="-1">&#9664;</button><h2>${new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h2><button class="btn sm" data-month="1">&#9654;</button></div>
    <div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="dow">${d}</div>`).join('')}${'<div></div>'.repeat(first)}${Array.from({ length: days }, (_, i) => cell(i + 1)).join('')}</div>
    <p class="note"><span class="key-mv">Movies</span> <span class="key-tv">New series</span></p>`;
}
function comingDialog(x) {
  if (!x) return;
  const M = openModal();
  M.set(`${head(x.title)}<div class="menu"><div class="poster">${x.poster ? `<img referrerpolicy="no-referrer" src="${esc(x.poster)}" alt="">` : `<div class="noposter">${esc(x.title)}</div>`}</div>
    <div><p class="note">${x.show ? 'Series' : 'Movie'} &middot; ${niceDate(x.date)}${inLibrary(x) ? ' &middot; <b class="ok">in your library</b>' : ''}</p><p class="plot">${esc(x.plot || 'No description yet.')}</p>
    <div class="acts"><button class="btn primary" data-t>&#9654; Play trailer</button><button class="btn" data-web>Open on TMDB</button></div></div></div>`);
  M.dlg.addEventListener('click', e => {
    if (e.target.closest('[data-t]')) api.trailer(x.title, (x.date || '').slice(0, 4), x.show, '').then(() => toast('Opening a YouTube search for the trailer'), err => toast(err.message, true));
    if (e.target.closest('[data-web]')) api.coming.open(x.show, x.id).catch(err => toast(err.message, true));
  });
}
const gapText = g => (g.all ? `Season ${g.season} (all ${g.episodes.length})` : `Season ${g.season}: episode ${g.episodes.join(', ')}`);
function drawMissing() {
  const r = CS.missing && CS.missing.sid === S.sid ? CS.missing : null;
  const row = x => `<div class="row"><div class="grow"><b>${esc(x.title)}</b><br><small>${x.gaps.length ? esc(x.gaps.map(gapText).join(' · ')) : x.unsure ? 'The episode numbering differs from TMDB, so it cannot be checked.' : 'Complete'}${x.next ? ` &middot; next: S${x.next.season_number}E${x.next.episode_number} on ${niceDate(x.next.air_date)}` : ''}</small></div><button class="btn sm" data-own="${x.id}">Details</button></div>`;
  $('#cs').innerHTML = `<div class="panel"><p class="note">Compares the series on this server with what has aired, going by the season and episode numbers in the file names. Specials are left out.</p>
    <div class="acts"><button class="btn primary" data-check>${r ? 'Check again' : 'Check my series'}</button></div>
    ${r ? `<h3>Missing episodes (${r.rows.filter(x => x.gaps.length).length})</h3>${r.rows.filter(x => x.gaps.length).map(row).join('') || '<div class="empty">Nothing is missing.</div>'}
      <h3>Coming next</h3>${r.rows.filter(x => !x.gaps.length && x.next).map(row).join('') || '<div class="empty">No new episodes announced.</div>'}
      ${r.rows.some(x => x.unsure) ? `<h3>Could not be checked</h3>${r.rows.filter(x => x.unsure && !x.gaps.length).map(row).join('')}` : ''}
      ${r.skipped ? `<p class="note">${r.skipped} series are not matched or not known to TMDB.</p>` : ''}` : ''}</div>`;
}
async function checkMissing() {
  const sid = S.sid;
  $('#cs').innerHTML = `<div class="loading">${logo(5, true)}<p>Checking your series...</p></div>`;
  try { CS.missing = { sid, ...(await api.coming.missing(sid)) }; } catch (e) { toast(e.message, true); }
  if (S.view === 'coming' && CS.tab === 'missing') drawMissing();
}
