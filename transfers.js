'use strict';
/* Upload, download and the transfer queue. Files are written as <name>.nnespart and renamed when complete, so a stopped or
   dropped transfer never looks like a real video, and Resume continues from where it was. */
const fs = require('fs'), path = require('path');
const { visible, hiddenName, PART } = require('./fsops');
const BLOCK = 524288, COMMIT_EVERY = 64 * 1048576, MAX_DEPTH = 20;
const join = (d, n) => (d ? d + '/' + n : n);
const skipLocal = n => n.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(n) || n.endsWith(PART);
const stopped = () => { const e = new Error('Stopped'); e.cancelled = true; return e; };

// the PC side, with the same shape as the server side (see withFs in main.js). Paths are relative to `root`.
function pc(root) {
  const at = rel => path.join(root, ...String(rel).split('/').filter(Boolean));
  const entry = (name, st) => ({ name, type: st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other', size: st.size, mtime: Math.floor(st.mtimeMs / 1000) });
  return {
    stat: rel => fs.promises.lstat(at(rel)).then(st => entry(path.basename(at(rel)), st), e => { if (e.code === 'ENOENT') return null; throw e; }),
    list: async rel => Promise.all((await fs.promises.readdir(at(rel))).map(async n => entry(n, await fs.promises.lstat(path.join(at(rel), n))))),
    mkdir: rel => fs.promises.mkdir(at(rel)),
    rename: (a, b) => fs.promises.rename(at(a), at(b)),
    removeFile: rel => fs.promises.unlink(at(rel)),
    free: async () => { const x = await fs.promises.statfs(root); return x.bavail * x.bsize; },
    reader: async rel => handleIO(await fs.promises.open(at(rel), 'r')),
    writer: async rel => handleIO(await fs.promises.open(at(rel), fs.constants.O_RDWR | fs.constants.O_CREAT))
  };
}
function handleIO(h) {
  return {
    read: async (off, len) => { const b = Buffer.alloc(len); let got = 0; while (got < len) { const r = await h.read(b, got, len - got, off + got); if (!r.bytesRead) break; got += r.bytesRead; } return b.subarray(0, got); },
    write: async (off, data) => { let p = 0; while (p < data.length) p += (await h.write(data, p, data.length - p, off + p)).bytesWritten; },
    commit: () => h.sync(),
    close: () => h.close()
  };
}

// everything below the picked entries, parents before children; `from` is relative to src, `to` to the destination folder
async function plan(src, picks) {
  const out = [];
  const add = async (from, to, e, depth) => {
    if (depth > MAX_DEPTH) throw new Error('Folders are nested too deeply');
    if (e.type === 'dir') { out.push({ from, to, dir: true }); for (const c of await src.list(from)) if (!skipLocal(c.name)) await add(join(from, c.name), join(to, c.name), c, depth + 1); }
    else if (e.type === 'file') out.push({ from, to, size: e.size, mtime: e.mtime });
  };
  for (const p of picks) await add(p.from, p.to, p.e, 0);
  return out;
}
async function copyOne(src, dst, x, part, job, hooks) {
  const have = await dst.stat(part), key = x.size + ':' + x.mtime;
  let off = 0;
  if (have) {
    // continue only if the source is unchanged; step back past anything that may not have reached the disk
    if (job.sources[x.to] === key && have.size <= x.size) off = Math.floor(Math.max(0, have.size - COMMIT_EVERY) / BLOCK) * BLOCK;
    else await dst.removeFile(part);
  }
  job.sources[x.to] = key; hooks.save();
  const r = await src.reader(x.from);
  try {
    const w = await dst.writer(part, x.from);
    try {
      hooks.bytes(off, true);
      for (let since = 0; off < x.size;) {
        hooks.check();
        const b = await r.read(off, Math.min(BLOCK, x.size - off));
        if (!b.length) throw new Error('The file became shorter while it was being copied');
        await w.write(off, b); off += b.length; since += b.length; hooks.bytes(b.length);
        if (since >= COMMIT_EVERY) { await w.commit(); since = 0; }
      }
      await w.commit();
    } finally { if (w.close) await w.close(); }
  } finally { if (r.close) await r.close(); }
}
// src/dst as above; picks: [{from, to, e}]. Nothing is overwritten.
async function send(src, dst, picks, job, hooks) {
  job.sources = job.sources || {};
  if (!job.started) for (const p of picks) if (await dst.stat(p.to)) throw new Error('"' + p.to.split('/').pop() + '" already exists in the destination');
  const items = await plan(src, picks), total = items.reduce((a, x) => a + (x.size || 0), 0);
  let need = total;
  for (const x of items) if (!x.dir) { const t = job.started && await dst.stat(x.to); if (t && t.size === x.size) need -= x.size; else { const p = job.started && await dst.stat(x.to + PART); if (p) need -= Math.min(p.size, x.size); } }
  const free = await dst.free().catch(() => null);
  if (free != null && need > free) throw new Error('Not enough free space in the destination');
  job.started = true; hooks.total(total);
  for (const x of items) {
    hooks.check();
    if (x.dir) { const t = await dst.stat(x.to); if (!t) await dst.mkdir(x.to, x.from); else if (t.type !== 'dir') throw new Error('"' + x.to + '" is in the way'); continue; }
    hooks.file(x.to.split('/').pop());
    const t = await dst.stat(x.to);
    if (t) { if (t.size === x.size && job.sources[x.to]) { hooks.bytes(x.size, true); continue; } throw new Error('"' + x.to + '" already exists in the destination'); }
    await copyOne(src, dst, x, x.to + PART, job, hooks);
    await dst.rename(x.to + PART, x.to);
  }
}
// uploads: absolute paths on this PC. Single files must be videos or subtitles; a folder brings everything in it.
async function localPicks(paths, destDir) {
  if (!Array.isArray(paths) || !paths.length) throw new Error('Nothing to upload');
  const root = path.dirname(paths[0]), src = pc(root), picks = [];
  for (const p of paths) {
    if (path.dirname(p) !== root) throw new Error('Upload items from one folder at a time');
    const name = path.basename(p), e = await src.stat(name);
    if (!e || hiddenName(name) || !(e.type === 'dir' || visible(e))) throw new Error('"' + name + '" is not a folder, video or subtitle');
    picks.push({ from: name, to: join(destDir, name), e });
  }
  return { src, picks };
}

// One transfer at a time, in order. Jobs are kept on disk, so an unfinished one can be resumed after a restart.
function queue({ load, save, run, notify }) {
  const jobs = load().map(j => (j.status === 'running' || j.status === 'queued' ? { ...j, status: 'stopped' } : j));
  const busy = {}, lane = j => (j.type === 'torrent' ? 'net' : 'files');
  let last = 0;
  const view = () => jobs.map(j => ({ id: j.id, sid: j.sid, type: j.type, title: j.title, status: j.status, error: j.error, done: j.done || 0, total: j.total || 0, file: j.file, speed: j.speed || 0 }));
  const push = force => { const now = Date.now(); if (force || now - last > 300) { last = now; notify(view()); } };
  const persist = () => save(jobs.map(({ stop, ...j }) => j));
  async function next() {
    const job = jobs.find(j => j.status === 'queued' && !busy[lane(j)]);
    if (!job) return;
    busy[lane(job)] = true; job.status = 'running'; job.error = null; job.stop = false; job.done = 0; job.speed = 0; persist(); push(true);
    const marks = [];
    const hooks = {
      save: persist,
      total: n => { job.total = n; push(); },
      file: n => { job.file = n; push(); },
      // `old` bytes were already there, so they count for progress but not for speed
      bytes: (n, old) => {
        job.done += n; const now = Date.now();
        if (old) marks.length = 0; else { marks.push([now, job.done]); while (marks.length > 2 && now - marks[0][0] > 5000) marks.shift(); }
        job.speed = marks.length > 1 && now > marks[0][0] ? (job.done - marks[0][1]) * 1000 / (now - marks[0][0]) : 0;
        push();
      },
      check: () => { if (job.stop) throw stopped(); },
      cancelled: () => job.stop,
      // a job with several stages starts its progress again for each
      stage: (n, total) => { job.file = n; job.done = 0; job.total = total; job.speed = 0; marks.length = 0; push(true); },
      at: (done, total) => { if (total) job.total = total; hooks.bytes(done - job.done); }
    };
    setImmediate(next);      // the other lane may be free
    try { const r = await run(job, hooks); job.status = r && r.cancelled ? 'stopped' : 'done'; }
    catch (e) { job.status = e.cancelled ? 'stopped' : 'error'; job.error = e.cancelled ? null : e.message; }
    job.speed = 0; job.file = null; busy[lane(job)] = false; persist(); push(true);
    next();
  }
  const get = id => { const j = jobs.find(x => x.id === id); if (!j) throw new Error('That transfer is no longer listed'); return j; };
  return {
    add: job => { jobs.push({ ...job, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), status: 'queued' }); persist(); push(true); const id = jobs[jobs.length - 1].id; next(); return id; },
    stop: id => { const j = get(id); if (j.status === 'running') j.stop = true; else if (j.status === 'queued') j.status = 'stopped'; persist(); push(true); },
    resume: id => { const j = get(id); if (j.status === 'stopped' || j.status === 'error') { j.status = 'queued'; j.error = null; persist(); push(true); next(); } },
    remove: id => { const j = get(id); if (j.status === 'running') throw new Error('Stop it first'); jobs.splice(jobs.indexOf(j), 1); persist(); push(true); return j; },
    clear: () => { for (let i = jobs.length - 1; i >= 0; i--) if (jobs[i].status === 'done') jobs.splice(i, 1); persist(); push(true); },
    view, running: () => jobs.some(j => j.status === 'running'),
    pending: sid => jobs.filter(j => j.sid === sid && (j.status === 'running' || j.status === 'queued'))
  };
}
module.exports = { pc, send, localPicks, queue, plan };
