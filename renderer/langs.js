/* Languages NNES knows: one table used by the scanner, the subtitle finder (main process) and the window.
   key    = ISO 639-1 code used inside NNES (English is 'en', the Croatian/Serbian/Bosnian group is 'hr')
   tokens = words that mean this language in file names and audio/subtitle track tags
            (3 letters or fewer = a code: only trusted at the end of a file name, so "No Country.srt" is not Norwegian)
   os     = codes the OpenSubtitles API uses for it
   flag   = inline artwork on a 60x30 canvas (simplified). A language used in many countries shows one of them:
            Spanish = Spain, Portuguese = Portugal, Arabic = Arab League, Hebrew = Israel, Persian = Iran */
(function (root) {
  const h = c => c.map((f, i) => `<rect y="${i * 30 / c.length}" width="60" height="${30 / c.length + .05}" fill="${f}"/>`).join('');
  const v = c => c.map((f, i) => `<rect x="${i * 60 / c.length}" width="${60 / c.length + .05}" height="30" fill="${f}"/>`).join('');
  const star = (cx, cy, R, f) => `<polygon fill="${f}" points="${[...Array(10)].map((_, i) => { const r = i % 2 ? R * .382 : R, a = (-90 + i * 36) * Math.PI / 180; return (cx + r * Math.cos(a)).toFixed(2) + ',' + (cy + r * Math.sin(a)).toFixed(2); }).join(' ')}"/>`;
  const cross = (bg, x, w, y, t, f, f2, w2) => `<rect width="60" height="30" fill="${bg}"/><rect x="${x}" width="${w}" height="30" fill="${f}"/><rect y="${y}" width="60" height="${t}" fill="${f}"/>` + (f2 ? `<rect x="${x + (w - w2) / 2}" width="${w2}" height="30" fill="${f2}"/><rect y="${y + (t - w2) / 2}" width="60" height="${w2}" fill="${f2}"/>` : '');
  const shield = (x, inner) => `<path d="M${x} 7h13v9q0 6-6.5 8q-6.5-2-6.5-8z" ${inner}/>`;
  const L = (key, name, tokens, os, flag) => ({ key, name, tokens, os, flag });
  const T = s => s.split(' ');
  const LIST = [
    L('en', 'English', T('en eng english'), ['en'], 'symbol'),
    L('hr', 'Croatian / Serbian / Bosnian', T('hr hrv cro croatian hrvatski sr srp scr serbian srpski bs bos bosnian bosanski sh hbs'), ['hr', 'bs'], 'symbol'),
    L('de', 'German', T('de deu ger german deutsch'), ['de'], h(['#000', '#DD0000', '#FFCE00'])),
    L('fr', 'French', T('fr fra fre french francais'), ['fr'], v(['#0055A4', '#fff', '#EF4135'])),
    L('it', 'Italian', T('it ita italian italiano'), ['it'], v(['#009246', '#fff', '#CE2B37'])),
    L('es', 'Spanish', T('es spa esp spanish espanol castellano'), ['es'], h(['#AA151B']) + '<rect y="7.5" width="60" height="15" fill="#F1BF00"/><path d="M14 10.5h7v6q0 3-3.5 4q-3.5-1-3.5-4z" fill="#AA151B" stroke="#7a5c00" stroke-width=".6"/>'),
    L('pt', 'Portuguese', T('pt por portuguese portugues ptbr'), ['pt-pt', 'pt-br'], '<rect width="60" height="30" fill="#DA291C"/><rect width="24" height="30" fill="#046A38"/><circle cx="24" cy="15" r="6.5" fill="#FFCD00"/><path d="M20.5 11h7v5q0 3-3.5 4.5q-3.5-1.5-3.5-4.5z" fill="#DA291C" stroke="#fff" stroke-width="1"/>'),
    L('nl', 'Dutch', T('nl nld dut dutch nederlands'), ['nl'], h(['#AE1C28', '#fff', '#21468B'])),
    L('pl', 'Polish', T('pl pol polish polski'), ['pl'], h(['#fff', '#DC143C'])),
    L('ru', 'Russian', T('ru rus russian'), ['ru'], h(['#fff', '#0039A6', '#D52B1E'])),
    L('uk', 'Ukrainian', T('uk ukr ukrainian'), ['uk'], h(['#0057B7', '#FFD700'])),
    L('cs', 'Czech', T('cs ces cze czech cesky'), ['cs'], '<rect width="60" height="15" fill="#fff"/><rect y="15" width="60" height="15" fill="#D7141A"/><polygon points="0,0 30,15 0,30" fill="#11457E"/>'),
    L('sk', 'Slovak', T('sk slk slo slovak slovensky'), ['sk'], h(['#fff', '#0B4EA2', '#EE1C25']) + shield(12, 'fill="#EE1C25" stroke="#fff" stroke-width="1"') + '<path d="M18.5 9v12M15.8 12.5h5.4M14.8 16h7.4" stroke="#fff" stroke-width="1.5" fill="none"/><path d="M13 20q2-3 3.7-1q1.8-2.5 3.6 0q2-2 3.7 1q-2 3-5.5 4q-3.5-1-5.5-4z" fill="#0B4EA2"/>'),
    L('sl', 'Slovenian', T('sl slv slovenian slovene'), ['sl'], h(['#fff', '#005DA4', '#ED1C24']) + shield(10, 'fill="#005DA4" stroke="#ED1C24" stroke-width=".8"') + '<path d="M11 19l3-3.5 1.2 1.3 1.3-3 1.3 3 1.2-1.3 3 3.5q-2 4-5.5 5q-3.500-1-5.500-5z" fill="#fff"/><path d="M13 20h7M14 22h5" stroke="#005DA4" stroke-width=".8"/>'),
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
    L('ko', 'Korean', T('ko kor korean'), ['ko'], '<rect width="60" height="30" fill="#fff"/><g transform="rotate(33.7 30 15)"><path d="M22.500 15a7.500 7.500 0 0 1 15 0z" fill="#CD2E3A"/><path d="M22.500 15a7.500 7.500 0 0 0 15 0z" fill="#0047A0"/><circle cx="26.250" cy="15" r="3.750" fill="#CD2E3A"/><circle cx="33.750" cy="15" r="3.750" fill="#0047A0"/></g>' + [[-146.3, [1, 1, 1]], [-33.7, [0, 1, 0]], [146.3, [1, 0, 1]], [33.7, [0, 0, 0]]].map(([ang, bars]) => `<g transform="rotate(${ang} 30 15)">${bars.map((solid, i) => solid ? `<rect x="${40.5 + i * 2.6}" y="10" width="1.7" height="10" fill="#000"/>` : `<path d="M${40.5 + i * 2.6} 10h1.7v4.4h-1.7zM${40.5 + i * 2.6} 15.6h1.7v4.4h-1.7z" fill="#000"/>`).join('')}</g>`).join('')),
    L('zh', 'Chinese', T('zh zho chi chinese cmn yue chs cht'), ['zh-cn', 'zh-tw'], '<rect width="60" height="30" fill="#DE2910"/>' + star(10, 8, 5, '#FFDE00') + star(20, 3.5, 1.6, '#FFDE00') + star(24, 7.5, 1.6, '#FFDE00') + star(24, 12.5, 1.6, '#FFDE00') + star(20, 16.5, 1.6, '#FFDE00')),
    L('hi', 'Hindi', T('hi hin hindi'), ['hi'], h(['#FF9933', '#fff', '#138808']) + '<circle cx="30" cy="15" r="4" fill="none" stroke="#000080" stroke-width="1"/>'),
    L('th', 'Thai', T('th tha thai'), ['th'], [['#A51931', 0, 5], ['#fff', 5, 5], ['#2D2A4A', 10, 10], ['#fff', 20, 5], ['#A51931', 25, 5]].map(([f, y, t]) => `<rect y="${y}" width="60" height="${t}" fill="${f}"/>`).join('')),
    L('vi', 'Vietnamese', T('vi vie vietnamese'), ['vi'], '<rect width="60" height="30" fill="#DA251D"/>' + star(30, 15.5, 8.5, '#FFFF00')),
    L('id', 'Indonesian', T('id ind indonesian'), ['id'], h(['#CE1126', '#fff'])),
    L('ar', 'Arabic', T('ar ara arabic'), ['ar'], '<rect width="60" height="30" fill="#00732F"/><path d="M19 12a11.5 11.5 0 1 0 22 0a13 9 0 0 1-22 0z" fill="#fff"/><circle cx="30" cy="11" r="4.5" fill="none" stroke="#fff" stroke-width="1.4"/>'),
    L('he', 'Hebrew', T('he heb hebrew iw'), ['he'], '<rect width="60" height="30" fill="#fff"/><rect y="3" width="60" height="4.5" fill="#0038B8"/><rect y="22.5" width="60" height="4.5" fill="#0038B8"/><path d="M30 9l5.2 9h-10.4zM30 21l-5.2-9h10.4z" fill="none" stroke="#0038B8" stroke-width="1.3"/>'),
    L('fa', 'Persian', T('fa fas per persian farsi'), ['fa'], h(['#239F40', '#fff', '#DA0000']) + '<path d="M30 11.5v7M27.6 12.5q-2.6 3.5 1.400 5.800M32.400 12.500q2.600 3.500-1.400 5.800" fill="none" stroke="#DA0000" stroke-width="1.100"/>'),
    L('sq', 'Albanian', T('sq sqi alb albanian shqip'), ['sq'], '<rect width="60" height="30" fill="#E41E20"/><path d="M29 10l-3-4-3 1 2.500 1.500-1 2-6-5 1 4-3-1 2 3.500-3 0 3 3-2 .500 4 2.500-3 2 5 0-2 3 4-1-1 4 3-2 .500 4 2-2 2 2 .500-4 3 2-1-4 4 1-2-3 5 0-3-2 4-2.500-2-.500 3-3-3 0 2-3.500-3 1 1-4-6 5-1-2 2.500-1.500-3-1-3 4z" fill="#000"/>'),
    L('mk', 'Macedonian', T('mk mkd mac macedonian'), ['mk'], '<rect width="60" height="30" fill="#D20000"/><path d="M30 15L0 0h9zM30 15L60 0h-9zM30 15L0 30h9zM30 15L60 30h-9zM30 15L26 0h8zM30 15L26 30h8zM30 15L0 12v6zM30 15L60 12v6z" fill="#FFE600"/><circle cx="30" cy="15" r="6" fill="#FFE600" stroke="#D20000" stroke-width="1.4"/>'),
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
