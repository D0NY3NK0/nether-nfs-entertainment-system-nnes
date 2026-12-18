/* Languages NNES knows: one table used by the scanner, the subtitle finder (main process) and the window.
   key    = ISO 639-1 code used inside NNES (English is 'en', the Croatian/Serbian/Bosnian group is 'hr')
   tokens = words that mean this language in file names and audio/subtitle track tags
            (3 letters or fewer = a code: only trusted at the end of a file name, so "No Country.srt" is not Norwegian)
   os     = codes the OpenSubtitles API uses for it
   flag   = inline artwork on a 60x30 canvas; null = shown as a small code badge instead (no single country fits) */
(function (root) {
  const h = c => c.map((f, i) => `<rect y="${i * 30 / c.length}" width="60" height="${30 / c.length + .05}" fill="${f}"/>`).join('');
  const v = c => c.map((f, i) => `<rect x="${i * 60 / c.length}" width="${60 / c.length + .05}" height="30" fill="${f}"/>`).join('');
  const star = (cx, cy, R, f) => `<polygon fill="${f}" points="${[...Array(10)].map((_, i) => { const r = i % 2 ? R * .382 : R, a = (-90 + i * 36) * Math.PI / 180; return (cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2); }).join(' ')}"/>`;
  const cross = (bg, x, w, y, t, f, f2, w2) => `<rect width="60" height="30" fill="${bg}"/><rect x="${x}" width="${w}" height="30" fill="${f}"/><rect y="${y}" width="60" height="${t}" fill="${f}"/>` + (f2 ? `<rect x="${x + (w - w2) / 2}" width="${w2}" height="30" fill="${f2}"/><rect y="${y + (t - w2) / 2}" width="60" height="${w2}" fill="${f2}"/>` : '');
  const L = (key, name, tokens, os, flag) => ({ key, name, tokens, os, flag });
  const T = s => s.split(' ');
  const LIST = [
    L('en', 'English', T('en eng english'), ['en'], 'symbol'),
    L('hr', 'Croatian / Serbian / Bosnian', T('hr hrv cro croatian hrvatski sr srp scr serbian srpski bs bos bosnian bosanski sh hbs'), ['hr', 'bs'], 'symbol'),
    L('de', 'German', T('de deu ger german deutsch'), ['de'], h(['#000', '#DD0000', '#FFCE00'])),
    L('fr', 'French', T('fr fra fre french francais'), ['fr'], v(['#0055A4', '#fff', '#EF4135'])),
    L('it', 'Italian', T('it ita italian italiano'), ['it'], v(['#009246', '#fff', '#CE2B37'])),
    L('es', 'Spanish', T('es spa esp spanish espanol castellano'), ['es'], null),
    L('pt', 'Portuguese', T('pt por portuguese portugues ptbr'), ['pt-pt', 'pt-br'], null),
    L('nl', 'Dutch', T('nl nld dut dutch nederlands'), ['nl'], h(['#AE1C28', '#fff', '#21468B'])),
    L('pl', 'Polish', T('pl pol polish polski'), ['pl'], h(['#fff', '#DC143C'])),
    L('ru', 'Russian', T('ru rus russian'), ['ru'], h(['#fff', '#0039A6', '#D52B1E'])),
    L('uk', 'Ukrainian', T('uk ukr ukrainian'), ['uk'], h(['#0057B7', '#FFD700'])),
    L('cs', 'Czech', T('cs ces cze czech cesky'), ['cs'], '<rect width="60" height="15" fill="#fff"/><rect y="15" width="60" height="15" fill="#D7141A"/><polygon points="0,0 30,15 0,30" fill="#11457E"/>'),
    L('sk', 'Slovak', T('sk slk slo slovak slovensky'), ['sk'], null),
    L('sl', 'Slovenian', T('sl slv slovenian slovene'), ['sl'], null),
    L('hu', 'Hungarian', T('hu hun hungarian magyar'), ['hu'], h(['#CE2939', '#fff', '#477050'])),
    L('ro', 'Romanian', T('ro ron rum romanian'), ['ro'], v(['#002B7F', '#FCD116', '#CE1126'])),
    L('bg', 'Bulgarian', T('bg bul bulgarian'), ['bg'], h(['#fff', '#00966E', '#D62612'])),
    L('el', 'Greek', T('el ell gre greek'), ['el'], [0, 1, 2, 3, 4, 5, 6, 7, 8].map(i => `<rect y="${i * 30 / 9}" width="60" height="${30 / 9 + .05}" fill="${i % 2 ? '#fff' : '#0D5EAF'}"/>`).join('') + '<rect width="16.7" height="16.7" fill="#0D5EAF"/><rect x="6.67" width="3.33" height="16.7" fill="#fff"/><rect y="6.67" width="16.7" height="3.33" fill="#fff"/>'),
    L('tr', 'Turkish', T('tr tur turkish turkce'), ['tr'], '<rect width="60" height="30" fill="#E30A17"/><circle cx="22" cy="15" r="7.5" fill="#fff"/><circle cx="24.5" cy="15" r="6" fill="#E30A17"/>' + star(31.5, 15, 4.2, '#fff')),
    L('sv', 'Swedish', T('sv swe swedish svenska'), ['sv'], cross('#006AA7', 16, 6, 12, 6, '#FECC02')),
    L('no', 'Norwegian', T('no nor nob nno norwegian norsk'), ['no'], cross('#BA0C2F', 15, 10, 10, 10, '#fff', '#00205B', 5)),
    L('da', 'Danish', T('da dan danish dansk'), ['da'], cross('#C8102E', 16, 5, 12.5, 5, '#fff')),
    L('fi', 'Finnish', T('fi fin finnish suomi'), ['fi'], cross('#fff', 15, 8, 11, 8, '#003580')),
    L('is', 'Icelandic', T('is isl ice icelandic'), ['is'], cross('#02529C', 15, 8, 11, 8, '#fff', '#DC1E35', 4)),
    L('et', 'Estonian', T('et est estonian'), ['et'], h(['#0072CE', '#000', '#fff'])),
    L('lv', 'Latvian', T('lv lav latvian'), ['lv'], '<rect width="60" height="30" fill="#9E3039"/><rect y="12" width="60" height="6" fill="#fff"/>'),
    L('lt', 'Lithuanian', T('lt lit lithuanian'), ['lt'], h(['#FDB913', '#006A44', '#C1272D'])),
    L('ja', 'Japanese', T('ja jpn jap japanese'), ['ja'], '<rect width="60" height="30" fill="#fff"/><circle cx="30" cy="15" r="9" fill="#BC002D"/>'),
    L('ko', 'Korean', T('ko kor korean'), ['ko'], null),
    L('zh', 'Chinese', T('zh zho chi chinese cmn yue chs cht'), ['zh-cn', 'zh-tw'], '<rect width="60" height="30" fill="#DE2910"/>' + star(10, 8, 5, '#FFDE00') + star(20, 3.5, 1.6, '#FFDE00') + star(24, 7.5, 1.6, '#FFDE00') + star(24, 12.5, 1.6, '#FFDE00') + star(20, 16.5, 1.6, '#FFDE00')),
    L('hi', 'Hindi', T('hi hin hindi'), ['hi'], h(['#FF9933', '#fff', '#138808']) + '<circle cx="30" cy="15" r="4" fill="none" stroke="#000080" stroke-width="1"/>'),
    L('th', 'Thai', T('th tha thai'), ['th'], [['#A51931', 0, 5], ['#fff', 5, 5], ['#2D2A4A', 10, 10], ['#fff', 20, 5], ['#A51931', 25, 5]].map(([f, y, t]) => `<rect y="${y}" width="60" height="${t}" fill="${f}"/>`).join('')),
    L('vi', 'Vietnamese', T('vi vie vietnamese'), ['vi'], '<rect width="60" height="30" fill="#DA251D"/>' + star(30, 15.5, 8.5, '#FFFF00')),
    L('id', 'Indonesian', T('id ind indonesian'), ['id'], h(['#CE1126', '#fff'])),
    L('ar', 'Arabic', T('ar ara arabic'), ['ar'], null),
    L('he', 'Hebrew', T('he heb hebrew iw'), ['he'], null),
    L('fa', 'Persian', T('fa fas per persian farsi'), ['fa'], null),
    L('sq', 'Albanian', T('sq sqi alb albanian shqip'), ['sq'], null),
    L('mk', 'Macedonian', T('mk mkd mac macedonian'), ['mk'], null),
  ];
  const byKey = Object.fromEntries(LIST.map(l => [l.key, l]));
  const isCode = t => t.length <= 3;
  const WORDS = s => String(s || '').toLowerCase().split(/[\s._\-\[\]()\/,+]+/).filter(Boolean);
  const find = (words, names, codes) => { for (const l of LIST) if (words.some(w => l.tokens.includes(w) && (isCode(w) ? codes : names))) return l.key; return null; };
  root.NNES_LANGS = {
    list: LIST, byKey, legacy: k => (k === 'gb' ? 'en' : k), known: k => !!byKey[k],
    name: k => (byKey[k] ? byKey[k].name : k),
    // the OpenSubtitles API code -> NNES key
    fromOs: Object.fromEntries(LIST.flatMap(l => l.os.map(c => [c, l.key]))),
    // a track's own language field ("hr", "hrv", "Croatian"): codes and names both count. A track title ("Commentary"): only full names count.
    ofTrack: (lang, title) => find(WORDS(lang), true, true) || find(WORDS(title), true, false) || '?',
    // a subtitle file name ("Movie.2024.en.srt", "2_English.srt"): full names anywhere, codes only among the last three words, never the first
    ofFileName: name => { const w = WORDS(name); return find(w, true, false) || find(w.length === 1 ? w : w.slice(1).slice(-3), false, true) || '?'; },     // never the first word: "It (2017).srt" is not Italian
  };
  if (typeof module !== 'undefined') module.exports = root.NNES_LANGS;
})(typeof window !== 'undefined' ? window : globalThis);
