'use strict';
/* Season decorations: our own little pixel drawings, a few things drifting down and a strip along the bottom edge.
   They never take clicks, and they stand still when Windows is set to reduce motion. */
(function () {
  // each letter is one square, coloured from the palette
  const ART = {
    flake: [['..a..', '.aaa.', 'aa.aa', '.aaa.', '..a..'], { a: '#e8f6ff' }],
    tree: [['....s....', '...aaa...', '..aarra..', '...aaa...', '..aaaaa..', '.aaoaaaa.', '...aaa...', '.aaaaaaa.', 'aaaaraaoa', '....t....', '....t....'], { a: '#2f8f4e', s: '#ffd23a', r: '#e5484d', o: '#ffb224', t: '#6b4a24' }],
    gift: [['.y...y.', '..y.y..', 'aaayaaa', 'bbbybbb', 'bbbybbb', 'bbbybbb'], { a: '#ff6b6f', b: '#c9353a', y: '#ffd23a' }],
    snowman: [['..hhh..', '.hhhhh.', '..www..', '..kwk..', '..woo..', '.wwwww.', 'wwwkwww', 'wwwwwww', '.wwwww.'], { h: '#2b2b36', w: '#f4fbff', k: '#222', o: '#ff8b1f' }],
    leaf: [['...a..', '.a.aa.', '.aaaaa', 'aaaaa.', '.aaa..', 'b.....'], { a: '#e0701b', b: '#8a4b12' }],
    leaf2: [['...a..', '.a.aa.', '.aaaaa', 'aaaaa.', '.aaa..', 'b.....'], { a: '#c23b22', b: '#8a4b12' }],
    pumpkin: [['....g....', '...gg....', '.ooooooo.', 'oyyoooyyo', 'ooyoooyoo', 'ooooooooo', 'oyoyyyoyo', '.ooooooo.'], { g: '#4f8a2f', o: '#e8730c', y: '#ffd23a' }],
    candle: [['..y..', '.yoy.', '..o..', '..k..', '.www.', '.wcw.', '.wwc.', '.www.', 'ggggg'], { y: '#ffe56b', o: '#ff8b1f', k: '#333', w: '#e9dfc8', c: '#cbbd9d', g: '#8a6a2a' }],
    ghost: [['..www..', '.wwwww.', 'wkwwkww', 'wwwwwww', 'wwwkwww', 'wwwwwww', 'w.w.w.w'], { w: '#eef2ff', k: '#20202c' }],
    petal: [['.pp.', 'pppp', 'ppp.', '.p..'], { p: '#ffb6d5' }],
    flower: [['..p.p..', '.ppypp.', '..pyp..', '.pp.pp.', '...g...', '.g.g...', '..gg.g.', '...ggg.', '...g...'], { p: '#ff7ab8', y: '#ffd23a', g: '#4cae4f' }],
    flower2: [['..p.p..', '.ppypp.', '..pyp..', '.pp.pp.', '...g...', '...g.g.', '.g.gg..', '.ggg...', '...g...'], { p: '#b98be0', y: '#fff2a8', g: '#4cae4f' }],
    grass: [['g.....g...g', 'g.g..g.g.g.', 'ggg.ggg.ggg', 'ggggggggggg'], { g: '#4cae4f' }],
    rabbit: [['.w..w...', '.wp.wp..', '.wp.wp..', '.wwwww..', '.wkwkw..', '.wwpww..', '..wwww..', '.wwwwwwt', '.ww..ww.'], { w: '#f2eee8', p: '#ff9fc0', k: '#222', t: '#fff' }],
    egg: [['..aa..', '.aaaa.', 'bbbbbb', 'aaaaaa', 'acacac', 'aaaaaa', '.aaaa.'], { a: '#5cc8ff', b: '#ffd23a', c: '#ff7ab8' }],
    egg2: [['..aa..', '.aaaa.', 'bbbbbb', 'aaaaaa', 'acacac', 'aaaaaa', '.aaaa.'], { a: '#ff9f6b', b: '#7ddc7a', c: '#fff' }],
    sun: [['y...y...y', '.y..y..y.', '..yyyyy..', '..yoooy..', 'yyyoooyyy', '..yoooy..', '..yyyyy..', '.y..y..y.', 'y...y...y'], { y: '#ffd23a', o: '#ffb224' }],
    fly: [['.y.', 'yoy', '.y.'], { y: 'rgba(255,229,107,.55)', o: '#fff2a8' }],
    shell: [['..aaa..', '.abaab.', 'aababaa', 'abababa', '.ababa.', '..ccc..'], { a: '#ffc9a8', b: '#e8936b', c: '#c9714c' }]
  };
  const draw = (name, px) => { const [rows, pal] = ART[name], w = rows[0].length;
    return `<svg viewBox="0 0 ${w} ${rows.length}" width="${w * px}" height="${rows.length * px}" shape-rendering="crispEdges">${rows.map((row, y) => [...row].map((c, x) => (c === '.' ? '' : `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${pal[c]}"/>`)).join('')).join('')}</svg>`; };
  const SEASONS = {
    winter: { fall: ['flake'], n: 28, ground: ['tree', 'gift', 'snowman', 'tree', 'gift'], base: '#dff1ff' },
    spring: { fall: ['petal'], n: 14, ground: ['grass', 'flower', 'grass', 'rabbit', 'egg', 'flower2', 'grass', 'egg2'], base: '#3d8f41' },
    summer: { fall: ['fly'], n: 14, ground: ['grass', 'flower', 'shell', 'grass', 'sun', 'flower2'], base: '#d9b56a', rise: true },
    autumn: { fall: ['leaf', 'leaf2'], n: 16, ground: ['pumpkin', 'candle', 'leaf', 'ghost', 'pumpkin', 'leaf2', 'candle'], base: '#5a3418' }
  };
  const choices = { auto: 'Automatic', winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn', off: 'Off' };
  const byMonth = d => ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'][d.getMonth()];
  const SEASON = window.SEASON = { choices, choice: 'auto', byMonth };
  window.applySeason = (k, remember) => {
    if (!choices[k]) k = 'auto';
    SEASON.choice = k;
    if (remember) { ls.set('season', k); if (S.me) ls.set('season.' + S.me.name, k); }
    document.querySelectorAll('[data-season-pick]').forEach(b => b.classList.toggle('on', b.dataset.seasonPick === k));
    const name = k === 'auto' ? byMonth(new Date()) : k, s = SEASONS[name];
    let box = document.getElementById('season');
    if (!box) { box = document.createElement('div'); box.id = 'season'; box.setAttribute('aria-hidden', 'true'); document.body.appendChild(box); }
    document.body.classList.toggle('decorated', !!s);
    box.className = s ? name : '';
    if (!s) { box.innerHTML = ''; return; }
    let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const falling = Array.from({ length: s.n }, (_, i) => {
      const dur = 14 + rnd() * 18;
      return `<span class="fall${s.rise ? ' rise' : ''}" style="left:${(rnd() * 98).toFixed(1)}%;top:${s.rise ? (40 + rnd() * 55).toFixed(0) + '%' : '-24px'};animation-duration:${dur.toFixed(1)}s;animation-delay:-${(rnd() * dur).toFixed(1)}s">${draw(s.fall[i % s.fall.length], rnd() < 0.3 ? 3 : 2)}</span>`;
    }).join('');
    const ground = Array.from({ length: 30 }, (_, i) => `<span>${draw(s.ground[i % s.ground.length], 2)}</span>`).join('');
    box.innerHTML = `${falling}<div class="ground" style="border-bottom-color:${s.base}">${ground}</div>`;
  };
})();
