'use strict';
const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a).then(r => {
  if (!r.ok) throw new Error(r.error);
  return r.data;
});
const on = ch => cb => ipcRenderer.on(ch, (_e, d) => cb(d));

contextBridge.exposeInMainWorld('api', {
  zoom: f => webFrame.setZoomFactor(Math.min(1.5, Math.max(1, Number(f) || 1))),
  status: () => call('auth:status'),
  titleInfo: ids => call('info:get', ids), collection: id => call('collection:get', id), onTitleInfo: on('info'), onTitleInfoError: on('info-error'),
  translate: { status: () => call('translate:status'), run: (sid, rel, to) => call('translate:run', sid, rel, to), onProgress: on('translate-progress') },
  setup: (u, p) => call('auth:setup', u, p),
  login: (u, p, code) => call('auth:login', u, p, code),
  forgot: (u, code, p) => call('auth:forgot', u, code, p),
  account: {
    info: () => call('account:info'), password: (a, b) => call('account:password', a, b), codes: p => call('account:codes', p),
    start2fa: p => call('account:2fa-start', p), confirm2fa: c => call('account:2fa-confirm', c), off2fa: p => call('account:2fa-off', p)
  },
  logout: () => call('auth:logout'),
  help: { seen: () => call('help:seen'), markSeen: () => call('help:mark-seen'), report: (kind, title, text) => call('help:report', kind, title, text) },
  users: {
    list: () => call('users:list'),
    add: (n, p, r) => call('users:add', n, p, r),
    del: n => call('users:del', n),
    reset: (n, p) => call('users:reset', n, p)
  },
  servers: {
    list: () => call('servers:list'),
    save: s => call('servers:save', s),
    del: id => call('servers:del', id),
    mount: id => call('servers:mount', id),
    connect: (id, user, pw) => call('servers:connect', id, user, pw),
    status: id => call('servers:status', id)
  },
  torrents: (on, accepted) => call('torrents:set', on, accepted),
  pop: { get: list => call('pop:get', list), site: () => call('pop:site'), check: (id, show) => call('pop:check', id, show), quota: () => call('pop:quota'), art: (id, show) => call('pop:art', id, show) },
  trailer: (title, year, show, imdbId) => call('trailer:open', title, year, show, imdbId),
  coming: { list: (tab, month) => call('coming:list', tab, month), open: (show, id) => call('coming:open', show, id), missing: sid => call('coming:missing', sid) },
  onPop: on('pop'),
  onPopStatus: on('pop-status'),
  onPopQuota: on('pop-quota'),
  settings: {
    get: () => call('settings:get'),
    set: s => call('settings:set', s),
    clearCache: () => call('settings:clearCache'),
    clearProbe: () => call('settings:clearProbe')
  },
  tools: { status: () => call('tools:status'), download: () => call('tools:download') },
  meta: {
    search: a => call('meta:search', a),
    assign: (sid, id, imdbId) => call('meta:assign', sid, id, imdbId),
    reset: (sid, id) => call('meta:reset', sid, id),
    more: (sid, id) => call('meta:more', sid, id),
    imdb: id => call('meta:imdb', id)
  },
  subs: { status: () => call('sub:status'), login: (u, pw, rem) => call('sub:login', u, pw, !!rem), logout: () => call('sub:logout'), test: () => call('sub:test'), saveAs: (fid, name) => call('sub:saveas', fid, name), search: (sid, id, rel) => call('sub:search', sid, id, rel), download: (sid, id, rel, code, fid) => call('sub:download', sid, id, rel, code, fid) },
  disk: { get: id => call('disk:get', id) },
  exportLib: (kind, text) => call('export:save', kind, text),
  play: {
    status: () => call('play:status'), files: (sid, id) => call('play:files', sid, id), open: (sid, id, rel) => call('play:open', sid, id, rel),
    def: (sid, id, rel) => call('play:default', sid, id, rel), choose: () => call('play:choose'), copy: t => call('play:copy', t), getVlc: () => call('play:getvlc')
  },
  files: {
    list: (sid, dir) => call('fm:list', sid, dir), inspect: (sid, paths, withSubs) => call('fm:inspect', sid, paths, withSubs),
    mkdir: (sid, dir, name) => call('fm:mkdir', sid, dir, name), rename: (sid, p, name, withSubs) => call('fm:rename', sid, p, name, withSubs),
    transfer: (sid, op, paths, dest, withSubs) => call('fm:transfer', sid, op, paths, dest, withSubs),
    remove: (sid, ticket, permanent) => call('fm:delete', sid, ticket, permanent),
    bin: sid => call('fm:bin', sid), restore: (sid, id, n) => call('fm:restore', sid, id, n), purge: (sid, id, n) => call('fm:purge', sid, id, n), pick: kind => call('fm:pick', kind), upload: (sid, local, dest) => call('fm:upload', sid, local, dest),
    download: (sid, paths, withSubs) => call('fm:download', sid, paths, withSubs), queue: () => call('fm:queue'), job: (act, id) => call('fm:job', act, id),
    pathOf: file => webUtils.getPathForFile(file),
    tools: () => call('fm:tools'), getTool: name => call('fm:getTool', name), convert: (sid, paths, replace) => call('fm:convert', sid, paths, replace),
    pickTorrent: () => call('fm:pickTorrent'), torrent: (sid, text, dest) => call('fm:torrent', sid, text, dest),
    log: sid => call('fm:log', sid), undo: (sid, id) => call('fm:undo', sid, id),
    renamePlan: (sid, dir, template) => call('fm:renamePlan', sid, dir, template), renameApply: (sid, rows) => call('fm:renameApply', sid, rows),
    tidyPlan: (sid, dir) => call('fm:tidyPlan', sid, dir), tidyApply: (sid, dir, pick) => call('fm:tidyApply', sid, dir, pick)
  },
  onFiles: on('fm-queue'),
  lib: { scan: (id, force) => call('lib:scan', id, !!force), cancel: id => call('lib:cancel', id) },
  onMeta: on('meta'), onMetaError: on('meta-error'), onMetaProgress: on('meta-progress'), onMdbWait: on('mdb-wait'),
  audio: { set: (sid, id, lang) => call('audio:set', sid, id, lang) },
  update: { state: () => call('update:state'), check: () => call('update:check'), download: () => call('update:download'), install: () => call('update:install') },
  onUpdate: on('update'),
  onProbe: on('probe'), onProbeProgress: on('probe-progress'), onProbeError: on('probe-error')
});
