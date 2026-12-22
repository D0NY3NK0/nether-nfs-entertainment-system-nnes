'use strict';
/* Small pure helpers used by the window: the NNES score and "Pick me something". Also loaded by the tests. */
(function (root) {
  const TIERS = [[85, 'Netherite'], [75, 'Diamond'], [65, 'Gold'], [50, 'Iron'], [0, 'Stone']];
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
  const api = { nnesScore, pickOne };
  if (typeof module !== 'undefined') module.exports = api; else root.NNES_SCORE = api;
})(this);
