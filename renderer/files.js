/* File Manager tab (admins). Uses the helpers of app.js at run time. Only folders, videos and subtitles are listed. */
const FM = { sid: null, dir: '', data: null, sel: new Set(), anchor: null, job: null, busy: false, loading: false };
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
  v.innerHTML = '<section class="panel fm" id="fm"></section>';
  const el = $('#fm');
  el.onclick = fmClick;
  if (FM.sid !== S.sid) { FM.sid = S.sid; FM.dir = ''; FM.data = null; }
  api.files.busy().then(j => { FM.job = j; fmDraw(); }, () => {});
  fmLoad(FM.dir);
}
function fmDraw() {
  const el = $('#fm'); if (!el) return;
  const d = FM.data, n = FM.sel.size, ro = S.perms && !S.perms.write, idle = !FM.job && !FM.busy && !FM.loading && !ro;
  const parts = FM.dir ? FM.dir.split('/') : [];
  const crumbs = ['<button data-cd="">Library root</button>', ...parts.map((p, i) => ` / <button data-cd="${esc(parts.slice(0, i + 1).join('/'))}">${esc(p)}</button>`)].join('');
  const b = (act, label, on, cls = '') => `<button class="btn sm ${cls}" data-fm="${act}" ${on ? '' : 'disabled'}>${label}</button>`;
  const rows = d ? d.entries.map(e => `<tr data-n="${esc(e.name)}"${e.dir ? ' data-d="1"' : ''} class="${FM.sel.has(e.name) ? 'on' : ''}">
      <td class="ck"><input type="checkbox" ${FM.sel.has(e.name) ? 'checked' : ''} aria-label="Select ${esc(e.name)}"></td>
      <td class="nm"><span class="fi ${e.dir ? 'd' : e.video ? 'v' : 's'}">${e.dir ? 'DIR' : e.video ? 'VID' : 'SUB'}</span>${e.dir ? `<button class="lnk" data-cd="${esc(fmPath(e.name))}">${esc(e.name)}</button>` : esc(e.name)}</td>
      <td class="sz">${e.dir ? '' : e.size < 2 ** 20 ? Math.ceil(e.size / 1024) + ' KB' : fmtSize(e.size)}</td>
      <td class="dt">${e.mtime ? new Date(e.mtime * 1000).toLocaleDateString() : ''}</td></tr>`).join('') : '';
  const j = FM.job, pct = j && j.total ? Math.min(100, Math.floor(j.done * 100 / j.total)) : null;
  el.innerHTML = `<div class="fmbar">${b('up', 'Up', !!FM.dir && !FM.loading)}${b('refresh', 'Refresh', !FM.loading)}${b('bin', 'Recycle bin', idle)}<span class="gap"></span>
      ${b('mkdir', 'New folder', idle && !!d)}${b('rename', 'Rename', idle && n === 1)}${b('copy', 'Copy to...', idle && n > 0)}${b('move', 'Move to...', idle && n > 0)}${b('delete', 'Delete', idle && n > 0, 'danger')}</div>
    <div class="crumbs">${crumbs}</div>
    ${ro ? '<p class="warn">This server is read-only for this PC, so files cannot be changed.</p>' : ''}
    ${j ? `<div class="fmjob"><div class="grow"><b>${esc(j.label)}</b> ${j.file ? esc(j.file) : ''}${pct != null ? ` &middot; ${pct}% of ${fmtSize(j.total)}` : ''}<div class="fmprog"><i style="width:${pct != null ? pct : 100}%"></i></div></div>${j.label === 'Copying' ? '<button class="btn sm" data-fm="cancel">Stop</button>' : ''}</div>` : ''}
    ${FM.loading ? '<div class="empty">Reading the folder...</div>' : FM.error ? `<div class="empty"><b>Cannot read this server</b>${esc(FM.error)}</div>`
      : d && d.entries.length ? `<table class="fmt"><thead><tr><th class="ck"><input type="checkbox" data-all ${n && n === d.entries.length ? 'checked' : ''} aria-label="Select all"></th><th>Name</th><th>Size</th><th>Changed</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="empty">No folders, videos or subtitles here.</div>'}
    <p class="note">${n ? n + ' selected. ' : 'Tick items, or click a row; Shift-click selects a range. '}${d && d.hidden ? d.hidden + ' other file(s) in this folder are not shown; they stay with their folder.' : ''}</p>`;
}
function fmClick(e) {
  const cd = e.target.closest('[data-cd]'); if (cd) return fmLoad(cd.dataset.cd);
  const act = e.target.closest('[data-fm]');
  if (act) return ({ up: () => fmLoad(FM.dir.includes('/') ? FM.dir.slice(0, FM.dir.lastIndexOf('/')) : ''), refresh: () => fmLoad(FM.dir), mkdir: fmMkdir, rename: fmRename, copy: () => fmPick('copy'), move: () => fmPick('move'), delete: fmDelete, bin: fmBin, cancel: () => api.files.cancel() })[act.dataset.fm]();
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
  finally { FM.busy = false; FM.job = null; S.stale = true; fmLoad(FM.dir); }
}
const fmSubsBox = (label) => `<label class="inl"><input type="checkbox" name="subs" checked> ${label}</label>`;
function fmMkdir() {
  const M = openModal(`${head('New folder', false)}<form class="bar2"><label class="grow">Name<input name="n" required autocomplete="off"></label><button class="btn primary">Create</button><button type="button" class="btn" data-do="close">Cancel</button></form>`);
  M.dlg.querySelector('[name=n]').focus();
  M.dlg.querySelector('[data-do]').onclick = M.close;
  M.dlg.querySelector('form').onsubmit = e => { e.preventDefault(); const name = e.target.n.value; M.close(); fmRun(() => api.files.mkdir(S.sid, FM.dir, name), () => 'Folder created'); };
}
function fmRename() {
  const old = [...FM.sel][0], entry = FM.data.entries.find(x => x.name === old), dot = entry.dir ? -1 : old.lastIndexOf('.');
  const M = openModal(`${head('Rename', false)}<form class="bar2"><label class="grow">New name${dot > 0 ? ` (the extension ${esc(old.slice(dot))} stays)` : ''}<input name="n" required autocomplete="off" value="${esc(dot > 0 ? old.slice(0, dot) : old)}"></label><button class="btn primary">Rename</button><button type="button" class="btn" data-do="close">Cancel</button></form>
    ${entry.video ? fmSubsBox('Rename its subtitles the same way') : ''}`);
  const inp = M.dlg.querySelector('[name=n]'); inp.focus(); inp.select();
  M.dlg.querySelector('[data-do]').onclick = M.close;
  M.dlg.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const box = M.dlg.querySelector('[name=subs]'), name = inp.value, subs = !!(box && box.checked); M.close();
    fmRun(() => api.files.rename(S.sid, fmPath(old), name, subs), c => (c > 1 ? `Renamed, with ${c - 1} subtitle file(s)` : 'Renamed'));
  };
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
    fmRun(() => api.files.transfer(S.sid, op, paths, go_.dataset.go, withSubs && hasVideo), r => (r.cancelled ? `Stopped. ${r.count} item(s) were copied completely.` : `${op === 'move' ? 'Moved' : 'Copied'} ${r.count} item(s)`) + (r.links ? `. ${r.links} link(s) were skipped.` : ''));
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
function fmProgress(j) { FM.job = j; if (S.view === 'files') fmDraw(); }
