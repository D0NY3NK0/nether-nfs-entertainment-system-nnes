'use strict';
// Runs before `npm start` and `npm run dist`: puts MediaInfo CLI into vendor/mediainfo so it ships with the app.
// Never fails the build: if the download is impossible it explains how to add the file by hand.
const fs = require('fs'), path = require('path');
const { installMediaInfo } = require('../tools');
const dest = path.join(__dirname, '..', 'vendor', 'mediainfo');
fs.mkdirSync(dest, { recursive: true });
fs.writeFileSync(path.join(dest, 'README.txt'), 'MediaInfo CLI (BSD-2-Clause, MediaArea.net). MediaInfo.exe is downloaded here by scripts/fetch-mediainfo.js.\nKeep the license file that comes with it next to the exe when you redistribute NNES.\n');
if (process.platform !== 'win32' && !process.env.NNES_FORCE_FETCH) { console.log('[nnes] Skipping MediaInfo download (Windows build only).'); process.exit(0); }
if (fs.existsSync(path.join(dest, 'MediaInfo.exe'))) { console.log('[nnes] MediaInfo already present.'); process.exit(0); }
installMediaInfo(dest, m => console.log('[nnes] ' + m))
  .then(p => console.log('[nnes] MediaInfo ready: ' + p))
  .catch(e => console.warn('[nnes] WARNING: ' + e.message + '\n[nnes] The app still works; it can download MediaInfo itself from Settings.'));
