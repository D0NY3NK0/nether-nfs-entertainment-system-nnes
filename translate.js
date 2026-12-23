'use strict';
/* Subtitle translation through Microsoft Translator (Azure), with the person's own key. Timing lines are never sent:
   only the text of each cue, and it goes back to exactly where it came from. */
const https = require('https');
const FREE = 2e6;                          // free F0 tier: 2 million characters a month
const PER_REQUEST = 9000, PER_MINUTE = 30000, MAX_CUES = 100;      // F0 wants no more than about 33,300 characters a minute

// app language key -> Translator language code
const CODES = { en: 'en', hr: 'hr', sr: 'sr-Latn', bs: 'bs', no: 'nb', zh: 'zh-Hans', he: 'he', pt: 'pt' };
const TARGETS = [['hr', 'Croatian'], ['sr', 'Serbian (Latin)'], ['bs', 'Bosnian'], ['en', 'English'], ['sl', 'Slovenian'], ['de', 'German'], ['it', 'Italian'],
  ['fr', 'French'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['pl', 'Polish'], ['cs', 'Czech'], ['sk', 'Slovak'], ['hu', 'Hungarian'], ['ro', 'Romanian'],
  ['bg', 'Bulgarian'], ['el', 'Greek'], ['mk', 'Macedonian'], ['sq', 'Albanian'], ['ru', 'Russian'], ['uk', 'Ukrainian'], ['tr', 'Turkish'], ['sv', 'Swedish'],
  ['no', 'Norwegian'], ['da', 'Danish'], ['fi', 'Finnish'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ar', 'Arabic'], ['he', 'Hebrew']];

function parseSrt(text) {
  const cues = [];
  for (const block of String(text).replace(/^\ufeff/, '').replace(/\r/g, '').split(/\n[ \t]*\n/)) {
    const lines = block.split('\n').filter((l, i) => i > 0 || l.trim());
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) continue;
    cues.push({ time: lines[at].trim(), lines: lines.slice(at + 1).filter(l => l.trim()) });
  }
  return cues;
}
const buildSrt = cues => cues.map((c, i) => `${i + 1}\r\n${c.time}\r\n${c.lines.join('\r\n')}\r\n`).join('\r\n');
// as HTML for the service: <i> and <b> stay tags, anything else that looks like markup is plain text
const toHtml = lines => lines.map(l => l.replace(/\{\\[^}]*\}/g, '').replace(/&/g, '&amp;').replace(/<(?!\/?[ibu]>)/gi, '&lt;')).join('<br>');
const fromHtml = s => String(s).split(/<br\s*\/?>/i).map(l => l.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim()).filter(Boolean);
const sizeOf = cues => cues.reduce((n, c) => n + toHtml(c.lines).length, 0);

function chunks(cues) {
  const out = [];
  let part = [], size = 0;
  for (const c of cues.filter(c => c.lines.length)) {
    const n = toHtml(c.lines).length;
    if (part.length && (size + n > PER_REQUEST || part.length >= MAX_CUES)) { out.push(part); part = []; size = 0; }
    part.push(c); size += n;
  }
  if (part.length) out.push(part);
  return out;
}

const defaultPost = (url, headers, body) => new Promise((res, rej) => {
  const data = JSON.stringify(body);
  const req = https.request(url, { method: 'POST', timeout: 30000, headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, r => {
    let b = ''; r.on('data', c => { b += c; });
    r.on('end', () => { let j = null; try { j = JSON.parse(b); } catch { /* not JSON */ } res({ status: r.statusCode, body: j }); });
  });
  req.on('error', rej).on('timeout', () => req.destroy(new Error('Microsoft Translator did not answer')));
  req.end(data);
});

const problem = r => {
  const said = r.body && r.body.error && r.body.error.message;
  if (r.status === 401) return 'Microsoft does not accept the Translator key or region. Check both in Settings.';
  if (r.status === 403) return 'The free monthly allowance is used up, or this key may not translate. ' + (said || '');
  if (r.status === 429) return 'Microsoft asks to slow down. Wait a few minutes and try again.';
  return `Microsoft Translator answered with error ${r.status}${said ? ': ' + said : ''}`;
};

// cues -> translated cues. count(chars) is called for every request that went through.
async function translate({ cues, to, key, region, count = () => {}, progress = () => {}, post = defaultPost, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  const parts = chunks(cues), done = new Map();
  const url = 'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&textType=html&to=' + encodeURIComponent(CODES[to] || to);
  const headers = { 'Ocp-Apim-Subscription-Key': key, ...(region ? { 'Ocp-Apim-Subscription-Region': region } : {}) };
  for (let i = 0; i < parts.length; i++) {
    const texts = parts[i].map(c => toHtml(c.lines)), chars = texts.reduce((n, t) => n + t.length, 0);
    let r = await post(url, headers, texts.map(Text => ({ Text })));
    if (r.status === 429) { await sleep(60000); r = await post(url, headers, texts.map(Text => ({ Text }))); }
    if (r.status !== 200 || !Array.isArray(r.body) || r.body.length !== texts.length) throw new Error(problem(r));
    count(chars);
    r.body.forEach((x, k) => done.set(parts[i][k], fromHtml(x.translations[0].text)));
    progress(i + 1, parts.length);
    if (i + 1 < parts.length) await sleep(Math.ceil(chars / PER_MINUTE * 60000));
  }
  return cues.map(c => ({ time: c.time, lines: done.get(c) || c.lines }));
}
// "Film.en.srt" -> "Film.hr.srt"
const nameFor = (name, to) => name.replace(/\.srt$/i, '').replace(/[ ._-](en|eng|english|hr|hrv|sr|srp|bs|bos|de|ger|fr|fre|it|ita|es|spa)$/i, '') + '.' + to + '.srt';

module.exports = { FREE, TARGETS, parseSrt, buildSrt, chunks, translate, sizeOf, nameFor, toHtml, fromHtml };
