/* Paste Master · Point-to-Point (P2P)
 * Pick a FROM point and a TO point from every known place (branches, markets, villages, famous markets) or type
 * GPS coordinates, then get the distance and a Google Maps route. Pairs are collected in a list that can be
 * copied to Excel or exported as CSV.
 * Uses globals from pastemaster.js: clientBranches, clientMergedRoutes, normalizeKhmer, haversine, escHtml,
 * parseCoordinates, copyTextWithToast.
 */
(function () {
  'use strict';

  const ROAD_FACTOR = 1.3;          // typical road length vs straight line in Cambodia (labelled "≈" in the UI)
  let points = null;                // all searchable points, built lazily
  const picked = { from: null, to: null };
  const pairs = [];

  const $ = (id) => document.getElementById(id);
  const esc = (s) => (typeof escHtml === 'function' ? escHtml(String(s == null ? '' : s)) : String(s || ''));
  const norm = (s) => (typeof normalizeKhmer === 'function' ? normalizeKhmer(String(s || '')) : String(s || '')).toLowerCase();
  const validLL = (la, lo) => Number.isFinite(la) && Number.isFinite(lo) && la >= 9.5 && la <= 15 && lo >= 102 && lo <= 108;

  async function buildPoints() {
    if (points) return points;
    for (let i = 0; i < 100 && !(typeof clientBranches !== 'undefined' && clientBranches.length); i++) await new Promise(r => setTimeout(r, 100));   // wait for pastemaster.js data
    if (points) return points;
    const list = [];
    (typeof clientBranches !== 'undefined' ? clientBranches : []).forEach(b => {
      const la = Number(b.latitude), lo = Number(b.longitude);
      if (!validLL(la, lo)) return;
      list.push({
        kind: 'Branch', code: b.branch_id, name: b.store_name || b.market || b.branch_id, nameKh: '',
        sub: [b.branch_type, b.district_en, b.province].filter(Boolean).join(' · '),
        province: b.province || '', lat: la, lng: lo,
        key: norm([b.branch_id, b.store_name, b.market, b.district_en, b.district_kh, b.province, b.province_kh, b.branch_type].join(' | '))
      });
    });
    (typeof clientMergedRoutes !== 'undefined' ? clientMergedRoutes : []).forEach(r => {
      const la = Number(r.latitude), lo = Number(r.longitude);
      if (!validLL(la, lo)) return;
      const name = r.market || r.village || r.commune || '';
      if (!name) return;
      list.push({
        kind: 'Place', code: '', name, nameKh: r.market_kh || r.village_kh || r.commune_kh || '',
        sub: [r.commune, r.district, r.province].filter(Boolean).join(' · '), province: r.province || '', lat: la, lng: lo,
        key: norm([r.market, r.market_kh, r.village, r.village_kh, r.commune, r.commune_kh, r.district, r.district_kh, r.province, r.province_kh].join(' | '))
      });
    });
    try {
      const res = await fetch('/data/famous_markets.json');
      if (res.ok) {
        (await res.json()).forEach(m => {
          const la = Number(m.latitude), lo = Number(m.longitude);
          if (!validLL(la, lo)) return;
          list.push({
            kind: 'Market', code: '', name: m.market, nameKh: m.market_kh || '',
            sub: [m.district, m.province].filter(Boolean).join(' · '), province: m.province || '', lat: la, lng: lo,
            key: norm([m.market, m.market_kh, (m.aliases || []).join(' '), m.district, m.district_kh, m.province, m.province_kh].join(' | '))
          });
        });
      }
    } catch (_) { /* optional dataset */ }
    points = list;
    return points;
  }

  function search(q) {
    const nq = norm(q).trim();
    if (!nq || !points) return [];
    const ll = typeof parseCoordinates === 'function' ? parseCoordinates(q.trim()) : null;
    if (ll && validLL(ll.lat, ll.lng)) {
      return [{ kind: 'GPS', code: '', name: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`, nameKh: '', sub: 'GPS coordinates', lat: ll.lat, lng: ll.lng, province: '' }];
    }
    const words = nq.split(/\s+/).filter(Boolean);
    const scored = [];
    for (const p of points) {
      if (!words.every(w => p.key.includes(w))) continue;
      const name = norm(p.name), code = norm(p.code);
      let s = 0;
      if (code && code === nq) s += 100;
      else if (code && code.startsWith(nq)) s += 60;
      if (name === nq) s += 50; else if (name.startsWith(nq)) s += 30; else if (name.includes(nq)) s += 15;
      if (p.kind === 'Branch') s += 3; else if (p.kind === 'Market') s += 2;
      scored.push([s, p]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, 12).map(x => x[1]);
  }

  const KIND_STYLE = {
    Branch: 'background:#fee2e2;color:#b91c1c', Market: 'background:#fef3c7;color:#92400e',
    Place: 'background:#e0f2fe;color:#075985', GPS: 'background:#ede9fe;color:#5b21b6'
  };

  function setupPicker(side) {
    const input = $('p2p_' + side), menu = $('p2p_' + side + '_menu');
    let items = [], active = -1;
    const close = () => { menu.style.display = 'none'; active = -1; };
    const choose = (p) => {
      picked[side] = p;
      input.value = p.code ? `${p.code} · ${p.name}` : p.name;
      input.style.borderColor = '#16a34a';
      close(); refreshAddState();
      if (side === 'from' && !picked.to) $('p2p_to').focus();
    };
    const render = () => {
      if (!items.length) { menu.innerHTML = '<div style="padding:10px;color:#64748b;font-size:12px">No match. Try a branch code, a place name (English or Khmer) or "lat, lng".</div>'; menu.style.display = 'block'; return; }
      menu.innerHTML = items.map((p, i) =>
        `<div class="p2p-opt" data-i="${i}" style="padding:8px 10px;cursor:pointer;border-bottom:1px solid #f1f5f9;${i === active ? 'background:#fff1f2' : ''}">` +
        `<span style="font-size:10px;font-weight:800;padding:1px 6px;border-radius:999px;margin-right:6px;${KIND_STYLE[p.kind] || ''}">${esc(p.kind)}</span>` +
        `<b style="font-size:13px">${esc(p.code ? p.code + ' · ' : '')}${esc(p.name)}</b>` +
        (p.nameKh ? ` <span style="font-size:12px;color:#475569">${esc(p.nameKh)}</span>` : '') +
        `<div style="font-size:11px;color:#64748b;margin-top:2px">${esc(p.sub)}</div></div>`).join('');
      menu.style.display = 'block';
      menu.querySelectorAll('.p2p-opt').forEach(el => el.addEventListener('mousedown', (e) => { e.preventDefault(); choose(items[+el.dataset.i]); }));
    };
    input.addEventListener('input', async () => {
      picked[side] = null; input.style.borderColor = ''; refreshAddState();
      if (!input.value.trim()) { close(); return; }
      await buildPoints();
      items = search(input.value); active = items.length ? 0 : -1; render();
    });
    input.addEventListener('focus', async () => { await buildPoints(); if (input.value.trim() && !picked[side]) { items = search(input.value); render(); } });
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', (e) => {
      if (menu.style.display === 'none' || !items.length) { if (e.key === 'Enter' && picked.from && picked.to) addPair(); return; }
      if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) choose(items[active]); }
      else if (e.key === 'Escape') close();
    });
  }

  function refreshAddState() {
    const ok = !!(picked.from && picked.to);
    $('p2p_add').disabled = !ok;
    $('p2p_add').style.opacity = ok ? '1' : '.5';
    const prev = $('p2p_preview');
    if (!ok) { prev.innerHTML = ''; return; }
    const d = haversine(picked.from.lat, picked.from.lng, picked.to.lat, picked.to.lng);
    prev.innerHTML = `<div style="font-size:12px;color:#475569">Straight line</div><div style="font-size:22px;font-weight:800;color:#DA251D">${d.toFixed(1)} km</div>` +
      `<div style="font-size:12px;color:#475569">Road ≈ ${(d * ROAD_FACTOR).toFixed(1)} km (estimate)</div>`;
  }

  function mapsUrl(a, b) {
    return `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=driving`;
  }

  function addPair() {
    if (!(picked.from && picked.to)) return;
    const km = haversine(picked.from.lat, picked.from.lng, picked.to.lat, picked.to.lng);
    pairs.push({ from: picked.from, to: picked.to, km });
    renderPairs();
  }

  function label(p) { return (p.code ? p.code + ' · ' : '') + p.name + (p.province ? ' (' + p.province + ')' : ''); }

  function renderPairs() {
    const body = $('p2p_body');
    if (!pairs.length) { body.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:40px;color:#64748b">Pick a FROM point and a TO point, then press “Add to list”. Add as many pairs as you need.</td></tr>'; }
    else body.innerHTML = pairs.map((r, i) =>
      `<tr><td style="text-align:center">${i + 1}</td><td>${esc(label(r.from))}</td><td>${esc(label(r.to))}</td>` +
      `<td style="text-align:right;font-weight:700">${r.km.toFixed(1)}</td><td style="text-align:right">≈ ${(r.km * ROAD_FACTOR).toFixed(1)}</td>` +
      `<td style="text-align:center"><a href="${mapsUrl(r.from, r.to)}" target="_blank" rel="noopener" style="color:#334155">Route ↗</a></td>` +
      `<td style="text-align:center"><button data-rm="${i}" title="Remove" style="border:none;background:none;cursor:pointer;color:#94a3b8;font-size:14px">✕</button></td></tr>`).join('');
    body.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { pairs.splice(+b.dataset.rm, 1); renderPairs(); }));
    $('p2p_count').textContent = pairs.length ? `${pairs.length} pair${pairs.length > 1 ? 's' : ''}` : '';
    ['p2p_copy', 'p2p_csv', 'p2p_clear'].forEach(id => { $(id).disabled = !pairs.length; });
  }

  const header = ['#', 'From code', 'From name', 'From province', 'From lat', 'From lng', 'To code', 'To name', 'To province', 'To lat', 'To lng', 'Straight km', 'Road km (est.)', 'Route link'];
  const toRow = (r, i) => [i + 1, r.from.code, r.from.name, r.from.province, r.from.lat, r.from.lng, r.to.code, r.to.name, r.to.province, r.to.lat, r.to.lng,
    r.km.toFixed(1), (r.km * ROAD_FACTOR).toFixed(1), mapsUrl(r.from, r.to)];

  function copyAll() {
    const tsv = [header, ...pairs.map(toRow)].map(r => r.map(c => String(c == null ? '' : c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
    if (typeof copyTextWithToast === 'function') copyTextWithToast(tsv, $('p2p_copy'));
  }

  function exportCsv() {
    const q = (c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"';
    // prefix formula-looking cells so spreadsheet apps never execute them
    const safe = (c) => (typeof c === 'string' && /^[=+\-@]/.test(c) ? "'" + c : c);
    const csv = '\ufeff' + [header, ...pairs.map(toRow)].map(r => r.map(c => q(safe(c))).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'point_to_point_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function setMode(mode) {
    const p2p = mode === 'p2p';
    $('p2p_panelLeft').style.display = p2p ? 'flex' : 'none';
    $('p2p_panelCenter').style.display = p2p ? 'flex' : 'none';
    document.querySelector('.pm-left-col > .pm-input-wrapper').style.display = p2p ? 'none' : 'flex';
    document.querySelector('.pm-center-col > .pm-center-header').style.display = p2p ? 'none' : '';
    document.querySelector('.pm-center-col > .pm-table-container').style.display = p2p ? 'none' : '';
    const footer = document.querySelector('.pm-footer'); if (footer) footer.style.display = p2p ? 'none' : '';
    $('pmModeBatch').style.cssText = tabStyle(!p2p); $('pmModeP2P').style.cssText = tabStyle(p2p);
    if (p2p) { buildPoints(); renderPairs(); }
    try { history.replaceState(null, '', p2p ? '#p2p' : location.pathname + location.search); } catch (_) {}
  }
  const tabStyle = (on) => `flex:1;padding:8px 6px;border:none;border-radius:8px;font-weight:800;font-size:12px;cursor:pointer;` +
    (on ? 'background:#DA251D;color:#fff' : 'background:#f1f5f9;color:#334155');

  function init() {
    const left = document.querySelector('.pm-left-col'), center = document.querySelector('.pm-center-col');
    if (!left || !center) return;

    // Mode tabs
    const tabs = document.createElement('div');
    tabs.style.cssText = 'display:flex;gap:6px;margin-bottom:12px';
    tabs.innerHTML = '<button id="pmModeBatch" type="button">📋 Batch addresses</button><button id="pmModeP2P" type="button">📍 Point to Point</button>';
    left.insertBefore(tabs, left.firstChild);

    const fieldCss = 'width:100%;box-sizing:border-box;padding:10px 12px;border:2px solid #e2e8f0;border-radius:10px;font-size:13px;outline:none;font-family:inherit';
    const lblCss = 'font-size:11px;font-weight:800;text-transform:uppercase;color:#DA251D;letter-spacing:.05em;display:block;margin:0 0 6px';
    const panel = document.createElement('div');
    panel.id = 'p2p_panelLeft';
    panel.style.cssText = 'display:none;flex-direction:column;gap:10px;flex:1';
    panel.innerHTML =
      `<div style="position:relative"><label style="${lblCss}">From (start point)</label>` +
      `<input id="p2p_from" autocomplete="off" placeholder="Branch code, place name (EN / ខ្មែរ) or lat, lng" style="${fieldCss}">` +
      `<div id="p2p_from_menu" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:50;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.15);max-height:300px;overflow:auto"></div></div>` +
      `<div style="text-align:center"><button id="p2p_swap" type="button" title="Swap From and To" style="border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:4px 14px;cursor:pointer;font-size:13px">⇅ Swap</button></div>` +
      `<div style="position:relative"><label style="${lblCss}">To (end point)</label>` +
      `<input id="p2p_to" autocomplete="off" placeholder="Branch code, place name (EN / ខ្មែរ) or lat, lng" style="${fieldCss}">` +
      `<div id="p2p_to_menu" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:50;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.15);max-height:300px;overflow:auto"></div></div>` +
      `<div id="p2p_preview" style="text-align:center;min-height:62px"></div>` +
      `<button id="p2p_add" type="button" class="pm-btn-red" disabled style="width:100%;opacity:.5">➕ Add to list</button>` +
      `<div style="font-size:11px;color:#64748b;line-height:1.5">Searches every branch, market and place in the app. The road distance is an estimate (straight line × ${ROAD_FACTOR}); use “Route” for the real driving route in Google Maps.</div>`;
    left.appendChild(panel);

    const cpanel = document.createElement('div');
    cpanel.id = 'p2p_panelCenter';
    cpanel.style.cssText = 'display:none;flex-direction:column;flex:1;overflow:hidden';
    cpanel.innerHTML =
      `<div class="pm-center-header"><label style="font-size:11px;font-weight:800;text-transform:uppercase;color:#1e293b;letter-spacing:.05em">📍 Point-to-Point list <span id="p2p_count" style="color:#64748b;font-weight:700"></span></label>` +
      `<div style="display:flex;gap:6px"><button id="p2p_copy" type="button" class="pm-btn" style="background:#0284c7;color:#fff;font-weight:700" disabled>📋 Copy (Excel)</button>` +
      `<button id="p2p_csv" type="button" class="pm-btn-red" disabled style="padding:6px 12px!important">📥 CSV</button>` +
      `<button id="p2p_clear" type="button" class="pm-btn pm-btn-danger" disabled>Clear</button></div></div>` +
      `<div class="pm-table-container"><div class="pm-table-wrapper"><table class="pm-results-table"><thead><tr>` +
      `<th style="width:40px;text-align:center">#</th><th>From</th><th>To</th><th style="width:90px">Straight km</th><th style="width:100px">Road km ≈</th><th style="width:80px">Route</th><th style="width:36px"></th>` +
      `</tr></thead><tbody id="p2p_body"></tbody></table></div></div>`;
    center.appendChild(cpanel);

    $('pmModeBatch').addEventListener('click', () => setMode('batch'));
    $('pmModeP2P').addEventListener('click', () => setMode('p2p'));
    setupPicker('from'); setupPicker('to');
    $('p2p_add').addEventListener('click', addPair);
    $('p2p_copy').addEventListener('click', copyAll);
    $('p2p_csv').addEventListener('click', exportCsv);
    $('p2p_clear').addEventListener('click', () => { pairs.length = 0; renderPairs(); });
    $('p2p_swap').addEventListener('click', () => {
      const a = $('p2p_from'), b = $('p2p_to');
      [a.value, b.value] = [b.value, a.value];
      [picked.from, picked.to] = [picked.to, picked.from];
      a.style.borderColor = picked.from ? '#16a34a' : ''; b.style.borderColor = picked.to ? '#16a34a' : '';
      refreshAddState();
    });
    setMode(location.hash === '#p2p' ? 'p2p' : 'batch');
  }

  // pastemaster.js loads its data on DOMContentLoaded; wait for it so branches are available
  document.addEventListener('DOMContentLoaded', () => { setTimeout(init, 0); });
})();
