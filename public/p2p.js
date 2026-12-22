/* Point-to-Point (P2P)
 * Pick a FROM point and a TO point from every known place (branches, markets, villages, famous markets) or type
 * GPS coordinates; get the distance and a Google Maps route.
 *   - Home page: window.mountP2PHome(container)  (also draws the two points + a line on the map)
 *   - Paste Master: auto-adds a "Point to Point" tab with a list of pairs (copy to Excel / CSV)
 * Self-contained: loads its own data when the host page has not (home page).
 */
(function () {
  'use strict';

  const ROAD_FACTOR = 1.3;          // typical road length vs straight line in Cambodia (always labelled "≈")
  let points = null, pointsLoading = null;

  const validLL = (la, lo) => Number.isFinite(la) && Number.isFinite(lo) && la >= 9.5 && la <= 15 && lo >= 102 && lo <= 108;
  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const norm = (s) => String(s || '').normalize('NFC').replace(/\u200B/g, '').replace(/[០-៩]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x17E0 + 48)).toLowerCase();
  function hav(a, b, c, d) {
    const R = 6371, p = Math.PI / 180, x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function parseLL(q) {
    const m = String(q).trim().match(/^([-+]?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*([-+]?\d{1,3}(?:\.\d+)?)$/);
    return m ? { lat: parseFloat(m[1]), lng: parseFloat(m[2]) } : null;
  }
  const mapsUrl = (a, b) => `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}&travelmode=driving`;
  const label = (p) => (p.code ? p.code + ' · ' : '') + p.name + (p.province ? ' (' + p.province + ')' : '');
  // Pasted Google Maps / Apple Maps links. Full links are read instantly in the browser; short links
  // (maps.app.goo.gl ...) are opened by the server. Resolves to {lat,lng,name} or {error}.
  const hasLink = (t) => /https?:\/\/\S+/i.test(t || '');
  const _linkCache = new Map();
  async function resolveMapLink(text) {
    const url = (String(text).match(/https?:\/\/[^\s"'<>]+/i) || [''])[0];
    if (!url) return { error: 'Paste a Google Maps or Apple Maps link' };
    let u = url; try { u = decodeURIComponent(url); } catch (_) {}
    let host = ''; try { host = new URL(url).hostname.toLowerCase(); } catch (_) { return { error: 'Invalid link' }; }
    if (!(/(^|\.)google\.[a-z.]+$/.test(host) || host === 'maps.app.goo.gl' || host === 'goo.gl' || host === 'maps.apple.com')) return { error: 'Only Google Maps and Apple Maps links are supported' };
    const num = '([-+]?\\d{1,3}\\.\\d+)';
    const pats = [new RegExp('!3d' + num + '!4d' + num, 'g'), new RegExp('@' + num + ',' + num), new RegExp('[?&](?:q|query|ll|sll|center|destination|daddr)=' + num + ',\\s*' + num, 'i')];
    for (const re of pats) {
      const all = [...u.matchAll(re.global ? re : new RegExp(re.source, re.flags + 'g'))];
      if (all.length) {
        const m = all[all.length - 1], lat = parseFloat(m[1]), lng = parseFloat(m[2]);
        const pm = u.match(/\/maps\/place\/([^\/@?]+)/i);
        let name = ''; try { name = pm ? decodeURIComponent(pm[1].replace(/\+/g, ' ')) : ''; } catch (_) {}
        if (!validLL(lat, lng)) return { error: 'This link points outside Cambodia' };
        return { lat, lng, name: /^-?\d+\.\d+,/.test(name) ? '' : name };
      }
    }
    if (_linkCache.has(url)) return _linkCache.get(url);
    let out;
    try {
      const r = await fetch('/api/resolve-map-link?url=' + encodeURIComponent(url));
      const j = await r.json().catch(() => ({}));
      out = r.ok && Number.isFinite(j.lat) ? j : { error: j.error || 'Could not read this link' };
    } catch (_) { out = { error: 'Could not open the link. Check your connection.' }; }
    if (!out.error) _linkCache.set(url, out);
    return out;
  }

  // Real driving distance from the server (/api/route). null when unavailable -> callers keep the estimate.
  const _roadCache = new Map();
  function fetchRoad(a, b) {
    const k = [a.lat, a.lng, b.lat, b.lng].map(n => n.toFixed(5)).join(',');
    if (!_roadCache.has(k)) {
      _roadCache.set(k, fetch(`/api/route?fromLat=${a.lat}&fromLng=${a.lng}&toLat=${b.lat}&toLng=${b.lng}`)
        .then(r => (r.ok ? r.json() : null)).then(j => (j && Number.isFinite(j.km) ? j : null)).catch(() => null)
        .then(j => { if (!j) _roadCache.delete(k); return j; }));
    }
    return _roadCache.get(k);
  }
  const fmtTime = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  const getJson = async (url) => { try { const r = await fetch(url); return r.ok ? r.json() : []; } catch (_) { return []; } };

  async function buildPoints() {
    if (points) return points;
    if (pointsLoading) return pointsLoading;
    pointsLoading = (async () => {
      // use the host page's data when present (Paste Master), otherwise fetch (cached by the browser / CDN)
      const [branches, routes, markets] = await Promise.all([
        typeof clientBranches !== 'undefined' && clientBranches.length ? clientBranches : getJson('/data/pickup_branches.json'),
        typeof clientMergedRoutes !== 'undefined' && clientMergedRoutes.length ? clientMergedRoutes : getJson('/data/routes.json'),
        getJson('/data/famous_markets.json')
      ]);
      const list = [];
      branches.forEach(b => {
        const la = Number(b.latitude), lo = Number(b.longitude);
        if (!validLL(la, lo)) return;
        list.push({
          kind: 'Branch', code: b.branch_id, name: b.store_name || b.market || b.branch_id, nameKh: '',
          sub: [b.branch_type, b.district_en, b.province].filter(Boolean).join(' · '), province: b.province || '', lat: la, lng: lo,
          key: norm([b.branch_id, b.store_name, b.market, b.district_en, b.district_kh, b.province, b.province_kh, b.branch_type].join(' | '))
        });
      });
      routes.forEach(r => {
        const la = Number(r.latitude), lo = Number(r.longitude), name = r.market || r.village || r.commune || '';
        if (!name || !validLL(la, lo)) return;
        list.push({
          kind: 'Place', code: '', name, nameKh: r.market_kh || r.village_kh || r.commune_kh || '',
          sub: [r.commune, r.district, r.province].filter(Boolean).join(' · '), province: r.province || '', lat: la, lng: lo,
          key: norm([r.market, r.market_kh, r.village, r.village_kh, r.commune, r.commune_kh, r.district, r.district_kh, r.province, r.province_kh].join(' | '))
        });
      });
      markets.forEach(m => {
        const la = Number(m.latitude), lo = Number(m.longitude);
        if (!validLL(la, lo)) return;
        list.push({
          kind: 'Market', code: '', name: m.market, nameKh: m.market_kh || '',
          sub: [m.district, m.province].filter(Boolean).join(' · '), province: m.province || '', lat: la, lng: lo,
          key: norm([m.market, m.market_kh, (m.aliases || []).join(' '), m.district, m.district_kh, m.province, m.province_kh].join(' | '))
        });
      });
      points = list;
      return list;
    })();
    return pointsLoading;
  }

  function search(q) {
    const nq = norm(q).trim();
    if (!nq || !points) return [];
    const ll = parseLL(q);
    if (ll && validLL(ll.lat, ll.lng)) {
      return [{ kind: 'GPS', code: '', name: `${ll.lat.toFixed(5)}, ${ll.lng.toFixed(5)}`, nameKh: '', sub: 'GPS coordinates', lat: ll.lat, lng: ll.lng, province: '' }];
    }
    const words = nq.split(/\s+/).filter(Boolean), scored = [];
    for (const p of points) {
      if (!words.every(w => p.key.includes(w))) continue;
      const name = norm(p.name), code = norm(p.code);
      let s = 0;
      if (code && code === nq) s += 100; else if (code && code.startsWith(nq)) s += 60;
      if (name === nq) s += 50; else if (name.startsWith(nq)) s += 30; else if (name.includes(nq)) s += 15;
      if (p.kind === 'Branch') s += 3; else if (p.kind === 'Market') s += 2;
      scored.push([s, p]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, 12).map(x => x[1]);
  }

  const KIND_STYLE = {
    Link: 'background:#dcfce7;color:#166534', Branch: 'background:#fee2e2;color:#b91c1c', Market: 'background:#fef3c7;color:#92400e',
    Place: 'background:#e0f2fe;color:#075985', GPS: 'background:#ede9fe;color:#5b21b6'
  };
  const FIELD = 'width:100%;box-sizing:border-box;padding:10px 12px;border:2px solid #e2e8f0;border-radius:10px;font-size:13px;outline:none;font-family:inherit;background:#fff;color:#1e293b';
  const LBL = 'font-size:11px;font-weight:800;text-transform:uppercase;color:#DA251D;letter-spacing:.05em;display:block;margin:0 0 6px';
  const MENU = 'display:none;position:absolute;left:0;right:0;top:100%;z-index:1000;background:#fff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.15);max-height:260px;overflow:auto;text-align:left';

  /* Builds the From / Swap / To pickers + live distance preview into `root`.
   * onChange(from, to) fires whenever the selection changes (either may be null). */
  function mountPicker(root, onChange, onRoad) {
    root.innerHTML =
      `<div style="position:relative"><label style="${LBL}">From (start point)</label>` +
      `<input data-r="from" autocomplete="off" placeholder="Branch code, place name, lat/lng, or paste a Google / Apple Maps link" style="${FIELD}"><div data-m="from" style="${MENU}"></div></div>` +
      `<div style="text-align:center;margin:8px 0"><button type="button" data-r="swap" title="Swap From and To" style="border:1px solid #cbd5e1;background:#fff;border-radius:999px;padding:4px 14px;cursor:pointer;font-size:13px;color:#334155">⇅ Swap</button></div>` +
      `<div style="position:relative"><label style="${LBL}">To (end point)</label>` +
      `<input data-r="to" autocomplete="off" placeholder="Branch code, place name, lat/lng, or paste a Google / Apple Maps link" style="${FIELD}"><div data-m="to" style="${MENU}"></div></div>` +
      `<div data-r="preview" style="text-align:center;min-height:70px;margin-top:10px"></div>`;
    const picked = { from: null, to: null };
    const q = (s) => root.querySelector(s);

    function refresh() {
      const prev = q('[data-r="preview"]');
      if (picked.from && picked.to) {
        const a = picked.from, b = picked.to, d = hav(a.lat, a.lng, b.lat, b.lng);
        const paint = (road) => {
          prev.innerHTML = road
            ? `<div style="font-size:12px;color:#475569">Driving distance</div><div style="font-size:24px;font-weight:800;color:#DA251D">${road.km.toFixed(1)} km</div>` +
              `<div style="font-size:12px;color:#475569">about ${fmtTime(road.minutes)} · straight line ${d.toFixed(1)} km</div>`
            : `<div style="font-size:12px;color:#475569">Straight line</div><div style="font-size:24px;font-weight:800;color:#DA251D">${d.toFixed(1)} km</div>` +
              `<div style="font-size:12px;color:#475569">Road ≈ ${(d * ROAD_FACTOR).toFixed(1)} km (estimate)</div>`;
        };
        paint(null);
        fetchRoad(a, b).then(road => {
          if (picked.from !== a || picked.to !== b) return;   // selection changed meanwhile
          if (road) paint(road);
          onRoad && onRoad(road, a, b);
        });
      } else prev.innerHTML = '';
      onChange && onChange(picked.from, picked.to);
    }

    ['from', 'to'].forEach(side => {
      const input = q(`[data-r="${side}"]`), menu = q(`[data-m="${side}"]`);
      let items = [], active = -1;
      const close = () => { menu.style.display = 'none'; active = -1; };
      const choose = (p) => {
        picked[side] = p; input.value = p.code ? `${p.code} · ${p.name}` : p.name; input.style.borderColor = '#16a34a';
        close(); refresh();
        if (side === 'from' && !picked.to) q('[data-r="to"]').focus();
      };
      const render = () => {
        if (!items.length) { menu.innerHTML = '<div style="padding:10px;color:#64748b;font-size:12px">No match. Try a branch code, a place name (English or Khmer), "lat, lng" or paste a map link.</div>'; menu.style.display = 'block'; return; }
        menu.innerHTML = items.map((p, i) =>
          `<div data-i="${i}" style="padding:8px 10px;cursor:pointer;border-bottom:1px solid #f1f5f9;${i === active ? 'background:#fff1f2' : ''}">` +
          `<span style="font-size:10px;font-weight:800;padding:1px 6px;border-radius:999px;margin-right:6px;${KIND_STYLE[p.kind] || ''}">${esc(p.kind)}</span>` +
          `<b style="font-size:13px">${esc(p.code ? p.code + ' · ' : '')}${esc(p.name)}</b>` +
          (p.nameKh ? ` <span style="font-size:12px;color:#475569">${esc(p.nameKh)}</span>` : '') +
          `<div style="font-size:11px;color:#64748b;margin-top:2px">${esc(p.sub)}</div></div>`).join('');
        menu.style.display = 'block';
        menu.querySelectorAll('[data-i]').forEach(el => {
          const pick = (e) => { e.preventDefault(); choose(items[+el.dataset.i]); };
          el.addEventListener('mousedown', pick); el.addEventListener('touchstart', pick, { passive: false });
        });
      };
      const run = async () => { await buildPoints(); items = search(input.value); active = items.length ? 0 : -1; render(); };
      let linkSeq = 0;
      const note = (html) => { menu.innerHTML = `<div style="padding:10px;font-size:12px;color:#475569">${html}</div>`; menu.style.display = 'block'; };
      const runLink = async () => {
        const seq = ++linkSeq, text = input.value;
        note('🔗 Reading map link…');
        const r = await resolveMapLink(text);
        if (seq !== linkSeq || input.value !== text) return;   // user kept typing
        if (r.error) { note('⚠️ ' + esc(r.error)); input.style.borderColor = '#dc2626'; return; }
        const p = { kind: 'Link', code: '', name: r.name || `Map link (${r.lat.toFixed(5)}, ${r.lng.toFixed(5)})`, nameKh: '', sub: `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)}`, province: '', lat: r.lat, lng: r.lng };
        picked[side] = p; input.value = p.name; input.style.borderColor = '#16a34a'; close(); refresh();
        if (side === 'from' && !picked.to) q('[data-r="to"]').focus();
      };
      input.addEventListener('input', async () => {
        picked[side] = null; input.style.borderColor = ''; refresh();
        if (!input.value.trim()) { close(); return; }
        if (hasLink(input.value)) { await runLink(); return; }
        linkSeq++;
        await run();
      });
      input.addEventListener('focus', () => { buildPoints(); if (input.value.trim() && !picked[side] && !hasLink(input.value)) run(); });
      input.addEventListener('blur', () => setTimeout(close, 150));
      input.addEventListener('keydown', (e) => {
        if (menu.style.display === 'none' || !items.length) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; render(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % items.length; render(); }
        else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) choose(items[active]); }
        else if (e.key === 'Escape') close();
      });
    });

    q('[data-r="swap"]').addEventListener('click', () => {
      const a = q('[data-r="from"]'), b = q('[data-r="to"]');
      [a.value, b.value] = [b.value, a.value];
      [picked.from, picked.to] = [picked.to, picked.from];
      a.style.borderColor = picked.from ? '#16a34a' : ''; b.style.borderColor = picked.to ? '#16a34a' : '';
      refresh();
    });
    buildPoints();
    return { picked, focus: () => q('[data-r="from"]').focus() };
  }

  /* ───────────── Home page ───────────── */
  let homeLayer = null;
  function clearHomeMap() {
    try { if (homeLayer && typeof map !== 'undefined' && map) map.removeLayer(homeLayer); } catch (_) {}
    homeLayer = null;
  }
  window.clearP2PMap = clearHomeMap;

  function drawOnMap(a, b) {
    if (typeof map === 'undefined' || !map || typeof L === 'undefined') return;
    clearHomeMap();
    if (!a && !b) return;
    homeLayer = L.layerGroup().addTo(map);
    const pin = (p, txt, color) => L.circleMarker([p.lat, p.lng], { radius: 9, color: '#fff', weight: 3, fillColor: color, fillOpacity: 1 })
      .bindTooltip(`<b>${txt}</b> ${esc(p.name)}`, { permanent: true, direction: 'top', offset: [0, -8] }).addTo(homeLayer);
    if (a) pin(a, 'A', '#16a34a');
    if (b) pin(b, 'B', '#DA251D');
    if (a && b) {
      // Straight dashed line first (instant, and the fallback if the routing service is down) ...
      const layer = homeLayer;
      const straight = L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#DA251D', weight: 4, dashArray: '8 8', opacity: .85 }).addTo(layer);
      map.fitBounds([[a.lat, a.lng], [b.lat, b.lng]], { padding: [60, 60], maxZoom: 15 });
      // ... then swap it for the real road route when the server returns it
      fetchRoad(a, b).then(j => {
        if (!j || !Array.isArray(j.geometry) || j.geometry.length < 2 || homeLayer !== layer) return;
        layer.removeLayer(straight);
        const road = L.polyline(j.geometry, { color: '#DA251D', weight: 5, opacity: .9, lineJoin: 'round' }).addTo(layer);
        map.fitBounds(road.getBounds(), { padding: [60, 60], maxZoom: 15 });
      });
    } else {
      const p = a || b; map.setView([p.lat, p.lng], Math.max(map.getZoom(), 12));
    }
  }

  window.mountP2PHome = function (container) {
    container.innerHTML =
      `<div style="padding:16px;font-family:var(--font-sans,inherit)">` +
      `<div style="font-size:16px;font-weight:800;color:#1e293b;margin-bottom:4px">📍 Point to Point</div>` +
      `<div style="font-size:12px;color:#64748b;margin-bottom:14px">Choose any start and end point to see the distance and route.</div>` +
      `<div data-r="picker"></div><div data-r="actions" style="display:none;margin-top:10px;gap:8px;flex-direction:column"></div>` +
      `<div style="margin-top:18px;font-size:11.5px;color:#64748b;line-height:1.5">Searches every branch, market and place, or paste a Google Maps / Apple Maps link. Driving distance comes from a routing service; if it is unavailable an estimate (straight line × ${ROAD_FACTOR}) is shown.` +
      ` Need many addresses at once? <a href="/pastemaster" style="color:#DA251D;font-weight:700">Open Paste Master</a>.</div></div>`;
    const actions = container.querySelector('[data-r="actions"]');
    let road = null;
    const ctl = mountPicker(container.querySelector('[data-r="picker"]'), (a, b) => {
      drawOnMap(a, b);
      road = null;
      if (a && b) {
        const km = hav(a.lat, a.lng, b.lat, b.lng);
        actions.style.display = 'flex';
        actions.innerHTML =
          `<a href="${mapsUrl(a, b)}" target="_blank" rel="noopener" style="display:block;text-align:center;background:#DA251D;color:#fff;font-weight:800;font-size:13px;padding:11px;border-radius:10px;text-decoration:none">Open route in Google Maps ↗</a>` +
          `<button type="button" data-r="copy" style="border:1px solid #cbd5e1;background:#fff;border-radius:10px;padding:10px;font-weight:700;font-size:12.5px;cursor:pointer;color:#334155">📋 Copy summary</button>`;
        actions.querySelector('[data-r="copy"]').addEventListener('click', (e) => {
          const text = `${label(a)} → ${label(b)}: ` + (road ? `${road.km.toFixed(1)} km by road (about ${fmtTime(road.minutes)})` : `${km.toFixed(1)} km straight line, ≈ ${(km * ROAD_FACTOR).toFixed(1)} km by road (estimate)`) + `\n${mapsUrl(a, b)}`;
          const btn = e.currentTarget, old = btn.textContent;
          const done = () => { btn.textContent = '✅ Copied'; setTimeout(() => { btn.textContent = old; }, 1500); };
          (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(done).catch(() => {
            const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select();
            try { document.execCommand('copy'); done(); } catch (_) {} t.remove();
          });
        });
      } else { actions.style.display = 'none'; actions.innerHTML = ''; }
    }, (r) => { road = r; });
    setTimeout(() => { if (!/Mobi|Android/i.test(navigator.userAgent)) ctl.focus(); }, 50);
  };

  /* ───────────── Paste Master ───────────── */
  function initPasteMaster() {
    const left = document.querySelector('.pm-left-col'), center = document.querySelector('.pm-center-col');
    if (!left || !center) return;
    const pairs = [];
    const $ = (id) => document.getElementById(id);
    const tabStyle = (on) => `flex:1;padding:8px 6px;border:none;border-radius:8px;font-weight:800;font-size:12px;cursor:pointer;` +
      (on ? 'background:#DA251D;color:#fff' : 'background:#f1f5f9;color:#334155');

    const tabs = document.createElement('div');
    tabs.style.cssText = 'display:flex;gap:6px;margin-bottom:12px';
    tabs.innerHTML = '<button id="pmModeBatch" type="button">📋 Batch addresses</button><button id="pmModeP2P" type="button">📍 Point to Point</button>';
    left.insertBefore(tabs, left.firstChild);

    const panel = document.createElement('div');
    panel.id = 'p2p_panelLeft'; panel.style.cssText = 'display:none;flex-direction:column;flex:1';
    panel.innerHTML = '<div id="p2p_picker"></div><button id="p2p_add" type="button" class="pm-btn-red" disabled style="width:100%;opacity:.5;margin-top:10px">➕ Add to list</button>' +
      `<div style="font-size:11px;color:#64748b;line-height:1.5;margin-top:10px">Searches every branch, market and place in the app. Driving distance comes from a routing service; “≈” means it was unavailable and the estimate (straight line × ${ROAD_FACTOR}) is shown.</div>`;
    left.appendChild(panel);

    const cpanel = document.createElement('div');
    cpanel.id = 'p2p_panelCenter'; cpanel.style.cssText = 'display:none;flex-direction:column;flex:1;overflow:hidden';
    cpanel.innerHTML =
      `<div class="pm-center-header"><label style="font-size:11px;font-weight:800;text-transform:uppercase;color:#1e293b;letter-spacing:.05em">📍 Point-to-Point list <span id="p2p_count" style="color:#64748b;font-weight:700"></span></label>` +
      `<div style="display:flex;gap:6px"><button id="p2p_copy" type="button" class="pm-btn" style="background:#0284c7;color:#fff;font-weight:700" disabled>📋 Copy (Excel)</button>` +
      `<button id="p2p_csv" type="button" class="pm-btn-red" disabled style="padding:6px 12px!important">📥 CSV</button>` +
      `<button id="p2p_clear" type="button" class="pm-btn pm-btn-danger" disabled>Clear</button></div></div>` +
      `<div class="pm-table-container"><div class="pm-table-wrapper"><table class="pm-results-table"><thead><tr>` +
      `<th style="width:40px;text-align:center">#</th><th>From</th><th>To</th><th style="width:90px">Straight km</th><th style="width:120px">Driving km</th><th style="width:80px">Route</th><th style="width:36px"></th>` +
      `</tr></thead><tbody id="p2p_body"></tbody></table></div></div>`;
    center.appendChild(cpanel);

    const ctl = mountPicker($('p2p_picker'), (a, b) => {
      const ok = !!(a && b); $('p2p_add').disabled = !ok; $('p2p_add').style.opacity = ok ? '1' : '.5';
    });

    function renderPairs() {
      const body = $('p2p_body');
      body.innerHTML = pairs.length ? pairs.map((r, i) =>
        `<tr><td style="text-align:center">${i + 1}</td><td>${esc(label(r.from))}</td><td>${esc(label(r.to))}</td>` +
        `<td style="text-align:right;font-weight:700">${r.km.toFixed(1)}</td><td style="text-align:right">${r.road ? `<b>${r.road.km.toFixed(1)}</b> <span style="color:#64748b;font-size:11px">(${fmtTime(r.road.minutes)})</span>` : `≈ ${(r.km * ROAD_FACTOR).toFixed(1)}`}</td>` +
        `<td style="text-align:center"><a href="${mapsUrl(r.from, r.to)}" target="_blank" rel="noopener" style="color:#334155">Route ↗</a></td>` +
        `<td style="text-align:center"><button data-rm="${i}" title="Remove" style="border:none;background:none;cursor:pointer;color:#94a3b8;font-size:14px">✕</button></td></tr>`).join('')
        : '<tr><td colspan="7" style="text-align:center;padding:40px;color:#64748b">Pick a FROM point and a TO point, then press “Add to list”. Add as many pairs as you need.</td></tr>';
      body.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => { pairs.splice(+b.dataset.rm, 1); renderPairs(); }));
      $('p2p_count').textContent = pairs.length ? `${pairs.length} pair${pairs.length > 1 ? 's' : ''}` : '';
      ['p2p_copy', 'p2p_csv', 'p2p_clear'].forEach(id => { $(id).disabled = !pairs.length; });
    }
    const header = ['#', 'From code', 'From name', 'From province', 'From lat', 'From lng', 'To code', 'To name', 'To province', 'To lat', 'To lng', 'Straight km', 'Driving km', 'Driving minutes', 'Route link'];
    const toRow = (r, i) => [i + 1, r.from.code, r.from.name, r.from.province, r.from.lat, r.from.lng, r.to.code, r.to.name, r.to.province, r.to.lat, r.to.lng,
      r.km.toFixed(1), r.road ? r.road.km.toFixed(1) : '≈ ' + (r.km * ROAD_FACTOR).toFixed(1), r.road ? r.road.minutes : '', mapsUrl(r.from, r.to)];

    $('p2p_add').addEventListener('click', () => {
      const { from, to } = ctl.picked; if (!(from && to)) return;
      const row = { from, to, km: hav(from.lat, from.lng, to.lat, to.lng), road: null };
      pairs.push(row); renderPairs();
      fetchRoad(from, to).then(r => { if (r) { row.road = r; renderPairs(); } });
    });
    $('p2p_copy').addEventListener('click', () => {
      const tsv = [header, ...pairs.map(toRow)].map(r => r.map(c => String(c == null ? '' : c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
      if (typeof copyTextWithToast === 'function') copyTextWithToast(tsv, $('p2p_copy'));
    });
    $('p2p_csv').addEventListener('click', () => {
      const q = (c) => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"';
      const safe = (c) => (typeof c === 'string' && /^[=+\-@]/.test(c) ? "'" + c : c);   // never let a spreadsheet run a formula
      const csv = '\ufeff' + [header, ...pairs.map(toRow)].map(r => r.map(c => q(safe(c))).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = 'point_to_point_' + new Date().toISOString().slice(0, 10) + '.csv';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('p2p_clear').addEventListener('click', () => { pairs.length = 0; renderPairs(); });

    function setMode(mode) {
      const p2p = mode === 'p2p';
      panel.style.display = p2p ? 'flex' : 'none'; cpanel.style.display = p2p ? 'flex' : 'none';
      left.querySelector(':scope > .pm-input-wrapper').style.display = p2p ? 'none' : 'flex';
      center.querySelector(':scope > .pm-center-header').style.display = p2p ? 'none' : '';
      center.querySelector(':scope > .pm-table-container').style.display = p2p ? 'none' : '';
      const footer = document.querySelector('.pm-footer'); if (footer) footer.style.display = p2p ? 'none' : '';
      $('pmModeBatch').style.cssText = tabStyle(!p2p); $('pmModeP2P').style.cssText = tabStyle(p2p);
      if (p2p) renderPairs();
      try { history.replaceState(null, '', p2p ? '#p2p' : location.pathname + location.search); } catch (_) {}
    }
    $('pmModeBatch').addEventListener('click', () => setMode('batch'));
    $('pmModeP2P').addEventListener('click', () => setMode('p2p'));
    setMode(location.hash === '#p2p' ? 'p2p' : 'batch');
  }

  document.addEventListener('DOMContentLoaded', () => { if (document.querySelector('.pm-left-col')) setTimeout(initPasteMaster, 0); });
})();
