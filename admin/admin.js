/* OfferGari Admin Panel — vanilla JS, no build step. Talks to /api/admin/* with an ADMIN JWT. */
(() => {
  'use strict';

  const API = (window.OG_API || '').replace(/\/$/, '');
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmtDate = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

  let token = localStorage.getItem('og_admin_token') || '';
  let view = 'dashboard';
  let refreshTimer = null;
  const state = { driverStatus: 'pending', passStatus: 'PENDING', vcStatus: 'PENDING', prStatus: 'PENDING', landmarks: [], zones: [] };
  const DOC_NAMES = { DL: 'Driving Licence', RC: 'Vehicle RC', ID: 'Aadhaar / Voter ID', VEHICLE: 'Vehicle photo', SELFIE: 'Selfie' };
  const VSTATUS = {
    APPROVED: '<span class="tag green">verified</span>',
    PENDING: '<span class="tag yellow">docs submitted</span>',
    REJECTED: '<span class="tag red">rejected</span>',
    NOT_SUBMITTED: '<span class="tag">docs missing</span>',
  };

  /** Fetch an admin-only image with the JWT and return an object URL. */
  async function authImage(path) {
    const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Could not load image');
    return URL.createObjectURL(await res.blob());
  }

  /* ------------------------------ helpers ------------------------------ */

  async function api(method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) {
      if (path !== '/api/auth/login') logout();
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function toast(msg, err = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (err ? ' err' : '');
    clearTimeout(t._h);
    t._h = setTimeout(() => (t.className = 'toast'), 2800);
  }

  const debounce = (fn, ms = 300) => {
    let h;
    return (...a) => {
      clearTimeout(h);
      h = setTimeout(() => fn(...a), ms);
    };
  };

  function table(el, headers, rows, emptyText = 'Nothing here yet') {
    el.innerHTML =
      `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>` +
      `<tbody>${rows.length ? rows.join('') : `<tr><td class="empty" colspan="${headers.length}">${emptyText}</td></tr>`}</tbody>`;
  }

  /** Simple form modal. fields: [{name,label,type,value,options,required,step}] -> resolves with values or null */
  function modal(title, bodyHtml, okText = 'Save') {
    const dlg = $('#modal');
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal-ok').textContent = okText;
    dlg.showModal();
    return new Promise((resolve) => {
      dlg.addEventListener(
        'close',
        () => resolve(dlg.returnValue === 'ok' ? $('#modal-form') : dlg.returnValue === 'rejected' ? 'rejected' : null),
        { once: true }
      );
    });
  }

  const passTag = (d) => {
    if (!d.passExpiryDate) return '<span class="tag red">none</span>';
    const left = new Date(d.passExpiryDate) - Date.now();
    if (left <= 0) return `<span class="tag red">expired ${fmtDate(d.passExpiryDate)}</span>`;
    const days = Math.ceil(left / 86400000);
    return `<span class="tag ${days <= 2 ? 'yellow' : 'green'}">${days}d • ${fmtDate(d.passExpiryDate)}</span>`;
  };

  /* ------------------------------- auth -------------------------------- */

  function showApp(loggedIn) {
    $('#login-view').classList.toggle('hidden', loggedIn);
    $('#app-view').classList.toggle('hidden', !loggedIn);
    if (loggedIn) go(view);
  }

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    $('#login-error').textContent = '';
    try {
      const res = await api('POST', '/api/auth/login', { phone: f.get('phone'), password: f.get('password'), role: 'ADMIN' });
      if (res.user.role !== 'ADMIN') throw new Error('This account is not an admin');
      token = res.token;
      localStorage.setItem('og_admin_token', token);
      showApp(true);
    } catch (err) {
      $('#login-error').textContent = err.message;
    }
  });

  function logout() {
    token = '';
    localStorage.removeItem('og_admin_token');
    clearInterval(refreshTimer);
    showApp(false);
  }
  $('#logout').addEventListener('click', logout);

  /** Admin changes their own password (current password required). */
  $('#change-pw').addEventListener('click', async () => {
    const form = await modal(
      'Change my password',
      `<label>Current password<input name="current" type="password" required autocomplete="current-password"></label>
       <label>New password (min 6 characters)<input name="next" type="password" required minlength="6" autocomplete="new-password"></label>
       <label>Confirm new password<input name="confirm" type="password" required minlength="6" autocomplete="new-password"></label>`,
      'Change password'
    );
    if (!form || form === 'rejected') return;
    const f = new FormData(form);
    if (String(f.get('next')).length < 6) return toast('New password must be at least 6 characters', true);
    if (f.get('next') !== f.get('confirm')) return toast('New passwords do not match', true);
    try {
      await api('POST', '/api/auth/change-password', { currentPassword: f.get('current'), newPassword: f.get('next') });
      toast('Password changed. Use the new password next time you log in.');
    } catch (e) {
      toast(e.message, true);
    }
  });

  /* ----------------------------- navigation ---------------------------- */

  const TITLES = {
    support: 'Feedback & Support',
    dashboard: 'Dashboard',
    drivers: 'Driver approvals & passes',
    passes: 'Subscription pass requests',
    pricing: 'Prices: recharge passes, city fares, outstation',
    referrals: 'Referrals',
    coupons: 'Partner coupons for riders',
    vehicles: 'Vehicle change requests',
    places: 'New place requests',
    settings: 'Payment & support settings',
    users: 'Users, blocks & penalties',
    landmarks: 'Zones & landmarks',
    routes: 'Toto sharing routes',
    rides: 'Rides',
    feedback: 'Rider feedback about drivers',
    apk: 'Android app (APK) releases',
    banners: 'Ad banners (rider home screen)',
  };
  const LOADERS = {
    support: loadSupport,
    dashboard: loadDashboard,
    drivers: loadDrivers,
    passes: loadPasses,
    pricing: loadPricing,
    referrals: loadReferrals,
    coupons: loadCoupons,
    vehicles: loadVehicleChanges,
    places: loadPlaceRequests,
    settings: loadSettings,
    users: loadUsers,
    landmarks: loadLandmarks,
    routes: loadRoutes,
    rides: loadRides,
    feedback: loadFeedback,
    apk: loadApk,
    banners: loadBanners,
  };

  function go(v) {
    view = v;
    $$('#nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === v));
    $$('main section').forEach((s) => s.classList.toggle('hidden', s.dataset.section !== v));
    $('#view-title').textContent = TITLES[v];
    $('#sidebar').classList.remove('open');
    refresh();
    clearInterval(refreshTimer);
    if (v === 'dashboard' || v === 'rides') refreshTimer = setInterval(refresh, 15000);
  }

  async function refresh() {
    try {
      await LOADERS[view]();
      $('#last-refresh').textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN');
    } catch (e) {
      toast(e.message, true);
    }
  }

  $('#nav').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view]');
    if (a) go(a.dataset.view);
  });
  $('#menu-btn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

  /* ------------------------------ dashboard ---------------------------- */

  /** "+3 vs yesterday" / "-₹120 vs yesterday" */
  function vsYesterday(now, before, money) {
    const d = now - before;
    if (!d) return '<span class="sub">same as yesterday</span>';
    const txt = (d > 0 ? '+' : '−') + (money ? '₹' + Math.abs(d).toLocaleString('en-IN') : Math.abs(d));
    return `<span class="sub"><span class="${d > 0 ? 'up' : 'down'}">${txt}</span> vs yesterday</span>`;
  }

  function renderToday(s) {
    const t = s.today || {};
    const y = s.yesterday || {};
    const days = s.last7 || [];
    const max = Math.max(1, ...days.map((d) => d.revenue));
    const dayName = (day, i) => (i === days.length - 1 ? 'Today' : new Date(day + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }));
    const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
    const week = days
      .map(
        (d, i) => `<div class="d ${i === days.length - 1 ? 'now' : ''}" title="${esc(d.day)}: ${d.completed} rides, ${money(d.revenue)}">
          <span class="val">${d.revenue ? money(d.revenue) : ''}</span>
          <i class="bar ${d.revenue ? '' : 'zero'}" style="height:${d.revenue ? Math.max(4, (d.revenue / max) * 70) : 3}%"></i>
          <span class="lbl">${dayName(d.day, i)}</span></div>`
      )
      .join('');
    $('#today').innerHTML = `
      <div class="tcard"><small>Rides today</small><b>${t.completed || 0}</b>${vsYesterday(t.completed || 0, y.completed || 0)}</div>
      <div class="tcard"><small>Trip value today</small><b>${money(t.revenue)}</b>${vsYesterday(t.revenue || 0, y.revenue || 0, true)}
        <span class="sub">Fares riders paid drivers</span></div>
      <div class="tcard click" data-go="passes"><small>Pass income today</small><b>${money(t.passIncome)}</b>
        <span class="sub">${t.passCount || 0} pass${t.passCount === 1 ? '' : 'es'} approved${s.pendingPasses ? ` • <span class="down">${s.pendingPasses} waiting</span>` : ''}</span></div>
      <div class="tcard ${s.newFeedback ? 'alert' : 'click'}" data-go="feedback"><small>New complaints</small><b>${s.newFeedback || 0}</b>
        <span class="sub">${s.newFeedback ? 'Tap to review' : 'All clear'}</span></div>
      <div class="tcard"><small>Cancelled today</small><b>${t.cancelled || 0}</b>${vsYesterday(t.cancelled || 0, y.cancelled || 0)}
        <span class="sub">New users: ${t.newRiders || 0} riders, ${t.newDrivers || 0} drivers</span></div>
      <div class="tcard wide"><small>Last 7 days • trip value</small><div class="week">${week}</div></div>`;
  }

  $('#today').addEventListener('click', (e) => {
    const c = e.target.closest('[data-go]');
    if (c) go(c.dataset.go);
  });

  async function loadDashboard() {
    const s = await api('GET', '/api/admin/stats');
    renderToday(s);
    const cards = [
      ['Online drivers', s.onlineDrivers],
      ['Searching now', s.searching],
      ['Active trips', s.activeRides],
      ['Completed (24h)', s.completed24h],
      ['GMV (24h)', '₹' + s.gmv24h.toLocaleString('en-IN')],
      ['Cancelled (24h)', s.cancelled24h],
      ['Riders', s.riders],
      ['Drivers', s.drivers],
      ['Awaiting approval', s.pendingVerification, s.pendingVerification > 0],
      ['Pass requests', s.pendingPasses, s.pendingPasses > 0],
      ['Vehicle changes', s.vehicleChanges, s.vehicleChanges > 0],
      ['Place requests', s.pendingPlaces, s.pendingPlaces > 0],
      ['Scheduled rides', s.scheduledRides],
      ['Passes expired', s.expiredPasses],
      ['Pending penalties', s.penalties],
      ['Blocked users', s.blocked],
      ['Landmarks', s.landmarks],
    ];
    $('#stats').innerHTML = cards
      .map(([k, v, alert]) => `<div class="stat ${alert ? 'alert' : ''}"><small>${k}</small><b>${esc(v)}</b></div>`)
      .join('');
    $('#badge-drivers').textContent = s.pendingVerification || '';
    $('#badge-passes').textContent = s.pendingPasses || '';
    $('#badge-vehicles').textContent = s.vehicleChanges || '';
    $('#badge-places').textContent = s.pendingPlaces || '';
    $('#badge-feedback').textContent = s.newFeedback || '';
    $('#badge-support').textContent = s.openSupport || '';
    const { items } = await api('GET', '/api/admin/rides?status=active&limit=50');
    renderRides($('#live-rides'), items, 'No live rides right now');
  }

  /* ------------------------------- drivers ----------------------------- */

  async function loadDrivers() {
    const q = encodeURIComponent($('#driver-q').value.trim());
    const { items } = await api('GET', `/api/admin/drivers?status=${state.driverStatus}&q=${q}`);
    table(
      $('#drivers-table'),
      ['Driver', 'Vehicle', 'UPI', 'Status', 'Pass', 'Rating', 'Actions'],
      items.map(
        (d) => `<tr>
          <td><b>${esc(d.name)}</b>${d.partTime ? ` <span class="tag blue" title="Rider who also drives part-time">part-time${d.role === 'RIDER' ? ' • in rider mode' : ''}</span>` : ''}${d.helmetPledge ? ' <span class="small" title="Promised to carry 2 helmets">⛑️</span>' : ''}<br><span class="muted small">${esc(d.phone)} • joined ${fmtDate(d.createdAt)}</span></td>
          <td>${esc(d.vehicleType)}<br><span class="plate">${esc(d.vehicleNumber)}</span>${d.assignedRouteId ? `<br><span class="small muted">${esc(d.assignedRouteId.routeName)}</span>` : ''}</td>
          <td class="small">${esc(d.upiId)}</td>
          <td>${VSTATUS[d.verificationStatus] || VSTATUS.NOT_SUBMITTED}<br><span class="small muted">${d.documentCount || 0} doc(s)</span>
              ${d.isOnline ? '<span class="tag green">online</span>' : ''}${d.isBlocked ? '<span class="tag red">blocked</span>' : ''}</td>
          <td>${passTag(d)}</td>
          <td>★ ${Number(d.rating || 5).toFixed(1)}<br><span class="small muted">${d.totalRides} rides</span></td>
          <td><div class="actions">
            <button class="btn sm ${d.verificationStatus === 'PENDING' ? 'primary' : ''}" data-act="docs" data-id="${d._id}">📂 Review docs</button>
            ${d.isVerified ? `<button class="btn sm danger" data-act="verify" data-id="${d._id}" data-v="false">Unverify</button>` : ''}
            <button class="btn sm" data-act="extend" data-id="${d._id}" data-days="1">+1d</button>
            <button class="btn sm" data-act="extend" data-id="${d._id}" data-days="7">+7d</button>
            <button class="btn sm" data-act="extend" data-id="${d._id}" data-days="30">+30d</button>
            <button class="btn sm ${d.isBlocked ? 'ok' : 'danger'}" data-act="block" data-id="${d._id}" data-v="${!d.isBlocked}">${d.isBlocked ? 'Unblock' : 'Block'}</button>
          </div></td></tr>`
      ),
      'No drivers match'
    );
  }

  $('#driver-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.driverStatus = b.dataset.status;
    $$('#driver-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadDrivers();
  });
  $('#driver-q').addEventListener('input', debounce(loadDrivers));

  /** Document review: see every photo, then approve the driver or reject with a reason. */
  async function reviewDocs(id) {
    const { driver, documents, required } = await api('GET', `/api/admin/drivers/${id}/documents`);
    const urls = {};
    await Promise.all(documents.map(async (d) => (urls[d._id] = await authImage(`/api/admin/documents/${d._id}/image`).catch(() => ''))));
    const cards = [...new Set([...required, 'SELFIE', 'DL', 'RC', 'ID', 'VEHICLE'])]
      .filter((type) => required.includes(type) || documents.some((x) => x.type === type))
      .map((type) => {
        const d = documents.find((x) => x.type === type);
        const req = required.includes(type);
        if (!d) return `<div class="doc-card missing"><b>${DOC_NAMES[type]}</b><span class="tag ${req ? 'red' : ''}">${req ? 'missing (required)' : 'not uploaded'}</span></div>`;
        const tag = { PENDING: 'yellow', APPROVED: 'green', REJECTED: 'red' }[d.status];
        return `<div class="doc-card">
          <a href="${urls[d._id]}" target="_blank" rel="noopener"><img src="${urls[d._id]}" alt="${DOC_NAMES[type]}"></a>
          <b>${DOC_NAMES[type]}</b>
          <span><span class="tag ${tag}">${d.status.toLowerCase()}</span> <span class="small muted">${fmtDate(d.updatedAt)}</span></span>
          ${d.note ? `<span class="small" style="color:#fca5a5">${esc(d.note)}</span>` : ''}
          <label class="check small"><input type="checkbox" name="reject" value="${type}"> needs re-upload</label>
        </div>`;
      })
      .join('');
    const missing = required.filter((t) => !documents.some((d) => d.type === t));
    const form = await modal(
      `Documents • ${driver.name} (${driver.phone})`,
      `<p class="small muted">${driver.partTime ? '<span class="tag blue">part-time (rider who drives)</span> ' : ''}${esc(driver.vehicleType)} • <span class="plate">${esc(driver.vehicleNumber)}</span> • status: ${VSTATUS[driver.verificationStatus] || ''}</p>
       ${missing.length ? `<div class="warn-box">Missing required: ${missing.map((t) => DOC_NAMES[t]).join(', ')}</div>` : ''}
       ${documents.length ? '<label class="check small"><input type="checkbox" id="doc-reject-all"> Tick all: ask to re-upload every document</label>' : ''}
       <div class="doc-grid">${cards}</div>
       <label>Reason (shown to the driver if you reject)<textarea name="note" rows="2" placeholder="e.g. Driving licence photo is blurry, please re-upload"></textarea></label>
       <div class="actions"><button type="button" class="btn danger" id="doc-reject">✖ Reject / ask to re-upload</button></div>`,
      '✔ Approve driver'
    );
    Object.values(urls).forEach((u) => u && setTimeout(() => URL.revokeObjectURL(u), 60000));
    if (form === 'rejected') return;
    if (!form) return;
    if (missing.length && !confirm('Some required documents are missing. Approve anyway?')) return;
    await api('PATCH', `/api/admin/drivers/${id}/verify`, { isVerified: true });
    toast('Driver approved. They can go online now.');
    refresh();
  }

  // "Tick all" inside the review modal
  $('#modal-body').addEventListener('change', (e) => {
    if (e.target.id !== 'doc-reject-all') return;
    $$('#modal-body input[name=reject]').forEach((c) => (c.checked = e.target.checked));
  });

  // Reject button inside the review modal
  $('#modal-body').addEventListener('click', async (e) => {
    if (e.target.id !== 'doc-reject') return;
    const dlg = $('#modal');
    const note = $('#modal-body textarea[name=note]').value.trim();
    let rejectTypes = $$('#modal-body input[name=reject]:checked').map((c) => c.value);
    if (!note) return toast('Write a reason so the driver knows what to fix', true);
    if (!rejectTypes.length) {
      const all = $$('#modal-body input[name=reject]').map((c) => c.value);
      if (!confirm('No document is ticked. Ask the driver to re-upload ALL documents?')) return;
      rejectTypes = all;
    }
    const id = dlg.dataset.driverId;
    try {
      await api('POST', `/api/admin/drivers/${id}/reject`, { note, rejectTypes });
      dlg.close('rejected');
      toast(rejectTypes.length ? `Driver asked to re-upload ${rejectTypes.length} document(s)` : 'Driver asked to fix documents');
      refresh();
    } catch (err) {
      toast(err.message, true);
    }
  });

  /* --------------------------- vehicle changes ------------------------- */

  async function loadVehicleChanges() {
    const { items } = await api('GET', `/api/admin/vehicle-changes?status=${state.vcStatus}`);
    table(
      $('#vc-table'),
      ['Requested', 'Driver', 'Current', 'New', 'RC photo', 'Reason', 'Actions'],
      items.map((r) => {
        const d = r.driverId || {};
        return `<tr>
          <td>${fmtDate(r.createdAt)}</td>
          <td><b>${esc(d.name)}</b><br><span class="muted small">${esc(d.phone)}</span></td>
          <td>${esc(r.fromType)}<br><span class="plate">${esc(r.fromNumber)}</span></td>
          <td><b>${esc(r.vehicleType)}</b><br><span class="plate">${esc(r.vehicleNumber)}</span></td>
          <td>${r.hasRc ? `<button class="btn sm" data-act="vc-rc" data-id="${r._id}">View RC</button>` : '<span class="muted small">none</span>'}</td>
          <td class="small">${esc(r.reason) || '—'}</td>
          <td>${r.status === 'PENDING'
            ? `<div class="actions"><button class="btn sm ok" data-act="vc-approve" data-id="${r._id}">Approve</button>
               <button class="btn sm danger" data-act="vc-reject" data-id="${r._id}">Reject</button></div>`
            : `<span class="tag ${r.status === 'APPROVED' ? 'green' : 'red'}">${r.status.toLowerCase()}</span>${r.note ? `<br><span class="small muted">${esc(r.note)}</span>` : ''}`}</td></tr>`;
      }),
      'No requests'
    );
  }

  $('#vc-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.vcStatus = b.dataset.status;
    $$('#vc-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadVehicleChanges();
  });

  /* ---------------------------- place requests ------------------------- */

  async function loadPlaceRequests() {
    const { items } = await api('GET', `/api/admin/place-requests?status=${state.prStatus}`);
    state.placeRequests = items;
    if (!state.zones.length) state.zones = (await api('GET', '/api/landmarks/zones').catch(() => ({ zones: [] }))).zones;
    table(
      $('#pr-table'),
      ['Requested', 'Place', 'Area', 'Location', 'Votes', 'By', 'Actions'],
      items.map((r) => {
        const by = (r.requestedBy || [])
          .slice(0, 3)
          .map((x) => `${esc(x.userId?.name || '?')} <span class="muted">(${esc((x.role || '').toLowerCase())})</span>`)
          .join('<br>');
        const map = `https://www.google.com/maps?q=${r.lat},${r.lng}`;
        return `<tr>
          <td class="small">${fmtDate(r.createdAt)}</td>
          <td><b>${esc(r.name)}</b>${r.note ? `<br><span class="small muted">${esc(r.note)}</span>` : ''}</td>
          <td class="small">${esc(r.zone) || '—'}</td>
          <td class="small"><a href="${map}" target="_blank" rel="noopener">${r.lat.toFixed(5)}, ${r.lng.toFixed(5)} ↗</a></td>
          <td><b>${r.votes}</b></td>
          <td class="small">${by}${r.requestedBy.length > 3 ? `<br>+${r.requestedBy.length - 3} more` : ''}</td>
          <td>${r.status === 'PENDING'
            ? `<div class="actions"><button class="btn sm ok" data-act="pr-approve" data-id="${r._id}">Review &amp; add</button>
               <button class="btn sm danger" data-act="pr-reject" data-id="${r._id}">Reject</button></div>`
            : `<span class="tag ${r.status === 'APPROVED' ? 'green' : 'red'}">${r.status === 'APPROVED' ? 'added' : 'rejected'}</span>${r.reviewNote ? `<br><span class="small muted">${esc(r.reviewNote)}</span>` : ''}`}</td></tr>`;
      }),
      'No place requests'
    );
  }

  async function approvePlace(id) {
    const r = (state.placeRequests || []).find((x) => x._id === id);
    if (!r) return;
    const zones = (state.zones || []).map((z) => `<option value="${esc(z)}">`).join('');
    const form = await modal(
      'Add requested place',
      `<p class="small muted">Check the pin on <a href="https://www.google.com/maps?q=${r.lat},${r.lng}" target="_blank" rel="noopener">Google Maps ↗</a>, correct the name, choose a zone.</p>
       <datalist id="pr-zones">${zones}</datalist>
       <label>Zone<input name="zone" list="pr-zones" required value="${esc(r.zone)}" placeholder="Newtown Action Area I"></label>
       <div class="grid2">
         <label>Name (English)<input name="name" required value="${esc(r.name)}"></label>
         <label>নাম (বাংলা)<input name="bnName" value="${esc(r.bnName)}"></label>
       </div>
       <div class="grid2">
         <label>Latitude<input name="lat" type="number" step="any" required value="${r.lat}"></label>
         <label>Longitude<input name="lng" type="number" step="any" required value="${r.lng}"></label>
       </div>
       <label class="check"><input type="checkbox" name="isPopular"> Popular (quick chip)</label>`
    );
    if (!form) return;
    const f = new FormData(form);
    await api('POST', `/api/admin/place-requests/${id}/approve`, {
      zone: f.get('zone'),
      name: f.get('name'),
      bnName: f.get('bnName'),
      lat: Number(f.get('lat')),
      lng: Number(f.get('lng')),
      isPopular: f.get('isPopular') === 'on',
    });
    toast('Place added — requesters notified');
    loadPlaceRequests();
  }

  /* ---------------------------- rider feedback --------------------------- */

  const FB_TAGS = {
    NO_HELMET: ['No helmet given', 'red'],
    NOT_CLEAN: ['Vehicle not clean', 'red'],
    RUDE: ['Driver was rude', 'red'],
    RASH_DRIVING: ['Rash / unsafe driving', 'red'],
    LATE: ['Came late', 'yellow'],
    EXTRA_MONEY: ['Asked for extra money', 'red'],
    WRONG_ROUTE: ['Wrong / long route', 'yellow'],
    PHONE_WHILE_DRIVING: ['Phone while driving', 'red'],
    SMOKING_ALCOHOL: ['Smoking / alcohol smell', 'red'],
    VEHICLE_DIFFERENT: ['Different vehicle / number', 'red'],
    GOOD_DRIVING: ['Safe, smooth driving', 'green'],
    POLITE: ['Polite driver', 'green'],
    CLEAN_VEHICLE: ['Clean vehicle', 'green'],
    ON_TIME: ['On time', 'green'],
  };
  state.fbStatus = 'NEW';
  state.fbProblem = '1';
  const stars = (n) => (n ? `<span class="stars" title="${n} of 5">${'★'.repeat(n)}<span class="muted">${'★'.repeat(5 - n)}</span></span>` : '<span class="muted small">not rated</span>');

  async function loadFeedback() {
    const qs = new URLSearchParams({ status: state.fbStatus, problem: state.fbProblem, q: $('#fb-q').value.trim() });
    const { items } = await api('GET', `/api/admin/feedback?${qs}`);
    state.feedback = items;
    table(
      $('#fb-table'),
      ['When', 'Rating', 'Feedback', 'Rider', 'Driver', 'Trip', 'Status'],
      items.map((f) => {
        const tags = (f.tags || []).map((t) => `<span class="tag ${(FB_TAGS[t] || [])[1] || ''}">${esc((FB_TAGS[t] || [t])[0])}</span>`).join(' ');
        const r = f.ride || {};
        return `<tr>
          <td class="small">${fmtDate(f.createdAt)}</td>
          <td>${stars(f.rating)}</td>
          <td style="max-width:340px">${tags || ''}${f.comment ? `<div class="small" style="margin-top:6px;white-space:pre-wrap">"${esc(f.comment)}"</div>` : ''}</td>
          <td class="small"><b>${esc(f.rider?.name)}</b><br>${esc(f.rider?.phone)}</td>
          <td class="small"><b>${esc(f.driver?.name)}</b><br>${esc(f.driver?.phone)}<br>${esc(f.driver?.vehicleNumber)}</td>
          <td class="small">${esc(r.pickup)} → ${esc(r.drop)}<br>${esc(r.vehicleType)}${r.serviceType === 'PARCEL' ? ' • parcel' : ''} • ₹${esc(r.fare)} • ${esc(r.paymentMode)}${r.distanceKm ? ` • ${esc(r.distanceKm)} km` : ''}<br><span class="muted">${fmtDate(r.startedAt)} – ${fmtDate(r.completedAt)}</span></td>
          <td>${
            f.status === 'NEW'
              ? `<button class="btn sm ok" data-act="fb-review" data-id="${f._id}">Mark reviewed</button>`
              : `<span class="tag green">reviewed</span>${f.adminNote ? `<br><span class="small muted">${esc(f.adminNote)}</span>` : ''}<br><span class="small muted">${fmtDate(f.reviewedAt)}</span>`
          }</td></tr>`;
      }),
      'No feedback here'
    );
    if (state.fbStatus === 'NEW' && state.fbProblem === '1' && !$('#fb-q').value.trim()) $('#badge-feedback').textContent = items.length || '';
  }

  $('#fb-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.fbStatus = b.dataset.status;
    state.fbProblem = b.dataset.problem;
    $$('#fb-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadFeedback();
  });
  $('#fb-q').addEventListener('input', debounce(() => loadFeedback()));

  $('#pr-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.prStatus = b.dataset.status;
    $$('#pr-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadPlaceRequests();
  });

  /* ------------------------------ settings ----------------------------- */

  async function loadSettings() {
    const { settings } = await api('GET', '/api/admin/settings');
    const f = $('#settings-form');
    f.companyUpiId.value = settings.companyUpiId || '';
    f.companyUpiName.value = settings.companyUpiName || '';
    f.supportWhatsApp.value = (settings.supportWhatsApp || '').replace(/^91/, '');
    $('#settings-warn').classList.toggle('hidden', !/^offerga(d|r)i@upi$/i.test(settings.companyUpiId || ''));
  }

  $('#settings-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      await api('PUT', '/api/admin/settings', {
        companyUpiId: f.companyUpiId.value.trim(),
        companyUpiName: f.companyUpiName.value.trim(),
        supportWhatsApp: f.supportWhatsApp.value.trim(),
      });
      $('#settings-saved').textContent = 'Saved ' + new Date().toLocaleTimeString('en-IN');
      toast('Settings saved. The app uses them right away.');
      loadSettings();
    } catch (err) {
      toast(err.message, true);
    }
  });

  /* ---------------------------- pass requests -------------------------- */

  async function loadPasses() {
    const { items } = await api('GET', `/api/admin/pass-requests?status=${state.passStatus}`);
    table(
      $('#passes-table'),
      ['Submitted', 'Driver', 'Plan', 'Amount', 'UTR', 'Current pass', 'Actions'],
      items.map((p) => {
        const d = p.driverId || {};
        return `<tr>
          <td>${fmtDate(p.createdAt)}</td>
          <td><b>${esc(d.name)}</b><br><span class="muted small">${esc(d.phone)} • <span class="plate">${esc(d.vehicleNumber)}</span></span></td>
          <td>${planName(p.plan)}${p.vehicleType ? `<br><span class="muted small">${esc(VT_NAMES[p.vehicleType] || p.vehicleType)}</span>` : ''}</td>
          <td><b>₹${p.amount}</b></td>
          <td><code>${esc(p.utr)}</code></td>
          <td>${passTag(d)}</td>
          <td>${p.status === 'PENDING'
            ? `<div class="actions"><button class="btn sm ok" data-act="pass-approve" data-id="${p._id}">Approve</button>
               <button class="btn sm danger" data-act="pass-reject" data-id="${p._id}">Reject</button></div>`
            : `<span class="tag ${p.status === 'APPROVED' ? 'green' : 'red'}">${p.status.toLowerCase()}</span>`}</td></tr>`;
      }),
      'No requests'
    );
  }

  $('#pass-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.passStatus = b.dataset.status;
    $$('#pass-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadPasses();
  });

  /* ------------------------------- prices ------------------------------ */

  const PASS_ORDER = ['SHIFT4', 'DAY', 'WEEK', 'MONTH'];
  const VT_NAMES = {
    E_BIKE: 'E-Bike', BIKE: 'Bike', TOTO_SHARING: 'Toto Sharing', TOTO_PERSONAL: 'Toto Personal', TOTO_GOODS: 'Toto Goods',
    AUTO: 'Auto', CAB: 'Cab Non AC', CAB_AC: 'Cab AC', CAB_XL: 'Cab XL', MARUTI_FULL: 'Maruti (full)', MOTORVAN_FULL: 'Motor Van (full)',
  };
  const planName = (k) => ({ SHIFT4: '4 hours', DAY: '24 hours', WEEK: '7 days', MONTH: '30 days' })[k] || k;
  const num = (name, value, step = 1) => `<input type="number" class="num" name="${name}" value="${esc(value)}" min="0" step="${step}" required />`;

  async function loadPricing() {
    const { pricing, groups, kinds } = await api('GET', '/api/admin/pricing');
    const p = pricing;
    $('#price-pass').innerHTML =
      `<thead><tr><th>Vehicle</th>${PASS_ORDER.map((k) => `<th>${esc(kinds[k].label)} (₹)</th>`).join('')}</tr></thead><tbody>` +
      Object.entries(groups)
        .map(([g, info]) => `<tr><td><b>${esc(info.label)}</b><br><span class="muted small">${info.types.map((t) => esc(VT_NAMES[t] || t)).join(', ')}</span></td>` +
          PASS_ORDER.map((k) => `<td>${num(`pass.${g}.${k}`, p.passPrices[g][k])}</td>`).join('') + '</tr>')
        .join('') + '</tbody>';
    const dr = p.driverRates || {};
    const pair = (a, b) => `<div class="minmax">${a}<span>–</span>${b}</div>`;
    $('#price-city').innerHTML =
      '<thead><tr><th>Vehicle</th><th>Base fare (₹)</th><th>Per km (₹)</th><th>Minimum fare (₹)</th><th title="Driver rate card slider limits">Driver base min – max (₹)</th><th title="Driver rate card slider limits">Driver per km min – max (₹)</th></tr></thead><tbody>' +
      Object.entries(p.cityRates)
        .map(([vt, r]) => {
          const l = dr[vt] || {};
          return `<tr><td><b>${esc(VT_NAMES[vt] || vt)}</b></td><td>${num(`city.${vt}.base`, r.base, 0.5)}</td><td>${num(`city.${vt}.perKm`, r.perKm, 0.5)}</td><td>${num(`city.${vt}.min`, r.min, 0.5)}</td>` +
            `<td>${pair(num(`drv.${vt}.minBase`, l.minBase, 0.5), num(`drv.${vt}.maxBase`, l.maxBase, 0.5))}</td><td>${pair(num(`drv.${vt}.minPerKm`, l.minPerKm, 0.5), num(`drv.${vt}.maxPerKm`, l.maxPerKm, 0.5))}</td></tr>`;
        })
        .join('') + '</tbody>';
    const ol = p.outstation.limits || {};
    $('#price-out').innerHTML =
      '<thead><tr><th>Cab</th><th>Per km (₹) — rider estimate</th><th>Driver per km min – max (₹)</th></tr></thead><tbody>' +
      Object.entries(p.outstation.rates)
        .map(([vt, v]) => `<tr><td><b>${esc(VT_NAMES[vt] || vt)}</b></td><td>${num(`out.rates.${vt}`, v, 0.5)}</td><td>${pair(num(`outlim.${vt}.min`, ol[vt]?.min, 0.5), num(`outlim.${vt}.max`, ol[vt]?.max, 0.5))}</td></tr>`)
        .join('') +
      `<tr><td><b>Minimum km charged (one way)</b></td><td>${num('out.minKm', p.outstation.minKm)}</td><td></td></tr>` +
      `<tr><td><b>Round trip: minimum km billed per day</b></td><td>${num('out.kmPerDay', p.outstation.kmPerDay)}</td><td></td></tr>` +
      `<tr><td><b>Driver night allowance, 11 PM – 5 AM (₹ per night)</b></td><td>${num('out.nightCharge', p.outstation.nightCharge)}</td><td>${pair(num('out.nightMin', p.outstation.nightMin), num('out.nightMax', p.outstation.nightMax))}</td></tr></tbody>`;
  }

  $('#price-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { passPrices: {}, cityRates: {}, driverRates: {}, outstation: { rates: {}, limits: {} } };
    for (const inp of $$('#price-form input.num')) {
      const [kind, a, b] = inp.name.split('.');
      const v = Number(inp.value);
      if (kind === 'pass') (body.passPrices[a] ||= {})[b] = v;
      else if (kind === 'city') (body.cityRates[a] ||= {})[b] = v;
      else if (kind === 'drv') (body.driverRates[a] ||= {})[b] = v;
      else if (kind === 'outlim') (body.outstation.limits[a] ||= {})[b] = v;
      else if (a === 'rates') body.outstation.rates[b] = v;
      else body.outstation[a] = v;
    }
    try {
      await api('PUT', '/api/admin/pricing', body);
      $('#price-saved').textContent = 'Saved ' + new Date().toLocaleTimeString('en-IN') + ': drivers and riders see the new prices now.';
      toast('Prices saved');
      loadPricing();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $('#price-reset').addEventListener('click', async () => {
    if (!confirm('Put every price back to the original OfferGari chart?')) return;
    try {
      await api('POST', '/api/admin/pricing/reset');
      toast('Prices reset to the original chart');
      loadPricing();
    } catch (err) {
      toast(err.message, true);
    }
  });

  /* ------------------------------ referrals ---------------------------- */

  state.refRole = '';
  async function loadReferrals() {
    const { items, topThisMonth } = await api('GET', `/api/admin/referrals${state.refRole ? `?role=${state.refRole}` : ''}`);
    table(
      $('#ref-top'),
      ['#', 'Referrer', 'Role', 'Code', 'Rewarded friends this month'],
      topThisMonth.map((t, i) => `<tr><td>${i + 1}</td><td><b>${esc(t.name)}</b><br><span class="muted small">${esc(t.phone)}</span></td><td>${t.role === 'DRIVER' ? 'Driver' : 'Rider'}</td><td><code>${esc(t.referralCode)}</code></td><td><b>${t.count}</b></td></tr>`),
      'No rewarded referrals this month yet'
    );
    table(
      $('#ref-table'),
      ['Joined', 'New user', 'Referred by', 'Progress', 'Status'],
      items.map((u) => {
        const r = u.referredBy || {};
        const need = u.role === 'DRIVER' ? 3 : 1;
        const progress = u.role === 'DRIVER'
          ? `${u.isVerified ? '<span class="tag green">docs approved</span>' : '<span class="tag">docs not approved</span>'} • trips ${Math.min(u.totalRides || 0, need)}/${need}`
          : `first ride ${u.totalRides ? '✅' : '—'}`;
        return `<tr><td>${fmtDate(u.createdAt)}</td>
          <td><b>${esc(u.name)}</b> <span class="tag ${u.role === 'DRIVER' ? 'blue' : ''}">${u.role === 'DRIVER' ? 'driver' : 'rider'}</span><br><span class="muted small">${esc(u.phone)}</span></td>
          <td><b>${esc(r.name)}</b><br><span class="muted small">${esc(r.phone)} • <code>${esc(r.referralCode)}</code></span></td>
          <td>${progress}</td>
          <td>${u.referralState === 'REWARDED' ? `<span class="tag green">rewarded ${fmtDate(u.referralRewardedAt)}</span>` : '<span class="tag yellow">pending</span>'}</td></tr>`;
      }),
      'Nobody has joined with a referral code yet'
    );
  }
  $('#ref-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.refRole = b.dataset.role;
    $$('#ref-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    loadReferrals();
  });

  /* ---------------------------- partner coupons ------------------------ */

  let couponCache = [];
  const unlockText = (c) =>
    c.unlockType === 'FREE' ? 'Everyone' : c.unlockType === 'RIDES' ? (c.repeat ? `🔁 Every ${c.unlockCount} rides (streak)` : `After ${c.unlockCount} rides`) : `After ${c.unlockCount} friends referred`;
  async function loadCoupons() {
    const { items } = await api('GET', '/api/admin/coupons');
    couponCache = items;
    table(
      $('#coupon-table'),
      ['Partner', 'Offer', 'Code', 'Who gets it', 'Valid till', 'Status', 'Actions'],
      items.map((c) => `<tr><td><b>${esc(c.partner)}</b></td><td>${esc(c.title)}${c.details ? `<br><span class="muted small">${esc(c.details)}</span>` : ''}</td>
        <td><code>${esc(c.code)}</code></td><td>${unlockText(c)}</td><td>${c.validUntil ? fmtDate(c.validUntil) : '—'}</td>
        <td>${c.isActive ? '<span class="tag green">on</span>' : '<span class="tag">off</span>'}</td>
        <td><div class="actions"><button class="btn sm" data-cact="edit" data-id="${c._id}">Edit</button>
          <button class="btn sm" data-cact="toggle" data-id="${c._id}">${c.isActive ? 'Turn off' : 'Turn on'}</button>
          <button class="btn sm danger" data-cact="del" data-id="${c._id}">Delete</button></div></td></tr>`),
      'No partner coupons yet'
    );
  }

  async function editCoupon(c = {}) {
    const d = c.validUntil ? new Date(c.validUntil).toISOString().slice(0, 10) : '';
    const form = await modal(
      c._id ? 'Edit coupon' : 'New partner coupon',
      `<label>Partner (shop) name<input name="partner" required maxlength="60" value="${esc(c.partner)}" placeholder="Maa Tara Tea Stall" /></label>
       <label>Offer<input name="title" required maxlength="80" value="${esc(c.title)}" placeholder="10% off your bill" /></label>
       <label>Details (where / how to use)<input name="details" maxlength="300" value="${esc(c.details)}" placeholder="Near Axis Mall gate 2. Show the code at the counter." /></label>
       <label>Coupon code<input name="code" required maxlength="30" value="${esc(c.code)}" placeholder="OGTEA10" /></label>
       <div class="grid2">
         <label>Who gets it<select name="unlockType">
           <option value="RIDES" ${c.unlockType === 'RIDES' || !c.unlockType ? 'selected' : ''}>Riders after N rides</option>
           <option value="REFERRALS" ${c.unlockType === 'REFERRALS' ? 'selected' : ''}>Riders after N friends referred</option>
           <option value="FREE" ${c.unlockType === 'FREE' ? 'selected' : ''}>Every rider</option></select></label>
         <label>N<input name="unlockCount" type="number" min="0" step="1" value="${esc(c.unlockCount ?? 5)}" /></label>
         <label class="check"><input type="checkbox" name="repeat" ${c.repeat ? 'checked' : ''} /> 🔁 Repeat: a new voucher every N rides ("5-ride streak"), each used once</label>
       </div>
       <label>Valid till (optional)<input name="validUntil" type="date" value="${d}" /></label>`
    );
    if (!form || form === 'rejected') return;
    const f = new FormData(form);
    const body = Object.fromEntries(f.entries());
    body.validUntil = body.validUntil || null;
    body.repeat = f.has('repeat');
    try {
      if (c._id) await api('PATCH', `/api/admin/coupons/${c._id}`, body);
      else await api('POST', '/api/admin/coupons', body);
      toast('Coupon saved');
      loadCoupons();
    } catch (err) {
      toast(err.message, true);
    }
  }

  $('#coupon-add').addEventListener('click', () => editCoupon());
  $('#coupon-table').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cact]');
    if (!b) return;
    const c = couponCache.find((x) => x._id === b.dataset.id);
    if (!c) return;
    try {
      if (b.dataset.cact === 'edit') return editCoupon(c);
      if (b.dataset.cact === 'toggle') await api('PATCH', `/api/admin/coupons/${c._id}`, { isActive: !c.isActive });
      if (b.dataset.cact === 'del') {
        if (!confirm(`Delete the ${c.partner} coupon?`)) return;
        await api('DELETE', `/api/admin/coupons/${c._id}`);
      }
      loadCoupons();
    } catch (err) {
      toast(err.message, true);
    }
  });

  /* ------------------------- feedback & support ----------------------- */

  const SUPPORT_CAT = {
    APP_PROBLEM: '📱 App problem', PAYMENT: '💸 Payment', FARE: '🧾 Fare', DRIVER_BEHAVIOUR: '🧑‍✈️ Driver behaviour',
    RIDER_BEHAVIOUR: '🧍 Passenger behaviour', FRAUD: '🚨 Fraud', SAFETY: '🛡️ Safety', SUGGESTION: '💡 Suggestion', OTHER: '❓ Other',
  };
  state.supportStatus = 'OPEN';
  let supportCache = [];
  const who = (u) => (u ? `<b>${esc(u.name)}</b> <span class="tag ${u.role === 'DRIVER' ? 'blue' : ''}">${u.role === 'DRIVER' ? 'driver' : 'rider'}</span>${u.isBlocked ? ' <span class="tag red">blocked</span>' : ''}<br><span class="muted small">${esc(u.phone)}${u.vehicleNumber ? ' • ' + esc(u.vehicleNumber) : ''}</span>` : '—');
  async function loadSupport() {
    const { items, open } = await api('GET', `/api/admin/support?status=${state.supportStatus}`);
    supportCache = items;
    $('#badge-support').textContent = open || '';
    table(
      $('#support-table'),
      ['When', 'From', 'Problem', 'Ride / about', 'Status', 'Actions'],
      items.map((t) => {
        const r = t.rideId;
        const ride = r ? `<span class="small">${esc(r.pickupLandmark?.name || '')} → ${esc(r.dropLandmark?.name || '')}<br>${esc(r.status)}${r.noShow ? ' • no-show' : ''} • ₹${esc(r.finalAgreedFare ?? r.offeredFare ?? '')} • ${fmtDate(r.createdAt)}</span>` : '<span class="muted small">no ride</span>';
        const tag = t.status === 'OPEN' ? 'yellow' : t.status === 'RESOLVED' ? 'green' : '';
        return `<tr>
          <td class="small">${fmtDate(t.createdAt)}</td>
          <td>${who(t.userId)}</td>
          <td style="max-width:340px"><b>${SUPPORT_CAT[t.category] || esc(t.category)}</b><br>${esc(t.message)}</td>
          <td>${ride}${t.againstUserId ? '<br><span class="small muted">About:</span> ' + who(t.againstUserId) : ''}</td>
          <td><span class="tag ${tag}">${t.status === 'REJECTED' ? 'not valid' : t.status.toLowerCase()}</span>${t.action !== 'NONE' ? '<br><span class="tag red small">' + (t.action === 'BLOCKED_REPORTED' ? 'reported user blocked' : 'reporter blocked') + '</span>' : ''}${t.adminNote ? '<br><span class="small muted">' + esc(t.adminNote) + '</span>' : ''}</td>
          <td><div class="actions"><button class="btn sm ${t.status === 'OPEN' ? 'primary' : ''}" data-sact="review" data-id="${t._id}">Review</button></div></td>
        </tr>`;
      }),
      'Nothing here'
    );
  }

  async function reviewSupport(t) {
    const form = await modal(
      'Support request',
      `<p class="small muted">${SUPPORT_CAT[t.category] || t.category} • ${fmtDate(t.createdAt)}</p>
       <p>${esc(t.message)}</p>
       <p class="small">From: ${who(t.userId)}</p>
       ${t.againstUserId ? '<p class="small">About: ' + who(t.againstUserId) + '</p>' : ''}
       <label>Decision<select name="status">
         <option value="RESOLVED" ${t.status !== 'REJECTED' ? 'selected' : ''}>Justified / solved</option>
         <option value="REJECTED" ${t.status === 'REJECTED' ? 'selected' : ''}>Not valid</option>
         <option value="OPEN">Keep open</option></select></label>
       <label>Action<select name="block">
         <option value="">No block</option>
         ${t.againstUserId ? '<option value="REPORTED">Block the reported ' + (t.againstUserId.role === 'DRIVER' ? 'driver' : 'rider') + ' (fraud)</option>' : ''}
         <option value="REPORTER">Block the person who sent this (false complaint)</option></select></label>
       <label>Reply (sent to the user)<textarea name="adminNote" rows="3" maxlength="500" placeholder="e.g. We checked your ride and blocked the driver. Sorry for the trouble.">${esc(t.adminNote || '')}</textarea></label>`,
      'Save'
    );
    if (!form || form === 'rejected') return;
    const body = Object.fromEntries(new FormData(form).entries());
    if (body.block && !confirm('Block this account? They will be logged out and cannot use OfferGari until unblocked (Users page).')) return;
    try {
      await api('PATCH', `/api/admin/support/${t._id}`, body);
      toast(body.block ? 'Saved and account blocked' : 'Saved');
      loadSupport();
    } catch (err) {
      toast(err.message, true);
    }
  }

  $('#support-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-status]');
    if (!b) return;
    $$('#support-tabs button').forEach((x) => x.classList.toggle('on', x === b));
    state.supportStatus = b.dataset.status;
    loadSupport();
  });
  $('#support-table').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sact]');
    if (!b) return;
    const t = supportCache.find((x) => x._id === b.dataset.id);
    if (t) reviewSupport(t);
  });

  /* -------------------------------- users ------------------------------ */

  async function loadUsers() {
    const q = encodeURIComponent($('#user-q').value.trim());
    const { items } = await api('GET', `/api/admin/users?role=${$('#user-role').value}&flag=${$('#user-flag').value}&q=${q}`);
    table(
      $('#users-table'),
      ['User', 'Role', 'Rides', 'Penalty', 'Status', 'Actions'],
      items.map(
        (u) => `<tr>
          <td><b>${esc(u.name)}</b><br><span class="muted small">${esc(u.phone)}</span></td>
          <td>${esc(u.role)}</td>
          <td>${u.totalRides} • ★ ${Number(u.rating || 5).toFixed(1)}</td>
          <td>${u.pendingPenalty > 0
            ? `<span class="tag red">₹${u.pendingPenalty}</span><br><span class="small muted">to ${esc(u.penaltyDriverUpi)}${u.penaltyPaidClaimedAt ? ' • rider says paid' : ''}</span>`
            : '—'}</td>
          <td>${u.isBlocked ? '<span class="tag red">blocked</span>' : '<span class="tag green">active</span>'}</td>
          <td><div class="actions">
            ${u.role !== 'ADMIN' ? `<button class="btn sm ${u.isBlocked ? 'ok' : 'danger'}" data-act="block" data-id="${u._id}" data-v="${!u.isBlocked}">${u.isBlocked ? 'Unblock' : 'Block'}</button>` : ''}
            ${u.pendingPenalty > 0 ? `<button class="btn sm" data-act="clear-penalty" data-id="${u._id}">Clear penalty</button>` : ''}
            <button class="btn sm" data-act="reset-pw" data-id="${u._id}" data-name="${esc(u.name)}">Reset password</button>
          </div></td></tr>`
      ),
      'No users match'
    );
  }
  $('#user-q').addEventListener('input', debounce(loadUsers));
  $('#user-role').addEventListener('change', loadUsers);
  $('#user-flag').addEventListener('change', loadUsers);

  /* ------------------------------ landmarks ---------------------------- */

  async function loadLandmarks() {
    const q = encodeURIComponent($('#lm-q').value.trim());
    const zone = encodeURIComponent($('#lm-zone').value);
    const { items, zones } = await api('GET', `/api/admin/landmarks?q=${q}&zone=${zone}`);
    state.landmarks = items;
    state.zones = zones;
    const sel = $('#lm-zone');
    const cur = sel.value;
    sel.innerHTML = `<option value="">All zones (${zones.length})</option>` + zones.map((z) => `<option ${z === cur ? 'selected' : ''}>${esc(z)}</option>`).join('');
    table(
      $('#lm-table'),
      ['Zone', 'Name', 'বাংলা', 'Lat, Lng', 'Popular', 'Active', 'Actions'],
      items.map(
        (l) => `<tr>
          <td>${esc(l.zone)}</td><td><b>${esc(l.name)}</b></td><td>${esc(l.bnName)}</td>
          <td class="small"><a href="https://maps.google.com/?q=${l.lat},${l.lng}" target="_blank" rel="noopener">${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}</a></td>
          <td>${l.isPopular ? '⭐' : ''}</td>
          <td>${l.isActive ? '<span class="tag green">yes</span>' : '<span class="tag red">no</span>'}</td>
          <td><div class="actions"><button class="btn sm" data-act="lm-edit" data-id="${l._id}">Edit</button>
            <button class="btn sm danger" data-act="lm-del" data-id="${l._id}">Delete</button></div></td></tr>`
      ),
      'No landmarks'
    );
  }
  $('#lm-q').addEventListener('input', debounce(loadLandmarks));
  $('#lm-zone').addEventListener('change', loadLandmarks);

  async function editLandmark(l = {}) {
    const zones = state.zones.map((z) => `<option value="${esc(z)}">`).join('');
    const form = await modal(
      l._id ? 'Edit landmark' : 'Add landmark',
      `<datalist id="zones">${zones}</datalist>
       <label>Zone<input name="zone" list="zones" required value="${esc(l.zone)}" placeholder="Newtown Action Area I"></label>
       <div class="grid2">
         <label>Name (English)<input name="name" required value="${esc(l.name)}" placeholder="Axis Mall Gate 1"></label>
         <label>নাম (বাংলা)<input name="bnName" value="${esc(l.bnName)}" placeholder="অ্যাক্সিস মল গেট ১"></label>
       </div>
       <label>Paste "lat, lng" from Google Maps<input name="latlng" placeholder="22.5793, 88.4634"></label>
       <div class="grid2">
         <label>Latitude<input name="lat" type="number" step="any" required value="${l.lat ?? ''}"></label>
         <label>Longitude<input name="lng" type="number" step="any" required value="${l.lng ?? ''}"></label>
       </div>
       <label class="check"><input type="checkbox" name="isPopular" ${l.isPopular ? 'checked' : ''}> Popular (shown as quick chip)</label>
       <label class="check"><input type="checkbox" name="isActive" ${l.isActive !== false ? 'checked' : ''}> Active</label>`
    );
    if (!form) return;
    const f = new FormData(form);
    const body = {
      zone: f.get('zone'),
      name: f.get('name'),
      bnName: f.get('bnName'),
      lat: Number(f.get('lat')),
      lng: Number(f.get('lng')),
      isPopular: f.get('isPopular') === 'on',
      isActive: f.get('isActive') === 'on',
    };
    try {
      if (l._id) await api('PUT', `/api/admin/landmarks/${l._id}`, body);
      else await api('POST', '/api/admin/landmarks', body);
      toast('Saved');
      loadLandmarks();
    } catch (e) {
      toast(e.message, true);
    }
  }

  // "22.57, 88.46" paste helper inside the modal
  $('#modal-body').addEventListener('input', (e) => {
    if (e.target.name !== 'latlng') return;
    const m = e.target.value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (m) {
      $('#modal-body [name=lat]').value = m[1];
      $('#modal-body [name=lng]').value = m[2];
    }
  });

  $('#lm-add').addEventListener('click', () => editLandmark());

  $('#lm-import').addEventListener('click', async () => {
    const form = await modal(
      'Import landmarks from CSV',
      `<p class="muted small">Columns: <code>zone,name,bnName,lat,lng,isPopular</code>. Rows are matched on zone + name and updated if they already exist.</p>
       <input type="file" accept=".csv,text/csv" id="csv-file">
       <textarea name="csv" id="csv-text" placeholder="zone,name,bnName,lat,lng,isPopular&#10;Newtown Action Area I,Axis Mall Gate 1,অ্যাক্সিস মল গেট ১,22.5793,88.4634,true"></textarea>`,
      'Import'
    );
    if (!form) return;
    try {
      const res = await api('POST', '/api/admin/landmarks/import', { csv: new FormData(form).get('csv') });
      toast(`Imported ${res.upserted} landmarks${res.errors.length ? `, ${res.errors.length} rows skipped` : ''}`, res.errors.length > 0);
      if (res.errors.length) console.table(res.errors);
      loadLandmarks();
    } catch (e) {
      toast(e.message, true);
    }
  });
  $('#modal-body').addEventListener('change', async (e) => {
    if (e.target.id !== 'csv-file' || !e.target.files[0]) return;
    $('#csv-text').value = await e.target.files[0].text();
  });

  $('#lm-export').addEventListener('click', () => {
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = state.landmarks.map((l) => [l.zone, l.name, l.bnName, l.lat, l.lng, !!l.isPopular].map(q).join(','));
    const blob = new Blob(['﻿zone,name,bnName,lat,lng,isPopular\n' + rows.join('\n')], { type: 'text/csv' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'offergadi-landmarks.csv' });
    a.click();
    URL.revokeObjectURL(a.href);
  });

  /* -------------------------------- routes ----------------------------- */

  let routesCache = [];
  async function loadRoutes() {
    const { items } = await api('GET', '/api/admin/routes');
    routesCache = items;
    table(
      $('#routes-table'),
      ['Route', 'Stops', 'Drivers', 'Active', 'Actions'],
      items.map(
        (r) => `<tr>
          <td><b>${esc(r.routeName)}</b><br><span class="muted small">${esc(r.bnRouteName)}</span></td>
          <td class="small">${r.orderedLandmarks.map((l) => esc(l.name)).join(' → ')}</td>
          <td>${r.driverCount}</td>
          <td>${r.isActive ? '<span class="tag green">yes</span>' : '<span class="tag red">no</span>'}</td>
          <td><div class="actions"><button class="btn sm" data-act="route-edit" data-id="${r._id}">Edit</button>
            <button class="btn sm danger" data-act="route-del" data-id="${r._id}">Delete</button></div></td></tr>`
      ),
      'No routes yet'
    );
  }

  async function editRoute(r = { orderedLandmarks: [] }) {
    if (!state.landmarks.length) state.landmarks = (await api('GET', '/api/admin/landmarks')).items;
    let stops = r.orderedLandmarks.map((l) => ({ _id: l._id, name: l.name }));
    const options = state.landmarks.map((l) => `<option value="${l._id}">${esc(l.zone)} — ${esc(l.name)}</option>`).join('');
    const renderStops = () => {
      $('#stops').innerHTML =
        stops
          .map(
            (s, i) => `<div class="stop-row"><b>${i + 1}</b><span>${esc(s.name)}</span>
            <button type="button" class="btn sm" data-stop="up" data-i="${i}">↑</button>
            <button type="button" class="btn sm" data-stop="down" data-i="${i}">↓</button>
            <button type="button" class="btn sm danger" data-stop="rm" data-i="${i}">✕</button></div>`
          )
          .join('') || '<p class="muted small">No stops yet</p>';
    };
    const pending = modal(
      r._id ? 'Edit route' : 'New Toto route',
      `<div class="grid2">
         <label>Route name<input name="routeName" required value="${esc(r.routeName)}" placeholder="Chinar Park ⇄ Ghuni"></label>
         <label>বাংলা নাম<input name="bnRouteName" value="${esc(r.bnRouteName)}"></label>
       </div>
       <label>Add stop (in order)<div style="display:flex;gap:6px"><select id="stop-pick" style="flex:1">${options}</select>
         <button type="button" class="btn" id="stop-add">Add</button></div></label>
       <div class="stops" id="stops"></div>
       <label class="check"><input type="checkbox" name="isActive" ${r.isActive !== false ? 'checked' : ''}> Active</label>`
    );
    renderStops();
    const onClick = (e) => {
      if (e.target.id === 'stop-add') {
        const id = $('#stop-pick').value;
        const lm = state.landmarks.find((l) => l._id === id);
        if (lm && !stops.some((s) => s._id === id)) stops.push({ _id: id, name: lm.name });
        renderStops();
      }
      const b = e.target.closest('[data-stop]');
      if (!b) return;
      const i = Number(b.dataset.i);
      if (b.dataset.stop === 'rm') stops.splice(i, 1);
      if (b.dataset.stop === 'up' && i > 0) [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
      if (b.dataset.stop === 'down' && i < stops.length - 1) [stops[i + 1], stops[i]] = [stops[i], stops[i + 1]];
      renderStops();
    };
    $('#modal-body').addEventListener('click', onClick);
    const form = await pending;
    $('#modal-body').removeEventListener('click', onClick);
    if (!form) return;
    const f = new FormData(form);
    const body = {
      routeName: f.get('routeName'),
      bnRouteName: f.get('bnRouteName'),
      isActive: f.get('isActive') === 'on',
      orderedLandmarks: stops.map((s) => s._id),
    };
    try {
      if (r._id) await api('PUT', `/api/admin/routes/${r._id}`, body);
      else await api('POST', '/api/admin/routes', body);
      toast('Route saved');
      loadRoutes();
    } catch (e) {
      toast(e.message, true);
    }
  }
  $('#route-add').addEventListener('click', () => editRoute());

  /* -------------------------------- rides ------------------------------ */

  const STATUS_TAG = { BIDDING: 'yellow', ACCEPTED: 'yellow', ARRIVED: 'yellow', IN_PROGRESS: 'green', COMPLETED: 'green', CANCELLED: 'red', SCHEDULED: 'blue' };
  function renderRides(el, items, empty) {
    table(
      el,
      ['Time', 'Rider', 'Driver', 'Route', 'Vehicle', 'Fare', 'Status', ''],
      items.map(
        (r) => `<tr>
          <td class="small">${fmtDate(r.createdAt)}</td>
          <td>${esc(r.riderId?.name)}<br><span class="small muted">${esc(r.riderId?.phone)}</span></td>
          <td>${r.driverId ? `${esc(r.driverId.name)}<br><span class="plate">${esc(r.driverId.vehicleNumber)}</span>` : '—'}</td>
          <td class="small">${esc(r.pickupLandmark?.name)} → ${esc(r.dropLandmark?.name)}<br><span class="muted">${r.distanceKm} km${r.isNightSurge ? ' • 🌙' : ''}</span></td>
          <td class="small">${esc(r.vehicleType)}${r.serviceType === 'PARCEL' ? '<br><span class="tag amber">📦 parcel</span>' : ''}${r.scheduledAt ? `<br><span class="tag">🗓 ${fmtDate(r.scheduledAt)}</span>` : ''}${r.parcel?.receiverName ? `<br><span class="muted">to ${esc(r.parcel.receiverName)} ${esc(r.parcel.receiverPhone)}</span>` : ''}</td>
          <td><b>₹${r.finalAgreedFare ?? r.offeredFare}</b><br><span class="small muted">${r.paymentMode}</span></td>
          <td><span class="tag ${STATUS_TAG[r.status]}">${r.status}</span>${r.penaltyApplied ? ' <span class="tag red">penalty</span>' : ''}
            ${r.cancelReason ? `<br><span class="small muted">${esc(r.cancelledBy)}: ${esc(r.cancelReason)}</span>` : ''}</td>
          <td>${['SCHEDULED', 'BIDDING', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(r.status) ? `<button class="btn sm danger" data-act="ride-cancel" data-id="${r._id}">Force cancel</button>` : ''}</td></tr>`
      ),
      empty
    );
  }

  async function loadRides() {
    const { items } = await api('GET', `/api/admin/rides?status=${$('#ride-status').value}&limit=200`);
    renderRides($('#rides-table'), items, 'No rides');
  }
  $('#ride-status').addEventListener('change', loadRides);

  /* -------------------------- delegated actions ------------------------ */

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const { act, id } = b.dataset;
    try {
      switch (act) {
        case 'verify': {
          const approve = b.dataset.v === 'true';
          let note = '';
          if (!approve) {
            note = prompt('Reason for removing approval (shown to the driver):') || '';
            if (!note) return;
          }
          await api('PATCH', `/api/admin/drivers/${id}/verify`, { isVerified: approve, note });
          toast(approve ? 'Driver approved' : 'Driver unverified');
          break;
        }
        case 'docs':
          $('#modal').dataset.driverId = id;
          return reviewDocs(id);
        case 'vc-rc': {
          const url = await authImage(`/api/admin/vehicle-changes/${id}/rc`);
          window.open(url, '_blank');
          return;
        }
        case 'vc-approve':
          if (!confirm('Approve this vehicle change? The driver will be taken offline and must go online again.')) return;
          await api('POST', `/api/admin/vehicle-changes/${id}/approve`);
          toast('Vehicle updated');
          break;
        case 'vc-reject': {
          const note = prompt('Reason for rejecting (shown to the driver):');
          if (note === null) return;
          await api('POST', `/api/admin/vehicle-changes/${id}/reject`, { note });
          toast('Request rejected');
          break;
        }
        case 'extend':
          await api('POST', `/api/admin/drivers/${id}/extend-pass`, { days: Number(b.dataset.days) });
          toast(`Pass extended by ${b.dataset.days} day(s)`);
          break;
        case 'block':
          if (b.dataset.v === 'true' && !confirm('Block this user? They will be logged out immediately.')) return;
          await api('PATCH', `/api/admin/users/${id}/block`, { isBlocked: b.dataset.v === 'true' });
          toast(b.dataset.v === 'true' ? 'Blocked' : 'Unblocked');
          break;
        case 'clear-penalty':
          if (!confirm('Clear this pending penalty and unlock bookings?')) return;
          await api('POST', `/api/admin/users/${id}/clear-penalty`);
          toast('Penalty cleared');
          break;
        case 'reset-pw': {
          const pw = prompt(`New password for ${b.dataset.name} (min 6 chars). Share it with them on WhatsApp.`);
          if (!pw) return;
          await api('POST', `/api/admin/users/${id}/reset-password`, { password: pw });
          toast('Password reset');
          return;
        }
        case 'pass-approve':
          await api('POST', `/api/admin/pass-requests/${id}/approve`);
          toast('Pass approved, driver notified');
          break;
        case 'pass-reject':
          if (!confirm('Reject this payment?')) return;
          await api('POST', `/api/admin/pass-requests/${id}/reject`);
          toast('Rejected');
          break;
        case 'pr-approve':
          await approvePlace(id);
          break;
        case 'pr-reject': {
          const note = prompt('Reason (shown to the requester)', 'Already covered by a nearby landmark');
          if (note === null) break;
          await api('POST', `/api/admin/place-requests/${id}/reject`, { note });
          toast('Rejected');
          loadPlaceRequests();
          break;
        }
        case 'lm-edit':
          return editLandmark(state.landmarks.find((l) => l._id === id));
        case 'lm-del':
          if (!confirm('Delete this landmark? It will also be removed from routes.')) return;
          await api('DELETE', `/api/admin/landmarks/${id}`);
          toast('Deleted');
          break;
        case 'route-edit':
          return editRoute(routesCache.find((r) => r._id === id));
        case 'route-del':
          if (!confirm('Delete this route? Drivers on it will be unassigned.')) return;
          await api('DELETE', `/api/admin/routes/${id}`);
          toast('Route deleted');
          break;
        case 'apk-del':
          if (!confirm('Delete this APK release? Users will get the previous one.')) return;
          await api('DELETE', `/api/admin/app-releases/${id}`);
          toast('Release deleted');
          break;
        case 'fb-review': {
          const note = prompt('Note for the record (optional), e.g. "Called driver, warned about helmet"', '');
          if (note === null) return;
          await api('POST', `/api/admin/feedback/${id}/review`, { note });
          toast('Marked reviewed');
          break;
        }
        case 'banner-del':
          if (!confirm('Delete this banner?')) return;
          await api('DELETE', `/api/admin/banners/${id}`);
          toast('Banner deleted');
          break;
        case 'banner-toggle':
          await api('PUT', `/api/admin/banners/${id}`, { isActive: b.dataset.on === 'true' });
          toast(b.dataset.on === 'true' ? 'Banner switched on' : 'Banner switched off');
          break;
        case 'banner-edit': {
          const bn = state.banners.find((x) => x._id === id);
          if (bn) await editBanner(bn);
          return;
        }
        case 'ride-cancel':
          if (!confirm('Force-cancel this ride? Both parties will be notified.')) return;
          await api('POST', `/api/admin/rides/${id}/cancel`, { reason: 'Cancelled by admin' });
          toast('Ride cancelled');
          break;
        default:
          return;
      }
      refresh();
    } catch (err) {
      toast(err.message, true);
    }
  });

  /* ------------------------------ Ad banners --------------------------- */

  // datetime-local wants "YYYY-MM-DDTHH:mm" in local time.
  const toLocalInput = (d) => {
    if (!d) return '';
    const t = new Date(d);
    return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  };

  const bannerStatus = (b) => {
    const now = Date.now();
    if (!b.isActive) return '<span class="tag red">off</span>';
    if (b.startsAt && new Date(b.startsAt) > now) return `<span class="tag yellow">starts ${fmtDate(b.startsAt)}</span>`;
    if (b.endsAt && new Date(b.endsAt) < now) return `<span class="tag red">ended ${fmtDate(b.endsAt)}</span>`;
    return `<span class="tag green">live</span>${b.endsAt ? ` <span class="muted small">till ${fmtDate(b.endsAt)}</span>` : ''}`;
  };

  const AUDIENCE = { all: 'Riders + drivers', rider: 'Riders', driver: 'Drivers' };

  async function loadBanners() {
    const { items } = await api('GET', '/api/admin/banners');
    state.banners = items;
    table(
      $('#banner-table'),
      ['Image', 'Shop / title', 'Link', 'Shown to', 'Order', 'Status', 'Taps', 'Actions'],
      items.map((b) => `<tr>
        <td><img class="banner-thumb" src="${API}${esc(b.imageUrl)}" alt=""></td>
        <td>${esc(b.title) || '<span class="muted">—</span>'}</td>
        <td class="small">${b.link ? `<a href="${esc(b.link)}" target="_blank" rel="noopener">${esc(b.link.length > 40 ? b.link.slice(0, 40) + '…' : b.link)}</a>` : '<span class="muted">no link</span>'}</td>
        <td class="small">${AUDIENCE[b.audience] || AUDIENCE.all}</td>
        <td>${b.sortOrder}</td>
        <td>${bannerStatus(b)}</td>
        <td><b>${b.clicks || 0}</b></td>
        <td><div class="actions">
          <button class="btn sm" data-act="banner-edit" data-id="${b._id}">Edit</button>
          <button class="btn sm" data-act="banner-toggle" data-id="${b._id}" data-on="${!b.isActive}">${b.isActive ? 'Switch off' : 'Switch on'}</button>
          <button class="btn sm danger" data-act="banner-del" data-id="${b._id}">Delete</button>
        </div></td></tr>`),
      'No banners yet — tap "+ Add banner"'
    );
  }

  /** Shrink to max 1200px wide, JPEG (PNG kept if it has transparency is not worth it here). */
  function fileToBannerDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\//.test(file.type)) return reject(new Error('Please choose an image file'));
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const scale = Math.min(1, 1200 / img.naturalWidth);
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        let q = 0.85;
        let out = c.toDataURL('image/jpeg', q);
        while (out.length > 1100000 && q > 0.4) out = c.toDataURL('image/jpeg', (q -= 0.1));
        resolve(out);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not read that image'));
      };
      img.src = url;
    });
  }

  async function editBanner(b = {}) {
    const form = await modal(
      b._id ? 'Edit banner' : 'Add banner',
      `${b._id ? `<img class="banner-preview" id="banner-preview" src="${API}${esc(b.imageUrl)}" alt="">` : '<img class="banner-preview hidden" id="banner-preview" alt="">'}
       <label>${b._id ? 'Replace image (optional)' : 'Banner image'} — best 1200 × 400
         <input type="file" name="image" id="banner-file" accept="image/*" ${b._id ? '' : 'required'}></label>
       <label>Shop name / title (for your records)<input name="title" maxlength="80" value="${esc(b.title)}" placeholder="Sharma Sweets, Baguiati"></label>
       <label>Link opened on tap (optional)<input name="link" type="url" maxlength="500" value="${esc(b.link)}" placeholder="https://wa.me/91XXXXXXXXXX or https://maps.app.goo.gl/..."></label>
       <label>Show to<select name="audience">
         ${Object.entries(AUDIENCE).map(([k, v]) => `<option value="${k}" ${(b.audience || 'all') === k ? 'selected' : ''}>${v}</option>`).join('')}
       </select></label>
       <div class="grid2">
         <label>Order (smaller shows first)<input name="sortOrder" type="number" step="1" value="${b.sortOrder ?? 0}"></label>
         <label class="check" style="align-self:end"><input type="checkbox" name="isActive" ${b.isActive !== false ? 'checked' : ''}> Show to riders</label>
       </div>
       <div class="grid2">
         <label>Start showing (optional)<input name="startsAt" type="datetime-local" value="${toLocalInput(b.startsAt)}"></label>
         <label>Stop showing (optional)<input name="endsAt" type="datetime-local" value="${toLocalInput(b.endsAt)}"></label>
       </div>`
    );
    if (!form || form === 'rejected') return;
    const f = new FormData(form);
    const body = {
      title: f.get('title'),
      link: f.get('link'),
      audience: f.get('audience'),
      sortOrder: Number(f.get('sortOrder')) || 0,
      isActive: f.get('isActive') === 'on',
      startsAt: f.get('startsAt') ? new Date(f.get('startsAt')).toISOString() : null,
      endsAt: f.get('endsAt') ? new Date(f.get('endsAt')).toISOString() : null,
    };
    try {
      const file = f.get('image');
      if (file && file.size) body.image = await fileToBannerDataUrl(file);
      if (b._id) await api('PUT', `/api/admin/banners/${b._id}`, body);
      else await api('POST', '/api/admin/banners', body);
      toast('Banner saved');
      loadBanners();
    } catch (err) {
      toast(err.message, true);
    }
  }

  // Live preview of the chosen image inside the modal.
  $('#modal-body').addEventListener('change', (e) => {
    if (e.target.id !== 'banner-file') return;
    const file = e.target.files[0];
    const p = $('#banner-preview');
    if (!file || !p) return;
    p.src = URL.createObjectURL(file);
    p.classList.remove('hidden');
  });

  $('#banner-add').addEventListener('click', () => editBanner());

  /* --------------------------- Android app APK ------------------------- */

  const fmtSize = (b) => (b ? (b / 1048576).toFixed(1) + ' MB' : '—');

  async function loadApk() {
    const { items } = await api('GET', '/api/admin/app-releases');
    table(
      $('#apk-table'),
      ['Uploaded', 'Version', 'Size', 'Downloads', "What's new", 'Actions'],
      items.map((r, i) => `<tr>
        <td class="small">${fmtDate(r.createdAt)}</td>
        <td><b>v${esc(r.versionName)}</b> <span class="muted small">(code ${r.versionCode})</span>${i === 0 ? ' <span class="tag green">live</span>' : ''}</td>
        <td class="small">${fmtSize(r.size)}</td>
        <td><b>${r.downloads}</b></td>
        <td class="small">${esc(r.notes) || '—'}</td>
        <td><div class="actions">${i === 0 ? `<a class="btn sm" href="${API}/api/app/download" target="_blank" rel="noopener">Download</a>` : ''}
          <button class="btn sm danger" data-act="apk-del" data-id="${r.id}">Delete</button></div></td></tr>`),
      'No APK uploaded yet'
    );
    const next = (items[0]?.versionCode || 1) + 1;
    if (!$('#apk-vcode').value) $('#apk-vcode').placeholder = String(next);
  }

  // OfferGari-v1.0.7.apk -> name 1.0.7, code 7
  $('#apk-file').addEventListener('change', (e) => {
    const f = e.target.files[0];
    const m = f && f.name.match(/v?(\d+)\.(\d+)\.(\d+)/);
    if (m) {
      $('#apk-vname').value = `${m[1]}.${m[2]}.${m[3]}`;
      $('#apk-vcode').value = m[3];
    }
  });

  $('#apk-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    const file = f.file.files[0];
    if (!file) return;
    if (!/\.apk$/i.test(file.name)) return toast('Choose an .apk file', true);
    const qs = new URLSearchParams({ versionName: f.versionName.value.trim(), versionCode: f.versionCode.value, notes: f.notes.value.trim() });
    const xhr = new XMLHttpRequest();
    const btn = $('#apk-submit');
    const prog = $('#apk-progress');
    btn.disabled = true;
    xhr.open('POST', `${API}/api/admin/app-releases?${qs}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', 'application/vnd.android.package-archive');
    xhr.upload.onprogress = (ev) => ev.lengthComputable && (prog.textContent = `Uploading ${Math.round((ev.loaded / ev.total) * 100)}%…`);
    xhr.onload = () => {
      btn.disabled = false;
      let data = {};
      try { data = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300) {
        prog.textContent = '';
        f.reset();
        toast(`v${data.release?.versionName || ''} is live. Users are being told to update.`);
        loadApk();
      } else {
        prog.textContent = '';
        toast(data.error || `Upload failed (HTTP ${xhr.status})`, true);
      }
    };
    xhr.onerror = () => { btn.disabled = false; prog.textContent = ''; toast('Upload failed. Check your connection.', true); };
    xhr.send(file);
  });

  showApp(!!token);
})();
