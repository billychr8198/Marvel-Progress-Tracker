/* ============================================================
   APP — rendering, interaction, and the unlock sequence.
   ============================================================ */
(function(){
'use strict';

const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

let SIM = null;          // current simulation
let ROSTER = new Map();  // heroId -> { date, day }
let viewMonth = new Date();
let openDate = null;     // date being edited in the log modal
let reportRange = 'daily';
let lineMetric = 'popularity';
let tierFilter = 'all';
let queue = [];          // pending post-save cinematics

/* ------------------------------------------------------------
   BOOT
   ------------------------------------------------------------ */
let onboardWired = false;
function showStage(){
  if (S.onboarded){ $('#onboard').hidden = true; $('#app').hidden = false; }
  else {
    $('#app').hidden = true; $('#onboard').hidden = false;
    if (!onboardWired){ onboardWired = true; initOnboard(); }
  }
}
function boot(){
  load();
  applyMotion();
  refresh();
  showStage();
  wire();
  if (window.Cloud) Cloud.start();
}
function applyMotion(){ document.body.classList.toggle('no-motion', !!S.prefs.reduceMotion); }

function refresh(){
  SIM = simulate();
  ROSTER = roster(SIM);
  renderStatus();
  renderPhase();
  renderCalendar();
  renderReports();
  renderCollection();
  renderGuide();
  renderSettings();
  $('#studioName').textContent = S.profile.studio || 'Marvel Studios';
}

/* ------------------------------------------------------------
   ONBOARDING
   ------------------------------------------------------------ */
let obStep = 1;
const obDraft = { subjects:[], projects:[], tags:[] };

function initOnboard(){
  $('#obStudio').placeholder = 'Marvel Studios';
  renderObChips();
  $('#obNext').onclick = () => {
    if (obStep === 1) {
      S.profile.name   = $('#obName').value.trim();
      S.profile.studio = $('#obStudio').value.trim() || 'Marvel Studios';
    }
    if (obStep === 2) {
      S.profile.goal = Math.max(0.5, Number($('#obGoal').value) || 4);
    }
    if (obStep === 3) {
      S.taxonomy.subjects = obDraft.subjects.slice();
      S.taxonomy.projects = obDraft.projects.slice();
      S.taxonomy.tags     = obDraft.tags.slice();
    }
    if (obStep === 4) return finishOnboard();
    obStep++; paintOb();
  };
  $('#obBack').onclick = () => { obStep = Math.max(1, obStep-1); paintOb(); };

  $$('#obMode .ob-choice').forEach(b => b.onclick = () => {
    $$('#obMode .ob-choice').forEach(x => x.classList.remove('is-on'));
    b.classList.add('is-on');
    S.profile.mode = b.dataset.val;
  });

  [['obSubjects','subjects'],['obProjects','projects'],['obTags','tags']].forEach(([id,key]) => {
    const input = $('#'+id);
    const add = () => {
      const v = input.value.trim();
      if (v && !obDraft[key].includes(v) && obDraft[key].length < 40) obDraft[key].push(v);
      input.value = ''; renderObChips();
    };
    input.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); add(); } });
    $(`[data-add="${key}"]`).onclick = add;
  });
  paintOb();
}
function renderObChips(){
  [['subjects','chipsSubjects','cntSub'],['projects','chipsProjects','cntProj'],['tags','chipsTags','cntTag']]
  .forEach(([key, box, cnt]) => {
    const list = obDraft[key];
    $('#'+cnt).textContent = list.length;
    $('#'+box).innerHTML = list.length
      ? list.map((v,i) => `<span class="chip">${esc(v)}<button type="button" data-rm="${key}" data-i="${i}" aria-label="Remove ${esc(v)}">&times;</button></span>`).join('')
      : `<span class="chips__empty">Nothing added yet — that's fine.</span>`;
  });
  $$('[data-rm]').forEach(b => b.onclick = () => {
    obDraft[b.dataset.rm].splice(Number(b.dataset.i), 1); renderObChips();
  });
}
function paintOb(){
  $$('.ob-step').forEach(s => s.hidden = Number(s.dataset.step) !== obStep);
  $('#obStepLabel').textContent = `Step ${obStep} of 4`;
  $('#obBar').style.width = (obStep/4*100) + '%';
  $('#obBack').hidden = obStep === 1;
  $('#obNext').textContent = obStep === 4 ? 'Start the studio' : 'Continue';
}
function finishOnboard(){
  S.prefs.video        = $('#obVideo').checked;
  S.prefs.reduceMotion = $('#obMotion').checked;
  S.prefs.hideLocked   = $('#obSpoiler').checked;
  S.onboarded = true;
  save(); applyMotion();
  $('#onboard').hidden = true;
  $('#app').hidden = false;
  refresh();
  toast(S.profile.name ? `Studio open. Let's go, ${S.profile.name}.` : 'Studio open. Log your first day.');
}

/* ------------------------------------------------------------
   STATUS INDICATORS
   ------------------------------------------------------------ */
function indicatorDefs(){
  const I = SIM.indicators;
  const prev = SIM.timeline.length > 1 ? SIM.timeline[SIM.timeline.length-2] : null;
  const d = (cur, key) => prev ? cur - prev[key] : 0;
  return [
    { cls:'share', k:'Comics market share', v:pct(I.marketShare), meter:I.marketShare/CFG.SHARE_CAP,
      d: prev ? '+' + pct(d(I.marketShare,'marketShare'), 2) : '' },
    { cls:'pop',   k:'Popularity', v:I.popularity.toFixed(1), meter:I.popularity/100,
      d: prev ? '+' + d(I.popularity,'popularity').toFixed(2) : '' },
    { cls:'nw',    k:'Net worth', v:money(I.netWorth), meter:Math.min(1, I.netWorth/40e9),
      d: prev ? '+' + money(d(I.netWorth,'netWorth')) : '' },
    { cls:'brand', k:'Brand valuation', v:money(I.brandValue), meter:Math.min(1, I.brandValue/80e9),
      d: prev ? '+' + money(d(I.brandValue,'brandValue')) : '' },
    { cls:'box',   k:'Box office', v:money(I.boxOffice), meter:Math.min(1, I.boxOffice/50e9),
      d: prev ? '+' + money(d(I.boxOffice,'boxOffice')) : '' },
  ];
}
function renderStatus(){
  $('#status').innerHTML = indicatorDefs().map(x => `
    <div class="ind ${x.cls}">
      <p class="ind__k">${x.k}</p>
      <p class="ind__v">${x.v}</p>
      <div class="ind__meter"><i style="width:${(x.meter*100).toFixed(1)}%"></i></div>
      <p class="ind__d">${x.d}</p>
    </div>`).join('');
}
function renderPhase(){
  const n = SIM.day;
  $('#dayCount').textContent = n;
  $('#phaseFill').style.width = Math.min(100, n/CFG.TOTAL_DAYS*100) + '%';
  const t = phaseFor(n);
  $('#phaseLabel').textContent = n >= CFG.TOTAL_DAYS
    ? 'Roster complete' : `Now signing — Tier ${t}, ${TIER_META[t].name}`;
  const order = [5,4,3,2,1]; let acc = 0;
  $('#phaseTicks').innerHTML = order.map(tt => {
    const span = TIER_META[tt].span; const start = acc; acc += span;
    const done = n >= acc;
    return `<i class="${done?'done':''}" style="width:${span/CFG.TOTAL_DAYS*100}%" title="Tier ${tt}"></i>`;
  }).join('');
}

/* ------------------------------------------------------------
   CALENDAR
   ------------------------------------------------------------ */
function renderCalendar(){
  const dows = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  $('#calDows').innerHTML = dows.map(d => `<span>${d}</span>`).join('');
  $('#monthLabel').textContent = viewMonth.toLocaleDateString(undefined,{ month:'long', year:'numeric' });

  const y = viewMonth.getFullYear(), m = viewMonth.getMonth();
  const first = new Date(y, m, 1);
  const lead = (first.getDay()+6) % 7;
  const total = new Date(y, m+1, 0).getDate();
  const today = todayISO();

  let html = '';
  for (let i=0;i<lead;i++) html += `<div class="day day--pad"></div>`;

  for (let d=1; d<=total; d++){
    const key = iso(new Date(y, m, d));
    const T = dayTotals(S.logs[key]);
    const total_h = T.total;
    const logged = total_h >= 1;
    const future = key > today;
    const hero = logged ? HEROES[SIM.dates.indexOf(key)] : null;
    const cls = ['day'];
    if (future) cls.push('day--future');
    if (key === today) cls.push('day--today');
    if (logged) cls.push(total_h >= (S.profile.goal||4) ? 'day--goal' : 'day--logged');

    html += `<button class="${cls.join(' ')}" type="button" data-date="${key}" ${future?'disabled':''}
                aria-label="${niceDate(key)}${logged?', '+hrs(total_h)+' across '+T.sessions+' sessions':''}">
      ${hero ? `<img class="day__img" src="${hero.img}" alt="" loading="lazy"><div class="day__scrim"></div>
                <span class="day__tier" style="border-color:${TIER_META[hero.tier].color} transparent transparent transparent"></span>` : ''}
      <span class="day__n">${d}</span>
      ${logged && T.sessions > 1 ? `<span class="day__pips">${'<i></i>'.repeat(Math.min(T.sessions,6))}</span>` : ''}
      ${logged ? `<span class="day__hrs">${hrs(total_h)}</span>` : (future?'':`<span class="day__plus">+</span>`)}
    </button>`;
  }
  const trail = (7 - ((lead + total) % 7)) % 7;
  for (let i=0;i<trail;i++) html += `<div class="day day--pad"></div>`;

  $('#cal').innerHTML = html;
  $$('#cal .day[data-date]').forEach(b => b.onclick = () => openLog(b.dataset.date));

  renderQuickRow();
}
function renderQuickRow(){
  const today = todayISO();
  const streak = currentStreak();
  const week = rangeHours(startOfWeek(new Date()), new Date());
  const monthStart = new Date(viewMonth.getFullYear(), viewMonth.getMonth(), 1);
  const monthEnd = new Date(viewMonth.getFullYear(), viewMonth.getMonth()+1, 0);
  const month = rangeHours(monthStart, monthEnd);
  const TD = dayTotals(S.logs[today]);
  const todayH = TD.total;

  $('#quickrow').innerHTML = `
    <div class="qstat"><b>${hrs(todayH)}</b><span>Today${TD.sessions?` · ${TD.sessions} session${TD.sessions>1?'s':''}`:''}</span></div>
    <div class="qstat"><b>${streak}</b><span>Day streak</span></div>
    <div class="qstat"><b>${hrs(week)}</b><span>This week</span></div>
    <div class="qstat"><b>${hrs(month)}</b><span>${monthStart.toLocaleDateString(undefined,{month:'short'})} total</span></div>
    <div class="qstat"><b>${SIM.day}/183</b><span>Heroes signed</span></div>`;
}
function rangeHours(a, b){
  let sum = 0;
  for (let d = new Date(a); d <= b; d = addDays(d,1)){
    sum += dayTotals(S.logs[iso(d)]).total;
  }
  return sum;
}
function currentStreak(){
  let n = 0, d = new Date();
  if (dayTotals(S.logs[iso(d)]).total < 1) d = addDays(d,-1);
  while (dayTotals(S.logs[iso(d)]).total >= 1){ n++; d = addDays(d,-1); }
  return n;
}

/* ------------------------------------------------------------
   LOG MODAL
   ------------------------------------------------------------ */
let draft = { study:[], work:[], tags:[], note:'' };

function openLog(date){
  openDate = date;
  const L = S.logs[date];
  draft = { study:[], work:[], tags:[], note:'' };
  if (L){
    (L.entries || []).forEach(e => {
      const row = { label: e.label || '', hours: Number(e.hours) || 0 };
      (e.kind === 'work' ? draft.work : draft.study).push(row);
    });
    draft.tags = (L.tags || []).slice();
    draft.note = L.note || '';
  }
  const mode = S.profile.mode;
  if (mode !== 'work'  && !draft.study.length) draft.study.push({ label:'', hours:0 });
  if (mode !== 'study' && !draft.work.length)  draft.work.push({ label:'', hours:0 });

  $('#logDateLabel').textContent = niceDate(date);
  $('#logNote').value = draft.note;
  $('[data-block="study"]').hidden = mode === 'work';
  $('[data-block="work"]').hidden  = mode === 'study';
  $('#logDelete').hidden = !L;

  fillDatalists();
  renderSessions('study'); renderSessions('work');
  renderPicks(); updateBoosts();
  $('#logModal').hidden = false;
  setTimeout(() => { const f = $('.sess__label'); if (f) f.focus(); }, 60);
}

function fillDatalists(){
  $('#dlSubjects').innerHTML = (S.taxonomy.subjects||[]).map(v => `<option value="${esc(v)}">`).join('');
  $('#dlProjects').innerHTML = (S.taxonomy.projects||[]).map(v => `<option value="${esc(v)}">`).join('');
}

function renderSessions(kind){
  const box  = $(kind === 'study' ? '#listStudy' : '#listWork');
  const rows = draft[kind];
  const dl   = kind === 'study' ? 'dlSubjects' : 'dlProjects';
  const ph   = kind === 'study' ? 'Subject' : 'Project';

  if (!rows.length){
    box.innerHTML = `<p class="sess__empty">Nothing here yet. Add one below.</p>`;
    return;
  }
  box.innerHTML = rows.map((r,i) => `
    <div class="sess" data-kind="${kind}" data-i="${i}">
      <input class="sess__label" list="${dl}" placeholder="${ph}" value="${esc(r.label)}" autocomplete="off">
      <div class="stepper stepper--sm">
        <button type="button" data-sdir="-1" aria-label="Less">&minus;</button>
        <input class="sess__h" type="number" min="0" max="24" step="0.25" value="${r.hours}">
        <button type="button" data-sdir="1" aria-label="More">+</button>
      </div>
      <button class="sess__x" type="button" aria-label="Remove">&times;</button>
    </div>`).join('');

  $$('.sess', box).forEach(row => {
    const i = Number(row.dataset.i);
    const label = $('.sess__label', row), hrsIn = $('.sess__h', row);
    label.addEventListener('input', () => { draft[kind][i].label = label.value; updateBoosts(); });
    hrsIn.addEventListener('input', () => { draft[kind][i].hours = Math.max(0, Number(hrsIn.value)||0); updateBoosts(); });
    $$('[data-sdir]', row).forEach(b => b.onclick = () => {
      const next = Math.max(0, Math.min(24, (Number(hrsIn.value)||0) + Number(b.dataset.sdir)*0.5));
      hrsIn.value = next; draft[kind][i].hours = next; updateBoosts();
    });
    $('.sess__x', row).onclick = () => { draft[kind].splice(i,1); renderSessions(kind); updateBoosts(); };
  });
}

function renderPicks(){
  const all = S.taxonomy.tags || [];
  $('#pickTags').innerHTML = all.length
    ? all.map(v => `<span class="chip ${draft.tags.includes(v)?'is-on':''}" data-tag="${esc(v)}" role="button" tabindex="0">${esc(v)}</span>`).join('')
      + `<span class="chip" data-newtag role="button" tabindex="0">+ new</span>`
    : `<span class="chip" data-newtag role="button" tabindex="0">+ add your first tag</span>`;
  $$('[data-tag]').forEach(c => {
    const go = () => {
      const v = c.dataset.tag, i = draft.tags.indexOf(v);
      i > -1 ? draft.tags.splice(i,1) : draft.tags.push(v);
      renderPicks();
    };
    c.onclick = go;
    c.onkeydown = e => { if (e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } };
  });
  const nt = $('[data-newtag]');
  if (nt){
    const go = () => {
      const v = prompt('New tag:'); if (!v) return;
      const t = v.trim(); if (!t) return;
      if (!S.taxonomy.tags.includes(t)) S.taxonomy.tags.push(t);
      if (!draft.tags.includes(t)) draft.tags.push(t);
      save(); renderPicks();
    };
    nt.onclick = go;
    nt.onkeydown = e => { if (e.key==='Enter'||e.key===' '){ e.preventDefault(); go(); } };
  }
}

function draftTotals(){
  const mode = S.profile.mode;
  const sum = k => (mode === (k==='study'?'work':'study')) ? 0
    : draft[k].reduce((a,r) => a + (Number(r.hours)||0), 0);
  const study = sum('study'), work = sum('work');
  const named = k => new Set(draft[k].filter(r => r.label.trim() && (Number(r.hours)||0) > 0)
                                     .map(r => r.label.trim())).size;
  const live = k => draft[k].filter(r => (Number(r.hours)||0) > 0).length;
  return { study, work, total:study+work,
           subjects:named('study'), projects:named('work'),
           sessions: (mode==='work'?0:live('study')) + (mode==='study'?0:live('work')) };
}

function updateBoosts(){
  const mode = S.profile.mode;
  const T = draftTotals();
  const bs = mode === 'work'  ? 0 : boostFor('study', T.study);
  const bw = mode === 'study' ? 0 : boostFor('work',  T.work);

  $('#totStudy').textContent = hrs(T.study);
  $('#totWork').textContent  = hrs(T.work);
  const es = $('#boostStudy'), ew = $('#boostWork');
  es.textContent = bandLabel('study', T.study); es.classList.toggle('on', bs > 0);
  ew.textContent = bandLabel('work',  T.work);  ew.classList.toggle('on', bw > 0);

  $('#nStudy').textContent = T.subjects ? `${T.subjects} subject${T.subjects>1?'s':''}` : 'no subjects yet';
  $('#nWork').textContent  = T.projects ? `${T.projects} project${T.projects>1?'s':''}` : 'no projects yet';

  const tot = bs + bw;
  $('#totAll').textContent = `${hrs(T.total)} across ${T.sessions} session${T.sessions===1?'':'s'}`;
  const bits = [];
  if (mode !== 'work')  bits.push(`${T.subjects} subject${T.subjects===1?'':'s'}`);
  if (mode !== 'study') bits.push(`${T.projects} project${T.projects===1?'':'s'}`);
  $('#countAll').textContent = bits.join(' · ') || '—';
  $('#boostTotal').textContent = '+' + (tot*100).toFixed(1).replace(/\.0$/,'') + '%';
  const parts = [];
  if (bs > 0) parts.push(`${(bs*100).toFixed(1).replace(/\.0$/,'')}% study`);
  if (bw > 0) parts.push(`${(bw*100).toFixed(1).replace(/\.0$/,'')}% work`);
  $('#boostMath').textContent = parts.length > 1 ? parts.join(' + ') : '';

  const already = !!S.logs[openDate];
  $('#logHint').textContent = tot > 0
    ? (already ? 'Saving updates this day and recalculates everything after it.' : 'Saving signs the next hero on your list.')
    : 'Log at least 1 hour to sign a hero.';
}

function saveLog(){
  const mode = S.profile.mode;
  const wasLogged = SIM.dates.includes(openDate);
  const entries = [];
  const collect = (kind) => {
    if (mode === (kind==='study' ? 'work' : 'study')) return;
    draft[kind].forEach(r => {
      const h = Math.max(0, Number(r.hours) || 0);
      if (h <= 0) return;
      const label = (r.label || '').trim();
      entries.push({ kind, hours:h, label });
      // Anything typed in becomes reusable next time.
      const bag = kind === 'study' ? 'subjects' : 'projects';
      if (label && !S.taxonomy[bag].includes(label)) S.taxonomy[bag].push(label);
    });
  };
  collect('study'); collect('work');
  const total = entries.reduce((a,e) => a + e.hours, 0);

  if (total < 1){
    if (S.logs[openDate]) { delete S.logs[openDate]; save(); refresh(); toast('Day cleared.'); }
    else toast('Needs at least 1 hour.');
    $('#logModal').hidden = true; return;
  }

  const before = SIM.indicators;
  S.logs[openDate] = { entries, tags: draft.tags.slice(), note: $('#logNote').value.trim() };
  save();
  const prevDay = SIM.day;
  SIM = simulate(); ROSTER = roster(SIM);
  $('#logModal').hidden = true;
  renderStatus(); renderPhase(); renderCalendar(); renderReports(); renderCollection(); renderSettings();

  if (!wasLogged && SIM.day > prevDay){
    const idx = SIM.dates.indexOf(openDate);
    const hero = HEROES[idx];
    const snap = SIM.timeline[idx];
    queue = [];
    if (S.prefs.video) queue.push({ type:'video' });
    queue.push({ type:'reveal', hero, idx, before, after:SIM.indicators, snap });
    if (snap && snap.film) queue.push({ type:'film', film:snap.film });
    if (SIM.complete && !S.seenFinale) queue.push({ type:'finale' });
    runQueue();
  } else {
    refresh(); toast('Day updated. Timeline recalculated.');
  }
}
function deleteLog(){
  if (!S.logs[openDate]) return;
  if (!confirm('Delete this day? The hero for it goes back into the pool and every day after it shifts.')) return;
  delete S.logs[openDate];
  save(); refresh();
  $('#logModal').hidden = true;
  toast('Day deleted.');
}

/* ------------------------------------------------------------
   UNLOCK SEQUENCE
   ------------------------------------------------------------ */
function runQueue(){
  const step = queue.shift();
  if (!step){ refresh(); flashIndicators(); return; }
  if (step.type === 'video')  return playIntro();
  if (step.type === 'reveal') return showReveal(step);
  if (step.type === 'film')   return showFilm(step.film);
  if (step.type === 'finale') return showFinale();
}
function playIntro(){
  const c = $('#cinema'), v = $('#cinemaVideo');
  c.hidden = false;
  v.currentTime = 0;
  const done = () => { v.onended = null; c.hidden = true; try{ v.pause(); }catch(e){} runQueue(); };
  v.onended = done;
  $('#cinemaSkip').onclick = done;
  const p = v.play();
  if (p && p.catch) p.catch(() => { done(); });
}
function showReveal({ hero, idx, before, after, snap }){
  $('#revealEyebrow').textContent = `Day ${idx+1} of 183 · Tier ${hero.tier} signing`;
  $('#revealImg').src = hero.img;
  $('#revealImg').alt = hero.name;
  $('#revealChip').textContent = 'T' + hero.tier;
  $('#revealChip').style.background = TIER_META[hero.tier].color;
  $('#revealTier').textContent = `Tier ${hero.tier} — ${TIER_META[hero.tier].name}`;
  $('#revealTier').style.color = TIER_META[hero.tier].color;
  $('#revealName').textContent = hero.name;
  $('#revealDesc').textContent = hero.desc;
  $('#revealStats').innerHTML = statRows(hero.stats);
  $('#revealDeltas').innerHTML = [
    ['Popularity', '+' + (after.popularity-before.popularity).toFixed(2)],
    ['Market share', '+' + (after.marketShare-before.marketShare).toFixed(2) + '%'],
    ['Box office', '+' + money(after.boxOffice-before.boxOffice)],
    ['Net worth', '+' + money(after.netWorth-before.netWorth)],
    ['Brand', '+' + money(after.brandValue-before.brandValue)],
  ].map(([k,v]) => `<span class="dchip"><b>${k}</b> ${v}</span>`).join('');
  $('#reveal').hidden = false;
  $('#revealClose').onclick = () => { $('#reveal').hidden = true; runQueue(); };
  setTimeout(() => $('#revealClose').focus(), 200);
}
function statRows(st){
  const rows = [['Intelligence','intelligence'],['Speed','speed'],['Energy','energy'],['Fighting','fighting'],['Strength','strength']];
  return rows.map(([label,key]) => {
    const v = st[key];
    return `<li><span>${label}</span><i><b style="width:${v}%"></b></i><em>${v}</em></li>`;
  }).join('');
}
function showFilm(film){
  $('#filmTitle').textContent = film.title;
  $('#filmGross').textContent = money(film.gross);
  $('#filmDrop').hidden = false;
  $('#filmClose').onclick = () => { $('#filmDrop').hidden = true; runQueue(); };
  setTimeout(() => $('#filmClose').focus(), 200);
}
function showFinale(){
  const I = SIM.indicators;
  S.seenFinale = true; save();
  const agg = Object.values(S.logs).reduce((a,L) => {
    const T = dayTotals(L); a.t += T.total; a.s += T.study; a.w += T.work; a.n += T.sessions; return a;
  }, {t:0,s:0,w:0,n:0});
  const totalH = agg.t, studyH = agg.s, workH = agg.w;
  $('#finaleStats').innerHTML = [
    ['Hours logged', hrs(totalH)],
    ['Sessions', String(agg.n)],
    ['Study / Work', `${Math.round(studyH)}h / ${Math.round(workH)}h`],
    ['Box office', money(I.boxOffice)],
    ['Brand valuation', money(I.brandValue)],
    ['Net worth', money(I.netWorth)],
    ['Market share', pct(I.marketShare)],
  ].map(([k,v]) => `<div class="sc"><p class="sc__k">${k}</p><p class="sc__v">${v}</p></div>`).join('');
  $('#finaleCopy').textContent =
    `${S.profile.studio || 'Marvel Studios'} started as a comics imprint with ${pct(CFG.START_SHARE)} of the market and no audience. `+
    `You put in ${hrs(totalH)} across 183 days and turned it into the biggest franchise on the planet. `+
    `The roster is full — all 183 heroes signed. Keep logging if you like; the studio stays open.`;
  $('#finale').hidden = false;
  $('#finaleClose').onclick = () => { $('#finale').hidden = true; runQueue(); };
}
function flashIndicators(){
  if (S.prefs.reduceMotion) return;
  $$('.ind').forEach((el,i) => setTimeout(() => {
    el.classList.add('ind--flash');
    setTimeout(() => el.classList.remove('ind--flash'), 1000);
  }, i*90));
}

/* ------------------------------------------------------------
   CHARTS (hand-built SVG — no dependencies)
   ------------------------------------------------------------ */
function svgBars(series, opts){
  const W = 760, H = 260, PL = 46, PR = 12, PT = 14, PB = 42;
  const iw = W-PL-PR, ih = H-PT-PB;
  if (!series.length) return `<p class="empty">Nothing logged in this range yet.</p>`;
  const max = Math.max(1, ...series.map(d => d.study + d.work));
  const step = iw / series.length;
  const bw = Math.max(3, Math.min(46, step * 0.62));
  const ticks = 4;

  let g = '';
  for (let i=0;i<=ticks;i++){
    const y = PT + ih - (ih*i/ticks);
    const v = (max*i/ticks);
    g += `<line x1="${PL}" y1="${y}" x2="${W-PR}" y2="${y}" stroke="#2C2C36" stroke-width="1"/>
          <text x="${PL-8}" y="${y+4}" text-anchor="end" fill="#5A5A64" font-size="11" font-family="JetBrains Mono, monospace">${v.toFixed(v<10?1:0)}</text>`;
  }
  series.forEach((d,i) => {
    const x = PL + step*i + (step-bw)/2;
    const hs = (d.study/max)*ih, hw = (d.work/max)*ih;
    const yw = PT + ih - hw, ys = yw - hs;
    if (d.work  > 0) g += `<rect x="${x}" y="${yw}" width="${bw}" height="${hw}" fill="#EC1D24" stroke="#000" stroke-width="1"><title>${d.label}: ${hrs(d.work)} work</title></rect>`;
    if (d.study > 0) g += `<rect x="${x}" y="${ys}" width="${bw}" height="${hs}" fill="#17B8E8" stroke="#000" stroke-width="1"><title>${d.label}: ${hrs(d.study)} study</title></rect>`;
    if (d.study + d.work === 0) g += `<rect x="${x}" y="${PT+ih-2}" width="${bw}" height="2" fill="#2C2C36"/>`;
    const every = Math.ceil(series.length/12);
    if (i % every === 0)
      g += `<text x="${x+bw/2}" y="${H-PB+18}" text-anchor="middle" fill="#5A5A64" font-size="10" font-family="Barlow Condensed, sans-serif">${d.label}</text>`;
  });
  if (opts && opts.goal){
    const gy = PT + ih - Math.min(1, opts.goal/max)*ih;
    if (opts.goal <= max)
      g += `<line x1="${PL}" y1="${gy}" x2="${W-PR}" y2="${gy}" stroke="#F5B31C" stroke-width="1.5" stroke-dasharray="5 4"/>
            <text x="${W-PR}" y="${gy-6}" text-anchor="end" fill="#F5B31C" font-size="10" font-family="Barlow Condensed, sans-serif">TARGET</text>`;
  }
  g += `<line x1="${PL}" y1="${PT+ih}" x2="${W-PR}" y2="${PT+ih}" stroke="#5A5A64" stroke-width="1.5"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Hours logged bar chart">${g}</svg>`;
}
function svgLine(points, fmt, label){
  const W = 760, H = 250, PL = 62, PR = 14, PT = 16, PB = 34;
  const iw = W-PL-PR, ih = H-PT-PB;
  if (points.length < 2) return `<p class="empty">Log at least two days to draw a trend line.</p>`;
  const max = Math.max(...points.map(p => p.v)) || 1;
  const min = 0;
  const X = i => PL + (iw * i / (points.length-1));
  const Y = v => PT + ih - ((v-min)/(max-min)) * ih;

  let g = '';
  for (let i=0;i<=4;i++){
    const y = PT + ih - (ih*i/4);
    g += `<line x1="${PL}" y1="${y}" x2="${W-PR}" y2="${y}" stroke="#2C2C36" stroke-width="1"/>
          <text x="${PL-8}" y="${y+4}" text-anchor="end" fill="#5A5A64" font-size="11" font-family="JetBrains Mono, monospace">${fmt(max*i/4)}</text>`;
  }
  const d = points.map((p,i) => `${i?'L':'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const area = `${d} L${X(points.length-1).toFixed(1)},${PT+ih} L${PL},${PT+ih} Z`;
  g += `<path d="${area}" fill="rgba(236,29,36,.14)"/>`;
  g += `<path d="${d}" fill="none" stroke="#EC1D24" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;

  // Mark film releases along the run.
  points.forEach((p,i) => {
    if (p.film) g += `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4" fill="#F5B31C" stroke="#000" stroke-width="1.5"><title>${esc(p.film.title)} — ${money(p.film.gross)}</title></circle>`;
  });
  const last = points[points.length-1];
  g += `<circle cx="${X(points.length-1).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="5" fill="#fff" stroke="#EC1D24" stroke-width="2.5"/>`;

  const every = Math.max(1, Math.ceil(points.length/8));
  points.forEach((p,i) => { if (i % every === 0 || i === points.length-1)
    g += `<text x="${X(i).toFixed(1)}" y="${H-PB+18}" text-anchor="middle" fill="#5A5A64" font-size="10" font-family="Barlow Condensed, sans-serif">${p.label}</text>`; });
  g += `<line x1="${PL}" y1="${PT+ih}" x2="${W-PR}" y2="${PT+ih}" stroke="#5A5A64" stroke-width="1.5"/>`;
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label} over time">${g}</svg>`;
}

/* ------------------------------------------------------------
   REPORTS
   ------------------------------------------------------------ */
function buildSeries(){
  const out = [];
  const today = new Date();
  if (reportRange === 'daily'){
    for (let i=13;i>=0;i--){
      const d = addDays(today, -i), T = dayTotals(S.logs[iso(d)]);
      out.push({ label: d.toLocaleDateString(undefined,{ day:'numeric', month:'short' }),
                 study:T.study, work:T.work });
    }
  } else if (reportRange === 'weekly'){
    for (let i=11;i>=0;i--){
      const ws = addDays(startOfWeek(today), -7*i), we = addDays(ws, 6);
      let st=0, wk=0;
      for (let d=new Date(ws); d<=we; d=addDays(d,1)){ const T=dayTotals(S.logs[iso(d)]); st+=T.study; wk+=T.work; }
      out.push({ label: ws.toLocaleDateString(undefined,{ day:'numeric', month:'short' }), study:st, work:wk });
    }
  } else {
    for (let i=11;i>=0;i--){
      const ms = new Date(today.getFullYear(), today.getMonth()-i, 1);
      const me = new Date(ms.getFullYear(), ms.getMonth()+1, 0);
      let st=0, wk=0;
      for (let d=new Date(ms); d<=me; d=addDays(d,1)){ const T=dayTotals(S.logs[iso(d)]); st+=T.study; wk+=T.work; }
      out.push({ label: ms.toLocaleDateString(undefined,{ month:'short' }), study:st, work:wk });
    }
  }
  return out;
}
function renderReports(){
  const series = buildSeries();
  const totals = series.reduce((a,d) => ({ study:a.study+d.study, work:a.work+d.work }), {study:0,work:0});
  const all = Object.values(S.logs);
  const grand = all.reduce((a,L) => a + dayTotals(L).total, 0);
  const active = series.filter(d => d.study+d.work > 0).length;
  const best = series.reduce((a,d) => (d.study+d.work) > (a.study+a.work) ? d : a, {study:0,work:0,label:'—'});
  const goalHit = reportRange === 'daily'
    ? series.filter(d => d.study+d.work >= (S.profile.goal||4)).length : null;

  const rangeWord = { daily:'last 14 days', weekly:'last 12 weeks', monthly:'last 12 months' }[reportRange];
  $('#chartTitle').textContent = `Hours logged — ${rangeWord}`;

  $('#reportStats').innerHTML = [
    ['In range', hrs(totals.study+totals.work), rangeWord],
    ['Study', hrs(totals.study), totals.study+totals.work ? pct(totals.study/(totals.study+totals.work)*100,0)+' of range' : '—'],
    ['Work', hrs(totals.work), totals.study+totals.work ? pct(totals.work/(totals.study+totals.work)*100,0)+' of range' : '—'],
    ['Best period', hrs(best.study+best.work), best.label],
    ['Active periods', String(active), `of ${series.length}`],
    goalHit !== null ? ['Target hit', `${goalHit}/14`, `${S.profile.goal||4}h+ days`]
                     : ['Lifetime', hrs(grand), `${SIM.day} days logged`],
  ].map(([k,v,s]) => `<div class="sc"><p class="sc__k">${k}</p><p class="sc__v">${v}</p><p class="sc__s">${s}</p></div>`).join('');

  $('#barChart').innerHTML = svgBars(series, { goal: reportRange==='daily' ? (S.profile.goal||4) : null });

  const fmts = {
    popularity:  { f:v => v.toFixed(0),      label:'Popularity' },
    marketShare: { f:v => v.toFixed(0)+'%',  label:'Market share' },
    boxOffice:   { f:money,                  label:'Box office' },
    netWorth:    { f:money,                  label:'Net worth' },
    brandValue:  { f:money,                  label:'Brand value' },
  };
  const cfg = fmts[lineMetric];
  const pts = SIM.timeline.map(t => ({ v:t[lineMetric], label:'D'+t.day, film:t.film }));
  $('#lineChart').innerHTML = svgLine(pts, cfg.f, cfg.label);

  renderBreakdown('subjects','bdSubjects');
  renderBreakdown('projects','bdProjects');
  renderBreakdown('tags','bdTags');
}
function renderBreakdown(key, box){
  const tally = {};
  Object.values(S.logs).forEach(L => {
    if (key === 'tags'){
      // Tags sit on the whole day, so they take the day's full total.
      const h = dayTotals(L).total;
      (L.tags||[]).forEach(v => tally[v] = (tally[v]||0) + h);
    } else {
      // Subjects and projects get exactly the hours of their own session.
      const kind = key === 'subjects' ? 'study' : 'work';
      (L.entries||[]).forEach(e => {
        if (e.kind !== kind) return;
        const v = (e.label||'').trim() || 'Untitled';
        tally[v] = (tally[v]||0) + (Number(e.hours)||0);
      });
    }
  });
  const rows = Object.entries(tally).sort((a,b) => b[1]-a[1]).slice(0,8);
  if (!rows.length){
    $('#'+box).innerHTML = `<p class="empty">Tag your days and the split shows up here.</p>`; return;
  }
  const max = rows[0][1];
  $('#'+box).innerHTML = rows.map(([k,v]) => `
    <div class="bd">
      <span class="bd__k">${esc(k)}</span><span class="bd__v">${hrs(v)}</span>
      <div class="bd__bar"><i style="width:${(v/max*100).toFixed(1)}%"></i></div>
    </div>`).join('');
}

/* ------------------------------------------------------------
   COLLECTION
   ------------------------------------------------------------ */
function renderCollection(){
  const q = ($('#colSearch').value || '').trim().toLowerCase();
  const onlyUnlocked = $('#colOnlyUnlocked').checked;
  const list = HEROES.filter(h => {
    if (tierFilter !== 'all' && String(h.tier) !== tierFilter) return false;
    const got = ROSTER.has(h.id);
    if (onlyUnlocked && !got) return false;
    if (q && !h.name.toLowerCase().includes(q)) return false;
    return true;
  });
  const unlocked = HEROES.filter(h => ROSTER.has(h.id)).length;
  const byTier = [1,2,3,4,5].map(t => {
    const tot = HEROES.filter(h => h.tier===t).length;
    const got = HEROES.filter(h => h.tier===t && ROSTER.has(h.id)).length;
    return `T${t} ${got}/${tot}`;
  }).join('  ·  ');
  $('#colCount').textContent = `${unlocked} of 183 signed   ·   ${byTier}   ·   showing ${list.length}`;

  $('#roster').innerHTML = list.map(h => {
    const got = ROSTER.get(h.id);
    const hide = !got && S.prefs.hideLocked;
    const cls = ['card']; if (!got) cls.push('card--locked'); if (hide) cls.push('card--hidden');
    return `<button class="${cls.join(' ')}" type="button" data-hero="${h.id}" aria-label="${got?esc(h.name):'Locked hero'}">
      <img src="${h.img}" alt="" loading="lazy">
      <div class="card__scrim"></div>
      <span class="card__t" style="background:${TIER_META[h.tier].color}">T${h.tier}</span>
      ${got ? `<span class="card__day">D${got.day}</span>` : ''}
      <span class="card__n">${esc(h.name)}</span>
    </button>`;
  }).join('') || `<p class="empty">No heroes match that filter.</p>`;

  $$('#roster [data-hero]').forEach(b => b.onclick = () => openHero(Number(b.dataset.hero)));
}
function openHero(id){
  const h = HEROES.find(x => x.id === id);
  const got = ROSTER.get(id);
  if (!got){
    const pos = HEROES.findIndex(x => x.id === id) + 1;
    $('#heroBody').innerHTML = `
      <p class="eyebrow">Still unsigned</p>
      <h2 class="modal__title">Locked</h2>
      <p class="hd__desc">This one joins on <strong>day ${pos}</strong> of your run. You're on day ${SIM.day} —
      ${pos - SIM.day} more logged ${pos-SIM.day === 1 ? 'day' : 'days'} to go.</p>
      <div class="bd__bar"><i style="width:${(SIM.day/pos*100).toFixed(1)}%"></i></div>`;
  } else {
    const L = S.logs[got.date];
    const T = dayTotals(L);
    const tags = (L.tags||[]);
    const sessions = (L.entries||[]).map(e =>
      `<li><span>${esc((e.label||'').trim() || 'Untitled')}</span>
         <span><i>${e.kind === 'work' ? 'Work' : 'Study'}</i> <em>${hrs(e.hours)}</em></span></li>`).join('');
    $('#heroBody').innerHTML = `
      <div class="hd">
        <div class="hd__art"><img src="${h.img}" alt="${esc(h.name)}"></div>
        <div>
          <p class="eyebrow">Day ${got.day} · ${niceDate(got.date)}</p>
          <h2 class="hd__name">${esc(h.name)}</h2>
          <p class="hd__meta" style="color:${TIER_META[h.tier].color}">Tier ${h.tier} — ${TIER_META[h.tier].name}</p>
          <p class="hd__desc">${esc(h.desc)}</p>
          <ul class="hd__stats">${statRows(h.stats)}</ul>
        </div>
      </div>
      <div class="gnote"><p><strong>Signed after ${hrs(T.total)}</strong>
        across ${T.sessions} session${T.sessions===1?'':'s'}${L.note ? ` — “${esc(L.note)}”` : ''}
        ${tags.length ? `<br><span style="color:var(--ash-2)">${tags.map(esc).join(' · ')}</span>` : ''}</p>
        <ul class="hd__sessions">${sessions}</ul></div>`;
  }
  $('#heroModal').hidden = false;
}

/* ------------------------------------------------------------
   GUIDE
   ------------------------------------------------------------ */
function renderGuide(){
  const band = (kind) => BANDS[kind].map(([lo,hi,b]) => {
    const range = hi === Infinity ? 'more than 8 hours' : `${lo}–${hi} hours`;
    return `<tr><td>${range}</td><td>+${(b*100).toFixed(1).replace(/\.0$/,'')}%</td></tr>`;
  }).join('');

  $('#guideBody').innerHTML = `
  <section class="gsec">
    <h3 class="gsec__h" data-n="01">The idea in one paragraph</h3>
    <p>You're running a studio. On day one it's a small comics imprint with <strong>${pct(CFG.START_SHARE)}</strong> of the
    comics market, <strong>${money(CFG.SEED_NET_WORTH)}</strong> in assets, and an audience of nobody. Every day you actually
    study or work, you log the hours here. Those hours are the studio's fuel: they push five business indicators up, and each
    logged day signs one more hero to the roster. Fill all <strong>183 slots</strong> and the franchise is made.</p>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="02">Doing it</h3>
    <ol class="gsteps">
      <li><b>Open the Calendar tab</b><span>Every square is a day. Today has a gold outline. You can't log days that haven't happened yet.</span></li>
      <li><b>Add a row for each thing you did</b><span>One row per subject and per project, each with its own hours. Two hours of Physics and two of Maths are two separate rows, so your reports know the difference. Quarter-hours are fine — 2.75 works.</span></li>
      <li><b>Type any name you like</b><span>Start typing and past subjects and projects come up as suggestions. Type something new and it's saved for next time automatically.</span></li>
      <li><b>Save the day</b><span>One hour is the minimum. The studio intro plays, a hero signs, and your indicators jump.</span></li>
      <li><b>Come back tomorrow</b><span>The calendar fills in with the faces of everyone you've signed. That's your progress, visually.</span></li>
    </ol>
    <div class="gnote"><p><strong>One hero per calendar day.</strong> Logging 12 hours on Tuesday signs exactly one hero,
    same as logging 1 hour — but the 12-hour day moves your indicators far more. You can't rush the roster, only the business.</p></div>
    <div class="gnote"><p><strong>A full day, worked example.</strong> Tony does 2h Physics and 2h Maths, then 2h at GAP and 4h at Uniqlo.
    That's four rows: two subjects, two projects, 10 hours. His study total is 4h (<strong>+5%</strong>) and his work total is 6h
    (<strong>+9%</strong>), so the day is worth <strong>+14%</strong> — and the Reports tab can tell you Uniqlo took more of his week than Physics did.</p></div>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="03">What your hours are worth</h3>
    <p>Hours convert into a percentage boost that gets applied to your indicators. Work pays slightly better than study at
    every level — it's revenue-generating in the studio's world. If you log both on the same day, <strong>the two boosts add together</strong>.</p>
    <div class="splitgrid">
      <div><table class="gtable"><thead><tr><th>Study</th><th>Boost</th></tr></thead><tbody>${band('study')}</tbody></table></div>
      <div><table class="gtable"><thead><tr><th>Work</th><th>Boost</th></tr></thead><tbody>${band('work')}</tbody></table></div>
    </div>
    <p>So a day with 5 hours of study and 3 hours of work is <strong>5% + 5% = a 10% boost</strong>.</p>
    <div class="gnote"><p><strong>Splitting a day never costs you anything.</strong> The band is worked out from your
    <em>daily total</em> in each category, not row by row. Four hours of study is +5% whether you logged it as one row or four —
    so you can track honestly without being punished for it.</p></div>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="04">The five indicators, and how they actually work</h3>
    <p>These aren't arbitrary point counters — they're modelled on how a real studio grows, which is why they don't all
    move at the same speed.</p>
    <table class="gtable">
      <thead><tr><th>Indicator</th><th>How it moves</th></tr></thead>
      <tbody>
        <tr><td><strong>Popularity</strong> (0–100)</td><td>Climbs toward 100, but each boost only closes part of the remaining gap. Going from 5 to 20 is easy; 90 to 95 is brutal. Audience saturation is real.</td></tr>
        <tr><td><strong>Comics market share</strong></td><td>Same saturating curve, capped at ${pct(CFG.SHARE_CAP,0)} — no single publisher takes the whole market.</td></tr>
        <tr><td><strong>Box office</strong></td><td>Cumulative. Earns every logged day, scaled by Popularity, plus a wide release every ${CFG.FILM_EVERY} days that lands a lump sum.</td></tr>
        <tr><td><strong>Net worth</strong></td><td>Seed capital plus retained earnings from three divisions: theatrical (${pct(CFG.BO_NET_MARGIN*100,0)} net), comics (${pct(CFG.COMICS_NET_MARGIN*100,0)}), licensing (${pct(CFG.MERCH_NET_MARGIN*100,0)}).</td></tr>
        <tr><td><strong>Brand valuation</strong></td><td>Royalty-relief method, the same approach real brand valuations use: trailing one-year revenue × a royalty rate (5–9%, rising with fame) × an earnings multiple (8–22).</td></tr>
      </tbody>
    </table>
    <div class="gnote"><p>The 183-day run stands in for roughly <strong>three years</strong> of studio operation —
    about 15 wide releases at five a year. That's why brand value is built on a trailing year of revenue rather than your lifetime total.</p></div>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="05">The roster</h3>
    <p>Heroes sign in tier order, weakest reputation first. You'll spend your early days on Tier 5 and only reach the
    headliners at the very end — the icons don't sign with a studio that hasn't proven anything.</p>
    <div class="tierlegend">
      ${[5,4,3,2,1].map(t => {
        const start = [5,4,3,2,1].slice(0,[5,4,3,2,1].indexOf(t)).reduce((a,x) => a+TIER_META[x].span, 0);
        return `<div class="tl" style="border-top-color:${TIER_META[t].color}">
          <b>Tier ${t} — ${TIER_META[t].name}</b>
          <span>${TIER_META[t].span} heroes · days ${start+1}–${start+TIER_META[t].span}</span></div>`;
      }).join('')}
    </div>
    <p>Tap any card in the Collection tab to read their full write-up and power grid. Locked cards tell you which day
    they're due on.</p>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="06">Your account</h3>
    <p>Sign in and your studio follows you. Log a day on your phone and it shows up on your laptop a second later —
    same days, same heroes, same numbers. Without an account, everything stays in this browser only.</p>
    <p>If you've been using the site before making an account, sign in on that device first: every day you already
    logged gets added to your account. If two devices change the same day, <strong>the most recent change wins</strong>,
    and a day you delete stays deleted everywhere.</p>
    <p>Signing out removes your progress from that device (it's safe in your account) — handy on a shared computer.</p>
  </section>

  <section class="gsec">
    <h3 class="gsec__h" data-n="07">Fixing mistakes</h3>
    <p>Tap any past day to edit it. Change the hours and every indicator after that day recalculates from scratch —
    nothing gets stuck. Delete a day and the heroes after it all shift back one slot. You can also download everything
    any time from <strong>Settings → Export a backup</strong>.</p>
  </section>`;
}

/* ------------------------------------------------------------
   SETTINGS
   ------------------------------------------------------------ */
function renderSettings(){
  const tax = key => {
    const list = S.taxonomy[key] || [];
    return `<div class="ob-field">
      <label>${key[0].toUpperCase()+key.slice(1)} <span class="ob-count">${list.length}</span></label>
      <div class="chip-input">
        <input type="text" data-setadd="${key}" placeholder="Add ${key.slice(0,-1)}…">
        <button type="button" data-setbtn="${key}">Add</button>
      </div>
      <div class="chips">${
        list.length ? list.map((v,i) => `<span class="chip">${esc(v)}<button type="button" data-setrm="${key}" data-i="${i}" aria-label="Remove ${esc(v)}">&times;</button></span>`).join('')
                    : `<span class="chips__empty">None yet.</span>`}</div>
    </div>`;
  };

  $('#settingsBody').innerHTML = `
  <div class="set set--acct" id="acctBox"></div>

  <div class="set">
    <h3 class="set__h">Your studio</h3>
    <p class="set__d">Shown in the header and on the finale card.</p>
    <div class="setrow">
      <div class="ob-field"><label for="setName">Your name</label><input id="setName" type="text" maxlength="24" value="${esc(S.profile.name)}"></div>
      <div class="ob-field"><label for="setStudio">Studio name</label><input id="setStudio" type="text" maxlength="28" value="${esc(S.profile.studio)}"></div>
    </div>
  </div>

  <div class="set">
    <h3 class="set__h">Tracking</h3>
    <p class="set__d">Switch what gets logged and what counts as a full day. Changing the mode doesn't erase hours already recorded.</p>
    <div class="setrow">
      <div class="ob-field">
        <label for="setMode">What you're tracking</label>
        <select id="setMode" style="width:100%;background:var(--ink);border:2px solid var(--line);color:var(--paper);padding:.65rem .8rem;border-radius:3px">
          <option value="study" ${S.profile.mode==='study'?'selected':''}>Study only</option>
          <option value="work"  ${S.profile.mode==='work' ?'selected':''}>Work only</option>
          <option value="both"  ${S.profile.mode==='both' ?'selected':''}>Both</option>
        </select>
      </div>
      <div class="ob-field"><label for="setGoal">Daily target (hours)</label><input id="setGoal" type="number" min="0.5" max="16" step="0.5" value="${S.profile.goal}"></div>
    </div>
  </div>

  <div class="set">
    <h3 class="set__h">Presentation</h3>
    <p class="set__d">Turn the fanfare up or down.</p>
    <div class="ob-toggles">
      <label class="tgl"><input type="checkbox" id="setVideo" ${S.prefs.video?'checked':''}><span></span><b>Play the studio intro on every unlock</b><i>Off means the hero card appears straight away.</i></label>
      <label class="tgl"><input type="checkbox" id="setMotion" ${S.prefs.reduceMotion?'checked':''}><span></span><b>Reduce motion</b><i>Cuts animations across the app.</i></label>
      <label class="tgl"><input type="checkbox" id="setSpoiler" ${S.prefs.hideLocked?'checked':''}><span></span><b>Hide locked heroes in the Collection</b><i>Blanks out names and art until they sign.</i></label>
    </div>
  </div>

  <div class="set">
    <h3 class="set__h">Subjects, projects &amp; tags</h3>
    <p class="set__d">Removing one here won't touch days you've already tagged with it.</p>
    ${tax('subjects')}${tax('projects')}${tax('tags')}
  </div>

  <div class="set">
    <h3 class="set__h">Your data</h3>
    <p class="set__d">Everything is stored in this browser only — nothing is uploaded anywhere. Export gives you a JSON file you can re-import on another device.</p>
    <div class="setactions">
      <button class="btn btn--ghost btn--sm" id="btnExport" type="button">Export a backup</button>
      <button class="btn btn--ghost btn--sm" id="btnImport" type="button">Import a backup</button>
      <button class="btn btn--ghost btn--sm" id="btnCsv" type="button">Download log as CSV</button>
      <input type="file" id="fileImport" accept="application/json,.json" hidden>
    </div>
  </div>

  <div class="set dangerzone">
    <h3 class="set__h">Start over</h3>
    <p class="set__d">Both of these are permanent. Export a backup first if you're unsure.</p>
    <div class="setactions">
      <button class="btn btn--danger btn--sm" id="btnClearLogs" type="button">Clear all logged days</button>
      <button class="btn btn--danger btn--sm" id="btnReset" type="button">Reset everything</button>
    </div>
  </div>`;

  wireSettings();
  if (window.Cloud) Cloud.paintSettings($('#acctBox'));
}
function wireSettings(){
  const bind = (id, fn, ev='change') => { const el = $('#'+id); if (el) el.addEventListener(ev, fn); };
  bind('setName',   e => { S.profile.name = e.target.value.trim(); save(); });
  bind('setStudio', e => { S.profile.studio = e.target.value.trim() || 'Marvel Studios'; save(); $('#studioName').textContent = S.profile.studio; });
  bind('setMode',   e => { S.profile.mode = e.target.value; save(); toast('Tracking mode updated.'); });
  bind('setGoal',   e => { S.profile.goal = Math.max(0.5, Number(e.target.value)||4); save(); renderCalendar(); renderReports(); });
  bind('setVideo',  e => { S.prefs.video = e.target.checked; save(); });
  bind('setMotion', e => { S.prefs.reduceMotion = e.target.checked; save(); applyMotion(); });
  bind('setSpoiler',e => { S.prefs.hideLocked = e.target.checked; save(); renderCollection(); });

  ['subjects','projects','tags'].forEach(key => {
    const input = $(`[data-setadd="${key}"]`), btn = $(`[data-setbtn="${key}"]`);
    const add = () => {
      const v = (input.value||'').trim();
      if (!v) return;
      if (!S.taxonomy[key].includes(v)) S.taxonomy[key].push(v);
      save(); renderSettings(); toast(`Added “${v}”.`);
    };
    if (btn) btn.onclick = add;
    if (input) input.addEventListener('keydown', e => { if (e.key==='Enter'){ e.preventDefault(); add(); } });
  });
  $$('[data-setrm]').forEach(b => b.onclick = () => {
    S.taxonomy[b.dataset.setrm].splice(Number(b.dataset.i), 1);
    save(); renderSettings();
  });

  $('#btnExport').onclick = () => {
    download(JSON.stringify(S, null, 2), `focus-initiative-${todayISO()}.json`, 'application/json');
    toast('Backup downloaded.');
  };
  $('#btnImport').onclick = () => $('#fileImport').click();
  $('#fileImport').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try {
        const parsed = JSON.parse(r.result);
        if (!parsed || typeof parsed !== 'object' || !parsed.logs) throw new Error('bad shape');
        if (!confirm('Replace everything currently in this browser with the backup?')) return;
        S = normalizeState(parsed);
        save(); applyMotion(); refresh(); showStage(); toast('Backup restored.');
      } catch(err){ toast("That file isn't a Focus Initiative backup."); }
    };
    r.readAsText(f);
    e.target.value = '';
  };
  $('#btnCsv').onclick = () => {
    const rows = [['date','kind','label','hours','day_total_hours','day_boost_pct','tags','note']];
    Object.keys(S.logs).sort().forEach(d => {
      const L = S.logs[d], T = dayTotals(L), b = dayBoost(L)*100;
      (L.entries||[]).forEach(e => rows.push([
        d, e.kind, (e.label||'').replace(/"/g,'""'), e.hours, T.total, b.toFixed(1),
        (L.tags||[]).join('; '), (L.note||'').replace(/"/g,'""')]));
    });
    const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
    download(csv, `focus-initiative-log-${todayISO()}.csv`, 'text/csv');
    toast('CSV downloaded.');
  };
  $('#btnClearLogs').onclick = () => {
    if (!confirm('Delete every logged day? Your settings, subjects and tags stay.' +
                 (window.Cloud && Cloud.user ? '\n\nYou are signed in, so this clears them on every device.' : ''))) return;
    S.logs = {}; S.seenFinale = false; save(); refresh(); toast('All days cleared.');
  };
  $('#btnReset').onclick = async () => {
    const synced = window.Cloud && Cloud.user;
    if (!confirm('Reset everything — days, settings, subjects, the lot?' +
                 (synced ? '\n\nYou are signed in, so this resets your progress on every device.' : ''))) return;
    if (!confirm('Last check. This cannot be undone.')) return;
    S = defaultState(); save();
    if (window.Cloud) await Cloud.flush();
    location.reload();
  };
}
function download(text, name, mime){
  const blob = new Blob([text], { type:mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click();
  document.body.removeChild(a); setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ------------------------------------------------------------
   WIRING
   ------------------------------------------------------------ */
let toastT = null;
function toast(msg){
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { t.hidden = true; }, 2600);
}
function wire(){
  $$('#tabs .tab').forEach(b => b.onclick = () => {
    $$('#tabs .tab').forEach(x => x.classList.remove('is-on'));
    b.classList.add('is-on');
    $$('.pane').forEach(p => p.classList.toggle('is-on', p.dataset.pane === b.dataset.tab));
    window.scrollTo({ top:0, behavior: S.prefs.reduceMotion ? 'auto' : 'smooth' });
  });

  $('#prevMonth').onclick = () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth()-1, 1); renderCalendar(); };
  $('#nextMonth').onclick = () => { viewMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth()+1, 1); renderCalendar(); };
  $('#todayBtn').onclick  = () => { viewMonth = new Date(); renderCalendar(); };

  $('#logClose').onclick  = () => { $('#logModal').hidden = true; };
  $('#logSave').onclick   = saveLog;
  $('#logDelete').onclick = deleteLog;
  $('#heroClose').onclick = () => { $('#heroModal').hidden = true; };

  $$('[data-addsess]').forEach(b => b.onclick = () => {
    const kind = b.dataset.addsess;
    draft[kind].push({ label:'', hours:0 });
    renderSessions(kind); updateBoosts();
    const rows = $$('.sess', $(kind==='study' ? '#listStudy' : '#listWork'));
    const last = rows[rows.length-1];
    if (last) $('.sess__label', last).focus();
  });

  $$('#rangeSeg .seg').forEach(b => b.onclick = () => {
    $$('#rangeSeg .seg').forEach(x => x.classList.remove('is-on'));
    b.classList.add('is-on'); reportRange = b.dataset.range; renderReports();
  });
  $$('#lineSeg .seg').forEach(b => b.onclick = () => {
    $$('#lineSeg .seg').forEach(x => x.classList.remove('is-on'));
    b.classList.add('is-on'); lineMetric = b.dataset.metric; renderReports();
  });
  $$('#tierSeg .seg').forEach(b => b.onclick = () => {
    $$('#tierSeg .seg').forEach(x => x.classList.remove('is-on'));
    b.classList.add('is-on'); tierFilter = b.dataset.tier; renderCollection();
  });
  $('#colSearch').addEventListener('input', renderCollection);
  $('#colOnlyUnlocked').addEventListener('change', renderCollection);

  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (!$('#logModal').hidden)  $('#logModal').hidden = true;
    if (!$('#heroModal').hidden) $('#heroModal').hidden = true;
  });
  [['logModal','logClose'],['heroModal','heroClose']].forEach(([m]) => {
    $('#'+m).addEventListener('mousedown', e => { if (e.target.id === m) $('#'+m).hidden = true; });
  });
}

/* What the sync layer is allowed to ask of the app. */
window.App = {
  toast,
  refresh,
  applyRemote(){
    // A merge from another device just replaced S. Redraw everything,
    // but don't replay reveals — those belong to the device that logged.
    applyMotion(); showStage(); refresh();
    if (!$('#logModal').hidden && openDate && !S.logs[openDate]) $('#logDelete').hidden = true;
  },
  prefillName(name){
    const el = $('#obName');
    if (el && !el.value) el.value = name;
  },
  openTab(tab){
    const b = $(`#tabs .tab[data-tab="${tab}"]`);
    if (b) b.click();
  },
};

document.addEventListener('DOMContentLoaded', boot);
})();
