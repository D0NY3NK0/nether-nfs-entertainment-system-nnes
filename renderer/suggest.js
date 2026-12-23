'use strict';
/* Suggestions: what suits the time of year, from the person's own library, and what is popular this week. */
(function (root) {
  // Easter Sunday (Gregorian calendar)
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  // tags: TMDB keywords; titles: a fallback that works without them; genres: fills the row when too little is tagged
  const O = {
    halloween: { name: 'Halloween: something scary', tags: /halloween/, titles: /halloween/i, genres: /horror/i },
    christmas: { name: 'Christmas time', tags: /christmas|santa/, titles: /christmas|santa|xmas|grinch|home alone|sam u kući/i },
    valentine: { name: 'Valentine’s week', tags: /valentine/, titles: /valentine/i, genres: /romance/i },
    winter: { name: 'Winter nights', tags: /winter|snow/, titles: /winter|snow|frozen|ice age/i, genres: /adventure|fantasy/i },
    easter: { name: 'Easter with the family', tags: /easter\b/, titles: /easter|bunny/i, genres: /animation|family/i },
    spring: { name: 'Spring mood', tags: /spring/, titles: /spring|blossom/i, genres: /family|romance|comedy/i },
    summer: { name: 'Summer blockbusters and holidays', tags: /summer|beach/, titles: /summer|beach/i, genres: /adventure|action/i },
    school: { name: 'Back to school', tags: /high school|back to school/, titles: /school/i, genres: /comedy/i },
    autumn: { name: 'Autumn evenings', tags: /autumn|thanksgiving/, titles: /autumn|thanksgiving/i, genres: /mystery|crime/i }
  };
  function occasion(date) {
    const m = date.getMonth() + 1, d = date.getDate(), e = easter(date.getFullYear()), diff = Math.round((new Date(date.getFullYear(), m - 1, d) - e) / 864e5);
    if (diff >= -14 && diff <= 1) return O.easter;
    if (m === 10 || (m === 11 && d === 1)) return O.halloween;
    if (m === 12 || (m === 1 && d <= 6)) return O.christmas;
    if (m === 2 && d >= 7 && d <= 14) return O.valentine;
    if (m <= 2) return O.winter;
    if (m <= 5) return O.spring;
    if (m <= 8) return O.summer;
    return m === 9 ? O.school : O.autumn;
  }
  // tagged titles first, then ones of a fitting genre; the order changes daily and with "Show others"
  function choose(items, occ, tagsOf, scoreOf, seed, n = 12) {
    const rank = it => { let h = seed >>> 0; for (const ch of String(it.id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return (h / 2 ** 32) * 60 + (scoreOf(it) ?? 50); };
    const themed = it => occ.titles.test(it.title) || (tagsOf(it) || []).some(t => occ.tags.test(t));
    const sorted = a => a.map(it => [it, rank(it)]).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    const first = sorted(items.filter(themed)).slice(0, n);
    const rest = occ.genres ? sorted(items.filter(it => !themed(it) && ((it.meta && it.meta.genres) || []).some(g => occ.genres.test(g)))) : [];
    return first.concat(rest.slice(0, n - first.length));
  }
  const api = { easter, occasion, choose };
  if (typeof module !== 'undefined') module.exports = api; else root.NNES_SUGGEST = api;
})(this);

if (typeof module === 'undefined') {
  var SUG = { turn: 0, trending: null };
  var suggestPicks = () => {
    const box = document.querySelector('#sugpicks'); if (!box) return;
    const occ = NNES_SUGGEST.occasion(new Date()), day = Math.floor(Date.now() / 864e5);
    const list = NNES_SUGGEST.choose(S.items, occ, it => (infoOf(it) || {}).tags, it => (scoreOf(it.meta) || {}).v, day * 31 + SUG.turn);
    box.innerHTML = `<div class="bar"><h2 class="grow">${esc(occ.name)} <small>from your library</small></h2><button class="btn sm" data-others>Show others</button></div>
      ${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '<div class="empty">Nothing in your library fits this time of year yet.</div>'}`;
  };
  var suggestTrending = () => {
    const box = document.querySelector('#sugpop'); if (!box) return;
    const t = SUG.trending;
    if (!t) return;
    if (t.error) { box.innerHTML = `<div class="empty"><b>Popular this week is not available</b>${esc(t.error)}</div>`; return; }
    const mine = new Map(S.items.map(it => [infoOf(it), it]).filter(([i]) => i && i.id).map(([i, it]) => [(i.show ? 's' : 'm') + i.id, it]));
    const tile = x => { const it = mine.get((x.show ? 's' : 'm') + x.id); return `<button class="colitem" ${it ? `data-own="${esc(it.id)}"` : `data-tmdb="${x.id}" data-show="${x.show ? 1 : ''}"`} title="${esc(x.title)}">
      ${x.poster ? `<img loading="lazy" referrerpolicy="no-referrer" src="${esc(x.poster)}" alt="">` : '<span class="noposter">No poster</span>'}<b>${esc(x.title)}</b><small class="${it ? 'keep' : ''}">${it ? 'In your library' : 'Not on your server'}</small></button>`; };
    box.innerHTML = `<section class="panel"><h3>Popular movies this week</h3><div class="colrow">${t.movies.map(tile).join('')}</div></section>
      <section class="panel"><h3>Popular series this week</h3><div class="colrow">${t.shows.map(tile).join('')}</div></section>
      <p class="note brands">${brand('tmdb')} ${TMDB_NOTE}</p>`;
  };
  var suggestView = () => {
    if (!S.items.length) { $('#view').innerHTML = '<div class="empty">The library is empty. Press Rescan.</div>'; return; }
    $('#view').innerHTML = '<div id="sugpicks"></div><div id="sugpop"><p class="note">Reading what is popular this week...</p></div>';
    $('#view').onclick = e => {
      if (e.target.closest('[data-others]')) { SUG.turn++; return suggestPicks(); }
      const own = e.target.closest('[data-own]'); if (own) return itemMenu(own.dataset.own);
      const out = e.target.closest('[data-tmdb]'); if (out) return api.coming.open(!!out.dataset.show, Number(out.dataset.tmdb));
    };
    wantPop(S.items); wantInfo(); suggestPicks(); suggestTrending();
    api.coming.list('trending').then(r => { SUG.trending = r; suggestTrending(); }, err => { SUG.trending = { error: err.message }; suggestTrending(); });
  };
}
