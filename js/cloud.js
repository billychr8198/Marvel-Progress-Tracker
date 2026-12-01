/* ============================================================
   CLOUD — accounts and cross-device sync.

   Design:
   • This browser's localStorage stays the working copy. The app
     never waits on the network to log a day, and works offline.
   • When signed in, the whole studio is mirrored to one Firestore
     document: users/{uid}. Every save is pushed (debounced), and a
     live listener pulls changes made on other devices.
   • Copies are combined with mergeStates() from engine.js: per day,
     the newest edit or deletion wins. Merging is order-independent,
     so any number of devices converge on the same result.
   • If Firebase isn't configured, none of this runs and the site
     behaves exactly like the local-only version.
   ============================================================ */
(function(){
'use strict';

const $ = (s, r=document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const KEY_SKIP   = 'focus-initiative-skip-signin';
const KEY_LINK   = 'focus-initiative-linked-uid';
const KEY_DEVICE = 'focus-initiative-device';
const DEBOUNCE_MS = 1200;

const ls = {
  get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k, v); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} },
};
const deviceId = ls.get(KEY_DEVICE) || (() => {
  const id = 'd-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  ls.set(KEY_DEVICE, id); return id;
})();

let adapter = null;
let user = null;
let unwatch = null;
let firstSnapshot = true;
let status = 'off';
let statusDetail = '';
let lastSyncedAt = 0;
let pushTimer = null, pushing = null, dirty = false;
let gateMode = 'signin';

function configured(){
  const c = window.FIREBASE_CONFIG;
  return !!(c && typeof c === 'object' && c.apiKey && c.projectId);
}

/* ------------------------------------------------------------
   FIREBASE ADAPTER
   Everything Firebase-specific lives here, behind a small interface.
   ------------------------------------------------------------ */
async function firebaseAdapter(){
  const v = window.FIREBASE_SDK_VERSION || '13.1.0';
  const base = `https://www.gstatic.com/firebasejs/${v}`;
  const [appMod, authMod, fsMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
  ]);
  const app  = appMod.initializeApp(window.FIREBASE_CONFIG);
  const auth = authMod.getAuth(app);
  const db   = fsMod.initializeFirestore(app, { ignoreUndefinedProperties: true });
  const ref  = uid => fsMod.doc(db, 'users', uid);
  const shape = u => u && { uid:u.uid, email:u.email || '', name:u.displayName || '',
                            provider:(u.providerData[0] && u.providerData[0].providerId) || 'password' };

  return {
    onAuth(cb){ return authMod.onAuthStateChanged(auth, u => cb(shape(u))); },
    async signUp(email, pw, name){
      const cred = await authMod.createUserWithEmailAndPassword(auth, email, pw);
      if (name) await authMod.updateProfile(cred.user, { displayName:name });
      return shape(cred.user);
    },
    async signIn(email, pw){ return shape((await authMod.signInWithEmailAndPassword(auth, email, pw)).user); },
    async signInGoogle(){
      const p = new authMod.GoogleAuthProvider();
      p.setCustomParameters({ prompt:'select_account' });
      return shape((await authMod.signInWithPopup(auth, p)).user);
    },
    resetPassword(email){ return authMod.sendPasswordResetEmail(auth, email); },
    signOut(){ return authMod.signOut(auth); },
    deleteAccount(){ return authMod.deleteUser(auth.currentUser); },
    watch(uid, onData, onErr){
      return fsMod.onSnapshot(ref(uid), snap => {
        onData(snap.exists() ? snap.data() : null, { local: snap.metadata.hasPendingWrites });
      }, onErr);
    },
    write(uid, data){
      return fsMod.setDoc(ref(uid), Object.assign({}, data, { updatedAt: fsMod.serverTimestamp() }));
    },
    remove(uid){ return fsMod.deleteDoc(ref(uid)); },
  };
}

/* ------------------------------------------------------------
   STATUS
   ------------------------------------------------------------ */
const STATUS_LABEL = {
  off:'', connecting:'Connecting…', 'signed-out':'Sign in to sync', saving:'Saving…',
  synced:'Synced', offline:'Offline · saved here', error:'Sync problem',
};
function setStatus(s, detail){
  status = s; statusDetail = detail || '';
  const ob = $('#obSignin');
  if (ob) ob.hidden = s !== 'signed-out';
  const chip = $('#acctChip');
  if (!chip) return;
  if (s === 'off'){ chip.hidden = true; return; }
  chip.hidden = false;
  chip.dataset.state = s;
  const who = user ? (user.name || user.email.split('@')[0]) : '';
  $('#acctLabel').textContent = STATUS_LABEL[s] || s;
  $('#acctWho').textContent = who;
  chip.title = user ? `${user.email} — ${STATUS_LABEL[s]}${statusDetail ? ': ' + statusDetail : ''}` : STATUS_LABEL[s];
  const box = $('#acctBox');
  if (box && !box.hidden) paintSettings(box);
}

/* ------------------------------------------------------------
   PUSH (this device -> cloud)
   ------------------------------------------------------------ */
function payload(){
  return { state: JSON.parse(JSON.stringify(S)), deviceId, appVersion: 2 };
}
function schedulePush(){
  if (!user) return;
  dirty = true;
  setStatus(navigator.onLine === false ? 'offline' : 'saving');
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, DEBOUNCE_MS);
}
function pushNow(){
  clearTimeout(pushTimer);
  if (!user || !adapter || !dirty) return pushing || Promise.resolve();
  dirty = false;
  const size = JSON.stringify(S).length;
  if (size > 900000){
    setStatus('error', 'Your data is close to the 1 MB cloud limit. Export a backup from Settings.');
  }
  const uid = user.uid;
  setStatus(navigator.onLine === false ? 'offline' : 'saving');
  pushing = adapter.write(uid, payload())
    .then(() => { if (user && user.uid === uid){ lastSyncedAt = Date.now(); if (!dirty) setStatus('synced'); } })
    .catch(err => { dirty = true; setStatus('error', friendly(err)); })
    .finally(() => { pushing = null; });
  return pushing;
}
/* Wait for anything pending to reach the cloud — but never hang the UI. */
function flush(maxMs = 5000){
  const p = dirty ? pushNow() : (pushing || Promise.resolve());
  return Promise.race([p, new Promise(r => setTimeout(r, maxMs))]);
}

/* ------------------------------------------------------------
   PULL (cloud -> this device)
   ------------------------------------------------------------ */
function union(a, b){ const out = (a||[]).slice(); (b||[]).forEach(x => { if (!out.includes(x)) out.push(x); }); return out; }

function onRemote(doc, meta){
  if (meta && meta.local) return;          // our own write echoing back
  const remote = doc && doc.state ? doc.state : null;
  const wasFirst = firstSnapshot;
  firstSnapshot = false;
  const firstLink = wasFirst && ls.get(KEY_LINK) !== user.uid;

  if (!remote){
    // Brand-new account. Claim whatever progress this device already has.
    ls.set(KEY_LINK, user.uid);
    const n = Object.keys(S.logs).length;
    if (S.onboarded || n){
      dirty = true; pushNow();
      if (n && window.App) App.toast(`Your ${n} logged day${n>1?'s are':' is'} now saved to your account.`);
    }
    else setStatus('synced');
    return;
  }

  let merged = mergeStates(S, remote);
  let localOnly = 0;
  Object.keys(S.logs).forEach(d => { if (!remote.logs || !remote.logs[d]) localOnly++; });

  if (firstLink){
    // First time this device joins this account: the account's settings
    // win (if it has any), and subject/project/tag lists are combined.
    const rn = normalizeState(remote), ln = normalizeState(S);
    const metaSrc = rn.onboarded ? rn : ln;
    ['onboarded','profile','prefs','seenFinale'].forEach(k => { merged[k] = JSON.parse(JSON.stringify(metaSrc[k])); });
    merged.taxonomy = {
      subjects: union(rn.taxonomy.subjects, ln.taxonomy.subjects),
      projects: union(rn.taxonomy.projects, ln.taxonomy.projects),
      tags:     union(rn.taxonomy.tags,     ln.taxonomy.tags),
    };
    merged.metaUpdatedAt = Date.now();
    ls.set(KEY_LINK, user.uid);
  }

  const changedHere = stateSig(merged) !== stateSig(S);
  const cloudBehind = stateSig(merged) !== stateSig(remote);

  if (changedHere){
    replaceState(merged);
    if (window.App) App.applyRemote();
    if (firstLink && localOnly > 0 && window.App)
      App.toast(`Added ${localOnly} day${localOnly>1?'s':''} from this device to your account.`);
    else if (!wasFirst && window.App) App.toast('Updated from another device.');
  }
  if (cloudBehind){ dirty = true; pushNow(); }
  else { lastSyncedAt = Date.now(); if (!dirty) setStatus('synced'); }
}

/* ------------------------------------------------------------
   AUTH STATE
   ------------------------------------------------------------ */
function handleUser(u){
  if (unwatch){ try { unwatch(); } catch(e){} unwatch = null; }
  user = u;
  firstSnapshot = true;
  if (!u){
    setStatus('signed-out');
    if (ls.get(KEY_SKIP) !== '1') showGate();
    return;
  }
  ls.del(KEY_SKIP);
  hideGate();
  setStatus('saving');
  if (window.App && u.name) App.prefillName(u.name);
  unwatch = adapter.watch(u.uid, onRemote, err => setStatus('error', friendly(err)));
}

async function start(){
  window.onStateSaved = schedulePush;
  if (!configured()){ setStatus('off'); return; }
  setStatus('connecting');
  try {
    const factory = window.__CLOUD_ADAPTER_FACTORY__ || firebaseAdapter;
    adapter = await factory();
  } catch(e){
    console.warn('Sync unavailable', e);
    setStatus('error', "Couldn't reach the sync service. Progress is still saved on this device.");
    return;
  }
  adapter.onAuth(handleUser);
  window.addEventListener('online',  () => { if (user){ dirty = true; pushNow(); } });
  window.addEventListener('offline', () => { if (user) setStatus('offline'); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(1500); });
}

/* ------------------------------------------------------------
   ERRORS — Firebase codes in plain English
   ------------------------------------------------------------ */
function friendly(err){
  const code = (err && err.code) || '';
  const map = {
    'auth/invalid-email':          "That email address doesn't look right.",
    'auth/missing-email':          'Enter your email address.',
    'auth/missing-password':       'Enter your password.',
    'auth/invalid-credential':     'Email or password is incorrect.',
    'auth/wrong-password':         'Email or password is incorrect.',
    'auth/user-not-found':         'Email or password is incorrect.',
    'auth/email-already-in-use':   'An account with that email already exists. Try signing in.',
    'auth/weak-password':          'Use at least 6 characters for your password.',
    'auth/too-many-requests':      'Too many attempts. Wait a minute and try again.',
    'auth/network-request-failed': "Can't reach the server. Check your connection.",
    'auth/popup-closed-by-user':   'The Google window was closed before signing in.',
    'auth/cancelled-popup-request':'The Google window was closed before signing in.',
    'auth/popup-blocked':          'Your browser blocked the Google pop-up. Allow pop-ups for this site and try again.',
    'auth/unauthorized-domain':    "This site's address isn't on the Firebase allow-list yet (Authentication → Settings → Authorized domains).",
    'auth/operation-not-allowed':  "That sign-in method hasn't been switched on in Firebase yet.",
    'auth/requires-recent-login':  'For safety, sign out and back in, then try again.',
    'permission-denied':           'The cloud refused access. Check the Firestore security rules.',
    'unavailable':                 'The cloud is unreachable right now. Progress is saved on this device.',
  };
  return map[code] || (err && err.message ? err.message.replace(/^Firebase:\s*/,'').replace(/\s*\(.*\)\.?$/,'') : 'Something went wrong.');
}

/* ------------------------------------------------------------
   SIGN-IN GATE
   ------------------------------------------------------------ */
function showGate(){
  const g = $('#authGate'); if (!g) return;
  const hasLocal = S.onboarded || Object.keys(S.logs).length > 0;
  $('#gateLocalNote').hidden = !hasLocal;
  const n = Object.keys(S.logs).length;
  $('#gateLocalNote').innerHTML = `This device already has <b>${n} logged day${n===1?'':'s'}</b>. Sign in or create an account and they'll be added to it.`;
  setGateMode(gateMode);
  g.hidden = false;
}
function hideGate(){ const g = $('#authGate'); if (g) g.hidden = true; }

function setGateMode(m){
  gateMode = m;
  document.querySelectorAll('#authGate [data-gmode]').forEach(b => b.classList.toggle('is-on', b.dataset.gmode === m));
  $('#gateNameRow').hidden = m !== 'signup';
  $('#gatePwRow').hidden   = m === 'reset';
  $('#gateSubmit').textContent = { signin:'Sign in', signup:'Create account', reset:'Send reset link' }[m];
  $('#gatePw').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
  $('#gateForgot').hidden = m !== 'signin';
  $('#gateTabs').hidden = m === 'reset';
  $('#gateBackRow').hidden = m !== 'reset';
  $('#gateTitle').textContent = { signin:'Welcome back', signup:'Open your studio', reset:'Reset your password' }[m];
  gateMsg('');
}
function gateMsg(text, kind){
  const el = $('#gateMsg');
  el.textContent = text; el.hidden = !text;
  el.dataset.kind = kind || 'err';
}
function busy(on){
  ['#gateSubmit','#gateGoogle'].forEach(s => { const b = $(s); if (b) b.disabled = on; });
  $('#gateSubmit').classList.toggle('is-busy', on);
}

async function submitGate(e){
  e.preventDefault();
  if (!adapter) return gateMsg("Sync isn't available right now.");
  const email = $('#gateEmail').value.trim();
  const pw = $('#gatePw').value;
  const name = $('#gateName').value.trim();
  busy(true); gateMsg('');
  try {
    if (gateMode === 'signup')      await adapter.signUp(email, pw, name);
    else if (gateMode === 'signin') await adapter.signIn(email, pw);
    else {
      await adapter.resetPassword(email);
      gateMsg('If that email has an account, a reset link is on its way. Check your spam folder too.', 'ok');
    }
  } catch(err){ gateMsg(friendly(err)); }
  finally { busy(false); }
}
async function googleGate(){
  if (!adapter) return;
  busy(true); gateMsg('');
  try { await adapter.signInGoogle(); }
  catch(err){ gateMsg(friendly(err)); }
  finally { busy(false); }
}
function skipGate(){
  ls.set(KEY_SKIP, '1');
  hideGate();
  if (window.App) App.toast('Saving on this device only. Sign in any time from Settings.');
}

/* ------------------------------------------------------------
   ACCOUNT ACTIONS
   ------------------------------------------------------------ */
async function signOut(){
  if (!user) return;
  if (!confirm('Sign out? Your progress is safe in your account. It will be removed from this device until you sign in again.')) return;
  await flush();
  if (unwatch){ unwatch(); unwatch = null; }
  try { await adapter.signOut(); } catch(e){}
  ls.del(KEY_LINK);
  clearLocal();
  location.reload();
}
async function deleteAccount(){
  if (!user) return;
  if (!confirm('Delete your account and all synced progress? This cannot be undone.')) return;
  if (prompt('Type DELETE to confirm.') !== 'DELETE') return;
  const uid = user.uid;
  try {
    if (unwatch){ unwatch(); unwatch = null; }
    await adapter.remove(uid);
    await adapter.deleteAccount();
    ls.del(KEY_LINK); clearLocal();
    alert('Your account and synced progress have been deleted.');
    location.reload();
  } catch(err){
    alert(friendly(err));
    unwatch = adapter.watch(uid, onRemote, e => setStatus('error', friendly(e)));
  }
}
function syncNow(){ if (!user) return; dirty = true; pushNow(); if (window.App) App.toast('Syncing…'); }

/* ------------------------------------------------------------
   SETTINGS PANEL
   ------------------------------------------------------------ */
function ago(t){
  if (!t) return 'not yet';
  const s = Math.round((Date.now() - t)/1000);
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s/60)} min ago`;
  return new Date(t).toLocaleString();
}
function paintSettings(box){
  if (!box) return;
  if (!configured()){
    box.innerHTML = `<h3 class="set__h">Account &amp; sync</h3>
      <p class="set__d">Accounts aren't switched on for this copy of the site, so progress is saved in this browser only.
      Use Export a backup below to move it between devices.</p>`;
    return;
  }
  if (!user){
    box.innerHTML = `<h3 class="set__h">Account &amp; sync</h3>
      <p class="set__d">You're saving on this device only. Sign in to keep your studio in sync across your phone, laptop and anything else.
      Any days already logged here will be added to your account.</p>
      <div class="setactions"><button class="btn btn--primary btn--sm" type="button" id="acctOpenGate">Sign in or create account</button></div>
      ${status === 'error' ? `<p class="acct__err">${esc(statusDetail)}</p>` : ''}`;
    $('#acctOpenGate', box).onclick = () => { ls.del(KEY_SKIP); showGate(); };
    return;
  }
  const provider = user.provider === 'google.com' ? 'Google' : 'Email and password';
  box.innerHTML = `<h3 class="set__h">Account &amp; sync</h3>
    <div class="acct__row">
      <div class="acct__avatar">${esc((user.name || user.email || '?').trim()[0].toUpperCase())}</div>
      <div class="acct__id">
        <b>${esc(user.name || user.email.split('@')[0])}</b>
        <span>${esc(user.email)} · ${provider}</span>
      </div>
      <span class="acct__state" data-state="${status}"><i></i>${esc(STATUS_LABEL[status] || status)}</span>
    </div>
    <p class="set__d">Every change syncs automatically. Last synced ${ago(lastSyncedAt)}.</p>
    ${status === 'error' ? `<p class="acct__err">${esc(statusDetail)}</p>` : ''}
    <div class="setactions">
      <button class="btn btn--ghost btn--sm" type="button" id="acctSync">Sync now</button>
      <button class="btn btn--ghost btn--sm" type="button" id="acctOut">Sign out</button>
      <button class="btn btn--danger btn--sm" type="button" id="acctDel">Delete account</button>
    </div>`;
  $('#acctSync', box).onclick = syncNow;
  $('#acctOut', box).onclick = signOut;
  $('#acctDel', box).onclick = deleteAccount;
}

/* ------------------------------------------------------------
   WIRING
   ------------------------------------------------------------ */
function wire(){
  const g = $('#authGate'); if (!g) return;
  document.querySelectorAll('#authGate [data-gmode]').forEach(b => b.onclick = () => setGateMode(b.dataset.gmode));
  $('#gateForm').addEventListener('submit', submitGate);
  $('#gateGoogle').onclick = googleGate;
  $('#gateSkip').onclick = skipGate;
  $('#gateForgot').onclick = () => setGateMode('reset');
  $('#gateBack').onclick = () => setGateMode('signin');
  const obBtn = $('#obSigninBtn');
  if (obBtn) obBtn.onclick = () => { ls.del(KEY_SKIP); gateMode = 'signin'; showGate(); };
  $('#acctChip').onclick = () => {
    if (!user && status === 'signed-out'){ ls.del(KEY_SKIP); showGate(); return; }
    if (window.App) App.openTab('settings');
  };
}
document.addEventListener('DOMContentLoaded', wire);

window.Cloud = {
  start, flush, configured, paintSettings, schedulePush,
  get user(){ return user; },
  get status(){ return status; },
};
})();
