// ZapSquad Jobs: job records saved on the phone first, then uploaded to Google Drive when online.
(() => {
'use strict';

const CFG = Object.assign({ clientId: '' }, window.ZS_CONFIG || {});
const BIZ = { name: 'ZapSquad', phone: '0458 003 405', email: 'Info@zapsquad.com.au', web: 'zapsquad.com.au',
  lic: 'QLD Electrical Contractor Licence No. 1513541 · Refrigerant Handling Licence' };
const SERVICES = ['Basic clean', 'Standard clean', 'Deep clean', 'Aircon service check', 'Aircon installation', 'Electrical work', 'Smoke alarms', 'Other'];
const STATUSES = ['Booked', 'Done', 'Follow-up'];
const SUBURBS = ['Kurwongbah', 'Petrie', 'Kallangur', 'Murrumba Downs', 'Griffin', 'North Lakes', 'Dakabin', 'Narangba', 'Lawnton', 'Strathpine', 'Brendale', 'Mango Hill'];
const VERSION = '1.6.1 (checklist)';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const REDIRECT = CFG.redirectUri || (location.origin + location.pathname.replace(/index\.html$/, ''));

const $ = (s) => document.querySelector(s);
const app = $('#app'), backBtn = $('#backBtn'), settingsBtn = $('#settingsBtn'), syncState = $('#syncState');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); if (!y) return s; return new Date(y, m - 1, d).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const clean = (s, n = 40) => String(s || '').replace(/[\\/:*?"<>|#%{}~&]+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: (k) => { try { localStorage.removeItem(k); } catch (e) {} } };
const clientId = () => CFG.clientId || store.get('zs.clientId') || '';
const blankUnit = () => ({ room: '', brand: '', indoorModel: '', indoorSerial: '', outdoorModel: '', outdoorSerial: '', notes: '', nextMonths: '12', tier: '', recs: '', chk: { v: {}, work: [] } });
const blankJob = () => ({ id: uid(), date: today(), status: 'Booked', service: SERVICES[0], customer: { name: '', phone: '', email: '', address: '', suburb: '' },
  price: '', paid: 'Unpaid', payMethod: '', units: [blankUnit()], photos: [], workDone: '', issues: '', recommend: '',
  createdAt: Date.now(), updatedAt: Date.now(), folder: '', synced: false });

/* ───────── IndexedDB (jobs + photo files kept on this device) ───────── */
let dbp;
function idb() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open('zapsquad-jobs', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('jobs', { keyPath: 'id' }); r.result.createObjectStore('photos'); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(name, mode, fn) {
  const db = await idb();
  return new Promise((res, rej) => { const t = db.transaction(name, mode); const s = t.objectStore(name); const out = fn(s); t.oncomplete = () => res(out ? out.result : undefined); t.onerror = () => rej(t.error); });
}
const saveLocal = (j) => tx('jobs', 'readwrite', (s) => s.put(j));
const allLocal = () => tx('jobs', 'readonly', (s) => s.getAll());
const delLocal = (id) => tx('jobs', 'readwrite', (s) => s.delete(id));
const putBlob = (pid, b) => tx('photos', 'readwrite', (s) => s.put(b, pid));
const getBlob = (pid) => tx('photos', 'readonly', (s) => s.get(pid));
const delBlob = (pid) => tx('photos', 'readwrite', (s) => s.delete(pid));

/* ───────── Google sign-in (OAuth token returned in the address bar, no library) ───────── */
const randStr = (n = 24) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/[+/=]/g, '');
let tok = null;
try { tok = JSON.parse(store.get('zs.gtoken') || 'null'); } catch (e) { tok = null; }
const connected = () => !!(tok && tok.access_token && Date.now() < tok.expires);
const everConnected = () => !!store.get('zs.gconnected');
function connect() {
  if (!clientId()) { go({ name: 'settings' }); return; }
  if (view.name === 'edit' && dirty) { flash = 'Save the job first, then connect.'; return; }
  const state = randStr(); store.set('zs.gstate', state);
  const q = new URLSearchParams({ client_id: clientId(), redirect_uri: REDIRECT, response_type: 'token', scope: SCOPE, include_granted_scopes: 'true', state });
  const hint = store.get('zs.gemail'); if (hint) q.set('login_hint', hint); else q.set('prompt', 'select_account consent');
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q);
}
function finishConnect() {
  const h = location.hash.slice(1); if (!/access_token=|error=/.test(h)) return;
  const p = new URLSearchParams(h); history.replaceState(null, '', REDIRECT);
  const st = store.get('zs.gstate'); store.del('zs.gstate');
  if (p.get('error')) { flash = `Google sign-in didn't finish (${p.get('error')}).`; return; }
  if (!st || st !== p.get('state')) { flash = 'Sign-in got out of step. Tap Connect Google Drive again.'; return; }
  tok = { access_token: p.get('access_token'), expires: Date.now() + (Number(p.get('expires_in') || 3600) - 120) * 1000 };
  store.set('zs.gtoken', JSON.stringify(tok)); store.set('zs.gconnected', '1'); flash = '';
}
function disconnect() {
  if (tok) fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(tok.access_token), { method: 'POST' }).catch(() => {});
  tok = null; ['zs.gtoken', 'zs.gemail', 'zs.gname', 'zs.gconnected', 'zs.root'].forEach((k) => store.del(k)); render(); updateSync();
}

/* ───────── Google Drive (drive.file: only files this app made) ───────── */
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3', FOLDER = 'application/vnd.google-apps.folder';
async function gd(url, opts = {}) {
  if (!connected()) throw Object.assign(new Error('Connect Google Drive'), { code: 'signin' });
  const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + tok.access_token }, opts.headers || {}) }));
  if (r.status === 401) { tok = null; store.del('zs.gtoken'); throw Object.assign(new Error('Connect Google Drive'), { code: 'signin' }); }
  return r;
}
async function findFiles(q) {
  let out = [], page = '';
  do {
    const r = await gd(`${API}/files?` + new URLSearchParams({ q, fields: 'nextPageToken,files(id,name,appProperties)', pageSize: '1000', spaces: 'drive', ...(page ? { pageToken: page } : {}) }));
    if (!r.ok) throw new Error('Drive list failed ' + r.status);
    const d = await r.json(); out = out.concat(d.files || []); page = d.nextPageToken || '';
  } while (page);
  return out;
}
async function makeFolder(name, parent, props) {
  const r = await gd(`${API}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ name, mimeType: FOLDER }, parent ? { parents: [parent] } : {}, props ? { appProperties: props } : {})) });
  if (!r.ok) throw new Error('Folder failed ' + r.status);
  return (await r.json()).id;
}
async function rootId() {
  let id = store.get('zs.root'); if (id) return id;
  const f = await findFiles("appProperties has { key='zsroot' and value='1' } and trashed=false");
  id = f.length ? f[0].id : await makeFolder('ZapSquad Jobs', null, { zsroot: '1' });
  store.set('zs.root', id); return id;
}
async function putFile({ name, parent, blob, mime, fileId, props }) {
  const meta = fileId ? {} : Object.assign({ name, parents: [parent] }, props ? { appProperties: props } : {});
  const init = await gd(`${UP}/files${fileId ? '/' + fileId : ''}?uploadType=resumable&fields=id`, { method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime }, body: JSON.stringify(meta) });
  if (fileId && init.status === 404) return putFile({ name, parent, blob, mime, props });
  if (!init.ok) throw new Error('Upload start failed ' + init.status);
  const loc = init.headers.get('Location'); if (!loc) throw new Error('No upload address');
  const r = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': mime }, body: blob });
  if (!r.ok) throw new Error('Upload failed ' + r.status);
  return (await r.json()).id;
}
async function getFile(id) { const r = await gd(`${API}/files/${id}?alt=media`); if (!r.ok) throw new Error('Download failed ' + r.status); return r.blob(); }
async function trash(id) {
  const r = await gd(`${API}/files/${id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
  if (!r.ok && r.status !== 404) throw new Error('Trash failed ' + r.status);
}

/* ───────── clean tiers and service checklist ───────── */
const TIERS = ['Basic', 'Standard', 'Deep'];
const TIER_INFO = {
  Basic: { price: 69, line: 'Check, filters and a coil chemical clean. The unit isn\'t taken apart.' },
  Standard: { price: 99, line: 'Everything in Basic, plus the unit taken apart and the coil washed.' },
  Deep: { price: 120, line: 'Everything in Standard, plus the fan barrel, louvres and steam sanitising of the coil.' }
};
// [key, label, tiers it belongs to] ('*' = optional add-on for any tier)
const WORK = [
  ['precheck', 'Pre-clean checks and test run', 'BSD'],
  ['filters', 'Filters washed and cleaned', 'BSD'],
  ['chem', 'Coil treated with aircon coil cleaner (unit not taken apart)', 'B'],
  ['bag', 'Wash bag fitted to protect walls and floor', 'SD'],
  ['strip', 'Unit taken apart: front cover and panels off', 'SD'],
  ['coil', 'Evaporator coil washed', 'SD'],
  ['tray', 'Drain tray cleaned', 'SD'],
  ['drain', 'Condensate drain flushed and checked', 'SD'],
  ['barrel', 'Fan barrel cleaned', 'D'],
  ['louvres', 'Louvres and casing cleaned', 'D'],
  ['steam', 'Steam sanitisation treatment on the coil', 'D'],
  ['rebuild', 'Unit rebuilt and test run', 'SD'],
  ['outinsp', 'Outdoor unit checked for obstructions', 'BSD'],
  ['outcoil', 'Outdoor coil cleaned (add-on)', '*']
];
const tierCode = { Basic: 'B', Standard: 'S', Deep: 'D' };
const workFor = (tier) => WORK.filter((w) => w[2] === '*' || (tier && w[2].includes(tierCode[tier])));
// check rows: k, label, options, indices that need the customer's attention
const CHECKS = {
  before: { title: 'Before cleaning', rows: [
    ['cond', 'Indoor unit condition', ['Clean', 'Light dust', 'Dirty', 'Mould'], [3]],
    ['filtersB', 'Filters', ['Clean', 'Dirty', 'Heavily blocked'], [2]],
    ['fan', 'Indoor fan', ['Clean', 'Dust build-up', 'Mould'], [2]],
    ['coilB', 'Evaporator coil', ['Clean', 'Dirty', 'Heavily soiled'], [2]],
    ['drainB', 'Drainage', ['No issues', 'Slow', 'Blocked', 'Leaking'], [1, 2, 3]],
    ['remote', 'Remote control', ['Working', 'Not working'], [1]],
    ['display', 'Display', ['Normal', 'Fault code'], [1]],
    ['mode', 'Operating mode', ['Cooling', 'Heating'], []]] },
  after: { title: 'After cleaning', rows: [
    ['cooling', 'Cooling operation', ['Normal', 'Abnormal'], [1]],
    ['ifan', 'Indoor fan', ['Operating normally', 'Abnormal'], [1]],
    ['ofan', 'Outdoor fan', ['Operating normally', 'Abnormal', 'Not checked'], [1]],
    ['comp', 'Compressor', ['Appears to be operating', 'Not operating', 'Not checked'], [1]],
    ['drainA', 'Condensate drainage', ['Draining correctly', 'Not draining'], [1]],
    ['noise', 'Unusual noises', ['No', 'Yes'], [1]],
    ['leak', 'Water leakage', ['No', 'Yes'], [1]]] },
  visual: { title: 'Visual inspection', rows: [
    ['casing', 'Indoor casing', ['Good', 'Damaged'], [1]],
    ['louv', 'Louvres', ['Operating correctly', 'Not operating', 'Damaged'], [1, 2]],
    ['coilV', 'Indoor coil', ['Good', 'Corrosion', 'Damage'], [1, 2]],
    ['dpipe', 'Drain pipe', ['No visible leaks', 'Leaking', 'Deteriorating'], [1, 2]],
    ['ocoil', 'Outdoor coil', ['Clear', 'Dirty', 'Obstructed'], [1, 2]],
    ['ounit', 'Outdoor unit', ['Secure', 'Vibration', 'Loose mounting'], [1, 2]],
    ['insul', 'Refrigerant pipe insulation', ['Good', 'Deteriorated'], [1]],
    ['pipes', 'Visible pipework', ['No obvious damage', 'Damage seen'], [1]],
    ['cables', 'Electrical cables (visual only)', ['No visible damage', 'Damage seen'], [1]],
    ['oper', 'General operation', ['Normal', 'Abnormal'], [1]]] }
};
const OUTCOMES = {
  Satisfactory: { head: 'Operating normally', line: 'Unit cleaned and basic operational checks completed. No obvious issues identified during the inspection.' },
  Attention: { head: 'Maintenance recommended', line: 'Unit is operational, but an issue was identified that may need further investigation.' },
  Unsatisfactory: { head: 'Further investigation required', line: 'Unit has an operational fault, abnormal behaviour or visible issue that needs further assessment.' }
};
const SERIOUS = ['display', 'cooling', 'ifan', 'ofan', 'comp', 'leak', 'oper', 'pipes', 'cables'];
const ADVICE = {
  filtersB: 'Filters were heavily blocked. Clean them every 2–4 weeks when the unit is used a lot.',
  cond: 'Mould was present. A Deep clean every 6–12 months is recommended to keep it under control.',
  fan: 'Mould was present. A Deep clean every 6–12 months is recommended to keep it under control.',
  coilB: 'The coil was heavily soiled. A Standard or Deep clean every 12 months is recommended.',
  drainB: 'The condensate drain needs attention to prevent water leaks.', drainA: 'The condensate drain needs attention to prevent water leaks.', dpipe: 'The condensate drain needs attention to prevent water leaks.',
  remote: 'The remote isn\'t working. Try new batteries first; a replacement remote may be needed.',
  display: 'The unit showed a fault code. Diagnosis by a licensed refrigeration technician is recommended.',
  cooling: 'Cooling performance appears reduced. A refrigeration check by a licensed technician is recommended.',
  ifan: 'The indoor fan isn\'t running normally and should be looked at.',
  ofan: 'The outdoor unit isn\'t running normally. Further investigation is recommended.', comp: 'The outdoor unit isn\'t running normally. Further investigation is recommended.',
  noise: 'An unusual noise was noted. Keep an eye on it and book a check if it gets worse.',
  leak: 'Water leakage was noted. The drain and installation should be checked.',
  casing: 'Some casing or louvre parts are damaged or not working. Replacement parts may be needed.', louv: 'Some casing or louvre parts are damaged or not working. Replacement parts may be needed.',
  coilV: 'The indoor coil shows corrosion or damage. Keep an eye on cooling performance.',
  ocoil: 'The outdoor coil is dirty or blocked. Clearing around it and an outdoor coil clean (add-on) are recommended.',
  ounit: 'The outdoor unit\'s mounting should be checked and secured.',
  insul: 'The refrigerant pipe insulation has deteriorated and should be replaced to keep the unit efficient and stop condensation.',
  pipes: 'Damage was seen on the pipework or cabling. Inspection by a licensed technician is recommended.', cables: 'Damage was seen on the pipework or cabling. Inspection by a licensed technician is recommended.',
  oper: 'The unit isn\'t operating normally. Further investigation is recommended.'
};
function ensureChk(u) { if (!u.chk || typeof u.chk !== 'object') u.chk = {}; if (!u.chk.v) u.chk.v = {}; if (!Array.isArray(u.chk.work)) u.chk.work = []; return u.chk; }
const tierOf = (j, u) => u.tier === 'none' ? '' : u.tier ? u.tier : (/basic/i.test(j.service || '') ? 'Basic' : /standard/i.test(j.service || '') ? 'Standard' : /deep|major/i.test(j.service || '') ? 'Deep' : '');
const num = (x) => { const n = parseFloat(String(x ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const dT = (r, s) => { const a = num(r), b = num(s); return a === null || b === null ? null : Math.round((a - b) * 10) / 10; };
function flagged(u) {
  const v = (u.chk || {}).v || {}, out = [];
  for (const [g, grp] of Object.entries(CHECKS)) for (const [k, l, o, bad] of grp.rows) { const idx = o.indexOf(v[k]); if (idx >= 0 && bad.includes(idx)) out.push({ g, k, l, v: v[k] }); }
  return out;
}
function answered(u, g) { const v = (u.chk || {}).v || {}; return CHECKS[g].rows.filter((r) => v[r[0]]).length; }
function suggestOutcome(u) {
  const f = flagged(u), da = dT((u.chk || {}).v?.retA, (u.chk || {}).v?.supA);
  if (f.some((x) => SERIOUS.includes(x.k)) || (da !== null && da < 6)) return 'Unsatisfactory';
  if (f.length || (da !== null && da < 8)) return 'Attention';
  return 'Satisfactory';
}
function suggestRecs(j, u) {
  const out = [], v = (u.chk || {}).v || {}, da = dT(v.retA, v.supA);
  for (const f of flagged(u)) if (ADVICE[f.k] && !out.includes(ADVICE[f.k])) out.push(ADVICE[f.k]);
  if (da !== null && da < 8 && !out.includes(ADVICE.cooling)) out.push(`The air coming out was only ${da}°C cooler than the air going in. ` + ADVICE.cooling);
  if (tierOf(j, u) === 'Basic' && (v.coilB === 'Heavily soiled' || v.cond === 'Mould' || v.fan === 'Mould')) out.push('A Standard or Deep clean, with the unit taken apart, is recommended next time.');
  out.push(`Next clean recommended in ${u.nextMonths || 12} months.`);
  return out.join('\n');
}
function chkSummary(j, u) { // plain data for the customer page, PDF and log
  const c = ensureChk(JSON.parse(JSON.stringify(u))), v = c.v, tier = tierOf(j, u), wk = workFor(tier).concat(WORK.filter((w) => c.work.includes(w[0]) && !workFor(tier).includes(w)));
  return {
    tier, outcome: c.outcome || '',
    work: wk.filter((w) => c.work.includes(w[0])).map((w) => w[1]),
    temps: { set: v.setT || '', retB: v.retB || '', supB: v.supB || '', dB: dT(v.retB, v.supB), retA: v.retA || '', supA: v.supA || '', dA: dT(v.retA, v.supA) },
    checks: Object.entries(CHECKS).flatMap(([g, grp]) => grp.rows.filter((r) => v[r[0]]).map(([k, l, o, bad]) => ({ g: grp.title, l, v: v[k], flag: bad.includes(o.indexOf(v[k])) })))
  };
}
const hasChk = (s) => s.tier || s.outcome || s.work.length || s.checks.length || s.temps.dA !== null || s.temps.dB !== null;

/* edit-screen pieces */
const openSecs = new Set();
function chkRows(i, g, u) {
  const v = u.chk.v;
  return CHECKS[g].rows.map(([k, l, o, bad]) => `<div class="ckrow"><span class="ckl">${l}</span><div class="opts" role="group" aria-label="${esc(l)}">${o.map((x, n) => `<button type="button" class="opt${bad.includes(n) ? ' bad' : ''}" data-ck="${i}|${k}" data-val="${esc(x)}" aria-pressed="${v[k] === x}">${esc(x)}</button>`).join('')}</div></div>`).join('');
}
const tempIn = (i, k, label, val) => `<label class="f tin">${label}<input type="text" inputmode="decimal" data-p="units.${i}.chk.v.${k}" value="${esc(val || '')}" placeholder="°C"></label>`;
const dTtxt = (d) => d === null ? '–' : `${d}°C`;
function secOpen(id) { return openSecs.has(id) ? ' open' : ''; }
function checklistHTML(j, u, i) {
  ensureChk(u); const v = u.chk.v, tier = tierOf(j, u), wk = workFor(tier), done = u.chk.work.filter((k) => wk.some((w) => w[0] === k && w[2] !== '*')).length;
  const sec = (id, title, cnt, body) => `<details class="ck" data-sec="${i}-${id}"${secOpen(`${i}-${id}`)}><summary><span>${title}</span><span class="cnt" data-cnt="${i}-${id}">${cnt}</span></summary><div class="ckb">${body}</div></details>`;
  const oc = u.chk.outcome, sug = suggestOutcome(u);
  return `<div class="tiers" role="group" aria-label="Clean type">${TIERS.map((t) => `<button type="button" class="tier" data-tier="${i}|${t}" aria-pressed="${tier === t}"><b>${t}</b><span>$${TIER_INFO[t].price}</span></button>`).join('')}<button type="button" class="tier" data-tier="${i}|none" aria-pressed="${!tier}"><b>Check only</b><span>no clean</span></button></div>
  ${tier ? `<p class="note">${esc(TIER_INFO[tier].line)}</p>` : ''}
  ${sec('before', '1. Before cleaning', `${answered(u, 'before')}/${CHECKS.before.rows.length}`, `${chkRows(i, 'before', u)}
    <div class="g3">${tempIn(i, 'setT', 'Set temp', v.setT)}${tempIn(i, 'retB', 'Return air', v.retB)}${tempIn(i, 'supB', 'Supply air', v.supB)}</div>
    <p class="note">Difference before cleaning: <b data-dt="${i}-B">${dTtxt(dT(v.retB, v.supB))}</b>. Measure in cooling, fan on high, after 10–15 minutes.</p>
    <div class="row"><button type="button" class="btn ghost small" data-ckall="${i}|before">Set the rest to normal</button></div>`)}
  ${sec('work', `2. Work done${tier ? ' · ' + tier : ''}`, tier ? `${done}/${wk.filter((w) => w[2] !== '*').length}` : '', tier ? `${wk.map(([k, l, t]) => `<button type="button" class="wk" data-wk="${i}|${k}" aria-pressed="${u.chk.work.includes(k)}"><span class="box" aria-hidden="true"></span>${esc(l)}</button>`).join('')}
    <div class="row"><button type="button" class="btn ghost small" data-wkall="${i}">Tick everything in ${tier}</button></div><p class="note">Only tick what you actually did.</p>` : '<p class="note">Pick Basic, Standard or Deep above to see the work list.</p>')}
  ${sec('after', '3. After cleaning: performance', `${answered(u, 'after')}/${CHECKS.after.rows.length}`, `<div class="g3">${tempIn(i, 'retA', 'Return air', v.retA)}${tempIn(i, 'supA', 'Supply air', v.supA)}<div class="f tin"><span>Difference</span><b class="dtv" data-dt="${i}-A">${dTtxt(dT(v.retA, v.supA))}</b></div></div>
    <p class="note">Around 8–12°C is a good general sign, not a pass or fail. Humidity, room conditions, fan speed and inverter behaviour all affect it. Use the same spots as before.</p>
    ${chkRows(i, 'after', u)}<div class="row"><button type="button" class="btn ghost small" data-ckall="${i}|after">Set the rest to normal</button></div>`)}
  ${sec('visual', '4. Visual inspection', `${answered(u, 'visual')}/${CHECKS.visual.rows.length}`, `${chkRows(i, 'visual', u)}<div class="row"><button type="button" class="btn ghost small" data-ckall="${i}|visual">Set the rest to normal</button></div>`)}
  ${sec('result', '5. Result for the customer', oc ? esc(oc) : '', `<div class="outs" role="group" aria-label="Result">${Object.entries(OUTCOMES).map(([k, o]) => `<button type="button" class="out out-${k}" data-oc="${i}|${k}" aria-pressed="${oc === k}"><b>${k}</b><span>${o.head}</span></button>`).join('')}</div>
    <p class="note">Suggested from your checklist: <b>${sug}</b>${flagged(u).length ? ` (${flagged(u).length} item${flagged(u).length === 1 ? '' : 's'} flagged)` : ''}.</p>
    ${area('Comments for the customer', `units.${i}.notes`, u.notes, 'Drain pipe showing signs of deterioration. Cooling performance appears reduced.')}
    ${area('Recommendations for the customer', `units.${i}.recs`, u.recs || '', 'Clean filters every 2–4 weeks in summer.')}
    <div class="row"><button type="button" class="btn ghost small" data-sugg="${i}">Suggest from checklist</button></div>`)}`;
}
function refreshCounts(i) {
  const u = draft.units[i];
  for (const g of ['before', 'after', 'visual']) { const el = app.querySelector(`[data-cnt="${i}-${g}"]`); if (el) el.textContent = `${answered(u, g)}/${CHECKS[g].rows.length}`; }
  const tier = tierOf(draft, u), wk = workFor(tier), el = app.querySelector(`[data-cnt="${i}-work"]`); if (el && tier) el.textContent = `${u.chk.work.filter((k) => wk.some((w) => w[0] === k && w[2] !== '*')).length}/${wk.filter((w) => w[2] !== '*').length}`;
  const v = u.chk.v, b = app.querySelector(`[data-dt="${i}-B"]`), a = app.querySelector(`[data-dt="${i}-A"]`);
  if (b) b.textContent = dTtxt(dT(v.retB, v.supB)); if (a) a.textContent = dTtxt(dT(v.retA, v.supA));
}

/* read-only summary for the job, unit log and PDF */
function chkHTML(j, u) {
  const s = chkSummary(j, u); if (!hasChk(s)) return '';
  const f = s.checks.filter((c) => c.flag), t = s.temps;
  return `<div class="cksum">
    <div class="row" style="gap:8px">${s.tier ? `<span class="pill tierpill">${esc(s.tier)} clean</span>` : ''}${s.outcome ? `<span class="pill oc-${esc(s.outcome)}">${esc(s.outcome)}</span>` : ''}</div>
    ${kv([['Work done', s.work.length ? s.work.map((w) => '✓ ' + w).join('\n') : ''], ['Temps before', t.dB !== null ? `${t.retB}° in, ${t.supB}° out (difference ${t.dB}°C)` : ''], ['Temps after', t.dA !== null ? `${t.retA}° in, ${t.supA}° out (difference ${t.dA}°C)` : ''],
      ['Flagged', f.map((c) => `${c.l}: ${c.v}`).join('\n')], ['Checks done', s.checks.length ? `${s.checks.length} checks, ${f.length ? f.length + ' flagged' : 'all normal'}` : ''], ['Recommendations', u.recs]])}</div>`;
}

/* ───────── unit QR stickers: a public page per unit with its service history ───────── */
const PUBLIC_BASE = REDIRECT.replace(/[^/]*$/, '') + 'u/?id=';
const unitUrl = (id) => PUBLIC_BASE + encodeURIComponent(id);
const previewUrl = (id) => location.origin + location.pathname.replace(/[^/]*$/, '') + 'u/?id=' + encodeURIComponent(id) + '&from=app'; // shows a Back bar on the customer page; QR stickers never include it
const MONTHS = ['6', '12', '18', '24'];
function addMonths(ds, m) { const [y, mo, d] = String(ds || today()).split('-').map(Number); const t = new Date(y, mo - 1 + Number(m || 12), 1); const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); t.setDate(Math.min(d || 1, last)); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
const nextDue = (j, u) => addMonths(j.date, u.nextMonths || 12);
const unitLabel = (u, i) => [u.room, u.brand].filter(Boolean).join(' · ') || `Unit ${i + 1}`;
const loaded = {};
function loadScript(src) { return loaded[src] || (loaded[src] = new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; no(new Error('load')); }; document.head.appendChild(s); })); }

// Drive can hand out file IDs in advance, so a sticker can be made with no signal and its page published later.
const readPool = () => { try { return JSON.parse(store.get('zs.idpool') || '[]'); } catch (e) { return []; } };
async function topUpIds() {
  const pool = readPool(); if (pool.length >= 6 || !connected()) return;
  const r = await gd(`${API}/files/generateIds?count=12&space=drive&type=files`); if (!r.ok) return;
  store.set('zs.idpool', JSON.stringify(readPool().concat((await r.json()).ids || [])));
}
async function takeId() {
  if (!readPool().length && connected() && navigator.onLine) { try { await topUpIds(); } catch (e) {} }
  const pool = readPool(); const id = pool.shift(); store.set('zs.idpool', JSON.stringify(pool)); return id;
}
const unitPhotos = (j, i) => (j.photos || []).filter((p) => (p.tag === 'Before' || p.tag === 'After') && (!p.unit || String(p.unit) === String(i + 1)));
async function makePublic(id) {
  const r = await gd(`${API}/files/${id}/permissions?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
  if (!r.ok) throw new Error('Share failed ' + r.status);
}
async function recFolder() {
  let id = store.get('zs.recFolder'); if (id) return id;
  const root = await rootId();
  const f = await findFiles(`'${root}' in parents and appProperties has { key='zsrec' and value='1' } and trashed=false`);
  id = f.length ? f[0].id : await makeFolder('Unit QR pages', root, { zsrec: '1' });
  store.set('zs.recFolder', id); return id;
}
function buildRecord(recId, all) {
  const hist = [], now = today();
  for (const j of all) (j.units || []).forEach((u, i) => { if (u.recId === recId && (j.date || '') <= now) hist.push({ j, u, i }); });
  if (!hist.length) return null;
  hist.sort((a, b) => (b.j.date || '').localeCompare(a.j.date || '') || (b.j.updatedAt || 0) - (a.j.updatedAt || 0));
  const { j: lj, u: lu } = hist[0];
  return { v: 1, id: recId, updated: new Date().toISOString(),
    unit: { room: lu.room || '', brand: lu.brand || '', indoorModel: lu.indoorModel || '', indoorSerial: lu.indoorSerial || '', outdoorModel: lu.outdoorModel || '', outdoorSerial: lu.outdoorSerial || '' },
    nextDue: nextDue(lj, lu),
    count: hist.length, since: hist[hist.length - 1].j.date,
    services: hist.slice(0, 1).map(({ j, u, i }) => ({ date: j.date, service: j.service || '', workDone: j.workDone || '', found: [u.notes, j.issues].filter(Boolean).join('\n'), recommend: [u.recs, j.recommend].filter(Boolean).join('\n'), chk: chkSummary(j, u),
      photos: unitPhotos(j, i).filter((p) => p.fileId && p.shared).map((p) => ({ tag: p.tag, id: p.fileId })) })) };
}
async function publishUnit(recId) {
  const all = await allLocal();
  const latest = buildRecord(recId, all), lastDate = latest && latest.services[0] && latest.services[0].date;
  for (const j of all) {
    let changed = false;
    for (const [i, u] of (j.units || []).entries()) {
      if (u.recId !== recId || j.date !== lastDate) continue;
      for (const p of unitPhotos(j, i)) if (p.fileId && !p.shared) { await makePublic(p.fileId); p.shared = true; changed = true; }
    }
    if (changed) await saveLocal(j);
  }
  const rec = buildRecord(recId, all); if (!rec) return;
  const blob = new Blob([JSON.stringify(rec)], { type: 'application/json' });
  const hdr = { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': 'application/json' };
  let init = await gd(`${UP}/files/${recId}?uploadType=resumable&fields=id`, { method: 'PATCH', headers: hdr, body: '{}' });
  if (init.status === 404) {
    init = await gd(`${UP}/files?uploadType=resumable&fields=id`, { method: 'POST', headers: hdr,
      body: JSON.stringify({ id: recId, name: clean(`${rec.unit.room || 'Unit'} ${rec.unit.brand} ${recId.slice(-6)}`, 60) + '.json', parents: [await recFolder()], appProperties: { zsunit: '1' } }) });
  }
  if (!init.ok) throw new Error('Unit page start failed ' + init.status);
  const r = await fetch(init.headers.get('Location'), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: blob });
  if (!r.ok) throw new Error('Unit page failed ' + r.status);
  const pub = readSet('zs.recpub'); if (!pub.has(recId)) { await makePublic(recId); pub.add(recId); store.set('zs.recpub', JSON.stringify([...pub])); }
}
function readSet(k) { try { return new Set(JSON.parse(store.get(k) || '[]')); } catch (e) { return new Set(); } }

/* sticker image: black on white so it prints sharply on thermal label printers */
const FORMATS = {
  wide: { name: '50 × 30 mm', w: 50, h: 30, qr: 'left' },
  square: { name: '40 × 40 mm', w: 40, h: 40, qr: 'top' },
  tape: { name: '24 mm tape', w: 64, h: 24, qr: 'left' }
};
function drawLabel(fmtKey, url, label) {
  const f = FORMATS[fmtKey] || FORMATS.wide, PX = 16, W = f.w * PX, H = f.h * PX;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const q = window.qrcode(0, 'Q'); q.addData(url); q.make(); const n = q.getModuleCount();
  const box = f.qr === 'left' ? H : Math.round(H * 0.66), mod = Math.floor(box / (n + 6)), size = mod * n;
  const qx = f.qr === 'left' ? Math.round((box - size) / 2) : Math.round((W - size) / 2), qy = f.qr === 'left' ? Math.round((H - size) / 2) : mod * 3;
  g.fillStyle = '#000'; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect(qx + c * mod, qy + r * mod, mod, mod);
  const lines = [['ZAPSQUAD', 900, 1.25], ['Scan for service', 600, 0.8], ['history & next due', 600, 0.8], [label, 800, 0.85], [BIZ.phone, 800, 1]].filter((l) => l[0]);
  let tx, ty, tw, th;
  if (f.qr === 'left') { tx = box + PX * 0.5; tw = W - tx - PX * 1.5; ty = PX * 2; th = H - PX * 4; }
  else { tx = PX * 2; tw = W - PX * 4; ty = qy + size + mod * 2; th = H - ty - PX * 1.5; lines.splice(1, 2, ['Scan for service history', 600, 0.8]); }
  const total = lines.reduce((s, l) => s + l[2], 0) * 1.22;
  g.textBaseline = 'top'; g.textAlign = f.qr === 'left' ? 'left' : 'center';
  let y = ty, base = th / total;
  for (const [t, wt, rel] of lines) {
    let fs = base * rel; g.font = `${wt} ${fs}px -apple-system, "Helvetica Neue", Arial, sans-serif`;
    let txt = t; while (g.measureText(txt).width > tw && fs > 10) { fs -= 1; g.font = `${wt} ${fs}px -apple-system, "Helvetica Neue", Arial, sans-serif`; }
    while (g.measureText(txt).width > tw && txt.length > 3) txt = txt.slice(0, -2) + '…';
    g.fillText(txt, f.qr === 'left' ? tx : W / 2, y); y += base * rel * 1.22;
  }
  return cv;
}
async function showSticker(id, label) {
  try { await loadScript('lib/qrcode.js'); } catch (e) { alertBox('The QR maker needs signal the first time. Try again with signal.'); return; }
  let fmt = store.get('zs.labelFmt') || 'wide';
  const url = unitUrl(id), ov = document.createElement('div'); ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'QR sticker');
  const paint = () => {
    const cv = drawLabel(fmt, url, label);
    ov.innerHTML = `<div class="sheet"><div class="row between"><h2>QR sticker</h2><button class="btn ghost small" type="button" data-x>Close</button></div>
      <p class="note">For <b>${esc(label)}</b>. Print it, stick it on the side of the indoor unit, and the customer can scan it any time.</p>
      <div class="chips" role="group" aria-label="Label size">${Object.entries(FORMATS).map(([k, v]) => `<button type="button" class="chip" data-fmt="${k}" aria-pressed="${k === fmt}">${v.name}</button>`).join('')}</div>
      <div class="lbl-prev"><img alt="QR sticker preview" src="${cv.toDataURL('image/png')}"></div>
      <div class="row"><button class="btn" type="button" data-share>Print or share</button><button class="btn ghost" type="button" data-save>Save image</button><a class="btn ghost" href="${esc(previewUrl(id))}" data-cust>Open customer page</a></div>
      <p class="note">Tap <b>Print or share</b> and choose your label printer's app. Or tap <b>Save image</b>, choose <b>Save Image</b> to put it in Photos, and print it from there in the printer app. You can also press and hold the sticker above to save it. The page goes live once the job is saved and uploaded.</p>
      <p class="status" id="stStatus" role="status" aria-live="polite"></p></div>`;
    const share = (forSave) => cv.toBlob(async (b) => {
      const name = `ZapSquad QR ${clean(label, 30)}.png`, file = new File([b], name, { type: 'image/png' }), s = ov.querySelector('#stStatus');
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); if (forSave) { s.textContent = 'If you picked Save Image, it\'s in your Photos.'; s.className = 'status ok'; } return; }
        if (forSave && !navigator.standalone) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); return; }
        throw Object.assign(new Error(), { name: 'NoShare' });
      } catch (e) { if (e.name !== 'AbortError') { s.textContent = 'Press and hold the sticker above, then tap Save to Photos.'; s.className = 'status err'; } }
    }, 'image/png');
    ov.querySelector('[data-share]').onclick = () => share(false);
    ov.querySelector('[data-save]').onclick = () => share(true);
  };
  ov.addEventListener('click', (e) => { const t = e.target.closest('button'); if (!t && e.target !== ov) return; if (e.target === ov || (t && t.hasAttribute('data-x'))) { ov.remove(); return; } if (t && t.dataset.fmt) { fmt = t.dataset.fmt; store.set('zs.labelFmt', fmt); paint(); } });
  paint(); document.body.appendChild(ov);
}
function alertBox(msg) { const ov = document.createElement('div'); ov.className = 'overlay'; ov.innerHTML = `<div class="sheet"><p>${esc(msg)}</p><div class="row"><button class="btn" type="button">OK</button></div></div>`; ov.onclick = (e) => { if (e.target === ov || e.target.closest('button')) ov.remove(); }; document.body.appendChild(ov); }

/* scan an existing sticker to bring a unit's details into this job */
function idFromText(t) { const m = /[?&]id=([\w-]{10,})/.exec(String(t || '')); return m ? decodeURIComponent(m[1]) : ''; }
async function scanSticker(onId) {
  try { await loadScript('lib/jsQR.js'); } catch (e) { alertBox('The scanner needs signal the first time. Try again with signal.'); return; }
  const ov = document.createElement('div'); ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'Scan QR sticker');
  ov.innerHTML = `<div class="sheet"><div class="row between"><h2>Scan sticker</h2><button class="btn ghost small" type="button" data-x>Cancel</button></div>
    <div class="scanbox"><video playsinline muted></video><span class="aim"></span></div>
    <p class="note" id="scNote">Point the camera at the ZapSquad sticker on the unit.</p>
    <label class="btn ghost">Use a photo instead<input type="file" accept="image/*" hidden></label></div>`;
  document.body.appendChild(ov);
  const video = ov.querySelector('video'), note = ov.querySelector('#scNote'), cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
  let stream = null, done = false;
  const stop = () => { done = true; if (stream) stream.getTracks().forEach((t) => t.stop()); ov.remove(); };
  const tryImage = (src, w, h) => { const s = Math.min(1, 900 / Math.max(w, h)); cv.width = Math.round(w * s); cv.height = Math.round(h * s); g.drawImage(src, 0, 0, cv.width, cv.height); const d = g.getImageData(0, 0, cv.width, cv.height); const r = window.jsQR(d.data, d.width, d.height); return r && r.data; };
  const found = (text) => { const id = idFromText(text); if (!id) { note.textContent = "That QR code isn't a ZapSquad unit sticker."; note.className = 'status err'; return false; } stop(); onId(id); return true; };
  ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('[data-x]')) stop(); });
  ov.querySelector('input[type=file]').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const bm = await createImageBitmap(f); const t = tryImage(bm, bm.width, bm.height); if (!t || !found(t)) { if (!t) { note.textContent = "Couldn't find a QR code in that photo. Get closer and try again."; note.className = 'status err'; } } } catch (err) { note.textContent = "Couldn't read that photo."; note.className = 'status err'; }
  });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (done) { stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = stream; await video.play();
    const tick = () => { if (done) return; if (video.videoWidth) { const t = tryImage(video, video.videoWidth, video.videoHeight); if (t && found(t)) return; } requestAnimationFrame(tick); };
    tick();
  } catch (e) { note.textContent = 'The camera isn\'t available. Allow camera access in Settings, or use a photo instead.'; note.className = 'status err'; }
}
async function linkUnit(i, id) {
  const u = draft.units[i]; let src = null;
  if (draft.units.some((x, k) => k !== i && x.recId === id)) { alertBox('That sticker is already linked to another unit in this job.'); return; }
  for (const j of jobs) for (const x of j.units || []) if (x.recId === id && (!src || (j.date || '') > src.date)) src = { date: j.date || '', u: x };
  if (src) Object.assign(u, { room: src.u.room || u.room, brand: src.u.brand || u.brand, indoorModel: src.u.indoorModel || u.indoorModel, indoorSerial: src.u.indoorSerial || u.indoorSerial, outdoorModel: src.u.outdoorModel || u.outdoorModel, outdoorSerial: src.u.outdoorSerial || u.outdoorSerial, nextMonths: src.u.nextMonths || u.nextMonths });
  else if (CFG.apiKey && navigator.onLine) {
    try { const r = await fetch(`${API}/files/${encodeURIComponent(id)}?alt=media&key=${encodeURIComponent(CFG.apiKey)}`); if (r.ok) { const rec = await r.json(); for (const k of ['room', 'brand', 'indoorModel', 'indoorSerial', 'outdoorModel', 'outdoorSerial']) if (rec.unit && rec.unit[k]) u[k] = rec.unit[k]; } } catch (e) {}
  }
  u.recId = id; view.linked = i; markDirty(); renderEdit();
}

/* ───────── units: every stickered unit and its service log ───────── */
let tab = 'jobs', unitFilter = 'All', uquery = '';
function unitIndex() {
  const m = new Map(), now = today();
  for (const j of jobs) (j.units || []).forEach((u, i) => { if (!u.recId) return; if (!m.has(u.recId)) m.set(u.recId, { id: u.recId, entries: [] }); m.get(u.recId).entries.push({ j, u, i }); });
  for (const e of m.values()) {
    e.entries.sort((a, b) => (b.j.date || '').localeCompare(a.j.date || '') || (b.j.updatedAt || 0) - (a.j.updatedAt || 0));
    e.last = e.entries.find((x) => (x.j.date || '') <= now) || e.entries[e.entries.length - 1];
    e.due = nextDue(e.last.j, e.last.u); e.label = unitLabel(e.last.u, e.last.i); e.cust = e.last.j.customer || {};
    e.done = e.entries.filter((x) => (x.j.date || '') <= now).length;
  }
  return [...m.values()];
}
function dueState(ds) { const [y, m, d] = String(ds).split('-').map(Number); const t = new Date(y, m - 1, d), n = new Date(); n.setHours(0, 0, 0, 0); const days = Math.round((t - n) / 864e5); return days < 0 ? ['over', 'Overdue'] : days <= 45 ? ['soon', 'Due soon'] : ['ok', 'Not due yet']; }
function unitsBody() {
  const all = unitIndex(), q = uquery.trim().toLowerCase();
  const list = all.filter((e) => (unitFilter === 'All' || (unitFilter === 'Due soon' && dueState(e.due)[0] === 'soon') || (unitFilter === 'Overdue' && dueState(e.due)[0] === 'over'))
    && (!q || [e.label, e.cust.name, e.cust.suburb, e.cust.address, e.cust.phone, e.last.u.indoorModel, e.last.u.indoorSerial, e.last.u.outdoorModel, e.last.u.outdoorSerial].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => a.due.localeCompare(b.due));
  let h = `<div class="row between"><h1 style="font-size:26px">Units</h1><button class="btn sun" type="button" data-act="scanunit">Scan a unit</button></div>
  <input class="search" id="uq" type="search" placeholder="Search customer, suburb, room or model" value="${esc(uquery)}" aria-label="Search units">
  <div class="chips" role="group" aria-label="Filter by due date">${['All', 'Due soon', 'Overdue'].map((s) => `<button type="button" class="chip" data-ufilter="${s}" aria-pressed="${unitFilter === s}">${s}</button>`).join('')}</div>`;
  if (!all.length) h += `<div class="card empty"><h2>No units with stickers yet</h2><p class="note">When you tap Make QR sticker on a unit, it shows up here with its full service log and next service date.</p></div>`;
  else if (!list.length) h += `<div class="card"><p class="note">No units match.</p></div>`;
  else h += list.map((e) => { const [c, t] = dueState(e.due); return `<button type="button" class="job" data-unit="${esc(e.id)}"><span class="n">${esc(e.label)}</span><span class="pill due-${c}">${t}</span>
    <span class="m">${esc(e.cust.name || 'Unnamed customer')}${e.cust.suburb ? ' · ' + esc(e.cust.suburb) : ''}</span>
    <span class="m">Last service ${esc(fmtDate(e.last.j.date))} · ${e.done} service${e.done === 1 ? '' : 's'} · Next due ${esc(fmtDate(e.due))}</span></button>`; }).join('');
  return h;
}
function renderUnit() {
  const e = unitIndex().find((x) => x.id === view.id); if (!e) { tab = 'units'; go({ name: 'list' }); return; }
  setBar(true, 'Units'); const u = e.last.u, c = e.cust, [dc, dt] = dueState(e.due);
  const log = e.entries.map(({ j, u: x, i }) => { const ps = unitPhotos(j, i); return `<div class="logent"><div class="row between" style="align-items:flex-start"><div><b class="ld">${esc(fmtDate(j.date))}</b><div class="note">${esc(j.service || '')}</div></div><span class="pill st-${esc(j.status)}">${esc(j.status)}</span></div>
    ${chkHTML(j, x)}${kv([['What I did', j.workDone], ['Comments', [x.notes, j.issues].filter(Boolean).join('\n')], ['Recommended', j.recommend], ['My notes', x.privNotes]]) || (chkHTML(j, x) ? '' : '<p class="note">No notes for this service.</p>')}
    ${ps.length ? `<div class="ph-grid">${ps.map((p) => `<figure class="ph"><img data-pid="${esc(p.pid)}" alt="${esc(p.tag)} photo"><span class="t ${esc(p.tag)}">${esc(p.tag)}</span></figure>`).join('')}</div>` : ''}
    <div class="row"><button class="btn ghost small" type="button" data-open="${esc(j.id)}">Open job</button></div></div>`; }).join('');
  app.innerHTML = `
  <div class="card"><h1 style="font-size:24px;overflow-wrap:anywhere">${esc(e.label)}</h1>
    <div class="duebox due-${dc}"><span>Next service due · ${dt}</span><b>${esc(fmtDate(e.due))}</b></div>
    ${kv([['Customer', c.name], ['Address', [c.address, c.suburb].filter(Boolean).join(', ')], ['Phone', c.phone], ['Brand', u.brand], ['Indoor model', u.indoorModel], ['Indoor serial', u.indoorSerial], ['Outdoor model', u.outdoorModel], ['Outdoor serial', u.outdoorSerial]])}
    <div class="row"><button class="btn" type="button" data-act="logsvc">+ Log a service</button><button class="btn ghost small" type="button" data-ustick>Print sticker</button><a class="btn ghost small" href="${esc(previewUrl(e.id))}" data-cust>Customer page</a></div>
    <p class="note">The customer page shows the last service only. This log, your private notes and the customer's details stay with you.</p></div>
  <div class="card"><h2>Service log (${e.entries.length})</h2>${log}</div>`;
  for (const { j } of e.entries) fillPhotos(j);
}
function logService(id) {
  const e = unitIndex().find((x) => x.id === id); if (!e) return;
  const L = e.last; draft = blankJob(); draft.status = 'Done'; draft.service = L.j.service || draft.service;
  for (const { j } of [L, ...e.entries]) for (const [k, v] of Object.entries(j.customer || {})) if (v && !draft.customer[k]) draft.customer[k] = v;
  const u = draft.units[0]; for (const k of ['room', 'brand', 'indoorModel', 'indoorSerial', 'outdoorModel', 'outdoorSerial', 'nextMonths']) if (L.u[k]) u[k] = L.u[k];
  u.recId = id; dirty = true; view = { name: 'edit', linked: 0 }; saveDraftNow(); renderEdit(); scrollTo(0, 0);
}
function scannedFromList(id) {
  if (unitIndex().some((e) => e.id === id)) { go({ name: 'unit', id }); return; }
  draft = blankJob(); draft.status = 'Done'; dirty = true; view = { name: 'edit' }; linkUnit(0, id);
}

/* ───────── sync ───────── */
let syncing = false, flash = '';
function folderName(j) { const c = j.customer || {}; return clean(`${j.date} ${c.suburb || ''} ${c.name || 'job'}`, 60) + ' ' + j.id.slice(0, 4); }
function publicJob(j) { const o = JSON.parse(JSON.stringify(j)); delete o.synced; return o; }
async function syncJob(j) {
  if (!j.folderId) { j.folder = folderName(j); j.folderId = await makeFolder(j.folder, await rootId(), { zsjob: j.id }); await saveLocal(j); }
  if (!j.photosId) { j.photosId = await makeFolder('Photos', j.folderId); await saveLocal(j); }
  for (const p of j.photos) {
    if (p.uploaded) continue;
    const b = await getBlob(p.pid); if (!b) continue;
    p.fileId = await putFile({ name: p.name, parent: j.photosId, blob: b, mime: 'image/jpeg' });
    p.uploaded = true; await saveLocal(j);
  }
  j.jsonId = await putFile({ name: 'job.json', parent: j.folderId, mime: 'application/json', fileId: j.jsonId, props: { zsjson: '1' },
    blob: new Blob([JSON.stringify(publicJob(j), null, 1)], { type: 'application/json' }) });
  await saveLocal(j);
  for (const u of j.units || []) if (u.recId) await publishUnit(u.recId);
  j = (await allLocal()).find((x) => x.id === j.id) || j; j.synced = true; await saveLocal(j);
}
async function syncAll() {
  if (syncing || !connected() || !navigator.onLine) { updateSync(); return; }
  syncing = true; updateSync();
  try { for (const j of (await allLocal()).filter((x) => !x.synced)) await syncJob(j); await topUpIds(); if (/^(Connect Google Drive again|Upload paused)/.test(flash)) flash = ''; }
  catch (e) { flash = e.code === 'signin' ? 'Connect Google Drive again to keep uploading.' : 'Upload paused. It will try again shortly.'; }
  syncing = false; await refresh(); updateSync();
}
async function pullFromDrive(statusEl) {
  const set = (t, c = 'status') => { const el = $('#setStatus') || statusEl; if (el) { el.textContent = t; el.className = c; } };
  try {
    set('Checking Google Drive…');
    const root = await rootId();
    const folders = await findFiles(`'${root}' in parents and mimeType='${FOLDER}' and trashed=false`);
    const local = await allLocal(); let added = 0, updated = 0;
    for (const f of folders) {
      const js = await findFiles(`'${f.id}' in parents and name='job.json' and trashed=false`); if (!js.length) continue;
      let remote; try { remote = JSON.parse(await (await getFile(js[0].id)).text()); } catch (e) { continue; }
      if (!remote || !remote.id) continue;
      const mine = local.find((x) => x.id === remote.id);
      if (mine && (!mine.synced || (mine.updatedAt || 0) >= (remote.updatedAt || 0))) continue;
      Object.assign(remote, { folder: f.name, folderId: f.id, jsonId: js[0].id, synced: true });
      remote.photos = (remote.photos || []).map((p) => Object.assign(p, { uploaded: true }));
      await saveLocal(remote); mine ? updated++ : added++;
    }
    await refresh();
    set(`Done: ${added} new job${added === 1 ? '' : 's'}, ${updated} updated.`, 'status ok');
  } catch (e) { set(e.code === 'signin' ? 'Connect Google Drive first.' : "Couldn't reach Google Drive. Check your connection.", 'status err'); }
}
function updateSync() {
  const waiting = jobs.filter((j) => !j.synced).length, w = `${waiting} job${waiting === 1 ? '' : 's'}`;
  let t, warn = false;
  if (!clientId()) { t = 'Google Drive not set up yet'; warn = true; }
  else if (!everConnected()) { t = 'Connect Google Drive to back up'; warn = true; }
  else if (!navigator.onLine) { t = waiting ? `Offline: ${w} will upload later` : 'Offline · all jobs on Google Drive'; warn = !!waiting; }
  else if (syncing) t = 'Uploading to Google Drive…';
  else if (waiting) { t = connected() ? `${w} waiting to upload` : `${w} waiting · tap Connect`; warn = true; }
  else t = 'All jobs saved to Google Drive';
  syncState.textContent = t; syncState.className = 'sub' + (warn ? ' warn' : '');
}

/* ───────── photos ───────── */
const urlCache = new Map();
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('bad image')); i.src = url; });
    const s = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
async function photoBlob(j, p) {
  let b = await getBlob(p.pid);
  if (!b && p.uploaded && p.fileId && connected() && navigator.onLine) { b = await getFile(p.fileId); await putBlob(p.pid, b); }
  return b;
}
async function fillPhotos(j) {
  for (const el of app.querySelectorAll('img[data-pid]')) {
    const p = j.photos.find((x) => x.pid === el.dataset.pid); if (!p) continue;
    if (urlCache.has(p.pid)) { el.src = urlCache.get(p.pid); continue; }
    try { const b = await photoBlob(j, p); if (b) { const u = URL.createObjectURL(b); urlCache.set(p.pid, u); el.src = u; } else el.alt = 'Photo is in Google Drive'; } catch (e) { el.alt = 'Photo is in Google Drive'; }
  }
}
async function addPhotos(input) {
  const files = [...input.files]; input.value = ''; if (!files.length) return;
  const tag = input.dataset.tag, unit = view.phUnit || '', st = () => $('#phStatus');
  busy++; renderEdit(); let n = 0;
  for (const f of files) {
    const s = st(); if (s) { s.textContent = `Adding photo ${n + 1} of ${files.length}…`; s.className = 'status'; }
    try {
      const b = await shrink(f); const pid = uid(); await putBlob(pid, b);
      const count = draft.photos.filter((p) => p.tag === tag).length + 1;
      draft.photos.push({ pid, tag, unit, name: `${tag}${unit ? ' unit ' + unit : ''} ${count} ${pid.slice(0, 4)}.jpg`, takenAt: f.lastModified || Date.now(), uploaded: false });
      n++; dirty = true; saveDraftNow();
    } catch (e) {}
  }
  busy--; renderEdit();
  const s = st(); if (s) { s.textContent = `${n} photo${n === 1 ? '' : 's'} added. Tap Save job when you're done.`; s.className = 'status ok'; }
}

/* ───────── drafts: kept on the phone as you type, so closing the app loses nothing ───────── */
const DKEY = 'zs.drafts';
const readDrafts = () => { try { return JSON.parse(store.get(DKEY) || '{}') || {}; } catch (e) { return {}; } };
const writeDrafts = (d) => store.set(DKEY, JSON.stringify(d));
let draftTimer = 0, toast = '', confirmDraftDel = '';
function saveDraftNow() {
  clearTimeout(draftTimer); if (view.name !== 'edit' || !draft || !dirty) return;
  const d = readDrafts(); d[draft.id] = { job: draft, editId: view.id || null, savedAt: Date.now() };
  writeDrafts(d); store.set('zs.openDraft', draft.id);
  const s = $('#saveStatus'); if (s) s.textContent = 'Draft kept on this phone';
}
function saveDraftSoon() { clearTimeout(draftTimer); draftTimer = setTimeout(saveDraftNow, 400); }
function dropDraft(id, photosToo) {
  const d = readDrafts(), x = d[id]; if (store.get('zs.openDraft') === id) store.del('zs.openDraft'); if (!x) return;
  delete d[id]; writeDrafts(d);
  if (photosToo) { const keep = new Set(((jobs.find((j) => j.id === id) || {}).photos || []).map((p) => p.pid)); for (const p of x.job.photos || []) if (!keep.has(p.pid)) delBlob(p.pid).catch(() => {}); }
}
function openDraft(id, restored) {
  const x = readDrafts()[id]; if (!x) return false;
  draft = x.job; dirty = true; view = { name: 'edit', restored: !!restored }; if (x.editId) view.id = x.editId;
  store.set('zs.openDraft', id); renderEdit(); scrollTo(0, 0); return true;
}
const whenSaved = (t) => new Date(t).toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveDraftNow(); });
window.addEventListener('pagehide', saveDraftNow);
document.addEventListener('click', (e) => { if (e.target.closest('a[data-cust]')) { saveDraftNow(); if (view.name !== 'edit') store.set('zs.returnTo', JSON.stringify({ name: view.name, id: view.id })); } }, true); window.addEventListener('blur', saveDraftNow);

/* ───────── views ───────── */
let jobs = [], view = { name: 'list' }, draft = null, dirty = false, busy = 0, filter = 'All', query = '';
async function refresh() { jobs = await allLocal(); if (view.name !== 'edit') render(); updateSync(); }
function go(v) { view = v; if (v.name !== 'edit') { draft = null; dirty = false; openSecs.clear(); clearTimeout(draftTimer); store.del('zs.openDraft'); } render(); scrollTo(0, 0); }
backBtn.addEventListener('click', () => {
  if (view.name === 'edit' && dirty && !view.leave) { view.leave = true; renderEdit(); scrollTo(0, 0); return; }
  if (view.name === 'edit' && view.id) go({ name: 'detail', id: view.id }); else go({ name: 'list' });
});
settingsBtn.addEventListener('click', () => go({ name: 'settings' }));
function setBar(back, label = 'Back') { backBtn.hidden = !back; backBtn.textContent = label; settingsBtn.hidden = view.name === 'settings' || view.name === 'edit'; }
const title = (j) => j.customer?.name || 'Unnamed customer';
const pc = (j, t) => (j.photos || []).filter((p) => !t || p.tag === t).length;

function renderList() {
  setBar(false);
  const q = query.trim().toLowerCase();
  const list = jobs.filter((j) => (filter === 'All' || j.status === filter) && (!q || [j.customer?.name, j.customer?.suburb, j.customer?.address, j.customer?.phone,
    ...(j.units || []).flatMap((u) => [u.brand, u.indoorModel, u.indoorSerial, u.outdoorModel, u.outdoorSerial])].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.updatedAt - a.updatedAt);
  let h = '';
  if (flash) h += `<div class="banner"><b>${esc(flash)}</b></div>`;
  if (toast) { h += `<p class="status ok" role="status">${esc(toast)}</p>`; toast = ''; }
  const waitingN = jobs.filter((j) => !j.synced).length;
  if (!clientId() || !everConnected() || (waitingN && !connected() && navigator.onLine)) h += `<div class="banner"><b>${!clientId() ? 'Set up Google Drive to back up your jobs.' : !everConnected() ? 'Connect Google Drive so your jobs are backed up.' : `${waitingN} job${waitingN === 1 ? ' is' : 's are'} waiting to upload.`}</b><span class="note">Jobs are saved on this phone until then.</span><div class="row"><button class="btn sun" type="button" data-act="${clientId() ? 'signin' : 'settings'}">${clientId() ? 'Connect Google Drive' : 'Set up Google Drive'}</button></div></div>`;
  h += `<div class="seg" role="group" aria-label="Show"><button type="button" data-tab="jobs" aria-pressed="${tab === 'jobs'}">Jobs</button><button type="button" data-tab="units" aria-pressed="${tab === 'units'}">Units &amp; due dates</button></div>`;
  if (tab === 'units') {
    app.innerHTML = h + unitsBody(); setBar(false);
    const ui = $('#uq'); ui.addEventListener('input', () => { uquery = ui.value; const pos = ui.selectionStart; renderList(); const n = $('#uq'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} });
    return;
  }
  h += `<div class="row between"><h1 style="font-size:26px">Jobs</h1><button class="btn sun" type="button" data-act="new">+ New job</button></div>
  <input class="search" id="q" type="search" placeholder="Search name, suburb, model or serial" value="${esc(query)}" aria-label="Search jobs">
  <div class="chips" role="group" aria-label="Filter by status">${['All', ...STATUSES].map((s) => `<button type="button" class="chip" data-filter="${s}" aria-pressed="${filter === s}">${s}</button>`).join('')}</div>`;
  const dr = Object.entries(readDrafts()).sort((a, b) => b[1].savedAt - a[1].savedAt);
  if (dr.length) h += `<div class="card drafts"><h2 style="font-size:18px">Drafts (${dr.length})</h2><p class="note">Not saved as jobs yet. Tap Continue to finish one.</p>${dr.map(([id, x]) => `<div class="draft"><div class="dt"><b>${esc(title(x.job))}${x.editId ? ' · changes' : ''}</b><span class="note">${x.job.customer?.suburb ? esc(x.job.customer.suburb) + ' · ' : ''}${pc(x.job)} photo${pc(x.job) === 1 ? '' : 's'} · ${esc(whenSaved(x.savedAt))}</span></div>${confirmDraftDel === id
    ? `<div class="row"><button class="btn danger" type="button" data-deldraftyes="${esc(id)}">Delete draft</button><button class="btn ghost" type="button" data-deldraftno="1">Keep</button></div>`
    : `<div class="row"><button class="btn" type="button" data-draft="${esc(id)}">Continue</button><button class="btn ghost" type="button" data-deldraft="${esc(id)}">Delete</button></div>`}</div>`).join('')}</div>`;
  if (!jobs.length) h += `<div class="card empty"><h2>No jobs yet</h2><p class="note">After each job, tap New job to record the customer, unit models and serials, and before and after photos.</p><button class="btn" type="button" data-act="new">+ New job</button></div>`;
  else if (!list.length) h += `<div class="card"><p class="note">No jobs match that search.</p></div>`;
  else h += list.map((j) => `<button type="button" class="job" data-open="${esc(j.id)}"><span class="n">${esc(title(j))}</span><span class="pill st-${esc(j.status)}">${esc(j.status)}</span>
    <span class="m">${esc(fmtDate(j.date))}${j.customer?.suburb ? ' · ' + esc(j.customer.suburb) : ''} · ${(j.units || []).length} unit${(j.units || []).length === 1 ? '' : 's'} · ${pc(j)} photo${pc(j) === 1 ? '' : 's'}</span>
    <span class="m">${esc(j.service || '')} · <span class="cloud ${j.synced ? 'ok' : 'wait'}">${j.synced ? 'On Google Drive' : 'Waiting to upload'}</span></span></button>`).join('');
  app.innerHTML = h;
  const qi = $('#q'); qi.addEventListener('input', () => { query = qi.value; const pos = qi.selectionStart; renderList(); const n = $('#q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} });
}

function kv(rows) { const r = rows.filter((x) => x[1]); return r.length ? `<dl class="kv">${r.map((x) => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl>` : ''; }
function renderDetail() {
  const j = jobs.find((x) => x.id === view.id); if (!j) { go({ name: 'list' }); return; }
  setBar(true, 'Jobs'); const c = j.customer || {};
  const units = (j.units || []).map((u, i) => `<div class="unit"><h3 style="font-size:16px">Unit ${i + 1}${u.room ? ' · ' + esc(u.room) : ''}</h3>${kv([['Brand', u.brand], ['Indoor model', u.indoorModel], ['Indoor serial', u.indoorSerial], ['Outdoor model', u.outdoorModel], ['Outdoor serial', u.outdoorSerial], ['Comments', u.notes], ['My notes (private)', u.privNotes], ['Next service due', fmtDate(nextDue(j, u))]]) || '<p class="note">No details.</p>'}${chkHTML(j, u)}
    <div class="qrrow">${u.recId ? `<span class="qrok">QR sticker ✓</span><button class="btn ghost small" type="button" data-sticker="${i}">Print sticker</button><a class="btn ghost small" href="${esc(previewUrl(u.recId))}" data-cust>Customer page</a>` : `<button class="btn ghost small" type="button" data-mkqr="${i}">Make QR sticker</button>`}</div></div>`).join('');
  const ph = (t) => { const ps = (j.photos || []).filter((p) => p.tag === t); return ps.length ? `<h3 style="font-size:16px">${t} (${ps.length})</h3><div class="ph-grid">${ps.map((p) => `<figure class="ph"><img data-pid="${esc(p.pid)}" alt="${esc(t)} photo">${p.unit ? `<span class="u">Unit ${esc(p.unit)}</span>` : ''}${p.uploaded ? '' : '<span class="c">Not uploaded</span>'}</figure>`).join('')}</div>` : ''; };
  const photos = ph('Before') + ph('After') + ph('Other');
  app.innerHTML = `
  <div class="card"><div class="row between" style="align-items:flex-start"><h1 style="font-size:24px;overflow-wrap:anywhere">${esc(title(j))}</h1><span class="pill st-${esc(j.status)}">${esc(j.status)}</span></div>
    ${kv([['Date', fmtDate(j.date)], ['Service', j.service], ['Address', [c.address, c.suburb].filter(Boolean).join(', ')], ['Phone', c.phone], ['Email', c.email], ['Price', j.price ? '$' + String(j.price).replace(/^\$/, '') : ''], ['Payment', [j.paid, j.payMethod].filter(Boolean).join(' · ')], ['Google Drive', j.synced ? `ZapSquad Jobs › ${j.folder}` : 'Waiting to upload']])}
    <div class="row"><button class="btn" type="button" data-act="edit">Edit job</button></div></div>
  <div class="card"><h2>Units (${(j.units || []).length})</h2>${units || '<p class="note">No units added.</p>'}</div>
  <div class="card"><h2>Photos (${pc(j)})</h2>${photos || '<p class="note">No photos yet. Tap Edit job to add before and after photos.</p>'}</div>
  ${(j.workDone || j.issues || j.recommend) ? `<div class="card"><h2>Notes</h2>${kv([['Work done', j.workDone], ['Issues found', j.issues], ['Recommended', j.recommend]])}</div>` : ''}
  <div class="card"><h2>Report</h2>
    <p class="note">Makes a PDF with every detail and photo, saves it in this job's Google Drive folder, then opens the share sheet so you can email it or save it to Files.</p>
    <div class="row"><button class="btn" type="button" data-act="pdf">Make PDF report</button><button class="btn ghost" type="button" data-act="link" ${j.synced && j.reportSaved ? '' : 'hidden'}>Copy Drive link</button><button class="btn ghost" type="button" data-act="copy">Copy summary</button></div>
    <p class="status" id="outStatus" role="status" aria-live="polite"></p>
    <textarea id="sumBox" class="search" style="min-height:140px" readonly hidden aria-label="Job summary"></textarea></div>
  <div class="card">${view.confirmDel ? `<div class="confirm"><b>Delete this job?</b><span class="note" style="color:var(--bad)">It's removed from this phone${j.folderId ? ', and its Google Drive folder goes to the Drive bin' : ''}.</span><div class="row"><button class="btn danger" type="button" data-act="delyes">Delete job</button><button class="btn ghost" type="button" data-act="delno">Keep it</button></div></div>` : `<div class="row"><button class="btn danger small" type="button" data-act="del">Delete job</button></div>`}</div>`;
  fillPhotos(j);
}

const field = (label, path, val, type = 'text', extra = '') => `<label class="f">${label}<input type="${type}" data-p="${path}" value="${esc(val)}" ${extra}></label>`;
const sel = (label, path, val, opts) => `<label class="f">${label}<select data-p="${path}">${(val && !opts.includes(val) ? [val, ...opts] : opts).map((o) => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
const area = (label, path, val, ph = '') => `<label class="f">${label}<textarea data-p="${path}" placeholder="${esc(ph)}">${esc(val)}</textarea></label>`;
function renderEdit() {
  const j = draft, c = j.customer; setBar(true, 'Cancel');
  const units = j.units.map((u, i) => `<div class="unit"><div class="row between"><h3 style="font-size:16px">Unit ${i + 1}</h3>${j.units.length > 1 ? `<button class="btn danger small" type="button" data-rmunit="${i}">Remove</button>` : ''}</div>
    <div class="g2">${field('Room or location', `units.${i}.room`, u.room, 'text', 'placeholder="Main bedroom"')}${field('Brand', `units.${i}.brand`, u.brand, 'text', 'placeholder="Daikin"')}
    ${field('Indoor model', `units.${i}.indoorModel`, u.indoorModel, 'text', 'autocapitalize="characters"')}${field('Indoor serial', `units.${i}.indoorSerial`, u.indoorSerial, 'text', 'autocapitalize="characters"')}
    ${field('Outdoor model', `units.${i}.outdoorModel`, u.outdoorModel, 'text', 'autocapitalize="characters"')}${field('Outdoor serial', `units.${i}.outdoorSerial`, u.outdoorSerial, 'text', 'autocapitalize="characters"')}</div>
    ${checklistHTML(j, u, i)}
    ${area('My notes (private, never shown to the customer)', `units.${i}.privNotes`, u.privNotes || '', 'Gas a bit low, keep an eye on it. Dog in yard.')}
    <div class="g2"><label class="f">Next service in<select data-p="units.${i}.nextMonths">${MONTHS.map((m) => `<option value="${m}"${String(u.nextMonths || '12') === m ? ' selected' : ''}>${m} months</option>`).join('')}</select></label>
      <div class="f"><span>Next service due</span><b class="due">${esc(fmtDate(nextDue(j, u)))}</b></div></div>
    <div class="qrrow">${u.recId ? `<span class="qrok">${view.linked === i ? 'Linked to the sticker on this unit ✓' : 'QR sticker linked ✓'}</span><button class="btn ghost small" type="button" data-sticker="${i}">Print sticker</button>`
      : `<button class="btn ghost small" type="button" data-scan="${i}">Scan existing sticker</button><button class="btn ghost small" type="button" data-mkqr="${i}">Make QR sticker</button>`}</div></div>`).join('');
  const unitPick = j.units.length > 1 ? `<label class="f" style="max-width:240px">New photos are for<select id="phUnit"><option value="">All units</option>${j.units.map((u, i) => `<option value="${i + 1}"${String(view.phUnit || '') === String(i + 1) ? ' selected' : ''}>Unit ${i + 1}${u.room ? ' · ' + esc(u.room) : ''}</option>`).join('')}</select></label>` : '';
  const photos = j.photos.length ? `<div class="ph-grid">${j.photos.map((p, i) => `<figure class="ph"><img data-pid="${esc(p.pid)}" alt="${esc(p.tag)} photo"><span class="t ${esc(p.tag)}">${esc(p.tag)}</span>${p.unit ? `<span class="u">Unit ${esc(p.unit)}</span>` : ''}<button type="button" class="x" data-rmph="${i}" aria-label="Remove photo">✕</button></figure>`).join('')}</div>` : '<p class="note">Take photos, or pick them from your library or Files.</p>';
  app.innerHTML = `
  ${view.restored ? `<div class="banner"><b>Picked up where you left off.</b><span class="note">This is your draft from before the app closed.</span></div>` : ''}
  ${view.leave ? `<div class="confirm"><b>This job isn't saved yet.</b><span class="note">Keep it as a draft to finish later, or throw away these changes.</span><div class="row"><button class="btn" type="button" data-act="savedraft">Keep as draft</button><button class="btn danger" type="button" data-act="leaveyes">Throw away</button><button class="btn ghost" type="button" data-act="leaveno">Keep editing</button></div></div>` : ''}
  <div class="card"><h2>Customer</h2><div class="g2">
    ${field('Name', 'customer.name', c.name, 'text', 'autocomplete="off"')}${field('Phone', 'customer.phone', c.phone, 'tel', 'autocomplete="off"')}
    ${field('Street address', 'customer.address', c.address, 'text', 'autocomplete="off"')}${field('Suburb', 'customer.suburb', c.suburb, 'text', 'list="suburbs" autocomplete="off"')}
    ${field('Email (optional)', 'customer.email', c.email, 'email', 'autocomplete="off"')}</div>
    <datalist id="suburbs">${SUBURBS.map((s) => `<option value="${s}">`).join('')}</datalist></div>
  <div class="card"><h2>Job</h2><div class="g2">
    ${field('Date', 'date', j.date, 'date')}${sel('Status', 'status', j.status, STATUSES)}
    ${sel('Service', 'service', j.service, SERVICES)}${field('Price charged ($)', 'price', j.price, 'text', 'inputmode="decimal" placeholder="120"')}
    ${sel('Payment', 'paid', j.paid, ['Unpaid', 'Paid', 'Part paid'])}${field('Paid by', 'payMethod', j.payMethod, 'text', 'placeholder="Bank transfer, card, cash"')}</div></div>
  <div class="card"><h2>Units</h2>${units}<div class="row"><button class="btn ghost" type="button" data-act="addunit">+ Add another unit</button></div></div>
  <div class="card"><h2>Photos (${j.photos.length})</h2>
    <p class="note">Photos are kept on this phone and uploaded to Google Drive when you have signal. Shoot before and after from the same angle.</p>
    ${unitPick}
    <div class="addph">${['Before', 'After', 'Other'].map((t) => `<label class="${t}">+ ${t}<input type="file" data-tag="${t}" accept="image/*" multiple aria-label="Add ${t} photos"></label>`).join('')}</div>
    <p class="status" id="phStatus" role="status" aria-live="polite"></p>
    ${photos}</div>
  <div class="card"><h2>Notes</h2>
    <p class="note">For units with a QR sticker, the customer page shows this service's condition notes and these notes. Your private notes, prices and customer details are never shown there.</p>
    ${area('Work done', 'workDone', j.workDone, 'Covers off, coil and fan barrel washed, filters cleaned, tested')}
    ${area('Issues found', 'issues', j.issues, 'Heavy mould on fan barrel, drain line partly blocked')}
    ${area('Recommended', 'recommend', j.recommend, 'Clean again in 12 months')}</div>
  <div class="savebar"><div class="row"><span class="status" id="saveStatus" role="status" aria-live="polite">${dirty ? 'Draft kept on this phone' : ''}</span><span class="sb-btns"><button class="btn ghost" type="button" data-act="savedraft" ${busy ? 'disabled' : ''}>Save draft</button><button class="btn" type="button" data-act="save" ${busy ? 'disabled' : ''}>${busy ? 'Adding photos…' : 'Save job'}</button></span></div></div>`;
  app.querySelectorAll('[data-p]').forEach((el) => ['input', 'change', 'blur'].forEach((ev) => el.addEventListener(ev, () => { if (ev !== 'blur' || dirty) { setPath(draft, el.dataset.p, el.value); markDirty(); const m = /^units\.(\d+)\.chk/.exec(el.dataset.p); if (m) refreshCounts(+m[1]); if (ev === 'change' && /nextMonths$|^date$|^service$/.test(el.dataset.p)) renderEdit(); } })));
  app.querySelectorAll('details.ck').forEach((d) => d.addEventListener('toggle', () => { if (d.open) openSecs.add(d.dataset.sec); else openSecs.delete(d.dataset.sec); }));
  app.querySelectorAll('input[type=file][data-tag]').forEach((el) => el.addEventListener('change', () => addPhotos(el)));
  const pu = $('#phUnit'); if (pu) pu.addEventListener('change', () => { view.phUnit = pu.value; });
  fillPhotos(j);
}
function setPath(o, path, v) { const k = path.split('.'); let t = o; for (let i = 0; i < k.length - 1; i++) t = t[k[i]]; t[k[k.length - 1]] = v; }
function markDirty() { dirty = true; saveDraftNow(); }

function renderSettings() {
  setBar(true, 'Done');
  const email = store.get('zs.gemail') || '';
  app.innerHTML = `
  ${flash ? `<div class="banner"><b>${esc(flash)}</b></div>` : ''}
  <div class="card"><h2>Google Drive</h2>
    ${!clientId() ? `<p class="note">Paste the OAuth Client ID from your Google Cloud project. The setup steps are in the README on GitHub.</p>
      <label class="f">Client ID<input id="cid" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="1234567890-abc123.apps.googleusercontent.com"></label>
      <div class="row"><button class="btn" type="button" data-act="savecid">Save Client ID</button></div>`
    : everConnected() ? `<p>${email ? 'Connected as <b>' + esc(email) + '</b>. ' : ''}Jobs save to the <b>ZapSquad Jobs</b> folder in your Google Drive.</p>
      ${connected() ? '' : `<p class="note">Google keeps the app connected for about an hour at a time. Tap Connect to upload or load jobs.</p><div class="row"><button class="btn sun" type="button" data-act="signin">Connect Google Drive</button></div>`}
      <div class="row"><button class="btn ghost" type="button" data-act="pull">Load jobs from Google Drive</button><button class="btn ghost" type="button" data-act="syncnow">Upload now</button></div>
      <p class="status" id="setStatus" role="status" aria-live="polite"></p>
      <div class="row"><button class="btn danger small" type="button" data-act="signout">Disconnect</button></div>`
    : `<p class="note">Sign in with your work Gmail account. The app can only see the files it creates itself (a ZapSquad Jobs folder), not the rest of your Google Drive.</p>
      <div class="row"><button class="btn sun" type="button" data-act="signin">Connect Google Drive</button></div>`}
    ${clientId() && !CFG.clientId ? `<p class="note">Client ID saved on this device only. <button class="btn ghost small" type="button" data-act="clearcid">Change Client ID</button></p>` : ''}
    <p class="note">Address to add in Google Cloud (Authorized JavaScript origins: <code>${esc(location.origin)}</code>, Authorized redirect URIs: <code>${esc(REDIRECT)}</code>)</p></div>
  <div class="card"><h2>Phone storage</h2>
    <p class="note">Photos stay on this phone until they're uploaded. Once a job is on Google Drive you can remove its photos from the phone; they reload from Google Drive when you open the job.</p>
    <div class="row"><button class="btn ghost" type="button" data-act="free">Free up phone space</button></div>
    <p class="status" id="freeStatus" role="status" aria-live="polite"></p></div>
  <p class="note" style="text-align:center">App version ${VERSION}</p>`;
}
function render() {
  if (view.name === 'edit' && draft) renderEdit();
  else if (view.name === 'detail') renderDetail();
  else if (view.name === 'settings') renderSettings();
  else if (view.name === 'unit') renderUnit();
  else renderList();
}

/* ───────── save / delete ───────── */
async function saveJob() {
  if (busy) return;
  const j = JSON.parse(JSON.stringify(draft)); j.updatedAt = Date.now(); j.synced = false;
  const old = jobs.find((x) => x.id === j.id);
  for (const p of old?.photos || []) if (!j.photos.some((q) => q.pid === p.pid)) { delBlob(p.pid).catch(() => {}); if (p.uploaded && p.fileId && connected()) trash(p.fileId).catch(() => {}); }
  await saveLocal(j); dropDraft(j.id); dirty = false; await refresh(); go({ name: 'detail', id: j.id }); syncAll();
}
async function deleteJob() {
  const j = jobs.find((x) => x.id === view.id); if (!j) return;
  if (j.folderId) {
    try { await trash(j.folderId); }
    catch (e) { view.confirmDel = false; renderDetail(); const s = $('#outStatus'); s.textContent = e.code === 'signin' ? 'Connect Google Drive first, then delete the job.' : "Couldn't remove it from Google Drive. Check your connection, then try again."; s.className = 'status err'; return; }
  }
  for (const p of j.photos || []) await delBlob(p.pid).catch(() => {});
  await delLocal(j.id); await refresh(); go({ name: 'list' });
}

/* ───────── report ───────── */
function summaryText(j) {
  const c = j.customer || {}, L = [`${BIZ.name} job record`, `Date: ${fmtDate(j.date)}`, `Customer: ${c.name || ''}`, `Address: ${[c.address, c.suburb].filter(Boolean).join(', ')}`];
  if (c.phone) L.push(`Phone: ${c.phone}`); if (c.email) L.push(`Email: ${c.email}`);
  L.push(`Service: ${j.service || ''}`, `Status: ${j.status || ''}`);
  if (j.price) L.push(`Price: $${String(j.price).replace(/^\$/, '')} (${j.paid || ''}${j.payMethod ? ', ' + j.payMethod : ''})`);
  (j.units || []).forEach((u, i) => { L.push('', `Unit ${i + 1}${u.room ? ' (' + u.room + ')' : ''}`); [['Brand', u.brand], ['Indoor model', u.indoorModel], ['Indoor serial', u.indoorSerial], ['Outdoor model', u.outdoorModel], ['Outdoor serial', u.outdoorSerial]].forEach(([k, v]) => { if (v) L.push(`  ${k}: ${v}`); });
    const cs = chkSummary(j, u); if (cs.tier) L.push(`  Clean: ${cs.tier}`); if (cs.outcome) L.push(`  Result: ${cs.outcome} (${OUTCOMES[cs.outcome].head})`); cs.work.forEach((w) => L.push(`  ✓ ${w}`));
    if (cs.temps.dA !== null) L.push(`  After clean: ${cs.temps.retA}°C in, ${cs.temps.supA}°C out, difference ${cs.temps.dA}°C`);
    cs.checks.filter((c) => c.flag).forEach((c) => L.push(`  ! ${c.l}: ${c.v}`)); if (u.notes) L.push(`  Comments: ${u.notes}`); if (u.recs) L.push(`  Recommendations: ${u.recs}`); });
  if (j.workDone) L.push('', 'Work done: ' + j.workDone); if (j.issues) L.push('Issues found: ' + j.issues); if (j.recommend) L.push('Recommended: ' + j.recommend);
  L.push('', `Photos: ${pc(j, 'Before')} before, ${pc(j, 'After')} after, ${pc(j, 'Other')} other`, '', `${BIZ.name} · ${BIZ.phone} · ${BIZ.email}`, BIZ.lic);
  return L.join('\n');
}
const toDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
const dims = (d) => new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res({ w: 4, h: 3 }); i.src = d; });
async function makePDF(j, onMissing) {
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210, M = 14, navy = [11, 35, 64], mute = [74, 101, 128]; let y = 0; const c = j.customer || {};
  const header = () => { doc.setFillColor(...navy); doc.rect(0, 0, W, 24, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.text('ZapSquad job report', M, 15); doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.text(`${BIZ.phone}  ·  ${BIZ.email}  ·  ${BIZ.web}`, W - M, 15, { align: 'right' }); y = 33; };
  const need = (h) => { if (y + h > 284) { doc.addPage(); header(); } };
  const h2 = (t) => { need(12); doc.setTextColor(...navy); doc.setFont('helvetica', 'bold'); doc.setFontSize(12.5); doc.text(t, M, y); y += 2.5; doc.setDrawColor(215, 228, 240); doc.line(M, y, W - M, y); y += 6; };
  const row = (k, v) => { if (!v) return; doc.setFontSize(10); const lines = doc.splitTextToSize(String(v), W - M * 2 - 42); need(lines.length * 5 + 1); doc.setFont('helvetica', 'bold'); doc.setTextColor(...mute); doc.text(k, M, y); doc.setFont('helvetica', 'normal'); doc.setTextColor(20, 30, 45); doc.text(lines, M + 42, y); y += lines.length * 5 + 1.5; };
  header();
  h2('Job'); row('Date', fmtDate(j.date)); row('Service', j.service); row('Status', j.status); if (j.price) row('Price', `$${String(j.price).replace(/^\$/, '')}  (${j.paid || ''}${j.payMethod ? ', ' + j.payMethod : ''})`);
  y += 2; h2('Customer'); row('Name', c.name); row('Address', [c.address, c.suburb].filter(Boolean).join(', ')); row('Phone', c.phone); row('Email', c.email);
  (j.units || []).forEach((u, i) => { y += 2; h2(`Unit ${i + 1}${u.room ? ' · ' + u.room : ''}`); row('Brand', u.brand); row('Indoor model', u.indoorModel); row('Indoor serial', u.indoorSerial); row('Outdoor model', u.outdoorModel); row('Outdoor serial', u.outdoorSerial);
    const cs = chkSummary(j, u), t = cs.temps;
    if (cs.tier) row('Clean type', `${cs.tier} clean`); if (cs.outcome) row('Result', `${cs.outcome}: ${OUTCOMES[cs.outcome].head}`);
    if (cs.work.length) row('Work done', cs.work.map((w) => '• ' + w).join('\n'));
    if (t.dB !== null) row('Before clean', `Return ${t.retB}°C, supply ${t.supB}°C, difference ${t.dB}°C${t.set ? ` (set to ${t.set}°C)` : ''}`);
    if (t.dA !== null) row('After clean', `Return ${t.retA}°C, supply ${t.supA}°C, difference ${t.dA}°C`);
    for (const g of [...new Set(cs.checks.map((c) => c.g))]) row(g, cs.checks.filter((c) => c.g === g).map((c) => `${c.flag ? '! ' : ''}${c.l}: ${c.v}`).join('\n'));
    row('Comments', u.notes); row('Recommendations', u.recs); });
  if (j.workDone || j.issues || j.recommend) { y += 2; h2('Notes'); row('Work done', j.workDone); row('Issues found', j.issues); row('Recommended', j.recommend); }
  for (const tag of ['Before', 'After', 'Other']) {
    const ps = (j.photos || []).filter((p) => p.tag === tag); if (!ps.length) continue;
    y += 2; h2(`${tag} photos (${ps.length})`);
    const colW = (W - M * 2 - 6) / 2; let col = 0, rowH = 0;
    for (const p of ps) {
      let b; try { b = await photoBlob(j, p); } catch (e) { b = null; }
      if (!b) { onMissing && onMissing(); continue; }
      const d = await toDataURL(b), im = await dims(d);
      const h = Math.min(colW * im.h / im.w, 95), w = h * im.w / im.h;
      if (col === 0) { need(h + 9); rowH = 0; }
      const x = M + col * (colW + 6);
      doc.addImage(d, 'JPEG', x, y, w, h, undefined, 'FAST');
      doc.setFontSize(8); doc.setTextColor(...mute); doc.setFont('helvetica', 'normal');
      const when = p.takenAt ? new Date(p.takenAt).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
      doc.text(`${tag}${p.unit ? ' · Unit ' + p.unit : ''}${when ? ' · ' + when : ''}`, x, y + h + 4);
      rowH = Math.max(rowH, h + 8); col++; if (col === 2) { col = 0; y += rowH; }
    }
    if (col) y += rowH;
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(...mute); doc.text(BIZ.lic, M, 291); doc.text(`Page ${i} of ${n}`, W - M, 291, { align: 'right' }); }
  return doc.output('blob');
}
async function outPDF(btn) {
  const j = jobs.find((x) => x.id === view.id), s = $('#outStatus'); const set = (t, c = 'status') => { s.textContent = t; s.className = c; };
  if (!window.jspdf) { set("The PDF maker hasn't loaded. Open the app once with signal, then try again.", 'status err'); return; }
  btn.disabled = true; set('Making the PDF…'); let missing = 0;
  try {
    const blob = await makePDF(j, () => missing++);
    const name = `ZapSquad report ${j.date} ${clean(j.customer?.suburb, 30)} ${clean(j.customer?.name, 30)}.pdf`.replace(/\s+/g, ' ');
    let where = 'not saved to Google Drive (connect Google Drive to save it there)';
    if (connected() && navigator.onLine) {
      try { if (!j.synced || !j.folderId) await syncJob(j); j.reportId = await putFile({ name: 'Report.pdf', parent: j.folderId, blob, mime: 'application/pdf', fileId: j.reportId }); j.reportSaved = true; await saveLocal(j); where = "saved in the job's Google Drive folder"; }
      catch (e) { where = "couldn't be saved to Google Drive just now"; }
    }
    const file = new File([blob], name, { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      set(`Report ${where}. Opening the share sheet…`, 'status ok');
      try { await navigator.share({ files: [file], title: name }); } catch (e) {}
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      set(`Report ${where}, and downloaded to this device.`, 'status ok');
    }
    if (missing) set(`${s.textContent} ${missing} photo${missing === 1 ? " wasn't" : "s weren't"} available offline and were left out.`, 'status err');
    await refresh(); if (view.name === 'detail') { const b = app.querySelector('[data-act=link]'); if (b && j.reportSaved) b.hidden = false; }
  } catch (e) { set("Couldn't make the PDF. Try again.", 'status err'); }
  btn.disabled = false;
}
async function copyLink() {
  const j = jobs.find((x) => x.id === view.id), s = $('#outStatus');
  try {
    if (!j.reportId) throw new Error();
    const r = await gd(`${API}/files/${j.reportId}/permissions?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role: 'reader', type: 'anyone' }) });
    if (!r.ok) throw new Error();
    const m = await gd(`${API}/files/${j.reportId}?fields=webViewLink`); if (!m.ok) throw new Error(); const link = (await m.json()).webViewLink;
    try { await navigator.clipboard.writeText(link); s.textContent = 'View-only link to the report copied. Anyone with the link can open it.'; s.className = 'status ok'; }
    catch (e) { const box = $('#sumBox'); box.hidden = false; box.value = link; box.select(); s.textContent = 'Copy the link below.'; s.className = 'status'; }
  } catch (e) { s.textContent = "Couldn't make a link. Make the PDF report first, while connected to Google Drive."; s.className = 'status err'; }
}
async function copySummary() {
  const j = jobs.find((x) => x.id === view.id), s = $('#outStatus'), t = summaryText(j);
  try { await navigator.clipboard.writeText(t); s.textContent = 'Summary copied.'; s.className = 'status ok'; }
  catch (e) { const box = $('#sumBox'); box.hidden = false; box.value = t; box.select(); s.textContent = 'Select the text below and copy it.'; s.className = 'status'; }
}
async function freeSpace() {
  const s = $('#freeStatus'); let n = 0;
  for (const j of await allLocal()) { if (!j.synced) continue; for (const p of j.photos || []) if (p.uploaded && await getBlob(p.pid)) { await delBlob(p.pid); urlCache.delete(p.pid); n++; } }
  s.textContent = `Removed ${n} uploaded photo${n === 1 ? '' : 's'} from this phone. They're still in Google Drive.`; s.className = 'status ok';
}

/* ───────── events ───────── */
app.addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.open) return go({ name: 'detail', id: t.dataset.open });
  if (t.dataset.filter) { filter = t.dataset.filter; return renderList(); }
  if (t.dataset.draft) return openDraft(t.dataset.draft);
  if (t.dataset.deldraft) { confirmDraftDel = t.dataset.deldraft; return renderList(); }
  if (t.dataset.deldraftno) { confirmDraftDel = ''; return renderList(); }
  if (t.dataset.deldraftyes) { dropDraft(t.dataset.deldraftyes, true); confirmDraftDel = ''; toast = 'Draft deleted.'; return renderList(); }
  if (t.dataset.scan) { const i = +t.dataset.scan; return scanSticker((id) => linkUnit(i, id)); }
  if (t.dataset.tab) { tab = t.dataset.tab; return renderList(); }
  if (t.dataset.ufilter) { unitFilter = t.dataset.ufilter; return renderList(); }
  if (t.dataset.unit) return go({ name: 'unit', id: t.dataset.unit });
  if (t.hasAttribute('data-ustick')) { const e = unitIndex().find((x) => x.id === view.id); return showSticker(e.id, e.label); }
  if (t.dataset.sticker || t.dataset.mkqr) {
    const i = +(t.dataset.sticker || t.dataset.mkqr), inEdit = view.name === 'edit', j = inEdit ? draft : jobs.find((x) => x.id === view.id), u = j.units[i];
    if (!u.recId) {
      const id = await takeId();
      if (!id) { alertBox(connected() ? "Couldn't get a sticker code from Google Drive. Check your signal and try again." : 'Connect Google Drive once to make QR stickers. After that you can make them with no signal.'); return; }
      u.recId = id;
      if (inEdit) { markDirty(); renderEdit(); } else { j.synced = false; await saveLocal(j); await refresh(); syncAll(); }
    }
    return showSticker(u.recId, unitLabel(u, i));
  }
  if (t.dataset.tier) { const [i, tv] = t.dataset.tier.split('|'); draft.units[+i].tier = tv; markDirty(); return renderEdit(); }
  if (t.dataset.ck) {
    const [i, k] = t.dataset.ck.split('|'), u = draft.units[+i], c = ensureChk(u), val = t.dataset.val;
    c.v[k] = c.v[k] === val ? '' : val; t.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(c.v[k] === b.dataset.val)));
    markDirty(); return refreshCounts(+i);
  }
  if (t.dataset.ckall) { const [i, g] = t.dataset.ckall.split('|'), c = ensureChk(draft.units[+i]); for (const [k, , o] of CHECKS[g].rows) if (!c.v[k]) c.v[k] = o[0]; markDirty(); return renderEdit(); }
  if (t.dataset.wk) {
    const [i, k] = t.dataset.wk.split('|'), c = ensureChk(draft.units[+i]); const at = c.work.indexOf(k);
    if (at >= 0) c.work.splice(at, 1); else c.work.push(k); t.setAttribute('aria-pressed', String(at < 0)); markDirty(); return refreshCounts(+i);
  }
  if (t.dataset.wkall) { const i = +t.dataset.wkall, u = draft.units[i], c = ensureChk(u); for (const [k, , tt] of workFor(tierOf(draft, u))) if (tt !== '*' && !c.work.includes(k)) c.work.push(k); markDirty(); return renderEdit(); }
  if (t.dataset.oc) { const [i, k] = t.dataset.oc.split('|'), c = ensureChk(draft.units[+i]); c.outcome = c.outcome === k ? '' : k; markDirty(); return renderEdit(); }
  if (t.dataset.sugg) {
    const i = +t.dataset.sugg, u = draft.units[i], have = (u.recs || '').split('\n').map((x) => x.trim()).filter(Boolean);
    const add = suggestRecs(draft, u).split('\n').filter((x) => !have.includes(x) && !(/^Next clean recommended/.test(x) && have.some((h) => /^Next clean recommended/.test(h))));
    u.recs = have.concat(add).join('\n'); if (!ensureChk(u).outcome) u.chk.outcome = suggestOutcome(u); openSecs.add(`${i}-result`); markDirty(); return renderEdit();
  }
  if (t.dataset.rmunit) { draft.units.splice(+t.dataset.rmunit, 1); markDirty(); return renderEdit(); }
  if (t.dataset.rmph) { draft.photos.splice(+t.dataset.rmph, 1); markDirty(); return renderEdit(); }
  switch (t.dataset.act) {
    case 'new': draft = blankJob(); dirty = false; view = { name: 'edit' }; renderEdit(); scrollTo(0, 0); break;
    case 'edit': { const j = jobs.find((x) => x.id === view.id); if (readDrafts()[j.id]) { openDraft(j.id); break; } draft = JSON.parse(JSON.stringify(j)); if (!draft.units?.length) draft.units = [blankUnit()]; draft.photos = draft.photos || []; draft.customer = Object.assign({ name: '', phone: '', email: '', address: '', suburb: '' }, draft.customer || {}); dirty = false; view = { name: 'edit', id: j.id }; renderEdit(); scrollTo(0, 0); break; }
    case 'addunit': draft.units.push(blankUnit()); markDirty(); renderEdit(); break;
    case 'save': saveJob(); break;
    case 'scanunit': scanSticker(scannedFromList); break;
    case 'logsvc': logService(view.id); break;
    case 'leaveyes': if (draft) dropDraft(draft.id, true); dirty = false; view.leave = false; backBtn.click(); break;
    case 'savedraft': if (busy) break; { const had = dirty; saveDraftNow(); toast = had ? `Draft saved. It's under Drafts when you're ready.` : ''; go(view.id && !had ? { name: 'detail', id: view.id } : { name: 'list' }); } break;
    case 'leaveno': view.leave = false; renderEdit(); break;
    case 'pdf': outPDF(t); break;
    case 'link': copyLink(); break;
    case 'copy': copySummary(); break;
    case 'del': view.confirmDel = true; renderDetail(); break;
    case 'delno': view.confirmDel = false; renderDetail(); break;
    case 'delyes': deleteJob(); break;
    case 'signin': connect(); break;
    case 'signout': disconnect(); break;
    case 'settings': go({ name: 'settings' }); break;
    case 'savecid': { const v = ($('#cid').value || '').trim(); if (/\.apps\.googleusercontent\.com$/.test(v)) { store.set('zs.clientId', v); renderSettings(); updateSync(); } else { $('#cid').setAttribute('aria-invalid', 'true'); $('#cid').focus(); } break; }
    case 'clearcid': store.del('zs.clientId'); disconnect(); renderSettings(); break;
    case 'pull': pullFromDrive($('#setStatus')); break;
    case 'syncnow': await syncAll(); { const s = $('#setStatus'); if (s) { s.textContent = flash || 'Up to date.'; s.className = flash ? 'status err' : 'status ok'; } } break;
    case 'free': freeSpace(); break;
  }
});
window.addEventListener('online', () => syncAll());
window.addEventListener('offline', updateSync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncAll(); });

/* ───────── start ───────── */
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  finishConnect();
  jobs = await allLocal(); const od = store.get('zs.openDraft'), rt = store.get('zs.returnTo'); store.del('zs.returnTo');
  if (!(od && openDraft(od, true))) { let r = null; try { r = JSON.parse(rt || 'null'); } catch (e) {} if (r && (r.name === 'detail' ? jobs.some((j) => j.id === r.id) : r.name === 'unit')) { view = r; if (r.name === 'unit') tab = 'units'; } render(); } updateSync();
  if (connected() && navigator.onLine) {
    try { const r = await gd(`${API}/about?fields=user(emailAddress,displayName)`); if (r.ok) { const u = (await r.json()).user || {}; store.set('zs.gemail', u.emailAddress || ''); store.set('zs.gname', u.displayName || ''); } } catch (e) {}
    syncAll();
  }
})();
})();
