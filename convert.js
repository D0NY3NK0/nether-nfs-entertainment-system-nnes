'use strict';
/* EAC3 conversion (FFmpeg) and torrent downloads (aria2). Both programs are separate downloads and do their work on this PC. */
const fs = require('fs'), path = require('path');
const { spawn, execFile } = require('child_process');
const { VID, SUB } = require('./scanner');

const CONVERT = /^(dts|truehd|mlp|flac|pcm_.*)$/;
const probe = (ffprobe, file) => new Promise((res, rej) => execFile(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { windowsHide: true, maxBuffer: 1 << 24 },
  (e, out) => { if (e) return rej(new Error('FFmpeg cannot read this file')); try { res(JSON.parse(out)); } catch (x) { rej(x); } }));

// every picture, subtitle and other audio track is copied as it is; only the listed audio codecs are re-encoded
function ffmpegArgs(info, input, output) {
  const args = ['-y', '-v', 'error', '-nostdin', '-i', input, '-map', '0', '-map', '-0:d?', '-c', 'copy'];
  let a = 0, s = 0, changed = 0;
  for (const st of info.streams || []) {
    if (st.codec_type === 'audio') {
      if (CONVERT.test(st.codec_name)) {
        const ch = st.channels || 2;
        args.push(`-c:a:${a}`, 'eac3', `-b:a:${a}`, ch > 2 ? '640k' : ch === 2 ? '224k' : '96k');
        if (ch > 6) args.push(`-ac:a:${a}`, '6');
        args.push(`-metadata:s:a:${a}`, 'title=EAC3');
        changed++;
      }
      a++;
    } else if (st.codec_type === 'subtitle') { if (st.codec_name === 'mov_text') args.push(`-c:s:${s}`, 'srt'); s++; }
  }
  args.push('-max_muxing_queue_size', '4096', '-progress', 'pipe:1', output);
  return { args, changed };
}
// runs a program until it ends or the job is stopped; onText gets its output
function run(exe, args, onText, cancelled) {
  return new Promise((resolve, reject) => {
    const p = spawn(exe, args, { windowsHide: true });
    let tail = '', stopped = false;
    const timer = setInterval(() => { if (cancelled()) { stopped = true; p.kill(); } }, 200);
    const eat = d => { const t = d.toString(); tail = (tail + t).slice(-1500); onText(t); };
    p.stdout.on('data', eat); p.stderr.on('data', eat);
    p.on('error', e => { clearInterval(timer); reject(e); });
    p.on('close', code => {
      clearInterval(timer);
      if (stopped) { const e = new Error('Stopped'); e.cancelled = true; return reject(e); }
      if (code) return reject(new Error(path.basename(exe) + ' failed: ' + (tail.trim().split('\n').filter(Boolean).pop() || 'code ' + code)));
      resolve();
    });
  });
}
async function toEac3(tools, input, output, hooks) {
  const info = await probe(tools.ffprobe, input);
  const { args, changed } = ffmpegArgs(info, input, output);
  if (!changed) throw new Error('No DTS, TrueHD, FLAC or PCM audio in this file, so there is nothing to convert');
  const length = parseFloat(info.format && info.format.duration) || 0;
  await run(tools.ffmpeg, args, t => { const m = [...t.matchAll(/out_time_us=(\d+)/g)].pop(); if (m && length) hooks.at(Math.min(1, m[1] / 1e6 / length)); }, hooks.cancelled);
  return changed;
}

/* ---- torrents ---- */
const unit = u => ({ B: 1, KiB: 1024, MiB: 1048576, GiB: 1073741824, TiB: 1099511627776 })[u] || 1;
function source(text) {
  const s = String(text || '').trim();
  if (/^magnet:\?xt=urn:bt(ih|mh):/i.test(s)) return { link: s, name: (() => { try { return new URLSearchParams(s.slice(8)).get('dn'); } catch { return null; } })() || 'magnet link' };
  if (/\.torrent$/i.test(s) && path.isAbsolute(s) && fs.existsSync(s)) return { link: s, name: path.basename(s, path.extname(s)) };
  throw new Error('Paste a magnet link, or choose a .torrent file');
}
async function fetchTorrent(aria2, link, dir, hooks) {
  fs.mkdirSync(dir, { recursive: true });
  await run(aria2, ['--dir=' + dir, '--seed-time=0', '--continue=true', '--bt-save-metadata=true', '--summary-interval=1', '--file-allocation=none', '--console-log-level=warn', '--enable-color=false', '--', link], t => {
    const m = [...t.matchAll(/\[#\w+ ([\d.]+)([KMGT]?i?B)\/([\d.]+)([KMGT]?i?B)/g)].pop();
    if (m) hooks.got(Math.round(m[1] * unit(m[2])), Math.round(m[3] * unit(m[4])));
  }, hooks.cancelled);
}
// in our own download folder: keep videos and subtitles only, so nothing else reaches the server
function keepMedia(dir) {
  const clean = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { clean(p); if (!fs.readdirSync(p).length) fs.rmdirSync(p); }
      else if (!e.isFile() || e.name.startsWith('.') || !(VID.test(e.name) || SUB.test(e.name))) fs.unlinkSync(p);
    }
  };
  clean(dir);
  return fs.readdirSync(dir).map(n => path.join(dir, n));
}
module.exports = { toEac3, ffmpegArgs, source, fetchTorrent, keepMedia, CONVERT };
