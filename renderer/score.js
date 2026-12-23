'use strict';
/* Small pure helpers used by the window: the NNES score and "Pick me something". Also loaded by the tests. */
(function (root) {
  const TIERS = [[85, 'Netherite'], [75, 'Diamond'], [65, 'Gold'], [55, 'Iron'], [40, 'Stone'], [0, 'Wood']];
  // our own little pixel drawings, one per tier: each letter is one square, coloured by the tier's palette
  const ART = {
    Wood: [['..aaaaaa..', '.abbbbbba.', '.abccccba.', '.abcbbcba.', '.abccccba.', '.abbbbbba.', '.dadaadad.', '.dadaadad.', '.dadaadad.', '..dddddd..'], { a: '#6b4a24', b: '#c49a5a', c: '#8a6433', d: '#55391a' }],
    Stone: [['..........', '..aaaaa...', '.abbaccca.', '.abbacccaa', 'aaaaaaaaca', 'accabbbaca', 'accabbbaaa', 'aaaaaaaaba', '.abbbacca.', '..aaaaaa..'], { a: '#4f4a48', b: '#a8a29e', c: '#837d79' }],
    Iron: [['..........', '..........', '...aaaaaa.', '..abbbbbca', '.abbbbbcca', 'aaaaaaacca', 'abddddacca', 'adddddaca.', 'aaaaaaaa..', '..........'], { a: '#4a4a4a', b: '#ffffff', c: '#9a9a9a', d: '#d6d6d6' }],
    Gold: [['..........', '..........', '...aaaaaa.', '..abbbbbca', '.abbbbbcca', 'aaaaaaacca', 'abddddacca', 'adddddaca.', 'aaaaaaaa..', '..........'], { a: '#7a5600', b: '#fff6a8', c: '#d99a00', d: '#ffd23a' }],
    Diamond: [['..........', '..aaaaaa..', '.abbccdda.', 'abbccccdda', 'aaaaaaaaaa', '.abccdda..', '..acdda...', '...ada....', '....a.....', '..........'], { a: '#0d5c5a', b: '#e6fffd', c: '#5ff2ea', d: '#27b5ae' }],
    Netherite: [['..........', '..........', '...aaaaaa.', '..abbbbbca', '.abebbbcca', 'aaaaaaacca', 'abddddacca', 'addeddaca.', 'aaaaaaaa..', '..........'], { a: '#1c1418', b: '#8d7a86', c: '#3f3138', d: '#5c4a54', e: '#b98be0' }]
  };
  const icon = tier => { const a = ART[tier]; if (!a) return '';
    return `<svg class="tic" viewBox="0 0 10 10" shape-rendering="crispEdges" role="img" aria-label="${tier}">${a[0].map((row, y) => [...row].map((ch, x) => (ch === '.' ? '' : `<rect x="${x}" y="${y}" width="1" height="1" fill="${a[1][ch]}"/>`)).join('')).join('')}</svg>`; };
  // 60% IMDb (average rating), 40% Popcornmeter (share of viewers who liked it). With only one of them, that one, marked partial.
  function nnesScore(imdb, pop) {
    const a = typeof imdb === 'number' ? imdb * 10 : null, b = typeof pop === 'number' ? pop : null;
    if (a === null && b === null) return null;
    const v = Math.round(a !== null && b !== null ? 0.6 * a + 0.4 * b : a !== null ? a : b);
    return { v, partial: a === null || b === null, tier: TIERS.find(t => v >= t[0])[1] };
  }
  // random, but better titles come up more often; nothing repeats until everything on the list had its turn
  function pickOne(items, scoreOf, seen, random = Math.random) {
    if (!items.length) return null;
    let left = items.filter(i => !seen.has(i.id));
    if (!left.length) {
      const last = [...seen].pop();
      items.forEach(i => seen.delete(i.id));
      left = items.length > 1 ? items.filter(i => i.id !== last) : items;
    }
    const w = left.map(i => Math.pow((scoreOf(i) ?? 50) / 100, 3) + 0.02);
    let r = random() * w.reduce((x, y) => x + y, 0), k = 0;
    while (k < left.length - 1 && (r -= w[k]) >= 0) k++;
    seen.add(left[k].id);
    return left[k];
  }
  const api = { nnesScore, pickOne, icon, TIERS };
  if (typeof module !== 'undefined') module.exports = api; else root.NNES_SCORE = api;
})(this);
