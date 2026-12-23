'use strict';
/* Title matching: compare what a file name says with what a search returns, so "300" does not become "300 km/h". */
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
/* How well does a found title fit what the file name says? 0 exact, 1 ends with it ("Star Wars: Episode I - The Phantom Menace"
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
/* Titles to wish for (compared against results) and queries to try (sent to the search), most promising first. */
function variants(it) {
  const base = String(it.title || '').replace(/\s+/g, ' ').trim();
  const wants = [base], queries = [base];
  const stripped = base.replace(EP, '').trim();
  if (stripped && stripped !== base) {
    if (it.dir && norm(it.dir) && !/^(movies?|films?|season|series)$/i.test(it.dir)) { const c = `${it.dir}: ${base}`; wants.unshift(c); queries.unshift(c); }
    wants.push(stripped); queries.push(stripped);
  }
  // "Mommas" -> "Momma's": title search is word based, so a missing apostrophe hides the title
  const toks = base.split(' '), cand = toks.map((w, i) => /^[A-Za-z]{3,}s$/.test(w) && !/ss$/i.test(w) ? i : -1).filter(i => i >= 0);
  for (const i of cand.slice(0, 2)) { const t = toks.slice(); t[i] = t[i].slice(0, -1) + "'s"; queries.push(t.join(' ')); }
  return { wants: [...new Set(wants.map(norm))], queries: [...new Set(queries)].slice(0, 4) };
}
module.exports = { norm, tier, variants };
