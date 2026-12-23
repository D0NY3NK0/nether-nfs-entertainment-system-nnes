'use strict';
/* My account (click your name): password, authenticator app (2FA), recovery codes. Plus the screens around signing in. */
const pwHint = 'At least 12 characters. A few unrelated words work well.';

function codesHtml(codes) {
  return `<p class="warn"><b>Save these recovery codes now. They are shown only once.</b></p>
    <p class="note">Each one works once: to set a new password if you forget it, or to sign in without your phone. Keep them somewhere other than this PC.</p>
    <pre class="codes">${codes.join('\n')}</pre>`;
}
function showCodes(codes) {
  const M = openModal(undefined, true);
  M.set(`${head('Recovery codes', false)}${codesHtml(codes)}<div class="acts"><button class="btn" data-copy>Copy</button><button class="btn primary" data-saved>I have saved them</button></div>`);
  M.dlg.addEventListener('click', e => {
    if (e.target.closest('[data-copy]')) navigator.clipboard.writeText(codes.join('\n')).then(() => toast('Copied'), () => toast('Select the codes and copy them', true));
    if (e.target.closest('[data-saved]')) M.close();
  });
}
// forced: after an admin reset the dialog stays until a new password is set
async function accountDialog(forced) {
  const M = openModal(undefined, forced);
  const main = async () => {
    const a = await api.account.info();
    M.set(`${head(forced ? 'Choose a new password' : 'My account: ' + a.name, !forced)}
      ${forced ? '<p class="warn">An admin gave you a temporary password. Choose your own to continue.</p>' : ''}
      <form class="form" data-form="password"><label class="wide">${forced ? 'Temporary password' : 'Current password'}<input name="current" type="password" autocomplete="current-password" required></label>
        <label>New password<input name="next" type="password" autocomplete="new-password" minlength="12" required></label><label>New password again<input name="again" type="password" autocomplete="new-password" required></label>
        <p class="note wide">${pwHint}</p><div class="acts wide"><button class="btn primary">Change password</button></div></form>
      ${forced ? '' : `<h3>Two-factor sign-in (authenticator app)</h3><p class="note">${a.twoFactor ? '<b class="ok">On.</b> Signing in asks for a code from your phone.' : 'Off. Works with Google Authenticator and similar apps. No internet or Google account needed.'}</p>
      <form class="form" data-form="${a.twoFactor ? 'off' : 'start'}"><label class="wide">Current password<input name="pw" type="password" required></label><div class="acts wide"><button class="btn">${a.twoFactor ? 'Turn 2FA off' : 'Set up 2FA'}</button></div></form>
      <h3>Recovery codes</h3><p class="note">${a.codesLeft ? a.codesLeft + ' unused codes left. New codes replace the old ones.' : '<b class="bad">You have none.</b> Without them a forgotten password can only be reset by another admin.'}</p>
      <form class="form" data-form="codes"><label class="wide">Current password<input name="pw" type="password" required></label><div class="acts wide"><button class="btn">Make new codes</button></div></form>`}`);
  };
  M.dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const kind = e.target.dataset.form, d = Object.fromEntries(new FormData(e.target));
    try {
      if (kind === 'password') {
        if (d.next !== d.again) return toast('The two new passwords differ', true);
        await api.account.password(d.current, d.next); toast('Password changed');
        if (forced) return M.close();
        return main();
      }
      if (kind === 'codes') { const codes = await api.account.codes(d.pw); await main(); return showCodes(codes); }
      if (kind === 'off') { await api.account.off2fa(d.pw); toast('2FA is off'); return main(); }
      if (kind === 'start') {
        const s = await api.account.start2fa(d.pw);
        return M.set(`${head('Set up 2FA')}<p>1. In Google Authenticator tap <b>+</b>, then <b>Scan a QR code</b>.</p><div class="qr">${s.qr}</div>
          <p class="note">Cannot scan? Choose "Enter a setup key" and type: <b class="key">${s.secret}</b> (time based).</p>
          <form class="form" data-form="confirm"><label class="wide">2. Type the 6-digit code the app shows<input name="code" inputmode="numeric" autocomplete="one-time-code" required></label><div class="acts wide"><button class="btn primary">Turn 2FA on</button></div></form>`);
      }
      if (kind === 'confirm') { const codes = await api.account.confirm2fa(d.code); toast('2FA is on'); await main(); return showCodes(codes); }
    } catch (err) { toast(err.message, true); }
  });
  await main();
}
function forgotScreen() {
  $('#root').innerHTML = `<div class="auth"><div class="authbox">${logo(7)}
    <h1 class="title">NNES</h1><p class="sub">Forgot the password</p>
    <form id="ff"><label>Username<input name="u" required autofocus></label><label>Recovery code<input name="code" placeholder="XXXX-XXXX-XXXX" required></label>
    <label>New password<input name="p" type="password" autocomplete="new-password" minlength="12" required></label>
    <p class="hint">${pwHint}<br>No recovery codes? Ask another admin to reset your password under Settings, Users.</p>
    <div class="err" id="ae"></div><button class="btn primary">Set new password</button><button type="button" class="btn" id="back">Back to sign in</button></form></div></div>`;
  $('#back').onclick = () => authScreen('login');
  $('#ff').onsubmit = async e => {
    e.preventDefault(); const d = new FormData(e.target);
    try { const r = await api.forgot(d.get('u'), d.get('code'), d.get('p')); authScreen('login'); toast(`Password changed. ${r.left} recovery codes left.`); }
    catch (err) { $('#ae').textContent = err.message; }
  };
}
// what has to happen right after signing in
function afterSignIn(r) {
  if (r.mustChange) return accountDialog(true);
  if (r.recoveryCodes) return showCodes(r.recoveryCodes);
  if (r.weak) toast('Your password is weaker than the new rules. Click your name at the top right to change it.', true);
  else if (r.noCodes) toast('Tip: click your name to make recovery codes, in case you forget the password.');
}
