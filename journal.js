'use strict';
/* Activity log (shared by every PC: one small file per action in a hidden folder on the server), undo, and the executor
   for multi-step changes. `f` is the file system from withFs in main.js. */
const crypto = require('crypto');
const fsops = require('./fsops');
const LOG = '.nnes-log', KEEP = 300;
const join = (d, n) => (d ? d + '/' + n : n);
const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const safe = p => { const a = String(p).split('/'); if (!p || a.some(s => !s || s === '.' || s === '..' || s.startsWith('.') || /[\\\0]/.test(s))) throw new Error('The log entry is damaged'); return p; };

async function add(f, entry) {
  if (!(await f.exists(LOG))) await f.mkdir(LOG, '');
  const id = Date.now().toString(36).padStart(9, '0') + '-' + crypto.randomBytes(3).toString('hex');
  await f.writeFile(`${LOG}/${id}.json`, Buffer.from(JSON.stringify({ ...entry, when: Date.now() })));
  const names = (await f.list(LOG)).map(e => e.name).filter(n => n.endsWith('.json')).sort();
  for (const n of names.slice(0, Math.max(0, names.length - KEEP))) {
    await f.removeFile(`${LOG}/${n}`);
    if (await f.exists(`${LOG}/${n.slice(0, -5)}.undone`)) await f.removeFile(`${LOG}/${n.slice(0, -5)}.undone`);
  }
  return id;
}
async function read(f, id) { return JSON.parse((await f.readFile(`${LOG}/${id}.json`)).toString('utf8')); }
async function list(f, limit = 100) {
  if (!(await f.exists(LOG))) return [];
  const names = (await f.list(LOG)).map(e => e.name), undone = new Set(names.filter(n => n.endsWith('.undone')).map(n => n.slice(0, -7)));
  const out = [];
  for (const n of names.filter(x => /^[a-z0-9]+-[a-f0-9]+\.json$/.test(x)).sort().reverse().slice(0, limit)) {
    const id = n.slice(0, -5);
    try { const e = await read(f, id); out.push({ id, when: e.when, by: e.by, action: e.action, text: e.text, undone: undone.has(id), canUndo: !undone.has(id) && !!e.undo }); } catch { /* unreadable entry */ }
  }
  return out;
}

const empty = async (f, p) => (await f.list(p)).length === 0;
const occupied = async (f, from, to) => !(f.caseInsensitive && from.toLowerCase() === to.toLowerCase()) && f.exists(to);
/* steps: ['mkdir', p, like] | ['move', from, to] | ['rmdir', p]. All or nothing: a failure takes back what was done. */
async function run(f, steps) {
  const done = [];
  try {
    for (const [op, a, b] of steps) {
      if (op === 'mkdir') { if (await f.exists(a)) throw new Error('"' + a + '" already exists'); await f.mkdir(a, b === undefined ? dirOf(a) : b); }
      else if (op === 'move') { if (await occupied(f, a, b)) throw new Error('"' + b + '" already exists'); await f.rename(a, b); }
      else { if (!(await f.exists(a))) continue; if (!(await empty(f, a))) throw new Error('"' + a + '" is not empty'); await f.removeDir(a); }
      done.push([op, a, b]);
    }
  } catch (err) {
    for (const s of done.reverse()) { try { await back(f, s); } catch { /* report the first problem */ } }
    throw err;
  }
  return done;
}
const back = (f, [op, a, b]) => (op === 'mkdir' ? f.removeDir(a) : op === 'move' ? f.rename(b, a) : f.mkdir(a, dirOf(a)));
const movesOf = steps => steps.filter(s => s[0] === 'move').map(s => [s[1], s[2]]);
// the steps that take back `steps`
const inverse = steps => steps.slice().reverse().map(([op, a, b]) => (op === 'mkdir' ? ['rmdir', a] : op === 'move' ? ['move', b, a] : ['mkdir', a]));

async function undo(f, id) {
  if (!/^[a-z0-9]+-[a-f0-9]+$/.test(String(id))) throw new Error('Unknown log entry');
  const e = await read(f, id);
  if (!e.undo || await f.exists(`${LOG}/${id}.undone`)) throw new Error('This can no longer be undone');
  let moves = [];
  if (e.undo.bin) {
    const items = (await fsops.binList(f)).filter(x => x.id === e.undo.bin);
    if (!items.length) throw new Error('Those items are no longer in the Recycle bin');
    for (const x of items) if (await f.exists(x.from)) throw new Error('"' + x.from + '" already exists, so nothing was undone');
    for (const x of items) await fsops.restore(f, x.id, x.n);
  } else {
    const steps = e.undo.steps.map(([op, a, b]) => (op === 'move' ? [op, safe(a), safe(b)] : [op, safe(a)]));
    for (const [op, a] of steps) if (op === 'move' && a === '') throw new Error('The log entry is damaged');
    const first = inverse(steps).find(s => s[0] === 'move');
    if (first && !(await f.exists(first[1]))) throw new Error('"' + first[1] + '" is no longer there, so this cannot be undone');
    moves = movesOf(await run(f, inverse(steps)));
  }
  await f.writeFile(`${LOG}/${id}.undone`, Buffer.from('1'));
  return { moves, text: e.text };
}
module.exports = { LOG, add, list, undo, run, movesOf, join };
