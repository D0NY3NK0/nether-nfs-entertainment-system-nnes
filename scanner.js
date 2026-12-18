'use strict';
/* Pure library logic (no Electron): file listing, name parsing, probe-output parsing. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const VID = /\.(mkv|mp4|avi|m4v|mov|wmv|ts|webm)$/i;
const SUB = /\.(srt|sub|ass|ssa|vtt)$/i;
const VIDEO_EXT = ['mkv', 'mp4', 'avi', 'm4v', 'mov', 'wmv', 'ts', 'webm'];
const SUB_EXT = ['srt', 'sub', 'ass', 'ssa', 'vtt'];
const SKIP_SEG = /^(\.|@eaDir$|lost\+found$|\$RECYCLE|#recycle$|samples?$|extras$|featurettes$|trailers?$)/i;
const md5 = s => crypto.createHash('md5').update(s).digest('hex').slice(0, 12);

/* ---------- listing ---------- */
// entries are { p: 'relative/posix/path', size, mtime }
async function listLocal(root, maxDepth = 8, cancel = null) {
  const out = [], stats = [];
  async function walk(dir, rel, depth) {
    let ents;
    try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (cancel && cancel()) { const c = new Error('Stopped'); c.cancelled = true; throw c; }
      const r = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (depth < maxDepth && !SKIP_SEG.test(e.name)) await walk(path.join(dir, e.name), r, depth + 1); }
      else if (VID.test(e.name)) stats.push([path.join(dir, e.name), r]);
      else if (SUB.test(e.name)) out.push({ p: r, size: 0, mtime: 0 });
    }
  }
  await walk(root, '', 0);
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < stats.length) {
      const [full, r] = stats[i++];
      try { const st = await fs.promises.stat(full); out.push({ p: r, size: st.size, mtime: Math.floor(st.mtimeMs / 1000) }); } catch { /* vanished */ }
    }
  }));
  return out;
}

/* ---------- name parsing ---------- */
const TOK = /\b(2160p|1080p|720p|480p|4k|uhd|blu-?ray|brrip|bdrip|web-?dl|webrip|hdtv|dvdrip|x26[45]|h ?26[45]|hevc)\b/i;

function parseTitle(raw) {
  const s = raw.replace(/[._]/g, ' ').replace(/[\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
  let year = null, cut = s.length;
  const ys = [...s.matchAll(/\b(19|20)\d{2}\b/g)].filter(m => m.index > 0);
  if (ys.length) { const m = ys[ys.length - 1]; year = +m[0]; cut = m.index; }
  else { const q = s.search(TOK); if (q > 0) cut = q; }
  const title = s.slice(0, cut).replace(/\s+S\d{1,2}\b.*$/i, '').replace(/[-\s]+$/, '').trim();
  return { title: title || s, year };
}
// "Season 1", "S01", "Season 8 (Special)", "Specials" ...
const SEASON = /^(season|series|s)[ ._-]?\d{1,2}(\b|$)|^specials?\b/i;
const SEASON_TAIL = /[\s._-]+(season|series|seizoen|sezona|temporada|staffel)[\s._-]*\d+.*$|[\s._-]+complete\b.*$/i;
function parseEp(base, dir) {
  const s = base.replace(/[._]/g, ' ');
  const m = s.match(/^(.*?)[\s-]*\bS(\d{1,2})\s?E(\d{1,3})/i) || s.match(/^(.*?)[\s-]*\b(\d{1,2})x(\d{2})\b/i);
  if (!m) return null;
  let name = m[1].trim();
  if (!name) {
    const segs = dir.split('/').filter(Boolean);
    if (segs.length && SEASON.test(segs[segs.length - 1])) segs.pop();
    name = segs[segs.length - 1] || '';
  }
  return parseTitle(name.replace(SEASON_TAIL, '') + ' ');   // "Intelligence Season 2" -> "Intelligence"
}
/* Episodes numbered without SxxExx: "01 Beyond the Sky.mkv", "02 - Title", "Episode 3", "E04 ...". Only trusted when a folder holds
   several of them with a dense run of small numbers (so "12 Angry Men" + "21 Jump Street" + "300" stay movies). */
const NUMBERED = /^\s*(?:e(?:p(?:isode)?)?[ ._-]*)?(\d{1,3})(?=[\s._-]|$)[\s._-]*(?:-[\s._-]*)?(?=\S|$)/i;
function numberedEpisodes(vids) {
  if (vids.length < 3) return new Set();
  const hits = [];
  for (const e of vids) {
    const b = e.p.slice(e.p.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), m = b.match(NUMBERED);
    if (m && !/^(19|20)\d\d$/.test(m[1]) && b.length > m[0].length) hits.push([e, +m[1]]);
  }
  const nums = [...new Set(hits.map(h => h[1]))].sort((a, b) => a - b);
  const dense = nums.length >= 3 && nums.length === hits.length && nums[0] <= 2 && nums[nums.length - 1] - nums[0] + 1 <= Math.ceil(nums.length * 1.5);
  return dense && hits.length >= vids.length * 0.7 ? new Set(hits.map(h => h[0].p)) : new Set();
}
function folderShow(dir) {
  const segs = dir.split('/').filter(Boolean);
  if (segs.length && SEASON.test(segs[segs.length - 1])) segs.pop();
  const name = segs[segs.length - 1];
  return name ? parseTitle(name.replace(SEASON_TAIL, '') + ' ') : null;
}
function quality(s) {
  if (/2160p|\b4k\b|\buhd\b/i.test(s)) return '4K';
  if (/1080[pi]/i.test(s)) return '1080p';
  if (/720p/i.test(s)) return '720p';
  if (/480p|576p|dvdrip|\bsd\b/i.test(s)) return 'SD';
  return null;
}
const AUD = [[/dts[ .-]?hd[ .-]?ma/i, 'DTS-HD MA'], [/dts[ .-]?x\b/i, 'DTS:X'], [/dts/i, 'DTS'], [/truehd/i, 'TrueHD'],
  [/atmos/i, 'Atmos'], [/e-?ac-?3|ddp|dd\+/i, 'EAC3'], [/\bac-?3\b|\bdd ?[257]/i, 'AC3'], [/aac/i, 'AAC'],
  [/flac/i, 'FLAC'], [/opus/i, 'Opus'], [/mp3/i, 'MP3']];
function audio(s) {
  const hit = AUD.find(([r]) => r.test(s));
  if (!hit) return [];
  return hit[1] !== 'Atmos' && /atmos/i.test(s) ? [hit[1], 'Atmos'] : [hit[1]];
}
const LANG_GB = /^(en|eng|english)$/;
const LANG_HR = /^(hr|hrv|cro|croatian|hrvatski|sr|srp|scr|serbian|srpski|bs|bos|bosnian|bosanski|sh|hbs)$/;
function langOf(...vals) {
  for (const v of vals) {
    if (!v) continue;
    const w = String(v).toLowerCase().split(/[\s._\-\[\]()\/,]+/);
    if (w.some(x => LANG_GB.test(x))) return 'gb';
    if (w.some(x => LANG_HR.test(x))) return 'hr';
  }
  return '?';
}
const subLang = name => langOf(name.slice(name.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''));

/* ---------- probe output (ffprobe / MediaInfo JSON) ---------- */
const qFromDims = (w, h) => (w >= 3400 || h >= 2000) ? '4K' : (w >= 1800 || h >= 1000) ? '1080p' : (w >= 1200 || h >= 700) ? '720p' : 'SD';
const uniq = a => [...new Set(a)];

function ffAudio(a) {
  const c = (a.codec_name || '').toLowerCase(), p = a.profile || '';
  let n;
  if (c === 'dts') n = /dts:x/i.test(p) ? 'DTS:X' : /\bma\b/i.test(p) ? 'DTS-HD MA' : /hra|high/i.test(p) ? 'DTS-HD' : 'DTS';
  else if (c.startsWith('pcm')) n = 'PCM';
  else n = { ac3: 'AC3', eac3: 'EAC3', truehd: 'TrueHD', aac: 'AAC', flac: 'FLAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis' }[c] || (c ? c.toUpperCase() : null);
  if (!n) return [];
  return /atmos/i.test(p) ? [n, 'Atmos'] : [n];
}
function miAudio(t) {
  const s = [t.Format, t.Format_Commercial_IfAny, t.Format_AdditionalFeatures, t.Format_Profile].filter(Boolean).join(' ');
  let n;
  if (/dts/i.test(s)) n = /xll[ -]?x|dts:x/i.test(s) ? 'DTS:X' : /xll|master|\bMA\b/i.test(s) ? 'DTS-HD MA' : /xbr|high res|\bHRA\b/i.test(s) ? 'DTS-HD' : 'DTS';
  else if (/mlp fba|truehd/i.test(s)) n = 'TrueHD';
  else if (/e-?ac-?3|digital plus/i.test(s)) n = 'EAC3';
  else if (/\bac-?3\b|dolby digital/i.test(s)) n = 'AC3';
  else if (/\baac\b/i.test(s)) n = 'AAC';
  else if (/flac/i.test(s)) n = 'FLAC';
  else if (/opus/i.test(s)) n = 'Opus';
  else if (/mpeg audio/i.test(s)) n = 'MP3';
  else if (/pcm/i.test(s)) n = 'PCM';
  else n = t.Format || null;
  if (!n) return [];
  return /atmos|joc/i.test(s) ? [n, 'Atmos'] : [n];
}

function parseProbe(tool, text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const info = { quality: null, audio: [], subs: [], alang: [] };
  if (tool === 'mediainfo') {
    const tr = (j.media && j.media.track) || [];
    if (!tr.length) return null;
    const v = tr.find(t => t['@type'] === 'Video');
    if (v) info.quality = qFromDims(+v.Width || 0, +v.Height || 0);
    info.audio = uniq(tr.filter(t => t['@type'] === 'Audio').flatMap(miAudio)).slice(0, 3);
    info.subs = uniq(tr.filter(t => t['@type'] === 'Text').map(t => langOf(t.Language, t.Title)));
    info.alang = uniq(tr.filter(t => t['@type'] === 'Audio').map(t => langOf(t.Language, t.Title)).filter(l => l !== '?'));
  } else {
    const st = j.streams || [];
    if (!st.length) return null;
    const v = st.find(x => x.codec_type === 'video' && (x.width || x.height));
    if (v) info.quality = qFromDims(v.width || 0, v.height || 0);
    info.audio = uniq(st.filter(x => x.codec_type === 'audio').flatMap(ffAudio)).slice(0, 3);
    info.subs = uniq(st.filter(x => x.codec_type === 'subtitle').map(x => langOf(x.tags && x.tags.language, x.tags && x.tags.title)));
    info.alang = uniq(st.filter(x => x.codec_type === 'audio').map(x => langOf(x.tags && x.tags.language, x.tags && x.tags.title)).filter(l => l !== '?'));
  }
  return info;
}
function applyInfo(it, info) {
  if (!info || info.fail) return;
  if (info.quality) it.quality = info.quality;
  if (info.audio && info.audio.length) it.audio = info.audio;
  it.subs = uniq([...(it.fileSubs || []), ...(info.subs || [])]);
  it.alang = info.alang || [];
  it.probed = true;
}

/* ---------- build the library from a flat file list ---------- */
const dirOf = p => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
const skipped = p => p.split('/').slice(0, -1).some(seg => SKIP_SEG.test(seg));

// "The Office US" and "Office" are one show; so are "Intelligence" and "Intelligence US 2020"
function showKey(t) {
  const k = String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  while (k.length > 1 && (/^(19|20)\d{2}$/.test(k[k.length - 1]) || /^(us|uk|au|ca|nz)$/.test(k[k.length - 1]))) k.pop();
  if (k[0] === 'the' && k.length > 1) k.shift();
  return k.join(' ');
}
function buildLibrary(entries) {
  const subsOf = new Map(), vidsBy = new Map();
  const push = (m, k, v) => { const a = m.get(k); a ? a.push(v) : m.set(k, [v]); };
  for (const e of entries) {
    if (skipped(e.p)) continue;
    if (SUB.test(e.p)) {
      const segs = e.p.split('/');
      let owner = dirOf(e.p);
      for (let i = 0; i < segs.length - 1; i++) if (/^(subs?|subtitles?)$/i.test(segs[i])) { owner = segs.slice(0, i).join('/'); break; }
      push(subsOf, owner, e.p);
    } else if (VID.test(e.p) && !/(^|[ ._-])sample([ ._-]|\.)/i.test(baseOf(e.p))) push(vidsBy, dirOf(e.p), e);
  }
  const eps = [], loose = [];     // episodes (SxxExx etc.) and everything else
  for (const dir of [...vidsBy.keys()].sort()) {
    const vids = vidsBy.get(dir).sort((a, b) => a.p.localeCompare(b.p));
    const own = subsOf.get(dir) || [];
    const numbered = numberedEpisodes(vids), fs_ = numbered.size ? folderShow(dir) : null;
    for (const e of vids) {
      const file = baseOf(e.p), base = file.replace(/\.[^.]+$/, '');
      let subs = own;
      if (vids.length > 1) { const b = base.toLowerCase(); subs = own.filter(p => p.toLowerCase().includes(b)); }
      const ctx = base + ' ' + baseOf(dir);
      const fileSubs = uniq(subs.map(subLang));
      const info = { size: e.size, container: file.slice(file.lastIndexOf('.') + 1).toUpperCase(),
        quality: quality(ctx), audio: audio(ctx), subs: [...fileSubs], fileSubs };
      const probe = { rel: e.p, size: e.size, sig: `${e.p}|${e.size}|${e.mtime}` };
      const files = { vids: [e.p], subs: [...subs] };
      const rec = { e, dir, base, info, probe, files, ep: parseEp(base, dir) || (fs_ && numbered.has(e.p) ? fs_ : null) };
      (rec.ep ? eps : loose).push(rec);
    }
  }

  /* Group episodes into series. Same show title (ignoring "US"/"UK" and a trailing year) = same series, and everything under one
     show folder with Season sub-folders is one series even when the file names disagree. */
  const parent = new Map(), find = k => { while (parent.get(k) !== k) { parent.set(k, parent.get(parent.get(k))); k = parent.get(k); } return k; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
  const rootOwner = new Map();     // show folder (parent of Season folders) -> first key seen there
  for (const r of eps) {
    r.key = showKey(r.ep.title); if (!parent.has(r.key)) parent.set(r.key, r.key);
    const last = r.dir.split('/').pop();
    r.inSeason = !!r.dir && SEASON.test(last);
    r.root = r.inSeason ? dirOf(r.dir) : null;
    if (r.root) { if (rootOwner.has(r.root)) union(rootOwner.get(r.root), r.key); else rootOwner.set(r.root, r.key); }
  }
  const groups = new Map();
  for (const r of eps) { const g = find(r.key); let x = groups.get(g); if (!x) groups.set(g, x = { members: [], roots: new Set(), flat: new Set(), key: g }); x.members.push(r); if (r.root) x.roots.add(r.root); else x.flat.add(r.dir); }

  // Specials and other files without SxxExx that obviously belong to a series that lives in the same folder
  const SPECIAL = /special|season|episode|\bs\d{1,2}\b|\bova\b|webisode|christmas|holiday|behind the|making of|\bpart\b|\bpilot\b/i;
  const movies = [];
  for (const r of loose) {
    const last = r.dir.split('/').pop(), inSeason = !!r.dir && SEASON.test(last), d2 = inSeason ? dirOf(r.dir) : r.dir;
    const toks = showKey(parseTitle(r.base).title);
    let best = null;
    for (const g of groups.values()) {
      const starts = toks === g.key || toks.startsWith(g.key + ' ');
      const strong = g.roots.has(d2) && (inSeason || starts || SPECIAL.test(r.base));
      const flat = !inSeason && g.flat.has(r.dir) && starts && SPECIAL.test(r.base);
      if ((strong || flat) && (!best || g.key.length > best.key.length)) best = g;
    }
    if (best) best.members.push(r); else movies.push(r);
  }

  const shows = [];
  for (const g of groups.values()) {
    g.members.sort((a, b) => a.e.p.localeCompare(b.e.p));
    const names = {}; g.members.forEach(m => { if (m.ep) { const t = m.ep.title; names[t] = (names[t] || 0) + 1; } });
    const title = Object.keys(names).sort((a, b) => names[b] - names[a] || a.length - b.length)[0];
    const year = (g.members.find(m => m.ep && m.ep.year) || { ep: {} }).ep.year || null;
    const f = g.members[0];
    const it = { type: 'show', title, year, episodes: 1, ...f.info, id: md5('show|' + title.toLowerCase()), _probe: f.probe, _files: { vids: [f.e.p], subs: [...f.files.subs] } };
    for (const m of g.members.slice(1)) {
      it.episodes++; it.size += m.info.size;
      it._files.vids.push(m.e.p); it._files.subs.push(...m.files.subs);
      it.quality = it.quality || m.info.quality;
      if (!it.audio.length) it.audio = m.info.audio;
      it.fileSubs = uniq([...it.fileSubs, ...m.info.fileSubs]); it.subs = [...it.fileSubs];
    }
    shows.push(it);
  }
  const movieItems = movies.map(r => {
    let t = parseTitle(r.base);
    if (!t.year) { const t2 = parseTitle(baseOf(r.dir)); if (t2.year && t2.title.length > 1) t = t2; }
    return { type: 'movie', title: t.title, year: t.year, dir: baseOf(r.dir), ...r.info, id: md5('movie|' + r.e.p), _probe: r.probe, _files: r.files };
  });
  const items = [...movieItems, ...shows];
  markFolders(items);
  return items;
}

/* Where does a title live? If it has a folder of its own (nothing else of the library inside), the folder is the unit for
   rename / move / delete (`_dir`); otherwise only its own files are (`_dir` = null). */
function markFolders(items) {
  const owners = new Map();    // folder -> set of item ids with files at or below it
  const anc = p => { const a = []; const s = p.split('/'); for (let i = 1; i < s.length; i++) a.push(s.slice(0, i).join('/')); return a; };
  for (const it of items) for (const p of [...it._files.vids, ...it._files.subs]) for (const d of anc(p)) { let x = owners.get(d); if (!x) owners.set(d, x = new Set()); x.add(it.id); }
  for (const it of items) {
    const dirs = it._files.vids.map(p => { const s = p.split('/').slice(0, -1); if (s.length && SEASON.test(s[s.length - 1])) s.pop(); return s; });
    let common = dirs[0] || [];
    for (const d of dirs) { let i = 0; while (i < common.length && i < d.length && common[i] === d[i]) i++; common = common.slice(0, i); }
    const dir = common.join('/');
    const o = dir && owners.get(dir);
    it._dir = dir && o && o.size === 1 ? dir : null;
  }
}

module.exports = { VID, SUB, SKIP_SEG, VIDEO_EXT, SUB_EXT, listLocal, parseTitle, parseEp, parseProbe, applyInfo, buildLibrary, langOf, md5 };
