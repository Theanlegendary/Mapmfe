/* ── Cambodia Route & Branch Maps JS // Metfone Express Customer Service ── */
const API = '';

// ── PWA Install Prompt (captured globally before user interaction) ────────────
let deferredPwaInstallPrompt = null;
let pwaInstalled = false;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPwaInstallPrompt = e;
  console.log('[PWA] Install prompt ready');
  // Update any visible install button
  const installBtn = document.getElementById('pwaInstallBtn');
  if (installBtn) {
    installBtn.style.display = 'flex';
    installBtn.textContent = '📲 Install App';
  }
});

window.addEventListener('appinstalled', () => {
  pwaInstalled = true;
  deferredPwaInstallPrompt = null;
  console.log('[PWA] App installed successfully');
});

// ─────────────────────────────────────────────────────────────────────────────
// Staff helpers: tap-to-call phone, directions, near-me (GPS), shareable links
// ─────────────────────────────────────────────────────────────────────────────
const _initialParams = new URLSearchParams(location.search); // read BEFORE the UI resets the URL

function formatPhone(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10) return d.replace(/(\d{4})(\d{3})(\d{3})/, '$1 $2 $3');
  if (d.length === 9)  return d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3');
  return d;
}

function _validLatLng(lat, lng) {
  lat = parseFloat(lat); lng = parseFloat(lng);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

// Google Maps turn-by-turn from the user's current position to the destination
function directionsUrl(lat, lng) {
  const c = _validLatLng(lat, lng);
  return c ? `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}&travelmode=driving` : '';
}

// Plain text links (no colored buttons / emoji): one neutral colour, underlined so it still reads as tappable
const _actionBtnStyle = 'font-family:var(--font-sans, inherit); font-size:12px; font-weight:600; color:#334155; text-decoration:underline; text-underline-offset:2px; line-height:1.4;';

// Row with tap-to-call phone number (if the record has one) and Directions
function poActionsRowHtml(r) {
  const digits = String((r && r.phone_number) || '').replace(/\D/g, '');
  const phone = digits.length >= 8 && digits.length <= 12
    ? `<a href="tel:${digits}" onclick="event.stopPropagation()" title="Call this branch" style="${_actionBtnStyle}">${formatPhone(digits)}</a>` : '';
  const dUrl = directionsUrl(r && r.latitude, r && r.longitude);
  const dir = dUrl
    ? `<a href="${dUrl}" target="_blank" rel="noopener" onclick="event.stopPropagation()" title="Directions from my location" style="${_actionBtnStyle}">Directions</a>` : '';
  return (phone || dir) ? `<div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center; margin-top:6px;">${phone}${phone && dir ? '<span style="color:#cbd5e1;">·</span>' : ''}${dir}</div>` : '';
}

function showMiniToast(msg) {
  const t = document.createElement('div');
  t.textContent = msg;
  t.style.cssText = 'position:fixed; bottom:28px; left:50%; transform:translateX(-50%); background:#1e293b; color:#fff; font-size:13px; font-weight:600; padding:10px 18px; border-radius:50px; box-shadow:0 8px 24px rgba(0,0,0,.25); z-index:99998; opacity:0; transition:opacity .25s;';
  document.body.appendChild(t);
  requestAnimationFrame(() => { t.style.opacity = '1'; });
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 2200);
}

// Keep the address bar in sync with the current search so it can be shared
function updateShareUrl(params) {
  try {
    const qs = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') qs.set(k, v); });
    if (typeof activeTypeFilter !== 'undefined' && activeTypeFilter) qs.set('type', activeTypeFilter);   // branch-type filter is part of the link
    const url = location.pathname + (qs.toString() ? '?' + qs.toString() : '');
    history.replaceState(null, '', url);
  } catch (_) { /* history API unavailable: ignore */ }
}

function updateShareUrlForLocation(loc) {
  if (!loc) return;
  const c = _validLatLng(loc.latitude, loc.longitude);
  if (!c) return;
  const cur = new URLSearchParams(location.search).get('q');
  if (cur && searchInput && cur === searchInput.value.trim()) return; // a text-search link is already set
  const name = loc.market || loc.store_name || loc.village || loc.commune || '';
  updateShareUrl({ ll: `${c.lat.toFixed(6)},${c.lng.toFixed(6)}`, n: String(name).slice(0, 80) });
}

async function shareCurrentLink() {
  if (!location.search) {
    showMiniToast('Search or pick a location first, then share it');
    return;
  }
  const url = location.href;
  if (navigator.share && /Mobi|Android/i.test(navigator.userAgent)) {
    try { await navigator.share({ title: 'Metfone Express Grid', url }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try {
    if (navigator.clipboard) await navigator.clipboard.writeText(url);
    else copyToClipboard(url);
    showMiniToast('🔗 Link copied');
  } catch (_) { showMiniToast('Could not copy link'); }
}

// Jump to raw coordinates and list the nearest post offices (same flow as typing GPS coordinates)
function goToCoordinates(lat, lng, label) {
  const c = _validLatLng(lat, lng);
  if (!c) return;
  const name = label || `GPS Coordinates: ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
  searchInput.value = `${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
  clearBtn.style.display = 'block';
  closeAutocomplete();
  const selectedLoc = {
    id: 'target_' + Date.now(),
    market: name,
    latitude: c.lat,
    longitude: c.lng,
    province: 'GPS Location',
    district: '',
    google_maps_url: `https://www.google.com/maps?q=${c.lat},${c.lng}`
  };
  selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
}

function findNearMe() {
  if (!navigator.geolocation) {
    customAlert('This browser does not support GPS location.', 'Near me');
    return;
  }
  showMiniToast('📍 Finding your location…');
  navigator.geolocation.getCurrentPosition(pos => {
    const { latitude, longitude, accuracy } = pos.coords;
    if (!(latitude >= 9.5 && latitude <= 15.0 && longitude >= 102.0 && longitude <= 108.0)) {
      customAlert('Your current location appears to be outside Cambodia, so there are no branches to show.', 'Near me');
      return;
    }
    goToCoordinates(latitude, longitude, `My location (±${Math.round(accuracy)} m)`);
  }, err => {
    const msg = err && err.code === 1
      ? 'Location permission was denied. Allow location access for this site in your browser settings, then try again.'
      : 'Could not get your location. Check that GPS is on and try again.';
    customAlert(msg, 'Near me');
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
}

function setupStaffMapControls() {
  const ctl = L.control({ position: 'topright' });
  ctl.onAdd = () => {
    const box = L.DomUtil.create('div', 'leaflet-bar staff-map-controls');
    box.innerHTML =
      '<a href="#" id="nearMeBtn" role="button" title="Near me: find the closest branches using GPS" aria-label="Near me">📍</a>' +
      '<a href="#" id="shareLinkBtn" role="button" title="Copy / share link to this search" aria-label="Share link">🔗</a>';
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.on(box.querySelector('#nearMeBtn'), 'click', e => { L.DomEvent.preventDefault(e); findNearMe(); });
    L.DomEvent.on(box.querySelector('#shareLinkBtn'), 'click', e => { L.DomEvent.preventDefault(e); shareCurrentLink(); });
    return box;
  };
  ctl.addTo(map);
}

// Open a shared link: ?q=<search text> or ?ll=<lat,lng>&n=<name>
function applyDeepLink() {
  const ll = _initialParams.get('ll');
  const q = (_initialParams.get('q') || '').trim().slice(0, 200);
  // ?type=Agent | Showroom | Post Office  (filter only, or combined with q / ll)
  const linkType = ['Post Office', 'Agent', 'Showroom'].includes(_initialParams.get('type')) ? _initialParams.get('type') : '';
  if (linkType) {
    if (!ll && !q) { setTypeFilter(linkType); return; }
    activeTypeFilter = linkType;
    document.querySelectorAll('#typeFilter .type-chip').forEach(c => c.classList.toggle('active', c.dataset.type === linkType));
  }
  if (ll) {
    const [la, lo] = ll.split(',');
    const c = _validLatLng(la, lo);
    if (c && c.lat >= 9.5 && c.lat <= 15 && c.lng >= 102 && c.lng <= 108) {
      goToCoordinates(c.lat, c.lng, (_initialParams.get('n') || '').trim().slice(0, 80) || null);
      return;
    }
  }
  if (q) {
    searchInput.value = q;
    clearBtn.style.display = 'block';
    runSmartFind();
  }
}

// Open a pin's popup once the map has finished flying to it and the (clustered) pin is actually on the map.
// (A fixed 1.2 s timer fired too early on slower phones, so the popup never appeared.)
function openMarkerPopupWhenReady(marker) {
  let done = false;
  const open = () => {
    if (done) return; done = true;
    try { markerClusterGroup.zoomToShowLayer(marker, () => marker.openPopup()); } catch (_) { marker.openPopup(); }
  };
  map.once('moveend', () => setTimeout(open, 150));
  setTimeout(open, 2500);   // fallback if the map was already there and never moves
}

// On phones the search/results live in a full-screen drawer; close it when the user picks a branch so the map shows
function closeMobileDrawerIfOpen() {
  if (window.innerWidth <= 768 && typeof window.closeMobileDrawer === 'function') window.closeMobileDrawer();
}

// Copy to Clipboard Utility
function copyToClipboard(text, element) {
  if (!text) return;
  if (!navigator.clipboard) {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand('copy');
    } catch (err) {
      console.error('Fallback copy failed', err);
    }
    document.body.removeChild(textArea);
  } else {
    navigator.clipboard.writeText(text).catch(err => {
      console.error('Async copy failed', err);
    });
  }

  // Visual feedback
  if (element) {
    const originalHTML = element.innerHTML;
    element.innerHTML = `<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#22c55e" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;"><polyline points="20 6 9 17 4 12"></polyline></svg>`;
    element.style.pointerEvents = 'none';
    setTimeout(() => {
      element.innerHTML = originalHTML;
      element.style.pointerEvents = 'auto';
    }, 1500);
  }
}


// App State
let map;
let tileLayers = {};
let activeTileLayer = null;
let markerClusterGroup; // Layer to hold all map markers
let vectorLayerGroup; // Layer to hold all polylines and circles
let activeMarkers = []; // Array of currently rendered markers
let currentResults = [];
let currentPage = 1;
const limit = 50;

// Client-Side Database Cache (for ultra-high scaling & instant offline search)
let clientRoutes = [];
let clientBranches = [];
let clientMarkets = [];
let clientMergedRoutes = [];
let clientMarketFuse = null;
let clientBranchFuse = null;
const clientTranslationDict = {};
const clientKhmerToEnglishDict = {};
const clientKhmerToEnglishManual = {
  'ព្រៃស': 'prey sar',
  'ចោមចៅ': 'chom chao',
  'ទឹកថ្លា': 'tuek thla',
  'ស្ទឹងមានជ័យ': 'steung meanchey',
  'បឹងកេងកង': 'boeng keng kang',
  'ទួលគោក': 'tuol kouk',
  'ដូនពេញ': 'daun penh',
  'ប្រាំពីរមករា': 'prampir meakkara',
  'សែនសុខ': 'sen sok',
  'ដង្កោ': 'dangkao',
  'មានជ័យ': 'meanchey',
  'ជ្រោយចង្វារ': 'chroy changvar',
  'ព្រែកព្នៅ': 'prek pnov',
  'ច្បារអំពៅ': 'chbar ampov',
  'កំបូល': 'kamboul',
  'កោះដាច់': 'koh dach',
  'ភ្នំពេញថ្មី': 'phnom penh thmei',
  'សណ្ដែក': 'sandaek',
  'ផ្សារសណ្ដែក': 'phsar sandaek'
};

// Sticker Labels State
let showLabelsToggle = true; // default on
let labelSize = 'normal';    // default normal (medium)
let labelContentMode = 'id'; // default to only show post code / ID
let activeStickerMarkers = [];

// ── Feature 1: Province Bounding-Box Bias ────────────────────────────────────
// Used to spatially bias geocoder requests when a province is selected.
// Format: [minLat, minLng, maxLat, maxLng]
const PROVINCE_BBOXES = {
  'phnom penh':        [11.4490, 104.7500, 11.6890, 104.9900],
  'kandal':            [11.0000, 104.5000, 11.6500, 105.3000],
  'kampong cham':      [11.4500, 105.3000, 12.4000, 106.0000],
  'kampong chhnang':   [11.6000, 103.9000, 12.3000, 104.8000],
  'kampong speu':      [10.9000, 103.6000, 11.8000, 104.5000],
  'kampong thom':      [12.0000, 104.3000, 13.0000, 105.5000],
  'kampot':            [10.2000, 103.7500, 11.0000, 104.5000],
  'banteay meanchey':  [13.3000, 102.3000, 14.0000, 103.2000],
  'battambang':        [12.4000, 102.5000, 13.5000, 103.4000],
  'siem reap':         [12.7000, 103.4000, 14.0000, 104.3000],
  'preah vihear':      [13.5000, 104.4000, 14.6000, 106.0000],
  'stung treng':       [13.0000, 105.5000, 14.6000, 107.0000],
  'ratanakiri':        [13.0000, 106.0000, 14.6000, 107.5000],
  'mondulkiri':        [11.8000, 106.0000, 13.0000, 107.5000],
  'kratie':            [11.5000, 105.4000, 13.2000, 106.5000],
  'prey veng':         [10.7000, 105.0000, 11.6000, 106.0000],
  'svay rieng':        [10.8000, 105.5000, 11.5000, 106.0000],
  'takeo':             [10.4000, 104.0000, 11.2000, 105.0000],
  'kep':               [10.3500, 104.2500, 10.6500, 104.5500],
  'kampot':            [10.2000, 103.7500, 11.0000, 104.5000],
  'koh kong':          [ 9.7000, 102.8000, 11.7000, 103.8000],
  'pursat':            [11.3000, 102.4000, 12.9000, 103.9000],
  'pailin':            [12.6000, 102.2000, 13.0000, 102.7000],
  'otdar meanchey':    [13.5000, 103.1000, 14.5000, 104.1000],
  'preah sihanouk':    [10.3000, 103.2000, 10.9000, 104.0000],
  'tboung khmum':      [11.4500, 105.7000, 12.4000, 106.5000]
};

// Returns "minLng,minLat,maxLng,maxLat" string for Nominatim viewbox param, or '' if unknown
function getBboxForProvince(provinceName) {
  if (!provinceName) return '';
  const key = provinceName.trim().toLowerCase();
  // Try exact key first, then partial match
  if (PROVINCE_BBOXES[key]) {
    const [minLat, minLng, maxLat, maxLng] = PROVINCE_BBOXES[key];
    return `${minLng},${minLat},${maxLng},${maxLat}`;
  }
  for (const [k, bbox] of Object.entries(PROVINCE_BBOXES)) {
    if (key.includes(k) || k.includes(key)) {
      const [minLat, minLng, maxLat, maxLng] = bbox;
      return `${minLng},${minLat},${maxLng},${maxLat}`;
    }
  }
  return '';
}

// ── Feature 2: Levenshtein "Did You Mean?" ───────────────────────────────────
function levenshteinDistance(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i-1] === b[j-1]
        ? dp[i-1][j-1]
        : 1 + Math.min(dp[i-1][j], dp[i][j-1], dp[i-1][j-1]);
    }
  }
  return dp[m][n];
}

// Returns up to `limit` best-matching names from local DB for a mis-typed query
function getDidYouMeanSuggestions(rawQuery, maxResults = 3) {
  const q = stripAdministrativePrefixes(normalizeKhmer(rawQuery).toLowerCase());
  if (!q || q.length < 2) return [];

  const candidates = [];

  // Collect all unique names from local DB
  const seen = new Set();
  const addCandidate = (name, record) => {
    if (!name) return;
    const norm = stripAdministrativePrefixes(normalizeKhmer(name).toLowerCase());
    if (!norm || norm.length < 2 || seen.has(norm)) return;
    seen.add(norm);
    // Only suggest names that share at least one starting character (avoids wildly irrelevant suggestions)
    if (norm[0] !== q[0] && norm.length > 3 && q.length > 3) return;
    const dist = levenshteinDistance(q, norm);
    // Normalised score: 0 = perfect, 1 = completely different
    const score = dist / Math.max(q.length, norm.length);
    if (score <= 0.55) candidates.push({ name, norm, dist, score, record });
  };

  clientMergedRoutes.forEach(r => {
    addCandidate(r.market, r);
    addCandidate(r.market_kh, r);
    addCandidate(r.village, r);
    addCandidate(r.commune, r);
  });
  clientBranches.forEach(b => {
    addCandidate(b.store_name, b);
    addCandidate(b.store_code, b);
  });

  return candidates
    .sort((a, b) => a.score - b.score)
    .slice(0, maxResults);
}

// DOM Elements
const searchInput = document.getElementById('searchInput');
const clearBtn = document.getElementById('clearBtn');
const searchBtn = document.getElementById('searchBtn');
const provinceSelect = document.getElementById('provinceSelect');
const autocompleteDropdown = document.getElementById('autocompleteDropdown');
const resultsCount = document.getElementById('resultsCount');
const resultsList = document.getElementById('resultsList');
const footerStats = document.getElementById('footerStats');

// States DOM
const stateWelcome = document.getElementById('stateWelcome');
const stateLoading = document.getElementById('stateLoading');
const stateEmpty = document.getElementById('stateEmpty');

// Custom Red Location Pin (Post Office / Branch) 
const redIcon = L.divIcon({
  html: `
    <div style="position:relative; width:32px; height:40px;">
      <svg viewBox="0 0 24 36" width="32" height="40" style="filter: drop-shadow(0 3px 6px rgba(220,38,38,0.4));">
        <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="#dc2626"/>
        <circle cx="12" cy="12" r="5" fill="#ffffff"/>
      </svg>
    </div>
  `,
  className: 'custom-eco-pin',
  iconSize: [32, 40],
  iconAnchor: [16, 40],
  popupAnchor: [0, -36]
});

// Custom BIG GLOWING Pin for #1 Nearest Post Office Branch ("nearest must be bigger than normal")
const nearestBranchIcon = L.divIcon({
  html: `
    <div style="position:relative; width:48px; height:58px; display:flex; align-items:center; justify-content:center;">
      <svg viewBox="0 0 24 36" width="46" height="56" style="filter: drop-shadow(0 6px 14px rgba(220,38,38,0.65)); position:relative; z-index:2;">
        <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="#dc2626" stroke="#ffffff" stroke-width="1.8"/>
        <circle cx="12" cy="12" r="6.5" fill="#fbbf24"/>
        <text x="12" y="15.5" font-size="9" font-weight="900" fill="#7f1d1d" text-anchor="middle" font-family="sans-serif">#1</text>
      </svg>
      <div style="position:absolute; top:-8px; background:linear-gradient(135deg, #fbbf24, #f59e0b); color:#7f1d1d; font-size:9.5px; font-weight:900; padding:2px 7px; border-radius:10px; border:1.8px solid #ffffff; box-shadow:0 3px 8px rgba(0,0,0,0.3); white-space:nowrap; z-index:3; font-family:sans-serif; letter-spacing:0.02em;">
        🏆 NEAREST #1
      </div>
    </div>
  `,
  className: 'custom-eco-pin nearest-pin-animated',
  iconSize: [48, 58],
  iconAnchor: [24, 58],
  popupAnchor: [0, -52]
});

// Custom Yellow Target Pin (Search target / Market - the ONE result for nearby search)
const marketIcon = L.divIcon({
  html: `
    <div style="position:relative; width:36px; height:44px;">
      <svg viewBox="0 0 24 36" width="36" height="44" style="filter: drop-shadow(0 4px 8px rgba(202,138,4,0.45));">
        <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="#eab308"/>
        <circle cx="12" cy="12" r="5" fill="#ffffff"/>
      </svg>
    </div>
  `,
  className: 'custom-eco-pin',
  iconSize: [36, 44],
  iconAnchor: [18, 44],
  popupAnchor: [0, -40]
});

const selectedMarketIcon = L.divIcon({
  html: `
    <div style="position:relative; width:40px; height:48px;">
      <svg viewBox="0 0 24 36" width="40" height="48" style="filter: drop-shadow(0 5px 10px rgba(202,138,4,0.5));">
        <path d="M12 0C5.4 0 0 5.4 0 12c0 9 12 24 12 24s12-15 12-24C24 5.4 18.6 0 12 0z" fill="#eab308"/>
        <circle cx="12" cy="12" r="6" fill="#ffffff"/>
        <circle cx="12" cy="12" r="3" fill="#eab308"/>
      </svg>
    </div>
  `,
  className: 'custom-eco-pin',
  iconSize: [40, 48],
  iconAnchor: [20, 48],
  popupAnchor: [0, -44]
});

// Initialize Application
(async function init() {
  const startTime = Date.now();
  initMap();
  setupThemeSwitcher();
  await loadClientData({ background: true });
  await loadStats();
  setupEventListeners();
  setupTypeFilter();
  setupLabelsControl();
  setupMobileDrawer();
  let _layoutTimer;
  window.addEventListener('resize', () => { clearTimeout(_layoutTimer); _layoutTimer = setTimeout(syncLayoutWithViewport, 150); });
  setupHamburgerMenu();
  setupSidebarResizer();
  setupSidebarCurtain();
  renderMobileQuickChips(); // Initialize category chips for mobile
  // Clear/empty map state at startup
  showState('welcome');

  // Enforce a minimum of 4 seconds loading screen for branding & training presentation stability
  const elapsed = Date.now() - startTime;
  const minWait = 250;
  if (elapsed < minWait) {
    await new Promise(resolve => setTimeout(resolve, minWait - elapsed));
  }

  // Fade out and hide the loading overlay
  const overlay = document.getElementById('loadingOverlay');
  if (overlay) {
    overlay.style.opacity = '0';
    overlay.style.pointerEvents = 'none';
    setTimeout(() => {
      overlay.style.display = 'none';
    }, 500);
  }
  applyDeepLink();
})();

// Map tiles are drawn at fractional sizes at fractional zoom / browser zoom levels, which leaves hairline gaps
// between them. Making every tile 1px larger overlaps the neighbours and hides the gaps.
if (typeof L !== 'undefined' && L.GridLayer && !L.GridLayer.prototype._seamFixApplied) {
  const _origInitTile = L.GridLayer.prototype._initTile;
  L.GridLayer.include({
    _seamFixApplied: true,
    _initTile: function (tile) {
      _origInitTile.call(this, tile);
      // On whole-number pixel ratios (100% / 200% browser zoom) tiles already line up exactly, and stretching them
      // by 1px only blurs their edges into visible white grid lines. Overlap only on fractional ratios.
      // ...but when the map is at a fractional zoom (this map uses quarter-zoom steps) the tiles are scaled by a
      // non-integer factor, so hairline gaps appear even at 100%: overlap then too.
      const fractionalZoom = this._map && (this._map.getZoom() % 1 !== 0 || this._tileZoom !== this._map.getZoom());
      if (Number.isInteger(window.devicePixelRatio) && !fractionalZoom) return;
      const size = this.getTileSize();
      tile.style.width = (size.x + 1) + 'px';
      tile.style.height = (size.y + 1) + 'px';
    }
  });
}

// Initialize Leaflet Map
function initMap() {
  map = L.map('map', {
    zoomControl: false,
    // Keep the view on Cambodia (branches span 10.4-14.4N, 102.4-107.4E) so neighbouring countries stay mostly out of sight.
    maxBounds: L.latLngBounds([9.9, 101.9], [15.1, 108.2]),
    maxBoundsViscosity: 0.85, // firm edge: it pushes back instead of letting the map drift away
    minZoom: 6.25,
    zoomSnap: 0.25,          // Sub-pixel smooth zoom steps
    zoomDelta: 0.5,           // Fast responsive zoom steps
    wheelPxPerZoomLevel: 60,  // Smooth mouse wheel zoom speed
    wheelDebounceTime: 20,    // Instant scroll wheel reaction
    tapHold: false,           // Prevent touch tap hold delay
    bounceAtZoomLimits: false
  }).setView([12.5657, 104.9910], 7.5);

  // Basemaps. Carto's raster tiles now return an "API KEY REQUIRED" watermark, so use key-free sources:
  // OpenStreetMap (standard map) and Esri (light/dark gray canvases). Esri gray tiles end at z16 -> upscale beyond.
  const OSM_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Metfone Smart Grid';
  const ESRI_ATTR = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors · Metfone Smart Grid';

  tileLayers.voyager = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: OSM_ATTR,
    maxNativeZoom: 19,
    maxZoom: 20
  });

  // Esri World Street Map: key-free, labels in English (OSM above uses each country's own language, e.g. Thai over the border)
  tileLayers.street = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: ESRI_ATTR,
    maxNativeZoom: 19,
    maxZoom: 20
  });

  tileLayers.dark = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: ESRI_ATTR,
    maxNativeZoom: 16,
    maxZoom: 20
  });

  tileLayers.positron = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
    attribution: ESRI_ATTR,
    maxNativeZoom: 16,
    maxZoom: 20
  });

  // Hybrid Satellite = Google Hybrid (Satellite + Roads/Labels)
  tileLayers.satellite = L.tileLayer('https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
    attribution: 'Map data &copy; Google',
    maxZoom: 20
  });

  // Set default active layer
  tileLayers.voyager.addTo(map);
  activeTileLayer = tileLayers.voyager;

  // Don't let people zoom out past Cambodia: minimum zoom = the zoom at which the allowed area just fits the window
  const CAMBODIA_BOUNDS = map.options.maxBounds;
  const fitMinZoom = () => {
    if (!map) return;
    const z = Math.max(5.5, map.getBoundsZoom(CAMBODIA_BOUNDS, false));
    map.setMinZoom(z);
    if (map.getZoom() < z) map.setZoom(z, { animate: false });
  };
  fitMinZoom();
  // Tiles created before the first fractional zoom was set keep their plain size: re-apply the seam overlap
  // to every loaded tile whenever the zoom settles.
  const reconcileTileSeams = () => {
    const frac = map.getZoom() % 1 !== 0 || !Number.isInteger(window.devicePixelRatio);
    map.eachLayer(l => {
      if (!l._tiles || !l.getTileSize) return;
      const sz = l.getTileSize(), extra = frac ? 1 : 0;
      Object.values(l._tiles).forEach(t => { if (t.el) { t.el.style.width = (sz.x + extra) + 'px'; t.el.style.height = (sz.y + extra) + 'px'; } });
    });
  };
  map.on('zoomend load', reconcileTileSeams);
  setTimeout(reconcileTileSeams, 1500);
  map.on('resize', fitMinZoom); // fires whenever the map's size changes (window resize, sidebar drag, mobile sheet)

  L.control.zoom({ position: 'topright' }).addTo(map);
  markerClusterGroup = L.markerClusterGroup({
    maxClusterRadius: 40,
    disableClusteringAtZoom: 15,
    spiderfyOnMaxZoom: true,
    showCoverageOnHover: false
  }).addTo(map);
  vectorLayerGroup = L.layerGroup().addTo(map);
  setupStaffMapControls();

  // Follow the map container's REAL size (sidebar collapse/drag, mobile sheet, window resize). A debounced observer
  // always ends with the correct size, even when timers/animations run late on a slow device.
  if (typeof ResizeObserver !== 'undefined') {
    let roTimer;
    new ResizeObserver(() => {
      clearTimeout(roTimer);
      roTimer = setTimeout(() => { if (map) map.invalidateSize({ animate: false }); }, 120);
    }).observe(document.getElementById('map'));
  }

  // Auto invalidate size on window resize for dynamic mobile/desktop transitions
  let resizeTimeout;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      if (map) {
        map.invalidateSize({ animate: true });
      }
    }, 250);
  });

  // ── Google Maps-style: tap map → collapse bottom sheet ──────────────────────
  // On mobile, when user taps/clicks the map, slide the bottom sheet down
  // so the map fills the screen (just like Google Maps behavior).
  map.on('click', () => {
    if (window.innerWidth <= 768) {
      expandMobileDrawer('sheet-collapsed');
    }
  });
}

// Setup Map Theme Switcher logic
function setupThemeSwitcher() {
  const buttons = document.querySelectorAll('.theme-btn');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      const theme = btn.getAttribute('data-theme');
      if (tileLayers[theme]) {
        // Remove active layer
        map.removeLayer(activeTileLayer);
        // Add new layer
        tileLayers[theme].addTo(map);
        activeTileLayer = tileLayers[theme];

        // Update active class on buttons
        buttons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        // Toggle dark-theme styling on switcher frame
        const switcher = document.querySelector('.map-theme-switcher');
        if (switcher) {
          if (theme === 'dark') {
            switcher.classList.add('dark-theme-active');
          } else {
            switcher.classList.remove('dark-theme-active');
          }
        }
      }
    });
  });
}

// Load stats into footer using client data
async function loadStats() {
  try {
    if (footerStats) {
      const branchesCount = clientBranches.length || 593;
      const marketsCount = clientMarkets.length || 1888;
      footerStats.innerHTML = `EXPRESS GRID: <span>${branchesCount.toLocaleString()}</span> PO BRANCHES · <span>${marketsCount.toLocaleString()}</span> MARKETS`;
    }
  } catch (e) {
    if (footerStats) {
      footerStats.textContent = 'METFONE EXPRESS GRID · ONLINE';
    }
  }
}

// Admin-only API calls (editing the database). The token is kept for this browser tab only.
async function adminFetch(url, options = {}) {
  const send = (token) => fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), ...(token ? { 'X-Admin-Token': token } : {}) }
  });
  let token = sessionStorage.getItem('metfone_admin_token') || '';
  let res = await send(token);
  if (res.status === 401) {
    sessionStorage.removeItem('metfone_admin_token');
    const entered = window.prompt('Admin token required to edit the database:');
    if (entered && entered.trim()) {
      token = entered.trim();
      res = await send(token);
      if (res.status !== 401) sessionStorage.setItem('metfone_admin_token', token);
    }
  }
  return res;
}

// Resolves when routes/markets/search indexes are built. Startup only waits for the branches (enough to show the map),
// the heavier ~1 MB of market data is finished in the background; anything that searches awaits this first.
let marketDataReady = Promise.resolve();

async function loadClientData({ background = false } = {}) {
  // Start ALL data downloads at once (was a slow one-after-another waterfall) and
  // let the browser cache them (removed the ?t=Date.now() cache-buster).
  // Branches first and alone: on a slow phone connection the map must not compete with ~170 KB of market data.
  // The rest starts the moment the branches have arrived (see below).
  const _dl = { branches: fetch('/data/pickup_branches.json') };
  _dl.branches.catch(() => {}); // avoid unhandled-rejection noise
  // 1. Fetch pickup branches (authoritative post offices)
  try {
    const resBranches = await _dl.branches.then(r => {
      if (!r.ok) throw new Error(`HTTP status ${r.status}`);
      return r.json();
    });
    clientBranches = resBranches
      .filter(b => b && b.latitude != null && b.longitude != null && !isNaN(parseFloat(b.latitude)) && !isNaN(parseFloat(b.longitude)))
      .map(b => ({
        ...b,
        latitude: parseFloat(b.latitude),
        longitude: parseFloat(b.longitude),
        id: b.id || `po_${b.store_code}`,
        branch_id: b.store_code,
        market: b.store_name,
        province: b.province_en || b.province || '',
        district: b.district_en || b.district || '',
        commune: b.commune_en || '',
        commune_kh: b.commune_kh || '',
        village: '',
        village_kh: '',
        google_maps_url: `https://www.google.com/maps?q=${b.latitude},${b.longitude}`
      }));
    console.log(`✅ Loaded ${clientBranches.length} client branches`);
  } catch (err) {
    console.error('❌ Failed to load client branches database:', err);
  }

  // Branches are in (or failed): now fetch the remaining data, all at once
  _dl.routes  = fetch('/data/routes.json', { priority: 'low' });
  _dl.learned = fetch('/data/learned_locations.json', { cache: 'no-cache', priority: 'low' });
  _dl.markets = fetch('/data/famous_markets.json', { priority: 'low' });
  [_dl.routes, _dl.learned, _dl.markets].forEach(p => p.catch(() => {}));

  const loadRest = async () => {
  // 2. Fetch routes
  try {
    clientRoutes = await _dl.routes.then(r => {
      if (!r.ok) throw new Error(`HTTP status ${r.status}`);
      return r.json();
    });
    console.log(`✅ Loaded ${clientRoutes.length} client routes`);
  } catch (err) {
    console.error('❌ Failed to load client routes database:', err);
  }

  // 2.5 Fetch auto-learned locations (grown from user searches / pasted Google Maps links)
  try {
    const learned = await _dl.learned.then(r => {
      if (!r.ok) return [];
      return r.json();
    });
    if (Array.isArray(learned) && learned.length > 0) {
      clientRoutes = [...clientRoutes, ...learned];
      console.log(`✅ Merged ${learned.length} auto-learned locations into client routes`);
    }
  } catch (err) {
    console.warn('⚠️ Could not load learned_locations.json (non-critical):', err.message);
  }

  // 3. Fetch famous markets
  try {
    clientMarkets = await _dl.markets.then(r => {
      if (!r.ok) throw new Error(`HTTP status ${r.status}`);
      return r.json();
    });
    console.log(`✅ Loaded ${clientMarkets.length} client famous markets`);
  } catch (err) {
    console.error('❌ Failed to load client famous markets database:', err);
  }

  // 4. Merge famous markets into routes
  try {
    const famousMarketsMerged = clientMarkets.map(m => ({
      ...m,
      isFamousMarket: true
    }));
    clientMergedRoutes = [...clientRoutes, ...famousMarketsMerged];

    // Initialize Fuse.js on clientMergedRoutes (Markets / Routes)
    clientMarketFuse = new Fuse(clientMergedRoutes, {
      keys: [
        { name: 'market',          weight: 0.30 },
        { name: 'market_kh',       weight: 0.30 },
        { name: 'search_keywords', weight: 0.15 },
        { name: 'village',         weight: 0.10 },
        { name: 'village_kh',      weight: 0.10 },
        { name: 'commune',         weight: 0.07 },
        { name: 'commune_kh',      weight: 0.07 },
        { name: 'district',        weight: 0.04 },
        { name: 'district_kh',     weight: 0.04 }
      ],
      threshold: 0.45,
      includeScore: true,
      minMatchCharLength: 2
    });
  } catch (err) {
    console.error('❌ Failed to initialize Fuse for markets:', err);
  }

  // 5. Initialize Fuse.js on clientBranches (Branches)
  try {
    clientBranchFuse = new Fuse(clientBranches, {
      keys: [
        { name: 'store_code',          weight: 0.30 },
        { name: 'store_name',          weight: 0.40 },
        { name: 'district_kh',         weight: 0.15 },
        { name: 'province_kh',         weight: 0.10 },
        { name: 'raw_delivery_store',  weight: 0.20 }
      ],
      threshold: 0.42,
      includeScore: true,
      minMatchCharLength: 2
    });
  } catch (err) {
    console.error('❌ Failed to initialize Fuse for branches:', err);
  }

  // 6. Build translation dictionaries
  try {
    const addTrans = (en, kh, isMarket = false) => {
      const cen = stripAdministrativePrefixes(normalizeKhmer(en));
      const ckh = stripAdministrativePrefixes(normalizeKhmer(kh));
      if (cen && ckh && !clientTranslationDict[cen]) {
        clientTranslationDict[cen] = ckh;
      }
      if (cen && ckh && !isMarket && !clientKhmerToEnglishDict[ckh]) {
        clientKhmerToEnglishDict[ckh] = cen;
      }
    };

    // Populate manual translations first
    for (const [kh, en] of Object.entries(clientKhmerToEnglishManual)) {
      const normKh = normalizeKhmer(kh);
      const normEn = stripAdministrativePrefixes(normalizeKhmer(en));
      if (normKh && normEn) {
        clientKhmerToEnglishDict[normKh] = normEn;
        clientTranslationDict[normEn] = normKh;
      }
    }

    // Populate from routes
    clientRoutes.forEach(r => {
      addTrans(r.province, r.province_kh);
      addTrans(r.district, r.district_kh);
      addTrans(r.commune, r.commune_kh);
      addTrans(r.village, r.village_kh);
      addTrans(r.market, r.market_kh, true);
    });

    // Populate from pickup branches
    clientBranches.forEach(b => {
      addTrans(b.district_en, b.district_kh);
    });

    console.log(`✅ Loaded client-side search data successfully.`);
  } catch (e) {
    console.error('Failed to load client-side search datasets:', e);
  }
  };

  if (background) {
    marketDataReady = loadRest().then(() => { try { loadStats(); } catch (_) {} });
    return;
  }
  await loadRest();
}

function clientGetKhmerStoreName(storeName) {
  if (!storeName) return '';
  const cleanEn = storeName.trim().replace(/\b(Khan|Srok|Krong|Sangkat|Sangkat\/Commune|Commune|Village|Phsar|Psar|Market|District|Province|Capital)\b/gi, '').trim().toLowerCase();
  const rawKh = clientTranslationDict[cleanEn];
  if (rawKh) {
    return stripKhmerPrefix(rawKh);
  }
  return '';
}

function stripKhmerPrefix(kh) {
  if (!kh) return '';
  return kh.replace(/^(ខណ្ឌ|សង្កាត់|ស្រុក|ក្រុង|រាជធានី|ខេត្ត|ភូមិ|ឃុំ|ផ្សារ)/g, '').trim();
}

function clientMatchesPickupBranchQuery(branch, q) {
  const normQ = normalizeKhmer(q);
  if (!normQ) return false;

  const fields = [
    branch.store_code,
    branch.store_name,
    clientGetKhmerStoreName(branch.store_name),
    branch.province_kh,
    branch.province_en,
    branch.district_en,
    branch.district_kh,
    branch.commune_en,
    branch.commune_kh,
    branch.market,
    branch.market_kh,
    branch.raw_delivery_store
  ];

  const matched = fields.some(field => {
    if (!field) return false;
    return normalizeKhmer(field).includes(normQ);
  });
  if (matched) return true;

  const strippedQ = stripAdministrativePrefixes(normQ);
  if (strippedQ && strippedQ.length >= 2) {
    return fields.some(field => {
      if (!field) return false;
      const strippedField = stripAdministrativePrefixes(normalizeKhmer(field));
      return strippedField.includes(strippedQ);
    });
  }

  return false;
}

function clientMatchesRouteQuery(route, q) {
  const normQ = normalizeKhmer(q);
  if (!normQ) return false;

  const fields = [
    route.market,
    route.market_kh,
    route.commune,
    route.commune_kh,
    route.district,
    route.district_kh,
    route.village,
    route.village_kh,
    route.province,
    route.province_kh
  ];

  const matched = fields.some(field => {
    if (!field) return false;
    return normalizeKhmer(field).includes(normQ);
  });
  if (matched) return true;

  const strippedQ = stripAdministrativePrefixes(normQ);
  if (strippedQ && strippedQ.length >= 2) {
    return fields.some(field => {
      if (!field) return false;
      const strippedField = stripAdministrativePrefixes(normalizeKhmer(field));
      return strippedField.includes(strippedQ);
    });
  }

  return false;
}

// PERF: build each Fuse index ONCE per (dataset, province) instead of on every keystroke.
const _fuseCache = new Map();
function getCachedFuse(kind, source, province, dataset, options) {
  const key = kind + '|' + (province || '');
  const hit = _fuseCache.get(key);
  if (hit && hit.source === source && hit.size === dataset.length) return hit;
  const entry = { source, size: dataset.length, dataset, fuse: new Fuse(dataset, options) };
  _fuseCache.set(key, entry);
  return entry;
}

function clientSearch(q, type, province = '') {
  const cleanQ = q.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  const processedQ = cleanQ;
  let results = [];
  const isMarket = (type === 'market');

  if (isMarket) {
    let dataset = clientMergedRoutes;
    if (province) {
      const normProv = normalizeKhmer(province);
      const pk = 'mprov|' + province;
      let c = _fuseCache.get(pk);
      if (!c || c.source !== clientMergedRoutes || c.size !== clientMergedRoutes.length) {
        c = { source: clientMergedRoutes, size: clientMergedRoutes.length, dataset: clientMergedRoutes.filter(r =>
          (r.province && normalizeKhmer(r.province).includes(normProv)) ||
          (r.province_kh && normalizeKhmer(r.province_kh).includes(normProv))
        ) };
        _fuseCache.set(pk, c);
      }
      dataset = c.dataset;
    }
    if (processedQ) {
      const exactMatches = dataset.filter(r => clientMatchesRouteQuery(r, processedQ));
      let fuzzyMatches = [];
      if (exactMatches.length < 15) {
        const tempFuse = getCachedFuse('market', clientMergedRoutes, province, dataset, {
          keys: [
            { name: 'market', weight: 0.4 },
            { name: 'market_kh', weight: 0.4 },
            { name: 'commune', weight: 0.2 },
            { name: 'commune_kh', weight: 0.2 },
            { name: 'district', weight: 0.2 },
            { name: 'district_kh', weight: 0.2 },
            { name: 'village', weight: 0.1 },
            { name: 'village_kh', weight: 0.1 }
          ],
          threshold: 0.55
        }).fuse;
        fuzzyMatches = tempFuse.search(processedQ).map(res => res.item);
      }
      results = Array.from(new Set([...exactMatches, ...fuzzyMatches]));
    } else {
      results = dataset;
    }
  } else {
    let dataset = clientBranches;
    if (province) {
      const normProv = normalizeKhmer(province);
      const pk = 'bprov|' + province;
      let c = _fuseCache.get(pk);
      if (!c || c.source !== clientBranches || c.size !== clientBranches.length) {
        c = { source: clientBranches, size: clientBranches.length, dataset: clientBranches.filter(b =>
          normalizeKhmer(b.province_kh).includes(normProv)
        ) };
        _fuseCache.set(pk, c);
      }
      dataset = c.dataset;
    }
    if (processedQ) {
      const exactMatches = dataset.filter(b => clientMatchesPickupBranchQuery(b, processedQ));
      let fuzzyMatches = [];
      if (exactMatches.length < 15 && clientBranchFuse) {
        const tempFuse = getCachedFuse('branch', clientBranches, province, dataset, {
          keys: [
            { name: 'store_code', weight: 0.3 },
            { name: 'store_name', weight: 0.4 },
            { name: 'raw_delivery_store', weight: 0.3 }
          ],
          threshold: 0.5
        }).fuse;
        fuzzyMatches = tempFuse.search(processedQ).map(res => res.item);
      }
      const combined = [...exactMatches, ...fuzzyMatches];
      results = Array.from(new Set(combined));
    } else {
      results = dataset;
    }
  }
  return results;
}

function clientGetNearbyPOs(lat, lng, radiusKm = 10, limitCount = 10) {
  const POs = clientBranches.map(po => {
    const dist = haversine(lat, lng, po.latitude, po.longitude);
    return {
      ...po,
      distance_km: dist
    };
  });
  return POs
    .filter(po => po.distance_km <= radiusKm)
    .sort((a, b) => a.distance_km - b.distance_km)
    .slice(0, limitCount);
}

// Show all POs in a selected province on the map and sidebar
// ─── Branch type filter (Post Office / Agent / Showroom) ───────────────────────
let activeTypeFilter = '';      // '' = all types
let typeBrowseActive = false;   // true while the list was produced by the filter itself ("show all Agents")
let _typeByCode = null;

function branchTypeOf(r) {
  if (!r) return '';
  if (r.branch_type) return r.branch_type;
  if (!_typeByCode || _typeByCode.size !== clientBranches.length) {
    _typeByCode = new Map(clientBranches.map(b => [b.store_code, b.branch_type || '']));
  }
  return _typeByCode.get(r.branch_id || r.store_code) || '';
}

function renderTypeFilterCounts() {
  const counts = {};
  clientBranches.forEach(b => { const t = branchTypeOf(b); if (t) counts[t] = (counts[t] || 0) + 1; });
  document.querySelectorAll('#typeFilter .type-chip').forEach(chip => {
    const t = chip.dataset.type;
    const n = t ? counts[t] : clientBranches.length;
    chip.innerHTML = `${escHtml(chip.dataset.label || (chip.dataset.label = chip.textContent.trim()))}<span class="n">${n != null ? n.toLocaleString() : ''}</span>`;
  });
  // Dropdown mirrors the chips (labels + counts)
  const sel = document.getElementById('typeFilterSelect');
  if (sel) {
    sel.innerHTML = Array.from(document.querySelectorAll('#typeFilter .type-chip')).map(chip => {
      const t = chip.dataset.type;
      const n = t ? counts[t] : clientBranches.length;
      const label = t ? chip.dataset.label : 'All types';
      return `<option value="${escHtml(t)}">${escHtml(label)}${n != null ? ' (' + n.toLocaleString() + ')' : ''}</option>`;
    }).join('');
    sel.value = activeTypeFilter;
  }
}

// Show/hide what is already on screen (cards + map pins) according to the active type
function applyTypeFilter() {
  const t = activeTypeFilter;
  let shown = 0, total = 0;
  document.querySelectorAll('#resultsList .location-card[data-type]').forEach(card => {
    const ct = card.getAttribute('data-type');
    total++;
    const ok = !t || ct === t;
    card.style.display = ok ? '' : 'none';
    if (ok) shown++;
  });
  if (markerClusterGroup) {
    activeStickerMarkers.forEach(item => {
      const mt = branchTypeOf(item.r);
      if (!mt) return;                                   // targets / non-branch pins are never hidden
      const ok = !t || mt === t;
      if (ok && item._typeHidden) { markerClusterGroup.addLayer(item.marker); item._typeHidden = false; }
      else if (!ok && !item._typeHidden) { markerClusterGroup.removeLayer(item.marker); item._typeHidden = true; }
    });
  }
  const info = document.getElementById('typeFilterInfo');
  if (info) info.textContent = (t && total) ? `Showing ${shown} of ${total} ${t === 'Agent' ? 'agents' : t === 'Showroom' ? 'showrooms' : 'post offices'}${shown === 0 ? ' - none of the results on screen is this type' : ''}` : '';
}

// Nothing on screen yet -> list every branch of that type (within the chosen province, if any)
function showBranchesOfType(type) {
  const province = provinceSelect ? provinceSelect.value : '';
  const normProv = province ? normalizeKhmer(province) : '';
  const list = clientBranches.filter(b => branchTypeOf(b) === type &&
    (!normProv || normalizeKhmer(b.province || '').includes(normProv) || normalizeKhmer(b.province_kh || '').includes(normProv)));
  clearAllMapLayers(); activeMarkers = [];
  currentResults = list;
  showState('none');
  typeBrowseActive = true;
  const label = type === 'Agent' ? 'Agents' : type === 'Showroom' ? 'Showrooms' : 'Post Offices';
  if (resultsCount) resultsCount.innerHTML = `${list.length} ${label} in <b>${escHtml(province || 'Cambodia')}</b>`;
  renderResultsList(list, false, null);
  renderMapMarkers(list);
  const bounds = L.latLngBounds(list.filter(b => b.latitude && b.longitude).map(b => [b.latitude, b.longitude]));
  if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
  expandMobileDrawer('sheet-peeking');
}

function setTypeFilter(type) {
  activeTypeFilter = type || '';
  try { const u = new URL(location.href); if (activeTypeFilter) u.searchParams.set('type', activeTypeFilter); else u.searchParams.delete('type'); history.replaceState(null, '', u.pathname + u.search); } catch (_) {}
  document.querySelectorAll('#typeFilter .type-chip').forEach(c => c.classList.toggle('active', c.dataset.type === activeTypeFilter));
  const typeSel = document.getElementById('typeFilterSelect');
  if (typeSel) typeSel.value = activeTypeFilter;
  const hasResults = document.querySelectorAll('#resultsList .location-card[data-type]').length > 0;
  if (activeTypeFilter && !hasResults) {
    showBranchesOfType(activeTypeFilter);
  } else if (!activeTypeFilter && typeBrowseActive) {
    typeBrowseActive = false;
    clearAllMapLayers(); activeMarkers = [];
    showState('welcome');
    if (resultsCount) resultsCount.textContent = '';
    map.setView([12.5657, 104.9910], 7.5);
    applyTypeFilter();
  } else if (activeTypeFilter && typeBrowseActive) {
    showBranchesOfType(activeTypeFilter);               // switching between types while browsing
  } else {
    applyTypeFilter();
  }
}

function setupTypeFilter() {
  const bar = document.getElementById('typeFilter');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const chip = e.target.closest('.type-chip');
    if (chip) setTypeFilter(chip.dataset.type);
  });
  const typeSel = document.getElementById('typeFilterSelect');
  if (typeSel) typeSel.addEventListener('change', () => setTypeFilter(typeSel.value));
  renderTypeFilterCounts();
}

function showAllPOsInProvince(province) {
  if (!province) return;
  const normProv = normalizeKhmer(province);
  
  // Also get the Khmer equivalent of the English province name
  const khmerProvMap = {
    'phnom penh': 'ភ្នំពេញ', 'banteay meanchey': 'បន្ទាយមានជ័យ', 'battambang': 'បាត់ដំបង',
    'kampong cham': 'កំពង់ចាម', 'kampong chhnang': 'កំពង់ឆ្នាំង', 'kampong speu': 'កំពង់ស្ពឺ',
    'kampong thom': 'កំពង់ធំ', 'kampot': 'កំពត', 'kandal': 'កណ្តាល', 'kep': 'កែប',
    'koh kong': 'កោះកុង', 'kratie': 'ក្រចេះ', 'mondulkiri': 'មណ្ឌលគិរី',
    'otdar meanchey': 'ឧត្តរមានជ័យ', 'pailin': 'ប៉ៃលិន', 'preah sihanouk': 'ព្រះសីហនុ',
    'preah vihear': 'ព្រះវិហារ', 'prey veng': 'ព្រៃវែង', 'pursat': 'ពោធិ៍សាត់',
    'ratanakiri': 'រតនគិរី', 'siem reap': 'សៀមរាប', 'stung treng': 'ស្ទឹងត្រែង',
    'svay rieng': 'ស្វាយរៀង', 'takeo': 'តាកែវ', 'tboung khmum': 'ត្បូងឃ្មុំ'
  };
  const khmerProv = khmerProvMap[province.toLowerCase()] || '';
  const normKhProv = khmerProv ? normalizeKhmer(khmerProv) : '';
  
  // Filter branches that belong to this province
  const filtered = clientBranches.filter(b => {
    const pKh = normalizeKhmer(b.province_kh || '');
    const pEn = normalizeKhmer(b.province || '');
    return pKh.includes(normProv) || pEn.includes(normProv) || 
           (normKhProv && pKh.includes(normKhProv));
  });

  if (filtered.length === 0) {
    showState('empty');
    if (resultsCount) resultsCount.innerHTML = `No POs found in <b>${escHtml(province)}</b>`;
    return;
  }

  currentResults = filtered;
  showState('none');
  if (resultsCount) resultsCount.innerHTML = `${filtered.length} Post Offices in <b>${escHtml(province)}</b>`;

  renderResultsList(filtered, false, null);
  renderMapMarkers(filtered);

  // Fit map to show all markers in the province
  const bounds = L.latLngBounds(filtered.filter(b => b.latitude && b.longitude).map(b => [b.latitude, b.longitude]));
  if (bounds.isValid()) {
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
  }
  // On phones, pull the sheet down so the province's pins are visible (the list stays one swipe away)
  expandMobileDrawer('sheet-peeking');
}

function clientTranslateKhmerToEnglish(query) {
  const normQ = stripAdministrativePrefixes(normalizeKhmer(query));
  if (!normQ) return '';

  if (clientKhmerToEnglishDict[normQ]) {
    return clientKhmerToEnglishDict[normQ];
  }

  let translated = normQ;
  const keys = Object.keys(clientKhmerToEnglishDict).sort((a, b) => b.length - a.length);
  let replaced = false;
  
  for (const k of keys) {
    if (translated.includes(k)) {
      const en = clientKhmerToEnglishDict[k];
      translated = translated.replace(new RegExp(k, 'g'), ' ' + en + ' ');
      replaced = true;
    }
  }

  if (replaced) {
    return translated.replace(/\s+/g, ' ').trim();
  }
  return '';
}

// Helper to check if string contains lat/lng coordinates, DMS format, or embedded Google Maps URL
function parseCoordinates(q) {
  if (!q) return null;
  const str = String(q).trim();

  // 1. DMS (Degrees Minutes Seconds) format e.g. 11°33'26.7"N 104°55'18.8"E
  const dmsPattern = /(\d+)[°\s]+(\d+)['′\s]+([\d.]+)(?:["″])?\s*([NSEW])\s*[,]?\s*(\d+)[°\s]+(\d+)['′\s]+([\d.]+)(?:["″])?\s*([NSEW])/i;
  const dmsMatch = str.match(dmsPattern);
  if (dmsMatch) {
    let latDeg = parseFloat(dmsMatch[1]), latMin = parseFloat(dmsMatch[2]), latSec = parseFloat(dmsMatch[3]), latDir = dmsMatch[4].toUpperCase();
    let lngDeg = parseFloat(dmsMatch[5]), lngMin = parseFloat(dmsMatch[6]), lngSec = parseFloat(dmsMatch[7]), lngDir = dmsMatch[8].toUpperCase();
    let lat = latDeg + latMin / 60 + latSec / 3600;
    if (latDir === 'S') lat = -lat;
    let lng = lngDeg + lngMin / 60 + lngSec / 3600;
    if (lngDir === 'W') lng = -lng;
    return { lat, lng };
  }

  // 2. Direct decimal coordinates match e.g. "11.556, 104.928" or "11.556 104.928"
  const directMatch = str.match(/([-+]?\d+\.\d+)\s*[\s,]\s*([-+]?\d+\.\d+)/);
  if (directMatch && !str.includes('http')) {
    const lat = parseFloat(directMatch[1]);
    const lng = parseFloat(directMatch[2]);
    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { lat, lng };
    }
  }

  // 3. Extract coordinates embedded in Google Maps URLs (0ms instant client parsing)
  const urlExtractMatch = str.match(/https?:\/\/[^\s"'<>\\]+/i);
  const targetUrl = urlExtractMatch ? urlExtractMatch[0] : str;

  // !3d...!4d...
  const matches3d4d = [...targetUrl.matchAll(/!3d([-+]?\d+\.\d+)!4d([-+]?\d+\.\d+)/g)];
  if (matches3d4d.length > 0) {
    const last = matches3d4d[matches3d4d.length - 1];
    return { lat: parseFloat(last[1]), lng: parseFloat(last[2]) };
  }

  // @lat,lng
  const atCoords = targetUrl.match(/@([-+]?\d+\.\d+),([-+]?\d+\.\d+)/);
  if (atCoords) {
    return { lat: parseFloat(atCoords[1]), lng: parseFloat(atCoords[2]) };
  }

  // q=lat,lng or query=lat,lng or ll=lat,lng or sll=lat,lng or center=lat,lng
  const qCoords = targetUrl.match(/[?&](?:q|query|ll|sll|center)=([-+]?\d+\.\d+),([-+]?\d+\.\d+)/i);
  if (qCoords) {
    return { lat: parseFloat(qCoords[1]), lng: parseFloat(qCoords[2]) };
  }

  // General coordinates match inside URL path/query (e.g. Apple Maps /place?auid=...&ll=11.55,104.92)
  if (targetUrl.includes('maps.apple.com') || targetUrl.includes('google.com/maps')) {
    const genMatch = targetUrl.match(/([-+]?\d+\.\d+)\s*,\s*([-+]?\d+\.\d+)/);
    if (genMatch) {
      return { lat: parseFloat(genMatch[1]), lng: parseFloat(genMatch[2]) };
    }
  }

  return null;
}

// Event Listeners Setup
function setupEventListeners() {
  const navSearch = document.getElementById('navSearch');
  const navSaved = document.getElementById('navSaved');
  const navRecents = document.getElementById('navRecents');
  const navGetApp = document.getElementById('navGetApp');
  
  if (navSearch) navSearch.addEventListener('click', () => switchTab('search'));
  if (navSaved) navSaved.addEventListener('click', () => switchTab('saved'));
  if (navRecents) navRecents.addEventListener('click', () => switchTab('recents'));
  if (navGetApp) navGetApp.addEventListener('click', () => switchTab('getApp'));
  const navP2p = document.getElementById('navP2p');
  if (navP2p) navP2p.addEventListener('click', () => switchTab('p2p'));

  // Clear search input
  clearBtn.addEventListener('click', () => {
    searchInput.value = '';
    if (provinceSelect) provinceSelect.value = '';
    clearBtn.style.display = 'none';
    closeAutocomplete();
    clearAllMapLayers();
    activeMarkers = [];
    currentResults = [];
    showState('welcome');
    if (resultsCount) {
      resultsCount.textContent = 'Welcome to Metfone Express Eco-Route Grid';
    }
    map.setView([12.5657, 104.9910], 7.5);
  });

  // Search submit button
  searchBtn.addEventListener('click', () => {
    closeAutocomplete();
    runSmartFind();
  });

  // Search input typing - show autocomplete suggestions on both mobile and desktop
  let acDebounce = null;
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim();
    clearBtn.style.display = q ? 'block' : 'none';
    clearTimeout(acDebounce);
    acDebounce = setTimeout(() => {
      showAutocomplete(q);
    }, 300);
  });

  // Show autocomplete on focus on both mobile and desktop
  searchInput.addEventListener('focus', () => {
    if (window.innerWidth <= 768 && typeof window.openMobileDrawer === 'function') {
      window.openMobileDrawer();
    } else {
      const q = searchInput.value.trim();
      showAutocomplete(q);
      expandMobileDrawer('sheet-expanded');
    }
  });

  searchInput.addEventListener('click', () => {
    if (window.innerWidth <= 768 && typeof window.openMobileDrawer === 'function') {
      window.openMobileDrawer();
    }
  });

  // Enter key in search box
  searchInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      closeAutocomplete();
      runSmartFind();
    } else if (e.key === 'Escape') {
      closeAutocomplete();
    }
  });

  // Set up NCDD Cascading Selectors
  setupNcddCascadingSelectors();

  // Welcome hint chips click
  document.querySelectorAll('.hint-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const text = chip.textContent.replace(/[\[\]]/g, '').trim();
      searchInput.value = text;
      clearBtn.style.display = 'block';
      runSmartFind();
    });
  });

  // Close autocomplete when clicking outside
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-panel') && !e.target.closest('.autocomplete-dropdown')) {
      closeAutocomplete();
    }
  });
}

// Autocomplete suggestions handler
// Queries both local database and the FREE Google Maps Autocomplete proxy in parallel.
// PERF: remember autocomplete responses so retyping/backspacing is instant and doesn't re-hit the server
const _jsonCache = new Map();
function cachedJson(url) {
  if (_jsonCache.has(url)) return Promise.resolve(_jsonCache.get(url));
  return fetch(url).then(r => (r.ok ? r.json() : null)).then(d => {
    if (d === null) return [];            // error / rate-limited: don't cache it
    if (_jsonCache.size > 200) _jsonCache.delete(_jsonCache.keys().next().value);
    _jsonCache.set(url, d);
    return d;
  }).catch(() => []);
}

let _acSeq = 0;
async function showAutocomplete(q) {
  await marketDataReady;
  const _mySeq = ++_acSeq;
  try {
    if (!q) {
      autocompleteDropdown.innerHTML = '';
      
      // 1. Render Recents (up to 5 items)
      const recents = getRecentSearches();
      if (recents.length > 0) {
        const header = document.createElement('div');
        header.style.padding = '10px 14px 4px 14px';
        header.style.fontSize = '9px';
        header.style.fontWeight = '800';
        header.style.color = 'var(--text-light)';
        header.style.textTransform = 'uppercase';
        header.style.letterSpacing = '0.08em';
        header.style.fontFamily = 'var(--font-heading)';
        header.innerHTML = '🕒 Recent Searches (ស្វែងរកថ្មីៗ)';
        autocompleteDropdown.appendChild(header);
        
        recents.slice(0, 5).forEach(item => {
          const acItem = document.createElement('div');
          acItem.className = 'ac-item';
          acItem.style.display = 'flex';
          acItem.style.alignItems = 'center';
          acItem.style.padding = '8px 14px';
          acItem.style.cursor = 'pointer';
          acItem.innerHTML = `
            <span class="ac-icon-marker" style="margin-right: 12px; font-size: 1.1rem; color: var(--text-light);">🕒</span>
            <div class="ac-details" style="display: flex; flex-direction: column;">
              <span class="ac-label" style="font-size: 12.5px; font-weight: 600; color: #1e293b;">${escHtml(item.query)}</span>
              <span class="ac-sub" style="font-size: 10px; color: #64748b;">${item.date} · ${item.time}</span>
            </div>
          `;
          acItem.addEventListener('click', (e) => {
            e.stopPropagation();
            searchInput.value = item.query;
            clearBtn.style.display = 'block';
            closeAutocomplete();
            runSmartFind();
          });
          autocompleteDropdown.appendChild(acItem);
        });
      }
      
      // 2. Render Search by Province
      const headerTrending = document.createElement('div');
      headerTrending.style.padding = '10px 14px 4px 14px';
      headerTrending.style.fontSize = '9px';
      headerTrending.style.fontWeight = '800';
      headerTrending.style.color = 'var(--metfone-red)';
      headerTrending.style.textTransform = 'uppercase';
      headerTrending.style.letterSpacing = '0.08em';
      headerTrending.style.fontFamily = 'var(--font-heading)';
      headerTrending.innerHTML = '📍 Search by Province (ស្វែងរកតាមខេត្ត)';
      autocompleteDropdown.appendChild(headerTrending);
      
      const trendingProvinces = [
        { name: 'Phnom Penh (ភ្នំពេញ)', value: 'Phnom Penh' },
        { name: 'Kandal (កណ្តាល)', value: 'Kandal' },
        { name: 'Battambang (បាត់ដំបង)', value: 'Battambang' },
        { name: 'Siem Reap (សៀមរាប)', value: 'Siem Reap' },
        { name: 'Prey Veng (ព្រៃវែង)', value: 'Prey Veng' },
        { name: 'Takeo (តាកែវ)', value: 'Takeo' }
      ];
      
      trendingProvinces.forEach(item => {
        const acItem = document.createElement('div');
        acItem.className = 'ac-item';
        acItem.style.display = 'flex';
        acItem.style.alignItems = 'center';
        acItem.style.padding = '8px 14px';
        acItem.style.cursor = 'pointer';
        acItem.innerHTML = `
          <span class="ac-icon-marker" style="margin-right: 12px; font-size: 1.1rem; color: var(--metfone-red);">📍</span>
          <div class="ac-details" style="display: flex; flex-direction: column;">
            <span class="ac-label" style="font-size: 12.5px; font-weight: 600; color: #1e293b;">${item.name}</span>
          </div>
        `;
        acItem.addEventListener('click', (e) => {
          e.stopPropagation();
          if (provinceSelect) {
            provinceSelect.value = item.value;
            provinceSelect.dispatchEvent(new Event('change'));
          }
          searchInput.value = '';
          clearBtn.style.display = 'none';
          closeAutocomplete();
        });
        autocompleteDropdown.appendChild(acItem);
      });
      
      autocompleteDropdown.classList.add('open');
      return;
    }

    const cleanedQ = cleanSearchQuery(q);
    const resolvedQ = cleanedQ || q;
    const normQ = normalizeKhmer(resolvedQ).toLowerCase();

    // Detect if user is typing a Khmer/English administrative prefix query
    const khmerAdminPrefixRe = /^(ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)/;
    const enAdminPrefixRe = /^(village|commune|sangkat|district|khan|krong|khet|province)\s+/i;
    const isAdminSearch = khmerAdminPrefixRe.test(normQ) || enAdminPrefixRe.test(resolvedQ.trim());

    let searchQ = resolvedQ;
    const stripped = stripAdministrativePrefixes(resolvedQ);
    // For admin searches: use the FULL query first (to match district_kh/commune_kh/village_kh)
    // For regular searches: use stripped query to skip prefix noise
    if (!isAdminSearch && stripped && stripped.length >= 2 && stripped !== resolvedQ.normalize("NFC").toLowerCase().trim()) {
      searchQ = stripped;
    }
    const normSearchQ = normalizeKhmer(searchQ).toLowerCase();

    // 0.8 Check if user pasted a Google Maps URL directly
    if (/maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps/i.test(q)) {
      autocompleteDropdown.innerHTML = '';
      const item = document.createElement('div');
      item.className = 'ac-item';
      item.innerHTML = `
        <span class="ac-icon-marker" style="margin-right: 12px; font-size: 1.1rem; color: #DA251D;">🗺️</span>
        <div class="ac-details" style="display: flex; flex-direction: column; gap: 2px;">
          <span class="ac-label" style="font-size: 13px; font-weight: 600; color: #1e293b;">Go to Google Maps Link Location</span>
          <span class="ac-sub" style="font-size: 11px; color: #64748b; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 250px;">${q}</span>
        </div>
      `;
      item.addEventListener('click', () => {
        searchInput.value = q;
        clearBtn.style.display = 'block';
        closeAutocomplete();
        runSmartFind();
      });
      autocompleteDropdown.appendChild(item);
      autocompleteDropdown.classList.add('open');
      return;
    }

    // 1. Check if user typed direct GPS coordinates
    const coords = parseCoordinates(q);
    if (coords) {
      autocompleteDropdown.innerHTML = '';
      const item = document.createElement('div');
      item.className = 'ac-item';
      item.innerHTML = `
        <span class="ac-icon-marker" style="margin-right: 12px; font-size: 1.1rem; color: #DA251D;">🌐</span>
        <div class="ac-details" style="display: flex; flex-direction: column; gap: 2px;">
          <span class="ac-label" style="font-size: 13px; font-weight: 600; color: #1e293b;">Go to Coordinates</span>
          <span class="ac-sub" style="font-size: 11px; color: #64748b; line-height: 1.3;">Latitude: ${coords.lat}, Longitude: ${coords.lng}</span>
        </div>
      `;
      item.addEventListener('click', () => {
        searchInput.value = q;
        clearBtn.style.display = 'block';
        closeAutocomplete();
        const selectedLoc = {
          id: 'target_' + Date.now(),
          market: `GPS Coordinates: ${coords.lat}, ${coords.lng}`,
          latitude: coords.lat,
          longitude: coords.lng,
          province: 'GPS Location',
          district: '',
          google_maps_url: `https://www.google.com/maps?q=${coords.lat},${coords.lng}`
        };
        selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
      });
      autocompleteDropdown.appendChild(item);
      autocompleteDropdown.classList.add('open');
      return;
    }

    // 2. Query local database & branches locally, and Google Autocomplete in parallel
    const prov = provinceSelect ? provinceSelect.value : '';
    
    const localResults = clientSearch(searchQ, 'market', prov);
    // Branch search always searches ALL provinces (PO codes are unique identifiers)
    const branchResults = clientSearch(searchQ, 'branch', '');

    const googleUrl = `${API}/api/google-autocomplete?q=${encodeURIComponent(searchQ)}` + (prov ? `&province=${encodeURIComponent(prov)}` : '');
    const ncddUrl = `${API}/api/ncdd/search?q=${encodeURIComponent(searchQ)}&limit=10`;
    const [googleData, ncddData] = await Promise.all([
      cachedJson(googleUrl),
      cachedJson(ncddUrl)
    ]).catch(() => [[], []]);
    if (_mySeq !== _acSeq) return; // a newer keystroke superseded this request

    const localData = { results: localResults };
    const branchData = { results: branchResults };

    let suggestions = [];

    // Filter and add local branch matches first (High priority!)
    const filteredBranches = (branchData.results || []).filter(r => {
      const code = (r.branch_id || '').toLowerCase();
      const name = (r.market || '').toLowerCase();
      if (code.includes(normQ) || name.includes(normQ) || code.includes(normSearchQ) || name.includes(normSearchQ)) return true;

      const strippedQ = stripAdministrativePrefixes(normQ);
      if (strippedQ && strippedQ.length >= 2) {
        return stripAdministrativePrefixes(code).includes(strippedQ) || 
               stripAdministrativePrefixes(name).includes(strippedQ);
      }
      return false;
    });

    filteredBranches.forEach(r => {
      const label = `${r.market} (${r.branch_id})`;
      const addressString = [r.district, r.province].filter(Boolean).join(', ');
      suggestions.push({
        isLocal: true,
        isBranch: true,
        label: r.branch_id,
        displayLabel: label,
        address: `${addressString} · 📮 Metfone Post Office`,
        lat: r.latitude,
        lng: r.longitude,
        province: r.province,
        raw: r
      });
    });

    // ─── Helper: detect which admin field a route matched the query on ──────────
    function detectHierarchyMatch(r, nq, nsq) {
      const strippedQ = stripAdministrativePrefixes(nq);
      const check = (val) => {
        if (!val) return false;
        const nv = normalizeKhmer(val).toLowerCase();
        return nv.includes(nq) || nv.includes(nsq) ||
               (strippedQ && strippedQ.length >= 2 && stripAdministrativePrefixes(nv).includes(strippedQ));
      };
      // Determine match tier: market > alias/keyword > commune > village > district
      if (check(r.market) || check(r.market_kh)) return null;        // normal market match — no badge
      if (r.aliases && r.aliases.some(check)) return null;            // alias match — no badge
      if (r.search_keywords && r.search_keywords.some(check)) return null;
      if (check(r.commune) || check(r.commune_kh)) {
        const name = r.commune_kh || r.commune;
        return { field: 'commune', label: `ឃុំ/សង្កាត់: ${name}` };
      }
      if (check(r.village) || check(r.village_kh)) {
        const name = r.village_kh || r.village;
        return { field: 'village', label: `ភូមិ: ${name}` };
      }
      if (check(r.district) || check(r.district_kh)) {
        const name = r.district_kh || r.district;
        return { field: 'district', label: `ស្រុក/ខណ្ឌ: ${name}` };
      }
      return null;
    }

    // Filter local database matches — market name OR any admin hierarchy field
    const filteredLocal = (localData.results || []).filter(r => {
      // Special case: Allow Phnom Penh's Central Market (id: 43) for Phsar Thmey/Central Market queries
      if (r.id === 43 && (normQ.includes('ផ្សារ') || normQ.includes('ថ្មី') || normQ.includes('psar') || normQ.includes('thmey') || normQ.includes('phsar') || normQ.includes('central') || normSearchQ.includes('ផ្សារ') || normSearchQ.includes('ថ្មី') || normSearchQ.includes('psar') || normSearchQ.includes('thmey') || normSearchQ.includes('phsar') || normSearchQ.includes('central'))) {
        return true;
      }
      const strippedQ = stripAdministrativePrefixes(normQ);
      const checkField = (val) => {
        if (!val) return false;
        const nv = normalizeKhmer(val).toLowerCase();
        return nv.includes(normQ) || nv.includes(normSearchQ) ||
               (strippedQ && strippedQ.length >= 2 && stripAdministrativePrefixes(nv).includes(strippedQ));
      };

      // Market name / branch_id
      if (checkField(r.market) || checkField(r.market_kh) || checkField(r.branch_id)) return true;
      // Aliases / search_keywords (famous markets)
      if (r.aliases && r.aliases.some(checkField)) return true;
      if (r.search_keywords && r.search_keywords.some(checkField)) return true;
      // ── Admin Hierarchy Cascade ────────────────────────────────────────────────
      if (checkField(r.village) || checkField(r.village_kh)) return true;
      if (checkField(r.commune) || checkField(r.commune_kh)) return true;
      if (checkField(r.district) || checkField(r.district_kh)) return true;
      return false;
    });

    // Sort: market-name matches first, then commune, village, district
    filteredLocal.sort((a, b) => {
      const tier = (r) => {
        const strippedQ = stripAdministrativePrefixes(normQ);
        const hit = (val) => {
          if (!val) return false;
          const nv = normalizeKhmer(val).toLowerCase();
          return nv.includes(normQ) || nv.includes(normSearchQ) ||
                 (strippedQ && strippedQ.length >= 2 && stripAdministrativePrefixes(nv).includes(strippedQ));
        };
        if (hit(r.market) || hit(r.market_kh) || hit(r.branch_id) ||
            (r.aliases && r.aliases.some(hit)) ||
            (r.search_keywords && r.search_keywords.some(hit))) return 0; // market match
        if (hit(r.commune) || hit(r.commune_kh)) return 1;  // commune match
        if (hit(r.village) || hit(r.village_kh)) return 2;  // village match
        if (hit(r.district) || hit(r.district_kh)) return 3; // district match
        return 4;
      };
      const ta = tier(a), tb = tier(b);
      if (ta !== tb) return ta - tb;
      return (a.market || '').toLowerCase().localeCompare((b.market || '').toLowerCase());
    });

    // Add local matches to suggestions list — with admin hierarchy badge if needed
    filteredLocal.forEach(r => {
      const label = r.market || r.village || r.commune || 'Market';
      const labelKh = r.market_kh || r.village_kh || r.commune_kh || '';
      const fullLabel = labelKh ? `${label} (${labelKh})` : label;
      const addressString = [r.commune || r.village, r.district, r.province].filter(Boolean).join(', ');
      const hierarchyMatch = detectHierarchyMatch(r, normQ, normSearchQ);

      // Avoid duplicates with branch matches
      const exists = suggestions.some(s => s.isBranch && s.label.toLowerCase() === (r.branch_id || '').toLowerCase());
      if (!exists) {
        const tagText = hierarchyMatch
          ? `🛒 Partner Market · 📍 ${hierarchyMatch.label}`
          : `🛒 Partner Market`;
        suggestions.push({
          isLocal: true,
          isBranch: false,
          isHierarchyMatch: !!hierarchyMatch,
          hierarchyField: hierarchyMatch ? hierarchyMatch.field : null,
          hierarchyLabel: hierarchyMatch ? hierarchyMatch.label : null,
          label: label,
          displayLabel: fullLabel,
          address: `${addressString} · ${tagText}`,
          lat: r.latitude,
          lng: r.longitude,
          province: r.province,
          raw: r
        });
      }
    });

    // 2.5 Add NCDD Administrative Suggestions
    if (Array.isArray(ncddData)) {
      ncddData.forEach(item => {
        // Find if we have coordinates locally for this village/commune/district name
        const localMatch = clientMergedRoutes.find(r => {
          const itemProv = normalizeKhmer(item.province_kh).toLowerCase();
          const routeProv = normalizeKhmer(r.province_kh || r.province || '').toLowerCase();
          if (routeProv !== itemProv && !routeProv.includes(itemProv) && !itemProv.includes(routeProv)) return false;
          
          if (item.type === 'village') {
            const itemVill = normalizeKhmer(item.village_kh).toLowerCase();
            const routeVill = normalizeKhmer(r.village_kh || r.village || '').toLowerCase();
            return routeVill && (routeVill === itemVill || routeVill.includes(itemVill));
          } else if (item.type === 'commune') {
            const itemComm = normalizeKhmer(item.commune_kh).toLowerCase();
            const routeComm = normalizeKhmer(r.commune_kh || r.commune || '').toLowerCase();
            return routeComm && (routeComm === itemComm || routeComm.includes(itemComm));
          } else if (item.type === 'district') {
            const itemDist = normalizeKhmer(item.district_kh).toLowerCase();
            const routeDist = normalizeKhmer(r.district_kh || r.district || '').toLowerCase();
            return routeDist && (routeDist === itemDist || routeDist.includes(itemDist));
          }
          return false;
        });

        const typeLabel = item.type === 'village' ? 'ភូមិ (Village)'
          : item.type === 'commune' ? 'ឃុំ/សង្កាត់ (Commune)'
          : item.type === 'district' ? 'ស្រុក/ខណ្ឌ (District)'
          : 'ខេត្ត (Province)';
          
        const addressString = item.path_kh || [item.commune_kh || item.commune_en, item.district_kh || item.district_en, item.province_kh || item.province_en].filter(Boolean).join(', ');
        
        // Push suggestion with coordinates if available, else null for dynamic geocoding
        suggestions.push({
          isLocal: !!localMatch,
          isBranch: false,
          isNcdd: true,
          label: `${item.path_en}, Cambodia`, // Full NCDD address path for geocoder fallback!
          displayLabel: `${item.name_kh} (${item.name_en})`,
          address: `${addressString} · 📍 NCDD ${typeLabel}`,
          lat: localMatch ? localMatch.latitude : null,
          lng: localMatch ? localMatch.longitude : null,
          province: item.province_en,
          raw: localMatch || {
            province: item.province_en,
            province_kh: item.province_kh,
            district: item.district_en,
            district_kh: item.district_kh,
            commune: item.commune_en,
            commune_kh: item.commune_kh,
            village: item.village_en,
            village_kh: item.village_kh
          }
        });
      });
    }

    // 3. Add Google Autocomplete suggestions (Tagged as "Google Maps Search")
    googleData.forEach(text => {
      // Remove "cambodia" from the suggestion text for cleaner display
      let cleanText = text.replace(/,?\s*cambodia$/i, '').replace(/\bcambodia\b/gi, '').replace(/\s{2,}/g, ' ').trim();
      if (!cleanText) cleanText = text;
      
      // Avoid duplicate names if they already exist in database markets
      const isDuplicate = suggestions.some(s => s.label.toLowerCase() === cleanText.toLowerCase());
      if (!isDuplicate && suggestions.length < 6) {
        const parts = cleanText.split(',');
        let extractedProv = '';
        if (parts.length > 1) {
          const cityIndex = parts.length > 2 ? parts.length - 2 : parts.length - 1;
          extractedProv = parts[cityIndex].trim().replace(/\s*Province/gi, '');
        }
        suggestions.push({
          isLocal: false,
          isBranch: false,
          label: cleanText,
          displayLabel: cleanText,
          address: prov ? `🌐 Search in ${prov}` : `🌐 Search in Cambodia`,
          lat: null, // Will geocode dynamically on click!
          lng: null,
          province: extractedProv || null
        });
      }
    });

    // Always append verbatim search query as a fallback option so they can always trigger the search!
    const verbatimExists = suggestions.some(s => s.label.toLowerCase() === q.toLowerCase());
    if (!verbatimExists) {
      suggestions.push({
        isLocal: false,
        isBranch: false,
        label: q,
        displayLabel: `Search for "${q}"`,
        address: prov ? `🌐 Search in ${prov}` : `🌐 Search in Cambodia`,
        lat: null,
        lng: null
      });
    }

    if (!suggestions.length) { closeAutocomplete(); return; }

    // Sort suggestions by priority score to match Cambodia Address Resolver Rules
    suggestions.sort((a, b) => scoreAutocompleteCandidate(b, q) - scoreAutocompleteCandidate(a, q));

    autocompleteDropdown.innerHTML = '';
    suggestions.slice(0, 6).forEach(s => {
      const item = document.createElement('div');
      item.className = 'ac-item';
      
      const displayLabel = highlightMatch(s.displayLabel, q);
      const displayAddress = highlightMatch(s.address, q);
      
      // Determine icon based on type or market-related keywords (Phsar, Psar, Pshar, Market, ផ្សារ)
      const isMarketKeyword = /phsar|psar|pshar|market|ផ្សារ/i.test(s.displayLabel);
      const icon = s.isBranch ? '📮' : ((s.isLocal || isMarketKeyword) ? '🛒' : '📍');
      
      const shortProvince = s.province ? extractProvinceName(s.province) : '';

      item.innerHTML = `
        <span class="ac-icon-marker" style="margin-right: 12px; font-size: 1.1rem; color: #64748b; flex-shrink: 0;">${icon}</span>
        <div class="ac-details" style="display: flex; flex-direction: column; gap: 2px; width: 100%; min-width: 0;">
          <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; gap: 8px;">
            <span class="ac-label" style="font-size: 13px; font-weight: 600; color: #1e293b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${displayLabel}</span>
            ${shortProvince ? `
              <span style="background-color: #fef3c7; color: #b45309; font-size: 9px; font-weight: 700; padding: 1px 5px; border-radius: 4px; border: 1px solid #fde68a; white-space: nowrap; flex-shrink: 0; text-transform: uppercase;">
                ${escHtml(shortProvince)}
              </span>
            ` : ''}
          </div>
          <span class="ac-sub" style="font-size: 11px; color: #64748b; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${displayAddress}</span>
        </div>
      `;
      
      const handleSelect = async (e) => {
        if (e) {
          e.preventDefault();
          e.stopPropagation();
        }
        searchInput.value = s.label;
        if (clearBtn) clearBtn.style.display = 'block';
        closeAutocomplete();
        
        if (s.isLocal && s.isBranch && s.lat != null && s.lng != null) {
          // Direct Post Office Branch Click — show branch marker & zoom!
          showState('none');
          clearAllMapLayers();
          activeMarkers = [];
          const marker = L.marker([s.lat, s.lng], { icon: redIcon }).addTo(markerClusterGroup);
          marker.bindPopup(`
            <div class="map-popup-content">
              <div class="popup-header">
                <span class="popup-badge">ID: ${s.raw.branch_id}</span>
                <span class="popup-coord">${s.lat.toFixed(4)}°, ${s.lng.toFixed(4)}°</span>
              </div>
              <h4>📮 ${escHtml(s.raw.market)}</h4>
              <p class="popup-addr">${getPopupAddressHtml(s.raw)}</p>
            </div>
          `);
          activeMarkers.push({ id: s.raw.id, marker });
          renderResultsList([s.raw], false, null);
          if (resultsCount) {
            resultsCount.innerHTML = `Found Metfone Express Branch: <span>${s.raw.branch_id}</span>`;
          }
          map.setView([s.lat, s.lng], 17);
          marker.openPopup();
          return;
        }

        if (s.lat != null && s.lng != null && !isNaN(parseFloat(s.lat)) && !isNaN(parseFloat(s.lng))) {
          // Suggestion has known coordinates — navigate & find 15km nearby POs instantly!
          const selectedLoc = {
            id: (s.raw && s.raw.id) ? s.raw.id : `target_${Date.now()}`,
            market: s.displayLabel || s.label,
            latitude: parseFloat(s.lat),
            longitude: parseFloat(s.lng),
            province: s.province || (s.raw && s.raw.province) || 'Cambodia',
            province_kh: (s.raw && s.raw.province_kh) || '',
            district: (s.raw && s.raw.district) || '',
            district_kh: (s.raw && s.raw.district_kh) || '',
            google_maps_url: `https://www.google.com/maps?q=${s.lat},${s.lng}`
          };
          selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
          return;
        }

        // Automatic fallback: execute runSmartFind() to resolve administrative address tokens
        runSmartFind();
      };
      
      item.addEventListener('pointerdown', handleSelect);
      item.addEventListener('click', handleSelect);
      
      autocompleteDropdown.appendChild(item);
    });
    autocompleteDropdown.classList.add('open');
  } catch (e) { closeAutocomplete(); }
}

function closeAutocomplete() {
  autocompleteDropdown.classList.remove('open');
  autocompleteDropdown.innerHTML = '';
}

// Reset/Welcome screen state
async function runSearch(page = 1) {
  showState('welcome');
  if (resultsCount) resultsCount.textContent = 'Welcome to Metfone Express Eco-Route Grid';
  markerClusterGroup.clearLayers();
  activeMarkers = [];
  map.setView([12.5657, 104.9910], 7.5);
}

// Select a market, village, commune, or district and find its nearest Post Offices (within 30km)
// With Mushroom Network (Dashed Lines & Popup List) + Close Zoom!
async function selectLocationAndFindNearbyPOs(selectedLoc, allMatchedLocs, fly = true) {
  updateShareUrlForLocation(selectedLoc);
  if (!selectedLoc) return;

  // Ensure latitude & longitude exist and are numeric
  const rawLat = selectedLoc.latitude !== undefined && selectedLoc.latitude !== null ? selectedLoc.latitude : selectedLoc.lat;
  const rawLng = selectedLoc.longitude !== undefined && selectedLoc.longitude !== null ? selectedLoc.longitude : selectedLoc.lng;

  const lat = parseFloat(rawLat);
  const lng = parseFloat(rawLng);

  if (isNaN(lat) || isNaN(lng)) {
    console.error('Invalid coordinates for selected location:', selectedLoc);
    showState('empty');
    if (resultsCount) {
      resultsCount.textContent = 'Location coordinates unavailable. Please select another result.';
    }
    return;
  }

  // Normalize numeric coordinates on selectedLoc object
  selectedLoc.latitude = lat;
  selectedLoc.longitude = lng;
  selectedLoc.lat = lat;
  selectedLoc.lng = lng;

  if (window.innerWidth <= 768 && typeof window.closeMobileDrawer === 'function') {
    window.closeMobileDrawer();
  }
  currentResults = allMatchedLocs || [selectedLoc];
  showState('loading');
  expandMobileDrawer('sheet-peeking');

  // Auto-learn: if this location came from an external geocoder (Google/Mapbox/Nominatim)
  // or a pasted Google Maps link rather than our own local database, save it so future
  // searches for the same place are instant and accurate.
  learnLocationIfNew(selectedLoc);

  try {
    const radius = 10; // Max 10km radius (User constraint: 10km max)
    const province = provinceSelect ? provinceSelect.value : '';

    // Calculate nearest POs client-side using our local branch cache (radius 10km)
    let nearbyPOs = clientGetNearbyPOs(selectedLoc.latitude, selectedLoc.longitude, radius, 10);

    // If no branches within 10km, expand radius up to 25km to find the closest real local branch
    if (nearbyPOs.length === 0) {
      nearbyPOs = clientGetNearbyPOs(selectedLoc.latitude, selectedLoc.longitude, 25, 5);
    }

    // Identify the #1 geographically closest branch
    const sortedByDist = [...nearbyPOs].sort((a, b) => a.distance_km - b.distance_km);
    const trueNearestPO = sortedByDist[0] || null;
    const trueNearestId = trueNearestPO ? (trueNearestPO.branch_id || trueNearestPO.store_code || String(trueNearestPO.id)) : null;

    // Fetch default PO for this location locally if it has branch_id or matching commune name
    let defaultPO = null;
    if (selectedLoc.branch_id) {
      defaultPO = clientBranches.find(po => (po.branch_id || po.store_code) === selectedLoc.branch_id) || null;
    }
    if (!defaultPO && (selectedLoc.commune || selectedLoc.market || selectedLoc.store_name)) {
      const comm = normalizeKhmer(selectedLoc.commune || selectedLoc.market || selectedLoc.store_name);
      const selProv = normalizeKhmer(selectedLoc.province || selectedLoc.province_kh || '');
      defaultPO = clientBranches.find(po => {
        const sName = normalizeKhmer(po.store_name);
        const cName = normalizeKhmer(po.commune_en || po.commune_kh || '');
        const pName = normalizeKhmer(po.province_en || po.province_kh || po.province || '');
        const sameProvince = !selProv || !pName || selProv.includes(pName) || pName.includes(selProv);
        const dist = haversine(selectedLoc.latitude, selectedLoc.longitude, po.latitude, po.longitude);
        return dist <= 10 && sameProvince && (
          (sName && (sName === comm || comm.includes(sName))) ||
          (cName && (cName === comm || comm.includes(cName)))
        );
      }) || null;
    }

    // If defaultPO exists AND is within 10km, float it to top of nearbyPOs
    if (defaultPO) {
      const defDist = haversine(selectedLoc.latitude, selectedLoc.longitude, defaultPO.latitude, defaultPO.longitude);
      if (defDist <= 10) {
        const defObj = { ...defaultPO, distance_km: defDist };
        nearbyPOs = nearbyPOs.filter(po => (po.branch_id || po.store_code) !== (defaultPO.branch_id || defaultPO.store_code));
        nearbyPOs.unshift(defObj);
      } else {
        defaultPO = null; // Ignore distant defaultPO that belongs to another province/region
      }
    }

    showState('none');

    clearAllMapLayers();
    activeMarkers = [];

    const targetTitle = selectedLoc.market || selectedLoc.village || selectedLoc.commune || 'Selected Location';
    
    let poListHtml = '';

    // Add default registered PO at the top of the list if it exists
    if (defaultPO) {
      const distToDefault = nearbyPOs.find(po => (po.branch_id || po.store_code) === defaultPO.branch_id)?.distance_km 
        || haversine(selectedLoc.latitude, selectedLoc.longitude, defaultPO.latitude, defaultPO.longitude);
        
      poListHtml += `
        <div class="popup-po-item" style="margin-top: 4px; font-size: 11px; display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid var(--metfone-red); padding-bottom: 3px; font-family: sans-serif; background-color: var(--metfone-red-light); padding: 4px 6px; border-radius: 6px; margin-bottom: 6px;">
          <span style="color:var(--metfone-red); font-weight: 700;">📮 REG PO: ${escHtml(getBilingualTitle(defaultPO))} (${defaultPO.branch_id || defaultPO.store_code})</span>
          <span style="color:var(--metfone-red); font-weight: 800; margin-left: 8px;">${formatDistance(distToDefault)}</span>
        </div>
      `;
    }

    nearbyPOs.forEach((nearPo, idx) => {
      const isDefault = defaultPO && (defaultPO.branch_id === nearPo.branch_id || defaultPO.branch_id === nearPo.store_code);
      const isNearest = trueNearestId && (nearPo.branch_id === trueNearestId || nearPo.store_code === trueNearestId || String(nearPo.id) === trueNearestId);
      
      poListHtml += `
        <div class="popup-po-item" style="margin-top: 4px; font-size: ${isNearest ? '12px' : '11px'}; display: flex; justify-content: space-between; align-items: center; border-bottom: ${isNearest ? '2px solid #f59e0b' : '1px dashed #f2f2f7'}; padding: ${isNearest ? '6px 8px' : '4px 2px'}; font-family: sans-serif; ${isNearest ? 'background: linear-gradient(135deg, #fef3c7, #fde68a); border-radius: 6px; margin-bottom: 4px; box-shadow: 0 2px 6px rgba(245,158,11,0.2);' : (isDefault ? 'background-color: var(--metfone-red-light); padding: 2px 4px; border-radius: 4px;' : '')}">
          <span style="color:${isNearest ? '#7f1d1d' : '#1f2937'}; font-weight:${isNearest ? '900' : '500'};">
            ${isNearest ? '🏆 <b>#1 NEAREST:</b> ' : `<b>${idx + 1}.</b> `}${escHtml(getBilingualTitle(nearPo))} (${nearPo.branch_id || nearPo.store_code || ''})
          </span>
          <span style="color:${isNearest ? '#b45309' : 'var(--metfone-red)'}; font-weight: 900; margin-left: 8px; font-size: ${isNearest ? '12px' : '11px'};">${formatDistance(nearPo.distance_km)}</span>
        </div>
      `;
    });

    // Plot target location with Mushroom popup list
    const targetMarker = L.marker([selectedLoc.latitude, selectedLoc.longitude], { icon: selectedMarketIcon }).addTo(markerClusterGroup);
    targetMarker.bindPopup(`
      <div class="map-popup-content" style="width: 275px; padding: 4px 0;">
        <div class="popup-header" style="background-color: var(--metfone-red); margin-bottom: 8px; border-radius: 6px 6px 0 0;">
          <span class="popup-badge" style="background-color: var(--metfone-red); color: #fff; font-weight: 800;">TARGET LOCATION</span>
          <span class="popup-coord" style="color: rgba(255,255,255,0.85);">${selectedLoc.latitude.toFixed(4)}°, ${selectedLoc.longitude.toFixed(4)}°</span>
        </div>
        <h4 style="margin: 4px 0; font-size: 13px; color: #1f2937; font-weight: 700; padding: 0 8px;">📍 ${escHtml(targetTitle)}</h4>
        <p class="popup-addr" style="margin: 2px 0 8px 0; font-size: 11.5px; color: #6b7280; padding: 0 8px;">${getPopupAddressHtml(selectedLoc)}</p>
        
        <div class="popup-po-list" style="margin-top: 8px; border-top: 1px solid #f2f2f7; padding: 8px 8px 0 8px;">
          <h5 style="margin: 0 0 6px 0; font-size: 11px; color: var(--metfone-red); font-weight: 800; text-transform: uppercase; letter-spacing: 0.02em;">📮 Nearest Post Offices (10km Max)</h5>
          <div style="max-height: 150px; overflow-y: auto; padding-right: 4px; display: flex; flex-direction: column; gap: 2px;">
            ${poListHtml || '<p style="margin: 0; font-size: 11px; color: #9ca3af;">No post offices found within 10km.</p>'}
          </div>
        </div>
        <a class="popup-gmaps-link" href="${selectedLoc.google_maps_url || `https://www.google.com/maps?q=${selectedLoc.latitude},${selectedLoc.longitude}`}" target="_blank" rel="noopener" style="margin-top: 10px; display: block; font-size: 11.5px; text-align: right; color: var(--metfone-red); font-weight: 700; text-decoration: none; padding: 0 8px;">Open in Google Maps ↗</a>
      </div>
    `);
    activeMarkers.push({ id: selectedLoc.id, marker: targetMarker });
    activeStickerMarkers.push({ marker: targetMarker, r: selectedLoc });

    // Plot default PO on map if not in nearby list AND within 10km
    if (defaultPO && defaultPO.latitude && defaultPO.longitude) {
      const defDist = haversine(selectedLoc.latitude, selectedLoc.longitude, defaultPO.latitude, defaultPO.longitude);
      if (defDist <= 10) {
        const isAlreadyPlotted = nearbyPOs.some(po => po.branch_id === defaultPO.branch_id);
        if (!isAlreadyPlotted) {
          const marker = L.marker([defaultPO.latitude, defaultPO.longitude], { icon: redIcon }).addTo(markerClusterGroup);
          marker.bindPopup(`
            <div class="map-popup-content">
              <div class="popup-header" style="background-color:#1e3a8a; margin-bottom: 6px;">
                <span class="popup-badge" style="background-color:#1e3a8a; color:#fff;">DEFAULT REGISTERED PO</span>
                <span class="popup-coord">${defaultPO.latitude.toFixed(4)}°, ${defaultPO.longitude.toFixed(4)}°</span>
              </div>
              <h4>📮 ${escHtml(defaultPO.market || defaultPO.store_name)}</h4>
              <p class="popup-addr">${getPopupAddressHtml(defaultPO)}</p>
            </div>
          `);
          activeMarkers.push({ id: defaultPO.id, marker: marker });
        }
      }
    }

    // Draw connection line ONLY to TRULY NEAREST PO (geographically closest, <= 10km)
    if (trueNearestPO && trueNearestPO.distance_km <= 10 && trueNearestPO.latitude != null && trueNearestPO.longitude != null) {
      const nearestLine = L.polyline([
        [selectedLoc.latitude, selectedLoc.longitude],
        [parseFloat(trueNearestPO.latitude), parseFloat(trueNearestPO.longitude)]
      ], {
        color: 'var(--metfone-red, #d32f2f)',
        weight: 4,
        dashArray: '6, 8',
        opacity: 0.9
      }).addTo(vectorLayerGroup);
      nearestLine.bindPopup(`Nearest PO: ${trueNearestPO.market || trueNearestPO.store_name} (${formatDistance(trueNearestPO.distance_km)})`);
    }

    // Draw connection line to default PO if within 10km
    if (defaultPO && defaultPO.latitude != null && defaultPO.longitude != null && !isNaN(parseFloat(defaultPO.latitude)) && !isNaN(parseFloat(defaultPO.longitude))) {
      const nearestPO = nearbyPOs[0];
      const isSame = (nearestPO && nearestPO.branch_id === defaultPO.branch_id);
      if (!isSame) {
        const defaultLine = L.polyline([
          [selectedLoc.latitude, selectedLoc.longitude],
          [parseFloat(defaultPO.latitude), parseFloat(defaultPO.longitude)]
        ], {
          color: '#3b82f6',
          weight: 3.5,
          dashArray: '2, 6',
          opacity: 0.8
        }).addTo(vectorLayerGroup);
        defaultLine.bindPopup(`Default Registered PO Zone: ${defaultPO.market}`);
      }
    }

    // Plot all nearby post offices
    // CRITICAL: The #1 NEAREST PO gets nearestBranchIcon (BIGGER GLOWING PIN) so it stands out above all other markers!
    nearbyPOs.forEach(po => {
      if (!po || po.latitude == null || po.longitude == null || isNaN(parseFloat(po.latitude)) || isNaN(parseFloat(po.longitude))) return;
      const poLat = parseFloat(po.latitude);
      const poLng = parseFloat(po.longitude);
      
      const isNearestBranch = trueNearestId && (po.branch_id === trueNearestId || po.store_code === trueNearestId || String(po.id) === trueNearestId);
      const markerIconToUse = isNearestBranch ? nearestBranchIcon : redIcon;

      const marker = L.marker([poLat, poLng], { icon: markerIconToUse, zIndexOffset: isNearestBranch ? 1000 : 0 }).addTo(markerClusterGroup);
      const popupContent = `
        <div class="map-popup-content">
          <div class="popup-header" style="${isNearestBranch ? 'background: linear-gradient(135deg, #dc2626, #b91c1c); font-weight: 800;' : ''}">
            <span class="popup-badge">${isNearestBranch ? '🏆 NEAREST #1 BRANCH' : `PO: ${po.branch_id || ''}`}</span>
            <span class="popup-coord">${po.latitude.toFixed(4)}°, ${po.longitude.toFixed(4)}°</span>
          </div>
          <h4>📮 ${escHtml(getBilingualTitle(po))}</h4>
          <div class="popup-divider"></div>
          <p class="popup-addr">${getPopupAddressHtml(po)}</p>
          <p style="color: var(--metfone-red); font-weight: 800; font-size: 13px; margin-top: 6px; background: #fef2f2; padding: 4px 8px; border-radius: 6px; border: 1px solid #fecaca; display: inline-block;">
            📡 Distance: ${formatDistance(po.distance_km)} ${isNearestBranch ? ' (TRULY NEAREST)' : ''}
          </p>
          ${poActionsRowHtml(po)}<a class="popup-gmaps-link" href="${po.google_maps_url || `https://www.google.com/maps?q=${po.latitude},${po.longitude}`}" target="_blank" rel="noopener">Open in Google Maps ↗</a>
        </div>
      `;
      marker.bindPopup(popupContent);
      
      marker.on('click', () => {
        expandMobileDrawer('sheet-peeking');
        const card = document.querySelector(`.location-card[data-id="${po.id}"]`);
        if (card) {
          document.querySelectorAll('.location-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });

      activeMarkers.push({ id: po.id, marker: marker });
      activeStickerMarkers.push({ marker: marker, r: po });
    });
    refreshStickerLabels();

    // Render nearby POs in the sidebar results list WITH back button and target item!
    renderResultsList(nearbyPOs, true, targetTitle, selectedLoc);

    // Update results metadata
    if (resultsCount) {
      resultsCount.innerHTML = `Near <b>${escHtml(targetTitle)}</b> — ${nearbyPOs.length} branches within 10km`;
    }

    // Draw 10km circle around selected location (User constraint: 10km max)
    L.circle([selectedLoc.latitude, selectedLoc.longitude], {
      color: '#dc2626',
      fillColor: '#dc2626',
      fillOpacity: 0.04,
      weight: 1.5,
      dashArray: '4, 6',
      radius: 10000
    }).addTo(vectorLayerGroup);

    // Fit the map to the target + every nearby post so all of them are visible at once
    // (a street-level zoom hid posts that are 1.5 km or more away)
    if (selectedLoc.latitude && selectedLoc.longitude) {
      const pts = [[selectedLoc.latitude, selectedLoc.longitude]];
      nearbyPOs.forEach(po => {
        const la = parseFloat(po && po.latitude), lo = parseFloat(po && po.longitude);
        if (!isNaN(la) && !isNaN(lo)) pts.push([la, lo]);
      });
      if (pts.length > 1) {
        map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 15, animate: true, duration: 1.2 });
      } else {
        map.setView([selectedLoc.latitude, selectedLoc.longitude], 14, { animate: true, duration: 1.2 });
      }
    } else {
      fitMapToMarkers(15);
    }
    
    // Auto-open target popup with detailed list
    if (targetMarker) {
      targetMarker.openPopup();
    }
  } catch (e) {
    console.error(e);
    showState('empty');
    if (resultsCount) {
      resultsCount.textContent = `Error finding nearby branches: ${e.message}`;
    }
  }
}

// Auto-grow the local database: silently save geocoded/pasted-link locations
// (fire-and-forget, never blocks the UI, never shows errors to the user)
function learnLocationIfNew(selectedLoc) {
  try {
    if (!selectedLoc || !selectedLoc.id) return;

    // Only learn locations that came from an external geocoder or pasted link —
    // those get a synthetic id starting with 'target_'. Locations already found
    // in our own local database keep their original numeric/string id and don't
    // need to be re-learned.
    const isExternal = String(selectedLoc.id).startsWith('target_');
    if (!isExternal) return;

    const { market, market_kh, latitude, longitude, google_maps_url } = selectedLoc;
    if (!market || !latitude || !longitude) return;

    // Skip generic/placeholder names that aren't useful to remember
    const genericNames = [
      'gps coordinates', 'google maps location', 'google maps link pin',
      'google maps viewport', 'google maps query location', 'google maps url coordinates',
      'google maps embedded coordinates', 'google maps page coordinates'
    ];
    if (genericNames.some(g => market.toLowerCase().includes(g))) return;

    const source = google_maps_url && google_maps_url.includes('maps.app.goo.gl') ? 'google_maps_link'
      : (google_maps_url && /maps\.google\.com|www\.google\.com\/maps/.test(google_maps_url) && selectedLoc.market && !selectedLoc.market.startsWith('GPS')) ? 'geocode'
      : 'geocode';

    fetch('/api/learn-location', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: market,
        name_kh: market_kh || '',
        latitude,
        longitude,
        source,
        query: (searchInput && searchInput.value) ? searchInput.value.trim() : ''
      })
    }).catch(() => { /* silent — never bother the user with background learning failures */ });
  } catch (e) {
    // Never let learning errors affect the main search experience
  }
}

// Distance formatting helper: meters for < 1km, km for >= 1km
function formatDistance(distKm) {
  if (distKm < 1) {
    return `${Math.round(distKm * 1000)}m`;
  }
  return `${distKm.toFixed(1)} km`;
}

// Calculate distance in kilometers between two lat/lng points using Haversine formula
function haversine(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 0;
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

/**
 * Search Like Google & Include Nearby Branches Logic
 */
async function runSmartFind() {
  await marketDataReady;
  const rawQ = searchInput.value.trim();
  const q = cleanSearchQuery(rawQ) || rawQ;

  if (!q) {
    customAlert('Please enter a location first.', 'Search Notice');
    return;
  }

  // Auto-clear province filter on every new search so it doesn't carry over
  if (provinceSelect && provinceSelect.value) {
    provinceSelect.value = '';
  }

  addRecentSearch(q);
  updateShareUrl({ q: rawQ });
  showState('loading');
  expandMobileDrawer('sheet-expanded');
  closeAutocomplete();

  try {
    // 0. Check if user selected "Search all post" or requested all branches
    const isSearchAll = q === 'ស្វែងរកគ្រប់ទីតាំងទទួលឥវ៉ាន់មាននៅទីនេះ (Search all post)' || q.toLowerCase() === 'search all post' || q.toLowerCase() === 'all';
    if (isSearchAll) {
      try {
        const branches = clientBranches;
        
        if (branches.length === 0) {
          showState('empty');
          return;
        }

        showState('none');
        clearAllMapLayers();
        activeMarkers = [];
        activeStickerMarkers = [];

        currentResults = branches;

        // Render markers on map
        renderMapMarkers(branches);

        // Render results list in sidebar
        renderResultsList(branches, false, null);

        if (resultsCount) {
          resultsCount.innerHTML = `Found <span style="color: #d97706; font-weight: 700;">${branches.length} Metfone PO Branches</span> across Cambodia.`;
        }
        
        // Fit view bounds to show all markers
        fitMapToMarkers(14);
        return;
      } catch (err) {
        console.error('Search all branches failed:', err);
        showState('empty');
        return;
      }
    }
    // 0.5 Check if user pasted a Google Maps or Apple Maps URL directly
    if (/maps\.app\.goo\.gl|goo\.gl\/maps|google\.com\/maps|maps\.apple\.com/i.test(q)) {
      try {
        if (provinceSelect) {
          provinceSelect.value = ''; // Reset province filter because URL coordinates are absolute
        }
        const geoUrl = `${API}/api/google-geocode?q=${encodeURIComponent(q)}`;
        const geoRes = await fetch(geoUrl);
        if (geoRes.ok) {
          const coordsData = await geoRes.json();
          if (coordsData.type === 'multiple') {
            presentProvinceSelection(coordsData.results, q, coordsData.isOtherProvince || false);
            return;
          }
          const selectedLoc = {
            id: 'target_' + Date.now(),
            market: coordsData.name || 'Google Maps Location',
            latitude: coordsData.lat,
            longitude: coordsData.lng,
            province: coordsData.province || 'Google Location',
            province_kh: coordsData.province_kh || '',
            district: coordsData.district || '',
            district_kh: coordsData.district_kh || '',
            google_maps_url: q.trim()
          };
          await selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
          return;
        }
      } catch (err) {
        console.warn('Google maps URL geocoding failed:', err.message);
      }
    }

    // 1. Check if user typed direct GPS coordinates (e.g. 11.556, 104.928)
    const coords = parseCoordinates(q);
    if (coords) {
      if (provinceSelect) {
        provinceSelect.value = ''; // Reset province filter because GPS coordinates are absolute
      }
      const selectedLoc = {
        id: 'target_' + Date.now(),
        market: `GPS Coordinates: ${coords.lat}, ${coords.lng}`,
        latitude: coords.lat,
        longitude: coords.lng,
        province: 'GPS Location',
        district: '',
        google_maps_url: `https://www.google.com/maps?q=${coords.lat},${coords.lng}`
      };
      await selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
      return;
    }

    // 1.2 COMMA-SEPARATED ADDRESS PARSING: e.g. "Veal Vong, Prampir Meakkakra, Phnom Penh, "
    if (q.includes(',')) {
      const parts = q.split(',').map(s => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        for (const part of parts) {
          const hits = clientSearch(part, 'market');
          if (hits && hits.length > 0) {
            const otherParts = parts.filter(p => p.toLowerCase() !== part.toLowerCase());
            const refined = hits.filter(h => {
              const fullText = `${h.commune || ''} ${h.commune_kh || ''} ${h.district || ''} ${h.district_kh || ''} ${h.province || ''} ${h.province_kh || ''} ${h.market || ''} ${h.market_kh || ''}`.toLowerCase();
              return otherParts.some(p => fullText.includes(p.toLowerCase()));
            });
            if (refined.length > 0) {
              const topMatch = findBestLocalResult(refined, part);
              const selectedLoc = {
                id: topMatch.id || 'loc_' + Date.now(),
                market: topMatch.market || topMatch.commune || part,
                market_kh: topMatch.market_kh || topMatch.commune_kh || '',
                latitude: parseFloat(topMatch.latitude),
                longitude: parseFloat(topMatch.longitude),
                province: topMatch.province || '',
                province_kh: topMatch.province_kh || '',
                district: topMatch.district || topMatch.district_en || '',
                district_kh: topMatch.district_kh || '',
                commune: topMatch.commune || '',
                commune_kh: topMatch.commune_kh || '',
                google_maps_url: topMatch.google_maps_url || `https://www.google.com/maps?q=${topMatch.latitude},${topMatch.longitude}`
              };
              selectLocationAndFindNearbyPOs(selectedLoc, refined);
              return;
            }
          }
        }
      }
    }

    const normQ = normalizeKhmer(q).toLowerCase();

    // 1.5 FIRST: Check local database for exact/close post office branch ID match (e.g. Metfone branch ID like PNP01 or PNPP014)
    // This MUST run before geocoding, so branch ID queries center directly on the post office!
    // Branch ID search always searches ALL provinces (ignores province filter)
    try {
      const branchMatch = clientBranches.find(r => {
        if (!r.branch_id) return false;
        const cleanedQ = q.toLowerCase().replace(/[^a-z0-9]/g, '');
        const cleanedId = r.branch_id.toLowerCase().replace(/[^a-z0-9]/g, '');
        return cleanedQ === cleanedId || (cleanedId.length >= 4 && cleanedQ.startsWith(cleanedId));
      });
      
      if (branchMatch) {
        // Reset province filter since branch IDs are unique across all provinces
        if (provinceSelect) provinceSelect.value = '';
        showState('none');
        clearAllMapLayers();
        activeMarkers = [];
        const marker = L.marker([branchMatch.latitude, branchMatch.longitude], { icon: redIcon }).addTo(markerClusterGroup);
        marker.bindPopup(`
          <div class="map-popup-content">
            <div class="popup-header">
              <span class="popup-badge">ID: ${branchMatch.branch_id}</span>
              <span class="popup-coord">${branchMatch.latitude.toFixed(4)}°, ${branchMatch.longitude.toFixed(4)}°</span>
            </div>
            <h4>📮 ${escHtml(branchMatch.market)}</h4>
            <p class="popup-addr">${getPopupAddressHtml(branchMatch)}</p>
          </div>
        `);
        activeMarkers.push({ id: branchMatch.id, marker });
        activeStickerMarkers.push({ marker: marker, r: branchMatch });
        refreshStickerLabels();
        renderResultsList([branchMatch], false, null);
        if (resultsCount) {
          resultsCount.innerHTML = `Found Metfone Express Branch: <span>${branchMatch.branch_id}</span>`;
        }
        map.setView([branchMatch.latitude, branchMatch.longitude], 17);
        marker.openPopup(); // Auto-open branch popup
        return;
      }
    } catch (err) {
      console.warn('Branch ID local database pre-check failed:', err.message);
    }

    // 1.6 KHMER ADMIN PREFIX DETECTION: If query starts with ភូមិ/ឃុំ/សង្កាត់/ស្រុក/ក្រុង/ខណ្ឌ/ខេត្ត,
    // skip Google geocode entirely and search local DB directly with both full & stripped query.
    const khmerAdminPrefixRe = /^(ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ក្រុង|ខណ្ឌ|ខេត្ត|រាជធានី)/;
    const enAdminPrefixRe = /^(village|commune|sangkat|district|khan|krong|khet|province)\s+/i;
    const isKhmerAdminSearch = khmerAdminPrefixRe.test(normalizeKhmer(q));
    const isEnAdminSearch = enAdminPrefixRe.test(q.trim());

    if (isKhmerAdminSearch || isEnAdminSearch) {
      const prov = provinceSelect ? provinceSelect.value : '';
      const strippedQ = stripAdministrativePrefixes(normQ);

      // Search locally with full query AND stripped query to maximize hits
      const fullRes = clientSearch(q, 'market', prov);
      const strippedRes = (strippedQ && strippedQ.length >= 2) ? clientSearch(strippedQ, 'market', prov) : [];

      // Merge unique results (full query first = higher priority)
      const seen = new Set();
      const merged = [];
      for (const r of [...fullRes, ...strippedRes]) {
        if (!seen.has(r.id)) { seen.add(r.id); merged.push(r); }
      }

      // ── Feature 3: Admin Hierarchy Cascade ──────────────────────────────────
      // If direct village/commune search has 0 results, automatically widen
      // the search up the hierarchy: village → commune → district → province
      if (merged.length === 0 && strippedQ && strippedQ.length >= 2) {
        const adminLevels = [
          { field: ['commune', 'commune_kh'],   label: 'commune' },
          { field: ['district', 'district_kh'], label: 'district' },
          { field: ['province', 'province_kh'], label: 'province' }
        ];

        for (const level of adminLevels) {
          const widened = clientMergedRoutes.filter(r => {
            return level.field.some(f => {
              const val = normalizeKhmer((r[f] || '')).toLowerCase();
              return val && (val.includes(strippedQ) || strippedQ.includes(val));
            });
          });

          if (widened.length > 0) {
            // Show results with a cascade banner
            const cascadeLabel = widened[0][level.field[0]] || widened[0][level.field[1]] || strippedQ;
            const topMatch = findBestLocalResult(widened, q);
            const selectedLoc = {
              id: topMatch.id,
              market: topMatch.market || topMatch.village || topMatch.commune || 'Location',
              market_kh: topMatch.market_kh || '',
              latitude: topMatch.latitude,
              longitude: topMatch.longitude,
              province: topMatch.province,
              province_kh: topMatch.province_kh || '',
              district: topMatch.district,
              district_kh: topMatch.district_kh || '',
              commune: topMatch.commune || '',
              commune_kh: topMatch.commune_kh || '',
              village: topMatch.village || '',
              village_kh: topMatch.village_kh || '',
              google_maps_url: topMatch.google_maps_url || `https://www.google.com/maps?q=${topMatch.latitude},${topMatch.longitude}`
            };

            if (resultsCount) {
              resultsCount.innerHTML = `📍 No exact village found — showing results for <b>${escHtml(cascadeLabel)}</b> (${level.label})`;
            }

            selectLocationAndFindNearbyPOs(selectedLoc, widened);
            return;
          }
        }
      }
      // ── End Admin Cascade ────────────────────────────────────────────────────

      if (merged.length > 0) {
        // Check if all in same province
        const allSameProv = merged.length === 1 || (() => {
          const firstProv = normalizeKhmer(merged[0].province || merged[0].province_kh || '');
          if (!firstProv) return false;
          return merged.every(r => {
            const p = normalizeKhmer(r.province || r.province_kh || '');
            return p === firstProv || p.includes(firstProv) || firstProv.includes(p);
          });
        })();

        if (allSameProv) {
          const topMatch = findBestLocalResult(merged, q);
          const selectedLoc = {
            id: topMatch.id,
            market: topMatch.market || topMatch.village || topMatch.commune || 'Location',
            market_kh: topMatch.market_kh || '',
            latitude: topMatch.latitude,
            longitude: topMatch.longitude,
            province: topMatch.province,
            province_kh: topMatch.province_kh || '',
            district: topMatch.district,
            district_kh: topMatch.district_kh || '',
            commune: topMatch.commune || '',
            commune_kh: topMatch.commune_kh || '',
            village: topMatch.village || '',
            village_kh: topMatch.village_kh || '',
            google_maps_url: topMatch.google_maps_url || `https://www.google.com/maps?q=${topMatch.latitude},${topMatch.longitude}`
          };
          selectLocationAndFindNearbyPOs(selectedLoc, merged);
        } else {
          presentProvinceSelection(merged, q);
        }
        return;
      }
      // If nothing found locally, fall through to Google geocode below
    }

    // 1.7 LOCAL DB PRIORITY: Always check local DB FIRST for market names before geocoding.
    // This ensures "ផ្សារទំនប់ + Kampong Cham" uses our accurate local data, not a guessed geocode.
    try {
      const prov = provinceSelect ? provinceSelect.value : '';
      const localPriorityResults = clientSearch(q, 'market', prov);

      const localHits = localPriorityResults.filter(r => {
        const mKh = normalizeKhmer(r.market_kh || '');
        const mEn = normalizeKhmer(r.market || '');
        const stripped = stripAdministrativePrefixes(normQ);
        // Strong match: market name contains the query, OR stripped query matches
        if (mKh.includes(normQ) || mEn.includes(normQ) ||
            (stripped && stripped.length >= 2 && (mKh.includes(stripped) || mEn.includes(stripped)))) return true;

        // Also match famous markets via aliases and search_keywords
        if (r.aliases && r.aliases.some(a => {
          const normA = normalizeKhmer(a);
          return normA.includes(normQ) ||
                 (stripped && stripped.length >= 2 && stripAdministrativePrefixes(normA).includes(stripped));
        })) return true;
        if (r.search_keywords && r.search_keywords.some(k => {
          const normK = normalizeKhmer(k);
          return normK.includes(normQ) ||
                 (stripped && stripped.length >= 2 && stripAdministrativePrefixes(normK).includes(stripped));
        })) return true;

        return false;
      });

      if (localHits.length > 0) {
        const allSameProv = localHits.length === 1 || (() => {
          const firstProv = normalizeKhmer(localHits[0].province || localHits[0].province_kh || '');
          if (!firstProv) return false;
          return localHits.every(r => {
            const p = normalizeKhmer(r.province || r.province_kh || '');
            return p === firstProv || p.includes(firstProv) || firstProv.includes(p);
          });
        })();

        if (allSameProv) {
          const topMatch = findBestLocalResult(localHits, q);
          const selectedLoc = {
            id: topMatch.id,
            market: topMatch.market || 'Location',
            market_kh: topMatch.market_kh || '',
            latitude: topMatch.latitude,
            longitude: topMatch.longitude,
            province: topMatch.province,
            province_kh: topMatch.province_kh || '',
            district: topMatch.district,
            district_kh: topMatch.district_kh || '',
            commune: topMatch.commune || '',
            commune_kh: topMatch.commune_kh || '',
            village: topMatch.village || '',
            village_kh: topMatch.village_kh || '',
            google_maps_url: topMatch.google_maps_url || `https://www.google.com/maps?q=${topMatch.latitude},${topMatch.longitude}`
          };
          selectLocationAndFindNearbyPOs(selectedLoc, localHits);
          return;
        } else {
          // Multiple results in different provinces — show selection screen
          presentProvinceSelection(localHits, q);
          return;
        }
      }
    } catch (err) {
      console.warn('Local DB priority check failed:', err.message);
    }

    // 2. Query FREE Google Maps Geocoding proxy first
    // ── Feature 1: Province BBox Bias — append spatial viewbox when province is selected ──
    try {
      const prov = provinceSelect ? provinceSelect.value : '';
      const bbox = getBboxForProvince(prov);
      const geoUrl = `${API}/api/google-geocode?q=${encodeURIComponent(q)}`
        + (prov  ? `&province=${encodeURIComponent(prov)}` : '')
        + (bbox  ? `&bbox=${encodeURIComponent(bbox)}`     : '');
      const geoRes = await fetch(geoUrl);
      if (geoRes.ok) {
        const coordsData = await geoRes.json();
        
        // If multiple matching locations are returned (either from chosen province or cross-province fallback)
        if (coordsData.type === 'multiple') {
          presentProvinceSelection(coordsData.results, q, coordsData.isOtherProvince || false);
          return;
        }

        // Relevance check: if the geocoded name doesn't relate to the query at all, skip it
        const geoName = normalizeKhmer(coordsData.name || '');
        const queryNorm = normalizeKhmer(q);
        const queryStripped = stripAdministrativePrefixes(queryNorm);
        const isRelevant = geoName.includes(queryNorm) || queryNorm.includes(geoName) ||
          (queryStripped && queryStripped.length >= 3 && geoName.includes(queryStripped)) ||
          (geoName && queryStripped && queryStripped.length >= 3 && queryStripped.includes(geoName));
        
        // Also accept if query looks like a place name (has Khmer chars or common place patterns)
        const hasKhmer = /[\u1780-\u17FF]/.test(q);
        const looksLikePlace = hasKhmer || /phsar|market|village|commune|street|road|veal|boeng|tuol|prey/i.test(q);

        if (isRelevant || looksLikePlace) {
          const selectedLoc = {
            id: 'target_' + Date.now(),
            market: coordsData.name || q,
            latitude: coordsData.lat,
            longitude: coordsData.lng,
            province: coordsData.province || 'Google Location',
            province_kh: coordsData.province_kh || '',
            district: coordsData.district || '',
            district_kh: coordsData.district_kh || '',
            google_maps_url: `https://www.google.com/maps?q=${coordsData.lat},${coordsData.lng}`
          };
          selectLocationAndFindNearbyPOs(selectedLoc, [selectedLoc]);
          return;
        }
        // If not relevant, fall through to show "not found" recommendation
      }
    } catch (err) {
      console.warn('Google geocoder search failed, trying local DB fallback...');
    }

    // 3. Fallback: Check local market AND branch databases if geocoding/branch matching returns nothing
    const prov = provinceSelect ? provinceSelect.value : '';
    const marketData = clientSearch(q, 'market', prov);
    const branchData = clientSearch(q, 'branch', prov);
    const combinedLocal = [...marketData, ...branchData];

    const filteredLocal = combinedLocal.filter(r => {
      const marketEn = (r.market || '').toLowerCase();
      const marketKh = (r.market_kh || '').toLowerCase();
      if (marketEn.includes(normQ) || marketKh.includes(normQ)) return true;

      const strippedQ = stripAdministrativePrefixes(normQ);
      // Also match famous markets via aliases and search_keywords
      if (r.aliases && r.aliases.some(a => {
        const normA = normalizeKhmer(a);
        return normA.includes(normQ) ||
               (strippedQ && strippedQ.length >= 2 && stripAdministrativePrefixes(normA).includes(strippedQ));
      })) return true;
      if (r.search_keywords && r.search_keywords.some(k => {
        const normK = normalizeKhmer(k);
        return normK.includes(normQ) ||
               (strippedQ && strippedQ.length >= 2 && stripAdministrativePrefixes(normK).includes(strippedQ));
      })) return true;

      return false;
    });

    if (filteredLocal.length > 0) {
      const allInSameProvince = (filteredLocal.length === 1) || (() => {
        const firstProv = normalizeKhmer(filteredLocal[0].province || filteredLocal[0].province_kh);
        if (!firstProv) return false;
        return filteredLocal.every(r => {
          const prov = normalizeKhmer(r.province || r.province_kh);
          return prov === firstProv || prov.includes(firstProv) || firstProv.includes(prov);
        });
      })();

      if (allInSameProvince) {
        const topMatch = findBestLocalResult(filteredLocal, q);
        const selectedLoc = {
          id: topMatch.id,
          market: topMatch.market || topMatch.village || topMatch.commune || 'Market',
          latitude: topMatch.latitude,
          longitude: topMatch.longitude,
          province: topMatch.province,
          district: topMatch.district,
          google_maps_url: topMatch.google_maps_url || `https://www.google.com/maps?q=${topMatch.latitude},${topMatch.longitude}`
        };
        selectLocationAndFindNearbyPOs(selectedLoc, filteredLocal);
        return;
      } else {
        presentProvinceSelection(filteredLocal, q);
        return;
      }
    }

    // 4. Ultimate Fallback: Location is not found anywhere in Cambodia.
    // ── Feature 2: Levenshtein "Did You Mean?" ──────────────────────────────
    const suggestions = getDidYouMeanSuggestions(q, 3);
    // ── End Did You Mean ─────────────────────────────────────────────────────

    const fallbackProv = provinceSelect ? provinceSelect.value : '';
    showState('none');
    clearAllMapLayers();
    activeMarkers = [];
    activeStickerMarkers = [];
    if (map) {
      map.setView([12.5657, 104.9910], 7.5);
    }

    if (resultsCount) {
      if (prov) {
        resultsCount.innerHTML = `No matches found for "<span style="color: #ef4444; font-weight: 700;">${escHtml(q)}</span>" in ${escHtml(prov)} Province.`;
      } else {
        resultsCount.innerHTML = `No matches found for "<span style="color: #ef4444; font-weight: 700;">${escHtml(q)}</span>" in Cambodia.`;
      }
    }

    // Build "Did you mean?" chips HTML
    let didYouMeanHtml = '';
    if (suggestions.length > 0) {
      const chips = suggestions.map(s => `
        <button
          onclick="searchInput.value=${JSON.stringify(s.name)}; clearBtn.style.display='block'; runSmartFind();"
          style="display:inline-block; margin:3px 4px; padding:5px 12px; background:#eff6ff; border:1.5px solid #bfdbfe; border-radius:20px; font-size:11.5px; font-weight:600; color:#1d4ed8; cursor:pointer; transition:background 0.15s;"
          onmouseover="this.style.background='#dbeafe'" onmouseout="this.style.background='#eff6ff'"
        >${escHtml(s.name)}</button>`).join('');
      didYouMeanHtml = `
        <div style="margin-top:14px; padding-top:12px; border-top:1px solid #e2e8f0; text-align:center;">
          <p style="font-size:11.5px; font-weight:600; color:#64748b; margin:0 0 6px 0;">🤔 Did you mean?</p>
          <div>${chips}</div>
        </div>`;
    }

    const notFoundBox = document.createElement('div');
    notFoundBox.style.cssText = 'padding: 20px 16px;';
    notFoundBox.innerHTML = `
      <div style="background:#f8fafc; border:1.5px solid #e2e8f0; border-radius:12px; padding:20px; text-align:center;">
        <div style="font-size:2rem; margin-bottom:10px;">📍</div>
        <h3 style="font-size:15px; font-weight:700; color:#1e293b; margin:0 0 8px 0;">Location Not Found</h3>
        <p style="font-size:12.5px; color:#64748b; margin:0 0 12px 0; line-height:1.5;">
          We couldn't find "<b style="color:#dc2626;">${escHtml(q)}</b>" in our database.<br>
          Try pasting a <b>Google Maps link</b> instead for exact location.
        </p>
        ${didYouMeanHtml}
        <div style="background:#fff; border:1px solid #e2e8f0; border-radius:8px; padding:12px; text-align:left; margin-top:12px;">
          <p style="font-size:11px; font-weight:600; color:#475569; margin:0 0 8px 0;">💡 How to use Google Maps link:</p>
          <ol style="font-size:11px; color:#64748b; margin:0; padding-left:18px; line-height:1.8;">
            <li>Open <b>Google Maps</b> on your phone or browser</li>
            <li>Find and tap the location you want</li>
            <li>Tap <b>"Share"</b> and copy the link</li>
            <li>Paste it into the search box above</li>
          </ol>
        </div>
        <button onclick="searchInput.value=''; if(provinceSelect) provinceSelect.value=''; clearBtn.style.display='none'; clearAllMapLayers(); activeMarkers=[]; currentResults=[]; showState('welcome'); if(resultsCount) resultsCount.textContent='Welcome to Metfone Express Grid'; map.setView([12.5657, 104.9910], 7.5); searchInput.focus();" style="margin-top:14px; background:#dc2626; color:white; border:none; padding:8px 20px; border-radius:8px; font-size:12px; font-weight:700; cursor:pointer;">🔄 Try Again</button>
      </div>
    `;
    resultsList.innerHTML = '';
    resultsList.appendChild(notFoundBox);
  } catch (e) {
    console.error(e);
    showState('empty');
    if (resultsCount) {
      resultsCount.textContent = `Error: ${e.message}`;
    }
  }
}

// Render locations in the sidebar list
function renderResultsList(results, isNearbyList = false, targetTitle = null, targetLoc = null) {
  resultsList.innerHTML = '';

  function getAiConfidence(po, isTarget) {
    if (isTarget) return 99.4;
    if (po.distance_km != null) {
      const dist = po.distance_km;
      if (dist <= 1) return 99.1;
      if (dist <= 5) return 95.8;
      if (dist <= 10) return 91.2;
      if (dist <= 20) return 86.5;
      return 78.4;
    }
    return 93.2;
  }

  // If showing nearby results for a selected market or search target, show banner at top!
  if (isNearbyList && targetTitle) {
    const banner = document.createElement('div');
    banner.className = 'nearby-header-bar';
    banner.style.cssText = 'padding:10px 16px; border-bottom:1px solid #f1f5f9; display:flex; justify-content:space-between; align-items:center; background:#f8fafc;';
    banner.innerHTML = `
      <span style="font-size:12.5px; font-weight:600; color:#334155;">Nearby POs for <b style="color:#dc2626;">"${escHtml(targetTitle)}"</b></span>
      <button class="nearby-back-btn" id="nearbyBackBtn" style="background:white; border:1px solid #e2e8f0; color:#64748b; font-weight:600; padding:5px 12px; border-radius:6px; cursor:pointer; font-size:11px; transition:all 0.2s;">← Back</button>
    `;
    resultsList.appendChild(banner);

    const backBtn = banner.querySelector('#nearbyBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        searchInput.value = '';
        clearBtn.style.display = 'none';
        closeAutocomplete();
        clearAllMapLayers();
        activeMarkers = [];
        showState('welcome');
        if (resultsCount) {
          resultsCount.textContent = 'Welcome to Metfone Express Eco-Route Grid';
        }
        map.setView([12.5657, 104.9910], 7.5);
      });
    }

    // Render the target location itself at the very top of the list!
    if (targetLoc) {
      const targetCard = document.createElement('div');
      targetCard.className = 'location-card apple-logistics-card target-location-card';
      targetCard.style.cssText = 'background:#fef2f2; border:1.5px solid #fecaca; margin-bottom:10px; padding:14px 16px; border-radius:12px;';

      const tTitle = targetLoc.store_name || targetLoc.market || targetLoc.village || targetLoc.commune || 'Target Location';
      const tTitleKh = targetLoc.market_kh || targetLoc.village_kh || targetLoc.commune_kh || '';

      targetCard.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px;">
          <div style="flex:1; min-width:0;">
            <div style="display:inline-flex; align-items:center; gap:6px; margin-bottom:5px;">
              <span style="background:#dc2626; color:white; font-size:10px; font-weight:800; padding:4px 12px; border-radius:6px; letter-spacing:0.03em;">📍 TARGET</span>
            </div>
            <div style="font-size:15px; font-weight:700; color:#1e293b; line-height:1.3;">${escHtml(tTitle)}${tTitleKh ? ` <span style="font-family:var(--font-khmer); font-weight:500; color:#64748b; font-size:13.5px;">${escHtml(tTitleKh)}</span>` : ''}</div>
            <div style="display:flex; align-items:center; gap:5px; margin-top:2px;">
              ${[targetLoc.commune_kh || targetLoc.commune, targetLoc.district_kh || targetLoc.district].filter(Boolean).join(' · ')}
              ${(targetLoc.province || targetLoc.province_kh) ? `<span style="display:inline-block; background:#fef2f2; border:1.5px solid #fecaca; color:#dc2626; font-weight:700; font-size:10.5px; padding:2px 9px; border-radius:20px;">📍 ${escHtml((targetLoc.province_kh && targetLoc.province) ? targetLoc.province + ' · ' + targetLoc.province_kh : targetLoc.province || targetLoc.province_kh || '')}</span>` : ''}
            </div>
          </div>
          <button onclick="event.stopPropagation(); window.open('${targetLoc.google_maps_url || `https://www.google.com/maps?q=${targetLoc.latitude},${targetLoc.longitude}`}', '_blank');" title="View Route" style="border:none; background:#dc2626; color:white; width:36px; height:36px; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; flex-shrink:0; box-shadow:0 3px 10px rgba(220,38,38,0.3);">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
          </button>
        </div>
      `;

      targetCard.addEventListener('click', () => {
        document.querySelectorAll('.location-card').forEach(c => c.classList.remove('selected'));
        targetCard.classList.add('selected');
        if (targetLoc.latitude && targetLoc.longitude) {
          closeMobileDrawerIfOpen();   // phone: reveal the map instead of making the user tap ✕
          map.flyTo([targetLoc.latitude, targetLoc.longitude], 17, { animate: true, duration: 1.2 });
          const am = activeMarkers.find(m => String(m.id) === 'target_loc' || String(m.id) === String(targetLoc.id));
          if (am) {
            openMarkerPopupWhenReady(am.marker);
          }
        }
      });

      resultsList.appendChild(targetCard);
    }

  }

  results.forEach((r, idx) => {
    const card = document.createElement('div');
    card.className = 'location-card apple-logistics-card';
    card.setAttribute('data-id', r.id);
    card.setAttribute('data-type', branchTypeOf(r));

    const storeName = r.store_name || r.market || 'Metfone Post Office';
    const storeNameKh = r.store_name_kh || clientGetKhmerStoreName(storeName) || r.market_kh || '';
    const poId = r.branch_id || r.store_code || '';
    const distText = r.distance_km != null ? formatDistance(r.distance_km) : '';
    const routeUrl = r.google_maps_url || `https://www.google.com/maps?q=${r.latitude},${r.longitude}`;

    card.innerHTML = `
      <div style="display:flex; align-items:center; gap:12px;">
        <div style="flex:1; min-width:0;">
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:5px; flex-wrap:wrap;">
            ${poId ? `<span style="background:#dc2626; color:#ffffff; font-size:10.5px; font-weight:800; padding:4px 10px; border-radius:6px;">${escHtml(poId)}</span><button onclick="event.stopPropagation(); copyToClipboard('${escHtml(poId)}', this);" title="Copy code ${escHtml(poId)}" style="border:none; background:none; padding:2px; cursor:pointer; color:#94a3b8; display:inline-flex; align-items:center;"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>` : ''}
            ${distText ? `<span style="font-size:10.5px; font-weight:700; color:#ffffff; background:#dc2626; padding:3px 8px; border-radius:6px;">${distText}</span>` : ''}
          </div>
          <div style="font-size:14.5px; font-weight:700; color:#1e293b; line-height:1.3; margin-bottom:4px;">${escHtml(storeName)}${storeNameKh ? ` <span style="font-family:var(--font-khmer); font-weight:500; color:#64748b; font-size:13.5px;">${escHtml(storeNameKh)}</span>` : ''}</div>
          <div style="font-size:12px; color:#64748b; line-height:1.5;">
            <div>${[ ((r.district || '') + (r.district_kh ? ' ' + r.district_kh : '')).trim(), r.province || r.province_kh || '' ].filter(Boolean).map(escHtml).join(' · ')}</div>
            ${poActionsRowHtml(r)}
          </div>
        </div>
        <div style="display:flex; flex-direction:column; align-items:center; gap:8px; flex-shrink:0;">
          <button data-save-btn onclick="event.stopPropagation(); toggleSaveBranch('${r.id}');" title="Save" style="border:1.5px solid ${isBranchSaved(r.id) ? '#dc2626' : '#e2e8f0'}; background:${isBranchSaved(r.id) ? '#dc2626' : '#ffffff'}; color:${isBranchSaved(r.id) ? '#ffffff' : '#cbd5e1'}; width:36px; height:36px; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; transition:all 0.2s;">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="${isBranchSaved(r.id) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg>
          </button>
          <button onclick="event.stopPropagation(); window.open('${routeUrl}', '_blank');" title="View Route" style="border:none; background:#dc2626; color:white; width:36px; height:36px; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(220,38,38,0.3); transition:all 0.2s;">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
          </button>
          ${(r.store_code || r.branch_id) ? `
          <button onclick="event.stopPropagation(); copyToClipboard('${escHtml(r.district || r.district_kh || '')}', this);" title="Copy District" style="border:none; background:#f97316; color:white; width:36px; height:36px; border-radius:10px; cursor:pointer; display:flex; align-items:center; justify-content:center; box-shadow:0 2px 8px rgba(249,115,22,0.3); transition:all 0.2s;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>
          </button>
          ` : ''}
        </div>
      </div>
    `;

    card.addEventListener('click', () => {
      document.querySelectorAll('.location-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      
      // If we are looking at a Market, Commune, District, or Village in normal/market list (not a Post Office), click it to find nearby POs!
      if (!isNearbyList && !r.branch_id) {
        selectLocationAndFindNearbyPOs(r, currentResults);
      } else {
        // If it is already a nearby Post Office or branch, just fly to it on map!
        if (r.latitude && r.longitude) {
          closeMobileDrawerIfOpen();   // phone: reveal the map instead of making the user tap ✕
          map.flyTo([r.latitude, r.longitude], 17, { animate: true, duration: 1.2 });
          const am = activeMarkers.find(m => String(m.id) === String(r.id));
          if (am) {
            openMarkerPopupWhenReady(am.marker);
          }
        }
      }
      expandMobileDrawer('sheet-peeking');
    });

    resultsList.appendChild(card);
  });
  applyTypeFilter();
}

// Render markers on Leaflet map
function renderMapMarkers(results) {
  clearAllMapLayers();
  activeMarkers = [];
  const markersToAdd = [];

  results.forEach(r => {
    if (!r.latitude || !r.longitude) return;

    const marker = L.marker([r.latitude, r.longitude], { icon: redIcon });

    const isPo = !!r.branch_id;
    const emoji = isPo ? '📮 ' : '📍 ';
    const displayTitle = getBilingualTitle(r);
    const displayAddr = getBilingualAddress(r);

    const popupContent = `
      <div class="map-popup-content">
        <div class="popup-header">
          <span class="popup-badge">${isPo ? 'PO: ' : 'LOC: '}${r.branch_id || 'LOC'}</span>
          <span class="popup-coord">${r.latitude.toFixed(4)}°, ${r.longitude.toFixed(4)}°</span>
        </div>
        <h4>${emoji}${escHtml(displayTitle)}</h4>
        <div class="popup-divider"></div>
        <p class="popup-addr">${getPopupAddressHtml(r)}</p>
        ${r.distance_km != null ? `<p style="color: var(--metfone-red); font-weight: 700; margin-top: 4px;">📡 ចំងាយ Distance: ${formatDistance(r.distance_km)}</p>` : ''}
        ${poActionsRowHtml(r)}<a class="popup-gmaps-link" href="${r.google_maps_url || `https://www.google.com/maps?q=${r.latitude},${r.longitude}`}" target="_blank" rel="noopener">Open in Google Maps ↗</a>
      </div>
    `;

    marker.bindPopup(popupContent);

    marker.on('click', () => {
      expandMobileDrawer('sheet-peeking');
      if (!r.branch_id) {
        selectLocationAndFindNearbyPOs(r, currentResults, false);
      } else {
        const card = document.querySelector(`.location-card[data-id="${r.id}"]`);
        if (card) {
          document.querySelectorAll('.location-card').forEach(c => c.classList.remove('selected'));
          card.classList.add('selected');
          card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    });

    markersToAdd.push(marker);
    activeMarkers.push({ id: r.id, marker: marker });
    activeStickerMarkers.push({ marker: marker, r: r });
  });
  refreshStickerLabels();

  if (markersToAdd.length > 0) {
    markerClusterGroup.addLayers(markersToAdd);
  }
  applyTypeFilter();

  fitMapToMarkers(14);
}

// Auto fit map bounds around markers (Never zoom out too far!)
function fitMapToMarkers(customMaxZoom = 15) {
  if (activeMarkers.length === 0) return;
  const group = L.featureGroup(activeMarkers.map(am => am.marker));
  map.fitBounds(group.getBounds().pad(0.2), { maxZoom: customMaxZoom, animate: true, duration: 1.2 });
}

// Present multiple province/location matches for confirmation to ensure 100% accuracy
function presentProvinceSelection(results, query, isOtherProvinceMatches = false) {
  currentResults = results;
  showState('none');
  expandMobileDrawer('sheet-expanded');
  clearAllMapLayers();
  activeMarkers = [];
  activeStickerMarkers = [];

  const mainColor = '#dc2626';
  const darkerColor = '#991b1b';
  const lighterBg = '#fef2f2';
  const lightBorder = '#fecaca';
  const textColor = '#1e293b';

  if (resultsCount) {
    if (isOtherProvinceMatches) {
      resultsCount.innerHTML = `Not found in selected province. Found <span style="color: ${mainColor}; font-weight: 700;">${results.length} Suggestions</span> in other provinces.`;
    } else {
      resultsCount.innerHTML = `Found <span style="color: ${mainColor}; font-weight: 700;">${results.length} Matches</span>. Please choose the correct province.`;
    }
  }

  // Create Beautiful Custom Pin for Candidate Locations
  const candidateIcon = L.divIcon({
    html: `
      <div class="eco-pin eco-pin--candidate" style="filter: drop-shadow(0 6px 12px rgba(${isOtherProvinceMatches ? '59, 130, 246' : '245, 158, 11'}, 0.45));">
        <div class="eco-pin__bubble" style="background: ${mainColor}; border-color: #ffffff;"><span style="transform: rotate(45deg); display: inline-block;">📍</span></div>
      </div>
    `,
    className: 'custom-eco-pin',
    iconSize: [36, 42],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38]
  });

  const boundsCoords = [];

  results.forEach(r => {
    const lat = parseFloat(r.latitude || r.lat);
    const lng = parseFloat(r.longitude || r.lng);
    if (!isNaN(lat) && !isNaN(lng)) {
      boundsCoords.push([lat, lng]);

      const name = r.market || r.village || r.commune || 'Market Candidate';
      const prov = r.province || 'Cambodia';
      const marker = L.marker([lat, lng], { icon: candidateIcon }).addTo(markerClusterGroup);

      marker.bindPopup(`
        <div class="map-popup-content" style="width: 240px; font-family: var(--font-sans); padding: 2px;">
          <h4 style="margin: 4px 0 2px 0; font-size:13px; color:${darkerColor}; font-weight: 700;">📍 ${escHtml(name)}</h4>
          <p style="margin: 0 0 10px 0; font-size:11px; color:${textColor}; font-weight: 500; line-height: 1.3;">${escHtml(prov)}</p>
          <button onclick="triggerSelectLocation('${r.id}')" style="background:${mainColor}; color:#fff; border:none; padding:6px 10px; width:100%; border-radius:4px; font-weight:700; cursor:pointer; font-size:11px; transition: background 0.2s;">
            ${isOtherProvinceMatches ? 'Switch Province & Route' : 'Confirm & Find Nearest POs'} →
          </button>
        </div>
      `);

      activeMarkers.push({ id: r.id, marker: marker });
      activeStickerMarkers.push({ marker: marker, r: r });
    }
  });

  if (boundsCoords.length > 0) {
    if (boundsCoords.length === 1) {
      map.setView(boundsCoords[0], 13);
    } else {
      map.fitBounds(L.latLngBounds(boundsCoords), { maxZoom: 13, padding: [60, 60] });
    }
  }

  // Sidebar List Content
  const container = document.createElement('div');
  container.className = 'province-confirm-container';
  container.style.cssText = 'padding: 16px; display: flex; flex-direction: column; gap: 12px; font-family: var(--font-sans);';

  let listHtml = '';
  results.forEach(r => {
    const name = r.market || r.village || r.commune || 'Market Candidate';
    const nameKh = r.market_kh || r.village_kh || r.commune_kh || '';
    const prov = r.province || 'Cambodia';
    const shortProv = extractProvinceName(prov);

    // Build address rows: village → commune/sangkat → district/khan/krong → province
    const addrRows = [];

    // Village row
    if (r.village || r.village_kh) {
      addrRows.push({
        labelKh: 'ភូមិ', labelEn: 'Village',
        valKh: r.village_kh || '',
        valEn: r.village || ''
      });
    }
    // Commune / Sangkat row
    const isSangkat = !!(r.sangkat || r.sangkat_kh);
    if (r.commune || r.commune_kh || r.sangkat || r.sangkat_kh) {
      addrRows.push({
        labelKh: isSangkat ? 'សង្កាត់' : 'ឃុំ',
        labelEn: isSangkat ? 'Sangkat' : 'Commune',
        valKh: r.commune_kh || r.sangkat_kh || '',
        valEn: r.commune || r.sangkat || ''
      });
    }
    // District / Khan / Krong row
    if (r.district || r.district_kh || r.district_en) {
      const isKhan = !!(r.khan || r.khan_kh);
      const isKrong = !!(r.krong || r.krong_kh);
      addrRows.push({
        labelKh: isKhan ? 'ខណ្ឌ' : isKrong ? 'ក្រុង' : 'ស្រុក',
        labelEn: isKhan ? 'Khan' : isKrong ? 'Krong' : 'District',
        valKh: r.district_kh || '',
        valEn: r.district_en || r.district || ''
      });
    }
    // Province row (always shown)
    addrRows.push({
      labelKh: 'ខេត្ត', labelEn: 'Province',
      valKh: r.province_kh || '',
      valEn: r.province || 'Cambodia',
      isProvince: true
    });

    const addrHtml = addrRows.map((row, i) => {
      if (row.isProvince) {
        const provLabel = [row.valKh, row.valEn].filter(Boolean).join(' · ');
        return `
          <div style="margin-top:${addrRows.length > 1 ? '5px' : '0'}; padding-top:${addrRows.length > 1 ? '5px' : '0'}; ${addrRows.length > 1 ? 'border-top:1px dashed ' + lightBorder + ';' : ''}">
            <span style="display:inline-flex;align-items:center;gap:4px;background:#fef2f2;border:1.5px solid #fecaca;color:#dc2626;font-weight:700;font-size:10.5px;padding:3px 10px;border-radius:20px;letter-spacing:0.01em;">
              📍 ${escHtml(provLabel)}
            </span>
          </div>`;
      }
      return `
        <div style="display:flex;align-items:flex-start;gap:6px;${i > 0 ? 'margin-top:3px;' : ''}">
          <span style="font-size:9px;font-weight:800;color:${darkerColor};background:${lightBorder};padding:1.5px 5px;border-radius:3px;flex-shrink:0;white-space:nowrap;line-height:1.6;">${escHtml(row.labelKh)} · ${escHtml(row.labelEn)}</span>
          <span style="font-size:11.5px;color:var(--forest-900);font-weight:600;line-height:1.4;min-width:0;flex:1;">
            ${row.valKh ? `<span style="font-family:var(--font-khmer);">${escHtml(row.valKh)}</span>` : ''}${row.valKh && row.valEn ? '<span style="color:var(--text-light);margin:0 2px;">·</span>' : ''}${row.valEn ? escHtml(row.valEn) : ''}
          </span>
        </div>`;
    }).join('');

    listHtml += `
      <div class="location-card candidate-card" style="border-left: 4px solid ${mainColor}; background: var(--bg-card); border-radius: var(--radius-md); box-shadow: var(--shadow-sm); padding: 12px; cursor: pointer; transition: all 0.2s ease; margin-bottom: 8px;" onclick="triggerSelectLocation('${r.id}')">
        <div style="display: flex; gap: 12px; align-items: flex-start;">
          <div style="flex-grow: 1; display: flex; flex-direction: column; gap: 4px; min-width: 0; overflow: hidden;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; width: 100%;">
              <div style="min-width:0; flex:1;">
                <div style="color: ${textColor}; font-weight: 700; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${highlightMatch(name, query)}</div>
                ${nameKh ? `<div style="font-family:var(--font-khmer); font-size:12px; color:var(--text-muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin-top:1px;">${highlightMatch(nameKh, query)}</div>` : ''}
              </div>
              ${shortProv ? `
                <span style="background-color: #dc2626; color: #ffffff; font-size: 12.5px; font-weight: 800; padding: 6px 14px; border-radius: 8px; white-space: nowrap; text-transform: uppercase; flex-shrink: 0; margin-top:2px; box-shadow: 0 2px 6px rgba(220,38,38,0.25);">
                  ${escHtml(shortProv)}
                </span>
              ` : ''}
            </div>
            <div style="margin-top:3px; background:${lighterBg}; border-radius:7px; padding:7px 9px; border:1px solid ${lightBorder};">
              ${addrHtml}
            </div>
            <div style="margin-top: 8px; display: flex; justify-content: flex-end;">
              <button onclick="event.stopPropagation(); selectLocationAndFindNearbyPOs(currentResults.find(r => String(r.id) === '${r.id}'), currentResults);" style="background: linear-gradient(135deg,#dc2626,#b91c1c); color: #fff; border: none; padding: 10px 24px; font-size: 14px; font-weight: 700; border-radius: 10px; cursor: pointer; transition: all 0.2s; display: flex; align-items: center; gap: 6px; box-shadow: 0 3px 10px rgba(220,38,38,0.3);">
                Select &amp; Route →
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  });

  const selectedProvinceName = provinceSelect && provinceSelect.value ? provinceSelect.value : 'selected province';
  const bannerHtml = isOtherProvinceMatches ? `
    <div style="background-color: ${lighterBg}; border: 1px solid ${lightBorder}; border-radius: var(--radius-lg); padding: var(--space-4); display: flex; align-items: flex-start; gap: var(--space-3); margin-bottom: 4px; box-shadow: var(--shadow-sm);">
      <span style="font-size: 1.5rem; line-height: 1;">🗺️</span>
      <div>
        <h3 style="font-size: var(--text-sm); font-weight: 700; color: ${darkerColor}; margin: 0 0 4px 0;">Not Found in ${escHtml(selectedProvinceName)}</h3>
        <p style="font-size: var(--text-xs); color: ${textColor}; margin: 0; line-height: 1.5;">
          We couldn't find matching locations in your selected province. Did you mean these locations in other provinces? Clicking one will automatically switch your province select:
        </p>
      </div>
    </div>
  ` : '';

  container.innerHTML = `
    ${bannerHtml}
    
    <div class="candidate-cards-list" style="display: flex; flex-direction: column;">
      ${listHtml}
    </div>
  `;

  resultsList.appendChild(container);
  refreshStickerLabels();
}

// App State manager helper
function showState(state) {
  stateLoading.style.display = state === 'loading' ? 'flex' : 'none';
  stateWelcome.style.display = state === 'welcome' ? 'flex' : 'none';
  stateEmpty.style.display   = state === 'empty'   ? 'flex' : 'none';
  
  if (state !== 'none') {
    resultsList.innerHTML = '';
  }

  if (state !== 'none') typeBrowseActive = false;   // leaving a filter-driven list
  if (state === 'welcome') {
    updateShareUrl({});
    renderWelcomeHintChips();
  }
}

// Escape HTML helper
function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getBilingualTitle(item) {
  if (!item) return '';
  const en = item.store_name || item.market || item.village || item.commune || 'Post Office';
  const kh = item.store_name_kh || (item.store_name ? clientGetKhmerStoreName(item.store_name) : '') || item.market_kh || item.village_kh || item.commune_kh || '';
  if (kh && kh.toLowerCase() !== en.toLowerCase()) {
    return `${kh} (${en})`;
  }
  return en;
}

function getBilingualAddress(item) {
  const provKh = item.province_kh || '';
  const provEn = item.province || '';
  const distKh = item.district_kh || '';
  const distEn = item.district_en || item.district || '';

  const provBilingual = (provKh && provEn && provKh !== provEn) ? `${provKh} ${provEn}` : (provKh || provEn);
  const distBilingual = (distKh && distEn && distKh !== distEn) ? `${distKh} ${distEn}` : (distKh || distEn);

  const parts = [];
  if (provBilingual) parts.push(provBilingual);
  if (distBilingual) parts.push(distBilingual);

  return parts.filter(Boolean).join(', ');
}

function getPopupAddressHtml(item) {
  if (!item) return '';
  const displayAddr = getBilingualAddress(item);
  const districtVal = item.district_en || item.district || item.district_kh || '';
  
  let btnHtml = '';
  if (districtVal) {
    const escapedVal = escHtml(districtVal).replace(/'/g, "\\'");
    btnHtml = `
      <button onclick="event.stopPropagation(); copyToClipboard('${escapedVal}', this);" 
              title="Copy District" 
              style="margin-left: 2px; border: none; background: transparent; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; vertical-align: middle; padding: 8px; border-radius: 50%; color: #f97316; transition: all 0.2s;"
              onmouseover="this.style.transform='scale=1.15)'; this.style.backgroundColor='rgba(249,115,22,0.1)';" 
              onmouseout="this.style.transform='scale(1)'; this.style.backgroundColor='transparent';">
        <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
          <rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect>
        </svg>
      </button>
    `;
  }
  
  return `<span style="display: inline-flex; align-items: center; gap: 2px;">${escHtml(displayAddr)}${btnHtml}</span>`;
}

// Khmer spelling unicode normalization helper
function normalizeKhmer(str) {
  if (!str) return '';
  let normalized = str.normalize('NFC').trim();
  normalized = normalized.replace(/\u17C1\u17B8/g, '\u17BE');  // decomposed OE (េី -> ើ)
  normalized = normalized.replace(/\u17C1\u17B6/g, '\u17C4');  // decomposed OO (េា -> ោ)
  normalized = normalized.replace(/\u200B/g, '');               // zero-width space
  // Strip trailing orphan Coeng (្ U+17D2) — OSM truncates ឧដុង្គ -> ឧដុង្
  normalized = normalized.replace(/\u17D2$/, '');
  // Normalize Khmer numerals to Arabic numerals (០-៩ -> 0-9)
  normalized = normalized.replace(/[០-៩]/g, d => String.fromCharCode(d.charCodeAt(0) - 0x17E0 + 48));
  return normalized;
}

/** Preprocess search query: strip label prefixes, fix common spellings, handle Khmer truncation */
function cleanSearchQuery(q) {
  if (!q) return '';
  let cleaned = q.normalize('NFC').trim();
  // 1. Strip labels like "Location:", "Khmer:", "Name:", "Branch:"
  cleaned = cleaned.replace(/(Location|Khmer|Name|Branch|Place|Addr|Address)\s*:\s*/gi, ' ');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  // 2. Strip trailing orphan Coeng (U+17D2) mid-string too (OSM truncation)
  cleaned = cleaned.replace(/\u17D2(\s|$)/g, '$1').trim();
  // 3. Normalize common English misspellings of Cambodian place names
  cleaned = cleaned.replace(/\b(odong)(?!k)\b/gi, 'Odongk');   // Odong -> Odongk
  cleaned = cleaned.replace(/\b(udong)\b/gi, 'Oudong');          // Udong -> Oudong
  // 4. Normalize Phsar variations
  cleaned = cleaned.replace(/\b(pshar|psar|phsa(?!r)|psha(?!r)|(?<!ph)psa(?!r))\b/gi, 'Phsar');
  return cleaned;
}

function stripAdministrativePrefixes(str) {
  if (!str) return '';
  let s = str.normalize("NFC").toLowerCase().trim();
  // Strip Khmer prefixes
  s = s.replace(/^(ភូមិ|ឃុំ|សង្កាត់|ស្រុក|ខណ្ឌ|ខេត្ត|ក្រុង|រាជធានី|ផ្សារ)/g, '').trim();
  // Strip English prefixes or suffixes
  s = s.replace(/\b(khan|srok|krong|sangkat|commune|village|phsar|psar|market|district|province|capital)\b/gi, '').trim();
  return s;
}

// Extract simplified province name
function extractProvinceName(provStr) {
  if (!provStr) return '';
  const parts = provStr.split(',');
  const lastPart = parts[parts.length - 1].trim();
  return lastPart.replace(/\s*Province/gi, '').trim();
}

// Highlight matched search query term in strings
function highlightMatch(text, query) {
  if (!text) return '';
  if (!query) return escHtml(text);

  const normText = normalizeKhmer(text).toLowerCase();
  const normQuery = normalizeKhmer(query).toLowerCase();

  const idx = normText.indexOf(normQuery);
  if (idx === -1) return escHtml(text);

  const isAscii = /^[\x00-\x7F]*$/.test(query);
  if (isAscii) {
    const escText = escHtml(text);
    const regex = new RegExp(`(${query.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')})`, 'gi');
    return escText.replace(regex, '<strong>$1</strong>');
  }

  const normalizedText = normalizeKhmer(text);
  const normalizedQuery = normalizeKhmer(query);
  
  const escText = escHtml(normalizedText);
  const regex = new RegExp(`(${normalizedQuery.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&')})`, 'gi');
  return escText.replace(regex, '<strong>$1</strong>');
}

// Global selector wrapper for Leaflet map popup select button clicks
window.triggerSelectLocation = function(id) {
  const matched = (currentResults || []).find(r => String(r.id) === String(id));
  if (matched) {
    if (provinceSelect) {
      const currentVal = provinceSelect.value;
      const matchedProv = matched.province || '';
      const matchedProvVal = findMatchingProvinceValue(matchedProv);
      if (matchedProvVal && matchedProvVal !== currentVal) {
        console.log(`🔄 Automatically switching province from "${currentVal}" to "${matchedProvVal}"`);
        provinceSelect.value = matchedProvVal;
        showProvinceSwitchToast(matchedProvVal);
      }
    }
    selectLocationAndFindNearbyPOs(matched, currentResults);
    expandMobileDrawer('sheet-peeking');
  }
};

function findMatchingProvinceValue(provName) {
  if (!provName || !provinceSelect) return '';
  const normTarget = normalizeKhmer(provName).toLowerCase();
  for (const option of provinceSelect.options) {
    if (!option.value) continue;
    const normOptValue = normalizeKhmer(option.value).toLowerCase();
    const normOptText = normalizeKhmer(option.textContent).toLowerCase();
    if (normTarget.includes(normOptValue) || normOptValue.includes(normTarget) ||
        normTarget.includes(normOptText) || normOptText.includes(normTarget)) {
      return option.value;
    }
  }
  return '';
}

function showProvinceSwitchToast(provinceName) {
  const toast = document.createElement('div');
  toast.style.cssText = `
    position: fixed;
    top: 24px;
    left: 50%;
    transform: translateX(-50%);
    background-color: #1e3a8a;
    color: #ffffff;
    font-family: var(--font-sans);
    font-size: 13.5px;
    font-weight: 700;
    padding: 10px 24px;
    border-radius: 50px;
    box-shadow: 0 10px 25px rgba(30, 58, 138, 0.35);
    z-index: 9999;
    opacity: 0;
    transition: opacity 0.3s ease, top 0.3s ease;
  `;
  toast.innerHTML = `🔄 Automatically Switched to <b>${provinceName}</b> Province`;
  document.body.appendChild(toast);
  
  setTimeout(() => {
    toast.style.opacity = '1';
    toast.style.top = '32px';
  }, 50);
  
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.top = '24px';
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 3500);
}

window.triggerCorrectMarketCoords = async function(id, name, province) {
  const confirmSearch = await customConfirm(`Do you want to search Google Maps for "${name}" in "${province || 'Cambodia'}" and update its coordinates in the database?`, "Confirm Coordinates Correction");
  if (!confirmSearch) return;

  showState('loading');
  try {
    const geoRes = await fetch(`${API}/api/google-geocode?q=${encodeURIComponent(name)}` + (province ? `&province=${encodeURIComponent(province)}` : ''));
    if (!geoRes.ok) throw new Error('Location not found on Google Maps');
    const coords = await geoRes.json();

    const confirmUpdate = await customConfirm(`Google Maps found "${coords.name || name}" at:\nLatitude: ${coords.lat}\nLongitude: ${coords.lng}\n\nDo you want to save this to the database?`, "Save New Coordinates");
    if (!confirmUpdate) {
      showState('none');
      return;
    }

    const updateRes = await adminFetch(`${API}/api/update-market-coords`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        id: id,
        latitude: coords.lat,
        longitude: coords.lng
      })
    });

    if (!updateRes.ok) {
      const errData = await updateRes.json();
      throw new Error(errData.error || 'Failed to update coordinates');
    }

    // Refresh client search index with the updated data
    await loadClientData();

    await customAlert(`Success! Updated database coordinates for "${name}".`, "Coordinates Updated");
    
    // Auto-refresh the current search
    if (searchInput.value.trim()) {
      runSmartFind();
    } else {
      showState('welcome');
    }
  } catch (err) {
    await customAlert(`Error: ${err.message}`, "Correction Failed");
    showState('none');
  }
};


function clearAllMapLayers() {
  activeStickerMarkers = [];
  if (markerClusterGroup) markerClusterGroup.clearLayers();
  if (vectorLayerGroup) vectorLayerGroup.clearLayers();
}

// Sticker labels refresh & controls setup
function refreshStickerLabels() {
  activeStickerMarkers.forEach(item => {
    const { marker, r } = item;
    
    // Clear old tooltip
    marker.unbindTooltip();
    
    if (showLabelsToggle) {
      const districtPart = r.district_kh || r.district || '';
      const marketPart = r.market_kh || r.market || r.store_name || '';
      const nameLabel = [districtPart, marketPart].filter(Boolean).join(' - ');
      
      let finalLabel = '';
      if (labelContentMode === 'id') {
        finalLabel = r.branch_id || nameLabel || 'Target';
      } else if (labelContentMode === 'name') {
        finalLabel = nameLabel;
      } else {
        // 'both'
        if (r.branch_id) {
          finalLabel = nameLabel ? `${r.branch_id} - ${nameLabel}` : r.branch_id;
        } else {
          finalLabel = nameLabel;
        }
      }
      
      if (finalLabel) {
        marker.bindTooltip(`📍 ${finalLabel}`, {
          permanent: true,
          direction: 'top',
          className: `map-sticker-tooltip size-${labelSize}`,
          interactive: false,
          offset: [0, -42]
        });
      }
    }
  });
}

function findBestLocalResult(results, query) {
  if (results.length === 0) return null;
  const normQ = normalizeKhmer(query).toLowerCase();
  let best = null;
  let bestScore = -1;
  for (const r of results) {
    const rName = normalizeKhmer(r.market || '').toLowerCase();
    const rNameKh = normalizeKhmer(r.market_kh || '').toLowerCase();
    let score = 0;
    if (rName === normQ || rNameKh === normQ) {
      score = 100;
    } else if (rName.startsWith(normQ) || rNameKh.startsWith(normQ)) {
      score = 50;
    } else if (rName.includes(normQ) || rNameKh.includes(normQ)) {
      score = 20;
    }
    const nameLen = rName.length;
    if (score > 0) {
      score -= (nameLen - normQ.length) * 0.1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best || results[0];
}

function setupLabelsControl() {
  // Compact by default: only the on/off switch shows; tap the header to reveal Size / Content options
  const labelsPanel = document.querySelector('.map-labels-control');
  const labelsHeader = labelsPanel && labelsPanel.querySelector('.control-header');
  if (labelsHeader) labelsHeader.addEventListener('click', () => labelsPanel.classList.toggle('expanded'));

  const toggleBtn = document.getElementById('toggleLabelsBtn');
  if (toggleBtn) {
    toggleBtn.addEventListener('change', () => {
      showLabelsToggle = toggleBtn.checked;
      refreshStickerLabels();
    });
  }
  
  const sizeBtns = document.querySelectorAll('.map-labels-control .size-btn');
  sizeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      sizeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      labelSize = btn.getAttribute('data-size');
      refreshStickerLabels();
    });
  });

  const modeBtns = document.querySelectorAll('.map-labels-control .mode-btn');
  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      modeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      labelContentMode = btn.getAttribute('data-mode');
      refreshStickerLabels();
    });
  });
}

// Show a single geocoded target on the map first (clean Google Maps style)
function showSingleTargetOnMap(selectedLoc, allMatchedLocs) {
  currentResults = allMatchedLocs || [selectedLoc];
  showState('none');
  clearAllMapLayers();
  activeMarkers = [];

  const targetTitle = selectedLoc.market || selectedLoc.village || selectedLoc.commune || 'Target Location';
  
  // Plot target marker
  const targetMarker = L.marker([selectedLoc.latitude, selectedLoc.longitude], { icon: selectedMarketIcon }).addTo(markerClusterGroup);
  targetMarker.bindPopup(`
    <div class="map-popup-content" style="width: 240px;">
      <div class="popup-header" style="background-color: #173020; margin-bottom: 6px;">
        <span class="popup-badge" style="background-color: #173020; color: #fff;">TARGET LOCATION</span>
        <span class="popup-coord">${selectedLoc.latitude.toFixed(4)}°, ${selectedLoc.longitude.toFixed(4)}°</span>
      </div>
      <h4 style="margin: 4px 0; font-size:13px; color:#1e293b;">📍 ${escHtml(targetTitle)}</h4>
      <p class="popup-addr" style="margin: 2px 0 8px 0; font-size: 11px; color: #64748b;">${getPopupAddressHtml(selectedLoc)}</p>
      
      <button class="popup-find-nearby-btn" onclick="event.stopPropagation(); triggerSelectLocation('${selectedLoc.id}')" style="background-color: var(--metfone-red, #d32f2f); color: white; border: none; padding: 8px 12px; border-radius: 4px; font-size: 11px; cursor: pointer; margin-top: 6px; width: 100%; font-weight: bold; text-align: center;">🔍 Find Nearby POs</button>
      <a class="popup-gmaps-link" href="${selectedLoc.google_maps_url || `https://www.google.com/maps?q=${selectedLoc.latitude},${selectedLoc.longitude}`}" target="_blank" rel="noopener" style="margin-top: 8px; display: block; font-size:11px; text-align:right;">Open in Google Maps ↗</a>
    </div>
  `);
  
  activeMarkers.push({ id: selectedLoc.id, marker: targetMarker });
  activeStickerMarkers.push({ marker: targetMarker, r: selectedLoc });
  refreshStickerLabels();

  // Zoom in very close directly to the target location at zoom level 17!
  map.setView([selectedLoc.latitude, selectedLoc.longitude], 17, { animate: true, duration: 1.2 });
  
  // Render results in the sidebar list (shows only this target with a big "Find Nearby POs" button)
  renderSingleTargetList(selectedLoc, currentResults);

  // Auto-open target popup
  setTimeout(() => {
    targetMarker.openPopup();
  }, 500);
}

// Render a single target location in the sidebar list (before finding nearby POs)
function renderSingleTargetList(selectedLoc, allMatchedLocs) {
  resultsList.innerHTML = '';
  const targetTitle = selectedLoc.market || selectedLoc.village || selectedLoc.commune || 'Target Location';

  // If there are multiple matches, skip the switch bar (keep it simple)

  const card = document.createElement('div');
  card.className = 'location-card selected';
  card.setAttribute('data-id', selectedLoc.id);
  card.style.borderLeft = '4px solid var(--metfone-red, #d32f2f)';

  const title = selectedLoc.market || selectedLoc.village || selectedLoc.commune || 'Target Location';
  const titleKh = selectedLoc.market_kh || selectedLoc.village_kh || selectedLoc.commune_kh || '';
  const q = normalizeKhmer(searchInput.value);

  card.innerHTML = `
    <div class="card-grid">
      <div class="card-index" style="background-color: var(--metfone-red, #d32f2f); color: white; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;">
        <span class="index-num">🎯</span>
        <span class="type-badge" style="background-color: #1e3a8a; color: white;">TARGET</span>
      </div>
      <div class="card-content">
        <div class="card-top">
          <span class="card-title" style="font-weight: 700;">${highlightMatch(title, q)}</span>
          ${selectedLoc.branch_id ? `<span class="card-branch-tag">ID: ${highlightMatch(selectedLoc.branch_id, q)}</span>` : ''}
        </div>
        ${titleKh ? `<div class="card-title-kh">${highlightMatch(titleKh, q)}</div>` : ''}
        <div class="card-address">
          <span class="label-mono">📍</span> ${highlightMatch([selectedLoc.village, selectedLoc.commune, selectedLoc.district, selectedLoc.province].filter(Boolean).join(', '), q)}
        </div>
        ${selectedLoc.village_kh || selectedLoc.district_kh ? `
        <div class="card-address-kh">
          ${highlightMatch([selectedLoc.village_kh, selectedLoc.commune_kh, selectedLoc.district_kh, selectedLoc.province_kh].filter(Boolean).join(', '), q)}
        </div>` : ''}
        <a class="card-gmaps-link" href="${selectedLoc.google_maps_url || `https://www.google.com/maps?q=${selectedLoc.latitude},${selectedLoc.longitude}`}" target="_blank" rel="noopener" onclick="event.stopPropagation();">Open in Google Maps ↗</a>
        
        <button class="card-nearby-action-btn" onclick="event.stopPropagation(); selectLocationAndFindNearbyPOs(currentResults.find(r => String(r.id) === '${selectedLoc.id}'), currentResults)" style="background: var(--metfone-red, #d32f2f); color: white; border: none; padding: 10px 16px; border-radius: 6px; font-size: 12px; font-weight: bold; width: 100%; margin-top: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 6px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
          <span>🔍</span> Find Nearby Post Offices
        </button>
      </div>
    </div>
  `;

  // Clicking the card itself also triggers finding nearby POs!
  card.addEventListener('click', () => {
    selectLocationAndFindNearbyPOs(selectedLoc, allMatchedLocs);
  });

  resultsList.appendChild(card);
  
  if (resultsCount) {
    resultsCount.innerHTML = `Found Location: <span>${escHtml(targetTitle)}</span>. Click "Find Nearby Post Offices" to see routing.`;
  }
}

// Global selector wrapper for alternative matches in single target view
window.triggerShowSingleLocation = function(id) {
  const matched = (currentResults || []).find(r => String(r.id) === String(id));
  if (matched) {
    showSingleTargetOnMap(matched, currentResults);
  }
};


// Custom non-blocking modal replacement for window.alert and window.confirm
function showCustomModal({ title, message, icon = '🔔', showCancel = false }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('customModal');
    const titleEl = document.getElementById('customModalTitle');
    const msgEl = document.getElementById('customModalMessage');
    const iconEl = document.getElementById('customModalIcon');
    const okBtn = document.getElementById('customModalOkBtn');
    const cancelBtn = document.getElementById('customModalCancelBtn');

    if (!modal) {
      // Fallback in case element is missing
      if (showCancel) {
        resolve(confirm(message));
      } else {
        alert(message);
        resolve(true);
      }
      return;
    }

    titleEl.textContent = title;
    msgEl.textContent = message;
    iconEl.textContent = icon;
    
    if (showCancel) {
      cancelBtn.style.display = 'block';
    } else {
      cancelBtn.style.display = 'none';
    }

    modal.style.display = 'flex';

    const handleOk = () => {
      cleanup();
      resolve(true);
    };

    const handleCancel = () => {
      cleanup();
      resolve(false);
    };

    const cleanup = () => {
      modal.style.display = 'none';
      okBtn.removeEventListener('click', handleOk);
      cancelBtn.removeEventListener('click', handleCancel);
    };

    okBtn.addEventListener('click', handleOk);
    cancelBtn.addEventListener('click', handleCancel);
  });
}

function customAlert(message, title = 'Notification') {
  return showCustomModal({ title, message, icon: '🔔', showCancel: false });
}

function customConfirm(message, title = 'Please Confirm') {
  return showCustomModal({ title, message, icon: '❓', showCancel: true });
}

// Mobile Sliding Bottom Drawer Control
function setupMobileDrawer() {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar) return;

  // Set default state on mobile: start collapsed (full map)
  if (window.innerWidth <= 768) {
    sidebar.classList.add('sheet-collapsed');
    adjustMobileLayout(false); // Move search bar to sidebar top on load!
  }

  // ── Tap grab handle zone on sidebar-content → cycle through states ─────────
  const sidebarContent = sidebar.querySelector('.sidebar-content');
  if (!sidebarContent) return;

  sidebarContent.addEventListener('click', (e) => {
    if (window.innerWidth > 768) return;

    // Detect if click happened in the top grab handle zone (top 60px of sidebar-content bottom sheet)
    const rect = sidebarContent.getBoundingClientRect();
    const clickY = e.clientY - rect.top;
    
    if (clickY >= 0 && clickY <= 60) {
      e.stopPropagation();
      if (sidebar.classList.contains('sheet-collapsed')) {
        sidebar.classList.remove('sheet-collapsed');
        sidebar.classList.add('sheet-peeking');
      } else if (sidebar.classList.contains('sheet-peeking')) {
        sidebar.classList.remove('sheet-peeking');
        sidebar.classList.add('sheet-expanded');
      } else {
        sidebar.classList.remove('sheet-expanded');
        sidebar.classList.add('sheet-collapsed');
      }
    }
  });

  // ── Swipe-up / swipe-down gesture on the sheet handle ─────────────────────
  // Matches Google Maps swipe-to-expand / swipe-to-collapse behavior.
  let touchStartY = null;

  sidebarContent.addEventListener('touchstart', (e) => {
    const rect = sidebarContent.getBoundingClientRect();
    const touchY = e.touches[0].clientY - rect.top;
    // Only start a drag if user started in the handle zone (top 60px)
    if (touchY >= 0 && touchY <= 60) {
      touchStartY = e.touches[0].clientY;
    } else {
      touchStartY = null;
    }
  }, { passive: true });

  sidebarContent.addEventListener('touchend', (e) => {
    if (touchStartY === null) return;
    const deltaY = e.changedTouches[0].clientY - touchStartY;
    touchStartY = null;

    // Require at least 30px swipe to trigger
    if (Math.abs(deltaY) < 30) return;

    if (deltaY < 0) {
      // Swipe UP → expand
      if (sidebar.classList.contains('sheet-collapsed')) {
        sidebar.classList.remove('sheet-collapsed');
        sidebar.classList.add('sheet-peeking');
      } else if (sidebar.classList.contains('sheet-peeking')) {
        sidebar.classList.remove('sheet-peeking');
        sidebar.classList.add('sheet-expanded');
      }
    } else {
      // Swipe DOWN → collapse
      if (sidebar.classList.contains('sheet-expanded')) {
        sidebar.classList.remove('sheet-expanded');
        sidebar.classList.add('sheet-peeking');
      } else if (sidebar.classList.contains('sheet-peeking')) {
        sidebar.classList.remove('sheet-peeking');
        sidebar.classList.add('sheet-collapsed');
      }
    }
  }, { passive: true });
}

// Helper to move search bar, results, and tabs between map view and slide-out drawer on mobile
function adjustMobileLayout(isOpen) {
  if (window.innerWidth > 768) return;

  const sidebar = document.querySelector('.sidebar');
  const sidebarContent = document.querySelector('.sidebar-content');
  const drawerContent = document.querySelector('#mobileHamburgerDrawer .drawer-content');
  const drawerMenuList = document.querySelector('#mobileHamburgerDrawer .drawer-menu-list');
  const navRail = document.querySelector('.nav-rail');
  const gridSection = document.querySelector('.grid-section');
  const resultsPanel = document.querySelector('.results-panel');

  if (!sidebar || !sidebarContent || !drawerContent || !gridSection || !resultsPanel || !navRail) return;

  if (isOpen) {
    // 1. Move search bar (.grid-section) and results panel (.results-panel) into the drawer
    const drawerHeader = drawerContent.querySelector('.drawer-header');
    if (drawerHeader) {
      drawerContent.insertBefore(gridSection, drawerHeader.nextSibling);
      drawerContent.insertBefore(resultsPanel, gridSection.nextSibling);
    }

    // 2. Move navigation rail (.nav-rail) to the bottom of the drawer content
    drawerContent.appendChild(navRail);

    // 3. Hide the original menu list and footer inside the drawer to focus on search/results
    if (drawerMenuList) drawerMenuList.style.display = 'none';
    const drawerFooter = drawerContent.querySelector('.drawer-footer');
    if (drawerFooter) drawerFooter.style.display = 'none';

    // 4. Temporarily hide the main sidebar on the map to prevent overlapping
    sidebar.style.display = 'none';
  } else {
    // 1. Move everything back to the sidebar/sidebar-content
    // Place gridSection directly inside sidebar (before sidebarContent) so it escapes the translate transform on mobile!
    sidebar.insertBefore(gridSection, sidebarContent);
    sidebarContent.insertBefore(resultsPanel, sidebarContent.firstChild);
    sidebar.insertBefore(navRail, gridSection);

    // 2. Restore drawer menu list and footer display
    if (drawerMenuList) drawerMenuList.style.display = 'flex';
    const drawerFooter = drawerContent.querySelector('.drawer-footer');
    if (drawerFooter) drawerFooter.style.display = 'block';

    // 3. Show the main sidebar again
    sidebar.style.display = 'flex';
  }
}

// Keep the DOM arrangement in step with the window size. On phones the search box is moved out of the sidebar
// (and into the drawer); if the window is later widened, or the page was opened narrow, that left the sidebar
// laid out in two cramped columns. This restores the desktop arrangement (and vice-versa) whenever the size changes.
function syncLayoutWithViewport() {
  const sidebar = document.querySelector('.sidebar');
  const sidebarContent = document.querySelector('.sidebar-content');
  const gridSection = document.querySelector('.grid-section');
  const resultsPanel = document.querySelector('.results-panel');
  const navRail = document.querySelector('.nav-rail');
  const drawer = document.getElementById('mobileHamburgerDrawer');
  if (!sidebar || !sidebarContent || !gridSection || !resultsPanel || !navRail) return;

  const isMobile = window.innerWidth <= 768;
  const desktopArranged = gridSection.parentElement === sidebarContent && navRail.parentElement === sidebar;

  if (!isMobile && !desktopArranged) {
    if (drawer) { drawer.classList.remove('open'); drawer.style.display = 'none'; }
    const drawerContent = drawer && drawer.querySelector('.drawer-content');
    const menu = drawerContent && drawerContent.querySelector('.drawer-menu-list');
    const footer = drawerContent && drawerContent.querySelector('.drawer-footer');
    if (menu) menu.style.display = 'flex';
    if (footer) footer.style.display = 'block';
    sidebar.style.display = '';
    sidebar.insertBefore(navRail, sidebarContent);
    sidebarContent.insertBefore(gridSection, sidebarContent.firstChild);
    sidebarContent.insertBefore(resultsPanel, gridSection.nextSibling);
  } else if (isMobile && desktopArranged) {
    if (!/sheet-(collapsed|peeking|expanded)/.test(sidebar.className)) sidebar.classList.add('sheet-collapsed');
    adjustMobileLayout(false);
  }
  if (map) map.invalidateSize({ animate: false });
}

// Mobile Hamburger Menu Control
function setupHamburgerMenu() {
  const hamburgerMenuBtn = document.getElementById('hamburgerMenuBtn');
  const mobileHamburgerDrawer = document.getElementById('mobileHamburgerDrawer');
  const drawerCloseBtn = document.getElementById('drawerCloseBtn');
  const drawerOverlay = document.getElementById('drawerOverlay');

  const openDrawer = () => {
    if (mobileHamburgerDrawer && !mobileHamburgerDrawer.classList.contains('open')) {
      adjustMobileLayout(true);
      mobileHamburgerDrawer.style.display = 'block';
      setTimeout(() => {
        mobileHamburgerDrawer.classList.add('open');
        const input = document.getElementById('searchInput');
        if (input) {
          input.focus();
          const val = input.value;
          input.value = '';
          input.value = val;
        }
      }, 10);
    }
  };

  const closeDrawer = () => {
    if (mobileHamburgerDrawer && mobileHamburgerDrawer.classList.contains('open')) {
      mobileHamburgerDrawer.classList.remove('open');
      setTimeout(() => {
        mobileHamburgerDrawer.style.display = 'none';
        adjustMobileLayout(false);
      }, 300);
    }
  };

  window.openMobileDrawer = openDrawer;
  window.closeMobileDrawer = closeDrawer;

  if (hamburgerMenuBtn) {
    const handleToggle = (e) => {
      e.stopPropagation();
      e.preventDefault();
      openDrawer();
    };
    hamburgerMenuBtn.addEventListener('click', handleToggle);
    hamburgerMenuBtn.addEventListener('touchstart', handleToggle, { passive: false });
  }

  if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeDrawer);
  if (drawerOverlay) drawerOverlay.addEventListener('click', closeDrawer);

  // Setup tab selections from hamburger drawer
  const tabs = ['Search', 'Saved', 'Recents', 'P2p', 'GetApp'];
  tabs.forEach(tab => {
    const item = document.getElementById(`drawerItem${tab}`);
    if (item) {
      item.addEventListener('click', () => {
        const tabId = tab.charAt(0).toLowerCase() + tab.slice(1);
        
        // Highlight active item in drawer
        document.querySelectorAll('.drawer-menu-item').forEach(el => el.classList.remove('active'));
        item.classList.add('active');
        
        switchTab(tabId);
        closeDrawer();
      });
    }
  });

}

// Populates the "Browse by Province" dropdown inside the hamburger drawer
function renderMobileQuickChips() {
  const list = document.getElementById('drawerProvinceList');
  const toggle = document.getElementById('drawerProvinceToggle');
  const chevron = document.getElementById('drawerProvinceChevron');
  if (!list || !toggle) return;

  const provinces = [
    { name: 'Phnom Penh', kh: 'ភ្នំពេញ' },
    { name: 'Kandal', kh: 'កណ្តាល' },
    { name: 'Battambang', kh: 'បាត់ដំបង' },
    { name: 'Siem Reap', kh: 'សៀមរាប' },
    { name: 'Kampong Cham', kh: 'កំពង់ចាម' },
    { name: 'Preah Sihanouk', kh: 'ព្រះសីហនុ' },
    { name: 'Kampot', kh: 'កំពត' },
    { name: 'Takeo', kh: 'តាកែវ' },
    { name: 'Prey Veng', kh: 'ព្រៃវែង' }
  ];

  list.innerHTML = '';
  provinces.forEach(p => {
    const item = document.createElement('button');
    item.className = 'drawer-province-item';
    item.style.cssText = 'display:flex; align-items:center; gap:10px; padding:10px 20px 10px 44px; border:none; background:transparent; width:100%; text-align:left; font-size:13px; font-weight:500; color:#475569; cursor:pointer; transition:background 0.2s;';
    item.innerHTML = `<span style="color:var(--metfone-red);">📍</span> <span>${p.name} (${p.kh})</span>`;
    item.addEventListener('click', (e) => {
      e.stopPropagation();
      if (provinceSelect) {
        provinceSelect.value = p.name;
        provinceSelect.dispatchEvent(new Event('change'));
      }
      searchInput.value = '';
      clearBtn.style.display = 'none';
      closeAutocomplete();

      // Close the drawer and expand results sheet
      const drawer = document.getElementById('mobileHamburgerDrawer');
      if (drawer) drawer.style.display = 'none';
      expandMobileDrawer('sheet-expanded');
    });
    list.appendChild(item);
  });

  // Toggle dropdown open/close
  if (toggle && !toggle.dataset.bound) {
    toggle.dataset.bound = 'true';
    toggle.addEventListener('click', () => {
      const isOpen = list.style.display === 'flex';
      list.style.display = isOpen ? 'none' : 'flex';
      if (chevron) chevron.style.transform = isOpen ? 'rotate(0deg)' : 'rotate(180deg)';
    });
  }
}

function expandMobileDrawer(state = 'sheet-peeking') {
  if (window.innerWidth > 768) return;
  const sidebar = document.querySelector('.sidebar');
  if (sidebar) {
    sidebar.classList.remove('sheet-collapsed', 'sheet-peeking', 'sheet-expanded');
    sidebar.classList.add(state);
  }
}

// ─── GOOGLE MAPS STYLE LOCAL SAVED & RECENTS MODULE ───

// Saved locations LocalStorage manager
function getSavedBranches() {
  try {
    return JSON.parse(localStorage.getItem('metfone_saved_branches')) || [];
  } catch (e) {
    return [];
  }
}

function saveBranch(branchId) {
  let saved = getSavedBranches();
  if (!saved.map(String).includes(String(branchId))) {
    saved.push(branchId);
    localStorage.setItem('metfone_saved_branches', JSON.stringify(saved));
  }
}

function unsaveBranch(branchId) {
  let saved = getSavedBranches();
  saved = saved.filter(id => String(id) !== String(branchId));
  localStorage.setItem('metfone_saved_branches', JSON.stringify(saved));
}

function isBranchSaved(branchId) {
  return getSavedBranches().map(String).includes(String(branchId));
}

// Recent Searches LocalStorage manager
function getRecentSearches() {
  try {
    return JSON.parse(localStorage.getItem('metfone_recent_searches')) || [];
  } catch (e) {
    return [];
  }
}

function getTopSearches() {
  return [
    { name: 'Phnom Penh (ភ្នំពេញ)', q: 'PNPA001' },
    { name: 'Battambang (បាត់ដំបង)', q: 'BATA001' },
    { name: 'Siem Reap (សៀមរាប)', q: 'SREA001' },
    { name: 'Kampong Cham (កំពង់ចាម)', q: 'KCHA001' },
    { name: 'Kandal (កណ្តាល)', q: 'KAND001' }
  ];
}

function incrementSearchCount(query) {
  if (!query) return;
  const cleanQ = query.trim();
  if (cleanQ.length < 2) return;
  try {
    const counts = JSON.parse(localStorage.getItem('metfone_search_counts')) || {};
    counts[cleanQ] = (counts[cleanQ] || 0) + 1;
    localStorage.setItem('metfone_search_counts', JSON.stringify(counts));
  } catch (e) {
    console.error('Failed to increment search count', e);
  }
}

function renderWelcomeHintChips() {
  const container = document.getElementById('welcomeHintChips');
  if (!container) return;
  
  const trendingProvinces = [
    { name: 'Phnom Penh (ភ្នំពេញ)', value: 'Phnom Penh' },
    { name: 'Kandal (កណ្តាល)', value: 'Kandal' },
    { name: 'Battambang (បាត់ដំបង)', value: 'Battambang' },
    { name: 'Siem Reap (សៀមរាប)', value: 'Siem Reap' },
    { name: 'Prey Veng (ព្រៃវែង)', value: 'Prey Veng' },
    { name: 'Takeo (តាកែវ)', value: 'Takeo' }
  ];
  
  container.innerHTML = '';
  trendingProvinces.forEach(item => {
    const btn = document.createElement('button');
    btn.className = 'hint-chip';
    btn.textContent = item.name;
    btn.addEventListener('click', () => {
      if (provinceSelect) {
        provinceSelect.value = item.value;
        provinceSelect.dispatchEvent(new Event('change'));
      }
      searchInput.value = '';
      clearBtn.style.display = 'none';
      closeAutocomplete();
    });
    container.appendChild(btn);
  });
}

function addRecentSearch(query) {
  if (!query) return;
  incrementSearchCount(query);
  
  let recents = getRecentSearches();
  recents = recents.filter(item => item.query.toLowerCase() !== query.toLowerCase());
  recents.unshift({
    query: query,
    time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    date: new Date().toLocaleDateString()
  });
  if (recents.length > 10) recents.pop();
  localStorage.setItem('metfone_recent_searches', JSON.stringify(recents));
}


function clearRecentSearches() {
  localStorage.removeItem('metfone_recent_searches');
}

// Expose Save Toggle to DOM click handlers
function toggleSaveBranch(id) {
  if (isBranchSaved(id)) {
    unsaveBranch(id);
  } else {
    saveBranch(id);
  }
  
  if (currentTab === 'saved') {
    renderSavedBranchesList();
  } else {
    // Update save button visual in the card
    const card = document.querySelector(`.location-card[data-id="${id}"]`);
    if (card) {
      const saveBtn = card.querySelector('[data-save-btn]');
      if (saveBtn) {
        const saved = isBranchSaved(id);
        saveBtn.style.border = saved ? '1px solid #fecaca' : '1px solid #e2e8f0';
        saveBtn.style.background = saved ? '#fef2f2' : '#f8fafc';
        saveBtn.style.color = saved ? '#dc2626' : '#94a3b8';
        saveBtn.querySelector('svg').setAttribute('fill', saved ? 'currentColor' : 'none');
      }
    }
  }
}
window.toggleSaveBranch = toggleSaveBranch;

// Render Saved Branches View
function renderSavedBranchesList() {
  showState('welcome');
  resultsList.innerHTML = '';
  
  const savedIds = getSavedBranches();
  if (savedIds.length === 0) {
    if (resultsCount) resultsCount.innerHTML = 'No Saved Locations';
    resultsList.innerHTML = `
      <div style="padding: var(--space-6) var(--space-4); text-align: center;">
        <div style="font-size: 3rem; margin-bottom: var(--space-3);">🔖</div>
        <h3 style="font-size: 16px; font-weight: 700; color: var(--forest-900); margin: 0 0 8px 0;">No Saved Locations</h3>
        <p style="font-size: 12px; color: var(--text-muted); margin: 0; line-height: 1.5;">Click "Save" on any branch or market card to add it here for quick access.</p>
      </div>
    `;
    return;
  }

  if (resultsCount) resultsCount.innerHTML = `Saved Locations: <span>${savedIds.length}</span>`;
  
  const savedItems = [];
  savedIds.forEach(id => {
    let item = clientMarkets.find(m => String(m.id) === String(id));
    if (!item) {
      item = clientBranches.find(b => String(b.branch_id) === String(id) || String(b.id) === String(id));
    }
    if (item) savedItems.push(item);
  });
  
  renderResultsList(savedItems, false);
}

// Render Recent Searches View
function renderRecentSearchesList() {
  showState('welcome');
  resultsList.innerHTML = '';
  
  const recents = getRecentSearches();
  if (recents.length === 0) {
    if (resultsCount) resultsCount.innerHTML = 'No Recent Searches';
    resultsList.innerHTML = `
      <div style="padding: var(--space-6) var(--space-4); text-align: center;">
        <div style="font-size: 3rem; margin-bottom: var(--space-3);">🕒</div>
        <h3 style="font-size: 16px; font-weight: 700; color: var(--forest-900); margin: 0 0 8px 0;">No Search History</h3>
        <p style="font-size: 12px; color: var(--text-muted); margin: 0; line-height: 1.5;">Your search queries will appear here so you can easily run them again.</p>
      </div>
    `;
    return;
  }

  if (resultsCount) resultsCount.innerHTML = `Recent Searches: <span>${recents.length}</span>`;
  
  const historyContainer = document.createElement('div');
  historyContainer.style.display = 'flex';
  historyContainer.style.flexDirection = 'column';
  historyContainer.style.gap = '8px';
  historyContainer.style.padding = 'var(--space-3) var(--space-4)';
  
  recents.forEach(item => {
    const row = document.createElement('div');
    row.style.background = 'var(--bg-card)';
    row.style.border = '1px solid var(--sage-200)';
    row.style.borderRadius = 'var(--radius-md)';
    row.style.padding = '12px 14px';
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.justifyContent = 'space-between';
    row.style.cursor = 'pointer';
    row.style.transition = 'all 0.2s ease';
    
    row.addEventListener('mouseover', () => {
      row.style.borderColor = 'var(--metfone-red)';
      row.style.transform = 'translateY(-1px)';
      row.style.boxShadow = 'var(--shadow-sm)';
    });
    row.addEventListener('mouseout', () => {
      row.style.borderColor = 'var(--sage-200)';
      row.style.transform = 'none';
      row.style.boxShadow = 'none';
    });
    
    row.addEventListener('click', () => {
      searchInput.value = item.query;
      switchTab('search');
      runSmartFind();
    });
    
    row.innerHTML = `
      <div style="display: flex; align-items: center; gap: 10px; min-width: 0; flex: 1;">
        <span style="font-size: 1.1rem; flex-shrink: 0;">🕒</span>
        <div style="min-width: 0; flex: 1;">
          <div style="font-size: 13px; font-weight: 700; color: var(--forest-900); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${escHtml(item.query)}</div>
          <div style="font-size: 10px; color: var(--text-light); margin-top: 2px;">${item.date} · ${item.time}</div>
        </div>
      </div>
      <span style="font-size: 10px; color: var(--metfone-red); font-weight: 700; padding: 2px 6px; background: var(--metfone-red-light); border-radius: 4px; flex-shrink: 0;">RE-RUN</span>
    `;
    
    historyContainer.appendChild(row);
  });
  
  const clearBtnRow = document.createElement('div');
  clearBtnRow.style.display = 'flex';
  clearBtnRow.style.justifyContent = 'center';
  clearBtnRow.style.marginTop = '12px';
  
  const clearBtn = document.createElement('button');
  clearBtn.innerHTML = '🗑️ Clear History';
  clearBtn.style.background = 'transparent';
  clearBtn.style.border = '1px solid var(--metfone-red)';
  clearBtn.style.color = 'var(--metfone-red)';
  clearBtn.style.fontSize = '11px';
  clearBtn.style.fontWeight = '700';
  clearBtn.style.padding = '6px 16px';
  clearBtn.style.borderRadius = 'var(--radius-pill)';
  clearBtn.style.cursor = 'pointer';
  clearBtn.style.transition = 'all 0.2s ease';
  
  clearBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (confirm('Clear all search history?')) {
      clearRecentSearches();
      renderRecentSearchesList();
    }
  });
  
  clearBtnRow.appendChild(clearBtn);
  historyContainer.appendChild(clearBtnRow);
  resultsList.appendChild(historyContainer);
}

// Switching Tab Action
let currentTab = 'search';
let _p2pReturn = null;
function switchTab(tabId) {
  const leavingP2P = currentTab === 'p2p' && tabId !== 'p2p';
  currentTab = tabId;
  document.body.classList.toggle('p2p-open', tabId === 'p2p');   // CSS hides the welcome panel while P2P is shown
  if (tabId !== 'p2p' && typeof window.clearP2PMap === 'function') window.clearP2PMap();   // remove A→B line when leaving P2P
  
  document.querySelectorAll('.nav-item').forEach(btn => btn.classList.remove('active'));
  const activeBtn = document.getElementById('nav' + tabId.charAt(0).toUpperCase() + tabId.slice(1));
  if (activeBtn) activeBtn.classList.add('active');
  
  // Only hide the search-options-row + search-remark, keep the search bar (with hamburger) always visible
  const searchOptionsRow = document.querySelector('.search-options-row');
  const searchRemark = document.querySelector('.search-remark');
  
  if (tabId === 'search') {
    if (searchOptionsRow) searchOptionsRow.style.display = 'block';
    if (searchRemark) searchRemark.style.display = 'block';
    if (currentResults && currentResults.length > 0) {
      showState('welcome');
      renderResultsList(currentResults, false);
      expandMobileDrawer('sheet-expanded');
    } else {
      showState('welcome');
      if (resultsCount) resultsCount.innerHTML = '';
      expandMobileDrawer('sheet-peeking');
    }
  } else if (tabId === 'saved') {
    if (searchOptionsRow) searchOptionsRow.style.display = 'none';
    if (searchRemark) searchRemark.style.display = 'none';
    renderSavedBranchesList();
    expandMobileDrawer('sheet-peeking');
  } else if (tabId === 'recents') {
    if (searchOptionsRow) searchOptionsRow.style.display = 'none';
    if (searchRemark) searchRemark.style.display = 'none';
    renderRecentSearchesList();
    expandMobileDrawer('sheet-peeking');
  } else if (tabId === 'p2p') {
    if (searchOptionsRow) searchOptionsRow.style.display = 'none';
    if (searchRemark) searchRemark.style.display = 'none';
    // P2P starts from a clean map: park the current filter / results (restored when the user goes back to Search)
    if (!_p2pReturn) {
      _p2pReturn = { type: activeTypeFilter, browse: typeBrowseActive, results: currentResults };
      if (activeTypeFilter && typeBrowseActive) setTypeFilter('');
      clearAllMapLayers(); activeMarkers = [];
    }
    openP2PTab();
    expandMobileDrawer('sheet-expanded');
  } else if (tabId === 'getApp') {
    if (searchOptionsRow) searchOptionsRow.style.display = 'none';
    if (searchRemark) searchRemark.style.display = 'none';
    renderGetAppPage();
    expandMobileDrawer('sheet-peeking');
  }
  if (leavingP2P && _p2pReturn) {
    const back = _p2pReturn; _p2pReturn = null;
    if (tabId === 'search') {
      if (back.type && back.browse) { activeTypeFilter = back.type; setTypeFilter(back.type); showBranchesOfType(back.type); }
      else if (back.results && back.results.length) renderMapMarkers(back.results);
    }
  }
}
window.switchTab = switchTab;

// Point-to-Point lives in its own script, loaded the first time the tab is opened
let _p2pScriptPromise = null;
function openP2PTab() {
  showState('none');
  stateWelcome.style.display = 'none'; stateEmpty.style.display = 'none';
  resultsList.innerHTML = '<div style="padding:24px;text-align:center;color:#64748b;font-size:13px">Loading…</div>';
  if (resultsCount) resultsCount.innerHTML = '';
  if (!_p2pScriptPromise) {
    _p2pScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/p2p.js?v=1.3.1'; s.onload = resolve; s.onerror = () => { _p2pScriptPromise = null; reject(); };
      document.head.appendChild(s);
    });
  }
  _p2pScriptPromise.then(() => {
    if (currentTab === 'p2p') window.mountP2PHome(resultsList);
  }).catch(() => { resultsList.innerHTML = '<div style="padding:24px;text-align:center;color:#b91c1c;font-size:13px">Could not load Point to Point. Check your connection and try again.</div>'; });
}

// PWA Install Trigger — called from the inline onclick in renderGetAppPage
window.triggerPwaInstall = async function () {
  if (!deferredPwaInstallPrompt) return;
  deferredPwaInstallPrompt.prompt();
  const { outcome } = await deferredPwaInstallPrompt.userChoice;
  console.log('[PWA] User choice:', outcome);
  if (outcome === 'accepted') {
    pwaInstalled = true;
    deferredPwaInstallPrompt = null;
    // Refresh the Get App page to show "Installed!" state
    renderGetAppPage();
  }
};

function renderGetAppPage() {
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isInStandaloneMode = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  const canInstall = !!deferredPwaInstallPrompt;

  let installSection = '';

  if (isInStandaloneMode) {
    // Already installed as PWA
    installSection = `
      <div style="background: linear-gradient(135deg, #f0fdf4, #dcfce7); border: 1.5px solid #86efac; border-radius: 12px; padding: 16px; width: 100%; max-width: 280px; text-align: center;">
        <div style="font-size: 2rem; margin-bottom: 8px;">✅</div>
        <p style="font-size: 13px; font-weight: 700; color: #15803d; margin: 0;">App Installed!</p>
        <p style="font-size: 11.5px; color: #166534; margin: 6px 0 0 0;">You are running Metfone Express as an installed app.</p>
      </div>`;
  } else if (isIOS) {
    // iOS Safari — no beforeinstallprompt, show manual steps
    installSection = `
      <div style="background: #f8fafc; border: 1.5px solid #e2e8f0; border-radius: 12px; padding: 16px; width: 100%; max-width: 280px; text-align: left;">
        <p style="font-size: 12px; font-weight: 700; color: #1e293b; margin: 0 0 12px 0; text-align: center;">📱 Install on iPhone / iPad</p>
        <div style="display: flex; flex-direction: column; gap: 10px;">
          <div style="display: flex; align-items: flex-start; gap: 10px; font-size: 11.5px; color: #475569;">
            <span style="font-size: 1.2rem; flex-shrink: 0;">1️⃣</span>
            <span>Tap the <strong>Share</strong> button <span style="font-size: 1rem;">⎏</span> at the bottom of Safari</span>
          </div>
          <div style="display: flex; align-items: flex-start; gap: 10px; font-size: 11.5px; color: #475569;">
            <span style="font-size: 1.2rem; flex-shrink: 0;">2️⃣</span>
            <span>Scroll down and tap <strong>"Add to Home Screen"</strong></span>
          </div>
          <div style="display: flex; align-items: flex-start; gap: 10px; font-size: 11.5px; color: #475569;">
            <span style="font-size: 1.2rem; flex-shrink: 0;">3️⃣</span>
            <span>Tap <strong>"Add"</strong> — the app will appear on your home screen!</span>
          </div>
        </div>
      </div>`;
  } else {
    // Android / Desktop — show install button (enabled when prompt is ready)
    installSection = `
      <button id="pwaInstallBtn" onclick="window.triggerPwaInstall()" style="
        display: ${canInstall ? 'flex' : 'none'};
        align-items: center; justify-content: center; gap: 10px;
        width: 100%; max-width: 280px;
        padding: 14px 20px;
        background: linear-gradient(135deg, #DA251D, #b91c1c);
        color: white; border: none; border-radius: 12px;
        font-size: 14px; font-weight: 700; cursor: pointer;
        box-shadow: 0 4px 16px rgba(218,37,29,0.35);
        font-family: var(--font-heading);
        transition: transform 0.15s, box-shadow 0.15s;
      " onmouseover="this.style.transform='translateY(-1px)'" onmouseout="this.style.transform='none'">
        📲 Install App
      </button>
      ${!canInstall ? `<p style="font-size: 11px; color: #94a3b8; text-align: center; max-width: 240px;">Open this page in Chrome or Edge on Android to install it as an app.</p>` : ''}`;
  }

  resultsList.innerHTML = `
    <div style="padding: 24px var(--space-4); text-align: center; font-family: var(--font-sans); display: flex; flex-direction: column; align-items: center; gap: 18px;">

      <!-- Icon -->
      <img src="/icon-192.png" alt="Metfone Express" style="width: 76px; height: 76px; border-radius: 20px; box-shadow: 0 6px 24px rgba(218,37,29,0.2); border: 2px solid rgba(218,37,29,0.1);" />

      <!-- Title -->
      <div>
        <h3 style="font-family: var(--font-heading); font-size: 18px; font-weight: 700; color: #1e293b; margin: 0 0 6px 0;">Metfone Express</h3>
        <p style="font-size: 12px; color: #64748b; line-height: 1.5; margin: 0; max-width: 260px;">Install this app directly to your home screen — works offline, loads instantly, no App Store needed.</p>
      </div>

      <!-- Feature Badges -->
      <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; max-width: 280px;">
        <span style="background: #f0fdf4; border: 1px solid #86efac; color: #15803d; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 20px;">⚡ Fast Load</span>
        <span style="background: #eff6ff; border: 1px solid #93c5fd; color: #1d4ed8; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 20px;">📶 Works Offline</span>
        <span style="background: #fef3c7; border: 1px solid #fde68a; color: #b45309; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 20px;">🏠 Home Screen</span>
        <span style="background: #fdf2f8; border: 1px solid #f0abfc; color: #7e22ce; font-size: 10px; font-weight: 700; padding: 4px 8px; border-radius: 20px;">🔔 No App Store</span>
      </div>

      <!-- Install Section -->
      ${installSection}

    </div>
  `;
}

// Sidebar Resizer Handler
function setupSidebarResizer() {
  const resizer = document.getElementById('sidebarResizer');
  const sidebar = document.querySelector('.sidebar');
  if (!resizer || !sidebar) return;

  let isResizing = false;

  resizer.addEventListener('mousedown', (e) => {
    e.preventDefault();
    isResizing = true;
    resizer.classList.add('resizing');
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  });

  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    
    let newWidth = e.clientX;
    const minWidth = 514;
    const maxWidth = Math.min(800, window.innerWidth * 0.55);
    
    if (newWidth < minWidth) newWidth = minWidth;
    if (newWidth > maxWidth) newWidth = maxWidth;
    
    sidebar.style.width = newWidth + 'px';
    
    if (map) {
      map.invalidateSize({ animate: false });
    }
  });

  document.addEventListener('mouseup', () => {
    if (isResizing) {
      isResizing = false;
      resizer.classList.remove('resizing');
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      if (map) {
        map.invalidateSize();
      }
    }
  });
}

// Sidebar Curtain Collapse/Expand toggle handler (Google Maps Style)
function setupSidebarCurtain() {
  const toggleBtn = document.getElementById('sidebarCurtainToggle');
  const sidebar = document.querySelector('.sidebar');
  if (!toggleBtn || !sidebar) return;

  let isCollapsed = false;

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isCollapsed = !isCollapsed;
    
    if (isCollapsed) {
      // Collapse sidebar: shift left by its current offsetWidth
      sidebar.style.marginLeft = `-${sidebar.offsetWidth}px`;
      // Update SVG arrow icon to face right (▶)
      toggleBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg>
      `;
      toggleBtn.title = "Expand Sidebar";
    } else {
      // Expand sidebar
      sidebar.style.marginLeft = '0px';
      // Update SVG arrow icon to face left (◀)
      toggleBtn.innerHTML = `
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
      `;
      toggleBtn.title = "Collapse Sidebar";
    }

    // Final, exact resize as soon as the slide animation really finishes (timers can run late on slow devices)
    sidebar.addEventListener('transitionend', function onEnd(ev) {
      if (ev.target !== sidebar) return;
      sidebar.removeEventListener('transitionend', onEnd);
      if (map) map.invalidateSize();
    });

    // Trigger map invalidation loop during the 300ms CSS transition
    let count = 0;
    const interval = setInterval(() => {
      if (map) map.invalidateSize({ animate: false });
      count++;
      if (count >= 6) { // 6 * 50ms = ~300ms (was 18 relayouts of the whole map per toggle)
        clearInterval(interval);
        if (map) map.invalidateSize();
      }
    }, 50);
  });
}

// ─── NCDD Cascading Selectors Controller ─────────────────────────────────────
let provNameToCodeMap = {};
const ncddProvCodeToName = {
  '01': 'Banteay Meanchey',
  '02': 'Battambang',
  '03': 'Kampong Cham',
  '04': 'Kampong Chhnang',
  '05': 'Kampong Speu',
  '06': 'Kampong Thom',
  '07': 'Kampot',
  '08': 'Kandal',
  '09': 'Koh Kong',
  '10': 'Kratie',
  '11': 'Mondul Kiri',
  '12': 'Phnom Penh',
  '13': 'Preah Vihear',
  '14': 'Prey Veng',
  '15': 'Pursat',
  '16': 'Ratanak Kiri',
  '17': 'Siem Reap',
  '18': 'Preah Sihanouk',
  '19': 'Stung Treng',
  '20': 'Svay Rieng',
  '21': 'Takeo',
  '22': 'Oddar Meanchey',
  '23': 'Kep',
  '24': 'Pailin',
  '25': 'Tboung Khmum'
};

async function loadProvNameToCodeMap() {
  try {
    const res = await fetch('/api/ncdd/provinces');
    if (res.ok) {
      const provinces = await res.json();
      provinces.forEach(p => {
        // Normalize name to lowercase, no spaces, e.g. "siemreap" / "mondulkiri"
        const key = p.name_en.replace(/\s+/g, '').toLowerCase();
        provNameToCodeMap[key] = p.code;
      });
    }
  } catch (e) {
    console.warn('Failed to load NCDD provinces map:', e);
  }
}

function setupNcddCascadingSelectors() {
  const provinceSelect = document.getElementById('provinceSelect');
  const districtSelect = document.getElementById('districtSelect');
  const communeSelect = document.getElementById('communeSelect');
  const villageSelect = document.getElementById('villageSelect');

  if (!provinceSelect || !districtSelect || !communeSelect || !villageSelect) return;

  loadProvNameToCodeMap();

  provinceSelect.addEventListener('change', async () => {
    const prov = provinceSelect.value;
    
    // Clear and hide child dropdowns
    districtSelect.innerHTML = '<option value="">All Districts (Municipality/Khan)</option>';
    districtSelect.style.display = 'none';
    communeSelect.innerHTML = '<option value="">All Communes (Sangkat)</option>';
    communeSelect.style.display = 'none';
    villageSelect.innerHTML = '<option value="">All Villages (Phum)</option>';
    villageSelect.style.display = 'none';

    if (prov) {
      const key = prov.replace(/\s+/g, '').toLowerCase();
      const code = provNameToCodeMap[key];
      if (code) {
        try {
          const res = await fetch(`/api/ncdd/districts?provinceCode=${code}`);
          if (res.ok) {
            const districts = await res.json();
            districts.forEach(d => {
              const opt = document.createElement('option');
              opt.value = d.code;
              opt.textContent = `${d.name_en} (${d.name_kh})`;
              districtSelect.appendChild(opt);
            });
            districtSelect.style.display = 'block';
          }
        } catch (e) {
          console.warn('Failed to fetch districts:', e);
        }
      }
      
      // Standard search logic: re-run search or show POs in province
      if (searchInput.value.trim()) {
        closeAutocomplete();
        runSmartFind();
      } else {
        showAllPOsInProvince(prov);
      }
    } else {
      if (!searchInput.value.trim()) {
        clearAllMapLayers();
        activeMarkers = [];
        currentResults = [];
        showState('welcome');
        if (resultsCount) {
          resultsCount.textContent = 'Welcome to Metfone Express Grid';
        }
        map.setView([12.5657, 104.9910], 7.5);
      }
    }
  });

  districtSelect.addEventListener('change', async () => {
    const distCode = districtSelect.value;
    
    // Clear and hide child dropdowns
    communeSelect.innerHTML = '<option value="">All Communes (Sangkat)</option>';
    communeSelect.style.display = 'none';
    villageSelect.innerHTML = '<option value="">All Villages (Phum)</option>';
    villageSelect.style.display = 'none';

    if (distCode) {
      // Auto-sync parent provinceSelect if not already set!
      const pCode = distCode.slice(0, 2);
      const mappedProv = ncddProvCodeToName[pCode];
      if (mappedProv && provinceSelect) {
        provinceSelect.value = mappedProv;
      }

      try {
        const res = await fetch(`/api/ncdd/communes?districtCode=${distCode}`);
        if (res.ok) {
          const communes = await res.json();
          communes.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.code;
            opt.textContent = `${c.name_en} (${c.name_kh})`;
            communeSelect.appendChild(opt);
          });
          communeSelect.style.display = 'block';
        }
      } catch (e) {
        console.warn('Failed to fetch communes:', e);
      }

      // Auto-trigger search for selected district — include selected province!
      const distName = districtSelect.options[districtSelect.selectedIndex].text.split(' (')[0];
      const provName = provinceSelect ? provinceSelect.value : '';
      searchInput.value = provName ? `${distName}, ${provName}` : distName;
      clearBtn.style.display = 'block';
      runSmartFind();
    }
  });

  communeSelect.addEventListener('change', async () => {
    const commCode = communeSelect.value;
    
    // Clear and hide child dropdowns
    villageSelect.innerHTML = '<option value="">All Villages (Phum)</option>';
    villageSelect.style.display = 'none';

    if (commCode) {
      // Auto-sync parent provinceSelect if not already set!
      const pCode = commCode.slice(0, 2);
      const mappedProv = ncddProvCodeToName[pCode];
      if (mappedProv && provinceSelect) {
        provinceSelect.value = mappedProv;
      }

      try {
        const res = await fetch(`/api/ncdd/villages?communeCode=${commCode}`);
        if (res.ok) {
          const villages = await res.json();
          villages.forEach(v => {
            const opt = document.createElement('option');
            opt.value = v.code;
            opt.textContent = `${v.name_en} (${v.name_kh})`;
            villageSelect.appendChild(opt);
          });
          villageSelect.style.display = 'block';
        }
      } catch (e) {
        console.warn('Failed to fetch villages:', e);
      }

      // Auto-trigger search for selected commune — include district and province!
      const commName = communeSelect.options[communeSelect.selectedIndex].text.split(' (')[0];
      const distName = (districtSelect && districtSelect.selectedIndex > 0) ? districtSelect.options[districtSelect.selectedIndex].text.split(' (')[0] : '';
      const provName = provinceSelect ? provinceSelect.value : '';
      searchInput.value = [commName, distName, provName].filter(Boolean).join(', ');
      clearBtn.style.display = 'block';
      runSmartFind();
    }
  });

  villageSelect.addEventListener('change', () => {
    const villCode = villageSelect.value;
    if (villCode) {
      // Auto-sync parent provinceSelect if not already set!
      const pCode = villCode.slice(0, 2);
      const mappedProv = ncddProvCodeToName[pCode];
      if (mappedProv && provinceSelect) {
        provinceSelect.value = mappedProv;
      }

      // Auto-trigger search for selected village
      const villName = villageSelect.options[villageSelect.selectedIndex].text.split(' (')[0];
      const commName = (communeSelect && communeSelect.selectedIndex > 0) ? communeSelect.options[communeSelect.selectedIndex].text.split(' (')[0] : '';
      const distName = (districtSelect && districtSelect.selectedIndex > 0) ? districtSelect.options[districtSelect.selectedIndex].text.split(' (')[0] : '';
      const provName = provinceSelect ? provinceSelect.value : '';
      
      searchInput.value = [villName, commName, distName, provName].filter(Boolean).join(', ');
      clearBtn.style.display = 'block';
      runSmartFind();
    }
  });
}

// Structured ranking scoring algorithm for autocomplete suggestions matching AGENTS.md
function scoreAutocompleteCandidate(c, query) {
  let score = 0;
  const nameLower = (c.displayLabel || c.label || '').toLowerCase();
  const addressLower = (c.address || '').toLowerCase();
  const qLower = query.toLowerCase();
  
  // 1. Match type ranking (Boost admin divisions and landmarks)
  if (c.isNcdd) {
    score += 1000;
  }
  if (c.isBranch) {
    score += 800; // Metfone PO branch matches
  }
  
  // Boost landmarks (pagoda/wat, bridge, hospital, university, school, factory, borey)
  const isLandmark = /\b(wat|pagoda|bridge|hospital|university|school|rufa|itc|college|mosque|church|temple|monastery|factory|borey|buri)\b/i.test(nameLower) ||
                    /(វត្ត|ស្ពាន|មន្ទីរពេទ្យ|ពេទ្យ|សាកលវិទ្យាល័យ|សាលា|វិទ្យាល័យ|វិទ្យាស្ថាន|រោងចក្រ|បុរី)\b/i.test(nameLower) ||
                    /\b(wat|pagoda|bridge|hospital|university|school|rufa|itc|college|mosque|church|temple|monastery|factory|borey|buri)\b/i.test(addressLower) ||
                    /(វត្ត|ស្ពាន|មន្ទីរពេទ្យ|ពេទ្យ|សាកលវិទ្យាល័យ|សាលា|វិទ្យាល័យ|វិទ្យាស្ថាន|រោងចក្រ|បុរី)\b/i.test(addressLower);
  if (isLandmark) {
    score += 500;
  }
  
  // Boost markets
  const isMarket = /\b(market|phsar|psar)\b/i.test(nameLower) || /(ផ្សារ)\b/i.test(nameLower) ||
                    /\b(market|phsar|psar)\b/i.test(addressLower) || /(ផ្សារ)\b/i.test(addressLower);
  if (isMarket) {
    score += 400;
  }
  
  // Boost streets
  const isStreet = /\b(street|st|road|way|boulevard|blvd|ផ្លូវ|មហាវិថី)\b/i.test(nameLower) || /(ផ្លូវ|មហាវិថី)\b/i.test(nameLower) ||
                    /\b(street|st|road|way|boulevard|blvd|ផ្លូវ|មហាវិថី)\b/i.test(addressLower) || /(ផ្លូវ|មហាវិថី)\b/i.test(addressLower);
  if (isStreet) {
    score += 300;
  }
  
  // 2. Exact match boost: if the query matches the name exactly
  if (nameLower === qLower) {
    score += 1000;
  } else if (nameLower.includes(qLower)) {
    score += 200;
  }
  
  // 3. Prevent province jumping: if candidate province is Siem Reap or other provinces,
  // and the query does NOT mention it, but mentions Phnom Penh (or default to Phnom Penh boost)
  const mentionsPhnomPenh = qLower.includes('phnom penh') || qLower.includes('ភ្នំពេញ') || qLower.includes('pp');
  const candIsPhnomPenh = nameLower.includes('phnom penh') || addressLower.includes('phnom penh') || (c.province && c.province.toLowerCase() === 'phnom penh') || (c.raw && c.raw.province_kh === 'ភ្នំពេញ');
  
  if (candIsPhnomPenh) {
    score += 200; // General Phnom Penh bias since 90% of logistics data is in Phnom Penh
  } else {
    // Siem Reap / other provinces downranked if query doesn't explicitly mention them
    const mentionsSiemReap = qLower.includes('siem reap') || qLower.includes('សៀមរាប') || qLower.includes('sr');
    const candIsSiemReap = nameLower.includes('siem reap') || addressLower.includes('siem reap') || (c.province && c.province.toLowerCase() === 'siem reap');
    
    if (candIsSiemReap && !mentionsSiemReap) {
      score -= 800; // Major penalty to prevent province jumping!
    }
  }
  
  return score;
}





