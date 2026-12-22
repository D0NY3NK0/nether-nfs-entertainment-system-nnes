'use strict';
/* Batch rename to "Title (Year)" and tidy up. Both only make plans here; the steps are carried out by journal.run. */
const fsops = require('./fsops');
const sc = require('./scanner');
const join = (d, n) => (d ? d + '/' + n : n);
const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
const extOf = n => { const i = n.lastIndexOf('.'); return i > 0 ? n.slice(i) : ''; };
const stem = n => n.slice(0, n.length - extOf(n).length);
const under = (p, d) => !d || p === d || p.startsWith(d + '/');

const clean = s => String(s).replace(/\s*:\s*/g, ' - ').replace(/[\/\\*?"<>|\0-\x1f]/g, ' ').replace(/\s+/g, ' ').replace(/[ .]+$/, '').trim();
function nameFor(it, meta, template) {
  const title = meta && meta.found && meta.title ? meta.title : it.title, year = (meta && meta.found && parseInt(meta.year, 10)) || it.year;
  if (!title || !year) return null;
  return clean(String(template || '{title} ({year})').replace(/\{title\}/g, title).replace(/\{year\}/g, year).replace(/\{quality\}/g, it.quality || '').replace(/\[\s*\]|\(\s*\)/g, ''));
}
// movies (one video each) below `dir`
function renameRows(items, metaOf, dir, template) {
  const rows = [], skipped = [];
  for (const it of items) {
    const vids = it._files.vids;
    if (it.type !== 'movie' || !vids.length || !under(vids[0], dir)) continue;
    if (vids.length > 1) { skipped.push({ old: it.title, why: 'several video files' }); continue; }
    const meta = metaOf(it), name = nameFor(it, meta, template);
    if (!name) { skipped.push({ old: baseOf(vids[0]), why: 'year unknown' }); continue; }
    const folder = it._dir || null;
    if (stem(baseOf(vids[0])) === name && (!folder || baseOf(folder) === name)) continue;
    rows.push({ id: it.id, old: folder ? baseOf(folder) : baseOf(vids[0]), name, folder: !!folder, matched: !!(meta && meta.found) });
  }
  rows.sort((a, b) => a.old.localeCompare(b.old, undefined, { numeric: true }));
  return { rows, skipped };
}
async function renameSteps(f, it, wanted) {
  const name = fsops.okName(wanted), video = it._files.vids[0], old = stem(baseOf(video)), at = dirOf(video), steps = [];
  if (old !== name) {
    const nv = name + extOf(video);
    steps.push(['move', video, join(at, nv)]);
    for (const s of await fsops.companions(f, video)) steps.push(['move', s, join(at, name + baseOf(s).slice(old.length))]);
  }
  if (it._dir && baseOf(it._dir) !== name) steps.push(['move', it._dir, join(dirOf(it._dir), name)]);
  return steps;
}

/* loose: videos lying directly in `dir` -> one folder each. empty: folders with nothing in them.
   leftover: folders without any video (posters, .nfo, subtitles): offered for the Recycle bin. */
async function tidyPlan(f, dir, items, metaOf) {
  const here = await f.list(dir), loose = [], emptyDirs = [], leftover = [];
  if (!items.some(i => i._dir === dir && dir)) {
    for (const e of here) {
      if (e.type !== 'file' || !sc.VID.test(e.name) || fsops.hiddenName(e.name) || sc.parseEp(e.name)) continue;
      const path = join(dir, e.name), it = items.find(i => i.type === 'movie' && i._files.vids.includes(path));
      const folder = (it && nameFor(it, metaOf(it), '{title} ({year})')) || clean(stem(e.name));
      loose.push({ path, name: e.name, folder, files: [path, ...await fsops.companions(f, path)] });
    }
  }
  const walk = async (p, depth) => {
    if (depth > 20) throw new Error('Folders are nested too deeply');
    const r = { videos: 0, files: [], subdirs: [] };
    for (const e of await f.list(p)) {
      if (e.type === 'dir') { const c = await walk(join(p, e.name), depth + 1); r.videos += c.videos; r.files.push(...c.files); r.subdirs.push(join(p, e.name), ...c.subdirs); }
      else { if (e.type !== 'file' || sc.VID.test(e.name)) r.videos++; r.files.push(e.name); }      // a link counts as content to keep
    }
    return r;
  };
  const scan = async (p, depth) => {
    for (const e of await f.list(p)) {
      if (e.type !== 'dir' || fsops.hiddenName(e.name)) continue;
      const path = join(p, e.name), r = await walk(path, depth);
      if (!r.files.length) emptyDirs.push({ path, inner: r.subdirs });
      else if (!r.videos) leftover.push({ path, files: r.files.slice(0, 6), count: r.files.length });
      else await scan(path, depth + 1);
    }
  };
  await scan(dir, 0);
  return { loose, empty: emptyDirs, leftover };
}
const looseSteps = (dir, l) => [['mkdir', join(dir, fsops.okName(l.folder)), dir], ...l.files.map(p => ['move', p, join(join(dir, l.folder), baseOf(p))])];
// deepest first
const emptySteps = e => [...e.inner.slice().sort((a, b) => b.split('/').length - a.split('/').length), e.path].map(p => ['rmdir', p]);
module.exports = { nameFor, renameRows, renameSteps, tidyPlan, looseSteps, emptySteps, clean };
