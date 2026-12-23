'use strict';
/* Pure login logic: password rules, authenticator codes (TOTP, RFC 6238), recovery codes and the wrong-password delay. */
const crypto = require('crypto');

const MIN = 12, MAX = 128;
// long but popular choices; shorter favourites are already refused by the length rule
const COMMON = new Set(('123456789012 1234567890123 123456123456 1q2w3e4r5t6y qwertyuiop123 qwerty123456 qwertyqwerty password1234 password12345 password123456 passwordpassword ' +
  'iloveyou1234 administrator administrator1 welcome12345 letmein12345 changeme1234 lozinka12345 lozinkalozinka entertainment minecraft123 1qaz2wsx3edc qazwsxedcrfv abc123456789 football1234 superman1234').split(' '));
function passwordProblem(pw, name) {
  pw = String(pw || '');
  if ([...pw].length < MIN) return `Password needs at least ${MIN} characters. A few unrelated words work well.`;
  if (pw.length > MAX) return `Password can have at most ${MAX} characters.`;
  const low = pw.toLowerCase().replace(/\s+/g, '');
  const n = String(name || '').toLowerCase();
  if (n.length >= 3 && low.includes(n)) return 'Password must not contain the user name.';
  const stem = low.replace(/[\d!?.@#$%&*_-]+$/, '');
  if (COMMON.has(low) || /^(password|passw0rd|qwerty|qwertz|lozinka|welcome|letmein|admin|nnes|nether)+$/.test(stem)) return 'That password is too common. Choose another one.';
  if (new Set(low).size < 5 || '01234567890123456789'.includes(low) || 'abcdefghijklmnopqrstuvwxyz'.includes(low)) return 'That password is too easy to guess (repeats or a simple sequence).';
  return null;
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32encode(buf) {
  let bits = 0, v = 0, out = '';
  for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } v &= (1 << bits) - 1; }
  if (bits) out += B32[(v << (5 - bits)) & 31];
  return out;
}
function b32decode(s) {
  let bits = 0, v = 0; const out = [];
  for (const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) { v = (v << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } v &= (1 << bits) - 1; }
  return Buffer.from(out);
}
const newSecret = () => b32encode(crypto.randomBytes(20));
function totp(secret, step, digits = 6) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', b32decode(secret)).update(msg).digest(), o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).padStart(digits, '0');
}
// the time step the code belongs to (one step of clock drift either way), or null. A step already used is refused.
function checkTotp(secret, code, lastStep = 0, now = Date.now()) {
  const c = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const at = Math.floor(now / 30000);
  for (const s of [at, at - 1, at + 1]) if (s > lastStep && totp(secret, s) === c) return s;
  return null;
}
const otpUri = (secret, name) => `otpauth://totp/NNES:${encodeURIComponent(name)}?secret=${secret}&issuer=NNES`;

const clean = c => String(c || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
const codeHash = c => crypto.createHash('sha256').update(clean(c)).digest('hex');
function newRecoveryCodes(n = 8) {
  const codes = Array.from({ length: n }, () => b32encode(crypto.randomBytes(8)).slice(0, 12).match(/.{4}/g).join('-'));
  return { codes, hashes: codes.map(codeHash) };
}
// spends the code: returns the remaining hashes, or null if it is not one of them
const useRecovery = (hashes, code) => { const i = (hashes || []).indexOf(codeHash(code)); return i < 0 || clean(code).length !== 12 ? null : hashes.filter((_, k) => k !== i); };

// five free tries, then a wait that doubles from 30 seconds up to 15 minutes
function makeThrottle(store, save, now = Date.now) {
  const key = n => String(n || '').toLowerCase().slice(0, 40);
  return {
    check(name) { const e = store()[key(name)]; if (e && e.until > now()) throw new Error(`Too many wrong tries. Wait ${Math.ceil((e.until - now()) / 1000)} seconds.`); },
    fail(name) { const e = store()[key(name)] || (store()[key(name)] = { n: 0, until: 0 }); e.n++; if (e.n >= 5) e.until = now() + Math.min(900, 30 * 2 ** (e.n - 5)) * 1000; save(); },
    ok(name) { delete store()[key(name)]; save(); }
  };
}
module.exports = { MIN, passwordProblem, newSecret, totp, checkTotp, otpUri, b32encode, b32decode, newRecoveryCodes, useRecovery, makeThrottle };
