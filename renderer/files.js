/* File Manager tab (admins). Uses the helpers of app.js at run time. Only folders, videos and subtitles are listed. */
const FM = { sid: null, dir: '', data: null, sel: new Set(), anchor: null, queue: [], seen: new Set(), busy: false, loading: false };
const fmJoin = (d, n) => (d ? d + '/' + n : n);
const fmPath = n => fmJoin(FM.dir, n);
const fmPicked = () => [...FM.sel].map(fmPath);
const fmIsVideo = n => !!(FM.data && FM.data.entries.find(e => e.name === n && e.video));

async function fmLoad(dir) {
  const sid = S.sid; FM.loading = true; FM.sel.clear(); FM.anchor = null; fmDraw();
  try {
    const d = await api.files.list(sid, dir); if (sid !== S.sid) return;
    FM.dir = d.dir; FM.data = d; FM.error = null;
  } catch (e) {
    if (dir) return fmLoad(dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '');      // the folder is gone: go up
    FM.data = null; FM.error = e.message;
  } finally { FM.loading = false; }
  fmDraw();
}
function filesView() {
  const v = $('#view');
  if (!S.servers.length) { v.innerHTML = '<div class="panel empty"><b>No server yet</b>Open Settings and add your NFS server.</div>'; return; }
  v.innerHTML = '<section class="panel fm" id="fm"></section><section class="panel fmq" id="fmq" hidden></section>';
  const el = $('#fm');
  el.onclick = fmClick;
  $('#fmq').onclick = e => { const b = e.target.closest('[data-job]'); if (b) api.files.job(b.dataset.job, b.dataset.id).then(fmQueue, err => toast(err.message, true)); };
  // drop files from Windows Explorer anywhere on the list to upload them into the open folder
  el.ondragover = e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); el.classList.add('drop'); } };
  el.ondragleave = e => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop'); };
  el.ondrop = e => { e.preventDefault(); el.classList.remove('drop'); fmUpload([...e.dataTransfer.files].map(x => api.files.pathOf(x))); };
  if (FM.sid !== S.sid) { FM.sid = S.sid; FM.dir = ''; FM.data = null; }
  api.files.queue().then(fmQueue, () => {});
  api.files.tools().then(t => { FM.torrents = t.torrents; fmDraw(); }, () => {});
  fmLoad(FM.dir);
}
function fmDraw() {
  const el = $('#fm'); if (!el) return;
  const d = FM.data, n = FM.sel.size, ro = S.perms && !S.perms.write, idle = !FM.busy && !FM.loading && !ro;
  const parts = FM.dir ? FM.dir.split('/') : [];
  const crumbs = ['<button data-cd="">Library root</button>', ...parts.map((p, i) => ` / <button data-cd="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)].join('');
  const b = (act, label, on, cls = '') => `<button class="btn sm ${cls}" data-fm="${act}" ${on ? '' : 'disabled'}>${label}</button>`;
  const rows = d ? d.entries.map(e => `<tr data-n="${esc(e.name)}"${e.dir ? ' data-d="1"' : ''} class="${FM.sel.has(e.name) ? 'on' : ''}">
      <td class="ck"><input type="checkbox" ${FM.sel.has(e.name) ? 'checked' : ''} aria-label="Select ${esc(e.name)}"></td>
      <td class="nm"><span class="fi ${e.dir ? 'd' : e.video ? 'v' : 's'}">${e.dir ? 'DIR' : e.video ? 'VID' : 'SUB'}</span>${e.dir ? `<button class="lnk" data-cd="${esc(fmPath(e.name))}">${esc(e.name)}</button>` : esc(e.name)}</td>
      <td class="sz">${e.dir ? '' : e.size < 2 ** 20 ? Math.ceil(e.size / 1024) + ' KB' : fmtSize(e.size)}</td>
      <td class="dt">${e.mtime ? new Date(e.mtime * 1000).toLocaleDateString() : ''}</td></tr>`).join('') : '';
  const sel = idle && n > 0, vid = idle && [...FM.sel].some(fmIsVideo), here = idle && !!d;
  el.innerHTML = `<div class="fmbar">${b('up', 'Up', !!FM.dir && !FM.loading)}${b('refresh', 'Refresh', !FM.loading)}<span class="gap"></span>
      ${b('mkdir', 'New folder', here)}${b('rename', 'Rename', idle && n === 1)}${b('copy', 'Copy to...', sel)}${b('move', 'Move to...', sel)}${b('delete', 'Delete', sel, 'danger')}</div>
    <div class="fmbar">${b('upfiles', 'Upload files', here)}${b('upfolder', 'Upload folder', here)}${b('download', 'Download', !FM.busy && !FM.loading && n > 0)}${FM.torrents ? b('torrent', 'Torrent', here) : ''}<span class="sep"></span>
      ${b('convert', 'Convert to EAC3', vid)}${b('translate', 'Translate subtitle', idle && n === 1 && /\.srt$/i.test([...FM.sel][0]))}${b('batch', 'Batch rename', here)}${b('tidy', 'Tidy up', here)}<span class="gap"></span>${b('log', 'Activity', idle)}${b('bin', 'Recycle bin', idle)}</div>
    <div class="crumbs">${crumbs}</div>
    ${ro ? '<p class="warn">This server is read-only for this PC, so files cannot be changed.</p>' : ''}
    ${FM.loading ? '<div class="empty">Reading the folder...</div>' : FM.error ? `<div class="empty"><b>Cannot read this server</b>${esc(FM.error)}</div>`
      : d && d.entries.length ? `<table class="fmt"><thead><tr><th class="ck"><input type="checkbox" data-all ${n && n === d.entries.length ? 'checked' : ''} aria-label="Select all"></th><th>Name</th><th>Size</th><th>Changed</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="empty">No folders, videos or subtitles here.</div>'}
    <p class="note">${n ? n + ' selected. ' : 'Tick items, or click a row; Shift-click selects a range. '}${d && d.hidden ? d.hidden + ' other file(s) in this folder are not shown; they stay with their folder.' : ''}</p>`;
}
function fmClick(e) {
  const cd = e.target.closest('[data-cd]'); if (cd) return fmLoad(cd.dataset.cd);
  const act = e.target.closest('[data-fm]');
  if (act) return ({ up: () => fmLoad(FM.dir.includes('/') ? FM.dir.slice(0, FM.dir.lastIndexOf('/')) : ''), refresh: () => fmLoad(FM.dir), mkdir: fmMkdir, rename: fmRename, copy: () => fmPick('copy'), move: () => fmPick('move'), delete: fmDelete, bin: fmBin, log: fmLog, batch: fmBatch, tidy: fmTidy, convert: fmConvert, translate: fmTranslate, torrent: fmTorrent, upfiles: () => api.files.pick('files').then(fmUpload), upfolder: () => api.files.pick('folder').then(fmUpload), download: fmDownload })[act.dataset.fm]();
  if (e.target.closest('[data-all]')) { FM.sel = new Set(e.target.checked ? FM.data.entries.map(x => x.name) : []); return fmDraw(); }
  const tr = e.target.closest('tr[data-n]'); if (!tr) return;
  const names = FM.data.entries.map(x => x.name), name = tr.dataset.n;
  if (e.detail === 2 && tr.dataset.d && !e.target.matches('input')) return fmLoad(fmPath(name));      // double-click opens a folder
  if (e.shiftKey && FM.anchor != null && names.includes(FM.anchor)) {
    const [a, z] = [names.indexOf(FM.anchor), names.indexOf(name)].sort((x, y) => x - y);
    names.slice(a, z + 1).forEach(x => FM.sel.add(x));
  } else {
    // a tick box (or Ctrl) adds and removes; a plain click on a row selects just that row
    if (e.target.matches('input') || e.ctrlKey || e.metaKey) FM.sel.has(name) ? FM.sel.delete(name) : FM.sel.add(name);
    else if (e.detail === 1) FM.sel = new Set([name]);
    FM.anchor = name;
  }
  fmDraw();
}
// run one change, then show the folder again; the library is re-read when you go back to it
async function fmRun(fn, message) {
  FM.busy = true; fmDraw();
  try { const r = await fn(); const m = message(r); if (m) toast(m); }
  catch (err) { toast(err.message, true); }
  finally { FM.busy = false; S.stale = true; fmLoad(FM.dir); }
}
const fmSubsBox = (label) => `<label class="inl"><input type="checkbox" name="subs" checked> ${label}</label>`;
// Windows cannot show these in file names, so the server is not given them either
const BAD_CHARS = /[\/\\:*?"<>|]/g;
function nameProblem(v) {
  const t = v.trim(), bad = [...new Set(t.match(BAD_CHARS) || [])];
  if (bad.length) return `Windows does not allow ${bad.join(' ')} in a name.` + (bad.includes(':') ? ' Use " -" instead of the colon.' : '');
  if (t.endsWith('.')) return 'A name cannot end with a dot.';
  if (t.startsWith('.')) return 'A name that starts with a dot would be hidden.';
  return '';
}
// one name field: the dialog closes only when the server has made the change
function fmNameDialog(html, action, message) {
  const M = openModal(html);
  const form = M.dlg.querySelector('form'), inp = form.querySelector('[name=n]'), ok = form.querySelector('.primary'), warn = M.dlg.querySelector('.nameerr');
  const say = t => { warn.textContent = t; warn.hidden = !t; };
  inp.focus(); inp.select();
  inp.oninput = () => { const p = nameProblem(inp.value); say(p); ok.disabled = !!p; };
  inp.oninput();
  form.onsubmit = async e => {
    e.preventDefault();
    if (nameProblem(inp.value)) return;
    ok.disabled = true; FM.busy = true;
    try { const r = await action(inp.value, M); M.close(); toast(message(r)); FM.busy = false; S.stale = true; fmLoad(FM.dir); }
    catch (err) { FM.busy = false; ok.disabled = false; say(err.message); }
  };
}
const NAME_ERR = '<p class="warn nameerr" hidden></p>';
function fmMkdir() {
  fmNameDialog(`${head('New folder', false)}<form class="bar2"><label class="grow">Name<input name="n" required autocomplete="off"></label><button class="btn primary">Create</button><button type="button" class="btn" data-do="close">Cancel</button></form>${NAME_ERR}`,
    name => api.files.mkdir(S.sid, FM.dir, name), () => 'Folder created');
}
function fmRename() {
  const old = [...FM.sel][0], entry = FM.data.entries.find(x => x.name === old), dot = entry.dir ? -1 : old.lastIndexOf('.');
  fmNameDialog(`${head('Rename', false)}<form class="bar2"><label class="grow">New name${dot > 0 ? ` (the extension ${esc(old.slice(dot))} stays)` : ''}<input name="n" required autocomplete="off" value="${esc(dot > 0 ? old.slice(0, dot) : old)}"></label><button class="btn primary">Rename</button><button type="button" class="btn" data-do="close">Cancel</button></form>${NAME_ERR}
    ${entry.video ? fmSubsBox('Rename its subtitles the same way') : ''}`,
    (name, M) => { const box = M.dlg.querySelector('[name=subs]'); return api.files.rename(S.sid, fmPath(old), name, !!(box && box.checked)); },
    c => (c > 1 ? `Renamed, with ${c - 1} subtitle file(s)` : 'Renamed'));
}
function fmPick(op) {
  const paths = fmPicked(), names = [...FM.sel], M = openModal(), hasVideo = names.some(fmIsVideo);
  let withSubs = true;
  const verb = op === 'move' ? 'Move' : 'Copy';
  const show = async dir => {
    let r; try { r = await api.files.list(S.sid, dir); } catch (err) { toast(err.message, true); return M.close(); }
    const parts = r.dir ? r.dir.split('/') : [];
    const crumbs = ['<button data-to="">Library root</button>', ...parts.map((p, i) => ` / <button data-to="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)].join('');
    const dirs = r.entries.filter(e => e.dir && !paths.includes(fmJoin(r.dir, e.name)));
    M.set(`${head(verb + ' to...', false)}<p class="note">${names.length === 1 ? `<b>${esc(names[0])}</b>` : `<b>${names.length} items</b>`}: choose the destination folder. Nothing is ever overwritten.</p>
      <div class="crumbs">${crumbs}</div><div class="dirs">${dirs.map(e => `<button data-to="${esc(fmJoin(r.dir, e.name))}">${esc(e.name)}</button>`).join('') || '<p class="note">No sub-folders here.</p>'}</div>
      ${hasVideo ? fmSubsBox('Take their subtitles along') : ''}
      ${op === 'copy' ? '<p class="note">NFS cannot copy inside the server by itself: the files travel to this PC and back, so large videos take a while.</p>' : ''}
      <div class="acts"><button class="btn primary" data-go="${esc(r.dir)}">${verb} here (${esc(r.dir || 'library root')})</button><button class="btn" data-do="close">Cancel</button></div>`);
    const box = M.dlg.querySelector('[name=subs]'); if (box) { box.checked = withSubs; box.onchange = () => { withSubs = box.checked; }; }
  };
  M.dlg.addEventListener('click', e => {
    const to = e.target.closest('[data-to]'); if (to) return show(to.dataset.to);
    if (e.target.closest('[data-do]')) return M.close();
    const go_ = e.target.closest('[data-go]'); if (!go_) return;
    M.close();
    fmRun(() => api.files.transfer(S.sid, op, paths, go_.dataset.go, withSubs && hasVideo), r => (r.queued ? 'Added to the transfer queue' : `Moved ${r.count} item(s)`));
  });
  show(FM.dir);
}
function fmDelete() {
  const paths = fmPicked(), names = [...FM.sel], M = openModal(), hasVideo = names.some(fmIsVideo);
  let withSubs = true, forever = false, info = null;
  const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const first = async () => {
    M.set(`${head('Delete', false)}<p class="note">Counting what would be deleted...</p>`);
    try { info = await api.files.inspect(S.sid, paths, withSubs && hasVideo); } catch (err) { toast(err.message, true); return M.close(); }
    draw();
  };
  const draw = () => {
    const what = [count(info.videos, 'video'), count(info.subs, 'subtitle'), info.folders ? count(info.folders, 'folder') : ''].filter(Boolean).join(', ');
    M.set(`${head(forever ? 'Delete permanently?' : 'Move to Recycle bin?', false)}<div class="${forever ? 'warn' : 'note'}">${names.length === 1 ? `<b>${esc(names[0])}</b>` : `<b>${names.length} selected items</b>`}: ${what}, ${fmtSize(info.bytes)}.
      ${info.hidden ? `<br><b>${count(info.hidden, 'other file')}</b> not shown in the list ${forever ? 'will be deleted' : 'go'} too: ${esc(info.hiddenNames.join(', '))}${info.hidden > info.hiddenNames.length ? ' ...' : ''}` : ''}
      <br>${forever ? 'Deleted files cannot be restored.' : 'You can restore them later. They keep using space until the Recycle bin is emptied.'}</div>
      ${hasVideo ? fmSubsBox('Include their subtitles') : ''}
      <label class="inl"><input type="checkbox" name="forever" ${forever ? 'checked' : ''}> Delete permanently, without the Recycle bin</label>
      <div class="acts"><button class="btn" data-do="close">Cancel</button><button class="btn danger" data-do="next">${forever ? 'Continue' : 'Move to Recycle bin'}</button></div>`);
    const box = M.dlg.querySelector('[name=subs]'); if (box) { box.checked = withSubs; box.onchange = () => { withSubs = box.checked; first(); }; }
    const f = M.dlg.querySelector('[name=forever]'); f.onchange = () => { forever = f.checked; draw(); };
  };
  const go_ = () => { M.close(); fmRun(() => api.files.remove(S.sid, info.ticket, forever), c => (forever ? `Deleted ${c} item(s)` : `${c} item(s) moved to the Recycle bin`)); };
  M.dlg.addEventListener('click', e => {
    const d = e.target.closest('[data-do]'); if (!d) return;
    if (d.dataset.do === 'close') return M.close();
    if (d.dataset.do === 'next' && forever) return M.set(`${head('Last chance', false)}<div class="warn"><b>This cannot be undone.</b> ${fmtSize(info.bytes)} in ${count(info.videos + info.subs + info.hidden, 'file')} will be gone for good.</div>
      <div class="acts"><button class="btn" data-do="close">Cancel</button><button class="btn danger" data-do="go">Delete forever</button></div>`);
    go_();
  });
  first();
}
function fmBin() {
  const M = openModal();
  const show = async () => {
    M.set(`${head('Recycle bin', false)}<p class="note">Reading...</p>`);
    let list; try { list = await api.files.bin(S.sid); } catch (err) { toast(err.message, true); return M.close(); }
    const total = list.reduce((a, x) => a + (x.bytes || 0), 0);
    M.set(`${head('Recycle bin', false)}<p class="note">${list.length ? `${list.length} item(s), ${fmtSize(total)} still in use on the server.` : 'The Recycle bin is empty.'}</p>
      <div class="bin">${list.map(x => `<div class="cand"><div class="grow"><b>${x.dir ? '<span class="fi d">DIR</span>' : ''}${esc(x.name)}</b><small>${esc(x.from)} &middot; ${fmtSize(x.bytes)} &middot; ${new Date(x.when).toLocaleString()}${x.by ? ' by ' + esc(x.by) : ''}</small></div>
        <button class="btn sm" data-restore="${esc(x.id)}" data-n="${x.n}">Restore</button><button class="btn sm danger" data-purge="${esc(x.id)}" data-n="${x.n}">Delete forever</button></div>`).join('')}</div>
      <div class="acts">${list.length ? '<button class="btn danger" data-do="empty">Empty Recycle bin</button>' : ''}<button class="btn" data-do="close">Close</button></div>`);
  };
  const run = async (fn, msg) => {
    M.set(`${head('Recycle bin', false)}<p class="note">Working...</p>`);
    try { await fn(); toast(msg); S.stale = true; } catch (err) { toast(err.message, true); }
    await show(); fmLoad(FM.dir);
  };
  // the second click on the same button confirms
  let armed = null;
  M.dlg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.do === 'close') return M.close();
    if (b.dataset.restore) return run(() => api.files.restore(S.sid, b.dataset.restore, +b.dataset.n), 'Restored');
    if (!b.dataset.purge && b.dataset.do !== 'empty') return;
    if (armed !== b) { if (armed && armed.isConnected) armed.textContent = armed.dataset.label; armed = b; b.dataset.label = b.textContent; b.textContent = 'Click again to confirm'; return; }
    armed = null;
    if (b.dataset.purge) return run(() => api.files.purge(S.sid, b.dataset.purge, +b.dataset.n), 'Deleted forever');
    run(() => api.files.purge(S.sid, null), 'Recycle bin emptied');
  });
  show();
}
function fmUpload(paths) {
  paths = (paths || []).filter(Boolean);
  if (!paths.length || S.view !== 'files' || !FM.data) return;
  api.files.upload(S.sid, paths, FM.dir).then(() => toast('Added to the transfer queue'), err => toast(err.message, true));
}
function fmDownload() {
  const hasVideo = [...FM.sel].some(fmIsVideo);
  api.files.download(S.sid, fmPicked(), hasVideo).then(id => id && toast('Added to the transfer queue' + (hasVideo ? ', with subtitles' : '')), err => toast(err.message, true));
}
const fmTime = s => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min` : s >= 60 ? `${Math.ceil(s / 60)} min` : `${Math.ceil(s)} s`);
function fmQueue(list) {
  FM.queue = list || [];
  // a finished transfer changes the folder (and the library)
  let fresh = false;
  for (const j of FM.queue) if (j.status === 'done' && !FM.seen.has(j.id)) { FM.seen.add(j.id); if (j.type !== 'download') fresh = true; }
  if (fresh) { S.stale = true; if (S.view === 'files' && !FM.loading && !FM.sel.size) fmLoad(FM.dir); }
  const el = $('#fmq'); if (!el) return;
  el.hidden = !FM.queue.length;
  const btn = (act, id, label) => `<button class="btn sm" data-job="${act}" data-id="${esc(id)}">${label}</button>`;
  el.innerHTML = `<div class="fmbar"><b>Transfers</b><span class="gap"></span>${FM.queue.some(j => j.status === 'done') ? btn('clear', '', 'Clear finished') : ''}</div>` + FM.queue.map(j => {
    const pct = j.status === 'done' ? 100 : j.total ? Math.min(100, Math.floor(j.done * 100 / j.total)) : 0;
    const state = j.status === 'running' && j.file === 'Converting' ? `${pct}%` : j.status === 'running' && !j.total ? 'Looking for peers...' : j.status === 'running' ? `${pct}% of ${fmtSize(j.total)}${j.speed ? ` &middot; ${fmtSize(j.speed)}/s &middot; ${fmTime((j.total - j.done) / j.speed)} left` : ''}`
      : { queued: 'Waiting', done: 'Finished', stopped: 'Stopped', error: 'Failed: ' + esc(j.error || '') }[j.status];
    return `<div class="fmjob ${j.status}"><div class="grow"><b>${esc(j.title)}</b> <small>${state}${j.status === 'running' && j.file ? ' &middot; ' + esc(j.file) : ''}</small><div class="fmprog"><i style="width:${pct}%"></i></div></div>
      ${j.status === 'running' || j.status === 'queued' ? btn('stop', j.id, 'Stop') : j.status === 'done' ? '' : btn('resume', j.id, j.type === 'copy' ? 'Start again' : 'Resume')}${j.status === 'running' ? '' : btn('remove', j.id, 'Remove')}</div>`;
  }).join('');
}

function fmLog() {
  const M = openModal();
  const show = async () => {
    M.set(`${head('Activity', false)}<p class="note">Reading...</p>`);
    let list; try { list = await api.files.log(S.sid); } catch (err) { toast(err.message, true); return M.close(); }
    M.set(`${head('Activity', false)}<p class="note">${list.length ? 'What was done to the files on this server, newest first.' : 'Nothing has been recorded yet.'}</p>
      <div class="bin">${list.map(x => `<div class="cand"><div class="grow"><b>${esc(x.text)}</b><small>${new Date(x.when).toLocaleString()}${x.by ? ' by ' + esc(x.by) : ''}${x.undone ? ' &middot; undone' : ''}</small></div>
        ${x.canUndo ? `<button class="btn sm" data-undo="${esc(x.id)}">Undo</button>` : ''}</div>`).join('')}</div>
      <div class="acts"><button class="btn" data-do="close">Close</button></div>`);
  };
  M.dlg.addEventListener('click', async e => {
    if (e.target.closest('[data-do]')) return M.close();
    const b = e.target.closest('[data-undo]'); if (!b) return;
    b.disabled = true;
    try { await api.files.undo(S.sid, b.dataset.undo); toast('Undone'); S.stale = true; } catch (err) { toast(err.message, true); }
    await show(); fmLoad(FM.dir);
  });
  show();
}
// batch rename and tidy up work from a fresh library scan
async function fmScanned(M) {
  M.set(`${head('One moment', false)}<p class="note">Reading the library...</p>`);
  const r = await api.lib.scan(S.sid, false);
  if (r.cancelled) throw new Error('Scan stopped');
  S.items = r.items; S.perms = r.perms || null; S.stale = false;
}
function fmBatch() {
  const M = openModal(), dir = FM.dir;
  let template = '{title} ({year})', plan = null;
  const draw = () => {
    M.set(`${head('Batch rename', false)}<p class="note">Movies in <b>${esc(dir || 'the whole library')}</b>. Edit any name, untick what should stay. Video, its subtitles and its own folder are renamed together.</p>
      <label>Name pattern<select name="t">${['{title} ({year})', '{title} ({year}) [{quality}]', '{title}.{year}'].map(t => `<option ${t === template ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <div class="bin">${plan.rows.map((r, i) => `<div class="cand"><input type="checkbox" data-i="${i}" ${r.matched ? 'checked' : ''}><div class="grow"><small>${esc(r.old)}${r.folder ? ' (folder)' : ''}${r.matched ? '' : ' &middot; not matched, check the name'}</small><input class="nn" data-n="${i}" value="${esc(r.name)}"></div></div>`).join('') || '<p class="note">Every movie here already has this kind of name.</p>'}</div>
      ${plan.skipped.length ? `<p class="note">Left alone: ${plan.skipped.slice(0, 8).map(s => esc(s.old) + ' (' + s.why + ')').join(', ')}${plan.skipped.length > 8 ? ' and ' + (plan.skipped.length - 8) + ' more' : ''}</p>` : ''}
      <div class="acts">${plan.rows.length ? '<button class="btn primary" data-do="go">Rename ticked</button>' : ''}<button class="btn" data-do="close">Cancel</button></div>`);
    M.dlg.querySelector('[name=t]').onchange = e => { template = e.target.value; load(); };
  };
  const load = async () => { try { plan = await api.files.renamePlan(S.sid, dir, template); draw(); } catch (err) { toast(err.message, true); M.close(); } };
  M.dlg.addEventListener('click', e => {
    const d = e.target.closest('[data-do]'); if (!d) return;
    if (d.dataset.do === 'close') return M.close();
    const rows = [...M.dlg.querySelectorAll('[data-i]:checked')].map(c => ({ id: plan.rows[c.dataset.i].id, name: M.dlg.querySelector(`[data-n="${c.dataset.i}"]`).value }));
    if (!rows.length) return toast('Nothing is ticked', true);
    M.close(); fmRun(() => api.files.renameApply(S.sid, rows), r => { if (r.errors.length) toast(`Renamed ${r.count}. Not renamed: ${r.errors.join('; ')}`, true); else return `Renamed ${r.count} movie(s). Undo is under Activity.`; });
  });
  fmScanned(M).then(load, err => { toast(err.message, true); M.close(); });
}
function fmTidy() {
  const M = openModal(), dir = FM.dir;
  const row = (k, path, title, detail, on) => `<label class="cand"><input type="checkbox" data-k="${k}" value="${esc(path)}" ${on ? 'checked' : ''}><div class="grow"><b>${esc(title)}</b><small>${esc(detail)}</small></div></label>`;
  const rel = p => (dir ? p.slice(dir.length + 1) : p);
  const load = async () => {
    await fmScanned(M);
    const p = await api.files.tidyPlan(S.sid, dir);
    const none = !p.loose.length && !p.empty.length && !p.leftover.length;
    M.set(`${head('Tidy up', false)}<p class="note">In <b>${esc(dir || 'the whole library')}</b>. Only ticked rows are changed.${none ? ' Nothing to tidy here.' : ''}</p><div class="bin">
      ${p.loose.length ? '<h3>Loose movies: put each in its own folder</h3>' + p.loose.map(x => row('loose', x.path, x.name, 'into ' + x.folder + '/' + (x.files.length > 1 ? `, with ${x.files.length - 1} subtitle(s)` : ''), false)).join('') : ''}
      ${p.empty.length ? '<h3>Empty folders: remove</h3>' + p.empty.map(x => row('empty', x.path, rel(x.path), 'nothing inside', true)).join('') : ''}
      ${p.leftover.length ? '<h3>Folders without a video: move to Recycle bin</h3>' + p.leftover.map(x => row('leftover', x.path, rel(x.path), x.count + ' file(s): ' + x.files.join(', '), false)).join('') : ''}</div>
      <div class="acts">${none ? '' : '<button class="btn primary" data-do="go">Apply</button>'}<button class="btn" data-do="close">Cancel</button></div>`);
  };
  M.dlg.addEventListener('click', e => {
    const d = e.target.closest('[data-do]'); if (!d) return;
    if (d.dataset.do === 'close') return M.close();
    const pick = { loose: [], empty: [], leftover: [] };
    M.dlg.querySelectorAll('[data-k]:checked').forEach(c => pick[c.dataset.k].push(c.value));
    M.close(); fmRun(() => api.files.tidyApply(S.sid, dir, pick), r => { if (r.errors.length) toast('Some rows failed: ' + r.errors.join('; '), true); else return 'Done. Undo is under Activity.'; });
  });
  load().catch(err => { toast(err.message, true); M.close(); });
}

// offers the download of a helper program the first time it is needed
async function fmNeed(M, key, label, size, then) {
  const have = await api.files.tools();
  if (have[key]) return then();
  M.set(`${head(label + ' needed', false)}<p class="note">NNES uses ${label} for this. It is a separate free program, about ${size}, downloaded once from its official releases on GitHub.</p>
    <div class="acts"><button class="btn primary" data-get>Download ${label}</button><button class="btn" data-do="close">Cancel</button></div>`);
  M.dlg.querySelector('[data-do]').onclick = M.close;
  M.dlg.querySelector('[data-get]').onclick = async e => {
    e.target.disabled = true; e.target.textContent = 'Downloading...';
    try { await api.files.getTool(key); then(); } catch (err) { toast(err.message, true); M.close(); }
  };
}
async function fmTranslate() {
  const name = [...FM.sel][0], path = fmPath(name), M = openModal();
  let st; try { st = await api.translate.status(); } catch (err) { toast(err.message, true); return M.close(); }
  if (!st.hasKey) return M.set(`${head('Translate subtitle')}<p class="note">Add your Microsoft Translator key and region in Settings first.</p>`);
  const last = lsGet('trto') || 'hr';
  M.set(`${head('Translate subtitle', false)}<p class="note"><b>${esc(name)}</b></p>
    <label>Translate into<select id="trto">${st.targets.map(t => `<option value="${t[0]}"${t[0] === last ? ' selected' : ''}>${esc(t[1])}</option>`).join('')}</select></label>
    <p class="note">Free allowance: <b>${st.used.toLocaleString('en')}</b> of ${st.limit.toLocaleString('en')} characters used this month on this PC. A film usually takes a few dozen thousand.</p>
    <p class="note">The new file is saved next to this one with the same timing. Machine translation makes mistakes, especially with slang and jokes.</p>
    <p class="note" id="trp">Translated by Microsoft Translator.</p>
    <div class="acts"><button class="btn primary" data-go>Translate</button><button class="btn" data-do="close">Cancel</button></div>`);
  const go_ = M.dlg.querySelector('[data-go]'), sel = M.dlg.querySelector('#trto'), note_ = M.dlg.querySelector('#trp'), cancel = M.dlg.querySelector('[data-do]');
  cancel.onclick = M.close;
  go_.onclick = async () => {
    lsSet('trto', sel.value); go_.disabled = true; sel.disabled = true; cancel.textContent = 'Close';
    note_.textContent = 'Translating... a film takes a few minutes. You can close this window.';
    TR.note = note_;
    try { const r = await api.translate.run(S.sid, path, sel.value); M.close(); toast(`Saved ${r.name} (${r.chars.toLocaleString('en')} characters)`); S.stale = true; if (S.view === 'files') fmLoad(FM.dir); }
    catch (err) { toast(err.message, true); note_.textContent = err.message; go_.disabled = false; sel.disabled = false; }
  };
}
const TR = { note: null };
api.translate.onProgress(p => { if (TR.note) TR.note.textContent = `Translating... ${Math.round(p.i / p.of * 100)}%. You can close this window.`; });
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } }, lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not kept */ } };
function fmConvert() {
  const M = openModal(), paths = [...FM.sel].filter(fmIsVideo).map(fmPath);
  fmNeed(M, 'ffmpeg', 'FFmpeg', '180 MB', () => {
    M.set(`${head('Convert audio to EAC3', false)}<p class="note">${paths.length} video(s). DTS, TrueHD, FLAC and PCM tracks become EAC3; picture, subtitles and other tracks are copied unchanged.</p>
      <p class="note">This loses quality: Dolby Atmos and DTS:X effects are dropped, and 7.1 becomes 5.1. Each file is downloaded, converted on this PC and uploaded again.</p>
      <div><label class="inl"><input type="radio" name="keep" value="keep" checked> Keep the original and add "[EAC3].mkv" next to it</label></div>
      <div><label class="inl"><input type="radio" name="keep" value="replace"> Replace the original (it goes to the Recycle bin)</label></div>
      <div class="acts"><button class="btn primary" data-go>Add to queue</button><button class="btn" data-do="close">Cancel</button></div>`);
    M.dlg.querySelector('[data-do]').onclick = M.close;
    M.dlg.querySelector('[data-go]').onclick = () => {
      const replace = M.dlg.querySelector('[name=keep]:checked').value === 'replace'; M.close();
      api.files.convert(S.sid, paths, replace).then(n => toast(`${n} conversion(s) added to the queue`), err => toast(err.message, true));
    };
  }).catch(err => { toast(err.message, true); M.close(); });
}
function fmTorrent() {
  const M = openModal(), dest = FM.dir;
  fmNeed(M, 'aria2', 'aria2', '3 MB', () => {
    M.set(`${head('Torrent download', false)}<p class="note">Downloads to this PC, then uploads the videos and subtitles to <b>${esc(dest || 'library root')}</b>. Only download what you have the right to. Others in the swarm can see your IP address.</p>
      <form><label>Magnet link, or a .torrent file<input name="src" autocomplete="off" placeholder="magnet:?xt=urn:btih:..."></label>
      <div class="acts"><button class="btn primary">Add to queue</button><button type="button" class="btn" data-file>Choose .torrent file</button><button type="button" class="btn" data-do="close">Cancel</button></div></form>`);
    const form = M.dlg.querySelector('form');
    M.dlg.querySelector('[data-do]').onclick = M.close;
    M.dlg.querySelector('[data-file]').onclick = async () => { const p = await api.files.pickTorrent(); if (p) form.src.value = p; };
    form.onsubmit = e => { e.preventDefault(); api.files.torrent(S.sid, form.src.value, dest).then(() => { M.close(); toast('Added to the transfer queue'); }, err => toast(err.message, true)); };
  }).catch(err => { toast(err.message, true); M.close(); });
}
