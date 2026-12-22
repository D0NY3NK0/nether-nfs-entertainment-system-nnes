'use strict';
/* Minimal NFSv3 client in plain Node (RFC 1813 / 1057 / 1831): portmapper, mountd and nfsd over TCP, AUTH_SYS.
   No mount, no admin rights, no credentials. Works against exports that allow this PC's IP ("insecure" lets us use a high source port). */
const net = require('net');
const { VID, SUB, SKIP_SEG } = require('./scanner');

/* ---------- XDR ---------- */
class W {
  constructor() { this.b = []; }
  u32(n) { const x = Buffer.alloc(4); x.writeUInt32BE(n >>> 0); this.b.push(x); return this; }
  u64(n) { const x = Buffer.alloc(8); x.writeBigUInt64BE(BigInt(n)); this.b.push(x); return this; }
  fixed(buf) { this.b.push(buf); const p = (4 - buf.length % 4) % 4; if (p) this.b.push(Buffer.alloc(p)); return this; }
  opaque(buf) { return this.u32(buf.length).fixed(buf); }
  string(s) { return this.opaque(Buffer.from(s, 'utf8')); }
  buf() { return Buffer.concat(this.b); }
}
class R {
  constructor(buf) { this.b = buf; this.o = 0; }
  need(n) { if (this.o + n > this.b.length) throw new Error('truncated reply from server'); }
  u32() { this.need(4); const v = this.b.readUInt32BE(this.o); this.o += 4; return v; }
  u64() { this.need(8); const v = this.b.readBigUInt64BE(this.o); this.o += 8; return v; }
  bool() { return this.u32() !== 0; }
  skip(n) { this.need(n); this.o += n; }
  fixed(n) { const pad = (4 - n % 4) % 4; this.need(n + pad); const v = this.b.subarray(this.o, this.o + n); this.o += n + pad; return v; }
  opaque() { return this.fixed(this.u32()); }
  string() { return this.opaque().toString('utf8'); }
}

/* ---------- ONC RPC over TCP ---------- */
const ACCEPT = { 1: 'program not available on the server', 2: 'program version not supported (server needs NFSv3)', 3: 'procedure not available', 4: 'bad arguments', 5: 'server error' };
class Rpc {
  constructor(host, port, auth) {
    this.host = host; this.port = port; this.auth = auth || { uid: 0, gid: 0 };
    this.xid = (Math.random() * 0xffffffff) >>> 0; this.pending = new Map(); this.buf = Buffer.alloc(0); this.frag = [];
  }
  connect(timeout = 8000) {
    return new Promise((resolve, reject) => {
      const s = this.s = net.connect({ host: this.host, port: this.port });
      s.setNoDelay(true);
      const t = setTimeout(() => s.destroy(new Error(`timed out connecting to ${this.host}:${this.port}`)), timeout);
      s.once('connect', () => { clearTimeout(t); resolve(); });
      s.on('data', d => this._data(d));
      s.on('error', e => { clearTimeout(t); this._fail(e); reject(e); });
      s.on('close', () => { clearTimeout(t); this._fail(new Error('connection closed by server')); });
    });
  }
  _fail(e) {
    e.fatal = true;
    for (const p of this.pending.values()) { clearTimeout(p.t); p.reject(e); }
    this.pending.clear();
  }
  _data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      if (this.buf.length < 4) return;
      const h = this.buf.readUInt32BE(0), len = h & 0x7fffffff, last = (h >>> 31) === 1;
      if (this.buf.length < 4 + len) return;
      this.frag.push(this.buf.subarray(4, 4 + len)); this.buf = this.buf.subarray(4 + len);
      if (last) { const rec = Buffer.concat(this.frag); this.frag = []; this._reply(rec); }
    }
  }
  _reply(rec) {
    const r = new R(rec), xid = r.u32(), p = this.pending.get(xid);
    if (!p) return;
    this.pending.delete(xid); clearTimeout(p.t);
    try {
      if (r.u32() !== 1) throw new Error('not an RPC reply');
      if (r.u32() !== 0) throw new Error('RPC call denied by server (authentication)');
      r.u32(); r.opaque();                       // verifier
      const acc = r.u32();
      if (acc !== 0) throw new Error(ACCEPT[acc] || 'RPC error ' + acc);
      p.resolve(r);
    } catch (e) { p.reject(e); }
  }
  call(prog, vers, proc, args, timeout = 20000) {
    return new Promise((resolve, reject) => {
      const xid = (this.xid = (this.xid + 1) >>> 0);
      const cred = new W().u32((Date.now() / 1000) >>> 0).string('nnes').u32(this.auth.uid).u32(this.auth.gid).u32(0).buf();
      const w = new W().u32(xid).u32(0).u32(2).u32(prog).u32(vers).u32(proc).u32(1).opaque(cred).u32(0).u32(0);
      const body = Buffer.concat([w.buf(), args ? args.buf() : Buffer.alloc(0)]);
      const hdr = Buffer.alloc(4); hdr.writeUInt32BE((0x80000000 | body.length) >>> 0);
      const t = setTimeout(() => { this.pending.delete(xid); const e = new Error('server did not answer in time'); e.fatal = true; reject(e); }, timeout);
      this.pending.set(xid, { resolve, reject, t });
      this.s.write(Buffer.concat([hdr, body]));
    });
  }
  close() { try { this.s && this.s.destroy(); } catch { /* ignore */ } }
}

/* ---------- portmapper + mountd ---------- */
const withCtx = (what, p) => p.catch(e => { const x = new Error(`${what}: ${e.message}`); x.fatal = e.fatal; throw x; });

async function getPort(s, prog, vers) {
  const c = new Rpc(s.host, Number(s.pmapPort) || 111, s.auth);
  try {
    await c.connect();
    const port = (await c.call(100000, 2, 3, new W().u32(prog).u32(vers).u32(6).u32(0))).u32();
    if (!port) throw new Error('service not registered with the portmapper');
    return port;
  } finally { c.close(); }
}
const MNT_ERR = { 1: 'not permitted', 2: 'export path does not exist on the server', 13: 'access denied: this PC\'s IP is not allowed by the export list', 20: 'path is not a directory', 10004: 'not supported' };

async function mountd(s) {
  const port = await withCtx('Portmapper (port 111)', getPort(s, 100005, 3));
  const c = new Rpc(s.host, port, s.auth);
  await withCtx(`mountd (port ${port})`, c.connect());
  return c;
}
async function mountRoot(s) {
  const c = await mountd(s);
  try {
    const r = await withCtx('Mount', c.call(100005, 3, 1, new W().string(s.exportPath)));
    const st = r.u32();
    if (st !== 0) throw new Error(`Mount refused: ${MNT_ERR[st] || 'error ' + st}`);
    const fh = Buffer.from(r.opaque());
    const flavors = []; for (let n = r.u32(); n > 0; n--) flavors.push(r.u32());
    if (flavors.length && !flavors.includes(1) && !flavors.includes(0))
      throw new Error('This export requires Kerberos (sec=krb5). NNES only supports IP-based access (sec=sys). Add sec=sys to the export or use a different export.');
    c.call(100005, 3, 3, new W().string(s.exportPath), 4000).catch(() => {});   // UMNT, keeps the server's client list clean
    return fh;
  } finally { setTimeout(() => c.close(), 300); }
}
async function listExports(s) {
  const c = await mountd(s);
  try {
    const r = await withCtx('Export list', c.call(100005, 3, 5, null));
    const out = [];
    while (r.bool()) { const dir = r.string(), groups = []; while (r.bool()) groups.push(r.string()); out.push({ dir, groups }); }
    return out;
  } finally { c.close(); }
}
/* ---------- NFS v3 ---------- */
const NFS_ERR = { 1: 'not permitted', 2: 'no such file', 5: 'I/O error', 13: 'permission denied. Set the access user/group ID (UID/GID) in the server settings to a user that can read and write the folder (root is mapped to nobody by root_squash)', 17: 'something with that name already exists', 18: 'cannot move between different disks on the server', 20: 'not a directory', 30: 'the export is read-only for this PC', 63: 'name too long', 66: 'folder is not empty', 70: 'stale file handle', 10001: 'bad handle', 10008: 'server busy' };
function fattr(r) {
  const type = r.u32(), mode = r.u32(); r.skip(4);
  const uid = r.u32(), gid = r.u32();
  const size = Number(r.u64()); r.skip(40);
  const mtime = r.u32(); r.skip(12);
  return { type, size, mtime, mode, uid, gid };           // type: 1 file, 2 directory, 5 symlink
}
const postOp = r => (r.bool() ? fattr(r) : null);

class Nfs {
  constructor(rpc) { this.rpc = rpc; }
  async call(proc, w) {
    const r = await this.rpc.call(100003, 3, proc, w);
    const st = r.u32();
    if (st !== 0) { const e = new Error(`NFS error ${st}: ${NFS_ERR[st] || 'failed'}`); e.nfs = st; throw e; }
    return r;
  }
  async lookup(dirFh, name) {
    const r = await this.call(3, new W().opaque(dirFh).string(name));
    const fh = Buffer.from(r.opaque()); const attrs = postOp(r);
    return { fh, attrs };
  }
  async readdirplus(fh, cookie, verf) {
    const r = await this.call(17, new W().opaque(fh).u64(cookie).fixed(verf).u32(8192).u32(65536));
    postOp(r);
    const nverf = Buffer.from(r.fixed(8)), entries = [];
    while (r.bool()) {
      r.u64();                                         // fileid
      const name = r.string(), ck = r.u64(), attrs = postOp(r);
      const efh = r.bool() ? Buffer.from(r.opaque()) : null;
      entries.push({ name, cookie: ck, attrs, fh: efh });
    }
    return { entries, verf: nverf, eof: r.bool() };
  }
  // What may this client do here? (ACCESS, as the server sees it after root_squash and the export's rw/ro flag)
  async access(fh) {
    const r = await this.call(4, new W().opaque(fh).u32(0x3f));
    const attrs = postOp(r), bits = r.u32();
    return { read: !!(bits & 1), lookup: !!(bits & 2), write: !!(bits & 12), delete: !!(bits & 16), attrs };
  }
  // FSSTAT (proc 18): total / free / available bytes of the filesystem behind this handle
  async fsstat(fh) {
    const r = await this.call(18, new W().opaque(fh));
    postOp(r);
    const total = Number(r.u64()), free = Number(r.u64()), avail = Number(r.u64());
    return { total, free, avail };
  }
  // Create a NEW file (GUARDED: fails if the name exists) and write `data` into it. Removes the half-written file on failure.
  async createFile(dirFh, name, data) {
    const w = new W().opaque(dirFh).string(name).u32(1).u32(1).u32(0o644).u32(0).u32(0).u32(0).u32(0).u32(0);   // GUARDED, mode 644, no uid/gid/size/time
    const r = await this.call(8, w);
    const fh = r.bool() ? Buffer.from(r.opaque()) : (await this.lookup(dirFh, name)).fh;
    try {
      for (let off = 0; off < data.length;) {
        const part = data.subarray(off, off + 32768);
        const a = await this.call(7, new W().opaque(fh).u64(off).u32(part.length).u32(2).opaque(part));     // FILE_SYNC
        if (a.bool()) a.skip(24);                                   // wcc_data: pre-op attributes, then post-op attributes
        postOp(a);
        const n = a.u32(); if (!n) throw new Error('The server accepted no data');
        off += n;
      }
    } catch (e) { try { await this.remove(dirFh, name); } catch { /* leave it */ } throw e; }
  }
  async mkdir(dirFh, name, mode = 0o755) {
    await this.call(9, new W().opaque(dirFh).string(name).u32(1).u32(mode).u32(0).u32(0).u32(0).u32(0).u32(0));
  }
  // Copy one file inside the server's export: NFSv3 cannot do it server-side, so the data passes through this PC.
  // UNSTABLE writes in parallel, then one COMMIT; the write verifier tells whether the server restarted in between.
  async copyFile(srcFh, dstDirFh, name, mode, onBytes, check) {
    const size = (await this.attrs(srcFh)).size;
    const w = new W().opaque(dstDirFh).string(name).u32(1).u32(1).u32(mode).u32(0).u32(0).u32(0).u32(0).u32(0);   // GUARDED: never overwrites
    const r = await this.call(8, w);
    const fh = r.bool() ? Buffer.from(r.opaque()) : (await this.lookup(dstDirFh, name)).fh;
    let verf = null;
    const same = v => { if (verf && !verf.equals(v)) throw new Error('The server restarted during the copy. Try again.'); verf = v; };
    const writeAt = async (off, data) => {
      while (data.length) {
        const a = await this.call(7, new W().opaque(fh).u64(off).u32(data.length).u32(0).opaque(data));     // UNSTABLE
        if (a.bool()) a.skip(24);
        postOp(a);
        const n = a.u32(); a.u32(); same(Buffer.from(a.fixed(8)));
        if (!n) throw new Error('The server accepted no data');
        data = data.subarray(n); off += n;
      }
    };
    for (let off = 0; off < size;) {
      if (check) check();
      const block = await this.readRange(srcFh, off, Math.min(524288, size - off), 32768, 16);
      if (!block.length) throw new Error('The file became shorter while it was being copied');
      const jobs = [];
      for (let p = 0; p < block.length; p += 32768) jobs.push(writeAt(off + p, block.subarray(p, p + 32768)));
      await Promise.all(jobs);
      off += block.length; if (onBytes) onBytes(block.length);
    }
    const c = await this.call(21, new W().opaque(fh).u64(0).u32(0));
    if (c.bool()) c.skip(24);
    postOp(c); same(Buffer.from(c.fixed(8)));
  }
  // open a file for writing at any offset, creating it if needed (used by upload and resume)
  async openWriter(dirFh, name, mode) {
    let fh;
    try { fh = (await this.lookup(dirFh, name)).fh; }
    catch (e) {
      if (e.nfs !== 2) throw e;
      const r = await this.call(8, new W().opaque(dirFh).string(name).u32(1).u32(1).u32(mode).u32(0).u32(0).u32(0).u32(0).u32(0));
      fh = r.bool() ? Buffer.from(r.opaque()) : (await this.lookup(dirFh, name)).fh;
    }
    let verf = null;
    const same = v => { if (verf && !verf.equals(v)) throw new Error('The server restarted during the transfer. Press Resume.'); verf = v; };
    const writeAt = async (off, data) => {
      while (data.length) {
        const a = await this.call(7, new W().opaque(fh).u64(off).u32(data.length).u32(0).opaque(data));
        if (a.bool()) a.skip(24);
        postOp(a);
        const n = a.u32(); a.u32(); same(Buffer.from(a.fixed(8)));
        if (!n) throw new Error('The server accepted no data');
        data = data.subarray(n); off += n;
      }
    };
    return {
      write: async (off, block) => { const jobs = []; for (let p = 0; p < block.length; p += 32768) jobs.push(writeAt(off + p, block.subarray(p, p + 32768))); await Promise.all(jobs); },
      commit: async () => { const c = await this.call(21, new W().opaque(fh).u64(0).u32(0)); if (c.bool()) c.skip(24); postOp(c); same(Buffer.from(c.fixed(8))); }
    };
  }
  async attrs(fh) { const r = await this.call(1, new W().opaque(fh)); return fattr(r); }
  async rename(fromDir, fromName, toDir, toName) { await this.call(14, new W().opaque(fromDir).string(fromName).opaque(toDir).string(toName)); }
  async remove(dir, name) { await this.call(12, new W().opaque(dir).string(name)); }
  async rmdir(dir, name) { await this.call(13, new W().opaque(dir).string(name)); }
  // every entry of a folder: [{name, fh, attrs}]
  async list(fh) {
    const out = []; let cookie = 0n, verf = Buffer.alloc(8);
    for (;;) {
      const page = await this.readdirplus(fh, cookie, verf); verf = page.verf;
      for (const e of page.entries) {
        cookie = e.cookie; if (e.name === '.' || e.name === '..') continue;
        let { attrs, fh: efh } = e;
        if (!attrs || !efh) { const l = await this.lookup(fh, e.name); attrs = l.attrs || attrs; efh = l.fh; }
        out.push({ name: e.name, fh: efh, attrs });
      }
      if (page.eof || !page.entries.length) break;
    }
    return out;
  }
  // Deletes a folder with everything in it (symlinks are removed, never followed).
  async rmTree(parentFh, name, depth = 0) {
    if (depth > 20) throw new Error('Folder is nested too deeply to delete safely');
    const { fh } = await this.lookup(parentFh, name);
    for (const e of await this.list(fh)) {
      if (e.attrs && e.attrs.type === 2) await this.rmTree(fh, e.name, depth + 1); else await this.remove(fh, e.name);
    }
    await this.rmdir(parentFh, name);
  }
  async read(fh, offset, count) {
    const r = await this.call(6, new W().opaque(fh).u64(offset).u32(count));
    postOp(r); r.u32();
    const eof = r.bool(), data = Buffer.from(r.opaque());
    return { data, eof };
  }
  // Reads len bytes (or up to EOF) using parallel 32 KB requests; copes with servers that cap the read size.
  async readRange(fh, off, len, chunk = 32768, win = 16) {
    const parts = []; let pos = off; const end = off + len;
    while (pos < end) {
      const jobs = [];
      for (let k = 0; k < win && pos < end; k++) { const n = Math.min(chunk, end - pos); jobs.push([pos, n]); pos += n; }
      const res = await Promise.all(jobs.map(([o, n]) => this.read(fh, o, n)));
      let short = false;
      for (let k = 0; k < res.length; k++) {
        const [o, n] = jobs[k]; let d = res[k].data, eof = res[k].eof;
        while (d.length < n && !eof) {
          const more = await this.read(fh, o + d.length, n - d.length);
          if (!more.data.length) break;
          d = Buffer.concat([d, more.data]); eof = more.eof;
        }
        parts.push(d);
        if (d.length < n) { short = true; break; }
      }
      if (short) break;
    }
    return Buffer.concat(parts);
  }
}

async function openNfs(s) {
  let port = 2049;
  try { port = await getPort(s, 100003, 3); } catch (e) { if (e.fatal && !/not registered/.test(e.message)) throw new Error('Portmapper (port 111): ' + e.message); }
  const rpc = new Rpc(s.host, port, s.auth);
  await withCtx(`NFS server (port ${port})`, rpc.connect());
  const nfs = new Nfs(rpc);
  nfs.close = () => rpc.close();
  return nfs;
}

/* Walks the export and returns { entries: [{p,size,mtime}], fhs: Map(rel -> file handle) } */
async function listLibrary(s, nfs, rootFh, maxDepth = 8, cancel = null) {
  const entries = [], fhs = new Map(), queue = [[rootFh, '', 0]];
  let warnings = 0;
  async function scanDir(fh, rel, depth) {
    let cookie = 0n, verf = Buffer.alloc(8);
    for (;;) {
      const page = await nfs.readdirplus(fh, cookie, verf);
      verf = page.verf;
      for (const e of page.entries) {
        if (cancel && cancel()) { const c = new Error('Stopped'); c.cancelled = c.fatal = true; throw c; }
        cookie = e.cookie;
        if (e.name === '.' || e.name === '..') continue;
        const p = rel ? rel + '/' + e.name : e.name;
        let { attrs, fh: efh } = e;
        const vid = VID.test(e.name), sub = SUB.test(e.name);
        if (!attrs || (!efh && (attrs.type === 2 || vid))) {
          try { const l = await nfs.lookup(fh, e.name); attrs = l.attrs || attrs; efh = l.fh; } catch (err) { if (err.fatal) throw err; continue; }
        }
        if (!attrs) continue;
        if (attrs.type === 2) { if (depth < maxDepth && efh && !SKIP_SEG.test(e.name)) queue.push([efh, p, depth + 1]); }
        else if (attrs.type === 1) {
          if (vid) { entries.push({ p, size: attrs.size, mtime: attrs.mtime }); fhs.set(p, efh); }
          else if (sub) entries.push({ p, size: 0, mtime: 0 });
        }
      }
      if (page.eof || !page.entries.length) break;
    }
  }
  await new Promise((resolve, reject) => {
    let running = 0, dead = false;
    const pump = () => {
      while (!dead && running < 8 && queue.length) {
        const job = queue.shift(); running++;
        scanDir(...job).catch(e => { if (e.fatal || job[1] === '') { dead = true; reject(e); } else warnings++; })
          .finally(() => { running--; pump(); });
      }
      if (!dead && !running && !queue.length) resolve();
    };
    pump();
  });
  return { entries, fhs, warnings };
}

// Descends into a sub-folder of the export (the "scan only this folder" setting)
async function descend(nfs, fh, subdir) {
  for (const part of String(subdir || '').replace(/\\/g, '/').split('/').filter(Boolean)) {
    if (part === '..') throw new Error('Bad path');
    fh = (await nfs.lookup(fh, part)).fh;
  }
  return fh;
}

module.exports = { Rpc, W, R, Nfs, mountRoot, listExports, openNfs, listLibrary, descend };
