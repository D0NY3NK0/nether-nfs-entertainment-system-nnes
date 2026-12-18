'use strict';
/* Builds a small temporary file from the start of a video (or the MP4 header block) so ffprobe / MediaInfo can read codecs
   without downloading the whole movie. `src` is { size, read(offset, len) -> Promise<Buffer> }. */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');

const HEAD = 2 * 1024 * 1024;

async function mp4Buffer(src) {
  let off = 0, ftyp = null;
  for (let i = 0; i < 64 && off + 8 <= src.size; i++) {
    const h = await src.read(off, 16);
    if (h.length < 8) break;
    let size = h.readUInt32BE(0), hdr = 8;
    const type = h.toString('latin1', 4, 8);
    if (size === 1) { if (h.length < 16) break; size = Number(h.readBigUInt64BE(8)); hdr = 16; }
    else if (size === 0) size = src.size - off;
    if (size < hdr) break;
    if (type === 'ftyp' && size < 4096) ftyp = await src.read(off, size);
    else if (type === 'moov') {
      if (size > 64 * 1024 * 1024) break;
      return Buffer.concat([ftyp || Buffer.alloc(0), await src.read(off, size)]);
    }
    off += size;
  }
  return null;
}

async function buildProbeBuffer(src, ext) {
  if (/^(mp4|m4v|mov)$/i.test(ext)) { const b = await mp4Buffer(src); if (b) return b; }
  return src.read(0, Math.min(src.size, HEAD));
}

// Runs fn(tempFilePath) with the buffer written to a temp file, then removes it.
async function withTempFile(buf, ext, fn) {
  const p = path.join(os.tmpdir(), `nnes-probe-${crypto.randomBytes(6).toString('hex')}.${ext.toLowerCase()}`);
  await fs.promises.writeFile(p, buf);
  try { return await fn(p); } finally { fs.promises.unlink(p).catch(() => {}); }
}

const fileSource = async p => {
  const fd = await fs.promises.open(p, 'r'), size = (await fd.stat()).size;
  return { size, close: () => fd.close(), async read(off, len) { const b = Buffer.alloc(len); const { bytesRead } = await fd.read(b, 0, len, off); return b.subarray(0, bytesRead); } };
};

module.exports = { buildProbeBuffer, withTempFile, fileSource };
