'use strict';
/* File Manager logic. It works on an abstract file system `f` (NFS or a Windows path, see withFs in main.js), all paths relative
   to the library root. Only folders, videos and subtitles are shown and can be picked. Anything else inside a folder is "hidden":
   it travels with its folder when that folder is moved, copied or deleted, and is never acted on by itself. */
const { VID, SUB, SKIP_SEG } = require('./scanner');
const PART = '.nnespart', MAX_DEPTH = 20;
const join = (d, n) => (d ? d + '/' + n : n);
const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
const extOf = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; };
const stem = n => n.slice(0, n.length - extOf(n).length);
const inside = (p, folder) => p === folder || p.startsWith(folder + '/');

const hiddenName = n => n.startsWith('.') || SKIP_SEG.test(n) || n.endsWith(PART);
const visible = e => !hiddenName(e.name) && (e.type === 'dir' || (e.type === 'file' && (VID.test(e.name) || SUB.test(e.name))));
const okName = n => {
  const v = String(n || '').trim();
  if (!v || v.length > 200 || v === '.' || v === '..' || /[\/\\:*?"<>|\0-\x1f]/.test(v) || v.endsWith('.')) throw new Error('Name cannot be empty, end with a dot, or contain  / \\ : * ? " < > |');
  if (hiddenName(v)) throw new Error('That name would be hidden from the File Manager, so it is not allowed');
  return v;
};

async function list(f, dir) {
  const all = await f.list(dir), shown = all.filter(visible);
  shown.sort((a, b) => (a.type === 'dir' ? 0 : 1) - (b.type === 'dir' ? 0 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { dir, entries: shown.map(e => ({ name: e.name, dir: e.type === 'dir', video: e.type === 'file' && VID.test(e.name), size: e.type === 'dir' ? null : e.size, mtime: e.mtime })), hidden: all.filter(e => e.name !== TRASH && e.name !== '.nnes-log').length - shown.length };
}
// the entry behind a picked path: it must be something the File Manager shows
async function picked(f, p) {
  if (!p) throw new Error('The library root itself cannot be changed');
  if (p.split('/').some(hiddenName)) throw new Error('"' + baseOf(p) + '" is not managed by NNES');
  const e = await f.stat(p);
  if (!e) throw new Error('"' + baseOf(p) + '" no longer exists. Press Refresh.');
  if (!visible(e)) throw new Error('"' + baseOf(p) + '" is not a folder, video or subtitle');
  return e;
}
// subtitles next to a video that carry its name: "Film.srt", "Film.hr.srt", "Film_en.srt"
async function companions(f, video) {
  const dir = dirOf(video), s = stem(baseOf(video)).toLowerCase();
  const all = await f.list(dir), videos = all.filter(e => e.type === 'file' && VID.test(e.name)).map(e => stem(e.name).toLowerCase());
  const owns = (n, v) => n === v || (n.startsWith(v) && /^[._ \-\[(]/.test(n.slice(v.length)));
  return all.filter(e => e.type === 'file' && SUB.test(e.name) && !hiddenName(e.name)).filter(e => {
    const n = stem(e.name).toLowerCase();
    return owns(n, s) && !videos.some(v => v.length > s.length && owns(n, v));       // "Film.Part2.srt" belongs to Film.Part2, not Film
  }).map(e => join(dir, e.name));
}
// the picked entries (nothing inside another picked folder), plus their subtitles if asked
async function selection(f, paths, withSubs) {
  if (!Array.isArray(paths) || !paths.length) throw new Error('Nothing is selected');
  const uniq = [...new Set(paths.map(String))], top = uniq.filter(p => !uniq.some(o => o !== p && inside(p, o)));
  const out = new Map(), extra = [];
  for (const p of top) out.set(p, await picked(f, p));
  if (withSubs) for (const [p, e] of [...out]) if (e.type === 'file' && VID.test(e.name)) for (const c of await companions(f, p)) if (!out.has(c)) { out.set(c, await f.stat(c)); extra.push(c); }
  return { map: out, extra };
}
async function walk(f, p, e, t, depth = 0) {
  if (depth > MAX_DEPTH) throw new Error('Folders are nested too deeply');
  if (e.type === 'link') { t.links++; return; }
  if (e.type !== 'dir') {
    t.bytes += e.size || 0;
    if (!visible(e)) { t.hidden++; if (t.hiddenNames.length < 8) t.hiddenNames.push(e.name); }
    else if (VID.test(e.name)) t.videos++; else t.subs++;
    return;
  }
  t.folders++;
  for (const c of await f.list(p)) await walk(f, join(p, c.name), c, t, depth + 1);
}
async function inspect(f, paths, withSubs) {
  const sel = await selection(f, paths, withSubs), t = { videos: 0, subs: 0, folders: 0, hidden: 0, hiddenNames: [], links: 0, bytes: 0 };
  for (const [p, e] of sel.map) await walk(f, p, e, t);
  return { ...t, paths: [...sel.map.keys()], companions: sel.extra };
}

async function mkdir(f, dir, name) {
  const n = okName(name), to = join(dir, n);
  if (await f.exists(to)) throw new Error('"' + n + '" already exists here');
  await f.mkdir(to, dir);
  return to;
}
// a rename that only changes letter case: Windows shares call that "already exists"
const taken = async (f, from, to) => !(f.caseInsensitive && from.toLowerCase() === to.toLowerCase()) && f.exists(to);
async function rename(f, path, name, withSubs) {
  const e = await picked(f, path), old = baseOf(path), dir = dirOf(path);
  let n = okName(name);
  if (e.type !== 'dir') {
    const ext = extOf(old);
    if (!n.toLowerCase().endsWith(ext.toLowerCase())) n += ext;       // the extension stays, or the file would disappear from view
  }
  if (n === old) throw new Error('That is already the name');
  const moves = [[path, join(dir, n)]];
  if (withSubs && e.type === 'file' && VID.test(old)) {
    const os = stem(old), ns = stem(n);
    for (const c of await companions(f, path)) moves.push([c, join(dir, ns + baseOf(c).slice(os.length))]);
  }
  for (const [a, b] of moves) if (await taken(f, a, b)) throw new Error('"' + baseOf(b) + '" already exists');
  for (const [a, b] of moves) await f.rename(a, b);
  return moves;
}

const copyName = async (f, dir, name, isDir) => {
  const ext = isDir ? '' : extOf(name), s = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 100; i++) { const n = `${s} (copy${i > 1 ? ' ' + i : ''})${ext}`; if (!(await f.exists(join(dir, n)))) return n; }
  throw new Error('Too many copies of "' + name + '" already');
};
async function copyTree(f, from, to, e, job, depth = 0) {
  if (depth > MAX_DEPTH) throw new Error('Folders are nested too deeply');
  job.check();
  if (e.type === 'link') { job.links++; return; }
  if (e.type !== 'dir') { job.file = baseOf(from); job.tick(0); await f.copyFile(from, to, n => job.tick(n), job.check); return; }
  await f.mkdir(to, from);
  for (const c of await f.list(from)) await copyTree(f, join(from, c.name), join(to, c.name), c, job, depth + 1);
}
// op: 'move' | 'copy'. Nothing is ever overwritten; every destination is checked before the first change.
async function transfer(f, op, paths, dest, withSubs, hooks = {}) {
  dest = String(dest || '');
  if (dest) { const d = await f.stat(dest); if (!d || d.type !== 'dir' || dest.split('/').some(hiddenName)) throw new Error('Destination folder does not exist'); }
  const sel = await selection(f, paths, withSubs), plan = [];
  for (const [p, e] of sel.map) {
    if (e.type === 'dir' && inside(dest, p)) throw new Error('A folder cannot be put into itself');
    let name = baseOf(p);
    if (dirOf(p) === dest) {
      if (op === 'move') throw new Error('"' + name + '" is already in that folder');
      name = await copyName(f, dest, name, e.type === 'dir');
    } else if (await f.exists(join(dest, name))) throw new Error('"' + name + '" already exists in the destination');
    plan.push({ from: p, to: join(dest, name), e });
  }
  if (new Set(plan.map(x => x.to.toLowerCase())).size !== plan.length) throw new Error('Some selected files share a name, so they cannot go into one folder together');
  const done = [];
  if (op === 'move') {
    for (const x of plan) {
      try { await f.rename(x.from, x.to); }
      catch (err) { if (err.nfs === 18 || err.code === 'EXDEV') throw new Error('The destination is on a different disk of the server. Use Copy, then delete the original.'); throw err; }
      done.push([x.from, x.to]);
    }
    return { done, links: 0, cancelled: false };
  }
  const info = await inspect(f, [...sel.map.keys()], false);
  const free = await f.free().catch(() => null);
  if (free != null && info.bytes > free) throw new Error('Not enough free space on the server for this copy');
  let got = 0, last = 0;
  const job = {
    file: '', links: 0,
    tick: n => { got += n; const now = Date.now(); if (!n || now - last > 250 || got >= info.bytes) { last = now; hooks.progress && hooks.progress({ done: got, total: info.bytes, file: job.file }); } },
    check: () => { if (hooks.cancelled && hooks.cancelled()) { const c = new Error('Copy stopped'); c.cancelled = true; throw c; } }
  };
  for (const x of plan) {
    const tmp = x.to + PART;          // a half-made copy never looks like a real video
    try {
      if (await f.exists(tmp)) await remove1(f, tmp);
      await copyTree(f, x.from, tmp, x.e, job);
      if (await f.exists(x.to)) throw new Error('"' + baseOf(x.to) + '" appeared in the destination while copying');
      await f.rename(tmp, x.to);
      done.push([x.from, x.to]);
    } catch (err) {
      try { if (await f.exists(tmp)) await remove1(f, tmp); } catch { /* leave it: it is hidden from the list */ }
      if (err.cancelled) return { done, links: job.links, cancelled: true };
      throw err;
    }
  }
  return { done, links: job.links, cancelled: false };
}
async function remove1(f, p) {
  const e = await f.stat(p);
  if (!e) return;
  if (e.type === 'dir') await f.removeTree(p); else await f.removeFile(p);
}
async function remove(f, paths) {
  const sel = await selection(f, paths, false), done = [];
  for (const p of sel.map.keys()) { await remove1(f, p); done.push(p); }
  return done;
}
/* ---- Recycle bin: a hidden folder at the library root, so it is shared by every PC that manages this server.
   .nnes-trash/<id>/info.json says where things came from; each item sits in .nnes-trash/<id>/<n>/<name>. Moving there is a rename, so it is instant. */
const TRASH = '.nnes-trash';
const binPath = (id, n, name) => (n == null ? `${TRASH}/${id}` : `${TRASH}/${id}/${n}/${name}`);
const binId = id => { if (!/^[a-z0-9]+-[a-f0-9]+$/.test(String(id))) throw new Error('Unknown Recycle bin entry'); return String(id); };
async function trash(f, paths, by) {
  const sel = await selection(f, paths, false), items = [];
  for (const [p, e] of sel.map) {
    const t = { videos: 0, subs: 0, folders: 0, hidden: 0, hiddenNames: [], links: 0, bytes: 0 };
    await walk(f, p, e, t);
    items.push({ from: p, name: baseOf(p), dir: e.type === 'dir', bytes: t.bytes, files: t.videos + t.subs + t.hidden });
  }
  const id = Date.now().toString(36) + '-' + require('crypto').randomBytes(4).toString('hex');
  if (!(await f.exists(TRASH))) await f.mkdir(TRASH, '');
  await f.mkdir(binPath(id), '');
  await f.writeFile(`${binPath(id)}/info.json`, Buffer.from(JSON.stringify({ when: Date.now(), by: String(by || ''), items })));    // written first: nothing moves without a note of where it was
  const done = [];
  try {
    for (const [n, x] of items.entries()) {
      await f.mkdir(`${binPath(id)}/${n}`, '');
      await f.rename(x.from, binPath(id, n, x.name));
      done.push(x.from);
    }
  } catch (err) {
    if (!done.length) await f.removeTree(binPath(id)).catch(() => {});
    const why = err.nfs === 18 || err.code === 'EXDEV' ? 'it is on a different disk of the server than the Recycle bin. Use "Delete permanently" for it.' : err.message;
    throw new Error(`${done.length ? done.length + ' item(s) were moved to the Recycle bin, then one failed: ' : 'Could not move to the Recycle bin: '}${why}`);
  }
  done.binId = id;
  return done;
}
// entries, newest first, with only the items still in the bin
async function binList(f) {
  if (!(await f.exists(TRASH))) return [];
  const out = [];
  for (const e of await f.list(TRASH)) {
    if (e.type !== 'dir' || !/^[a-z0-9]+-[a-f0-9]+$/.test(e.name)) continue;
    let info; try { info = JSON.parse((await f.readFile(`${binPath(e.name)}/info.json`)).toString('utf8')); } catch { continue; }
    for (const [n, x] of (info.items || []).entries()) if (await f.exists(binPath(e.name, n, x.name))) out.push({ id: e.name, n, when: info.when, by: info.by, from: x.from, name: x.name, dir: x.dir, bytes: x.bytes, files: x.files });
  }
  return out.sort((a, b) => b.when - a.when);
}
async function binItem(f, id, n) {
  const x = (await binList(f)).find(i => i.id === binId(id) && i.n === n);
  if (!x) throw new Error('That item is no longer in the Recycle bin');
  if (x.from.split('/').some(s => s === '..' || s === '.' || !s || /[\\\0]/.test(s) || hiddenName(s)) || x.name !== baseOf(x.from)) throw new Error('The note about this item is damaged');
  return x;
}
const tidy = async (f, id) => { if (!(await binList(f)).some(i => i.id === id)) await f.removeTree(binPath(id)); };
async function restore(f, id, n) {
  const x = await binItem(f, id, n);
  if (await f.exists(x.from)) throw new Error('"' + x.from + '" already exists, so nothing was restored. Rename or move that one first.');
  let at = '';
  for (const part of dirOf(x.from).split('/').filter(Boolean)) { at = join(at, part); if (!(await f.exists(at))) await f.mkdir(at, dirOf(at)); }
  await f.rename(binPath(x.id, x.n, x.name), x.from);
  await tidy(f, x.id);
  return x.from;
}
// forever: one item, or everything when id is empty
async function purge(f, id, n) {
  if (!id) { if (await f.exists(TRASH)) await f.removeTree(TRASH); return; }
  const x = await binItem(f, id, n);
  await f.removeTree(`${binPath(x.id)}/${x.n}`);
  await tidy(f, x.id);
}

module.exports = { hiddenName, picked, trash, binList, restore, purge, TRASH, list, inspect, mkdir, rename, transfer, remove, companions, visible, okName, PART };
