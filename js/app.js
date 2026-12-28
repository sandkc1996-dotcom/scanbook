import { MODS, SCANS } from './scans.js';
import { ymd, shiftMonth, fyStart, shareOf, total, groupBy, rupees, toCSV } from './calc.js';
import { store, subscribe, open, wipe, kv, isLocal, newId, outbox, setProfile, putEntries, dropEntries, moveEntry, setReceived, entriesOf, allEntries } from './store.js';

const $ = id => document.getElementById(id);
const main = $('main'), bar = $('bar'), tabs = $('tabs'), sheet = $('sheet'), toast = $('toast');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => ymd(new Date());
const parse = s => { const [y, m, d = 1] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dayName = s => parse(s).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = s => parse(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const monthName = s => parse(s).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const money = v => { const n = parseFloat(String(v).replace(/[,\s\u20B9]/g, '')); return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e8) : null; };
const pct = v => { const n = money(v); return n == null ? null : Math.min(n, 100); };

const CIRCLE = '<svg viewBox="0 0 48 42" aria-hidden="true"><path d="M31 5C20 1 6 6 4 18c-2 12 9 20 21 19 12-1 20-9 19-19C43 8 31 3 19 6"/></svg>';
const mark = (n, fresh) => `<span class="mark ${fresh ? 'new' : ''}">${CIRCLE}<span class="num">${n}</span></span>`;

/* ---------- screen state ---------- */
const ui = { tab: 'log', auth: 'in', date: today(), day: today(), month: today().slice(0, 7), centre: null, mod: null, all: false, unit: kv.read('sb:unit', 'each') };
const sel = new Map(); // "USG|KUB" -> {m, s, n, rate, total}. rate is per scan; total wins when typed.
let cfg = null;

const centres = () => (store.profile?.centres || []).filter(c => !c.off);
const centreBy = id => (store.profile?.centres || []).find(c => c.id === id);
const centreName = id => centreBy(id)?.name || 'Removed centre';
const modsOf = c => MODS.filter(m => c?.mods[m]);
const lineAmount = l => l.total ?? (l.rate == null ? null : l.rate * l.n);
const entryFor = (l, c, d) => ({ d, c: c.id, m: l.m, s: l.s, n: l.n, a: lineAmount(l), t: c.mods[l.m].t, v: c.mods[l.m].v, x: c.tds, at: Date.now() });

function lastRate(c, m, s) {
  let best = null;
  for (const e of allEntries()) if (e.c === c && e.m === m && e.s === s && e.a != null && (!best || e.at > best.at)) best = e;
  return best ? best.a / best.n : null;
}
function scanList(m) { // her most used first
  const uses = {};
  for (const e of allEntries()) if (e.m === m) uses[e.s] = (uses[e.s] || 0) + e.n;
  const base = [...new Set([...SCANS[m], ...(store.profile?.custom?.[m] || [])])];
  return base.map((s, i) => [s, uses[s] || 0, i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map(x => x[0]);
}
function settle() {
  const cs = centres();
  if (!cs.find(c => c.id === ui.centre)) {
    const last = allEntries().sort((a, b) => b.at - a.at).find(e => cs.find(c => c.id === e.c));
    ui.centre = last?.c || cs[0]?.id || null;
  }
  const ms = modsOf(centreBy(ui.centre));
  if (!ms.includes(ui.mod)) ui.mod = ms[0] || null;
}
const saveDraft = () => kv.write('sb:draft', sel.size ? { date: ui.date, centre: ui.centre, mod: ui.mod, day: today(), sel: [...sel] } : null);
function loadDraft() {
  const d = kv.read('sb:draft', null);
  if (d?.day !== today()) return;
  ui.date = d.date; ui.centre = d.centre; ui.mod = d.mod;
  d.sel.forEach(([k, v]) => sel.set(k, v));
}

/* ---------- screens ---------- */
const icon = {
  log: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M12 8v8M8 12h8"/></svg>',
  month: '<svg viewBox="0 0 24 24"><path d="M5 3h14v18l-3.5-2-3.5 2-3.500-2L5 21zM9 8h6M9 12h6"/></svg>',
  centres: '<svg viewBox="0 0 24 24"><path d="M4 21V6l8-3 8 3v15M2 21h20M12 8v6M9 11h6M10 21v-4h4v4"/></svg>'
};
function render() {
  if (!store.uid) { tabs.hidden = bar.hidden = true; return renderAuth(); }
  if (!store.profile) { main.className = ''; main.innerHTML = '<p class="dim">Getting your records…</p>'; tabs.hidden = bar.hidden = true; return; }
  const first = !centres().length;
  main.className = '';
  tabs.hidden = first;
  tabs.innerHTML = [['log', 'Log'], ['month', 'Month'], ['centres', 'Centres']]
    .map(([k, t]) => `<button data-act="tab" data-v="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}>${icon[k]}${t}</button>`).join('');
  settle();
  if (first && ui.tab !== 'centres') renderFirst();
  else ({ log: renderLog, month: renderMonth, centres: renderCentres })[ui.tab]();
  if (first) tabs.hidden = !store.profile.centres?.length;
  renderBar();
}

function renderAuth() {
  const up = ui.auth === 'up', off = cfg && !cfg.apiKey;
  main.className = 'auth';
  main.innerHTML = `
  <div class="box"><h1>Scanbook</h1><p>Tap the scans you did today. See what each centre owes you at month end.</p>${mark(12)}</div>
  ${off ? `<div><h2>Start on this phone</h2><p class="dim" style="margin:6px 0 14px">Records stay in this browser only. Accounts, password reset and use on a second phone switch on once the database is connected.</p>
    <button class="btn wide" data-act="local">Start logging</button></div>` : `
  <form data-form="${up ? 'signup' : 'signin'}" novalidate>
    ${up ? `<label class="field"><span>Username</span><input id="f-user" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20"><small>3 to 20 letters, numbers, dots or underscores</small></label>
    <label class="field"><span>Email</span><input id="f-email" name="email" type="email" autocomplete="email" autocapitalize="none"><small>Only used to reset your password</small></label>`
    : `<label class="field"><span>Username or email</span><input id="f-user" name="username" type="text" autocomplete="username" autocapitalize="none" spellcheck="false"></label>`}
    <label class="field"><span>Password</span><input id="f-pass" name="password" type="password" autocomplete="${up ? 'new-password' : 'current-password'}">${up ? '<small>At least 8 characters</small>' : ''}</label>
    <p class="err" role="alert"></p>
    <button class="btn wide">${up ? 'Create account' : 'Sign in'}</button>
    <div class="row"><button type="button" class="link" data-act="auth" data-v="${up ? 'in' : 'up'}">${up ? 'I have an account' : 'Create account'}</button>
    ${up ? '' : '<button type="button" class="link" data-act="forgot">Forgot password</button>'}</div>
  </form>`}`;
}

function renderFirst() {
  main.innerHTML = `<h1>Where do you report?</h1><p>Add a centre with its scans and your split. That is the only setup.</p>
  <button class="btn wide" data-act="centre">Add your first centre</button>
  <button class="link" data-act="signout">${isLocal() ? 'Go back' : 'Sign out'}</button>`;
}

const filmHTML = (m, s, fresh) => {
  const n = sel.get(m + '|' + s)?.n;
  return `<button class="add" data-act="add" data-s="${esc(s)}" aria-label="${esc(s)}${n ? ', ' + n + ' added' : ''}">${esc(s)}</button>${n ? mark(n, fresh) + `<button class="less" data-act="less" data-s="${esc(s)}" aria-label="Remove one ${esc(s)}">\u2212</button>` : ''}`;
};
function renderLog() {
  const cs = centres(), c = centreBy(ui.centre), ms = modsOf(c), list = scanList(ui.mod);
  const show = ui.all ? list : list.filter((s, i) => i < 9 || sel.has(ui.mod + '|' + s));
  const saved = entriesOf(ui.date.slice(0, 7)).filter(([, e]) => e.d === ui.date).sort((a, b) => b[1].at - a[1].at);
  const t = total(saved.map(x => x[1]));
  main.innerHTML = `
  <div class="row"><label class="day"><h1>${ui.date === today() ? 'Today, ' + parse(ui.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : shortDay(ui.date)}</h1>
    <input type="date" id="date" value="${ui.date}" max="${today()}" aria-label="Change date"></label>${status()}</div>
  <div class="chips" role="group" aria-label="Centre">${cs.map(x => `<button class="chip" data-act="pick" data-v="${x.id}" aria-pressed="${x.id === ui.centre}">${esc(x.name)}</button>`).join('')}</div>
  ${ms.length > 1 ? `<div class="seg" role="group" aria-label="Modality">${ms.map(m => `<button data-act="mod" data-v="${m}" aria-pressed="${m === ui.mod}">${m}</button>`).join('')}</div>` : ''}
  <div class="films" role="group" aria-label="${ui.mod} scans">${show.map(s => `<div class="film ${sel.has(ui.mod + '|' + s) ? 'on' : ''}">${filmHTML(ui.mod, s)}</div>`).join('')}
    ${ui.all ? '<div class="film more"><button class="add" data-act="custom">Add another scan type</button></div>' : `<div class="film more"><button class="add" data-act="all">All ${ui.mod} scans</button></div>`}</div>
  <section><div class="row"><h2>${ui.date === today() ? 'Saved today' : 'Saved on this day'}</h2>${saved.length ? `<span class="num">${plural(t.scans, 'scan')}, your share ${rupees(t.share)}</span>` : ''}</div>
  ${saved.length ? `<ul class="list" style="margin-top:8px">${saved.map(entryRow).join('')}</ul>` : '<p class="dim" style="margin-top:4px">Nothing yet. Tap a scan once for each one you did.</p>'}</section>`;
}
const entryRow = ([id, e]) => {
  const s = shareOf(e);
  return `<li><button class="item" data-act="edit" data-id="${id}" data-ym="${e.d.slice(0, 7)}"><span><b>${e.n > 1 ? e.n + ' × ' : ''}${esc(e.s)}</b><span class="dim small">${e.m} at ${esc(centreName(e.c))}</span></span>
  <span class="num">${s == null ? '<span class="red">Add amount</span>' : rupees(s)}</span></button></li>`;
};
function status() {
  if (isLocal()) return '<span class="dim small">This phone only</span>';
  const n = outbox().length;
  return `<span class="dim small" id="status">${n && !navigator.onLine ? 'Offline, will sync' : n ? 'Syncing' : ''}</span>`;
}

function renderBar() {
  const on = store.uid && ui.tab === 'log' && sel.size && centreBy(ui.centre);
  bar.hidden = !on;
  if (!on) return;
  const c = centreBy(ui.centre), t = total([...sel.values()].map(l => entryFor(l, c, ui.date)));
  bar.innerHTML = `<div class="in"><button class="sum" data-act="amounts"><b class="num">${plural(t.scans, 'scan')}${t.share ? ', ' + rupees(t.share) + ' yours' : ''}</b><span>${t.missing ? 'Add amounts (optional)' : 'Check amounts'}</span></button>
  <button class="btn" data-act="save">Save</button></div>`;
}

function renderMonth() {
  const ym = ui.month, es = entriesOf(ym), list = es.map(x => x[1]), t = total(list), byC = groupBy(list, 'c'), byM = groupBy(list, 'm');
  const got = store.months[ym]?.received || {}, fy = fyStart(ym);
  const year = Object.keys(store.months).filter(k => k >= `${fy}-04` && k <= `${fy + 1}-03`).flatMap(k => entriesOf(k).map(x => x[1]));
  const y = total(year), days = groupBy(es.map(([id, e]) => ({ id, e, d: e.d })), 'd');
  const top = Math.max(1, ...Object.values(byM).map(x => total(x).share));
  const line = (k, v, cls = '') => `<div class="${cls}"><dt>${k}</dt><dd class="num">${v}</dd></div>`;
  main.innerHTML = `
  <div class="row"><h1>${monthName(ym)}</h1><span style="display:flex;gap:8px"><button class="step" data-act="mon" data-v="-1" aria-label="Previous month">‹</button><button class="step" data-act="mon" data-v="1" aria-label="Next month" ${ym >= today().slice(0, 7) ? 'disabled' : ''}>›</button></span></div>
  ${!list.length ? '<p class="dim">No scans logged this month.</p>' : `
  ${t.missing ? `<button class="note" data-act="missing">${plural(t.missing, 'entry').replace('entrys', 'entries')} without an amount. The totals below leave ${t.missing === 1 ? 'it' : 'them'} out.<u>Add amounts</u></button>` : ''}
  <dl class="slip">${line('Collected by centres', rupees(t.collected))}${line('Centres keep', '\u2212 ' + rupees(t.hospital))}${t.fixedOnly ? line('Per-scan fees', '+ ' + rupees(t.fixedOnly)) : ''}
    ${line('Your share', rupees(t.share), 'rule')}${line('TDS deducted', '\u2212 ' + rupees(t.tds))}${line('In hand', rupees(t.net), 'final')}</dl>
  <section><h2>By centre</h2><ul class="list" style="margin-top:8px">${Object.entries(byC).map(([id, x]) => {
    const n = total(x).net, r = got[id], gap = r == null ? null : Math.round(r) - Math.round(n);
    return `<li><button class="item" data-act="received" data-v="${esc(id)}"><span><b>${esc(centreName(id))}</b><span class="small ${gap < 0 ? 'red' : 'dim'}">${r == null ? 'Tap when they pay you' : gap === 0 ? 'Paid in full' : `Received ${rupees(r)}, ${rupees(Math.abs(gap))} ${gap < 0 ? 'short' : 'extra'}`}</span></span><span class="num">${rupees(n)}</span></button></li>`;
  }).join('')}</ul></section>
  <section><h2>Your share by modality</h2><ul class="bars" style="margin-top:8px">${MODS.filter(m => byM[m]).map(m => { const z = total(byM[m]); return `<li><b>${m}</b><i style="width:${z.share / top * 100}%"></i><span class="num">${rupees(z.share)} <span class="dim small">from ${z.scans}</span></span></li>`; }).join('')}</ul></section>`}
  ${year.length ? `<p class="dim">April ${fy} to March ${fy + 1}: your share ${rupees(y.share)}, TDS ${rupees(y.tds)}. Match the TDS with Form 26AS.</p>` : ''}
  ${list.length ? `${globalThis.SB_PREVIEW ? '' : '<button class="btn quiet wide" data-act="csv">Download statement (CSV)</button>'}
  <section><h2>Every entry</h2>${Object.keys(days).sort().reverse().map(d => `<h3 class="dim small" style="margin-top:14px;font-weight:600">${dayName(d)}</h3><ul class="list">${days[d].map(x => entryRow([x.id, x.e])).join('')}</ul>`).join('')}</section>` : ''}`;
}

const splitText = r => r.t === 'fix' ? `${rupees(r.v)} a scan` : `${r.v}:${+(100 - r.v).toFixed(2)}`;
function renderCentres() {
  const p = store.profile;
  main.innerHTML = `<h1>Centres</h1>
  <ul class="list">${centres().map(c => `<li><button class="item" data-act="centre" data-v="${c.id}"><span><b>${esc(c.name)}</b><span class="dim small">${modsOf(c).map(m => `${m} ${splitText(c.mods[m])}`).join(', ')}. TDS ${c.tds}%</span></span><span class="dim">Edit</span></button></li>`).join('')}</ul>
  <button class="btn wide" data-act="centre">Add a centre</button>
  <section style="padding-top:18px"><h2>${isLocal() ? 'This phone' : 'Account'}</h2>
  <p class="dim" style="margin:4px 0 6px">${isLocal() ? 'Records are saved in this browser only. Clearing browser data removes them.' : `${p.username ? esc(p.username) + ', ' : ''}${esc(p.email)}`}</p>
  ${isLocal() ? '<button class="link red" data-act="delete">Erase all records</button>' : '<div class="row"><button class="link" data-act="signout">Sign out</button><button class="link red" data-act="delete">Delete account</button></div>'}</section>`;
}

/* ---------- sheets ---------- */
let onSubmit = null;
function openSheet(html, submit, after) {
  onSubmit = submit;
  sheet.innerHTML = `<form method="dialog" novalidate>${html}</form>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  after?.(sheet.firstChild);
}
const closeSheet = () => sheet.open && sheet.close();
const head = t => `<div class="row"><h2 id="sheet-title" tabindex="-1" autofocus style="outline:0">${t}</h2><button type="button" class="link" data-act="close">Close</button></div>`;
const val = id => $(id)?.value.trim() ?? '';
const fail = t => { const e = sheet.querySelector('.err') || main.querySelector('.err'); if (e) { e.textContent = t; e.scrollIntoView({ block: 'nearest' }); } return false; };

const linesHTML = () => [...sel].map(([k, l]) => {
  const a = lineAmount(l), v = a == null ? '' : +(ui.unit === 'each' ? a / l.n : a).toFixed(2);
  return `<div class="line"><b>${l.m} ${esc(l.s)}</b><div class="money"><input id="a-${esc(k)}" data-amt="${esc(k)}" inputmode="decimal" type="text" value="${v}" placeholder="${ui.unit === 'each' ? 'per scan' : 'total'}" aria-label="Amount for ${esc(l.s)}"></div>
  <div class="qty"><button type="button" class="step" data-act="q" data-k="${esc(k)}" data-v="-1" aria-label="One less">\u2212</button><output class="num">${l.n}</output><button type="button" class="step" data-act="q" data-k="${esc(k)}" data-v="1" aria-label="One more">+</button></div></div>`;
}).join('');
function amountsSheet() {
  openSheet(`${head('Amount collected from patients')}
  <div class="seg" role="group" aria-label="Amounts are">${[['each', 'Per scan'], ['total', 'Total']].map(([k, t]) => `<button type="button" data-act="unit" data-v="${k}" aria-pressed="${ui.unit === k}">${t}</button>`).join('')}</div>
  <p class="hint">Leave blank if you don't know. Next time the last amount fills in by itself.</p>
  <div>${linesHTML()}</div><div class="foot"><button class="btn wide">Save</button></div>`, saveLog);
}

function saveLog() {
  const c = centreBy(ui.centre);
  if (!sel.size || !c) return;
  const list = [...sel.values()].map((l, i) => [newId() + i, { ...entryFor(l, c, ui.date), at: Date.now() + i }]);
  const t = total(list.map(x => x[1]));
  sel.clear(); ui.all = false; saveDraft();
  putEntries(list);
  say(`Saved ${plural(t.scans, 'scan')}`, 'Undo', () => dropEntries(list));
}

function editSheet(ym, id) {
  const e = store.months[ym]?.entries[id];
  if (!e) return;
  openSheet(`${head(`${e.m} ${esc(e.s)}`)}
  <p class="dim">${esc(centreName(e.c))}, ${e.t === 'fix' ? rupees(e.v) + ' a scan' : 'your split ' + e.v + '%'}, TDS ${e.x}%</p>
  <label class="field"><span>Date</span><input type="date" id="e-date" value="${e.d}" max="${today()}"></label>
  <label class="field"><span>How many</span><input type="text" inputmode="numeric" id="e-n" value="${e.n}"></label>
  <label class="field"><span>Total collected from patients</span><div class="money"><input type="text" inputmode="decimal" id="e-a" value="${e.a ?? ''}" placeholder="Not known"></div></label>
  <p class="err" role="alert"></p>
  <button class="btn wide">Save changes</button>
  <button type="button" class="link red" data-act="drop" data-ym="${ym}" data-id="${id}">Delete this entry</button>`, () => {
    const n = parseInt(val('e-n'), 10), d = val('e-date'), raw = val('e-a'), a = raw === '' ? null : money(raw);
    if (!(n >= 1 && n <= 999)) return fail('Enter a count from 1 to 999.');
    if (!d || d > today()) return fail('Pick a date up to today.');
    if (raw !== '' && a == null) return fail('Enter the amount in rupees, or leave it blank.');
    moveEntry(id, e, { ...e, d, n, a });
    say('Changes saved');
  });
}

function missingSheet() {
  const list = entriesOf(ui.month).filter(([, e]) => shareOf(e) == null).sort((a, b) => a[1].d.localeCompare(b[1].d));
  openSheet(`${head('Add missing amounts')}<p class="dim">Total collected from patients for each line.</p>
  <div>${list.map(([id, e]) => `<div class="line" style="grid-template-columns:1fr"><b>${e.n > 1 ? e.n + ' × ' : ''}${e.m} ${esc(e.s)} <span class="dim small">${shortDay(e.d)}, ${esc(centreName(e.c))}</span></b><div class="money"><input type="text" inputmode="decimal" id="m-${id}" data-miss="${id}" aria-label="Amount for ${esc(e.s)}"></div></div>`).join('')}</div>
  <div class="foot"><button class="btn wide">Save amounts</button></div>`, () => {
    const done = list.map(([id, e]) => [id, { ...e, a: money(val('m-' + id)) }]).filter(x => x[1].a != null);
    if (done.length) { putEntries(done); say('Amounts saved'); }
  });
}

function receivedSheet(id) {
  const exp = total(entriesOf(ui.month).map(x => x[1]).filter(e => e.c === id)).net, now = store.months[ui.month]?.received?.[id];
  openSheet(`${head(esc(centreName(id)))}<p>For ${monthName(ui.month)} you expect <b class="num">${rupees(exp)}</b> after TDS.</p>
  <label class="field"><span>Amount credited to your bank</span><div class="money"><input type="text" inputmode="decimal" id="r-v" value="${now ?? ''}"></div><small>Leave blank if they haven't paid yet</small></label>
  <p class="err" role="alert"></p><button class="btn wide">Save</button>`, () => {
    const raw = val('r-v'), v = raw === '' ? null : money(raw);
    if (raw !== '' && v == null) return fail('Enter the amount in rupees.');
    setReceived(ui.month, id, v);
  });
}

function customSheet() {
  const m = ui.mod;
  openSheet(`${head(`Add a ${m} scan type`)}<label class="field"><span>Name</span><input type="text" id="c-name" maxlength="40"></label><p class="err" role="alert"></p><button class="btn wide">Add</button>`, () => {
    const s = val('c-name');
    if (!s) return fail('Enter a name.');
    const same = scanList(m).find(x => x.toLowerCase() === s.toLowerCase());
    if (!same) setProfile({ custom: { ...store.profile.custom, [m]: [...(store.profile.custom?.[m] || []), s] } });
    add(m, same || s); render();
  });
}

let form = null; // centre being edited
function centreSheet(id) {
  const c = id && centreBy(id);
  form = c ? structuredClone(c) : { id: newId(), name: '', mods: {}, tds: 10 };
  
  openSheet(`${head(c ? 'Edit centre' : 'Add a centre')}
  <label class="field"><span>Hospital or centre name</span><input type="text" id="n-name" maxlength="60" value="${esc(form.name)}"></label>
  <fieldset><legend class="lab">Scans you do there, and your split</legend><div id="mods">${modsHTML()}</div></fieldset>
  <label class="field"><span>TDS the centre deducts, %</span><input type="text" inputmode="decimal" id="n-tds" value="${form.tds}"><small>10% is the usual rate on professional fees. Enter 0 if they deduct nothing.</small></label>
  ${c ? `<label class="mod" style="display:flex;gap:12px;align-items:center;min-height:54px"><input type="checkbox" id="n-fix"> <span>Also apply to entries already saved in ${monthName(today().slice(0, 7))}</span></label>` : ''}
  <p class="err" role="alert"></p>
  <button class="btn wide">${c ? 'Save changes' : 'Save centre'}</button>
  ${c ? `<button type="button" class="link red" data-act="offcentre" data-v="${c.id}">Remove this centre</button>` : ''}`, () => {
    form.name = val('n-name'); form.tds = pct(val('n-tds'));
    const ms = modsOf(form);
    if (!form.name) return fail('Enter the centre name.');
    if (!ms.length) return fail('Choose at least one of USG, CT or MRI.');
    for (const m of ms) if (form.mods[m].v == null) return fail(`Enter your share for ${m}.`);
    if (form.tds == null) return fail('Enter the TDS rate, or 0.');
    const all = store.profile.centres || [], redo = $('n-fix')?.checked;
    setProfile({ centres: c ? all.map(x => x.id === c.id ? form : x) : [...all, form] });
    if (redo) {
      const list = entriesOf(today().slice(0, 7)).filter(([, e]) => e.c === c.id && form.mods[e.m]).map(([i, e]) => [i, { ...e, t: form.mods[e.m].t, v: form.mods[e.m].v, x: form.tds }]);
      if (list.length) putEntries(list);
    }
    if (!c) { ui.centre = form.id; if (all.filter(x => !x.off).length === 0) ui.tab = 'log'; render(); }
    for (const k of [...sel.keys()]) if (!centreBy(ui.centre)?.mods[k.split('|')[0]]) sel.delete(k);
    renderBar();
    say(c ? 'Centre updated' : 'Centre saved');
  });
}
const modsHTML = () => MODS.map(m => {
  const r = form.mods[m];
  return `<div class="mod"><label class="t"><input type="checkbox" id="k-${m}" data-mod="${m}" ${r ? 'checked' : ''}>${{ USG: 'USG (ultrasound)', CT: 'CT', MRI: 'MRI' }[m]}</label>
  ${r ? `<div class="split"><div class="chips">${[40, 50, 60].map(v => `<button type="button" class="chip" data-act="ratio" data-m="${m}" data-v="${v}" aria-pressed="${r.t === 'pct' && r.v === v}">${v}:${100 - v}</button>`).join('')}<button type="button" class="chip" data-act="fix" data-m="${m}" aria-pressed="${r.t === 'fix'}">₹ a scan</button></div>
  <div class="val"><input type="text" inputmode="decimal" id="v-${m}" data-val="${m}" value="${r.v ?? ''}" aria-label="Your share for ${m}"><span id="h-${m}">${hint(r)}</span></div></div>` : ''}</div>`;
}).join('');
const hint = r => r.t === 'fix' ? 'rupees to you for each scan' : r.v == null ? '% to you' : `% to you, ${+(100 - r.v).toFixed(2)}% to the centre`;

function forgotSheet() {
  openSheet(`${head('Reset your password')}<label class="field"><span>Username or email</span><input type="text" id="p-id" autocapitalize="none" spellcheck="false" autocomplete="username" value="${esc($('f-user')?.value || '')}"></label>
  <p class="err" role="alert"></p><button class="btn wide">Send reset link</button>`, async () => {
    const id = val('p-id');
    if (!id) return fail('Enter your username or email.');
    try { await (await ready()).resetPassword(id); } catch (e) { return fail(explain(e)); }
    openSheet(`${head('Check your email')}<p>If that account exists, a reset link is on its way. Look in spam too. Open the link, set a new password, then sign in here.</p><button class="btn wide">Done</button>`, () => {});
    return false;
  });
}
function deleteSheet() {
  const l = isLocal();
  openSheet(`${head(l ? 'Erase all records?' : 'Delete your account?')}<p>This permanently removes every centre, entry and payment you saved. It cannot be undone. Download your statements first if you need them.</p>
  ${l ? '' : '<label class="field"><span>Password</span><input type="password" id="d-pass" autocomplete="current-password"></label>'}<p class="err" role="alert"></p>
  <button class="btn wide">${l ? 'Erase all records' : 'Delete account'}</button>`, async () => {
    if (l) { leave(); return; }
    if (!navigator.onLine) return fail('Connect to the internet to delete your account.');
    try { await (await ready()).deleteAccount(val('d-pass')); } catch (e) { return fail(explain(e)); }
    location.reload();
  });
}
function leave() { sel.clear(); wipe(); ui.tab = 'log'; ui.centre = null; render(); }

/* ---------- messages ---------- */
let toastT;
function say(text, action, fn) {
  clearTimeout(toastT);
  toast.innerHTML = `<div><span>${esc(text)}</span>${action ? `<button class="link">${action}</button>` : ''}</div>`;
  if (action) toast.querySelector('button').onclick = () => { fn(); toast.innerHTML = ''; };
  toastT = setTimeout(() => { toast.innerHTML = ''; }, action ? 6000 : 3000);
}
const explain = e => ({
  'app/username-taken': 'That username is taken. Try another.',
  'auth/email-already-in-use': 'That email already has an account. Sign in, or reset the password.',
  'auth/invalid-email': 'Check the email address.',
  'auth/weak-password': 'Use a password of at least 8 characters.',
  'auth/invalid-credential': 'Username or password is wrong.',
  'auth/wrong-password': 'Username or password is wrong.',
  'auth/user-not-found': 'Username or password is wrong.',
  'auth/missing-password': 'Enter your password.',
  'auth/too-many-requests': 'Too many tries. Wait a few minutes, or reset the password.',
  'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/operation-not-allowed': 'Email sign-in is not switched on in Firebase (README step 2).',
  'permission-denied': 'The database refused this. Check that its rules are published (README step 3).',
  'unavailable': 'No connection. Check your internet and try again.'
})[e?.code] || `Something went wrong (${e?.code || e?.message || 'unknown'}). Try again.`;

/* ---------- actions ---------- */
function add(m, s) {
  const k = m + '|' + s, l = sel.get(k);
  if (l) { l.n = Math.min(l.n + 1, 999); if (l.total != null) { l.rate = l.total / (l.n - 1); l.total = null; } }
  else sel.set(k, { m, s, n: 1, rate: lastRate(ui.centre, m, s), total: null });
  saveDraft();
}
function less(k) {
  const l = sel.get(k);
  if (!l) return;
  if (--l.n < 1) sel.delete(k);
  else if (l.total != null) { l.rate = l.total / (l.n + 1); l.total = null; }
  saveDraft();
}
function patchFilm(btn, s) { // only the tapped tile and the bar change
  const f = btn.closest('.film'), was = f.classList.contains('on'), on = sel.has(ui.mod + '|' + s);
  f.classList.toggle('on', on);
  f.innerHTML = filmHTML(ui.mod, s, on && !was);
  f.querySelector('.' + (btn.className === 'less' && on ? 'less' : 'add')).focus({ preventScroll: true });
  renderBar();
}
const act = {
  tab(b) { ui.tab = b.dataset.v; if (ui.tab === 'month') ui.month = ui.date.slice(0, 7); render(); scrollTo(0, 0); },
  auth(b) { ui.auth = b.dataset.v; renderAuth(); $('f-user').focus(); },
  forgot: forgotSheet,
  local() { open('local'); if (!store.profile) setProfile({ username: '', centres: [], custom: {} }); render(); },
  pick(b) {
    ui.centre = b.dataset.v;
    const c = centreBy(ui.centre);
    for (const [k, l] of [...sel]) if (!c.mods[l.m]) sel.delete(k); else if (l.total == null) l.rate = lastRate(c.id, l.m, l.s);
    saveDraft(); render();
  },
  mod(b) { ui.mod = b.dataset.v; ui.all = false; render(); },
  all() { ui.all = true; render(); },
  custom: customSheet,
  add(b) { add(ui.mod, b.dataset.s); patchFilm(b, b.dataset.s); },
  less(b) { less(ui.mod + '|' + b.dataset.s); patchFilm(b, b.dataset.s); },
  amounts: amountsSheet,
  save: saveLog,
  q(b) { b.dataset.v === '1' ? add(...b.dataset.k.split('|')) : less(b.dataset.k); if (sel.size) amountsSheet(); else closeSheet(); render(); },
  unit(b) { ui.unit = b.dataset.v; kv.write('sb:unit', ui.unit); amountsSheet(); },
  close: closeSheet,
  edit(b) { editSheet(b.dataset.ym, b.dataset.id); },
  drop(b) {
    const e = store.months[b.dataset.ym].entries[b.dataset.id], one = [[b.dataset.id, e]];
    closeSheet(); dropEntries(one); say('Entry deleted', 'Undo', () => putEntries(one));
  },
  mon(b) { ui.month = shiftMonth(ui.month, +b.dataset.v); render(); },
  missing: missingSheet,
  received(b) { receivedSheet(b.dataset.v); },
  csv() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + toCSV(entriesOf(ui.month).map(x => x[1]), centreName)], { type: 'text/csv' }));
    a.download = `scanbook-${ui.month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  centre(b) { centreSheet(b.dataset.v); },
  offcentre(b) {
    const was = store.profile.centres, id = b.dataset.v;
    closeSheet(); if (ui.centre === id) { sel.clear(); saveDraft(); }
    setProfile({ centres: was.map(c => c.id === id ? { ...c, off: true } : c) });
    say('Centre removed. Past entries stay.', 'Undo', () => setProfile({ centres: was }));
  },
  ratio(b) { form.mods[b.dataset.m] = { t: 'pct', v: +b.dataset.v }; $('mods').innerHTML = modsHTML(); },
  fix(b) { form.mods[b.dataset.m] = { t: 'fix', v: null }; $('mods').innerHTML = modsHTML(); $('v-' + b.dataset.m).focus(); },
  delete: deleteSheet,
  async signout() {
    if (isLocal()) return leave();
    if (outbox().length && !navigator.onLine) return say('Some entries have not synced. Connect first, then sign out.');
    await (await ready()).logOut(); location.reload();
  }
};
document.addEventListener('click', e => {
  if (e.target === sheet) return closeSheet();
  const b = e.target.closest('[data-act]');
  if (b) act[b.dataset.act](b);
});
document.addEventListener('input', e => {
  const t = e.target, d = t.dataset;
  if (d.amt) {
    const l = sel.get(d.amt), v = t.value.trim() === '' ? null : money(t.value);
    if (ui.unit === 'each') { l.rate = v; l.total = null; } else { l.total = v; if (v == null) l.rate = null; }
    saveDraft(); renderBar();
  } else if (d.val) {
    const r = form.mods[d.val]; r.v = r.t === 'fix' ? money(t.value) : pct(t.value);
    $('h-' + d.val).textContent = hint(r);
    t.closest('.split').querySelectorAll('[data-act=ratio]').forEach(c => c.setAttribute('aria-pressed', r.t === 'pct' && r.v === +c.dataset.v));
  }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'date') { if (t.value && t.value <= today()) { ui.date = t.value; saveDraft(); } render(); }
  else if (t.dataset.mod) {
    const m = t.dataset.mod;
    if (t.checked) form.mods[m] = { ...(Object.values(form.mods)[0] || { t: 'pct', v: null }) }; else delete form.mods[m];
    $('mods').innerHTML = modsHTML(); $('k-' + m).focus();
  }
});
document.addEventListener('focusin', e => { if (e.target.dataset.amt) e.target.select(); });
document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, b = f.querySelector('.btn');
  if (b.disabled) return;
  b.disabled = true;
  try {
    if (f.dataset.form) await account(f);
    else { const fn = onSubmit; if (await fn() !== false && onSubmit === fn) closeSheet(); }
  } finally { b.disabled = false; }
});
async function account(f) {
  const up = f.dataset.form === 'signup', err = f.querySelector('.err');
  const username = f.username.value.trim(), password = f.password.value;
  err.textContent = '';
  try {
    if (up) {
      const u = username.toLowerCase(), email = f.email.value.trim();
      if (!/^[a-z0-9_.]{3,20}$/.test(u)) throw { say: 'Choose a username of 3 to 20 letters, numbers, dots or underscores.' };
      if (!/^\S+@\S+\.\S+$/.test(email)) throw { say: 'Enter an email. It is how you reset your password.' };
      if (password.length < 8) throw { say: 'Use a password of at least 8 characters.' };
      await (await ready()).signUp({ username: u, email, password });
      render();
    } else {
      if (!username || !password) throw { say: 'Enter your username and password.' };
      await (await ready()).signIn(username, password);
    }
  } catch (e) { err.textContent = e.say || explain(e); }
}

/* ---------- start ---------- */
let loading;
const ready = () => loading ||= (async () => {
  const s = await import('./sync.js');
  s.start(cfg, {
    signedIn: render,
    signedOut: () => { sel.clear(); render(); },
    pending: () => { const el = $('status'); if (el) el.outerHTML = status(); },
    error: e => { if (e.code !== 'unavailable') say(explain(e)); }
  });
  return s;
})().catch(e => { loading = null; throw e; });

loadDraft();
subscribe(render);
render();
addEventListener('online', () => $('status') && ($('status').outerHTML = status()));
addEventListener('offline', () => $('status') && ($('status').outerHTML = status()));
document.addEventListener('visibilitychange', () => { // left open overnight: move to the new day
  if (document.hidden || ui.day === today()) return;
  if (ui.date === ui.day && !sel.size) ui.date = today();
  ui.day = today(); if (!sheet.open) render();
});

import('../config.js').then(m => {
  cfg = m.default;
  if (cfg.apiKey) {
    if (isLocal()) { // records made before the database was connected are kept on the phone, not shown
      store.uid = null; render();
    }
    setTimeout(() => ready().catch(() => {}), 50);
  } else if (!store.uid) render();
}).catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !globalThis.SB_PREVIEW) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
