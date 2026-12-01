/* ============================================================
   ENGINE — state, storage, and the studio economy.

   Indicators are never mutated in place. They are REPLAYED from
   the full log history every time anything changes, so editing or
   deleting a past day correctly rewrites the whole timeline.
   ============================================================ */

const CFG = {
  TOTAL_DAYS: 183,
  KEY: 'focus-initiative-v1',

  /* --- starting position: a small comics imprint --- */
  SEED_NET_WORTH: 50e6,      // $50M in assets
  START_POP: 3.5,            // near-zero public awareness (0-100 index)
  START_SHARE: 5.5,          // 5.5% of the comics market
  SHARE_CAP: 42,             // realistic ceiling for a single publisher

  /* --- market sizing --- */
  COMICS_MARKET_ANNUAL: 1.25e9,   // US comics + graphic novel market, $1.25B/yr

  /* --- growth damping (keeps 183 days from saturating instantly) --- */
  POP_RATE: 0.35,
  SHARE_RATE: 0.30,

  /* --- box office --- */
  DAILY_GROSS_BASE: 4.2e6,   // slate earning per production day at zero fame
  FILM_EVERY: 12,            // a wide release every 12 logged days (~15 films)
  FILM_BASE: 150e6,

  /* --- margins (studio economics) --- */
  BO_NET_MARGIN: 0.18,       // studio's net after rental split + P&A
  COMICS_NET_MARGIN: 0.28,
  MERCH_NET_MARGIN: 0.45,    // licensing is high-margin
  MERCH_RATIO: 1.10,         // merch revenue vs box office for a hot franchise

  /* --- brand valuation (royalty-relief method) --- */
  //  The 183-day run represents roughly three years of studio operation
  //  (15 wide releases at ~5 per year), so 61 logged days = one studio year.
  //  Brand value is built on a TRAILING one-year run-rate, never on the
  //  lifetime cumulative — annualising a career total would wildly overstate it.
  DAYS_PER_YEAR: 61,
  ROYALTY_MIN: 0.05,
  ROYALTY_MAX: 0.09,
  MULTIPLE_MIN: 8,
};

/* Hours -> indicator boost. Bands are inclusive of the lower bound. */
const BANDS = {
  study: [[1,2,0.010],[2,3,0.025],[3,4,0.030],[4,6,0.050],[6,8,0.070],[8,Infinity,0.100]],
  work:  [[1,2,0.015],[2,3,0.030],[3,4,0.050],[4,6,0.070],[6,8,0.090],[8,Infinity,0.110]],
};

function boostFor(kind, hours){
  const h = Number(hours) || 0;
  if (h < 1) return 0;
  for (const [lo, hi, b] of BANDS[kind]) if (h >= lo && h < hi) return b;
  return 0;
}
function bandLabel(kind, hours){
  const h = Number(hours) || 0;
  if (h < 1) return 'under 1h — no boost';
  const b = boostFor(kind, hours);
  return `+${(b*100).toFixed(1).replace(/\.0$/,'')}% boost`;
}

/* ------------------------------------------------------------
   A day holds a list of SESSIONS. Each session is one subject or
   one project with its own hours, so a single day can hold
   "Physics 2h, Maths 2h, GAP 2h, Uniqlo 4h" = 10h across 4 sessions.
   ------------------------------------------------------------ */
function dayTotals(L){
  if (!L) return { study:0, work:0, total:0, sessions:0, subjects:0, projects:0 };
  const e = L.entries || [];
  let study = 0, work = 0, subs = new Set(), projs = new Set();
  e.forEach(x => {
    const h = Math.max(0, Number(x.hours) || 0);
    if (x.kind === 'work'){ work += h; if (x.label) projs.add(x.label); }
    else { study += h; if (x.label) subs.add(x.label); }
  });
  return { study, work, total:study+work, sessions:e.length,
           subjects:subs.size, projects:projs.size };
}

/* Boosts are earned on the DAY'S TOTAL per category, not per session —
   otherwise splitting 4h into two 2h rows would pay less than logging it
   in one go, which would punish people for tracking honestly. */
function dayBoost(L){
  const t = dayTotals(L);
  return boostFor('study', t.study) + boostFor('work', t.work);
}

/* Older saves stored one lump figure per category. Split those evenly
   across whatever subjects/projects were attached so nothing is lost. */
function migrateDay(L){
  if (!L || L.entries) return L;
  const entries = [];
  const spread = (hours, labels, kind) => {
    const h = Math.max(0, Number(hours) || 0);
    if (h <= 0) return;
    const ls = (labels && labels.length) ? labels : [''];
    const each = h / ls.length;
    ls.forEach(label => entries.push({ kind, hours: Math.round(each*100)/100, label }));
  };
  spread(L.study, L.subjects, 'study');
  spread(L.work,  L.projects, 'work');
  return { entries, tags: L.tags || [], note: L.note || '' };
}

/* Films get released in order as the franchise grows. */
const FILM_TITLES = [
  'The First Assignment','Breaking Point','Deep Focus','The Long Session',
  'Momentum','Second Wind','The Streak','Compound Interest','No Days Off',
  'Critical Mass','The Grind Protocol','Terminal Velocity','Full Roster',
  'Endgame Hours','The Final Cut','Overtime','Afterglow','One More Rep',
];

const TIER_META = {
  1:{ name:'The Absolute Icons', color:'#F5B31C', span:20 },
  2:{ name:'Major Heroes',       color:'#EC1D24', span:30 },
  3:{ name:'Prominent Heroes',   color:'#B23BD6', span:40 },
  4:{ name:'Established Heroes', color:'#17B8E8', span:40 },
  5:{ name:'Notable Heroes',     color:'#4FBF6A', span:53 },
};

/* ------------------------------------------------------------
   STATE
   ------------------------------------------------------------ */
const defaultState = () => ({
  version: 2,
  onboarded: false,
  profile: { name:'', studio:'Marvel Studios', mode:'both', goal:4 },
  prefs: { video:true, reduceMotion:false, hideLocked:false },
  taxonomy: { subjects:[], projects:[], tags:[] },
  logs: {},          // 'YYYY-MM-DD' -> { entries:[{kind,label,hours}], tags[], note, updatedAt }
  deleted: {},       // 'YYYY-MM-DD' -> ms timestamp. Remembers deletions so sync can't resurrect them.
  metaUpdatedAt: 0,  // when profile / prefs / subjects / projects / tags last changed
  seenFinale: false,
});

let S = defaultState();

/* ------------------------------------------------------------
   NORMALISE — one gate every state passes through, whether it
   came from this browser, a backup file, or another device.
   ------------------------------------------------------------ */
function normalizeState(raw){
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  const out = Object.assign(base, raw);
  out.profile  = Object.assign(defaultState().profile,  raw.profile  || {});
  out.prefs    = Object.assign(defaultState().prefs,    raw.prefs    || {});
  out.taxonomy = Object.assign(defaultState().taxonomy, raw.taxonomy || {});
  ['subjects','projects','tags'].forEach(k => { if (!Array.isArray(out.taxonomy[k])) out.taxonomy[k] = []; });
  out.logs = {};
  Object.keys(raw.logs || {}).forEach(d => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const day = migrateDay(raw.logs[d]);
    if (!day) return;
    out.logs[d] = {
      entries: (day.entries || []).map(e => ({
        kind: e.kind === 'work' ? 'work' : 'study',
        label: String(e.label || ''),
        hours: Math.max(0, Number(e.hours) || 0),
      })),
      tags: Array.isArray(day.tags) ? day.tags.slice() : [],
      note: String(day.note || ''),
      updatedAt: Number(raw.logs[d].updatedAt) || 0,
    };
  });
  out.deleted = {};
  Object.keys(raw.deleted || {}).forEach(d => { out.deleted[d] = Number(raw.deleted[d]) || 0; });
  out.metaUpdatedAt = Number(raw.metaUpdatedAt) || 0;
  out.version = 2;
  return out;
}

/* ------------------------------------------------------------
   CHANGE TRACKING
   save() compares each day against what was last saved and stamps
   anything that changed. No call site has to remember to do it,
   which is what keeps cross-device merging trustworthy.
   ------------------------------------------------------------ */
const daySig  = L => JSON.stringify([L.entries, L.tags, L.note]);
const metaSig = st => JSON.stringify([st.onboarded, st.profile, st.prefs, st.taxonomy, st.seenFinale]);
let lastSigs = { logs:{}, meta:'' };

function snapshotSigs(){
  lastSigs = { logs:{}, meta: metaSig(S) };
  Object.keys(S.logs).forEach(d => { lastSigs.logs[d] = daySig(S.logs[d]); });
}
function stampChanges(now){
  Object.keys(S.logs).forEach(d => {
    if (lastSigs.logs[d] !== daySig(S.logs[d])){
      S.logs[d].updatedAt = now;
      delete S.deleted[d];
    }
  });
  Object.keys(lastSigs.logs).forEach(d => { if (!S.logs[d]) S.deleted[d] = now; });
  if (metaSig(S) !== lastSigs.meta) S.metaUpdatedAt = now;
}

function load(){
  let upgrade = false;
  try {
    const raw = localStorage.getItem(CFG.KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      upgrade = (parsed.version || 1) < 2;
      S = normalizeState(parsed);
    }
  } catch(e){ console.warn('Could not read saved data, starting fresh.', e); }
  snapshotSigs();
  if (upgrade) writeLocal();
  return S;
}
function writeLocal(){
  try { localStorage.setItem(CFG.KEY, JSON.stringify(S)); return true; }
  catch(e){ console.warn('Could not save.', e); return false; }
}

/* Every user-made change ends here. */
function save(){
  stampChanges(Date.now());
  const ok = writeLocal();
  snapshotSigs();
  if (typeof window !== 'undefined' && typeof window.onStateSaved === 'function'){
    try { window.onStateSaved(); } catch(e){ console.warn(e); }
  }
  return ok;
}

/* Swap in a state that came from sync. Not stamped, not echoed back. */
function replaceState(next){
  S = normalizeState(next);
  writeLocal();
  snapshotSigs();
}
function clearLocal(){
  try { localStorage.removeItem(CFG.KEY); } catch(e){}
  S = defaultState(); snapshotSigs();
}

/* ------------------------------------------------------------
   MERGE — combine two copies of the same account.
   Per day, the most recent edit or deletion wins. Settings move as
   one block, newest wins. Deterministic and order-independent:
   merge(a,b) and merge(b,a) give the same answer, so devices that
   sync in any order end up identical.
   ------------------------------------------------------------ */
function mergeStates(aRaw, bRaw){
  const a = normalizeState(aRaw), b = normalizeState(bRaw);
  const out = defaultState();

  // Settings block
  const metaWinner = (a.metaUpdatedAt !== b.metaUpdatedAt)
    ? (a.metaUpdatedAt > b.metaUpdatedAt ? a : b)
    : (metaSig(a) >= metaSig(b) ? a : b);
  ['onboarded','profile','prefs','taxonomy','seenFinale','metaUpdatedAt'].forEach(k => {
    out[k] = JSON.parse(JSON.stringify(metaWinner[k]));
  });
  // Neither copy should forget a subject/project/tag that was used in a log.
  // (Handled implicitly: labels live on the entries themselves.)

  const dates = new Set([
    ...Object.keys(a.logs), ...Object.keys(b.logs),
    ...Object.keys(a.deleted), ...Object.keys(b.deleted),
  ]);
  dates.forEach(d => {
    const cands = [];
    if (a.logs[d]) cands.push({ t:a.logs[d].updatedAt, log:a.logs[d] });
    if (b.logs[d]) cands.push({ t:b.logs[d].updatedAt, log:b.logs[d] });
    const del = Math.max(a.deleted[d] || 0, b.deleted[d] || 0);
    if (a.deleted[d] !== undefined || b.deleted[d] !== undefined) cands.push({ t:del, log:null });
    cands.sort((x,y) => (y.t - x.t) ||
      // Tie-break: a real log beats a deletion; otherwise compare content so the result is stable.
      ((y.log ? 1 : 0) - (x.log ? 1 : 0)) ||
      (x.log && y.log ? (daySig(y.log) > daySig(x.log) ? 1 : -1) : 0));
    const win = cands[0];
    if (win.log) out.logs[d] = JSON.parse(JSON.stringify(win.log));
    else out.deleted[d] = win.t;
  });
  return out;
}

/* A cheap fingerprint for "are these two states the same?" */
function stateSig(st){
  const n = normalizeState(st);
  const days = Object.keys(n.logs).sort().map(d => [d, n.logs[d].updatedAt, daySig(n.logs[d])]);
  const dels = Object.keys(n.deleted).sort().map(d => [d, n.deleted[d]]);
  return JSON.stringify([n.metaUpdatedAt, metaSig(n), days, dels]);
}

/* ------------------------------------------------------------
   DATE HELPERS  (all local-time, no UTC drift)
   ------------------------------------------------------------ */
const pad = n => String(n).padStart(2,'0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fromISO = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d); };
const todayISO = () => iso(new Date());
function addDays(d, n){ const x = new Date(d); x.setDate(x.getDate()+n); return x; }
function startOfWeek(d){ const x = new Date(d); const dow = (x.getDay()+6)%7; x.setDate(x.getDate()-dow); x.setHours(0,0,0,0); return x; }

/* ------------------------------------------------------------
   THE REPLAY — rebuilds every indicator from scratch
   ------------------------------------------------------------ */
function simulate(){
  const dates = Object.keys(S.logs)
    .filter(d => dayTotals(S.logs[d]).total >= 1)
    .sort();

  let pop     = CFG.START_POP;
  let share   = CFG.START_SHARE;
  let boxOffice = 0, comics = 0, merch = 0;

  const timeline = [];   // one snapshot per logged day
  const films = [];

  dates.forEach((date, i) => {
    const L = S.logs[date];
    const T = dayTotals(L);
    const b = dayBoost(L);

    const before = { pop, share, boxOffice, netWorth:0, brandValue:0 };

    // 1. Awareness saturates toward 100 — each point gets harder to win.
    pop += (100 - pop) * b * CFG.POP_RATE;

    // 2. Market share saturates toward a realistic publisher ceiling.
    share += (CFG.SHARE_CAP - share) * b * CFG.SHARE_RATE;

    // 3. Theatrical earnings for the day, scaled by public awareness.
    const dayGross = CFG.DAILY_GROSS_BASE * (1 + pop/9) * (1 + b*2);
    boxOffice += dayGross;

    // 4. Comics revenue = your slice of the market, per day.
    comics += (CFG.COMICS_MARKET_ANNUAL/365) * (share/100);

    // 5. Licensing and merchandising ride on theatrical performance.
    merch += dayGross * CFG.MERCH_RATIO * (0.3 + pop/100);

    // 6. Wide release every FILM_EVERY logged days.
    let film = null;
    if ((i+1) % CFG.FILM_EVERY === 0) {
      const gross = CFG.FILM_BASE * Math.pow(1 + pop/22, 1.35) * (1 + share/60);
      boxOffice += gross;
      merch += gross * 0.9 * (0.3 + pop/100);
      film = { title: FILM_TITLES[films.length % FILM_TITLES.length], gross, date, n: films.length+1 };
      films.push(film);
    }

    // 7. Net worth = seed capital + retained earnings across three divisions.
    const netWorth = CFG.SEED_NET_WORTH
      + boxOffice * CFG.BO_NET_MARGIN
      + comics    * CFG.COMICS_NET_MARGIN
      + merch     * CFG.MERCH_NET_MARGIN;

    // 8. Brand value, royalty-relief method:
    //    trailing one-year revenue x notional royalty rate x earnings multiple.
    const days = i + 1;
    const totalRev = boxOffice + comics + merch;
    const window = Math.min(days, CFG.DAYS_PER_YEAR);
    const revAtWindowStart = days > CFG.DAYS_PER_YEAR
      ? timeline[days - CFG.DAYS_PER_YEAR - 1].totalRev : 0;
    // Scale up if we haven't yet lived a full studio year.
    const annualRev = (totalRev - revAtWindowStart) * (CFG.DAYS_PER_YEAR / window);
    const royalty = CFG.ROYALTY_MIN + (pop/100) * (CFG.ROYALTY_MAX - CFG.ROYALTY_MIN);
    const multiple = CFG.MULTIPLE_MIN + (pop/100)*10 + (share/CFG.SHARE_CAP)*4;
    const brandValue = annualRev * royalty * multiple;

    timeline.push({
      date, day: days, boost: b,
      hours: T.total, totals: T,
      popularity: pop, marketShare: share,
      boxOffice, netWorth, brandValue,
      comics, merch, film, totalRev, annualRev,
      delta: {
        popularity: pop - before.pop,
        marketShare: share - before.share,
        boxOffice: boxOffice - before.boxOffice,
      }
    });
  });

  const last = timeline[timeline.length-1];
  return {
    dates, timeline, films,
    day: dates.length,
    indicators: last ? {
      marketShare: last.marketShare,
      popularity:  last.popularity,
      netWorth:    last.netWorth,
      brandValue:  last.brandValue,
      boxOffice:   last.boxOffice,
    } : {
      marketShare: CFG.START_SHARE,
      popularity:  CFG.START_POP,
      netWorth:    CFG.SEED_NET_WORTH,
      brandValue:  CFG.SEED_NET_WORTH * 0.6,
      boxOffice:   0,
    },
    complete: dates.length >= CFG.TOTAL_DAYS,
  };
}

/* ------------------------------------------------------------
   ROSTER — which heroes are unlocked, in date order
   ------------------------------------------------------------ */
function roster(sim){
  const map = new Map();  // heroId -> { date, day }
  sim.dates.forEach((date, i) => {
    if (i < HEROES.length) map.set(HEROES[i].id, { date, day: i+1 });
  });
  return map;
}
function phaseFor(count){
  // Unlock order runs Tier 5 -> Tier 1.
  let acc = 0;
  for (const t of [5,4,3,2,1]) {
    acc += TIER_META[t].span;
    if (count < acc) return t;
  }
  return 1;
}

/* ------------------------------------------------------------
   FORMATTERS
   ------------------------------------------------------------ */
function money(v){
  const a = Math.abs(v);
  if (a >= 1e12) return '$' + (v/1e12).toFixed(2) + 'T';
  if (a >= 1e9)  return '$' + (v/1e9 ).toFixed(2) + 'B';
  if (a >= 1e6)  return '$' + (v/1e6 ).toFixed(1) + 'M';
  if (a >= 1e3)  return '$' + (v/1e3 ).toFixed(0) + 'K';
  return '$' + v.toFixed(0);
}
function pct(v, dp = 1){ return v.toFixed(dp) + '%'; }
function hrs(v){
  const h = Math.floor(v);
  const m = Math.round((v - h) * 60);
  if (h === 0) return m + 'm';
  return m ? `${h}h ${m}m` : `${h}h`;
}
const niceDate = s => fromISO(s).toLocaleDateString(undefined,{ weekday:'short', day:'numeric', month:'short', year:'numeric' });
const shortDate = s => fromISO(s).toLocaleDateString(undefined,{ day:'numeric', month:'short' });
