// ZapSquad Jobs: job records saved on the phone first, then uploaded to OneDrive (Apps folder) when online.
(() => {
'use strict';

const CFG = Object.assign({ clientId: '', tenant: 'consumers', jobsFolder: 'Jobs' }, window.ZS_CONFIG || {});
const BIZ = { name: 'ZapSquad', phone: '0458 003 405', email: 'Info@zapsquad.com.au', web: 'zapsquad.com.au',
  lic: 'QLD Electrical Contractor Licence No. 1513541 · Refrigerant Handling Licence' };
const SERVICES = ['Aircon clean (basic)', 'Aircon clean (major)', 'Aircon service check', 'Aircon installation', 'Electrical work', 'Smoke alarms', 'Other'];
const STATUSES = ['Booked', 'Done', 'Follow-up'];
const SUBURBS = ['Kurwongbah', 'Petrie', 'Kallangur', 'Murrumba Downs', 'Griffin', 'North Lakes', 'Dakabin', 'Narangba', 'Lawnton', 'Strathpine', 'Brendale', 'Mango Hill'];
const GRAPH = 'https://graph.microsoft.com/v1.0';
const AUTH = () => `https://login.microsoftonline.com/${CFG.tenant}/oauth2/v2.0`;
const SCOPE = 'Files.ReadWrite.AppFolder User.Read offline_access';
const REDIRECT = location.origin + location.pathname;

const $ = (s) => document.querySelector(s);
const app = $('#app'), backBtn = $('#backBtn'), settingsBtn = $('#settingsBtn'), syncState = $('#syncState');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); if (!y) return s; return new Date(y, m - 1, d).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
const clean = (s, n = 40) => String(s || '').replace(/[\\/:*?"<>|#%{}~&]+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }, del: (k) => { try { localStorage.removeItem(k); } catch (e) {} } };
const clientId = () => CFG.clientId || store.get('zs.clientId') || '';
const blankUnit = () => ({ room: '', brand: '', indoorModel: '', indoorSerial: '', outdoorModel: '', outdoorSerial: '', notes: '' });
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

/* ───────── Microsoft sign-in (authorization code + PKCE, no library) ───────── */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randStr = (n = 48) => b64url(crypto.getRandomValues(new Uint8Array(n)));
let tokens = null;
try { tokens = JSON.parse(store.get('zs.tokens') || 'null'); } catch (e) { tokens = null; }
const signedIn = () => !!(tokens && tokens.refresh_token);

async function signIn() {
  if (!clientId()) { go({ name: 'settings' }); return; }
  const verifier = randStr(48), state = randStr(16);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  store.set('zs.pkce', JSON.stringify({ verifier, state }));
  const q = new URLSearchParams({ client_id: clientId(), response_type: 'code', redirect_uri: REDIRECT, response_mode: 'query', scope: SCOPE,
    code_challenge: challenge, code_challenge_method: 'S256', state, prompt: 'select_account' });
  location.assign(`${AUTH()}/authorize?${q}`);
}
async function tokenRequest(params) {
  const r = await fetch(`${AUTH()}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.assign({ client_id: clientId(), scope: SCOPE }, params)) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error_description || 'Sign-in failed'), { code: d.error });
  tokens = { access_token: d.access_token, refresh_token: d.refresh_token || tokens?.refresh_token, expires: Date.now() + (d.expires_in - 120) * 1000 };
  store.set('zs.tokens', JSON.stringify(tokens));
}
async function finishSignIn() {
  const p = new URLSearchParams(location.search);
  if (!p.has('code') && !p.has('error')) return;
  history.replaceState(null, '', REDIRECT);
  if (p.has('error')) { flash = `Microsoft sign-in didn't finish: ${p.get('error_description') || p.get('error')}`; return; }
  let saved = {}; try { saved = JSON.parse(store.get('zs.pkce') || '{}'); } catch (e) {}
  store.del('zs.pkce');
  if (!saved.verifier || saved.state !== p.get('state')) { flash = 'Sign-in got out of step. Tap Sign in to OneDrive again.'; return; }
  try { await tokenRequest({ grant_type: 'authorization_code', code: p.get('code'), redirect_uri: REDIRECT, code_verifier: saved.verifier }); flash = 'Signed in to OneDrive.'; }
  catch (e) { flash = `Sign-in failed: ${e.message}`; }
}
async function accessToken() {
  if (!signedIn()) throw Object.assign(new Error('Not signed in'), { code: 'signin' });
  if (tokens.access_token && Date.now() < tokens.expires) return tokens.access_token;
  try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token }); return tokens.access_token; }
  catch (e) { if (navigator.onLine) { tokens = null; store.del('zs.tokens'); } throw Object.assign(new Error('Sign in again'), { code: 'signin' }); }
}
function signOut() { tokens = null; store.del('zs.tokens'); store.del('zs.account'); render(); updateSync(); }

/* ───────── OneDrive (Microsoft Graph, app folder only) ───────── */
const enc = (path) => path.split('/').map(encodeURIComponent).join('/');
async function graph(url, opts = {}) {
  const t = await accessToken();
  const r = await fetch(url.startsWith('http') ? url : GRAPH + url, Object.assign({}, opts, { headers: Object.assign({ Authorization: `Bearer ${t}` }, opts.headers || {}) }));
  if (r.status === 401) { tokens.expires = 0; throw Object.assign(new Error('Sign in again'), { code: 'signin' }); }
  return r;
}
const itemUrl = (path, suffix = '') => `/me/drive/special/approot:/${enc(path)}:${suffix}`;
async function upload(path, blob, type) {
  if (blob.size <= 3.5 * 1024 * 1024) {
    const r = await graph(itemUrl(path, '/content'), { method: 'PUT', headers: { 'Content-Type': type || 'application/octet-stream' }, body: blob });
    if (!r.ok) throw new Error(`Upload failed (${r.status})`);
    return r.json();
  }
  const s = await graph(itemUrl(path, '/createUploadSession'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
  if (!s.ok) throw new Error(`Upload failed (${s.status})`);
  const { uploadUrl } = await s.json(); const CH = 327680 * 10; let last;
  for (let i = 0; i < blob.size; i += CH) {
    const part = blob.slice(i, Math.min(i + CH, blob.size));
    last = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${i}-${i + part.size - 1}/${blob.size}` }, body: part });
    if (!last.ok && last.status !== 202) throw new Error(`Upload failed (${last.status})`);
  }
  return last.json().catch(() => ({}));
}
async function download(path) { const r = await graph(itemUrl(path, '/content')); if (!r.ok) throw new Error(`Download failed (${r.status})`); return r.blob(); }
const jobPath = (j, rest) => `${CFG.jobsFolder}/${j.folder}${rest ? '/' + rest : ''}`;

/* ───────── sync ───────── */
let syncing = false, flash = '';
function folderName(j) { const c = j.customer || {}; return clean(`${j.date} ${c.suburb || ''} ${c.name || 'job'}`, 60) + ' ' + j.id.slice(0, 4); }
function publicJob(j) { const o = JSON.parse(JSON.stringify(j)); delete o.synced; o.photos = (o.photos || []).map(({ local, ...p }) => p); return o; }
async function syncJob(j) {
  if (!j.folder) j.folder = folderName(j);
  for (const p of j.photos) {
    if (p.uploaded) continue;
    const b = await getBlob(p.pid); if (!b) continue;
    await upload(jobPath(j, 'Photos/' + p.name), b, 'image/jpeg');
    p.uploaded = true; await saveLocal(j);
  }
  await upload(jobPath(j, 'job.json'), new Blob([JSON.stringify(publicJob(j), null, 1)], { type: 'application/json' }), 'application/json');
  j.synced = true; await saveLocal(j);
}
async function syncAll() {
  if (syncing || !signedIn() || !navigator.onLine) { updateSync(); return; }
  syncing = true; updateSync();
  try {
    for (const j of (await allLocal()).filter((x) => !x.synced)) { await syncJob(j); }
    flash = '';
  } catch (e) { flash = e.code === 'signin' ? 'Sign in to OneDrive again to keep uploading.' : 'Upload paused. It will try again shortly.'; }
  syncing = false; await refresh(); updateSync();
}
async function pullFromOneDrive(statusEl) {
  const set = (t, c = 'status') => { const el = $('#setStatus') || statusEl; if (el) { el.textContent = t; el.className = c; } };
  try {
    set('Checking OneDrive…');
    const r = await graph(itemUrl(CFG.jobsFolder, '/children?$select=name,folder&$top=999'));
    if (r.status === 404) { set('No jobs in OneDrive yet.', 'status ok'); return; }
    if (!r.ok) throw new Error();
    const folders = (await r.json()).value.filter((x) => x.folder);
    const local = await allLocal(); let added = 0, updated = 0;
    for (const f of folders) {
      let remote; try { remote = JSON.parse(await (await download(`${CFG.jobsFolder}/${f.name}/job.json`)).text()); } catch (e) { continue; }
      if (!remote || !remote.id) continue;
      const mine = local.find((x) => x.id === remote.id);
      if (mine && (!mine.synced || (mine.updatedAt || 0) >= (remote.updatedAt || 0))) continue;
      remote.folder = f.name; remote.synced = true; remote.photos = (remote.photos || []).map((p) => Object.assign(p, { uploaded: true }));
      await saveLocal(remote); mine ? updated++ : added++;
    }
    await refresh(); statusEl = $('#setStatus') || statusEl;
    set(`Done: ${added} new job${added === 1 ? '' : 's'}, ${updated} updated.`, 'status ok');
  } catch (e) { set(e.code === 'signin' ? 'Sign in to OneDrive first.' : "Couldn't reach OneDrive. Check your connection.", 'status err'); }
}
function updateSync() {
  const waiting = jobs.filter((j) => !j.synced).length;
  let t, warn = false;
  if (!clientId()) { t = 'Not linked to OneDrive yet'; warn = true; }
  else if (!signedIn()) { t = 'Sign in to OneDrive to back up'; warn = true; }
  else if (!navigator.onLine) { t = waiting ? `Offline: ${waiting} job${waiting === 1 ? '' : 's'} will upload later` : 'Offline: all jobs on OneDrive'; warn = !!waiting; }
  else if (syncing) t = 'Uploading to OneDrive…';
  else if (waiting) { t = `${waiting} job${waiting === 1 ? '' : 's'} waiting to upload`; warn = true; }
  else t = 'All jobs saved to OneDrive';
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
  if (!b && p.uploaded && signedIn() && navigator.onLine && j.folder) { b = await download(jobPath(j, 'Photos/' + p.name)); await putBlob(p.pid, b); }
  return b;
}
async function fillPhotos(j) {
  for (const el of app.querySelectorAll('img[data-pid]')) {
    const p = j.photos.find((x) => x.pid === el.dataset.pid); if (!p) continue;
    if (urlCache.has(p.pid)) { el.src = urlCache.get(p.pid); continue; }
    try { const b = await photoBlob(j, p); if (b) { const u = URL.createObjectURL(b); urlCache.set(p.pid, u); el.src = u; } else el.alt = 'Photo is in OneDrive'; } catch (e) { el.alt = 'Photo is in OneDrive'; }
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
      n++; dirty = true;
    } catch (e) {}
  }
  busy--; renderEdit();
  const s = st(); if (s) { s.textContent = `${n} photo${n === 1 ? '' : 's'} added. Tap Save job to keep them.`; s.className = 'status ok'; }
}

/* ───────── views ───────── */
let jobs = [], view = { name: 'list' }, draft = null, dirty = false, busy = 0, filter = 'All', query = '';
async function refresh() { jobs = await allLocal(); if (view.name !== 'edit') render(); updateSync(); }
function go(v) { view = v; if (v.name !== 'edit') { draft = null; dirty = false; } render(); scrollTo(0, 0); }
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
  if (!clientId() || !signedIn()) h += `<div class="banner"><b>${clientId() ? 'Sign in to OneDrive so your jobs are backed up.' : 'Link the app to OneDrive to back up your jobs.'}</b><span class="note">Jobs are saved on this phone until then.</span><div class="row"><button class="btn sun" type="button" data-act="${clientId() ? 'signin' : 'settings'}">${clientId() ? 'Sign in to OneDrive' : 'Set up OneDrive'}</button></div></div>`;
  h += `<div class="row between"><h1 style="font-size:26px">Jobs</h1><button class="btn sun" type="button" data-act="new">+ New job</button></div>
  <input class="search" id="q" type="search" placeholder="Search name, suburb, model or serial" value="${esc(query)}" aria-label="Search jobs">
  <div class="chips" role="group" aria-label="Filter by status">${['All', ...STATUSES].map((s) => `<button type="button" class="chip" data-filter="${s}" aria-pressed="${filter === s}">${s}</button>`).join('')}</div>`;
  if (!jobs.length) h += `<div class="card empty"><h2>No jobs yet</h2><p class="note">After each job, tap New job to record the customer, unit models and serials, and before and after photos.</p><button class="btn" type="button" data-act="new">+ New job</button></div>`;
  else if (!list.length) h += `<div class="card"><p class="note">No jobs match that search.</p></div>`;
  else h += list.map((j) => `<button type="button" class="job" data-open="${esc(j.id)}"><span class="n">${esc(title(j))}</span><span class="pill st-${esc(j.status)}">${esc(j.status)}</span>
    <span class="m">${esc(fmtDate(j.date))}${j.customer?.suburb ? ' · ' + esc(j.customer.suburb) : ''} · ${(j.units || []).length} unit${(j.units || []).length === 1 ? '' : 's'} · ${pc(j)} photo${pc(j) === 1 ? '' : 's'}</span>
    <span class="m">${esc(j.service || '')} · <span class="cloud ${j.synced ? 'ok' : 'wait'}">${j.synced ? 'On OneDrive' : 'Waiting to upload'}</span></span></button>`).join('');
  app.innerHTML = h;
  const qi = $('#q'); qi.addEventListener('input', () => { query = qi.value; const pos = qi.selectionStart; renderList(); const n = $('#q'); n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} });
}

function kv(rows) { const r = rows.filter((x) => x[1]); return r.length ? `<dl class="kv">${r.map((x) => `<dt>${x[0]}</dt><dd>${esc(x[1])}</dd>`).join('')}</dl>` : ''; }
function renderDetail() {
  const j = jobs.find((x) => x.id === view.id); if (!j) { go({ name: 'list' }); return; }
  setBar(true, 'Jobs'); const c = j.customer || {};
  const units = (j.units || []).map((u, i) => `<div class="unit"><h3 style="font-size:16px">Unit ${i + 1}${u.room ? ' · ' + esc(u.room) : ''}</h3>${kv([['Brand', u.brand], ['Indoor model', u.indoorModel], ['Indoor serial', u.indoorSerial], ['Outdoor model', u.outdoorModel], ['Outdoor serial', u.outdoorSerial], ['Notes', u.notes]]) || '<p class="note">No details.</p>'}</div>`).join('');
  const ph = (t) => { const ps = (j.photos || []).filter((p) => p.tag === t); return ps.length ? `<h3 style="font-size:16px">${t} (${ps.length})</h3><div class="ph-grid">${ps.map((p) => `<figure class="ph"><img data-pid="${esc(p.pid)}" alt="${esc(t)} photo">${p.unit ? `<span class="u">Unit ${esc(p.unit)}</span>` : ''}${p.uploaded ? '' : '<span class="c">Not uploaded</span>'}</figure>`).join('')}</div>` : ''; };
  const photos = ph('Before') + ph('After') + ph('Other');
  app.innerHTML = `
  <div class="card"><div class="row between" style="align-items:flex-start"><h1 style="font-size:24px;overflow-wrap:anywhere">${esc(title(j))}</h1><span class="pill st-${esc(j.status)}">${esc(j.status)}</span></div>
    ${kv([['Date', fmtDate(j.date)], ['Service', j.service], ['Address', [c.address, c.suburb].filter(Boolean).join(', ')], ['Phone', c.phone], ['Email', c.email], ['Price', j.price ? '$' + String(j.price).replace(/^\$/, '') : ''], ['Payment', [j.paid, j.payMethod].filter(Boolean).join(' · ')], ['OneDrive', j.synced ? `Apps › ZapSquad Jobs › ${CFG.jobsFolder} › ${j.folder}` : 'Waiting to upload']])}
    <div class="row"><button class="btn" type="button" data-act="edit">Edit job</button></div></div>
  <div class="card"><h2>Units (${(j.units || []).length})</h2>${units || '<p class="note">No units added.</p>'}</div>
  <div class="card"><h2>Photos (${pc(j)})</h2>${photos || '<p class="note">No photos yet. Tap Edit job to add before and after photos.</p>'}</div>
  ${(j.workDone || j.issues || j.recommend) ? `<div class="card"><h2>Notes</h2>${kv([['Work done', j.workDone], ['Issues found', j.issues], ['Recommended', j.recommend]])}</div>` : ''}
  <div class="card"><h2>Report</h2>
    <p class="note">Makes a PDF with every detail and photo, saves it in this job's OneDrive folder, then opens the share sheet so you can email it or save it to Files.</p>
    <div class="row"><button class="btn" type="button" data-act="pdf">Make PDF report</button><button class="btn ghost" type="button" data-act="link" ${j.synced && j.reportSaved ? '' : 'hidden'}>Copy OneDrive link</button><button class="btn ghost" type="button" data-act="copy">Copy summary</button></div>
    <p class="status" id="outStatus" role="status" aria-live="polite"></p>
    <textarea id="sumBox" class="search" style="min-height:140px" readonly hidden aria-label="Job summary"></textarea></div>
  <div class="card">${view.confirmDel ? `<div class="confirm"><b>Delete this job?</b><span class="note" style="color:var(--bad)">It's removed from this phone${j.folder ? ', and its OneDrive folder goes to the OneDrive recycle bin' : ''}.</span><div class="row"><button class="btn danger" type="button" data-act="delyes">Delete job</button><button class="btn ghost" type="button" data-act="delno">Keep it</button></div></div>` : `<div class="row"><button class="btn danger small" type="button" data-act="del">Delete job</button></div>`}</div>`;
  fillPhotos(j);
}

const field = (label, path, val, type = 'text', extra = '') => `<label class="f">${label}<input type="${type}" data-p="${path}" value="${esc(val)}" ${extra}></label>`;
const sel = (label, path, val, opts) => `<label class="f">${label}<select data-p="${path}">${opts.map((o) => `<option${o === val ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
const area = (label, path, val, ph = '') => `<label class="f">${label}<textarea data-p="${path}" placeholder="${esc(ph)}">${esc(val)}</textarea></label>`;
function renderEdit() {
  const j = draft, c = j.customer; setBar(true, 'Cancel');
  const units = j.units.map((u, i) => `<div class="unit"><div class="row between"><h3 style="font-size:16px">Unit ${i + 1}</h3>${j.units.length > 1 ? `<button class="btn danger small" type="button" data-rmunit="${i}">Remove</button>` : ''}</div>
    <div class="g2">${field('Room or location', `units.${i}.room`, u.room, 'text', 'placeholder="Main bedroom"')}${field('Brand', `units.${i}.brand`, u.brand, 'text', 'placeholder="Daikin"')}
    ${field('Indoor model', `units.${i}.indoorModel`, u.indoorModel, 'text', 'autocapitalize="characters"')}${field('Indoor serial', `units.${i}.indoorSerial`, u.indoorSerial, 'text', 'autocapitalize="characters"')}
    ${field('Outdoor model', `units.${i}.outdoorModel`, u.outdoorModel, 'text', 'autocapitalize="characters"')}${field('Outdoor serial', `units.${i}.outdoorSerial`, u.outdoorSerial, 'text', 'autocapitalize="characters"')}</div>
    ${area('Condition notes', `units.${i}.notes`, u.notes, 'Mould on coil, fan barrel dirty, drain slow')}</div>`).join('');
  const unitPick = j.units.length > 1 ? `<label class="f" style="max-width:240px">New photos are for<select id="phUnit"><option value="">All units</option>${j.units.map((u, i) => `<option value="${i + 1}"${String(view.phUnit || '') === String(i + 1) ? ' selected' : ''}>Unit ${i + 1}${u.room ? ' · ' + esc(u.room) : ''}</option>`).join('')}</select></label>` : '';
  const photos = j.photos.length ? `<div class="ph-grid">${j.photos.map((p, i) => `<figure class="ph"><img data-pid="${esc(p.pid)}" alt="${esc(p.tag)} photo"><span class="t ${esc(p.tag)}">${esc(p.tag)}</span>${p.unit ? `<span class="u">Unit ${esc(p.unit)}</span>` : ''}<button type="button" class="x" data-rmph="${i}" aria-label="Remove photo">✕</button></figure>`).join('')}</div>` : '<p class="note">Take photos, or pick them from your library or Files.</p>';
  app.innerHTML = `
  ${view.leave ? `<div class="confirm"><b>Leave without saving?</b><span class="note">Your changes to this job will be lost.</span><div class="row"><button class="btn danger" type="button" data-act="leaveyes">Leave</button><button class="btn ghost" type="button" data-act="leaveno">Keep editing</button></div></div>` : ''}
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
    <p class="note">Photos are kept on this phone and uploaded to OneDrive when you have signal. Shoot before and after from the same angle.</p>
    ${unitPick}
    <div class="addph">${['Before', 'After', 'Other'].map((t) => `<label class="${t}">+ ${t}<input type="file" data-tag="${t}" accept="image/*" multiple aria-label="Add ${t} photos"></label>`).join('')}</div>
    <p class="status" id="phStatus" role="status" aria-live="polite"></p>
    ${photos}</div>
  <div class="card"><h2>Notes</h2>
    ${area('Work done', 'workDone', j.workDone, 'Covers off, coil and fan barrel washed, filters cleaned, tested')}
    ${area('Issues found', 'issues', j.issues, 'Heavy mould on fan barrel, drain line partly blocked')}
    ${area('Recommended', 'recommend', j.recommend, 'Clean again in 12 months')}</div>
  <div class="savebar"><div class="row"><span class="status" id="saveStatus" role="status" aria-live="polite">${dirty ? 'Not saved yet' : ''}</span><button class="btn" type="button" data-act="save" ${busy ? 'disabled' : ''}>${busy ? 'Adding photos…' : 'Save job'}</button></div></div>`;
  app.querySelectorAll('[data-p]').forEach((el) => el.addEventListener('input', () => { setPath(draft, el.dataset.p, el.value); markDirty(); }));
  app.querySelectorAll('input[type=file][data-tag]').forEach((el) => el.addEventListener('change', () => addPhotos(el)));
  const pu = $('#phUnit'); if (pu) pu.addEventListener('change', () => { view.phUnit = pu.value; });
  fillPhotos(j);
}
function setPath(o, path, v) { const k = path.split('.'); let t = o; for (let i = 0; i < k.length - 1; i++) t = t[k[i]]; t[k[k.length - 1]] = v; }
function markDirty() { dirty = true; const s = $('#saveStatus'); if (s && !s.textContent) s.textContent = 'Not saved yet'; }

function renderSettings() {
  setBar(true, 'Done');
  let acct = ''; try { acct = JSON.parse(store.get('zs.account') || 'null')?.name || ''; } catch (e) {}
  app.innerHTML = `
  <div class="card"><h2>OneDrive</h2>
    ${!clientId() ? `<p class="note">Paste the Application (client) ID from your Microsoft app registration. The setup steps are in the README on GitHub.</p>
      <label class="f">Application (client) ID<input id="cid" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000"></label>
      <div class="row"><button class="btn" type="button" data-act="savecid">Save ID</button></div>`
    : signedIn() ? `<p>Signed in${acct ? ' as <b>' + esc(acct) + '</b>' : ''}. Jobs save to <b>OneDrive › Apps › ZapSquad Jobs › ${esc(CFG.jobsFolder)}</b>.</p>
      <div class="row"><button class="btn ghost" type="button" data-act="pull">Load jobs from OneDrive</button><button class="btn ghost" type="button" data-act="syncnow">Upload now</button></div>
      <p class="status" id="setStatus" role="status" aria-live="polite"></p>
      <div class="row"><button class="btn danger small" type="button" data-act="signout">Sign out</button></div>`
    : `<p class="note">Sign in with the Microsoft account that has your OneDrive. The app can only see its own folder (Apps › ZapSquad Jobs), not the rest of your OneDrive.</p>
      <div class="row"><button class="btn sun" type="button" data-act="signin">Sign in to OneDrive</button></div>`}
    ${clientId() && !CFG.clientId ? `<p class="note">App ID saved on this device only. <button class="btn ghost small" type="button" data-act="clearcid">Change ID</button></p>` : ''}
    <p class="note">Redirect address to use in your app registration: <code>${esc(REDIRECT)}</code></p></div>
  <div class="card"><h2>Phone storage</h2>
    <p class="note">Photos stay on this phone until they're uploaded. Once a job is on OneDrive you can remove its photos from the phone; they reload from OneDrive when you open the job.</p>
    <div class="row"><button class="btn ghost" type="button" data-act="free">Free up phone space</button></div>
    <p class="status" id="freeStatus" role="status" aria-live="polite"></p></div>`;
}
function render() {
  if (view.name === 'edit' && draft) renderEdit();
  else if (view.name === 'detail') renderDetail();
  else if (view.name === 'settings') renderSettings();
  else renderList();
}

/* ───────── save / delete ───────── */
async function saveJob() {
  if (busy) return;
  const j = JSON.parse(JSON.stringify(draft)); j.updatedAt = Date.now(); j.synced = false;
  const old = jobs.find((x) => x.id === j.id);
  for (const p of old?.photos || []) if (!j.photos.some((q) => q.pid === p.pid)) { delBlob(p.pid).catch(() => {}); if (p.uploaded && j.folder && signedIn()) graph(itemUrl(jobPath(j, 'Photos/' + p.name)), { method: 'DELETE' }).catch(() => {}); }
  await saveLocal(j); dirty = false; await refresh(); go({ name: 'detail', id: j.id }); syncAll();
}
async function deleteJob() {
  const j = jobs.find((x) => x.id === view.id); if (!j) return;
  if (j.folder && j.synced) {
    try { const r = await graph(itemUrl(jobPath(j)), { method: 'DELETE' }); if (!r.ok && r.status !== 404) throw new Error(); }
    catch (e) { view.confirmDel = false; renderDetail(); const s = $('#outStatus'); s.textContent = "Couldn't remove it from OneDrive. Check your connection and sign-in, then try again."; s.className = 'status err'; return; }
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
  (j.units || []).forEach((u, i) => { L.push('', `Unit ${i + 1}${u.room ? ' (' + u.room + ')' : ''}`); [['Brand', u.brand], ['Indoor model', u.indoorModel], ['Indoor serial', u.indoorSerial], ['Outdoor model', u.outdoorModel], ['Outdoor serial', u.outdoorSerial], ['Notes', u.notes]].forEach(([k, v]) => { if (v) L.push(`  ${k}: ${v}`); }); });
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
  (j.units || []).forEach((u, i) => { y += 2; h2(`Unit ${i + 1}${u.room ? ' · ' + u.room : ''}`); row('Brand', u.brand); row('Indoor model', u.indoorModel); row('Indoor serial', u.indoorSerial); row('Outdoor model', u.outdoorModel); row('Outdoor serial', u.outdoorSerial); row('Condition', u.notes); });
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
    let where = 'not saved to OneDrive (sign in to save it there)';
    if (signedIn() && navigator.onLine) {
      try { if (!j.synced) await syncJob(j); await upload(jobPath(j, 'Report.pdf'), blob, 'application/pdf'); j.reportSaved = true; await saveLocal(j); where = "saved in the job's OneDrive folder"; }
      catch (e) { where = "couldn't be saved to OneDrive just now"; }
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
    const r = await graph(itemUrl(jobPath(j, 'Report.pdf'), '/createLink'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'view', scope: 'anonymous' }) });
    if (!r.ok) throw new Error(); const link = (await r.json()).link.webUrl;
    try { await navigator.clipboard.writeText(link); s.textContent = 'View-only link to the report copied. Anyone with the link can open it.'; s.className = 'status ok'; }
    catch (e) { const box = $('#sumBox'); box.hidden = false; box.value = link; box.select(); s.textContent = 'Copy the link below.'; s.className = 'status'; }
  } catch (e) { s.textContent = "Couldn't make a link. Make the PDF report first, while signed in."; s.className = 'status err'; }
}
async function copySummary() {
  const j = jobs.find((x) => x.id === view.id), s = $('#outStatus'), t = summaryText(j);
  try { await navigator.clipboard.writeText(t); s.textContent = 'Summary copied.'; s.className = 'status ok'; }
  catch (e) { const box = $('#sumBox'); box.hidden = false; box.value = t; box.select(); s.textContent = 'Select the text below and copy it.'; s.className = 'status'; }
}
async function freeSpace() {
  const s = $('#freeStatus'); let n = 0;
  for (const j of await allLocal()) { if (!j.synced) continue; for (const p of j.photos || []) if (p.uploaded && await getBlob(p.pid)) { await delBlob(p.pid); urlCache.delete(p.pid); n++; } }
  s.textContent = `Removed ${n} uploaded photo${n === 1 ? '' : 's'} from this phone. They're still in OneDrive.`; s.className = 'status ok';
}

/* ───────── events ───────── */
app.addEventListener('click', async (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.dataset.open) return go({ name: 'detail', id: t.dataset.open });
  if (t.dataset.filter) { filter = t.dataset.filter; return renderList(); }
  if (t.dataset.rmunit) { draft.units.splice(+t.dataset.rmunit, 1); markDirty(); return renderEdit(); }
  if (t.dataset.rmph) { draft.photos.splice(+t.dataset.rmph, 1); markDirty(); return renderEdit(); }
  switch (t.dataset.act) {
    case 'new': draft = blankJob(); dirty = false; view = { name: 'edit' }; renderEdit(); scrollTo(0, 0); break;
    case 'edit': { const j = jobs.find((x) => x.id === view.id); draft = JSON.parse(JSON.stringify(j)); if (!draft.units?.length) draft.units = [blankUnit()]; draft.photos = draft.photos || []; draft.customer = Object.assign({ name: '', phone: '', email: '', address: '', suburb: '' }, draft.customer || {}); dirty = false; view = { name: 'edit', id: j.id }; renderEdit(); scrollTo(0, 0); break; }
    case 'addunit': draft.units.push(blankUnit()); markDirty(); renderEdit(); break;
    case 'save': saveJob(); break;
    case 'leaveyes': dirty = false; view.leave = false; backBtn.click(); break;
    case 'leaveno': view.leave = false; renderEdit(); break;
    case 'pdf': outPDF(t); break;
    case 'link': copyLink(); break;
    case 'copy': copySummary(); break;
    case 'del': view.confirmDel = true; renderDetail(); break;
    case 'delno': view.confirmDel = false; renderDetail(); break;
    case 'delyes': deleteJob(); break;
    case 'signin': signIn(); break;
    case 'signout': signOut(); break;
    case 'settings': go({ name: 'settings' }); break;
    case 'savecid': { const v = ($('#cid').value || '').trim(); if (/^[0-9a-f-]{36}$/i.test(v)) { store.set('zs.clientId', v); renderSettings(); updateSync(); } else { $('#cid').setAttribute('aria-invalid', 'true'); $('#cid').focus(); } break; }
    case 'clearcid': store.del('zs.clientId'); signOut(); renderSettings(); break;
    case 'pull': pullFromOneDrive($('#setStatus')); break;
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
  await finishSignIn();
  jobs = await allLocal(); render(); updateSync();
  if (signedIn() && navigator.onLine) {
    try { const r = await graph('/me?$select=displayName'); if (r.ok) store.set('zs.account', JSON.stringify({ name: (await r.json()).displayName || '' })); } catch (e) {}
    syncAll();
  }
})();
})();
