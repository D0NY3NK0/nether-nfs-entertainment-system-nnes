'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = b => b >= 2 ** 40 ? (b / 2 ** 40).toFixed(2) + ' TB' : b >= 2 ** 30 ? (b / 2 ** 30).toFixed(1) + ' GB' : Math.round(b / 2 ** 20) + ' MB';
const isAdmin = () => S.me && S.me.role === 'admin';

const S = { theme: 'nether', perms: null, note: null, me: null, servers: [], sid: null, items: [], pop: {}, popKey: undefined, view: 'home', scanning: false, err: null,
  act: { scan: false, meta: null, probe: null }, edit: null, f: { q: '', type: 'all', genre: 'all', quality: 'all', sub: 'all', sort: 'title' } };

const GENRE = { Comedy: '#22d3ee', Horror: '#ef4444', Action: '#fb923c', Adventure: '#f59e0b', Animation: '#f472b6', Crime: '#78716c',
  Documentary: '#a3e635', Drama: '#818cf8', Family: '#fde047', Fantasy: '#c084fc', History: '#b45309', Music: '#34d399',
  Musical: '#2dd4bf', Mystery: '#6366f1', Romance: '#fb7185', 'Sci-Fi': '#3b82f6', Thriller: '#94a3b8', War: '#65a30d',
  Western: '#d97706', Sport: '#0ea5e9', Biography: '#e879f9', 'Reality-TV': '#f0abfc', 'Talk-Show': '#fdba74', News: '#cbd5e1' };
const gcol = g => GENRE[g] || '#9ca3af';

/* ---------- pixel art ---------- */
/* ---------- themes ---------- */
const THEMES = {
  nether:    { name: 'Nether',    note: 'Dark red brick and lava glow', sw: ['#2e1218', '#561f29', '#ff7a1a', '#ffd45e'], tex: ['#3d0f12', '#4a1214', '#571618', '#3a0d10', '#661c1a', '#2f0a0d', '#7a2a1c', '#4a1214'] },
  overworld: { name: 'Overworld Day', note: 'Light: grass, dirt and oak',   sw: ['#f6f1e2', '#8a6a3c', '#4f9d2f', '#bfe2ff'], tex: ['#5d9b3a', '#6aae45', '#4f8a30', '#7a5a34', '#8b6a3f', '#7d7d7d', '#6b6b6b', '#5d9b3a'] },
  'overworld-night': { name: 'Overworld Night', note: 'Dark: moonlit grass and torches', sw: ['#141c2c', '#2f4a3a', '#e8992e', '#cfe0ff'], tex: ['#1d3320', '#223b24', '#17291a', '#2b2117', '#342819', '#262b33', '#1e222a', '#1d3320'] },
  end:       { name: 'End',       note: 'Dark: obsidian and purple',    sw: ['#1c1334', '#4a3180', '#c24bff', '#e6e29a'], tex: ['#120b20', '#1a1030', '#0e0818', '#241540', '#2d1b4e', '#0b0614', '#3b3558', '#1a1030'] },
  warden:    { name: 'Warden',    note: 'Dark: sculk and teal glow',    sw: ['#0a2227', '#12545c', '#19b8b0', '#3de6e0'], tex: ['#041216', '#06181d', '#082026', '#0a2a31', '#071a1e', '#0e3a42', '#0a2227', '#06181d'] }
};
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } } };
function bgTexture(theme) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), pal = (THEMES[theme] || THEMES.nether).tex;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = pal[Math.random() * pal.length | 0]; x.fillRect(i * 8, j * 8, 8, 8); }
  document.body.style.backgroundImage = `linear-gradient(var(--tex-a),var(--tex-b)),url(${c.toDataURL()})`;
}
function applyTheme(t, remember) {
  if (!THEMES[t]) t = 'nether';
  document.documentElement.dataset.theme = t; S.theme = t; bgTexture(t);
  if (remember) { ls.set('theme', t); if (S.me) ls.set('theme.' + S.me.name, t); }
  document.querySelectorAll('[data-theme-pick]').forEach(b => b.classList.toggle('on', b.dataset.themePick === t));
}
// text size: the whole window is scaled, so nothing overlaps
const SIZES = { normal: ['Normal', 1], large: ['Large', 1.15], xlarge: ['Extra large', 1.3] };
function applySize(k, remember) {
  if (!SIZES[k]) k = 'normal';
  S.size = k; api.zoom(SIZES[k][1]);
  if (remember) { ls.set('size', k); if (S.me) ls.set('size.' + S.me.name, k); }
  document.querySelectorAll('[data-size-pick]').forEach(b => b.classList.toggle('on', b.dataset.sizePick === k));
}
function logo(px = 4, anim = false) { // nether portal: obsidian frame, purple swirl (animated = interior shimmers)
  const W = 6, Hh = 8; let seed = 7, r = '';
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const edgeX = x === 0 || x === W - 1, edgeY = y === 0 || y === Hh - 1;
    if (edgeX && edgeY) continue;
    const edge = edgeX || edgeY, c = edge ? ['#14091f', '#1d0f2e', '#2a1545'][rnd() * 3 | 0] : ['#7b2fe0', '#9b4dff', '#b57bff', '#6a1fc9'][rnd() * 4 | 0];
    r += anim && !edge ? `<rect class="pp" x="${x * 8}" y="${y * 8}" width="8" height="8" style="animation-delay:-${(rnd() * 1.4).toFixed(2)}s"/>`
      : `<rect x="${x * 8}" y="${y * 8}" width="8" height="8" fill="${c}"/>`;
  }
  return `<svg viewBox="0 0 ${W * 8} ${Hh * 8}" width="${W * px}" height="${Hh * px}" shape-rendering="crispEdges" aria-hidden="true">${r}</svg>`;
}

/* ---------- badges ---------- */
const imdb = v => v == null ? '<span class="na">IMDb &ndash;</span>' : `<span class="imdb" title="IMDb rating"><i>IMDb</i><em>${v.toFixed(1)}</em></span>`;
// a popcorn bucket of our own: full for 60% and up, tipped over below that
const bucket = up => `<svg viewBox="0 0 20 20">${up ? '' : '<g transform="rotate(35 10 12)">'}<g fill="#ffd96a"><circle cx="6.5" cy="6.5" r="2.8"/><circle cx="10" cy="5" r="3"/><circle cx="13.5" cy="6.5" r="2.8"/></g><path d="M4.5 8h11l-1.6 10H6.1z" fill="${up ? '#d8342c' : '#7aa81f'}"/><path d="M7.6 8l.6 10h1.3L9.2 8zM10.9 8l-.3 10h1.3l.7-10z" fill="#fff"/>${up ? '' : '</g>'}</svg>`;
// the audience score of a title: a number, null (none exists), or undefined (not known yet)
const popOf = m => (m && m.imdbId ? S.pop[m.imdbId] : undefined);
const pop = m => { const v = popOf(m); return v == null ? `<span class="na popwhy" title="${S.popKey === false ? 'Add an MDBList API key in Settings to see the audience score' : 'No audience score yet. Click to find out why'}">Audience &ndash;</span>` : `<span class="rt" title="Rotten Tomatoes Popcornmeter: what the audience thinks. Data via MDBList">${bucket(v >= 60)}${v}%</span>`; };
// NNES score: our own mix of the two
const scoreOf = m => NNES_SCORE.nnesScore(m && m.imdb, popOf(m));
const nnes = m => { const s = scoreOf(m); return s ? `<span class="nnes t-${s.tier.toLowerCase()}" title="${esc(`NNES score ${s.v} of 100: ${s.tier}. 60% IMDb + 40% audience.${s.partial ? ' Only one of the two is known, so it is used alone.' : ''}`)}">${NNES_SCORE.icon(s.tier)}${s.v}${s.partial ? '*' : ''}</span>` : ''; };
const ratings = m => imdb((m || {}).imdb) + pop(m) + nnes(m);
const cardRatings = m => imdb((m || {}).imdb) + pop(m);        // on a card the NNES badge sits on the poster
function playTrailer(it) {
  const m = it.meta || {};
  api.trailer(m.title || it.title, m.year || it.year, it.type === 'show', m.imdbId || '')
    .then(r => toast(r.found ? 'Opening the trailer in your browser' : 'Opening a YouTube search for the trailer'), e => toast(e.message, true));
}
// "Pick me something": a random title from what the filters show now
const picked = new Set();
// the title's backdrop behind its window, dimmed so the text stays readable
function backdrop(M, it) {
  const id = it && it.meta && it.meta.imdbId;
  M.dlg.classList.remove('art'); M.art = id;
  if (!id) return;
  api.pop.art(id, it.type === 'show').then(url => {
    if (!url || M.art !== id) return;                               // another title is showing by now
    M.dlg.style.setProperty('--art', `url("${url}")`); M.dlg.classList.add('art');
  }, () => {});
}
function pickDialog() {
  const M = openModal(); let cur = null;
  const show = () => {
    const list = filtered();
    cur = NNES_SCORE.pickOne(list, i => (scoreOf(i.meta) || {}).v, picked);
    if (!cur) return M.set(`${head('Pick me something')}<p class="note">No title matches your filters. Loosen them and try again.</p>`);
    const m = cur.meta || {};
    backdrop(M, cur);
    M.set(`${head('Tonight: ' + cur.title + (cur.year ? ' (' + cur.year + ')' : ''))}
      <div class="menu"><div class="poster">${m.poster ? `<img referrerpolicy="no-referrer" src="${esc(m.poster)}" alt="">` : `<div class="noposter">${esc(cur.title)}</div>`}</div>
      <div>${m.plot ? `<p class="plot">${esc(m.plot)}</p>` : ''}<div class="genres">${(m.genres || []).map(genreChip).join('')}</div>
      <div class="ratings">${ratings(m)}</div><p class="note">${cur.type === 'show' ? 'Series, ' + cur.episodes + ' episodes' : 'Movie'}${cur.quality ? ' &middot; ' + esc(cur.quality) : ''} &middot; picked from ${list.length} title${list.length === 1 ? '' : 's'}</p>
      <div class="acts"><button class="btn primary" data-pick="again">Pick another</button><button class="btn" data-pick="trailer">&#9654; Play trailer</button><button class="btn" data-pick="open">Details and Play</button></div></div></div>`);
  };
  M.dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-pick]'); if (!b) return;
    if (b.dataset.pick === 'again') show();
    else if (b.dataset.pick === 'trailer') playTrailer(cur);
    else { M.close(); itemMenu(cur.id); }
  });
  show();
}
document.addEventListener('click', e => { if (e.target.closest('[data-pickme]')) pickDialog(); });
const popAsked = new Set(), popWait = [];
function wantPop(items) {
  for (const it of items) {
    const id = it.meta && it.meta.imdbId;
    if (id && !popAsked.has(id)) { popAsked.add(id); popWait.push({ id, show: it.type === 'show' }); }
  }
  if (popWait.length && !S.popTimer) S.popTimer = setTimeout(async () => {
    S.popTimer = null;
    try { const r = await api.pop.get(popWait.splice(0)); S.popKey = r.hasKey; S.popQuota = r.quota; renderPopQuota(); if (!r.hasKey) popAsked.clear(); gotPop(r.scores); } catch { popAsked.clear(); }
  }, 150);
}
// one line under the Library saying where the audience scores stand
function drawPopState() {
  const el = document.getElementById('popstate'); if (!el) return;
  if (S.popKey === false) { el.textContent = 'Add an MDBList API key in Settings to see audience scores.'; return; }
  let have = 0, none = 0, wait = 0, unmatched = 0;
  for (const it of S.items) { const m = it.meta; if (!m || !m.imdbId) unmatched++; else if (S.pop[m.imdbId] === undefined) wait++; else if (S.pop[m.imdbId] === null) none++; else have++; }
  const s = S.popState || {};
  el.textContent = [`Audience scores: ${have} shown`, none && `${none} without one at MDBList`, wait && `${wait} still to fetch`, unmatched && `${unmatched} not matched to IMDb`].filter(Boolean).join(', ') + '.'
    + (wait && s.problem ? ` ${s.problem}${s.until > Date.now() ? ' Next try at ' + new Date(s.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.' : ''}` : '');
}
function gotPop(scores) {
  Object.assign(S.pop, scores);
  drawPopState();
  if (!Object.keys(scores).length || S.popDraw) return;
  S.popDraw = setTimeout(() => {
    S.popDraw = null;
    if (S.f.sort === 'rt' || S.f.sort === 'nnes') return drawGrid();                        // the order depends on the scores
    document.querySelectorAll('article.card').forEach(c => { const it = S.items.find(i => i.id === c.dataset.id), el = c.querySelector('.ratings'); if (it && el) { el.innerHTML = cardRatings(it.meta); c.querySelector('.pbadge').innerHTML = nnes(it.meta); } });
  }, 300);
}
const dolbyIcon = '<svg viewBox="0 0 24 12"><path d="M0 0h4a6 6 0 0 1 0 12H0z"/><path d="M24 0h-4a6 6 0 0 0 0 12h4z"/></svg>';
function audioBadge(a) {
  if (/^DTS/.test(a)) return `<span class="badge a-dts" title="Audio">${esc(a)}</span>`;
  if (/^(AC3|EAC3|TrueHD|Atmos)$/.test(a)) return `<span class="badge a-dolby" title="Audio">${dolbyIcon}${esc(a === 'EAC3' ? 'DD+' : a === 'AC3' ? 'DD' : a)}</span>`;
  return `<span class="badge a-other" title="Audio">${esc(a)}</span>`;
}
const LANGS = window.NNES_LANGS;
// one language as a flag, or as a small code badge when no single country fits
const flag = (k, what) => {
  const l = LANGS.byKey[k]; if (!l) return '';
  const name = esc(l.name + (what ? ' ' + what : ''));
  if (l.flag === 'symbol') return `<svg class="flag" viewBox="0 0 60 30" role="img" aria-label="${name}"><title>${name}</title><use href="#flag-${k === 'en' ? 'gb' : k}"/></svg>`;
  if (l.flag) return `<svg class="flag" viewBox="0 0 60 30" role="img" aria-label="${name}"><title>${name}</title>${l.flag}</svg>`;
  return `<span class="lbadge" title="${name}">${k.toUpperCase()}</span>`;
};
const mySubs = () => S.subLangs || ['en', 'hr'];
// Audio in a language the person understands (Settings) means missing subtitles are not missing
const covered = it => (it.alang || []).find(l => (S.audioLangs || []).includes(l)) || null;
const lacksSubs = it => !it.subs.length && !covered(it);
function flags(subs, it) {
  const cv = !subs.length && it && covered(it);
  if (cv) return `<span class="aud" title="The audio is in a language you understand, so no subtitles are needed">&#9835; ${flag(cv, 'audio')}</span>`;
  if (!subs.length) return '<span class="nosub">no subs</span>';
  const known = subs.filter(k => k !== '?' && LANGS.byKey[k]), mine = mySubs();
  const ordered = [...mine.filter(k => known.includes(k)), ...known.filter(k => !mine.includes(k))], shown = ordered.slice(0, 4), more = ordered.length - shown.length;
  return shown.map(k => flag(k, 'subtitles')).join('') + (more > 0 ? `<span class="sub-tag" title="${esc(ordered.slice(4).map(LANGS.name).join(', '))}">+${more}</span>` : '') + (subs.includes('?') ? '<span class="sub-tag" title="Subtitle file, language unknown">SUB</span>' : '');
}
const genreChip = g => `<span class="chip" style="color:${gcol(g)};border-color:${gcol(g)}">${esc(g)}</span>`;

function card(it) {
  const m = it.meta || {}, pend = !it.meta && S.act.meta && S.act.meta.done < S.act.meta.total;
  const hot = isAdmin() && (!it.meta || !m.found || m.fuzzy);
  const tip = m.title && m.title.toLowerCase() !== it.title.toLowerCase() ? `Matched: ${m.title}${m.year ? ' (' + m.year + ')' : ''}` : '';
  return `<article class="card" data-id="${it.id}">
  <div class="poster${pend ? ' pending' : ''}" ${tip ? `title="${esc(tip)}"` : ''}>${m.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(m.poster)}" alt="">` : `<div class="noposter">${esc(it.title)}</div>`}
    <span class="type ${it.type === 'show' ? 'series' : 'movie'}">${it.type === 'show' ? 'SERIES' : 'MOVIE'}</span>
    ${hot ? `<button class="assist hot" data-assist="${it.id}" title="This title is not matched yet or the match is a guess. Choose the right one.">Assist</button>` : ''}
    <span class="pbadge">${nnes(it.meta)}</span></div>
  <div class="info">
    <h3 title="${esc(it.title)}">${esc(it.title)} <small>${it.year || ''}</small>${m.fuzzy ? ' <span class="fz" title="Loose match. Check it with Assist.">?</span>' : ''}</h3>
    <div class="genres">${(m.genres || []).map(genreChip).join('')}</div>
    <div class="ratings">${cardRatings(m)}</div>
    <div class="tech">${it.quality ? `<span class="badge q${it.quality}">${it.quality}</span>` : ''}<span class="badge cont">${esc(it.container)}</span>${it.audio.map(audioBadge).join('')}</div>
    <div class="foot"><span class="size">${fmtSize(it.size)}${it.type === 'show' ? ` &middot; ${it.episodes} ep` : ''}</span><span class="flags">${flags(it.subs, it)}</span></div>
  </div></article>`;
}

/* ---------- donut chart ---------- */
function donut(data, fmt = v => v) {
  const tot = data.reduce((a, d) => a + d.value, 0);
  if (!tot) return '<div class="empty">No data yet</div>';
  const C = 2 * Math.PI * 48; let off = 0, segs = '';
  for (const d of data) {
    if (!d.value) continue;
    const f = d.value / tot;
    segs += `<circle cx="70" cy="70" r="48" fill="none" stroke="${d.color}" stroke-width="26" stroke-dasharray="${f * C} ${C}" stroke-dashoffset="${-off * C}" transform="rotate(-90 70 70)"/>`;
    off += f;
  }
  const svg = `<svg viewBox="0 0 140 140" width="150" height="150" role="img"><circle cx="70" cy="70" r="61" fill="none" stroke="var(--line)" stroke-width="3"/><circle cx="70" cy="70" r="35" fill="none" stroke="var(--line)" stroke-width="3"/>${segs}</svg>`;
  const leg = data.filter(d => d.value).map(d => `<li><i style="background:${d.color}"></i><span>${esc(d.label)}</span><span>${fmt(d.value)}</span></li>`).join('');
  return `<div class="chart">${svg}<ul class="legend">${leg}</ul></div>`;
}

/* ---------- toast ---------- */
function toast(msg, bad) {
  const d = document.createElement('div'); if (bad) d.className = 'bad'; d.textContent = msg;
  $('#toast').appendChild(d); setTimeout(() => d.remove(), bad ? 6000 : 3500);
}

/* ---------- auth ---------- */
async function boot() {
  applyTheme(ls.get('theme') || 'nether'); applySize(ls.get('size') || 'normal'); applySeason(ls.get('season') || 'auto');
  const st = await api.status();
  S.version = st.version || '';
  if (!st.hasUsers) return authScreen('setup');
  if (st.me) { S.me = st.me; return startApp(); }
  authScreen('login');
}
function authScreen(mode) {
  $('#root').innerHTML = `<div class="auth"><div class="authbox">${logo(7)}
    <h1 class="title">NNES</h1><p class="sub">Nether NFS Entertainment System</p><p class="ver">${S.version ? 'Version ' + esc(S.version) : ''}</p>
    <form id="af"><label>Username<input name="u" autocomplete="username" required autofocus></label>
    <label>Password<input name="p" type="password" autocomplete="${mode === 'setup' ? 'new-password' : 'current-password'}" required></label>
    <label id="codebox" hidden>Code from your authenticator app, or a recovery code<input name="code" autocomplete="one-time-code"></label>
    ${mode === 'setup' ? `<p class="hint">First launch: create the admin account. ${pwHint}</p>` : ''}
    <div class="err" id="ae"></div>
    <button class="btn primary">${mode === 'setup' ? 'Create admin account' : 'Enter the Nether'}</button>
    ${mode === 'setup' ? '' : '<button type="button" class="linkbtn" id="forgot">Forgot the password?</button>'}</form></div></div>`;
  if ($('#forgot')) $('#forgot').onclick = forgotScreen;
  $('#af').onsubmit = async e => {
    e.preventDefault(); const fd = new FormData(e.target);
    try {
      const r = await (mode === 'setup' ? api.setup(fd.get('u'), fd.get('p')) : api.login(fd.get('u'), fd.get('p'), fd.get('code') || ''));
      if (r.need2fa) { $('#codebox').hidden = false; $('#ae').textContent = ''; return $('#codebox input').focus(); }
      S.me = { name: r.name, role: r.role }; await startApp(); await showNews(); afterSignIn(r);
    }
    catch (err) { $('#ae').textContent = err.message; }
  };
}

/* ---------- shell ---------- */
async function startApp() {
  const mine = ls.get('theme.' + S.me.name); if (mine) applyTheme(mine);
  const size = ls.get('size.' + S.me.name); if (size) applySize(size);
  const season = ls.get('season.' + S.me.name); if (season) applySeason(season);
  S.servers = await api.servers.list();
  S.sid = localStorage.getItem('sid');
  if (!S.servers.find(s => s.id === S.sid)) S.sid = S.servers[0] ? S.servers[0].id : null;
  S.view = 'home'; S.items = [];
  shell();
  if (S.sid) loadLib(false); else render();
}
function shell() {
  $('#root').innerHTML = `<header class="top">
    <div class="brand">${logo(4)}<div><b>NNES <span class="ver">${S.version ? 'v' + esc(S.version) : ''}</span></b><small>Nether NFS Entertainment System</small></div></div>
    <nav><button class="btn" data-v="home">Home</button><button class="btn" data-v="library">Library</button><button class="btn" data-v="collections">Collections</button><button class="btn" data-v="suggest">Suggestions</button><button class="btn" data-v="cleanup">Cleanup</button>${isAdmin() ? '<button class="btn" data-v="files">Files</button>' : ''}<button class="btn" data-v="coming">Coming soon</button><button class="btn" data-v="settings">Settings</button><button class="btn" data-v="help">Help</button></nav>
    <div class="status"><div class="act" id="act" hidden>${logo(2, true)}<span id="actt"></span><button class="btn sm" id="stop" title="Stop reading and loading">Stop</button></div><button class="btn upd" id="upd" hidden></button><span id="popquota"></span><span id="disk"></span><span id="perm"></span></div>
    <div class="srvbox"><select id="srv" aria-label="Server"></select><button class="btn" id="rescan">Rescan</button></div>
    <span class="acct"><button class="who" id="acct" title="My account: password, 2FA, recovery codes">${esc(S.me.name)}<em>${esc(S.me.role)}</em></button><button class="btn" id="out">Log out</button></span></header><main id="view"></main>`;
  document.querySelectorAll('nav [data-v]').forEach(b => b.onclick = () => go(b.dataset.v));
  $('#srv').onchange = e => { S.sid = e.target.value; localStorage.setItem('sid', S.sid); loadLib(false); };
  $('#rescan').onclick = () => S.sid && loadLib(true);
  $('#stop').onclick = stopWork;
  $('#acct').onclick = () => accountDialog(false);
  $('#out').onclick = async () => { await api.logout(); S.me = null; authScreen('login'); };
  if (isAdmin()) { $('#upd').onclick = updateDialog; api.update.state().then(renderUpdate, () => {}); }
  fillServerSelect();
  const hh = () => { const h = $('.top'); if (h) document.documentElement.style.setProperty('--hh', h.offsetHeight + 'px'); };
  hh(); window.addEventListener('resize', hh);
  if (window.ResizeObserver) new ResizeObserver(hh).observe($('.top'));          // the header can grow to two rows
}
function fillServerSelect() {
  const el = $('#srv'); if (!el) return;
  el.innerHTML = S.servers.length ? S.servers.map(s => `<option value="${s.id}" ${s.id === S.sid ? 'selected' : ''}>${esc(s.name)}</option>`).join('') : '<option>No servers</option>';
}
function go(v) {
  S.view = v;
  if (S.stale && v !== 'files' && v !== 'settings' && S.sid) { S.stale = false; document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v)); return loadLib(false); }
  document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  render();
}
function render() {
  document.querySelectorAll('nav [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
  const v = $('#view'); if (!v) return;
  if (S.view === 'collections') return collectionsView();
  if (S.view === 'suggest') return suggestView();
  if (S.view === 'help') return helpView();
  if (S.view === 'coming') return comingView();
  if (S.view === 'settings') return settingsView();
  if (S.view === 'files') return isAdmin() ? filesView() : go('home');
  if (!S.servers.length) {
    v.innerHTML = `<div class="panel empty"><b>No server yet</b>${isAdmin() ? 'Open Settings and add your NFS server.' : 'Ask an admin to add a server.'}</div>`; return;
  }
  if (S.scanning) { v.innerHTML = `<div class="loading">${logo(8, true)}<p>Reading the library over NFS...</p><small>Large libraries can take a moment.</small><p><button class="btn" data-stop>Stop scan</button></p></div>`; return; }
  if (S.note && !S.items.length) { v.innerHTML = `<div class="panel empty"><b>${esc(S.note)}</b>Press Rescan to read the server again.</div>`; return; }
  if (S.err) { v.innerHTML = `<div class="panel empty"><b>Cannot read this server</b>${esc(S.err)}</div>`; return; }
  S.view === 'home' ? homeView() : S.view === 'cleanup' ? cleanupView() : libraryView();
}
async function loadLib(force) {
  const sid = S.sid; S.scanning = true; S.err = null; S.note = null; S.act = { scan: true, meta: null, probe: null }; renderAct(); render();
  try {
    const r = await api.lib.scan(sid, force); if (sid !== S.sid) return;
    api.pop.quota().then(q => { S.popQuota = q; renderPopQuota(); }).catch(() => {});
    if (r.cancelled) { S.note = 'Scan stopped'; toast('Scan stopped'); } else { S.items = r.items; S.perms = r.perms || null; S.subLangs = r.subLangs; S.audioLangs = r.audioLangs; }
  }
  catch (e) { if (sid !== S.sid) return; S.items = []; S.err = e.message; }
  S.act.scan = false; S.scanning = false; renderAct(); renderPerm(); render(); loadDisk(sid);
}
async function stopWork() {
  if (!S.sid) return;
  try { await api.lib.cancel(S.sid); } catch (e) { toast(e.message, true); }
  S.act.meta = null; S.act.probe = null; renderAct();
  if (!S.scanning) toast('Stopped. Posters and media info already loaded are kept; Rescan continues the rest.');
}
document.addEventListener('click', e => { if (e.target.closest('[data-stop]')) stopWork(); });
const resetAt = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); };
// MDBList requests today, in the header and in Settings
const popQuotaText = () => (S.popQuota ? `Used today: ${S.popQuota.used} of ${S.popQuota.limit}, as MDBList counts it for your whole account; resets at 00:00 UTC.` : 'The request count appears after the first lookup of the day.');
function renderPopQuota() {
  const note = $('#mnote'); if (note) note.textContent = popQuotaText();
  const el = $('#popquota'); if (!el) return;
  const q = S.popQuota;
  if (!q) { el.innerHTML = ''; return; }
  const bad = q.used >= q.limit;
  el.innerHTML = `<span class="perm ${bad ? 'ro' : q.used / q.limit > 0.9 ? 'warn' : 'rw'}" title="${esc(`MDBList requests today: ${q.used} of ${q.limit}. Resets at 00:00 UTC (${resetAt()} your time).`)}">MDBList ${bad ? 'LIMIT' : q.used + '/' + q.limit}</span>`;
}
function accessWord(p) { return !p ? 'Unknown' : p.write ? 'Read + write' : p.read ? 'Read only' : 'No access'; }
/* ---------- cleanup report: duplicates, missing subtitles, biggest, low quality ---------- */
const QRANK = { '4K': 4, '1080p': 3, '720p': 2, 'SD': 1 };
const dupKey = it => { const m = it.meta; return it.type + '|' + (m && m.found && !m.fuzzy && m.imdbId ? m.imdbId : it.title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^the /, '').replace(/[^a-z0-9]+/g, '') + '|' + (it.year || '')); };
const better = (a, b) => (QRANK[b.quality] || 0) - (QRANK[a.quality] || 0) || b.size - a.size;      // sort: best version first
function findDuplicates() {
  const g = new Map();
  for (const it of S.items) { const k = dupKey(it); (g.get(k) || g.set(k, []).get(k)).push(it); }
  return [...g.values()].filter(x => x.length > 1).map(x => x.sort(better)).sort((a, b) => b.slice(1).reduce((s, i) => s + i.size, 0) - a.slice(1).reduce((s, i) => s + i.size, 0));
}
S.cl = S.cl || { subs: 'none', big: 'all', more: {} };
function clRow(it, note) {
  const m = it.meta || {}, loc = it.loc ? it.loc.path : '';
  return `<tr data-open="${it.id}" title="Click to open this title"><td class="t"><b>${esc(it.title)}</b> <small>${it.year || ''}</small> <span class="type ${it.type === 'show' ? 'series' : 'movie'}">${it.type === 'show' ? 'SERIES' : 'MOVIE'}</span>${loc ? `<br><small class="path">${esc(loc)}</small>` : ''}${note ? `<br><small>${note}</small>` : ''}</td>
    <td>${it.quality ? `<span class="badge q${it.quality}">${it.quality}</span>` : ''}<span class="badge cont">${esc(it.container || '')}</span></td>
    <td>${(it.audio || []).map(audioBadge).join('')}</td><td class="num">${fmtSize(it.size)}${it.type === 'show' ? `<br><small>${it.episodes} ep</small>` : ''}</td><td>${flags(it.subs)}</td></tr>`;
}
const clTable = rows => `<table class="cltbl"><thead><tr><th>Title</th><th>Quality</th><th>Audio</th><th>Size</th><th>Subs</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
function clSection(key, title, sub, rows, extra = '') {
  const open = S.cl.more[key], shown = open ? rows : rows.slice(0, 15);
  return `<section class="panel"><h2>${title} <small>${rows.length}</small></h2><p class="note">${sub}</p>${extra}${rows.length ? clTable(shown) : '<div class="empty">Nothing here. Nice and tidy.</div>'}
    ${rows.length > 15 ? `<button class="btn sm" data-clmore="${key}">${open ? 'Show less' : 'Show all ' + rows.length}</button>` : ''}</section>`;
}
function cleanupView() {
  const v = $('#view'); if (!v) return;
  const dups = findDuplicates(), reclaim = dups.reduce((s, g) => s + g.slice(1).reduce((x, i) => x + i.size, 0), 0);
  const mine = mySubs(), subOpts = [['none', 'no subtitles at all'], ...(mine.length > 1 ? [['mine', 'none in my languages']] : []), ...mine.map(k => [k, 'no ' + LANGS.name(k) + ' subtitles'])];
  const f = subOpts.some(o => o[0] === S.cl.subs) ? S.cl.subs : 'none', noSub = S.items.filter(i => !covered(i) && (f === 'none' ? !i.subs.length : f === 'mine' ? !mine.some(k => i.subs.includes(k)) : !i.subs.includes(f))).sort((a, b) => b.size - a.size);
  const big = S.items.filter(i => S.cl.big === 'all' || i.type === S.cl.big).sort((a, b) => b.size - a.size).slice(0, 25);
  const low = S.items.filter(i => i.quality === 'SD' || i.quality === '720p').sort((a, b) => (QRANK[a.quality] || 0) - (QRANK[b.quality] || 0) || b.size - a.size);
  const total = S.items.reduce((s, i) => s + i.size, 0);
  const dupRows = dups.map(g => `<tbody class="grp">${g.map((it, i) => clRow(it, i === 0 ? '<b class="keep">Best version</b>' : 'Could be removed (' + fmtSize(it.size) + ')')).join('')}</tbody>`);
  v.innerHTML = `<div class="tiles">
    <div class="tile"><b>${dups.length}</b><span>titles with more than one version</span></div>
    <div class="tile"><b>${fmtSize(reclaim)}</b><span>could be freed by removing the lesser versions</span></div>
    <div class="tile"><b>${S.items.filter(lacksSubs).length}</b><span>titles that need subtitles</span></div>
    <div class="tile"><b>${low.length}</b><span>titles below Full HD</span></div>
    <div class="tile"><b>${fmtSize(total)}</b><span>whole library</span></div></div>
  <p class="note">This report only lists candidates; nothing is changed here. To rename, move or delete, open a title and choose Show in Files.${isAdmin() ? '' : ' Only admins can change files.'}</p>
  <section class="panel"><h2>Duplicates <small>${dups.length}</small></h2><p class="note">The same title and year found more than once, for example as 720p and 1080p. The best version is the highest resolution, then the biggest file. Check audio and subtitles before deleting: the smaller copy may be the one with the language you need.</p>
    ${dups.length ? `<table class="cltbl"><thead><tr><th>Title</th><th>Quality</th><th>Audio</th><th>Size</th><th>Subs</th></tr></thead>${(S.cl.more.dups ? dupRows : dupRows.slice(0, 10)).join('')}</table>${dups.length > 10 ? `<button class="btn sm" data-clmore="dups">${S.cl.more.dups ? 'Show less' : 'Show all ' + dups.length}</button>` : ''}` : '<div class="empty">No duplicates found. Nice and tidy.</div>'}</section>
  ${clSection('subs', 'Missing subtitles', 'Biggest first. Titles whose audio is in a language you understand are left out (Settings).', noSub.map(i => clRow(i)),
    `<label class="inl">Show titles with <select data-clsel="subs">${subOpts.map(([v, t]) => `<option value="${v}"${f === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`)}
  ${clSection('big', 'Biggest titles', 'The 25 titles that take the most room.', big.map(i => clRow(i)),
    `<label class="inl">Show <select data-clsel="big"><option value="all"${S.cl.big === 'all' ? ' selected' : ''}>movies and series</option><option value="movie"${S.cl.big === 'movie' ? ' selected' : ''}>movies only</option><option value="show"${S.cl.big === 'show' ? ' selected' : ''}>series only</option></select></label>`)}
  ${clSection('low', 'Below Full HD', 'SD and 720p titles, worst first. Candidates for an upgrade. Titles without a detected quality are not listed.', low.map(i => clRow(i)))}`;
}
document.addEventListener('click', e => {
  const o = e.target.closest('[data-open]'); if (o && S.view === 'cleanup') return itemMenu(o.dataset.open);
  const mo = e.target.closest('[data-clmore]'); if (mo) { S.cl.more[mo.dataset.clmore] = !S.cl.more[mo.dataset.clmore]; cleanupView(); }
});
document.addEventListener('change', e => { const s = e.target.closest('[data-clsel]'); if (s) { S.cl[s.dataset.clsel] = s.value; cleanupView(); } });

/* ---------- free space ---------- */
async function loadDisk(sid) {
  S.disk = null; renderDisk();
  try { const d = await api.disk.get(sid); if (sid === S.sid) { S.disk = d; renderDisk(); } } catch { /* not every server can report it */ }
}
function renderDisk() {
  const el = $('#disk'); if (!el) return;
  const d = S.disk; if (!d || !d.total) { el.innerHTML = ''; return; }
  const free = d.avail != null ? d.avail : d.free, pct = Math.max(0, Math.min(100, Math.round((1 - free / d.total) * 100))), low = free / d.total < 0.1;
  el.innerHTML = `<span class="disk${low ? ' low' : ''}" title="${esc(`Server disk: ${fmtSize(d.total - free)} used of ${fmtSize(d.total)} (${pct}%). ${fmtSize(free)} free.${low ? ' Less than 10% is free.' : ''}`)}"><i style="width:${pct}%"></i><b>${fmtSize(free)} free</b></span>`;
}

/* ---------- export ---------- */
const csvCell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };   // leading ' stops spreadsheet formulas
function exportRows() {
  return filtered().map(it => { const m = it.meta || {}; return {
    Title: it.title, Year: it.year || '', Type: it.type === 'show' ? 'Series' : 'Movie', Genres: (m.genres || []).join(', '),
    IMDb: m.imdb ?? '', Popcornmeter: popOf(m) != null ? popOf(m) + '%' : '', NNES: (scoreOf(m) || {}).v ?? '', Quality: it.quality || '', Container: it.container || '',
    Audio: (it.audio || []).join(', '), Episodes: it.type === 'show' ? it.episodes : '', SizeGB: (it.size / 2 ** 30).toFixed(2),
    AudioLanguages: (it.alang || []).map(LANGS.name).join(', '), Subtitles: (it.subs || []).map(LANGS.name).join(', '), IMDbLink: m.imdbId ? 'https://www.imdb.com/title/' + m.imdbId + '/' : '' }; });
}
function exportHtml(rows) {
  const cols = Object.keys(rows[0] || { Title: 1 }).filter(c => c !== 'IMDbLink');
  const cell = (r, c) => c === 'Title' && r.IMDbLink ? `<a href="${esc(r.IMDbLink)}">${esc(r.Title)}</a>` : esc(r[c]);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>NNES library</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;background:#140a0a;color:#f1e3d3;font:14px/1.4 Consolas,monospace}header{padding:16px 20px;background:#2a0e0e;border-bottom:3px solid #c0561a}h1{margin:0;font-size:20px;color:#ffd75e}
p{margin:4px 0 0;opacity:.7}input{margin:14px 20px;padding:8px 10px;width:min(420px,90%);background:#1f0f0f;border:2px solid #5a2a1a;color:inherit;font:inherit}
table{border-collapse:collapse;margin:0 20px 30px;width:calc(100% - 40px)}th,td{padding:6px 9px;border-bottom:1px solid #3a1c14;text-align:left;white-space:nowrap}th{position:sticky;top:0;background:#2a0e0e;cursor:pointer;color:#ffd75e}
a{color:#ff9d4d}tr:hover td{background:#221010}td:first-child{white-space:normal}</style></head><body>
<header><h1>NNES library</h1><p>${rows.length} titles &middot; exported ${new Date().toLocaleDateString()}</p></header>
<input id="q" placeholder="Filter..." oninput="f()"><table id="t"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>
${rows.map(r => `<tr>${cols.map(c => `<td>${cell(r, c)}</td>`).join('')}</tr>`).join('\n')}</tbody></table>
<script>function f(){var q=document.getElementById('q').value.toLowerCase();document.querySelectorAll('#t tbody tr').forEach(function(r){r.hidden=r.textContent.toLowerCase().indexOf(q)<0})}
document.querySelectorAll('#t th').forEach(function(h,i){var d=1;h.onclick=function(){var b=document.querySelector('#t tbody'),rs=[].slice.call(b.rows);d=-d;rs.sort(function(a,c){var x=a.cells[i].textContent,y=c.cells[i].textContent,nx=parseFloat(x),ny=parseFloat(y);return (isNaN(nx)||isNaN(ny)?x.localeCompare(y):nx-ny)*d});rs.forEach(function(r){b.appendChild(r)})}})</script></body></html>`;
}
async function doExport(kind) {
  const rows = exportRows(); if (!rows.length) return toast('Nothing to export with the current filters', true);
  const text = kind === 'csv' ? [Object.keys(rows[0]).join(','), ...rows.map(r => Object.values(r).map(csvCell).join(','))].join('\r\n') : exportHtml(rows);
  try { const p = await api.exportLib(kind, text); if (p) toast(`Saved ${rows.length} titles to ${p}`); } catch (e) { toast(e.message, true); }
}

function renderPerm() {
  const el = $('#perm'); if (!el) return;
  const p = S.perms;
  el.innerHTML = p ? `<span class="perm ${p.write ? 'rw' : 'ro'}" title="${esc('Access for this PC: ' + [p.read && 'read', p.write && 'write', p.delete && 'delete'].filter(Boolean).join(', ') + (p.mode ? ` (folder ${p.mode}, owner ${p.uid}:${p.gid})` : ''))}">${p.write ? 'READ + WRITE' : 'READ ONLY'}</span>` : '';
}
function renderAct() {
  const el = $('#act'); if (!el) return;
  const a = S.act, parts = [];
  if (a.scan) parts.push('Reading NFS');
  if (a.meta) parts.push(`Posters and ratings ${a.meta.done}/${a.meta.total}`);
  if (a.probe) parts.push(`Media info ${a.probe.done}/${a.probe.total}`);
  el.hidden = !parts.length;
  $('#actt').textContent = parts.join('  \u00b7  ');
}

/* ---------- home ---------- */
function homeView() {
  const it = S.items, movies = it.filter(i => i.type === 'movie'), shows = it.filter(i => i.type === 'show');
  const libSize = it.reduce((a, i) => a + i.size, 0);
  const gc = {}; it.forEach(i => ((i.meta && i.meta.genres) || []).forEach(g => gc[g] = (gc[g] || 0) + 1));
  const ge = Object.entries(gc).sort((a, b) => b[1] - a[1]);
  const genres = ge.slice(0, 8).map(([label, value]) => ({ label, value, color: gcol(label) }));
  const rest = ge.slice(8).reduce((a, e) => a + e[1], 0); if (rest) genres.push({ label: 'Other', value: rest, color: '#6b7280' });
  const qc = { '4K': 0, '1080p': 0, '720p': 0, SD: 0, Unknown: 0 }; it.forEach(i => qc[i.quality || 'Unknown']++);
  const qcol = { '4K': '#e7b933', '1080p': '#2563eb', '720p': '#0e7490', SD: '#6b7280', Unknown: '#9a8f8f' };
  const AC = { 'DTS-HD MA': ['DTS-HD MA', '#b91c1c'], 'DTS:X': ['DTS:X', '#ef4444'], 'DTS-HD': ['DTS-HD', '#dc2626'], DTS: ['DTS', '#f87171'], TrueHD: ['TrueHD', '#1d4ed8'], EAC3: ['DD+ (EAC3)', '#3b82f6'],
    AC3: ['DD (AC3)', '#93c5fd'], AAC: ['AAC', '#16a34a'], FLAC: ['FLAC', '#eab308'], Opus: ['Opus', '#a855f7'], MP3: ['MP3', '#f59e0b'], PCM: ['PCM', '#14b8a6'] };
  const ac = {}; it.forEach(i => { const k = i.audio && i.audio[0] ? i.audio[0] : 'Unknown'; ac[k] = (ac[k] || 0) + 1; });
  const audioData = Object.entries(ac).sort((a, b) => b[1] - a[1]).map(([k, value]) => ({ label: (AC[k] || [k])[0], value, color: (AC[k] || [0, k === 'Unknown' ? '#6b7280' : '#9ca3af'])[1] }));
  const sizeOf = list => list.reduce((a, i) => a + i.size, 0);
  const fhd = it.filter(i => i.quality === '4K' || i.quality === '1080p').length;
  const noSubs = it.filter(lacksSubs).length;
  $('#view').innerHTML = `<div class="tiles">
    <div class="tile"><b>${movies.length}</b><span>movies</span></div>
    <div class="tile"><b>${shows.length}</b><span>series</span></div><div class="tile"><b>${fmtSize(libSize)}</b><span>library size</span></div>
    <div class="tile"><b>${fhd}</b><span>Full HD or better</span></div><div class="tile"><b>${noSubs}</b><span>without subtitles</span></div><div class="tile"><b class="sm">${accessWord(S.perms)}</b><span>your access to this server</span></div></div>
    <div class="charts">
    <section class="panel"><h2>Movies and series</h2>${donut([{ label: 'Movies', value: movies.length, color: '#ff7a1a' }, { label: 'Series', value: shows.length, color: '#a855f7' }])}</section>
    <section class="panel"><h2>Genres</h2>${genres.length ? donut(genres) : '<div class="empty">Genres appear once metadata is loaded. Add your MDBList key in Settings.</div>'}</section>
    <section class="panel"><h2>Library size</h2>${donut([{ label: 'Movies', value: sizeOf(movies), color: '#ff7a1a' }, { label: 'Series', value: sizeOf(shows), color: '#a855f7' }], fmtSize)}</section>
    <section class="panel"><h2>Video quality</h2>${donut(Object.keys(qc).map(k => ({ label: k, value: qc[k], color: qcol[k] })))}</section>
    <section class="panel"><h2>Audio</h2>${donut(audioData)}</section>
</div>`;
}

/* ---------- library ---------- */
function filtered() {
  wantPop(S.items);
  const f = S.f, q = f.q.toLowerCase();
  const a = S.items.filter(it => {
    const g = (it.meta && it.meta.genres) || [];
    if (f.type !== 'all' && it.type !== f.type) return false;
    if (q && !(it.title.toLowerCase().includes(q) || String(it.year || '').includes(q) || g.join(' ').toLowerCase().includes(q))) return false;
    if (f.genre !== 'all' && !g.includes(f.genre)) return false;
    if (f.quality !== 'all' && it.quality !== f.quality) return false;
    if (!onPlatform(it)) return false;
    if (f.sub === 'none' && !lacksSubs(it)) return false;
    if (f.sub !== 'all' && f.sub !== 'none' && !it.subs.includes(f.sub)) return false;
    return true;
  });
  const n = x => x || 0;
  const cmp = { title: (x, y) => x.title.localeCompare(y.title), imdb: (x, y) => n(y.meta && y.meta.imdb) - n(x.meta && x.meta.imdb),
    rt: (x, y) => n(popOf(y.meta)) - n(popOf(x.meta)), nnes: (x, y) => n((scoreOf(y.meta) || {}).v) - n((scoreOf(x.meta) || {}).v), size: (x, y) => y.size - x.size, year: (x, y) => n(y.year) - n(x.year) }[f.sort];
  return a.sort(cmp);
}
function libraryView() {
  const f = S.f, genres = [...new Set(S.items.flatMap(i => (i.meta && i.meta.genres) || []))].sort();
  if (f.sub !== 'all' && f.sub !== 'none' && !mySubs().includes(f.sub)) f.sub = 'all';
  const sel = (id, label, opts, val) => `<label>${label}<select id="${id}">${opts.map(([v, t]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  $('#view').innerHTML = `<div class="bar"><label class="grow">Search<input id="fq" placeholder="Title, year or genre" value="${esc(f.q)}"></label>
    ${sel('ft', 'Type', [['all', 'All'], ['movie', 'Movies'], ['show', 'Series']], f.type)}
    ${sel('fg', 'Genre', [['all', 'All genres'], ...genres.map(g => [g, g])], f.genre)}
    ${sel('fqq', 'Quality', [['all', 'Any'], ['4K', '4K'], ['1080p', '1080p'], ['720p', '720p'], ['SD', 'SD']], f.quality)}
    <label>Platform<select id="fp"></select></label>
    ${sel('fs', 'Subtitles', [['all', 'Any'], ...mySubs().map(k => [k, LANGS.name(k)]), ['none', 'None']], f.sub)}
    ${sel('fo', 'Sort by', [['title', 'Title'], ['nnes', 'NNES score'], ['imdb', 'IMDb score'], ['rt', 'Audience score'], ['size', 'Size'], ['year', 'Year']], f.sort)}
    <button class="btn primary pickme" data-pickme title="A random title from what the filters show">Pick me something</button><span class="count" id="cnt"></span><span class="xport"><button class="btn sm" data-export="csv" title="Save the titles shown here as a spreadsheet file">Export CSV</button><button class="btn sm" data-export="html" title="Save the titles shown here as a web page you can share">Export HTML</button></span></div><div class="grid" id="grid"></div><p class="note" id="fpnote"></p>`;
  const bind = (id, key) => $(id).oninput = e => { f[key] = e.target.value; drawGrid(); };
  $('#view').insertAdjacentHTML('beforeend', '<p class="note" id="popstate"></p><p class="note">Audience score: Rotten Tomatoes Popcornmeter. Data via <a href="#" data-mdblist>MDBList</a>.</p>');
  bind('#fq', 'q'); bind('#ft', 'type'); bind('#fg', 'genre'); bind('#fqq', 'quality'); bind('#fs', 'sub'); bind('#fo', 'sort'); bind('#fp', 'platform');
  fillPlatforms(); wantInfo();
  drawGrid();
}
function drawGrid() {
  const g = $('#grid'); if (!g) return;
  wantInfo();
  const a = filtered();
  $('#cnt').textContent = `${a.length} of ${S.items.length} titles`;
  drawPopState();
  g.innerHTML = a.length ? a.map(card).join('') : '<div class="empty" style="grid-column:1/-1"><b>Nothing matches</b>Loosen the filters or rescan the server.</div>';
}

// the services' logos, loaded from where they publish them; the name stands in if a picture cannot be loaded
const BRANDS = {
  tmdb: ['TMDB', 'https://www.themoviedb.org/assets/2/v4/logos/v2/blue_square_2-d537fb228cf3ded904ef09b136fe3fec72548ebc1fea3fbbd1ad9e36364db38b.svg'],
  mdblist: ['MDBList', 'https://cdn.simpleicons.org/mdblist/000000']
};
const brand = k => `<span class="brandlogo b-${k}"><img referrerpolicy="no-referrer" data-brand src="${BRANDS[k][1]}" alt="${BRANDS[k][0]} logo"><b>${BRANDS[k][0]}</b></span>`;
document.addEventListener('error', e => { if (e.target.matches && e.target.matches('img[data-brand]')) e.target.remove(); }, true);

/* ---------- settings ---------- */
// a collapsible list of languages with ticks; the hidden input carries the chosen keys ("en,hr") so the settings form can send them
const langPicker = (name, label, selected) => `<div class="wide lp"><input type="hidden" name="${name}" value="${esc(selected.join(','))}"><details><summary><b>${label}:</b> <span data-lpsum="${name}">${selected.length ? esc(selected.map(LANGS.name).join(', ')) : 'none'}</span></summary>
  <div class="lgrid">${LANGS.list.map(l => `<label class="lopt"><input type="checkbox" data-lp="${name}" value="${l.key}"${selected.includes(l.key) ? ' checked' : ''}>${flag(l.key)}<span>${esc(l.name)}</span></label>`).join('')}</div></details></div>`;
const appearancePanel = () => `<section class="panel"><h2>Appearance</h2><div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button type="button" class="theme${k === S.theme ? ' on' : ''}" data-theme-pick="${k}"><span class="sw">${t.sw.map(c => `<i style="background:${c}"></i>`).join('')}</span><b>${t.name}</b><small>${t.note}</small></button>`).join('')}</div>
  <div class="sizes"><span>Text size</span>${Object.entries(SIZES).map(([k, s]) => `<button type="button" class="btn sm${k === (S.size || 'normal') ? ' on' : ''}" data-size-pick="${k}">${s[0]}</button>`).join('')}</div>
  <div class="sizes"><span>Season decorations</span>${Object.entries(SEASON.choices).map(([k, t]) => `<button type="button" class="btn sm${k === SEASON.choice ? ' on' : ''}" data-season-pick="${k}">${t}</button>`).join('')}</div>
  <p class="note">The choice is remembered per user on this PC.</p></section>`;
async function settingsView() {
  const v = $('#view');
  if (!isAdmin()) {   // read-only users only get the look of the app
    v.innerHTML = `<div class="cols">${appearancePanel()}</div>`;
    v.onclick = ev => { const tp = ev.target.closest('[data-theme-pick]'); if (tp) applyTheme(tp.dataset.themePick, true); const sp = ev.target.closest('[data-size-pick]'); if (sp) applySize(sp.dataset.sizePick, true); const se = ev.target.closest('[data-season-pick]'); if (se) applySeason(se.dataset.seasonPick, true); };
    return;
  }
  v.innerHTML = `<div class="loading">${logo(6, true)}<p>Loading settings...</p></div>`;
  const [users, set] = await Promise.all([api.users.list(), api.settings.get()]);
  const e = S.edit, first = !S.servers.length;
  const dflt = { name: 'Entertainment', host: '192.168.1.25', exportPath: '/mnt/entertainment', mode: 'nfs', probe: 'client', drive: 'Z' };
  const val = k => esc(e && e[k] !== undefined ? e[k] : (!e && first ? dflt[k] || '' : (!e && (k === 'mode' || k === 'probe') ? dflt[k] : '')));
  const opt = (k, v, t) => `<option value="${v}" ${val(k) === v ? 'selected' : ''}>${t}</option>`;
  const srvRows = S.servers.map(s => `<div class="row"><div class="grow"><b>${esc(s.name)}</b><br><small>${esc(s.host)}${esc(s.mode === 'smb' ? '\\' + s.share : s.exportPath || '')} &middot; ${s.mode === 'nfs' ? 'direct NFS' : s.mode === 'smb' ? 'SMB share' : 'mount ' + (s.drive ? esc(s.drive) + ':' : 'network path')}</small></div>
    <div class="btns"><button class="btn sm" data-act="test" data-id="${s.id}">Test</button>
    ${s.mode === 'mount' ? `<button class="btn sm" data-act="mount" data-id="${s.id}">Mount</button>` : ''}${s.mode === 'smb' ? `<button class="btn sm" data-act="connect" data-id="${s.id}" title="Sign in to the share with Windows">Connect</button>` : ''}
    <button class="btn sm" data-act="edit" data-id="${s.id}">Edit</button><button class="btn sm danger" data-act="delsrv" data-id="${s.id}">Delete</button></div></div>`).join('') || '<div class="empty">No servers yet</div>';
  v.innerHTML = `<div class="cols">
  <h2 class="grp">Servers and users</h2>
  <section class="panel"><h2>Servers</h2>${srvRows}</section>
  <section class="panel"><h2>${e && e.id ? 'Edit server' : 'Add server'}</h2><form id="sf" class="form">
    <label>Name<input name="name" value="${val('name')}" required></label><label>Host or IP<span data-only="mount"> (optional with a drive letter)</span><input name="host" id="shost" value="${val('host')}" placeholder="192.168.1.25"></label>
    <label class="wide">How NNES reads the library<select name="mode" id="smode">${opt('mode', 'nfs', 'Direct NFS (recommended: no mount needed)')}${opt('mode', 'mount', 'Windows NFS mount / network path')}${opt('mode', 'smb', 'SMB (Windows share, Samba)')}</select></label>
    <label data-only="nfs mount">Export path on server<input name="exportPath" value="${val('exportPath')}" placeholder="/mnt/entertainment"></label>
    <label data-only="smb">Share name<input name="share" value="${val('share')}" placeholder="Entertainment"></label>
    <label data-only="smb">User name (optional, for the Connect button)<input name="smbUser" value="${val('smbUser')}" placeholder="leave empty for a share without login"></label>
    <p class="note wide" data-only="smb">NNES reads the share through Windows. Press <b>Connect</b> in the server list to sign in; Windows remembers it. The password is never saved by NNES.</p>
    <label>Sub-folder to scan (optional)<input name="subdir" value="${val('subdir')}" placeholder="Movies"></label>
    <label data-only="nfs">Mapped drive (used only if Play mode is "mapped drive")<input name="playRoot" value="${val('playRoot')}" placeholder="Z:"></label>
    <label data-only="mount">Windows drive letter (empty = use network path)<input name="drive" value="${val('drive')}" maxlength="2" placeholder="Z"></label>
    <p class="note wide" data-only="mount">Windows already knows the server once a drive letter is mapped, so Host/IP and export path are only needed for a network path (no drive letter) and for the Mount button.</p>
    <label data-only="nfs">Access as user ID (UID)<input name="nfsUid" value="${val('nfsUid')}" placeholder="blank = Windows anonymous"></label>
    <label data-only="nfs">Access as group ID (GID)<input name="nfsGid" value="${val('nfsGid')}" placeholder="blank = Windows anonymous"></label>
    <p class="note wide" data-only="nfs">NFS has no passwords. The server decides by this PC's IP address (its export list) and by the user and group ID NNES claims. Leave both at 0 unless the folder is not readable by everyone; run <code>id username</code> on the server to find a user's IDs. Kerberos (sec=krb5) is not supported.</p>
    <label class="wide">Read codecs, audio and embedded subtitles<select name="probe">${opt('probe', 'client', 'Yes, with MediaInfo (reads only the start of each file)')}${opt('probe', 'off', 'No, guess from file names')}</select></label>
    <div class="acts wide"><button class="btn primary">Save server</button>${e ? '<button type="button" class="btn" data-act="cancel">Cancel</button>' : ''}</div></form></section>
  <section class="panel"><h2>Users</h2>${users.map(u => `<div class="row"><div class="grow"><b>${esc(u.name)}</b> <small>${esc(u.role)}${u.twoFactor ? ' &middot; 2FA' : ''}</small></div>
    ${u.name === S.me.name ? '' : `<button class="btn sm" data-act="resetuser" data-id="${esc(u.name)}" title="Set a temporary password and switch off 2FA">Reset password</button><button class="btn sm danger" data-act="deluser" data-id="${esc(u.name)}">Delete</button>`}</div>`).join('')}
    <form id="uf" class="form" style="margin-top:14px"><label>Username<input name="n" required></label><label>Password<input name="p" type="password" autocomplete="new-password" required minlength="12" title="At least 12 characters"></label>
    <label>Role<select name="r"><option value="user">user (read-only)</option><option value="admin">admin</option></select></label>
    <div class="acts" style="align-self:end;margin:0"><button class="btn primary">Add user</button></div></form></section>
  <h2 class="grp">Appearance and languages</h2>
  ${appearancePanel()}
  <form id="gf" class="gform">
  <section class="panel"><h2>Languages</h2><div class="form">
    ${langPicker('subLangs', 'Subtitle languages I want (used for the search, the flags and the filters)', set.subLangs || ['en', 'hr'])}
    ${langPicker('audioLangs', 'Audio languages I understand without subtitles', set.audioLangs || [])}
  </div></section>
  <h2 class="grp">Online services</h2>
  <section class="panel"><h2>Posters, ratings and trailers (MDBList)</h2><div class="form">
    <label class="wide">MDBList API key (free at mdblist.com, under Preferences)<input name="mdbKey" type="password" autocomplete="off" value="${esc(set.mdbKey || '')}"></label>
    <p class="note wide">Needed for posters, matching, ratings, trailers and backdrops. A free key allows 1000 requests a day.</p>
    <p class="note wide brands">${brand('mdblist')} Data via <a href="#" data-mdblist>MDBList</a>.</p>
    <p class="note wide" id="mnote">${esc(popQuotaText())}</p>
  </div></section>
  <section class="panel"><h2>Cast, Coming soon, missing episodes (TMDB, optional)</h2><div class="form">
    <label class="wide">TMDB API key or read access token (free at themoviedb.org, Settings, API)<input name="tmdbKey" type="password" autocomplete="off" value="${esc(set.tmdbKey || '')}"></label>
    <label class="wide">Country for cinema dates (two letters)<input name="tmdbRegion" maxlength="2" value="${esc(set.tmdbRegion || 'HR')}"></label>
    <p class="note wide brands">${brand('tmdb')} ${TMDB_NOTE}</p>
  </div></section>
  <section class="panel"><h2>Subtitles (OpenSubtitles)</h2><div class="form">
    <label class="wide">OpenSubtitles API key (for Find subtitles)<input name="osKey" type="password" autocomplete="off" value="${esc(set.osKey || '')}" placeholder="from opensubtitles.com > API consumers"></label>
    <h3 class="sub">Your account (optional: raises the daily limit from 5 to 20)</h3>
    <label>OpenSubtitles user name (optional)<input name="osUser" autocomplete="off" value="${esc(set.osUser || '')}" placeholder="raises the daily limit"></label>
    <label>Daily download limit<input name="osLimit" inputmode="numeric" value="${esc(set.osLimit || '')}" placeholder="empty = 5, or 20 signed in"></label>
    <div class="wide toolbox"><input id="ospw" type="password" autocomplete="off" placeholder="OpenSubtitles password"><label class="inl"><input type="checkbox" id="osrem"> Remember (encrypted by Windows)</label><button type="button" class="btn sm" id="ossign">Sign in</button><button type="button" class="btn sm" id="ostest" title="Free: checks the API key and your account, no download is used">Test</button><button type="button" class="btn sm" id="ossout" hidden>Sign out</button></div>
    <div class="wide toolbox"><span id="osst">Checking OpenSubtitles...</span></div>
  </div></section>
  <h2 class="grp">This PC</h2>
  <section class="panel"><h2>Playback</h2><div class="form">
    <label class="wide">Play mode<select name="playMode"><option value="stream"${set.playMode !== 'drive' ? ' selected' : ''}>Stream over NFS through NNES (default)</option><option value="drive"${set.playMode === 'drive' ? ' selected' : ''}>Use the mapped drive set on the server (Edit server &gt; Mapped drive for Play)</option></select></label>
    <label class="wide">Video player for the Play button (optional)<input name="playerPath" value="${esc(set.playerPath || '')}" placeholder="C:\\Program Files\\VideoLAN\\VLC\\vlc.exe"></label>
    <div class="wide toolbox"><span id="playst">Checking for a video player...</span><button type="button" class="btn sm" id="playpick">Choose player...</button></div>
  </div></section>
  <section class="panel"><h2>Media info</h2><div class="form">
    <div class="wide toolbox"><span id="toolst">Checking for MediaInfo...</span><button type="button" class="btn sm" id="tooldl" hidden>Download MediaInfo</button></div>
    <label class="wide">Use a different MediaInfo.exe or ffprobe.exe (optional)<input name="probeTool" value="${esc(set.probeTool || '')}" placeholder="C:\\tools\\MediaInfo\\MediaInfo.exe"></label>
  </div></section>
  <section class="panel"><h2>Updates</h2><div class="form">
    <label class="wide">Look for updates<select name="updateAuto"><option value="on"${set.updateAuto !== 'off' ? ' selected' : ''}>Check when NNES starts</option><option value="off"${set.updateAuto === 'off' ? ' selected' : ''}>Never (check by hand)</option></select></label>
    <label class="wide">Update channel<select name="updateChannel"><option value="stable"${set.updateChannel !== 'beta' ? ' selected' : ''}>Stable releases only</option><option value="beta"${set.updateChannel === 'beta' ? ' selected' : ''}>Stable and beta</option></select></label>
    <div class="wide toolbox"><span id="updst">${updStatus(S.upd || { state: 'idle', current: '' })}</span><button type="button" class="btn sm" id="updcheck">Check for updates</button></div>
  </div></section>
  <section class="panel"><h2>Torrent downloads (optional)</h2><div class="form">
    <div class="wide toolbox"><span id="torst">${set.torrents ? `On. Terms accepted by ${esc(set.torrents.by)} on ${new Date(set.torrents.at).toLocaleDateString()}.` : 'Off. The Torrent button is not shown.'}</span><button type="button" class="btn sm" id="torbtn">${set.torrents ? 'Turn off' : 'Turn on...'}</button></div>
  </div></section>
  <div class="savebar"><button class="btn primary">Save</button><button type="button" class="btn" data-act="clearcache">Clear poster and rating cache</button><button type="button" class="btn" data-act="clearprobe">Clear media info cache</button></div>
  </form></div>`;
  const syncMode = () => { document.querySelectorAll('[data-only]').forEach(el => { el.style.display = el.dataset.only.split(' ').includes($('#smode').value) ? '' : 'none'; }); $('#shost').required = $('#smode').value !== 'mount'; };
  $('#smode').onchange = syncMode; syncMode();
  const toolStatus = async () => {
    const t = await api.tools.status().catch(x => ({ error: x.message })), el = $('#toolst'), b = $('#tooldl');
    if (!el) return;
    el.innerHTML = t.error ? esc(t.error) : `Media info tool: ${t.kind === 'bundled' ? 'MediaInfo (included with NNES)' : t.kind === 'custom' ? 'your own tool' : 'found on this PC'}<code class="path">${esc(t.path)}</code>`;
    el.className = t.error ? 'bad' : 'good'; b.hidden = !t.error;
  };
  toolStatus();
  // applied at once, without the Save button, and without redrawing the other fields
  let torOn = !!set.torrents;
  const torShow = () => { $('#torst').textContent = torOn ? 'On. The Torrent button is in the Files tab.' : 'Off. The Torrent button is not shown.'; $('#torbtn').textContent = torOn ? 'Turn off' : 'Turn on...'; };
  const torSet = async (on, accepted) => { try { torOn = await api.torrents(on, accepted); torShow(); toast(torOn ? 'Torrent downloads turned on' : 'Torrent downloads turned off'); } catch (err) { toast(err.message, true); } };
  $('#torbtn').onclick = () => {
    if (torOn) return torSet(false);
    const M = openModal(`${head('Legal warning', false)}<div class="warn"><b>Read this before turning torrent downloads on.</b><br><br>
      Downloading or sharing copyrighted films, series, subtitles or other material without the permission of the rights holder is illegal in many countries and can lead to fines or legal action. While a torrent downloads, parts of it are also uploaded to others, and they can see your IP address.<br><br>
      This feature is for material you have the right to download. You alone are responsible for what you download and share and for following the laws that apply to you.<br><br>
      NNES is provided "as is", without warranty. The publisher of NNES does not provide, index or recommend any content and, to the extent the law allows, is not responsible or liable for any use of this feature or for its consequences.</div>
      <label class="inl"><input type="checkbox" id="toragree"> I have read this, I accept it, and I take responsibility for my downloads.</label>
      <div class="acts"><button class="btn primary" id="toron" disabled>Turn on</button><button type="button" class="btn" data-do="close">Cancel</button></div>`);
    const box = M.dlg.querySelector('#toragree'), go_ = M.dlg.querySelector('#toron');
    box.onchange = () => { go_.disabled = !box.checked; };
    M.dlg.querySelector('[data-do]').onclick = M.close;
    go_.onclick = () => { M.close(); torSet(true, true); };
  };
  $('#updcheck').onclick = () => { renderUpdate({ ...(S.upd || {}), state: 'checking' }); api.update.check().then(renderUpdate, err => toast(err.message, true)); };
  api.update.state().then(renderUpdate, () => {});
  api.play.status().then(p => { const el = $('#playst'); if (el) el.innerHTML = p.found ? `Play button uses: ${esc(p.name)}<code class="path">${esc(p.path)}</code>` : 'No video player found. Install VLC (free) or choose another player.'; }, () => {});
  $('#playpick').onclick = async () => { try { const p = await api.play.choose(); if (p) { $('#playst').innerHTML = `Play button uses: ${esc(p.name)}<code class="path">${esc(p.path)}</code>`; document.querySelector('[name=playerPath]').value = p.path; } } catch (err) { toast(err.message, true); } };
  $('#tooldl').onclick = async ev => {
    const b = ev.target; b.disabled = true; b.textContent = 'Downloading...';
    try { await api.tools.download(); toast('MediaInfo installed'); } catch (err) { toast(err.message, true); }
    b.disabled = false; b.textContent = 'Download MediaInfo'; toolStatus();
  };

  $('#sf').onsubmit = async ev => {
    ev.preventDefault(); const o = Object.fromEntries(new FormData(ev.target));
    if (S.edit && S.edit.id) o.id = S.edit.id;
    try {
      const saved = await api.servers.save(o); S.servers = await api.servers.list(); S.edit = null;
      S.sid = saved.id; ls.set('sid', S.sid); fillServerSelect(); toast('Server saved. Reading the library...');
      go('home'); loadLib(true);       // starts right away; the Stop button cancels it
    } catch (err) { toast(err.message, true); }
  };
  $('#uf').onsubmit = async ev => {
    ev.preventDefault(); const d = new FormData(ev.target);
    try { await api.users.add(d.get('n'), d.get('p'), d.get('r')); toast('User added'); settingsView(); } catch (err) { toast(err.message, true); }
  };
  const osStatus = async () => {
    const el = $('#osst'); if (!el) return;
    try {
      const s = await api.subs.status(), q = s.quota;
      el.innerHTML = !s.configured ? 'No API key yet. Make an API consumer at opensubtitles.com and paste its key above.'
        : `Downloads today: ${q.used} of ${q.limit}${q.serverLeft != null ? ` (OpenSubtitles says ${q.serverLeft} left)` : ''}. ${q.signedIn ? 'Signed in as <b>' + esc(q.user) + '</b>' + (s.remembered ? ' (password remembered, encrypted)' : '') + ': counts against your account limit.' : 'Not signed in: counts against the API key limit.'}${s.canRemember ? '' : ' Remembering a password is not available on this PC.'}`;
      $('#ossout').hidden = !q.signedIn; $('#osrem').parentElement.hidden = !s.canRemember;
    } catch (e) { el.textContent = e.message; }
  };
  $('#ossign').onclick = async ev => {
    const b = ev.target; b.disabled = true;
    try {
      await api.settings.set(Object.fromEntries(new FormData($('#gf'))));            // the API key must be saved before signing in
      const r = await api.subs.login(document.querySelector('[name=osUser]').value, $('#ospw').value, $('#osrem').checked);
      $('#ospw').value = ''; toast('Signed in to OpenSubtitles as ' + r.user + (r.allowed ? ` (${r.allowed} downloads a day)` : '')); osStatus();
    } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  };
  $('#ostest').onclick = async ev => {
    const b = ev.target; b.disabled = true;
    try {
      await api.settings.set(Object.fromEntries(new FormData($('#gf'))));
      const r = await api.subs.test(), u = r.user;
      toast(`API key accepted by a real search (${r.fp.length} characters, starts "${r.fp.starts}", ends "${r.fp.ends}").` + (u ? ` Account: ${u.remaining ?? '?'} of ${u.allowed ?? '?'} downloads left today.` : ' Not signed in, so the key\'s own limit applies.')); osStatus();
    } catch (err) { toast(err.message, true); } finally { b.disabled = false; }
  };
  $('#ossout').onclick = async () => { try { await api.subs.logout(); toast('Signed out of OpenSubtitles'); osStatus(); } catch (err) { toast(err.message, true); } };
  osStatus();
  $('#gf').addEventListener('change', e => {
    const cb = e.target.closest('[data-lp]'); if (!cb) return;
    const name = cb.dataset.lp, keys = [...$('#gf').querySelectorAll(`[data-lp="${name}"]:checked`)].map(x => x.value);
    $('#gf').elements[name].value = keys.join(',');
    document.querySelector(`[data-lpsum="${name}"]`).textContent = keys.length ? keys.map(LANGS.name).join(', ') : 'none';
  });
  $('#gf').onsubmit = async ev => {
    ev.preventDefault(); try { const v = Object.fromEntries(new FormData(ev.target)); await api.settings.set(v); popAsked.clear(); INFO.asked.clear(); S.popKey = undefined; S.subLangs = String(v.subLangs || '').split(',').filter(Boolean); S.audioLangs = String(v.audioLangs || '').split(',').filter(Boolean); refreshView(); toast('Settings saved'); toolStatus(); osStatus(); } catch (err) { toast(err.message, true); }
  };
  v.onclick = async ev => {
    const tp = ev.target.closest('[data-theme-pick]'); if (tp) return applyTheme(tp.dataset.themePick, true);
    const sp = ev.target.closest('[data-size-pick]'); if (sp) return applySize(sp.dataset.sizePick, true);
    const se = ev.target.closest('[data-season-pick]'); if (se) return applySeason(se.dataset.seasonPick, true);
    const b = ev.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id;
    try {
      switch (b.dataset.act) {
        case 'edit': S.edit = S.servers.find(s => s.id === id); return settingsView();
        case 'cancel': S.edit = null; return settingsView();
        case 'test': { b.disabled = true; let r; try { r = await api.servers.status(id); } finally { b.disabled = false; } return toast(r.detail, !r.online); }
        case 'connect': {
          const srv = S.servers.find(s => s.id === id), M = openModal(`<h3>Connect to \\\\${esc(srv.host)}\\${esc(srv.share)}</h3>
            <form id="cf" class="form"><label class="wide">User name (empty = no login)<input name="u" value="${esc(srv.smbUser || '')}" autocomplete="off"></label>
            <label class="wide">Password<input name="p" type="password" autocomplete="off"></label>
            <p class="note wide">The password goes straight to Windows. NNES does not keep it.</p>
            <div class="acts wide"><button class="btn primary">Connect</button><button type="button" class="btn" id="cx">Cancel</button></div></form>`);
          M.dlg.querySelector('#cx').onclick = M.close;
          M.dlg.querySelector('#cf').onsubmit = async e2 => {
            e2.preventDefault(); const d = new FormData(e2.target), btn = e2.target.querySelector('.primary'); btn.disabled = true;
            try { await api.servers.connect(id, d.get('u'), d.get('p')); M.close(); S.servers = await api.servers.list(); toast('Connected. Press Rescan to load the library.'); }
            catch (err) { btn.disabled = false; toast(err.message, true); }
          };
          return;
        }
        case 'mount': b.disabled = true; try { await api.servers.mount(id); } finally { b.disabled = false; } return toast('Mounted. Press Rescan to load the library.');
        case 'delsrv': if (!confirm('Delete this server from NNES? Your files are not touched.')) return;
          await api.servers.del(id); S.servers = await api.servers.list(); if (S.sid === id) { S.sid = S.servers[0] ? S.servers[0].id : null; S.items = []; }
          fillServerSelect(); return settingsView();
        case 'resetuser': {
          const M = openModal(); M.set(`${head('Reset password: ' + id)}<p class="note">${esc(id)} signs in with this temporary password and then chooses a new one. Their 2FA is switched off. ${pwHint}</p>
            <form class="form"><label class="wide">Temporary password<input name="p" type="password" autocomplete="new-password" minlength="12" required></label><div class="acts wide"><button class="btn primary">Reset</button></div></form>`);
          M.dlg.addEventListener('submit', async e => { e.preventDefault(); try { await api.users.reset(id, new FormData(e.target).get('p')); M.close(); toast('Password reset for ' + id); settingsView(); } catch (err) { toast(err.message, true); } });
          return;
        }
        case 'deluser': if (!confirm('Delete user ' + id + '?')) return; await api.users.del(id); return settingsView();
        case 'clearcache': await api.settings.clearCache(); return toast('Cache cleared. Rescan to fetch posters and ratings again.');
        case 'clearprobe': await api.settings.clearProbe(); return toast('Cache cleared. Rescan to read media info again.');
      }
    } catch (err) { b.disabled = false; toast(err.message, true); }
  };
}

/* ---------- shared dialog ---------- */
function openModal(html, sticky) {
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="dlg" role="dialog" aria-modal="true">${html || ''}</div>`;
  document.body.appendChild(m);
  const key = e => { if (e.key === 'Escape' && !sticky) close(); };
  const close = () => { m.remove(); document.removeEventListener('keydown', key); };
  document.addEventListener('keydown', key);
  m.addEventListener('click', e => { if (e.target.closest('[data-do="close"]')) close(); });   // every dialog's Close button
  return { m, dlg: m.firstChild, close, set: h => { m.firstChild.innerHTML = h; } };
}

/* ---------- title menu: details, Assist, rename, move, delete ---------- */
const baseName = p => p.slice(p.lastIndexOf('/') + 1);
// ---- updates ----
const updStatus = st => esc(({
  idle: st.current ? 'NNES ' + st.current : '', checking: 'Looking for a new version...', none: `NNES ${st.current} is the latest version.`,
  available: `Version ${st.version} is available.`, downloading: `Downloading version ${st.version}: ${st.percent || 0}%`, ready: `Version ${st.version} is downloaded and ready to install.`,
  error: st.error || 'Could not check for updates.' }[st.state] || '')) + (st.how === 'portable' ? ' <small>(portable version: updates open the download page; the installer version updates itself)</small>' : st.how === 'dev' ? ' <small>(development run)</small>' : '');
function renderUpdate(st) {
  if (!st) return;
  S.upd = st; const b = $('#upd'), t = isAdmin() && ({ available: 'Update ' + st.version, downloading: 'Downloading ' + (st.percent || 0) + '%', ready: 'Restart to update' }[st.state]);
  if (b) { b.hidden = !t; if (t) b.textContent = t; b.dataset.state = st.state; }
  const el = $('#updst'); if (el) el.innerHTML = updStatus(st);
  if (S.updM && document.body.contains(S.updM.dlg)) updView(S.updM);
}
function updView(M) {
  const st = S.upd || {}, btn = { available: st.how === 'installer' ? ['download', 'Download the update'] : ['download', 'Open the download page'], ready: ['install', 'Restart and install'], error: ['check', 'Try again'], none: ['check', 'Check again'], idle: ['check', 'Check now'] }[st.state];
  M.set(`${head('NNES update')}<p>Installed version: <b>${esc(st.current)}</b>${st.version ? ` &nbsp; New version: <b>${esc(st.version)}</b>` : ''}</p>
    ${st.notes ? `<pre class="notes">${esc(st.notes)}</pre>` : ''}<p class="note">${updStatus(st)}</p>
    <div class="acts">${btn ? `<button class="btn primary" data-updact="${btn[0]}">${btn[1]}</button>` : ''}</div>
    ${st.state === 'ready' ? '<p class="note">NNES closes, installs the update and opens again by itself. Your settings and library are kept.</p>' : st.state === 'downloading' ? '<p class="note">You can close this window: the download continues.</p>' : ''}`);
}
function updateDialog() {
  const M = S.updM = openModal(); updView(M);
  M.dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-updact]'); if (!b) return;
    try { const a = b.dataset.updact; if (a === 'check') renderUpdate({ ...S.upd, state: 'checking' }); if (a === 'install') { await api.update.install(); return; } renderUpdate(await api.update[a]()); }
    catch (err) { toast(err.message, true); }
  });
}
const head = (t, x = true) => `<div class="phead"><h2>${esc(t)}</h2>${x ? '<button class="btn sm" data-do="close">Close</button>' : ''}</div>`;
function itemMenu(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  const M = openModal(), more = { state: '', msg: '' }, loc = it.loc, admin = isAdmin() && loc, w = S.perms ? S.perms.write : true;
  let m = it.meta || {};
  const main = () => {
    m = it.meta || {};
    M.set(`${head(it.title + (it.year ? ' (' + it.year + ')' : ''))}
    <div class="menu"><div class="poster">${m.poster ? `<img referrerpolicy="no-referrer" src="${esc(m.poster)}" alt="">` : `<div class="noposter">${esc(it.title)}</div>`}</div>
    <div>${m.plot ? `<p class="plot">${esc(m.plot)}</p>` : ''}${platformLine(it)}<dl><dt>Type</dt><dd>${it.type === 'show' ? 'Series, ' + it.episodes + ' episodes' : 'Movie'}</dd>
      <dt>Matched to</dt><dd>${m.found ? [m.title ? esc(m.title) + (m.year ? ' (' + m.year + ')' : '') : '', m.imdbId ? esc(m.imdbId) : ''].filter(Boolean).join(' &middot; ') + (m.manual ? ' &middot; chosen by hand' : m.fuzzy ? ' &middot; loose match' : '') : 'not matched'}</dd>
      ${m.directors && m.directors.length ? `<dt>${it.type === 'show' ? 'Creator / director' : 'Director'}</dt><dd>${esc(m.directors.join(', '))}</dd>` : ''}
      ${m.cast && m.cast.length ? `<dt>Cast</dt><dd>${esc(m.cast.join(', '))}</dd>` : ''}
      ${m.writers && m.writers.length ? `<dt>Writer</dt><dd>${esc(m.writers.slice(0, 4).join(', '))}</dd>` : ''}
      ${m.runtime || m.rated ? `<dt>Runtime</dt><dd>${esc([m.runtime, m.rated && 'rated ' + m.rated].filter(Boolean).join(' · '))}</dd>` : ''}
      ${m.found && !m.full ? `<dt>Cast</dt><dd class="mut" id="morest">${more.state === 'error' ? esc(more.msg) : 'Loading cast and director...'}</dd>` : ''}
      <dt>Size</dt><dd>${fmtSize(it.size)}</dd><dt>Video</dt><dd>${esc(it.quality || 'unknown')} ${esc(it.container)}</dd><dt>Audio</dt><dd>${it.audio.length ? esc(it.audio.join(', ')) : 'unknown'}</dd><dt>Audio language</dt><dd>${(it.alang || []).length ? it.alang.map(LANGS.name).join(', ') + (it.alangOv ? ' <small class="keep">(set by hand)</small>' : '') : 'not tagged in the file'}${admin ? ` <select class="mini" data-alangsel title="Only needed when the file's audio track has no language tag"><option value="">change...</option>${LANGS.list.map(l => `<option value="${l.key}"${it.alangOv === l.key ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select>` : ''}</dd>
      ${admin ? `<dt>${loc.kind === 'folder' ? 'Folder' : 'File'}</dt><dd>${esc(loc.path)}${loc.kind === 'folder' ? '' : loc.n > 1 ? ' (+' + (loc.n - 1) + ' more)' : ''}</dd>` : ''}</dl>
    <div class="acts"><button class="btn primary" data-do="play">&#9654; Play</button><button class="btn" data-do="trailer">Play trailer</button>${m.imdbId ? `<button class="btn" data-do="imdb">Open on IMDb</button>` : ''}</div>
    ${admin ? `<div class="acts tools"><button class="btn" data-do="subs" ${w ? '' : 'disabled'}>Find subtitles</button><button class="btn" data-do="assist">Assist</button>
      <button class="btn" data-do="files">Show in Files</button></div>
      <p class="tip">To rename, move, copy or delete, use the Files tab.</p>` : ''}
    </div></div>`);
  };
  /* ---- subtitle finder: search is free, a download spends one of the day's few downloads ---- */
  let subCur = null;
  const qLine = q => `Downloads today: <b>${q.used} of ${q.limit}</b>${q.serverLeft != null ? ` &middot; OpenSubtitles says ${q.serverLeft} left` : ''} &middot; ${q.signedIn ? 'account ' + esc(q.user) : 'API key only'}${q.resetAt ? ' &middot; resets ' + new Date(q.resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}`;
  const subsView = async () => {
    try {
      const st = await api.subs.status();
      if (!st.configured) return M.set(`${head('Find subtitles')}<p class="note">Add your OpenSubtitles API key in Settings first (Metadata and tools).</p>`);
      const r = await api.play.files(S.sid, id);
      if (r.files.length === 1) return subsSearch(r.files[0].rel);
      M.set(`${head('Subtitles: ' + it.title, false)}<p class="note">${qLine(st.quota)}</p><p class="note">${r.files.length} episodes. Searching is free; each download uses one of today's downloads.</p>
        <div class="dirs one">${r.files.map(f => `<button data-subf="${esc(f.rel)}" title="${esc(f.rel)}">${esc(f.name)}</button>`).join('')}</div><div class="acts"><button class="btn" data-do="back">Back</button></div>`);
    } catch (err) { toast(err.message, true); }
  };
  const subsSearch = async rel => {
    M.set(`${head('Find subtitles')}<div class="loading"><p>Searching OpenSubtitles (free)...</p></div>`);
    let r; try { r = await api.subs.search(S.sid, id, rel); } catch (err) { M.set(`${head('Find subtitles')}<p class="warn">${esc(err.message)}</p><div class="acts"><button class="btn" data-do="back">Back</button></div>`); return; }
    subCur = { rel, r };
    const q = r.quota, can = q.state !== 'exhausted';
    const group = g => {
      const title = esc(LANGS.name(g)), mark = flag(g), have = it.type === 'movie' && it.subs.includes(g) ? `<small class="keep"> already has ${title} subtitles</small>` : '';
      const rows = r.groups[g].map((c, i) => `<div class="cand${i === 0 ? ' best' : ''}"><div class="grow"><b>${esc(c.release || c.fileName || 'subtitle')}</b><br>
        ${i === 0 ? '<span class="tag good">BEST MATCH</span>' : ''}${c.hash ? '<span class="tag good">EXACT FILE</span>' : ''}${c.trusted ? '<span class="tag">TRUSTED</span>' : ''}${c.machine ? '<span class="tag bad">MACHINE TRANSLATED</span>' : ''}${c.hi ? '<span class="tag">HEARING IMPAIRED</span>' : ''}
        <small>${c.language.toUpperCase()} &middot; ${c.downloads} downloads${c.rating ? ' &middot; rating ' + c.rating : ''}${c.fps ? ' &middot; ' + c.fps + ' fps' : ''}</small></div>
        <button class="btn sm ${i === 0 ? 'primary' : ''}" data-subdl="${g}:${i}" ${can ? '' : 'disabled'}>Download</button></div>`).join('');
      return `<h3 class="langh">${mark}<span>${title}</span>${have}</h3>${rows || '<div class="empty">Nothing found</div>'}`;
    };
    M.set(`${head('Subtitles: ' + r.name)}<p class="note">${qLine(q)}</p>
      <p class="note">${r.hash ? 'Matched by the exact file fingerprint where possible.' : 'Matched by ' + r.matchedBy + '.'} Each Download uses <b>1</b> of today's downloads and is saved next to the video.${can ? '' : ' <b class="bad">The daily limit is used up.</b>'}</p>
      ${r.langs.map(group).join('')}<div class="acts"><button class="btn" data-do="back">Back</button></div>`);
  };
  // downloaded but the server would not take the file: say so plainly and keep the download safe
  const subsFailed = (d, g, i) => {
    M.set(`${head('The subtitle was NOT saved on the server')}<p class="warn">${esc(d.saveError)}</p>
      <p class="note">The subtitle was downloaded and is kept on this PC, so <b>trying again costs no download</b>. Downloads used today: ${d.quota.used} of ${d.quota.limit}.</p>
      <div class="acts"><button class="btn primary" data-subretry="${g}:${i}">Try saving again</button><button class="btn" data-subas="${d.fileId}|${esc(d.name)}">Save to this PC...</button><button class="btn" data-do="back">Back</button></div>`);
  };
  const subsDownload = async key => {
    const [g, i] = key.split(':'), c = subCur && subCur.r.groups[g][+i]; if (!c) return;
    M.dlg.querySelectorAll('[data-subdl]').forEach(b => { b.disabled = true; });
    try {
      const d = await api.subs.download(S.sid, id, subCur.rel, c.language, c.fileId);
      if (d.saved) {
        if (!it.subs.includes(g)) it.subs.push(g);
        M.close(); toast('Saved ' + d.saved); refreshView();
      } else subsFailed(d, g, i);
    } catch (err) { toast(err.message, true); subsSearch(subCur.rel); }
  };
  const startPlay = async rel => {
    try {
      const r = await api.play.open(S.sid, id, rel);
      if (r.started) { toast('Opening in ' + r.player + '...'); return; }
      noPlayer(r, rel);
    } catch (err) { toast(err.message, true); }
  };
  const playView = async () => {
    let r; try { r = await api.play.files(S.sid, id); } catch (err) { return toast(err.message, true); }
    if (r.files.length === 1) return startPlay(r.files[0].rel);
    M.set(`${head('Play: ' + it.title, false)}<p class="note">${r.files.length} files. Choose one.</p>
      <div class="dirs one">${r.files.map(f => `<button data-play="${esc(f.rel)}" title="${esc(f.rel)}">&#9654; ${esc(f.name)}</button>`).join('')}</div>
      <div class="acts"><button class="btn" data-do="back">Back</button></div>`);
  };
  const noPlayer = (r, rel) => {
    M.set(`${head('No video player found', false)}<p class="note">NNES plays videos in <b>VLC</b>, a free player. It was not found on this PC.</p>
      <div class="acts"><button class="btn primary" data-do="getvlc">Get VLC</button>
      ${isAdmin() ? '<button class="btn" data-do="choose">Choose another player...</button>' : ''}
      ${r.mode === 'mount' ? '<button class="btn" data-do="deflt">Open with the Windows default app</button>' : ''}
      ${r.link ? '<button class="btn" data-do="copy">Copy stream link</button>' : ''}<button class="btn" data-do="back">Back</button></div>
      <p class="tip">${r.link ? 'The stream link works only on this PC while NNES is open. In VLC, paste it under Media &gt; Open Network Stream; most other players have a similar option.' : ''}${isAdmin() ? '' : ' An admin can also pick a different player in Settings.'}</p>`);
    noPlayer.cur = { r, rel };
  };
  M.dlg.addEventListener('change', e => {
    const s = e.target.closest('[data-alangsel]'); if (!s) return;
    api.audio.set(S.sid, id, s.value || null).then(r => { it.alang = r.alang; it.alangOv = r.alangOv; refreshView(); main(); }, err => toast(err.message, true));
  });
  M.dlg.addEventListener('click', e => {
    const d = e.target.closest('[data-do]');
    const pl = e.target.closest('[data-play]'); if (pl) return startPlay(pl.dataset.play);
    const sf = e.target.closest('[data-subf]'); if (sf) return subsSearch(sf.dataset.subf);
    const sd = e.target.closest('[data-subdl],[data-subretry]'); if (sd) return subsDownload(sd.dataset.subdl || sd.dataset.subretry);
    const sa = e.target.closest('[data-subas]'); if (sa) { const k = sa.dataset.subas, cut = k.indexOf('|'); return api.subs.saveAs(k.slice(0, cut), k.slice(cut + 1)).then(p => p && toast('Saved to ' + p), err => toast(err.message, true)); }
    if (!d) return;
    ({ play: playView, trailer: () => playTrailer(it), subs: subsView, getvlc: () => api.play.getVlc().catch(err => toast(err.message, true)),
      choose: async () => { try { const p = await api.play.choose(); if (p) { toast('Player set: ' + p.name); startPlay(noPlayer.cur.rel); } } catch (err) { toast(err.message, true); } },
      deflt: () => api.play.def(S.sid, id, noPlayer.cur.rel).catch(err => toast(err.message, true)),
      copy: () => api.play.copy(noPlayer.cur.r.link).then(() => toast('Link copied'), err => toast(err.message, true)),
      close: M.close, back: main, imdb: () => api.meta.imdb(m.imdbId).catch(err => toast(err.message, true)), assist: () => { M.close(); assistOpen(id); }, files: () => { M.close(); FM.sid = S.sid; FM.dir = loc.kind === 'folder' ? loc.path : loc.path.split('/').slice(0, -1).join('/'); go('files'); } })[d.dataset.do]();
  });
  main();
  backdrop(M, it);
  if (m.found && (!m.full || (!m.title && !m.titleTried)) && m.imdbId) {    // cast and director from TMDB the first time, cached after that
    api.meta.more(S.sid, id).then(r => { if (r) it.meta = r; }, err => { more.state = 'error'; more.msg = 'Cast not loaded: ' + err.message; })
      .then(() => { if (M.dlg.querySelector('#morest')) main(); });
  }
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-assist],button,a,select,input')) return;
  const c = e.target.closest('.card'); if (c) itemMenu(c.dataset.id);
});

/* ---------- Assist: pick the right title when the automatic match is wrong (admin) ---------- */
function assistOpen(id) {
  const it = S.items.find(i => i.id === id); if (!it) return;
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = `<div class="dlg" role="dialog" aria-modal="true" aria-label="Choose the right title">
    <div class="phead"><h2>Choose the right title</h2><button class="btn sm" data-x>Close</button></div>
    <p class="note">Files named like <b>${esc(it.title)}${it.year ? ' (' + it.year + ')' : ''}</b>. Change the search if needed, then pick the correct entry.</p>
    <form class="bar2"><label class="grow">Title<input name="q" value="${esc(it.title)}" autofocus></label>
      <label>Year<input name="y" value="${it.year || ''}" size="5" maxlength="4"></label>
      <label>Type<select name="t"><option value="movie" ${it.type === 'movie' ? 'selected' : ''}>Movie</option><option value="series" ${it.type === 'show' ? 'selected' : ''}>Series</option></select></label>
      <button class="btn primary">Search</button></form>
    <div class="results" id="asr"></div>
    <div class="acts"><button class="btn" data-reset>Use automatic match again</button></div></div>`;
  document.body.appendChild(m);
  const close = () => { m.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const out = m.querySelector('#asr'), form = m.querySelector('form');
  const R = { list: [], total: 0, shown: 0, page: 1, note: '' }, STEP = 3;   // show 3 suggestions at a time; the response already holds up to 10
  const query = page => { const fd = new FormData(form); return { query: fd.get('q'), year: /^\d{4}$/.test(fd.get('y')) ? fd.get('y') : '', type: fd.get('t'), page }; };
  const draw = () => {
    if (!R.list.length) { out.innerHTML = `<div class="empty">${R.note === 'Too many results.' ? 'Too many results. Type a longer title.' : 'No results. Try fewer words or remove the year.'}</div>`; return; }
    const more = R.shown < R.list.length ? `<button class="btn" data-more>Show ${Math.min(STEP, R.list.length - R.shown)} more</button>`
      : R.list.length < R.total ? `<button class="btn" data-next title="Asks for the next page">Search more</button>` : '';
    out.innerHTML = R.list.slice(0, R.shown).map(x => `<button class="res" data-imdb="${esc(x.imdbId)}">
      ${x.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(x.poster)}" alt="">` : '<div class="noposter">No poster</div>'}<b>${esc(x.title)}</b><small>${esc(x.year)} &middot; ${esc(x.type)}</small></button>`).join('')
      + (more ? `<div class="morebox">${more}<small>${R.shown} of ${R.list.length}${R.total > R.list.length ? ' loaded, ' + R.total + ' found' : ''}</small></div>` : '');
  };
  const search = async () => {
    out.innerHTML = `<div class="loading small">${logo(4, true)}<p>Searching MDBList...</p></div>`;
    try { const r = await api.meta.search(query(1)); Object.assign(R, { list: r.results, total: r.total, shown: Math.min(STEP, r.results.length), page: 1, note: r.note }); draw(); }
    catch (err) { out.innerHTML = `<div class="empty"><b>Search failed</b>${esc(err.message)}</div>`; }
  };
  out.addEventListener('click', async e => {
    if (e.target.closest('[data-more]')) { R.shown = Math.min(R.list.length, R.shown + STEP); return draw(); }
    if (e.target.closest('[data-next]')) {
      try { const r = await api.meta.search(query(R.page + 1)); R.page++; const have = new Set(R.list.map(x => x.imdbId)); R.list.push(...r.results.filter(x => !have.has(x.imdbId))); R.shown = Math.min(R.list.length, R.shown + STEP); draw(); }
      catch (err) { toast(err.message, true); }
    }
  });
  form.onsubmit = e => { e.preventDefault(); search(); };
  m.onclick = async e => {
    if (e.target === m || e.target.closest('[data-x]')) return close();
    const r = e.target.closest('[data-imdb]'), rs = e.target.closest('[data-reset]');
    try {
      if (r) { const meta = await api.meta.assign(S.sid, id, r.dataset.imdb); it.meta = meta; toast(`Matched to ${meta.title}${meta.year ? ' (' + meta.year + ')' : ''}`); close(); refreshView(); }
      else if (rs) { await api.meta.reset(S.sid, id); it.meta = null; toast('Back to the automatic match'); close(); refreshView(); }
    } catch (err) { toast(err.message, true); }
  };
  search();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-assist]'); if (b) assistOpen(b.dataset.assist); });
// clicking "Audience –" asks MDBList about that one title and shows the answer
document.addEventListener('click', async e => {
  const el = e.target.closest('.popwhy'); if (!el) return;
  e.stopPropagation();                                                   // not a click on the card
  const card = el.closest('[data-id]'), it = card && S.items.find(i => i.id === card.dataset.id); if (!it) return;
  try { const r = await api.pop.check((it.meta || {}).imdbId || '', it.type === 'show'); toast(it.title + ': ' + r.message, r.v == null); } catch (err) { toast(err.message, true); }
}, true);
document.addEventListener('click', e => { if (e.target.closest('[data-mdblist]')) { e.preventDefault(); api.pop.site(); } });
document.addEventListener('click', e => { const b = e.target.closest('[data-export]'); if (b) doExport(b.dataset.export); });

/* ---------- live updates from the backend ---------- */
let t = null;
function refreshView() { if (S.view === 'library' && $('#grid')) drawGrid(); else if (S.view === 'home' && !S.scanning) homeView(); else if (S.view === 'cleanup' && !S.scanning) cleanupView(); }
const later = () => { clearTimeout(t); t = setTimeout(refreshView, 400); };
api.onMeta(d => { if (d.sid !== S.sid) return; const it = S.items.find(i => i.id === d.id); if (it) it.meta = d.meta; later(); });
api.onMdbWait(secs => { if (secs >= 20) toast(`MDBList asked NNES to slow down. Loading continues by itself in ${secs >= 120 ? Math.round(secs / 60) + ' minutes' : secs + ' seconds'}.`); });
api.onMetaProgress(p => { if (p.sid !== S.sid) return; S.act.meta = !p.paused && p.done < p.total ? p : null; renderAct(); if (!S.act.meta) later(); });
api.onProbe(d => { if (d.sid !== S.sid) return; const it = S.items.find(i => i.id === d.id); if (it && d.info) Object.assign(it, d.info); later(); });
api.onUpdate(renderUpdate);
api.onFiles(fmQueue);
// a file dropped outside the upload area must not open in the window
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, e => e.preventDefault());
api.onProbeProgress(p => { if (p.sid !== S.sid) return; S.act.probe = p.done < p.total ? p : null; renderAct(); });
api.onPop(gotPop);
api.onPopQuota(q => { S.popQuota = q; renderPopQuota(); });
api.onPopStatus(s => { if (s.problem && s.problem !== (S.popState || {}).problem) toast('Audience scores: ' + s.problem, true); S.popState = s; drawPopState(); });
api.onMetaError(m => { S.act.meta = null; renderAct(); toast('Metadata: ' + m, true); });
api.onProbeError(m => { S.act.probe = null; renderAct(); toast('Media info: ' + m, true); });
document.addEventListener('error', e => {
  if (e.target.tagName === 'IMG' && e.target.closest('.poster')) {
    const d = document.createElement('div'); d.className = 'noposter'; d.textContent = e.target.closest('.card').querySelector('h3').title; e.target.replaceWith(d);
  }
}, true);

boot();
