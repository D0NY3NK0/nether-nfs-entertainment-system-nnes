'use strict';
/* Update channel. The installed app (NSIS installer) updates itself from GitHub Releases through electron-updater:
   it checks, the person chooses to download, then restarts to install. The portable exe and a development run cannot replace
   themselves, so they only look at the newest release and open its page. Nothing is ever downloaded or installed without a click. */
const fs = require('fs'), path = require('path'), https = require('https');

// 1.12.0 > 1.11.1; 1.12.0 > 1.12.0-beta.1
const parse = v => { const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim()); return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null; };
const newer = (a, b) => {
  const x = parse(a), y = parse(b); if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] > y.n[i];
  return !x.pre && !!y.pre ? true : false;                 // same numbers: a final release beats its own pre-release
};
// release notes arrive as HTML or Markdown: keep readable plain text, the window shows it as text only
const plain = n => String(Array.isArray(n) ? n.map(x => x.note || x).join('\n\n') : n || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, 2000);

function setup({ app, shell, H, send, rd, wr, version, repo, load, apiBase }) {
  const portable = !!process.env.PORTABLE_EXECUTABLE_FILE, installed = app.isPackaged && !portable;
  const logf = () => path.join(app.getPath('userData'), 'update.log');
  const log = m => { try { fs.appendFileSync(logf(), new Date().toISOString() + ' ' + m + '\n'); } catch { /* logging is best effort */ } };
  const cfg = () => { const s = rd('settings.json', {}); return { auto: s.updateAuto !== 'off', beta: s.updateChannel === 'beta' }; };
  let st = { state: 'idle', current: version, how: installed ? 'installer' : portable ? 'portable' : 'dev' }, au = null, pageUrl = '';
  const set = (p) => { st = { ...st, ...p, current: version }; send('update', st); return st; };
  const friendly = e => /ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|net::|EAI_AGAIN/i.test(e.message || '') ? 'Could not reach GitHub. Check the internet connection and try again.' : /404|latest\.yml|Cannot find/i.test(e.message || '') ? 'No published release was found yet.' : String(e.message || e).split('\n')[0].slice(0, 200);

  const engine = () => {
    if (au) return au;
    au = (load || (() => require('electron-updater').autoUpdater))();
    au.autoDownload = false; au.autoInstallOnAppQuit = true; au.allowPrerelease = cfg().beta;
    au.logger = { info: log, warn: log, error: log, debug() {} };
    au.on('update-available', i => set({ state: 'available', version: i.version, notes: plain(i.releaseNotes) }));
    au.on('update-not-available', () => set({ state: 'none', version: undefined, notes: '' }));
    au.on('download-progress', p => set({ state: 'downloading', percent: Math.round(p.percent || 0) }));
    au.on('update-downloaded', i => set({ state: 'ready', version: i.version, percent: 100 }));
    au.on('error', e => { log('error: ' + (e && e.message)); set({ state: 'error', error: friendly(e || {}) }); });
    return au;
  };

  // portable / development: ask the GitHub API for the newest release
  const latestRelease = beta => new Promise((resolve, reject) => {
    const base = apiBase || 'https://api.github.com', u = new URL(`${base}/repos/${repo}/releases${beta ? '' : '/latest'}`), lib = u.protocol === 'http:' ? require('http') : https;
    const rq = lib.get(u, { headers: { 'User-Agent': 'NNES v' + version, Accept: 'application/vnd.github+json' }, timeout: 15000 }, res => {
      let b = ''; res.on('data', d => { b += d; if (b.length > 2e6) rq.destroy(new Error('Reply too large')); });
      res.on('end', () => {
        if (res.statusCode === 404) return reject(new Error('404 no release'));
        if (res.statusCode !== 200) return reject(new Error('GitHub answered HTTP ' + res.statusCode));
        try { const j = JSON.parse(b); resolve(Array.isArray(j) ? j.find(r => !r.draft) : j); } catch { reject(new Error('Unreadable reply from GitHub')); }
      });
    });
    rq.on('timeout', () => rq.destroy(new Error('ETIMEDOUT'))); rq.on('error', reject);
  });

  const check = async () => {
    if (['checking', 'downloading'].includes(st.state)) return st;
    set({ state: 'checking', error: undefined });
    try {
      if (installed) { await engine().checkForUpdates(); return st; }     // the engine's events set the state
      const r = await latestRelease(cfg().beta);
      if (r && newer(r.tag_name, version)) { pageUrl = String(r.html_url || ''); return set({ state: 'available', version: String(r.tag_name).replace(/^v/, ''), notes: plain(r.body) }); }
      return set({ state: 'none', version: undefined, notes: '' });
    } catch (e) { log('check failed: ' + e.message); return set({ state: 'error', error: friendly(e) }); }
  };

  H('update:state', 'admin', () => st);
  H('update:check', 'admin', () => check());
  H('update:download', 'admin', async () => {
    if (st.state !== 'available') throw new Error('There is no update to download');
    if (!installed) {                                             // portable: the release page has the files
      const ok = pageUrl.startsWith(`https://github.com/${repo}/`) || (apiBase && pageUrl); if (!ok) throw new Error('No release page to open');
      await shell.openExternal(pageUrl); return st;
    }
    set({ state: 'downloading', percent: 0 });
    engine().downloadUpdate().catch(e => { log('download failed: ' + e.message); set({ state: 'error', error: friendly(e) }); });
    return st;
  });
  H('update:install', 'admin', () => {
    if (st.state !== 'ready' || !installed) throw new Error('No downloaded update to install');
    setImmediate(() => engine().quitAndInstall(true, true));      // silent install, then NNES starts again by itself
    return true;
  });

  // quietly look once after start (never installs anything)
  const startup = () => { if (cfg().auto && (installed || portable)) setTimeout(() => check().catch(() => {}), 15000).unref(); };
  return { check, startup, state: () => st };
}
module.exports = { setup, newer, parse, plain };
