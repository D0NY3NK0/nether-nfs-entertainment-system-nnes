'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, clipboard, safeStorage } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const { execFile } = require('child_process');
const os = require('os');
const sc = require('./scanner'), nfsc = require('./nfs'), media = require('./media'), tools = require('./tools');

let win, session = null;
const scans = new Map();        // serverId -> items (in-memory scan result)
const enrichToken = new Map();  // serverId -> token; a newer scan cancels older background work
const probeToken = new Map();
const nfsFhs = new Map();       // serverId -> Map(relative path -> NFS file handle) from the last scan

/* ---------- storage (shared in-memory copies so background jobs never clobber each other) ---------- */
const file = f => path.join(app.getPath('userData'), f);
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(file(f), 'utf8')); } catch { return d; } };
const wr = (f, v) => fs.writeFileSync(file(f), JSON.stringify(v, null, 2));
const memo = {};
const mem = f => (memo[f] = memo[f] || rd(f, {}));
const flush = f => wr(f, mem(f));
const resetMem = f => { memo[f] = {}; flush(f); };
const send = (ch, d) => { if (win && !win.isDestroyed()) win.webContents.send(ch, d); };

/* ---------- auth ---------- */
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64);
/* H(channel, level, fn): level = null (public) | 'user' (logged in) | 'admin'. Enforced here, not in the UI. */
function H(ch, level, fn) {
  ipcMain.handle(ch, async (_e, ...a) => {
    try {
      if (level && !session) throw new Error('Not logged in');
      if (level === 'admin' && session.role !== 'admin') throw new Error('Admin only');
      return { ok: true, data: await fn(...a) };
    } catch (e) { return { ok: false, error: e.message }; }
  });
}

/* accounts live in users.json on this PC. Passwords: scrypt. Authenticator secrets: encrypted with the Windows account when possible. */
const AU = require('./auth'), QR = require('./qr');
const users = () => rd('users.json', []);
const findUser = (us, name) => us.find(x => x.name.toLowerCase() === String(name).toLowerCase());
const throttle = AU.makeThrottle(() => mem('throttle.json'), () => flush('throttle.json'));
const canSeal = () => { try { return !!safeStorage && safeStorage.isEncryptionAvailable(); } catch { return false; } };
const seal = s => (canSeal() ? { enc: true, v: safeStorage.encryptString(s).toString('base64') } : { enc: false, v: s });
const unseal = o => (o.enc ? safeStorage.decryptString(Buffer.from(o.v, 'base64')) : o.v);
const rightPassword = (u, pw) => {
  const h = hashPw(String(pw), u ? u.salt : 'x'.repeat(32));       // same work whether the user exists or not
  return !!u && crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex'));
};
const setPassword = (u, pw) => { const bad = AU.passwordProblem(pw, u.name); if (bad) throw new Error(bad); u.salt = crypto.randomBytes(16).toString('hex'); u.hash = hashPw(pw, u.salt).toString('hex'); delete u.mustChange; };
const newUser = (name, pw, role) => { if (!/^[\w.-]{2,32}$/.test(name || '')) throw new Error('Username: 2-32 letters, digits, . _ -'); const u = { name, role }; setPassword(u, pw); return u; };
// a code from the authenticator app, or one of the recovery codes; changes u, the caller saves
function secondFactor(u, code) {
  const step = AU.checkTotp(unseal(u.totp), code, u.totp.last || 0);
  if (step) { u.totp.last = step; return true; }
  const left = AU.useRecovery(u.recovery, code);
  if (left) { u.recovery = left; return true; }
  return false;
}
const signIn = (u, extra = {}) => { session = { name: u.name, role: u.role }; return { ...session, mustChange: !!u.mustChange, ...extra }; };

H('auth:status', null, () => ({ version: require('./package.json').version, hasUsers: users().length > 0, me: session }));
H('auth:setup', null, (name, pw) => {
  if (users().length) throw new Error('Setup already done');
  const u = newUser(name, pw, 'admin'), r = AU.newRecoveryCodes();
  u.recovery = r.hashes; wr('users.json', [u]);
  mem('seen.json')[u.name] = VERSION; flush('seen.json');               // nothing is "new" on a first launch
  return signIn(u, { recoveryCodes: r.codes });
});
H('auth:login', null, (name, pw, code) => {
  throttle.check(name);
  const us = users(), u = findUser(us, name);
  if (!rightPassword(u, pw)) { throttle.fail(name); throw new Error('Wrong username or password'); }
  if (u.totp) {
    if (!code) return { need2fa: true };
    if (!secondFactor(u, code)) { throttle.fail(name); throw new Error('That code is not right. Check the time on your phone and PC.'); }
    wr('users.json', us);
  }
  throttle.ok(name);
  // accounts made before the stronger rules keep working, with a reminder
  return signIn(u, { weak: !!AU.passwordProblem(pw, u.name), noCodes: !(u.recovery || []).length });
});
H('auth:forgot', null, (name, code, pw) => {
  throttle.check(name);
  const us = users(), u = findUser(us, name), left = u && AU.useRecovery(u.recovery, code);
  if (!left) { throttle.fail(name); throw new Error('That user name and recovery code do not match'); }
  setPassword(u, pw); u.recovery = left; wr('users.json', us); throttle.ok(name);
  return { left: left.length };
});
/* Help: what's-new bookkeeping per user, and a pre-filled GitHub issue (the person submits it themselves; no token in the app) */
const VERSION = require('./package.json').version, REPO = 'D0NY3NK0/nether-nfs-entertainment-system-nnes';
H('help:seen', 'user', () => ({ version: VERSION, seen: (mem('seen.json')[session.name] || null) }));
H('help:mark-seen', 'user', () => { mem('seen.json')[session.name] = VERSION; flush('seen.json'); return true; });
H('help:report', 'user', async (kind, title, text) => {
  title = String(title || '').trim().slice(0, 100); text = String(text || '').trim().slice(0, 3000);
  if (!title || !text) throw new Error('Write a title and a few details');
  const body = `${text}\n\n---\nNNES ${VERSION}, ${process.platform} ${require('os').release()}`;
  await shell.openExternal(`https://github.com/${REPO}/issues/new?` + new URLSearchParams({ title: (kind === 'idea' ? '[Suggestion] ' : '[Bug] ') + title, body }));
  return true;
});
H('auth:logout', null, () => { session = null; return true; });

/* my own account: every role */
const me = () => { const us = users(), u = findUser(us, session.name); if (!u) throw new Error('This account no longer exists'); return { us, u }; };
const confirmMe = (u, pw) => { throttle.check(u.name); if (!rightPassword(u, pw)) { throttle.fail(u.name); throw new Error('The current password is not right'); } throttle.ok(u.name); };
let pending2fa = null;
H('account:info', 'user', () => { const { u } = me(); return { name: u.name, role: u.role, twoFactor: !!u.totp, codesLeft: (u.recovery || []).length, mustChange: !!u.mustChange }; });
H('account:password', 'user', (current, next) => {
  const { us, u } = me(); confirmMe(u, current);
  if (current === next) throw new Error('Choose a password different from the current one');
  setPassword(u, next); wr('users.json', us); return true;
});
H('account:codes', 'user', pw => { const { us, u } = me(); confirmMe(u, pw); const r = AU.newRecoveryCodes(); u.recovery = r.hashes; wr('users.json', us); return r.codes; });
H('account:2fa-start', 'user', pw => {
  const { u } = me(); confirmMe(u, pw);
  const secret = AU.newSecret(); pending2fa = { name: u.name, secret };
  return { secret: secret.match(/.{1,4}/g).join(' '), qr: QR.svg(AU.otpUri(secret, u.name)) };
});
H('account:2fa-confirm', 'user', code => {
  const { us, u } = me();
  if (!pending2fa || pending2fa.name !== u.name) throw new Error('Start the 2FA setup again');
  const step = AU.checkTotp(pending2fa.secret, code);
  if (!step) throw new Error('That code is not right. Check the time on your phone and PC.');
  const r = AU.newRecoveryCodes();
  u.totp = { ...seal(pending2fa.secret), last: step }; u.recovery = r.hashes; pending2fa = null; wr('users.json', us);
  return r.codes;
});
H('account:2fa-off', 'user', pw => { const { us, u } = me(); confirmMe(u, pw); delete u.totp; wr('users.json', us); return true; });

H('users:list', 'admin', () => users().map(u => ({ name: u.name, role: u.role, twoFactor: !!u.totp })));
H('users:add', 'admin', (name, pw, role) => {
  const us = users();
  if (!['admin', 'user'].includes(role)) throw new Error('Bad role');
  if (findUser(us, name)) throw new Error('User already exists');
  us.push(newUser(name, pw, role)); wr('users.json', us); return true;
});
// an admin helps someone who is locked out: a temporary password, to be changed at the next sign-in; their 2FA is switched off
H('users:reset', 'admin', (name, pw) => {
  const us = users(), u = findUser(us, name);
  if (!u) throw new Error('No such user');
  if (u.name === session.name) throw new Error('Change your own password under My account');
  setPassword(u, pw); u.mustChange = true; delete u.totp; wr('users.json', us); throttle.ok(u.name); return true;
});
H('users:del', 'admin', name => {
  if (name === session.name) throw new Error('You cannot delete yourself');
  wr('users.json', rd('users.json', []).filter(u => u.name !== name)); return true;
});

/* ---------- servers & settings ---------- */
// older versions had an SSH mode and server-side probing; both are gone, so such servers become direct NFS
const norm = s => { const o = { mode: 'mount', probe: 'off', nfsUid: '', nfsGid: '', ...s }; if (o.mode === 'ssh') o.mode = 'nfs'; if (o.probe === 'server') o.probe = 'client'; return o; };
const ANON = 4294967294;
const nfsP = s => ({ host: s.host, exportPath: s.exportPath, pmapPort: s.pmapPort, auth: { uid: s.nfsUid === '' || s.nfsUid == null ? ANON : +s.nfsUid || 0, gid: s.nfsGid === '' || s.nfsGid == null ? ANON : +s.nfsGid || 0 } });   // blank = Windows' own anonymous identity (-2), which is what a mapped NFS drive uses
const servers = () => rd('servers.json', []).map(norm);
const getServer = id => { const s = servers().find(x => x.id === id); if (!s) throw new Error('Unknown server'); return s; };
const isLocalFs = s => s.mode === 'mount' || s.mode === 'smb';     // read through Windows (drive letter or \\\\host\\share path)
const uncOf = s => s.mode === 'smb' ? '\\\\' + s.host + '\\' + s.share : '\\\\' + s.host + String(s.exportPath || '').replace(/\//g, '\\');
const rootOf = s => {   // mount / SMB mode: drive letter, or a UNC path when no drive is mapped
  const base = s.drive ? s.drive.toUpperCase() + ':\\' : uncOf(s);
  return s.subdir ? path.join(base, s.subdir) : base;
};

H('servers:list', 'user', () => servers().map(s => session.role === 'admin' ? s : { id: s.id, name: s.name }));
H('servers:save', 'admin', s => {
  const clean = {
    id: s.id || crypto.randomBytes(6).toString('hex'),
    name: String(s.name || '').trim().slice(0, 40),
    mode: s.mode === 'mount' ? 'mount' : s.mode === 'smb' ? 'smb' : 'nfs',
    share: String(s.share || '').trim().replace(/^[\\/]+|[\\/]+$/g, ''),
    smbUser: String(s.smbUser || '').trim(),
    host: String(s.host || '').trim(),
    exportPath: String(s.exportPath || '').trim(),
    drive: String(s.drive || '').replace(/[^a-z]/gi, '').slice(0, 1).toUpperCase(),
    subdir: String(s.subdir || '').trim(),
    nfsUid: String(s.nfsUid || '').replace(/\D/g, '').slice(0, 10),
    nfsGid: String(s.nfsGid || '').replace(/\D/g, '').slice(0, 10),
    probe: s.probe === 'off' ? 'off' : 'client',
    playRoot: String(s.playRoot || '').trim().replace(/^([a-z])$/i, '$1:\\')
  };
  if (!clean.name) throw new Error('Name is required');
  if ((clean.mode === 'nfs' || clean.mode === 'smb') && !clean.host) throw new Error('Host or IP is required');
  if (clean.mode === 'smb') {
    if (!clean.share) throw new Error('Share name is required, for example Entertainment');
    if (/[\\/:*?"<>|]/.test(clean.share)) throw new Error('Share name is just the name of the share, without slashes (put folders in Sub-folder)');
    if (clean.smbUser && !/^[\w.@ \\-]{1,64}$/.test(clean.smbUser)) throw new Error('User name has characters Windows does not accept');
  }
  if (clean.host && !/^[\w.-]+$/.test(clean.host)) throw new Error('Host must be an IP address or hostname');
  if (clean.mode === 'mount' && !clean.drive && !clean.host) throw new Error('Without a drive letter the network path needs the host or IP');
  if (clean.exportPath && !clean.exportPath.startsWith('/')) throw new Error('Export path must start with /');
  if (clean.mode === 'nfs' && !clean.exportPath) throw new Error('Direct NFS needs the export path, for example /mnt/entertainment');
  if (clean.mode === 'mount' && !clean.drive && !clean.exportPath) throw new Error('Give a drive letter or an export path');
  const all = servers(), i = all.findIndex(x => x.id === clean.id);
  i < 0 ? all.push(clean) : (all[i] = clean);
  wr('servers.json', all); scans.delete(clean.id); return clean;
});
H('servers:del', 'admin', id => { wr('servers.json', servers().filter(s => s.id !== id)); scans.delete(id); return true; });

H('servers:status', 'user', async id => {
  const s = getServer(id);
  if (s.mode === 'nfs') {
    const p = nfsP(s);
    try {
      const fh = await nfsc.mountRoot(p), c = await nfsc.openNfs(p);
      try {
        const sub = await nfsc.descend(c, fh, s.subdir), page = await c.readdirplus(sub, 0n, Buffer.alloc(8));
        const perms = await getPerms(c, sub);
        return { online: true, perms, detail: `Direct NFS works. ${s.exportPath}${s.subdir ? '/' + s.subdir : ''} has ${page.entries.filter(e => e.name !== '.' && e.name !== '..').length}${page.eof ? '' : '+'} items. ${permText(perms)}` };
      } finally { c.close(); }
    } catch (e) {
      let hint = '';
      try { const ex = await nfsc.listExports(p); hint = ' Server exports: ' + (ex.map(x => x.dir).join(', ') || 'none') + '.'; } catch { /* portmapper/mountd not reachable */ }
      return { online: false, detail: e.message + hint };
    }
  }
  const root = rootOf(s);
  try { await fs.promises.access(root); const perms = await localPerms(root); return { online: true, perms, detail: 'Reachable: ' + root + '. ' + permText(perms) }; } catch { return { online: false, detail: 'Not reachable: ' + root + (s.mode === 'smb' ? '. Press Connect to sign in, and check that the host and share name are right.' : '') }; }
});
// SMB: sign in to the share with Windows' own client (net use). The password goes straight to Windows and is never stored by NNES;
// Windows remembers the connection itself. Leave the user empty for a share that needs no login.
H('servers:connect', 'admin', (id, user, password) => new Promise((res, rej) => {
  const s = getServer(id);
  if (s.mode !== 'smb') return rej(new Error('Connect is for SMB servers'));
  if (process.platform !== 'win32') return rej(new Error('Connecting to SMB shares needs Windows'));
  user = String(user || '').trim(); password = String(password || '');
  if (user && !/^[\w.@ \\-]{1,64}$/.test(user)) return rej(new Error('User name has characters Windows does not accept'));
  if (password.length > 127 || /[\r\n\0]/.test(password)) return rej(new Error('Password is not valid'));
  if (user && !password) return rej(new Error('Enter the password for ' + user));
  const unc = uncOf(s), args = ['use', unc, ...(user ? [password, '/user:' + user] : []), '/persistent:yes'];
  execFile('net', args, { timeout: 20000, windowsHide: true }, (e, out, err) => {
    if (e) return rej(new Error((String(err || out || e.message).trim().split(/\r?\n/).filter(Boolean).slice(0, 2).join(' ') || 'Could not connect') + (/1219|multiple connections/i.test(String(err || out)) ? ' (Windows already has a connection to this server with other credentials. Run: net use ' + unc + ' /delete)' : '')));
    if (user !== s.smbUser) { const all = servers(), i = all.findIndex(x => x.id === id); if (i >= 0) { all[i].smbUser = user; wr('servers.json', all); } }
    res(true);
  });
}));
H('servers:mount', 'admin', id => new Promise((res, rej) => {
  const s = getServer(id);
  if (s.mode !== 'mount' || !s.drive || !s.exportPath) return rej(new Error('Mounting needs mount mode, a drive letter and an export path'));
  const unc = '\\\\' + s.host + s.exportPath.replace(/\//g, '\\');
  execFile('mount.exe', ['-o', 'anon', unc, s.drive + ':'], { timeout: 20000, windowsHide: true }, (e, out, err) =>
    e ? rej(new Error(String(err || out || e.message).trim() || 'Mount failed. Is "Client for NFS" enabled?')) : res(true));
}));
const LG = require('./renderer/langs.js');
// The person's languages: subtitles they want, and audio they understand without subtitles (older versions stored a single choice)
const myLangs = () => {
  const s = rd('settings.json', {}), ok = a => [...new Set(a.map(LG.legacy).filter(LG.known))];
  return { subLangs: Array.isArray(s.subLangs) ? ok(s.subLangs) : ['en', 'hr'],
    audioLangs: Array.isArray(s.audioLangs) ? ok(s.audioLangs) : ({ hr: ['hr'], gb: ['en'], both: ['en', 'hr'] }[s.understand] || []) };
};
H('settings:get', 'admin', () => { const { osToken, osPassEnc, understand, ...rest } = rd('settings.json', {}); return { ...rest, ...myLangs() }; });     // login secrets never go to the window     // login secrets never go to the window
// a pasted key often carries quotes, spaces, a line break, an invisible character or the header name; none of those belong in it
const cleanKey = k => String(k || '').replace(/["'`]/g, '').replace(/^\s*api-?key\s*[:=]/i, '').replace(/[\s\u200b-\u200f\u2060\ufeff]/g, '');
H('settings:set', 'admin', s => {
  const old = rd('settings.json', {}), osUser = String(s.osUser || '').trim();
  const next = { ...old, probeTool: String(s.probeTool || '').trim(), playerPath: String(s.playerPath || '').trim(), playMode: s.playMode === 'drive' ? 'drive' : 'stream',
    osKey: cleanKey(s.osKey), osUser, osLimit: parseInt(s.osLimit, 10) || '' };
  const pick = v => [...new Set(String(v).split(',').map(LG.legacy).filter(LG.known))];
  delete next.omdbKey; delete next.omdbLimit;                      // OMDb is no longer used
  if (s.mdbKey !== undefined) next.mdbKey = cleanKey(s.mdbKey);
  if (s.tmdbKey !== undefined) next.tmdbKey = cleanKey(s.tmdbKey);
  if (s.trKey !== undefined) next.trKey = cleanKey(s.trKey);
  if (s.trRegion !== undefined) next.trRegion = String(s.trRegion).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 40);
  if (/^[A-Za-z]{2}$/.test(s.tmdbRegion || '')) next.tmdbRegion = s.tmdbRegion.toUpperCase();
  if (['on', 'off'].includes(s.updateAuto)) next.updateAuto = s.updateAuto;
  if (['stable', 'beta'].includes(s.updateChannel)) next.updateChannel = s.updateChannel;
  if (s.subLangs !== undefined) next.subLangs = pick(s.subLangs);                 // only when the form sent them: the sign-in and Test buttons save a partial form first
  if (s.audioLangs !== undefined) { next.audioLangs = pick(s.audioLangs); delete next.understand; }
  if (osUser !== (old.osUser || '')) { delete next.osToken; delete next.osPassEnc; }       // a different account: forget the old login
  wr('settings.json', next); return true;
});
H('settings:clearCache', 'admin', () => { resetMem('cache.json'); resetMem('matches.json'); return true; });
H('settings:clearProbe', 'admin', () => { resetMem('probe.json'); return true; });

/* ---------- what this PC may do on the share ---------- */
const MODE = m => [0o400, 0o200, 0o100, 0o40, 0o20, 0o10, 0o4, 0o2, 0o1].map((b, i) => (m & b ? 'rwx'[i % 3] : '-')).join('');
async function getPerms(c, fh) {
  const a = await c.access(fh);
  return { how: 'nfs', read: a.read, write: a.write, delete: a.delete, mode: a.attrs ? MODE(a.attrs.mode) : null, uid: a.attrs ? a.attrs.uid : null, gid: a.attrs ? a.attrs.gid : null };
}
async function localPerms(root) {
  const can = async m => { try { await fs.promises.access(root, m); return true; } catch { return false; } };
  const w = await can(fs.constants.W_OK);
  return { how: 'mount', read: await can(fs.constants.R_OK), write: w, delete: w };
}
const permText = p => `Access for this PC: ${[p.read && 'read', p.write && 'write', p.delete && 'delete'].filter(Boolean).join(', ') || 'none'}` +
  (p.mode ? ` (folder ${p.mode}, owner ${p.uid}:${p.gid})` : '') + (p.read && !p.write ? '. Read-only here: rename, move and delete are off.' : '.');
const permsOf = new Map();
const scanJobs = new Map();     // serverId -> { stop }

/* ---------- scanning ---------- */
async function scanServer(s, job) {
  let entries;
  const cancel = () => job.stop;
  if (s.mode === 'nfs') {
    const p = nfsP(s), root = await nfsc.mountRoot(p), c = await nfsc.openNfs(p);
    try {
      const start = await nfsc.descend(c, root, s.subdir);
      try { permsOf.set(s.id, await getPerms(c, start)); } catch { permsOf.delete(s.id); }
      const r = await nfsc.listLibrary(p, c, start, 8, cancel);
      entries = r.entries; nfsFhs.set(s.id, r.fhs);
    } finally { c.close(); }
  } else {
    const root = rootOf(s);
    try { await fs.promises.access(root); } catch { throw new Error('Cannot reach ' + root + '. Mount the share first (Settings > Servers), or switch this server to direct NFS.'); }
    permsOf.set(s.id, await localPerms(root));
    entries = await sc.listLocal(root, 8, cancel);
  }
  const items = sc.buildLibrary(entries), pc = mem('probe.json');
  for (const it of items) {
    const c = pc[s.id + '|' + it._probe.sig];
    if (c) c.fail ? (it.probeFail = true) : Array.isArray(c.alang) ? sc.applyInfo(it, c) : 0;      // older cache entries lack the audio languages: read them again
  }
  return items;
}

/* ---------- real codec reading (ffprobe / MediaInfo), cached per file ---------- */
/* Where MediaInfo/ffprobe comes from, in order: path set in Settings, copy shipped with the app, copy downloaded by the app, PATH. */
const userTool = () => path.join(app.getPath('userData'), 'tools', 'mediainfo');
const bundledCandidates = () => [path.join(process.resourcesPath || '', 'mediainfo', 'MediaInfo.exe'), path.join(__dirname, 'vendor', 'mediainfo', 'MediaInfo.exe'), path.join(userTool(), 'MediaInfo.exe')];
async function findTool() {
  const set = rd('settings.json', {}).probeTool;
  if (set) return fs.existsSync(set) ? { path: set, kind: 'custom' } : { error: 'Probe tool not found: ' + set };
  const b = bundledCandidates().find(p => fs.existsSync(p));
  if (b) return { path: b, kind: 'bundled' };
  for (const c of ['mediainfo', 'ffprobe']) {
    const found = await new Promise(res => execFile(c, c === 'ffprobe' ? ['-version'] : ['--Version'], { timeout: 5000, windowsHide: true }, e => res(!(e && e.code === 'ENOENT'))));
    if (found) return { path: c, kind: 'path' };
  }
  return { error: 'No MediaInfo or ffprobe found. Open Settings and press "Download MediaInfo".' };
}
async function resolveTool() { const t = await findTool(); if (t.error) throw new Error(t.error); return t.path; }
H('tools:status', 'admin', async () => { const t = await findTool(); return t.error ? { error: t.error } : { path: t.path, kind: t.kind }; });
H('tools:download', 'admin', async () => { const p = await tools.installMediaInfo(userTool()); return { path: p, kind: 'bundled' }; });
const toolName = p => (/mediainfo/i.test(path.basename(p)) ? 'mediainfo' : 'ffprobe');
const probeLocal = (tool, full) => new Promise(res => {
  const t = toolName(tool);
  const args = t === 'mediainfo' ? ['--Output=JSON', full]
    : ['-v', 'quiet', '-print_format', 'json', '-show_entries', 'stream=codec_type,codec_name,profile,width,height:stream_tags=language,title', full];
  execFile(tool, args, { timeout: 60000, maxBuffer: 1 << 25, windowsHide: true }, (e, out) => res(e ? null : sc.parseProbe(t, out)));
});

async function probeRun(s, items, token) {
  if (s.probe === 'off') return;
  const pending = items.filter(i => !i.probed && !i.probeFail);
  if (!pending.length) return;
  const pc = mem('probe.json'), total = pending.length;
  let done = 0;
  const live = () => probeToken.get(s.id) === token;
  const prog = () => { if (live()) send('probe-progress', { sid: s.id, done, total }); };
  const apply = (it, info) => {
    pc[s.id + '|' + it._probe.sig] = info || { fail: 1 };
    if (info) sc.applyInfo(it, info); else it.probeFail = true;
    done++;
    send('probe', { sid: s.id, id: it.id, info: info ? { quality: it.quality, audio: it.audio, subs: it.subs, ...alangInfo(s.id, it) } : null });
  };
  prog();
  try {
    if (s.mode === 'nfs') {
      // Direct NFS: read only the start of each file (or the MP4 header block) and let ffprobe/MediaInfo parse that.
      const tool = await resolveTool(), fhs = nfsFhs.get(s.id) || new Map(), c = await nfsc.openNfs(nfsP(s));
      try {
        let idx = 0;
        const worker = async () => {
          while (idx < pending.length && live()) {
            const it = pending[idx++], fh = fhs.get(it._probe.rel);
            if (!fh) { done++; continue; }
            const ext = it.container.toLowerCase();
            const src = { size: it._probe.size, read: (o, l) => c.readRange(fh, o, l) };
            let info = null;
            try { info = await media.withTempFile(await media.buildProbeBuffer(src, ext), ext, f => probeLocal(tool, f)); }
            catch (e) { if (e.fatal) throw e; }
            apply(it, info);
            if (done % 10 === 0) { prog(); flush('probe.json'); }
          }
        };
        await Promise.all([worker(), worker(), worker()]);
      } finally { c.close(); }
    } else {
      const tool = await resolveTool(), root = rootOf(s);
      let idx = 0;
      const worker = async () => {
        while (idx < pending.length && live()) {
          const it = pending[idx++];
          apply(it, await probeLocal(tool, path.join(root, ...it._probe.rel.split('/'))));
          if (done % 10 === 0) { prog(); flush('probe.json'); }
        }
      };
      await Promise.all([worker(), worker(), worker()]);
    }
  } catch (e) { send('probe-error', e.message); }
  flush('probe.json'); if (live()) prog();
}

/* ---------- title details (MDBList: poster, IMDb score, genres; TMDB: cast and director) ---------- */
// Free space of the filesystem behind the library folder: NFS FSSTAT, or statfs on the mapped drive
H('disk:get', 'user', async id => {
  const s = getServer(id);
  if (s.mode === 'nfs') {
    const p = nfsP(s), root = await nfsc.mountRoot(p), c = await nfsc.openNfs(p);
    try { const d = await c.fsstat(await nfsc.descend(c, root, s.subdir)); return d.total ? d : null; } finally { c.close(); }
  }
  if (!fs.promises.statfs) return null;
  const st = await fs.promises.statfs(rootOf(s));
  return { total: st.blocks * st.bsize, free: st.bfree * st.bsize, avail: st.bavail * st.bsize };
});
// Export: the renderer builds the text from what the person sees; the person picks where it is saved
H('export:save', 'user', async (kind, text) => {
  if (kind !== 'csv' && kind !== 'html') throw new Error('Unknown export type');
  if (typeof text !== 'string' || text.length > 30e6) throw new Error('Nothing to export');
  const r = await dialog.showSaveDialog({ title: 'Export library', defaultPath: 'NNES-library.' + kind, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, kind === 'csv' ? '\ufeff' + text : text, 'utf8');       // BOM so Excel reads accents correctly
  return r.filePath;
});
const cacheKey = it => `${it.type}|${it.title.toLowerCase()}|${it.year || ''}`;
const ovKey = (sid, id) => sid + '|' + id;
const metaOf = (sid, it) => mem('overrides.json')[ovKey(sid, it.id)] || mem('cache.json')[cacheKey(it)] || null;
async function enrich(sid, items, token) {
  if (!rd('settings.json', {}).mdbKey) return;
  const cache = mem('cache.json'), ov = mem('overrides.json'), matches = mem('matches.json');
  // titles an older way of matching could not find, or only guessed, are tried once more
  const MATCHER = 2;
  const done = k => !!cache[k] && !((cache[k].found === false || cache[k].fuzzy) && cache[k].mv !== MATCHER);
  const pending = items.filter(it => !ov[ovKey(sid, it.id)] && !done(cacheKey(it)));
  const GROUP = 25;                       // titles per details request: large enough to save, small enough for posters to appear
  let n = 0, bad = 0, group = [];
  const live = () => enrichToken.get(sid) === token;
  const prog = () => { if (live()) send('meta-progress', { sid, done: n, total: pending.length }); };
  const keep = () => { flush('cache.json'); flush('matches.json'); };
  const tell = (it, k) => send('meta', { sid, id: it.id, meta: cache[k] });
  async function fetchGroup() {
    if (!group.length) return;
    const now = group; group = [];
    const got = await popcorn.many(now.map(g => g.m));
    for (const { it, k, m } of now) {
      const meta = got.get(m.id) || (cache[k] && cache[k].found ? cache[k] : { found: false });
      cache[k] = !meta.found || meta.fuzzy ? { ...meta, mv: MATCHER } : meta;
      delete matches[k]; tell(it, k);
    }
    keep();
  }
  if (!pending.length) return;
  prog();
  try {
    for (const it of pending) {
      if (!live()) return keep();
      const k = cacheKey(it);
      try {
        if (done(k)) tell(it, k);
        else {
          const m = matches[k] || await popcorn.match(it);     // a match found earlier is not searched for again
          if (m) { matches[k] = m; group.push({ it, k, m }); }
          else { cache[k] = cache[k] && cache[k].found ? { ...cache[k], mv: MATCHER } : { found: false, mv: MATCHER }; tell(it, k); }
        }
        if (group.length >= GROUP) await fetchGroup();
        bad = 0;
      } catch (e) {
        // one odd title is skipped; a refused key, the daily limit or a dead connection stops the run
        if (e.stop || ++bad >= 5) throw e;
      }
      n++; prog();
      if (n % 10 === 0) keep();
    }
    await fetchGroup();
    keep(); prog();
  } catch (e) {
    keep();
    if (live()) { send('meta-progress', { sid, done: 0, total: 0, paused: true }); send('meta-error', e.message); }
  }
}

// Audience score (Popcornmeter) from MDBList, asked for by the window as titles appear
const popcorn = require('./mdblist').make({ store: () => mem('popcorn.json'), save: () => flush('popcorn.json'), usage: () => mem('popusage.json'), saveUsage: () => flush('popusage.json'), key: () => rd('settings.json', {}).mdbKey || '', send, gap: 320, waits: [5, 20, 60, 300] });
H('pop:get', 'user', list => ({ scores: popcorn.want(list), hasKey: !!rd('settings.json', {}).mdbKey, quota: popcorn.quota() }));
H('pop:quota', 'user', () => popcorn.quota());
H('pop:check', 'user', (id, show) => popcorn.check(id, !!show));
// "Play trailer": opened in the person's browser. Without a known trailer, a YouTube search for it.
H('trailer:open', 'user', async (title, year, show, imdbId) => {
  const name = String(title || '').slice(0, 200);
  if (!name) throw new Error('No title');
  const known = await popcorn.trailer(imdbId, !!show).catch(() => null);
  const url = known || 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${name} ${parseInt(year, 10) || ''} official trailer`);
  await shell.openExternal(url);
  return { found: !!known };
});
H('pop:art', 'user', (id, show) => popcorn.art(id, !!show));
H('pop:site', 'user', () => shell.openExternal('https://mdblist.com/').then(() => true));

// TMDB: optional, the person's own key
const TM = require('./tmdb');
const tmdb = TM.make({ key: () => rd('settings.json', {}).tmdbKey || '', store: () => mem('tmdb.json'), save: () => flush('tmdb.json') });
const region = () => rd('settings.json', {}).tmdbRegion || 'HR';
/* Platform and collection of each title, from TMDB, loaded in the background and kept for 30 days. */
const infoQueue = new Set();
let infoRunning = false;
const infoFresh = id => { const e = mem('titleinfo.json')[id]; return !!e && e.region === region() && Date.now() - e.at < 30 * 864e5; };
async function infoWork() {
  if (infoRunning) return;
  infoRunning = true;
  let n = 0, bad = 0, batch = {};
  const tell = () => { if (Object.keys(batch).length) { send('info', batch); batch = {}; flush('titleinfo.json'); flush('tmdb.json'); } };
  try {
    for (const id of infoQueue) {
      if (!rd('settings.json', {}).tmdbKey) break;
      try {
        const e = { ...(await tmdb.info(id, region())), region: region(), at: Date.now() };
        mem('titleinfo.json')[id] = batch[id] = e; bad = 0;
      } catch (e) { if (++bad >= 5 || /API key/.test(e.message)) { send('info-error', e.message); break; } await new Promise(r => setTimeout(r, 2000)); }
      infoQueue.delete(id);
      if (++n % 20 === 0) tell();
      await new Promise(r => setTimeout(r, 80));
    }
  } finally { infoRunning = false; tell(); }
}
H('info:get', 'user', ids => {
  const out = {}, hasKey = !!rd('settings.json', {}).tmdbKey;
  for (const id of Array.isArray(ids) ? ids.slice(0, 20000) : []) {
    if (!/^tt\d{5,10}$/.test(String(id))) continue;
    if (mem('titleinfo.json')[id]) out[id] = mem('titleinfo.json')[id];      // an older entry is shown while it is renewed
    if (hasKey && !infoFresh(id)) infoQueue.add(id);
  }
  if (infoQueue.size) infoWork();
  return { info: out, hasKey, region: region() };
});
H('collection:get', 'user', async id => { const c = await tmdb.collection(id); flush('tmdb.json'); return c; });
H('coming:list', 'user', async (tab, month) => {
  const r = tab === 'cinemas' ? await tmdb.cinemas(region()) : tab === 'premieres' ? await tmdb.premieres() : await tmdb.calendar(String(month), region());
  flush('tmdb.json'); return r;
});
H('coming:open', 'user', (show, id) => {
  if (!Number.isInteger(id) || id <= 0) throw new Error('Bad id');
  return shell.openExternal(`https://www.themoviedb.org/${show ? 'tv' : 'movie'}/${id}`).then(() => true);
});
H('coming:missing', 'user', async sid => {
  getServer(sid);
  const shows = (scans.get(sid) || []).filter(i => i.type === 'show'), rows = [];
  let skipped = 0;
  for (const it of shows) {
    const meta = metaOf(sid, it), info = meta && meta.imdbId ? await tmdb.series(meta.imdbId) : null;
    if (!info) { skipped++; continue; }
    rows.push({ id: it.id, title: it.title, next: info.next, ...TM.missing(info, it._files.vids) });
  }
  flush('tmdb.json');
  return { rows: rows.sort((a, b) => a.title.localeCompare(b.title)), skipped };
});

// Assist: manual search and choice (admin only). Choices are stored per library item and survive rescans.
H('meta:search', 'admin', async args => {
  const r = await popcorn.search(args || {});
  // MDBList's search has no pictures: with a TMDB key they are added, without one the list is text only
  if (rd('settings.json', {}).tmdbKey) {
    await Promise.all(r.results.slice(0, 10).map(async x => { try { x.poster = await tmdb.poster(x.imdbId); } catch { /* the title is enough to choose by */ } }));
    flush('tmdb.json');
  }
  return r;
});
H('meta:assign', 'admin', async (sid, itemId, imdbId) => {
  const it = (scans.get(sid) || []).find(i => i.id === itemId);
  const meta = { ...(await popcorn.details(imdbId, it && it.type)), manual: true };
  mem('overrides.json')[ovKey(sid, itemId)] = meta; flush('overrides.json');
  return meta;
});
// Cast and director: fetched once per title when its menu is opened, then kept in the cache.
H('meta:more', 'user', async (sid, itemId) => {
  const it = (scans.get(sid) || []).find(i => i.id === itemId);
  if (!it) throw new Error('Title not found. Rescan and try again.');
  const meta = metaOf(sid, it);
  // cast and director are not in MDBList: they come from TMDB when there is a key for it
  if (!meta || !meta.imdbId || (meta.cast && meta.cast.length) || meta.castTried || !rd('settings.json', {}).tmdbKey) return meta;
  const c = await tmdb.credits(meta.imdbId); flush('tmdb.json');
  const extra = { ...(c || {}), full: true, castTried: true };
  const ov = mem('overrides.json'), cache = mem('cache.json');
  if (ov[ovKey(sid, itemId)]) { Object.assign(ov[ovKey(sid, itemId)], extra); flush('overrides.json'); }
  else if (cache[cacheKey(it)]) { Object.assign(cache[cacheKey(it)], extra); flush('cache.json'); }
  return metaOf(sid, it);
});
H('meta:imdb', 'user', id => {
  if (!/^tt\d{5,10}$/.test(String(id))) throw new Error('Bad IMDb id');
  return shell.openExternal('https://www.imdb.com/title/' + id + '/').then(() => true);
});
H('meta:reset', 'admin', async (sid, itemId) => {
  const it = (scans.get(sid) || []).find(i => i.id === itemId);
  delete mem('overrides.json')[ovKey(sid, itemId)]; flush('overrides.json');
  if (it) { delete mem('matches.json')[cacheKey(it)]; flush('matches.json'); delete mem('cache.json')[cacheKey(it)]; flush('cache.json'); const token = crypto.randomBytes(4).toString('hex'); enrichToken.set(sid, token); enrich(sid, [it], token); }
  return true;
});

H('lib:cancel', 'user', id => {
  const j = scanJobs.get(id); if (j) j.stop = true;
  enrichToken.set(id, 'stopped'); probeToken.set(id, 'stopped');
  return true;
});
const stale = new Set();       // servers whose files were changed since their last scan
H('lib:scan', 'user', async (id, force) => {
  const s = getServer(id);
  if (force || !scans.has(id) || stale.has(id)) {
    stale.delete(id);
    const old = scanJobs.get(id); if (old) old.stop = true;
    const job = { stop: false }; scanJobs.set(id, job);
    try { scans.set(id, await scanServer(s, job)); }
    catch (e) { if (e.cancelled || job.stop) return { cancelled: true }; throw e; }
    finally { if (scanJobs.get(id) === job) scanJobs.delete(id); }
  }
  const items = scans.get(id), admin = session.role === 'admin';
  const out = items.map(({ _probe, fileSubs, probeFail, _files, _dir, ...it }) => ({ ...it, ...alangInfo(id, it), meta: metaOf(id, it),
    ...(admin ? { loc: _dir ? { kind: 'folder', path: _dir, vids: _files.vids.length, n: _files.vids.length + _files.subs.length } : { kind: 'files', path: _files.vids[0], vids: _files.vids.length, n: _files.vids.length + _files.subs.length } } : {}) }));
  const token = crypto.randomBytes(4).toString('hex');
  enrichToken.set(id, token); probeToken.set(id, token);
  enrich(id, items, token);
  probeRun(s, items, token);
  return { items: out, perms: permsOf.get(id) || null, ...myLangs() };
});

/* ---------- audio language: read from the file, or stated by hand ---------- */
// audlang.json holds the language an admin says a title's audio is in (a key from langs.js), for files whose audio track has no language tag.
const alangInfo = (sid, it) => {
  const by = LG.legacy(mem('audlang.json')[ovKey(sid, it.id)] || null) || null;
  return { alang: [...new Set([...(it.alang || []), ...(by ? [by] : [])])], alangOv: by };
};
H('audio:set', 'admin', (sid, id, lang) => {
  const it = itemOf(sid, id), al = mem('audlang.json'), k = ovKey(sid, id);
  if (LG.known(lang)) al[k] = lang; else delete al[k];
  flush('audlang.json'); return alangInfo(sid, it);
});

/* ---------- rename / move / delete (admin) ---------- */
// Everything is done through one small interface so direct NFS and a mounted drive behave the same. Paths are relative to the scanned folder.
const segs = rel => {
  const a = String(rel || '').split('/').filter(Boolean);
  if (a.some(x => x === '.' || x === '..' || /[\\\0]/.test(x))) throw new Error('Bad path');
  return a;
};
const parentOf = rel => { const a = segs(rel); const n = a.pop(); return [a.join('/'), n]; };
async function withFs(s, fn) {
  if (s.mode === 'nfs') {
    const p = nfsP(s), root = await nfsc.mountRoot(p), c = await nfsc.openNfs(p);
    try {
      const base = await nfsc.descend(c, root, s.subdir);
      const dirFh = async rel => { let fh = base; for (const x of segs(rel)) fh = (await c.lookup(fh, x)).fh; return fh; };
      const stat = async rel => {
        const [d, n] = parentOf(rel);
        try { const at = (await c.lookup(await dirFh(d), n)).attrs; return at ? entry(n, at) : null; } catch (e) { if (e.nfs === 2) return null; throw e; }
      };
      const entry = (name, at) => ({ name, type: at.type === 2 ? 'dir' : at.type === 1 ? 'file' : at.type === 5 ? 'link' : 'other', size: at.size, mtime: at.mtime, mode: at.mode });
      const modeOf = async (rel, dflt) => { const at = rel ? await stat(rel) : null; return at ? at.mode & 0o777 : dflt; };
      return await fn({
        rename: async (from, to) => { const [fd, fn_] = parentOf(from), [td, tn] = parentOf(to); await c.rename(await dirFh(fd), fn_, await dirFh(td), tn); },
        readFile: async rel => { const [d, n] = parentOf(rel); const r = await c.lookup(await dirFh(d), n); return c.readRange(r.fh, 0, Math.min(r.attrs.size, 1 << 22)); },
        removeDir: async rel => { const [d, n] = parentOf(rel); await c.rmdir(await dirFh(d), n); },
        removeFile: async rel => { const [d, n] = parentOf(rel); await c.remove(await dirFh(d), n); },
        removeTree: async rel => { const [d, n] = parentOf(rel); await c.rmTree(await dirFh(d), n); },
        writeFile: async (rel, buf) => { const [d, n] = parentOf(rel); await c.createFile(await dirFh(d), n, buf); },
        canWrite: async rel => (await c.access(await dirFh(rel))).write,
        exists: async rel => { const [d, n] = parentOf(rel); try { await c.lookup(await dirFh(d), n); return true; } catch (e) { if (e.nfs === 2) return false; throw e; } },
        list: async rel => (await c.list(await dirFh(rel))).filter(e => e.attrs).map(e => entry(e.name, e.attrs)),
        stat,
        mkdir: async (rel, like) => { const [d, n] = parentOf(rel); await c.mkdir(await dirFh(d), n, (await modeOf(like, 0o755)) | 0o700); },
        copyFile: async (from, to, onBytes, check) => { const [d, n] = parentOf(to); await c.copyFile(await dirFh(from), await dirFh(d), n, (await modeOf(from, 0o644)) | 0o600, onBytes, check); },
        free: async () => (await c.fsstat(base)).avail,
        reader: async rel => { const [d, n] = parentOf(rel); const r = await c.lookup(await dirFh(d), n); return { read: (off, len) => c.readRange(r.fh, off, len, 32768, 16) }; },
        writer: async rel => { const [d, n] = parentOf(rel); return c.openWriter(await dirFh(d), n, 0o644); }
      });
    } finally { c.close(); }
  }
  const root = rootOf(s), at = rel => path.join(root, ...segs(rel));
  const entry = (name, st) => ({ name, type: st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : 'other', size: st.size, mtime: Math.floor(st.mtimeMs / 1000) });
  return fn({
    caseInsensitive: process.platform === 'win32',
    rename: (from, to) => fs.promises.rename(at(from), at(to)),
    readFile: rel => fs.promises.readFile(at(rel)),
    removeDir: rel => fs.promises.rmdir(at(rel)),
    removeFile: rel => fs.promises.unlink(at(rel)),
    removeTree: rel => fs.promises.rm(at(rel), { recursive: true }),
    writeFile: (rel, buf) => fs.promises.writeFile(at(rel), buf, { flag: 'wx' }),
    canWrite: rel => fs.promises.access(at(rel), fs.constants.W_OK).then(() => true, () => false),
    exists: rel => fs.promises.access(at(rel)).then(() => true, () => false),
    list: async rel => {
      const names = await fs.promises.readdir(at(rel)), out = [];
      for (const n of names) { try { out.push(entry(n, await fs.promises.lstat(path.join(at(rel), n)))); } catch { /* vanished or unreadable */ } }
      return out;
    },
    stat: rel => fs.promises.lstat(at(rel)).then(st => entry(baseOf(rel), st), e => { if (e.code === 'ENOENT') return null; throw e; }),
    mkdir: rel => fs.promises.mkdir(at(rel)),
    copyFile: async (from, to, onBytes, check) => {
      const { pipeline } = require('stream/promises'), { Transform } = require('stream');
      let stop = null;
      const count = new Transform({ transform(chunk, _e, cb) { try { if (check) check(); if (onBytes) onBytes(chunk.length); cb(null, chunk); } catch (e) { stop = e; cb(e); } } });
      try { await pipeline(fs.createReadStream(at(from)), count, fs.createWriteStream(at(to), { flags: 'wx' })); } catch (e) { throw stop || e; }
    },
    free: async () => { const x = await fs.promises.statfs(root); return x.bavail * x.bsize; },
    reader: rel => tx.pc(root).reader(rel),
    writer: rel => tx.pc(root).writer(rel)
  });
}
const itemOf = (sid, id) => {
  const it = (scans.get(sid) || []).find(i => i.id === id);
  if (!it) throw new Error('This title is not in the last scan. Press Rescan and try again.');
  return it;
};
const needWrite = sid => { const p = permsOf.get(sid); if (p && !p.write) throw new Error('This server is read-only for this PC (' + (p.how === 'nfs' ? 'export is ro or the UID/GID has no write access' : 'mounted read-only') + ').'); };
const dirOf = p => p.slice(0, p.lastIndexOf('/') + 1 > 0 ? p.lastIndexOf('/') : 0);
const baseOf = p => p.slice(p.lastIndexOf('/') + 1);
const join = (d, n) => (d ? d + '/' + n : n);

/* ---------- File Manager (admin) ---------- */
const fsops = require('./fsops.js'), journal = require('./journal.js'), tidy = require('./tidy.js');
// the log is a convenience: failing to write it never fails the change itself
const note = async (f, action, text, undo) => { try { await journal.add(f, { by: session ? session.name : '', action, text, undo }); } catch (e) { console.error('activity log', e.message); } };
const short = list => (list.length === 1 ? list[0].split('/').pop() : list.length + ' items');
const moveSteps = moves => moves.map(([a, b]) => ['move', a, b]);
// Files moved: carry the Assist choice, stated audio language and cached media info to the new paths, and keep the last scan usable.
function movedFiles(sid, pairs) {
  const to = p => { for (const [a, b] of pairs) if (p === a || p.startsWith(a + '/')) return b + p.slice(a.length); return p; };
  for (const it of scans.get(sid) || []) {
    const old = it.id;
    it._files.vids = it._files.vids.map(to); it._files.subs = it._files.subs.map(to); if (it._dir) it._dir = to(it._dir);
    if (it.type !== 'movie' || !it._files.vids.length) continue;
    const id = sc.md5('movie|' + it._files.vids[0]);
    if (id === old) continue;
    for (const f of ['overrides.json', 'audlang.json']) { const o = mem(f), k = ovKey(sid, old); if (o[k]) { o[ovKey(sid, id)] = o[k]; delete o[k]; flush(f); } }
    it.id = id;
  }
  const pc = mem('probe.json'), pre = sid + '|';
  for (const k of Object.keys(pc)) {
    if (!k.startsWith(pre)) continue;
    const [rel, ...rest] = k.slice(pre.length).split('|');
    if (to(rel) !== rel) { pc[pre + to(rel) + '|' + rest.join('|')] = pc[k]; delete pc[k]; }
  }
  flush('probe.json');
}
const tx = require('./transfers.js'), conv = require('./convert.js');
const toolDir = name => path.join(app.getPath('userData'), 'tools', name);
const jobDir = key => path.join(app.getPath('userData'), 'work', key);
// downloaded by NNES, or set through the environment (development and tests)
function extraTool(name, exe, env) {
  if (process.env[env]) return process.env[env];
  const p = path.join(toolDir(name), exe);
  return fs.existsSync(p) ? p : null;
}
const ffTools = () => { const ffmpeg = extraTool('ffmpeg', 'ffmpeg.exe', 'NNES_FFMPEG'), ffprobe = extraTool('ffmpeg', 'ffprobe.exe', 'NNES_FFPROBE'); return ffmpeg && ffprobe ? { ffmpeg, ffprobe } : null; };
const rmDir = d => fs.promises.rm(d, { recursive: true, force: true }).catch(() => {});

// download, convert on this PC, upload beside the original (or in its place, original to the Recycle bin)
async function convertJob(f, job, hooks) {
  const tools = ffTools();
  if (!tools) throw new Error('FFmpeg is not installed');
  const src = job.paths[0], at = src.includes('/') ? src.slice(0, src.lastIndexOf('/')) : '', name = src.split('/').pop();
  const stem = name.replace(/\.[^.]+$/, ''), made = stem + ' [EAC3].mkv', madeAt = journal.join(at, made), dir = jobDir(job.work);
  const e = await fsops.picked(f, src);
  fs.mkdirSync(path.join(dir, 'in'), { recursive: true }); fs.mkdirSync(path.join(dir, 'out'), { recursive: true });
  if (!job.uploading) {
    if (await f.exists(madeAt)) throw new Error('"' + made + '" already exists');
    const free = await tx.pc(dir).free().catch(() => null);
    if (free != null && free < e.size * 2.1) throw new Error('Not enough free space on this PC: converting needs about twice the size of the file');
    hooks.stage('Downloading', e.size);
    job.down = job.down || { sources: {} };
    await tx.send(f, tx.pc(path.join(dir, 'in')), [{ from: src, to: name, e }], job.down, { ...hooks, file: () => {} });
    hooks.stage('Converting', 1000);
    await conv.toEac3(tools, path.join(dir, 'in', name), path.join(dir, 'out', made), { cancelled: hooks.cancelled, at: x => hooks.at(Math.round(x * 1000)) });
    job.uploading = true; hooks.save();
  }
  const out = tx.pc(path.join(dir, 'out')), m = await out.stat(made);
  if (!m) { job.uploading = false; throw new Error('The converted file is gone. Press Resume to convert again.'); }
  hooks.stage('Uploading', m.size);
  await tx.send(out, f, [{ from: made, to: madeAt, e: m }], job, { ...hooks, file: () => {} });
  let text = `Converted ${name} to EAC3 as ${made}`;
  if (job.replace) {
    const binned = await fsops.trash(f, [src], session ? session.name : '');
    const final = journal.join(at, stem + '.mkv');
    await f.rename(madeAt, final);
    text = `Converted ${name} to EAC3 (original is in the Recycle bin)`;
    await note(f, 'recycle', 'Original moved to Recycle bin: ' + src, { bin: binned.binId });
  }
  await note(f, 'convert', text);
  await rmDir(dir);
}
// off until an admin of this PC reads the warning and accepts it
const TERMS = 1;
const torrentsOn = () => { const t = rd('settings.json', {}).torrents; return !!(t && t.terms === TERMS); };
const needTorrents = () => { if (!torrentsOn()) throw new Error('Torrent downloads are turned off. An admin can turn them on in Settings.'); };
H('torrents:set', 'admin', (on, accepted) => {
  const next = { ...rd('settings.json', {}) };
  if (on) {
    if (accepted !== true) throw new Error('Accept the warning to turn torrent downloads on');
    next.torrents = { terms: TERMS, at: new Date().toISOString(), by: session.name };
  } else {
    delete next.torrents;
    for (const j of transfers().view()) if (j.type === 'torrent' && (j.status === 'running' || j.status === 'queued')) transfers().stop(j.id);
  }
  wr('settings.json', next); return !!on;
});
async function torrentJob(job, hooks) {
  needTorrents();
  const aria = extraTool('aria2', 'aria2c.exe', 'NNES_ARIA2');
  if (!aria) throw new Error('aria2 is not installed');
  const dir = jobDir(job.work);
  hooks.stage('Downloading torrent', 0);
  await conv.fetchTorrent(aria, job.link, dir, { cancelled: hooks.cancelled, got: (a, b) => hooks.at(a, b) });
  const found = conv.keepMedia(dir);
  if (!found.length) { await rmDir(dir); throw new Error('The torrent had no video or subtitle files'); }
  transfers().add({ sid: job.sid, type: 'upload', local: found, dest: job.dest, cleanup: job.work, title: 'Upload ' + job.title.replace(/^Torrent /, '') });
}
let fmJob = null;          // one direct change at a time; long transfers go through the queue
const deleteTickets = new Map();
const overlaps = (a, b) => !a || !b || a === b || a.startsWith(b + '/') || b.startsWith(a + '/');
let queueObj = null;
function transfers() {
  return queueObj || (queueObj = tx.queue({
    load: () => { const s = mem('jobs.json'); return Array.isArray(s.list) ? s.list : []; },
    save: list => { mem('jobs.json').list = list; flush('jobs.json'); },
    notify: v => send('fm-queue', v),
    run: async (job, hooks) => {
      needWriteFor(job);
      if (job.type === 'torrent') return torrentJob(job, hooks);
      try {
        return await withFs(getServer(job.sid), async f => {
          if (job.type === 'convert') return convertJob(f, job, hooks);
          if (job.type === 'copy') {
            let total = 0;
            const r = await fsops.transfer(f, 'copy', job.paths, job.dest, job.withSubs, { progress: p => { if (!total) hooks.total(total = p.total); hooks.file(p.file); hooks.bytes(p.done - job.done); }, cancelled: hooks.cancelled });
            if (r.done.length) await note(f, 'copy', `Copied ${short(job.paths)} to ${job.dest || 'library root'}`);
            return { cancelled: r.cancelled };
          }
          if (job.type === 'upload') { const { src, picks } = await tx.localPicks(job.local, job.dest); await tx.send(src, f, picks, job, hooks); if (job.cleanup) await rmDir(jobDir(job.cleanup)); await note(f, 'upload', `Uploaded ${short(job.local.map(p => path.basename(p)))} to ${job.dest || 'library root'}`); }
          else {
            const picks = [];
            for (const p of job.paths) picks.push({ from: p, to: p.split('/').pop(), e: await fsops.picked(f, p) });
            await tx.send(f, tx.pc(job.localDir), picks, job, hooks);
            await note(f, 'download', 'Downloaded ' + short(job.paths));
          }
        });
      } finally { if (job.type !== 'download') stale.add(job.sid); }
    }
  }));
}
const needWriteFor = job => { if (job.type !== 'download') needWrite(job.sid); };
// a direct change must not pull the floor out from under a queued or running transfer
function freeOf(sid, touched) {
  for (const j of transfers().pending(sid)) {
    const used = j.type === 'torrent' ? [] : j.type === 'upload' ? j.local.map(p => (j.dest ? j.dest + '/' : '') + path.basename(p))
      : j.type === 'copy' ? [...j.paths, ...j.paths.map(p => (j.dest ? j.dest + '/' : '') + p.split('/').pop())] : j.paths;
    if (touched.some(t => used.some(u => overlaps(t, u)))) throw new Error('A transfer is using that item. Wait for it, or stop it first.');
  }
}
async function change(sid, label, run) {
  needWrite(sid);
  if (fmJob) throw new Error('Wait until the current file operation is finished');
  fmJob = label;
  try { return await withFs(getServer(sid), f => run(f)); }
  finally { fmJob = null; stale.add(sid); }       // the next look at the library reads the server again
}
const rels = paths => (Array.isArray(paths) ? paths : []).map(p => segs(p).join('/'));
H('fm:list', 'admin', (sid, dir) => withFs(getServer(sid), f => fsops.list(f, segs(dir).join('/'))));
H('fm:inspect', 'admin', (sid, paths, withSubs) => withFs(getServer(sid), async f => {
  const r = await fsops.inspect(f, rels(paths), !!withSubs);
  const ticket = crypto.randomBytes(8).toString('hex');
  deleteTickets.clear(); deleteTickets.set(ticket, { sid, paths: r.paths });
  return { ...r, ticket };
}));
H('fm:mkdir', 'admin', (sid, dir, name) => change(sid, 'New folder', async f => {
  const to = await fsops.mkdir(f, segs(dir).join('/'), name);
  await note(f, 'folder', 'New folder ' + to, { steps: [['mkdir', to]] });
  return to;
}));
H('fm:rename', 'admin', (sid, p, name, withSubs) => change(sid, 'Renaming', async f => {
  freeOf(sid, [segs(p).join('/')]);
  const moves = await fsops.rename(f, segs(p).join('/'), name, !!withSubs);
  movedFiles(sid, moves);
  await note(f, 'rename', `Renamed ${moves[0][0]} to ${moves[0][1].split('/').pop()}`, { steps: moveSteps(moves) });
  return moves.length;
}));
H('fm:transfer', 'admin', (sid, op, paths, dest, withSubs) => {
  if (op === 'move') return change(sid, 'Moving', async f => {
    freeOf(sid, rels(paths));
    const r = await fsops.transfer(f, 'move', rels(paths), segs(dest).join('/'), !!withSubs);
    movedFiles(sid, r.done);
    await note(f, 'move', `Moved ${short(r.done.map(m => m[0]))} to ${segs(dest).join('/') || 'library root'}`, { steps: moveSteps(r.done) });
    return { count: r.done.length, links: r.links };
  });
  if (op !== 'copy') throw new Error('Unknown operation');
  needWrite(sid);
  const p = rels(paths);
  return { queued: transfers().add({ sid, type: 'copy', paths: p, dest: segs(dest).join('/'), withSubs: !!withSubs, title: 'Copy ' + (p.length === 1 ? p[0].split('/').pop() : p.length + ' items') }) };
});
// a removed, unfinished upload or download must not leave hidden half-files behind
async function dropPartials(job) {
  if (job.status === 'done') return;
  if (job.work || job.cleanup) await rmDir(jobDir(job.work || job.cleanup));
  if (!job.sources) return;
  const clean = async f => { for (const to of Object.keys(job.sources)) if (await f.stat(to + fsops.PART)) await f.removeFile(to + fsops.PART); };
  try { if (job.type === 'download') await clean(tx.pc(job.localDir)); else await withFs(getServer(job.sid), clean); } catch { /* server away: the .nnespart file stays, hidden */ }
}
H('fm:pick', 'admin', async kind => {
  const r = await dialog.showOpenDialog(win, kind === 'folder' ? { title: 'Upload folders', properties: ['openDirectory', 'multiSelections'] }
    : { title: 'Upload videos and subtitles', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos and subtitles', extensions: ['mkv', 'mp4', 'avi', 'm4v', 'mov', 'wmv', 'ts', 'webm', 'srt', 'sub', 'ass', 'ssa', 'vtt'] }] });
  return r.canceled ? [] : r.filePaths;
});
H('fm:upload', 'admin', async (sid, local, dest) => {
  needWrite(sid);
  const list = (Array.isArray(local) ? local : []).map(String).filter(Boolean), to = segs(dest).join('/');
  await tx.localPicks(list, to);        // refuse the wrong kind of file at once
  return transfers().add({ sid, type: 'upload', local: list, dest: to, title: 'Upload ' + (list.length === 1 ? path.basename(list[0]) : list.length + ' items') });
});
H('fm:download', 'admin', async (sid, paths, withSubs) => {
  const r = await dialog.showOpenDialog(win, { title: 'Download to', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return null;
  const p = await withFs(getServer(sid), async f => (await fsops.inspect(f, rels(paths), !!withSubs)).paths);
  return transfers().add({ sid, type: 'download', paths: p, localDir: r.filePaths[0], title: 'Download ' + (p.length === 1 ? p[0].split('/').pop() : p.length + ' items') });
});
H('fm:tools', 'admin', () => ({ torrents: torrentsOn(), ffmpeg: !!ffTools(), aria2: !!extraTool('aria2', 'aria2c.exe', 'NNES_ARIA2') }));
H('fm:getTool', 'admin', async name => { if (name === 'aria2') needTorrents(); await tools.installExtra(name, toolDir(name)); return true; });
H('fm:convert', 'admin', async (sid, paths, replace) => {
  needWrite(sid);
  if (!ffTools()) throw new Error('FFmpeg is not installed');
  const list = rels(paths).filter(p => sc.VID.test(p));
  if (!list.length) throw new Error('Select at least one video');
  await withFs(getServer(sid), async f => { for (const p of list) await fsops.picked(f, p); });
  for (const p of list) transfers().add({ sid, type: 'convert', paths: [p], replace: !!replace, work: crypto.randomBytes(8).toString('hex'), title: 'Convert ' + p.split('/').pop() });
  return list.length;
});
H('fm:pickTorrent', 'admin', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a torrent file', properties: ['openFile'], filters: [{ name: 'Torrent', extensions: ['torrent'] }] });
  return r.canceled ? null : r.filePaths[0];
});
H('fm:torrent', 'admin', (sid, text, dest) => {
  needTorrents();
  needWrite(sid);
  if (!extraTool('aria2', 'aria2c.exe', 'NNES_ARIA2')) throw new Error('aria2 is not installed');
  const s = conv.source(text), work = crypto.randomBytes(8).toString('hex');
  let link = s.link;
  if (!/^magnet:/i.test(link)) { const keep = jobDir(work + '.torrent'); fs.mkdirSync(path.dirname(keep), { recursive: true }); fs.copyFileSync(link, keep); link = keep; }     // the original may be moved away
  return transfers().add({ sid, type: 'torrent', link, dest: segs(dest).join('/'), work, title: 'Torrent ' + s.name });
});
H('fm:queue', 'admin', () => transfers().view());
H('fm:job', 'admin', async (act, id) => {
  if (act === 'clear') transfers().clear();
  else if (act === 'stop' || act === 'resume') transfers()[act](id);
  else if (act === 'remove') await dropPartials(transfers().remove(id));
  return transfers().view();
});
// deleting needs the ticket of the list the person was just shown
H('fm:delete', 'admin', (sid, ticket, permanent) => {
  const t = deleteTickets.get(ticket);
  if (!t || t.sid !== sid) throw new Error('Select the items and press Delete again');
  deleteTickets.delete(ticket);
  return change(sid, 'Deleting', async f => {
    freeOf(sid, t.paths);
    const done = permanent ? await fsops.remove(f, t.paths) : await fsops.trash(f, t.paths, session.name);
    await note(f, permanent ? 'delete' : 'recycle', `${permanent ? 'Deleted permanently' : 'Moved to Recycle bin'}: ${done.join(', ')}`, done.binId ? { bin: done.binId } : null);
    return done.length;
  });
});
H('fm:bin', 'admin', sid => withFs(getServer(sid), f => fsops.binList(f)));
H('fm:restore', 'admin', (sid, id, n) => change(sid, 'Restoring', async f => {
  const to = await fsops.restore(f, id, n); await note(f, 'restore', 'Restored ' + to); return to;
}));
H('fm:purge', 'admin', (sid, id, n) => change(sid, 'Deleting', async f => {
  await fsops.purge(f, id, n); await note(f, 'delete', id ? 'Deleted one item from the Recycle bin' : 'Emptied the Recycle bin');
}));
H('fm:log', 'admin', sid => withFs(getServer(sid), f => journal.list(f)));
H('fm:undo', 'admin', (sid, id) => change(sid, 'Undo', async f => {
  const pending = transfers().pending(sid);
  if (pending.length) throw new Error('Wait for the transfers to finish before using Undo');
  const r = await journal.undo(f, id);
  movedFiles(sid, r.moves);
  await note(f, 'undo', 'Undid: ' + r.text);
  return r.text;
}));
/* ---- batch rename and tidy up ---- */
const scanOf = sid => { const items = scans.get(sid); if (!items || stale.has(sid)) throw new Error('Reading the library first'); return items; };
const metaFor = sid => it => metaOf(sid, it);
// every row is applied completely or not at all; one bad row does not stop the others
async function applyRows(sid, f, rows) {
  const steps = [], errors = [];
  for (const row of rows) {
    try { const s = await row.steps(); freeOf(sid, s.map(x => x[1])); steps.push(...await journal.run(f, s)); }
    catch (e) { errors.push(row.label + ': ' + e.message); }
  }
  return { steps, errors };
}
H('fm:renamePlan', 'admin', (sid, dir, template) => tidy.renameRows(scanOf(sid), metaFor(sid), segs(dir).join('/'), String(template || '')));
H('fm:renameApply', 'admin', (sid, rows) => change(sid, 'Batch rename', async f => {
  const items = scanOf(sid);
  const r = await applyRows(sid, f, (Array.isArray(rows) ? rows : []).map(x => { const it = items.find(i => i.id === x.id && i.type === 'movie'); return { label: String(x.name), steps: () => { if (!it) throw new Error('no longer in the library'); return tidy.renameSteps(f, it, x.name); } }; }));
  const count = rows.length - r.errors.length;
  movedFiles(sid, journal.movesOf(r.steps));
  if (r.steps.length) await note(f, 'batch', `Batch renamed ${count} movie(s)`, { steps: r.steps });
  return { count, errors: r.errors };
}));
H('fm:tidyPlan', 'admin', (sid, dir) => withFs(getServer(sid), f => tidy.tidyPlan(f, segs(dir).join('/'), scanOf(sid), metaFor(sid))));
H('fm:tidyApply', 'admin', (sid, dir, pick) => change(sid, 'Tidy up', async f => {
  const at = segs(dir).join('/'), plan = await tidy.tidyPlan(f, at, scans.get(sid) || [], metaFor(sid));        // planned again: only what is still true is done
  const want = k => new Set(Array.isArray(pick && pick[k]) ? pick[k] : []);
  const l = want('loose'), e = want('empty'), o = want('leftover');
  const r = await applyRows(sid, f, [...plan.loose.filter(x => l.has(x.path)).map(x => ({ label: x.name, steps: async () => tidy.looseSteps(at, x) })),
    ...plan.empty.filter(x => e.has(x.path)).map(x => ({ label: x.path, steps: async () => tidy.emptySteps(x) }))]);
  movedFiles(sid, journal.movesOf(r.steps));
  if (r.steps.length) await note(f, 'tidy', 'Tidied up ' + (at || 'library root'), { steps: r.steps });
  const bin = plan.leftover.filter(x => o.has(x.path)).map(x => x.path);
  if (bin.length) {
    try { freeOf(sid, bin); const done = await fsops.trash(f, bin, session.name); await note(f, 'recycle', 'Moved to Recycle bin: ' + done.join(', '), { bin: done.binId }); }
    catch (err) { r.errors.push(err.message); }
  }
  return { errors: r.errors };
}));

/* ---------- Play ---------- */
// Direct NFS: NNES reads the file itself and serves it to the player on 127.0.0.1 (see stream.js), so neither a Windows NFS client
// nor VLC's own NFS plugin is needed. Mount mode: the player opens the file on the mapped drive.
const streams = require('./stream').make(line => { try { const f = path.join(app.getPath('userData'), 'stream.log'); if (isFile(f) && fs.statSync(f).size > 200000) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, new Date().toISOString() + ' ' + line + '\n'); } catch { /* logging is best effort */ } });
const isFile = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
function findPlayer() {
  const set = rd('settings.json', {});
  if (set.playerPath && isFile(set.playerPath)) return { path: set.playerPath, kind: /vlc/i.test(path.basename(set.playerPath)) ? 'vlc' : 'custom', name: path.basename(set.playerPath).replace(/\.exe$/i, '') };
  const c = [];
  if (process.platform === 'win32') for (const b of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramW6432, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) { if (b) c.push(path.join(b, 'VideoLAN', 'VLC', 'vlc.exe')); }
  else if (process.platform === 'darwin') c.push('/Applications/VLC.app/Contents/MacOS/VLC');
  else c.push('/usr/bin/vlc', '/usr/local/bin/vlc', '/snap/bin/vlc');
  const hit = c.find(isFile);
  return hit ? { path: hit, kind: 'vlc', name: 'VLC' } : null;
}
async function nfsSource(s, rel) {
  const c = await nfsc.openNfs(nfsP(s));
  try {
    const resolve = async () => { const root = await nfsc.mountRoot(nfsP(s)); let fh = await nfsc.descend(c, root, s.subdir); for (const x of segs(rel)) fh = (await c.lookup(fh, x)).fh; return fh; };
    let fh = (nfsFhs.get(s.id) || new Map()).get(rel), a;
    if (fh) { try { a = await c.attrs(fh); } catch { fh = null; } }      // stale handle: look the path up again
    if (!fh) { fh = await resolve(); a = await c.attrs(fh); }
    return { size: a.size, read: (o, l) => c.readRange(fh, o, l, 32768, 32), close: () => c.close() };
  } catch (e) { c.close(); throw e; }
}
const subsFor = (it, rel) => {
  const base = baseOf(rel).replace(/\.[^.]+$/, '').toLowerCase();
  return (it._files.vids.length === 1 ? it._files.subs : it._files.subs.filter(p => baseOf(p).toLowerCase().includes(base))).slice(0, 6);
};
H('play:status', 'user', () => { const p = findPlayer(); return p ? { found: true, name: p.name, path: p.path } : { found: false }; });
H('play:files', 'user', (sid, id) => {
  const it = itemOf(sid, id);
  return { title: it.title, type: it.type, files: it._files.vids.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map(rel => ({ rel, name: baseOf(rel) })) };
});
H('play:open', 'user', async (sid, id, rel) => {
  const s = getServer(sid), it = itemOf(sid, id);
  if (!it._files.vids.includes(rel)) throw new Error('That file does not belong to this title');
  const player = findPlayer();
  let target, subs = [];
  if (s.mode === 'nfs') {
    await streams.start();
    const mk = r => streams.url({ open: () => nfsSource(s, r), mime: require('./stream').mimeOf(r) }, baseOf(r));
    target = mk(rel); subs = subsFor(it, rel).map(mk);
  } else target = path.join(rootOf(s), ...segs(rel));
  // Only when the admin chose "mapped drive" in Settings > Play mode, and the server has a drive filled in
  const viaDrive = s.mode === 'nfs' && s.playRoot && rd('settings.json', {}).playMode === 'drive';
  if (viaDrive) { target = path.join(s.playRoot, s.subdir || '', ...segs(rel)); subs = []; }
  if (!player) return { started: false, reason: 'noplayer', mode: viaDrive || isLocalFs(s) ? 'mount' : 'nfs', link: s.mode === 'nfs' && !viaDrive ? target : null };
  // VLC can load external subtitles from several URLs at once; other players get just the video
  const args = player.kind === 'vlc' && subs.length ? [target, '--input-slave=' + subs.join('#')] : [target];
  const child = require('child_process').spawn(player.path, args, { detached: true, stdio: 'ignore', windowsHide: false });
  child.on('error', () => {}); child.unref();
  return { started: true, player: player.name };
});
H('play:default', 'user', async (sid, id, rel) => {      // mount mode only: let Windows pick the program
  const s = getServer(sid), it = itemOf(sid, id);
  if (!isLocalFs(s) || !it._files.vids.includes(rel)) throw new Error('Not available for this server');
  const err = await shell.openPath(path.join(rootOf(s), ...segs(rel)));
  if (err) throw new Error(err);
  return true;
});
H('play:choose', 'admin', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose your video player', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }, { name: 'All files', extensions: ['*'] }] : [] });
  if (r.canceled || !r.filePaths[0]) return null;
  wr('settings.json', { ...rd('settings.json', {}), playerPath: r.filePaths[0] });
  return findPlayer();
});
H('play:copy', 'user', text => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/s\/[0-9a-f]{32}\/[^/\s]+$/.test(String(text))) throw new Error('Nothing to copy');
  clipboard.writeText(String(text)); return true;
});
H('play:getvlc', 'user', () => shell.openExternal('https://www.videolan.org/vlc/').then(() => true));
app.on && app.on('will-quit', () => streams.stop());

/* ---------- Subtitle finder (OpenSubtitles.com) ---------- */
// Searching is free. Only /download costs quota, so downloads happen only when an admin clicks one, are counted here, and the server's own
// "remaining" figure wins when it is known. With a signed-in account the limit is the account's (free: 20 a day) instead of the API key's.
const OS = require('./opensubs');
async function localSource(s, rel) {
  const fh = await fs.promises.open(path.join(rootOf(s), ...segs(rel)), 'r'), st = await fh.stat();
  return { size: st.size, read: async (o, l) => { const b = Buffer.alloc(l), { bytesRead } = await fh.read(b, 0, l, o); return b.subarray(0, bytesRead); }, close: () => fh.close() };
}
const openSource = (s, rel) => s.mode === 'nfs' ? nfsSource(s, rel) : localSource(s, rel);
const subDay = () => new Date().toISOString().slice(0, 10);
const isSigned = set => !!(set.osToken && set.osToken.exp > Date.now()) || !!set.osPassEnc;
// One counter per identity: the API key (anonymous) and each signed-in account have separate daily quotas on OpenSubtitles' side.
function subState() {
  const set = rd('settings.json', {}), u = mem('subq.json'), who = isSigned(set) ? String(set.osUser || '').toLowerCase() : '';
  if (u.day !== subDay()) { for (const k of Object.keys(u)) delete u[k]; u.day = subDay(); u.by = {}; }
  u.by = u.by || {};
  const s = u.by[who] || (u.by[who] = { used: 0, remaining: null, resetAt: null });
  if (s.resetAt && Date.parse(s.resetAt) <= Date.now()) { s.used = 0; s.remaining = null; s.resetAt = null; }
  return s;
}
function subQuota() {
  const set = rd('settings.json', {}), u = subState(), signed = isSigned(set);
  const limit = Math.max(1, parseInt(set.osLimit, 10) || (signed ? 20 : 5));
  const left = Math.max(0, Math.min(limit - u.used, u.remaining == null ? Infinity : u.remaining));
  return { used: u.used, limit, left, serverLeft: u.remaining, resetAt: u.resetAt, signedIn: signed, user: set.osUser || '', state: left <= 0 ? 'exhausted' : 'ok' };
}
function osClient() {
  const set = rd('settings.json', {});
  if (!set.osKey) throw new Error('Add your OpenSubtitles API key in Settings first.');
  const log = line => { try { const f = path.join(app.getPath('userData'), 'opensubs.log'); if (isFile(f) && fs.statSync(f).size > 100000) fs.renameSync(f, f + '.old'); fs.appendFileSync(f, new Date().toISOString() + ' ' + line + '\n'); } catch { /* logging is best effort */ } };
  const c = OS.make({ apiKey: set.osKey, version: require('./package.json').version, base: process.env.NNES_OS_BASE || undefined, log });
  if (set.osToken && set.osToken.baseUrl) c.useHost(set.osToken.baseUrl);
  return c;
}
function saveToken(r) { const set = rd('settings.json', {}); set.osToken = { token: r.token, baseUrl: r.baseUrl, exp: Date.now() + 23 * 3600e3 }; wr('settings.json', set); }
const canRemember = () => !!(safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable());
async function osToken(c) {            // the login token lasts about a day; renew it from the remembered password if there is one
  const set = rd('settings.json', {});
  if (set.osToken && set.osToken.exp > Date.now() + 60000) return set.osToken.token;
  if (set.osUser && set.osPassEnc && canRemember()) {
    let pw; try { pw = safeStorage.decryptString(Buffer.from(set.osPassEnc, 'base64')); } catch { throw new Error('The remembered OpenSubtitles password cannot be read. Sign in again in Settings.'); }
    try { const r = await c.login(set.osUser, pw); saveToken(r); return r.token; }
    catch (e) { throw new Error('Signing in to OpenSubtitles failed: ' + e.message + ' Sign in again in Settings.'); }
  }
  return null;                          // anonymous: counts against the API key's own (smaller) limit
}
const noteQuota = (st, r) => { if (r.remaining != null) st.remaining = r.remaining; if (r.resetAt) st.resetAt = r.resetAt; flush('subq.json'); };

/* ---------- subtitle translation (Microsoft Translator, the person's own key) ---------- */
const tr = require('./translate');
const trMonth = () => new Date().toISOString().slice(0, 7);
const trUsed = () => { const u = rd('translate.json', {}); return u.month === trMonth() ? u.used : 0; };
let trBusy = false;
H('translate:status', 'admin', () => ({ hasKey: !!rd('settings.json', {}).trKey, used: trUsed(), limit: tr.FREE, targets: tr.TARGETS }));
H('translate:run', 'admin', async (sid, rel, to) => {
  const set = rd('settings.json', {});
  if (!set.trKey) throw new Error('Add your Microsoft Translator key in Settings first.');
  if (!tr.TARGETS.some(t => t[0] === to)) throw new Error('Unknown language');
  const s = rd('servers.json', []).find(x => x.id === sid);
  const path_ = segs(rel).join('/');
  if (!s || !/\.srt$/i.test(path_)) throw new Error('Select one .srt subtitle');
  needWrite(sid);
  if (trBusy) throw new Error('Another translation is still running');
  const out = join(dirOf(path_), tr.nameFor(baseOf(path_), to));
  trBusy = true;
  try {
    const data = await withFs(s, async f => { if (await f.exists(out)) throw new Error('"' + baseOf(out) + '" already exists. Rename or delete it first.'); return f.readFile(path_); });
    const cues = tr.parseSrt(OS.decodeSub(data));
    if (!cues.length) throw new Error('No subtitle lines were found in this file');
    const size = tr.sizeOf(cues);
    if (trUsed() + size > tr.FREE) throw new Error(`This needs ${size.toLocaleString('en')} characters, and only ${Math.max(0, tr.FREE - trUsed()).toLocaleString('en')} of this month's free allowance are left.`);
    const done = await tr.translate({ cues, to, key: set.trKey, region: set.trRegion,
      count: n => wr('translate.json', { month: trMonth(), used: trUsed() + n }), progress: (i, of) => send('translate-progress', { i, of }) });
    await withFs(s, async f => { await f.writeFile(out, Buffer.from('\ufeff' + tr.buildSrt(done), 'utf8')); await note(f, 'translate', `Translated ${baseOf(path_)} to ${baseOf(out)}`); });
    return { name: baseOf(out), used: trUsed(), chars: size };
  } finally { trBusy = false; }
});

H('sub:status', 'admin', () => { const set = rd('settings.json', {}); return { configured: !!set.osKey, quota: subQuota(), canRemember: canRemember(), remembered: !!set.osPassEnc, user: set.osUser || '' }; });
H('sub:test', 'admin', async () => {          // free: no download is spent
  const key = rd('settings.json', {}).osKey || '', c = osClient();
  const fp = { length: key.length, starts: key.slice(0, 2), ends: key.slice(-2), odd: /[^A-Za-z0-9]/.test(key) };    // enough to compare with the consumer page, not enough to use
  let token, r;
  try { token = await osToken(c); r = await c.check(token); } catch (e) { e.message += ` (stored key: ${fp.length} characters, starts "${fp.starts}", ends "${fp.ends}"${fp.odd ? ', contains characters other than letters and digits' : ''})`; throw e; }
  if (r.user && r.user.remaining != null) { const st = subState(); st.remaining = r.user.remaining; flush('subq.json'); }
  return { ...r, signedIn: !!token, fp, quota: subQuota() };
});
H('sub:login', 'admin', async (user, pw, remember) => {
  user = String(user || '').trim(); pw = String(pw || '');
  if (!user || !pw) throw new Error('Enter your OpenSubtitles user name and password');
  const r = await osClient().login(user, pw), set = rd('settings.json', {});
  set.osUser = user; delete set.osPassEnc;
  if (remember && canRemember()) set.osPassEnc = safeStorage.encryptString(pw).toString('base64');       // encrypted with the Windows account; never the plain password
  wr('settings.json', set); saveToken(r);
  return { user, allowed: r.allowed, remembered: !!set.osPassEnc, quota: subQuota() };
});
H('sub:logout', 'admin', () => { const set = rd('settings.json', {}); delete set.osToken; delete set.osPassEnc; wr('settings.json', set); return subQuota(); });

const subCache = new Map();           // "server|file" -> { at, data }: repeat searches within 10 minutes cost nothing
H('sub:search', 'admin', async (sid, id, rel) => {
  const s = getServer(sid), it = itemOf(sid, id);
  if (!it._files.vids.includes(rel)) throw new Error('That file does not belong to this title');
  const key = sid + '|' + rel + '|' + myLangs().subLangs.join(','), hit = subCache.get(key);
  if (hit && Date.now() - hit.at < 600000) return { ...hit.data, quota: subQuota() };
  const c = osClient(), name = baseOf(rel), m = metaOf(sid, it) || {}, imdb = m.found && m.imdbId ? String(m.imdbId).replace(/^tt0*/, '') : '';
  const mine = myLangs().subLangs; if (!mine.length) throw new Error('Choose at least one subtitle language in Settings first.');
  const params = { languages: mine.flatMap(k => LG.byKey[k].os).join(','), moviehash_match: 'include' };
  if (it.type === 'show') {
    const e = OS.epOf(name); if (!e) throw new Error('Could not read the season and episode from the file name');
    Object.assign(params, { type: 'episode', season_number: e.season, episode_number: e.episode });
    if (imdb) params.parent_imdb_id = imdb; else params.query = it.title;
  } else {
    params.type = 'movie';
    if (imdb) params.imdb_id = imdb; else { params.query = it.title; if (it.year) params.year = it.year; }
  }
  let hash = null;
  try { const src = await openSource(s, rel); try { hash = await OS.movieHash(src); } finally { src.close(); } } catch { /* a search works without the file hash */ }
  if (hash) params.moviehash = hash;
  const list = await c.search(params), groups = {};
  for (const g of mine) groups[g] = OS.rank(list.filter(x => x.group === g), name).slice(0, 6);
  const data = { name, hash: !!hash, groups, langs: mine, matchedBy: imdb ? 'IMDb id' : 'title' };
  subCache.set(key, { at: Date.now(), data });
  return { ...data, quota: subQuota() };
});

const subDir = () => { const d = path.join(app.getPath('userData'), 'subs-cache'); fs.mkdirSync(d, { recursive: true }); return d; };
// A downloaded subtitle is kept on this PC (subs-cache), so a failed save to the server never wastes the download: retrying reads it from here.
H('sub:download', 'admin', async (sid, id, rel, code, fileId) => {
  const s = getServer(sid), it = itemOf(sid, id);
  if (!it._files.vids.includes(rel)) throw new Error('That file does not belong to this title');
  if (!LG.fromOs[code]) throw new Error('Unknown subtitle language');
  if (!/^\d{1,12}$/.test(String(fileId))) throw new Error('Bad subtitle id');
  needWrite(sid);
  const dir = dirOf(rel), name = `${baseOf(rel).replace(/\.[^.]+$/, '')}.${code}.srt`, target = (dir ? dir + '/' : '') + name;
  if (await withFs(s, f => f.exists(target))) throw new Error(`${name} already exists next to the video. Delete it first if you want a different one.`);
  // the library's top folder may be writable while this movie's folder is not: find out BEFORE spending a download
  if (!(await withFs(s, f => f.canWrite(dir)))) throw new Error(`NNES may not write in the folder "${dir || '/'}" on the server, so nothing was downloaded. NFS decides by the user ID NNES claims: in Settings, set "Access as user ID (UID)" and group ID of the server to the owner of that folder (on the server: ls -ln), or change the folder's permissions.`);
  const key = String(fileId), cacheFile = path.join(subDir(), key + '.srt');
  let data = null, fromCache = false;
  try { data = fs.readFileSync(cacheFile); fromCache = true; } catch { /* not downloaded yet */ }
  if (!data) {
    const q = subQuota();
    if (q.state === 'exhausted') throw new Error(`Download limit reached (${q.used}/${q.limit} today).` + (q.resetAt ? ' It resets at ' + new Date(q.resetAt).toLocaleTimeString() + '.' : ' It resets in 24 hours.'));
    const c = osClient(), token = await osToken(c), st = subState();
    let r;
    try { r = await c.download(key, token); }
    catch (e) {
      if (e.code === 'quota') { st.remaining = 0; if (e.resetAt) st.resetAt = e.resetAt; flush('subq.json'); }
      else if (e.code === 'http' && 'remaining' in e) { st.used++; noteQuota(st, e); }       // the download was counted even though the file did not arrive
      throw e;
    }
    st.used++; noteQuota(st, r);
    data = Buffer.from('\ufeff' + OS.decodeSub(r.data), 'utf8');              // BOM so Windows players read the accents right
    try { fs.writeFileSync(cacheFile, data); } catch { /* the copy on this PC is a safety net only */ }
  }
  try { await withFs(s, f => f.writeFile(target, data)); }
  catch (e) { return { saved: null, saveError: e.message, fileId: key, name, quota: subQuota() }; }       // downloaded and kept, but not saved on the server
  for (const k of [...subCache.keys()]) if (k.startsWith(sid + '|' + rel + '|')) subCache.delete(k);
  const h = mem('subhist.json'); h[key] = { sid, rel: target, at: Date.now() }; flush('subhist.json');
  return { saved: name, fromCache, quota: subQuota() };
});
// Fallback when the server cannot be written to: put the already downloaded subtitle anywhere on this PC
H('sub:saveas', 'admin', async (fileId, name) => {
  if (!/^\d{1,12}$/.test(String(fileId))) throw new Error('Bad subtitle id');
  let data; try { data = fs.readFileSync(path.join(subDir(), String(fileId) + '.srt')); } catch { throw new Error('That subtitle is no longer kept on this PC'); }
  const r = await dialog.showSaveDialog({ title: 'Save subtitle', defaultPath: String(name || 'subtitle.srt').replace(/[\\/:*?"<>|]/g, '_'), filters: [{ name: 'Subtitles', extensions: ['srt'] }] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, data); return r.filePath;
});

/* ---------- window ---------- */
app.setAppUserModelId('hr.nnes.app');
app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1380, height: 880, minWidth: 760, minHeight: 640, backgroundColor: '#14080a',
    autoHideMenuBar: true, title: 'NNES - Nether NFS Entertainment System',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  if (win.on) win.on('close', e => {       // closing now would cut a copy or move in half
    if ((fmJob || (queueObj && queueObj.running())) && dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['Keep NNES open', 'Close anyway'], defaultId: 0, cancelId: 0, message: 'A file operation is still running.', detail: 'Closing now stops it. Uploads and downloads can be resumed later from the Files tab.' }) === 0) e.preventDefault();
  });
  updates.startup();
});
app.on('window-all-closed', () => app.quit());

/* ---------- updates (GitHub Releases) ---------- */
// the packaged app's package.json has no "build" section (electron-builder removes it), so the repository is spelled out here
const updates = require('./updater.js').setup({ app, shell, H, send, rd, wr, version: require('./package.json').version, repo: 'D0NY3NK0/nether-nfs-entertainment-system-nnes', apiBase: process.env.NNES_UPDATE_API || undefined });
