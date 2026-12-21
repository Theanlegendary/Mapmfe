/**
 * SYNC PICKUP BRANCHES FROM THE TMS SERVICE-POINT EXPORT
 *   e.g. METFONE_SERVICE_POINTS_LOCATIONS_14122026_1622.xlsx  (sheet "All", live from TMS)
 *
 * Writes data/pickup_branches.json and data/pickup_branches_with_keywords.json.
 *
 * Usage:
 *   node scripts/rebuild_branches_from_official_excel.js [export.xlsx] [options]
 *
 *   export.xlsx      Path to the TMS export. If omitted, the newest METFONE_SERVICE_POINTS_LOCATIONS_*.xlsx
 *                    in the project root or on the Desktop is used.
 *   --dry-run        Print the report only; write nothing.
 *   --adopt-export   Let the export overwrite name / district / location of branches that already exist.
 *                    DEFAULT is to keep the existing (reviewed) values for those and only list the differences,
 *                    because the export has contained wrong coordinates and renamed points that need a human check.
 *   --out-dir <dir>  Write the two JSON files to <dir> instead of data/ (useful for testing).
 *
 * Rules (same decisions that were applied to the live data on 2026-12-21):
 *   1. Only rows with Status = "In effect" are kept. "Out of effect" rows are removed.
 *   2. Internal/test entries are purged (DVC*, transport/vehicle teams, *TEST, hub/warehouse codes). MEGA1 / MEGAA001 stay.
 *   3. Swapped coordinates (lat > 100 and lng 8..16) are auto-corrected. Missing or out-of-Cambodia coordinates are
 *      rejected: a NEW point is skipped, an EXISTING point keeps its current coordinates.
 *   4. Province names are normalised to the app's spelling (Sihanoukville -> Preah Sihanouk, Otdar -> Oddar, ...).
 *   5. The export has no phone numbers, so phone_number is carried over from the existing data (new points get "").
 *      branch_type (Agent / Showroom / Post Office) is always refreshed from the export.
 *   6. Existing records keep their order; new records are appended sorted by code.
 *   7. Existing records that are absent from the export are kept (and listed) - nothing is deleted silently.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

// ── CLI ──────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const optVal = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const DRY_RUN = flag('--dry-run');
const ADOPT = flag('--adopt-export');
const OUT_DIR = optVal('--out-dir') ? path.resolve(optVal('--out-dir')) : DATA_DIR;
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--out-dir');

function findExport() {
  if (positional[0]) return path.resolve(positional[0]);
  const dirs = [ROOT_DIR, path.join(os.homedir(), 'Desktop')];
  const found = [];
  for (const d of dirs) {
    try {
      for (const f of fs.readdirSync(d)) {
        if (/^METFONE_SERVICE_POINTS_LOCATIONS_.*\.xlsx$/i.test(f)) found.push(path.join(d, f));
      }
    } catch (_) { /* folder not readable: skip */ }
  }
  // names embed DDMMYYYY_HHMM; sort by modified time (newest first)
  found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return found[0] || null;
}

// ── Normalisation tables ─────────────────────────────────────────────────────
const PROVINCE_ALIASES = {
  'sihanoukville': 'Preah Sihanouk',
  'preah sihanouk': 'Preah Sihanouk',
  'otdar meanchey': 'Oddar Meanchey',
  'oddar meanchey': 'Oddar Meanchey',
  'siemreap': 'Siem Reap',
  'mondulkiri': 'Mondul Kiri',
  'ratanakiri': 'Ratanak Kiri',
  'ratana kiri': 'Ratanak Kiri'
};
const normProvince = (p) => PROVINCE_ALIASES[String(p || '').trim().toLowerCase()] || String(p || '').trim();

// Fallback Khmer names, only used when neither the existing data nor the export provides one
const PROVINCE_KH_FALLBACK = {
  'Phnom Penh': 'ភ្នំពេញ', 'Banteay Meanchey': 'បន្ទាយមានជ័យ', 'Battambang': 'បាត់ដំបង', 'Kampong Cham': 'កំពង់ចាម',
  'Kampong Chhnang': 'កំពង់ឆ្នាំង', 'Kampong Speu': 'កំពង់ស្ពឺ', 'Kampong Thom': 'កំពង់ធំ', 'Kampot': 'កំពត',
  'Kandal': 'កណ្តាល', 'Kep': 'កែប', 'Koh Kong': 'កោះកុង', 'Kratie': 'ក្រចេះ', 'Mondul Kiri': 'មណ្ឌលគិរី',
  'Oddar Meanchey': 'ឧត្តរមានជ័យ', 'Pailin': 'ប៉ៃលិន', 'Preah Sihanouk': 'ព្រះសីហនុ', 'Preah Vihear': 'ព្រះវិហារ',
  'Prey Veng': 'ព្រៃវែង', 'Pursat': 'ពោធិ៍សាត់', 'Ratanak Kiri': 'រតនគិរី', 'Siem Reap': 'សៀមរាប',
  'Stung Treng': 'ស្ទឹងត្រែង', 'Svay Rieng': 'ស្វាយរៀង', 'Takeo': 'តាកែវ', 'Tboung Khmum': 'ត្បូងឃ្មុំ'
};

const EXCLUDED_CODES = new Set(['HUBBAT01', 'HUBKRA01', 'HUBSIE001', 'HUBSIH01', 'ODDS001']);
const isInternalCode = (code, name) =>
  EXCLUDED_CODES.has(code) ||
  /^DVC/i.test(code) ||                       // vehicle / delivery-team codes (MEGA1 & MEGAA001 are real Mega Transit agents: keep)
  /(^|[^A-Z])TEST$/i.test(code) ||
  /transport team|vehicle team/i.test(name || '');

// ── Helpers ──────────────────────────────────────────────────────────────────
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('').trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.result !== undefined) return String(v.result).trim();
    return '';
  }
  return String(v).trim();
}
const num = (v) => { const n = parseFloat(cellText(v)); return Number.isFinite(n) ? n : null; };
const inCambodia = (la, lo) => la >= 8.0 && la <= 16.0 && lo >= 101.0 && lo <= 108.0;
const round6 = (n) => Math.round(n * 1e6) / 1e6;

function haversineM(a, b, c, d) {
  const p = Math.PI / 180;
  const x = Math.sin((c - a) * p / 2) ** 2 + Math.cos(a * p) * Math.cos(c * p) * Math.sin((d - b) * p / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(x));
}

function readJsonKeepFormat(file) {
  if (!fs.existsSync(file)) return { data: [], eol: '\n', bom: false, trailing: true };
  const raw = fs.readFileSync(file, 'utf-8');
  const bom = raw.charCodeAt(0) === 0xFEFF;
  const txt = bom ? raw.slice(1) : raw;
  const eol = txt.includes('\r\n') ? '\r\n' : '\n';
  return { data: JSON.parse(txt), eol, bom, trailing: txt.endsWith('\n') };
}
function writeJson(file, data, fmt) {
  let out = JSON.stringify(data, null, 2);
  if (fmt.eol === '\r\n') out = out.replace(/\n/g, '\r\n');
  if (fmt.trailing) out += fmt.eol;
  fs.writeFileSync(file, (fmt.bom ? '\uFEFF' : '') + out, 'utf-8');
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function rebuild() {
  const excelFile = findExport();
  if (!excelFile || !fs.existsSync(excelFile)) {
    console.error('❌ No TMS export found. Pass the path: node scripts/rebuild_branches_from_official_excel.js <export.xlsx>');
    process.exit(1);
  }
  console.log('=== SYNC PICKUP BRANCHES FROM TMS EXPORT ===');
  console.log(`File : ${excelFile}`);
  console.log(`Mode : ${ADOPT ? 'ADOPT EXPORT (export overwrites existing names/locations)' : 'KEEP EXISTING reviewed values (differences are only reported)'}${DRY_RUN ? '  [DRY RUN - nothing written]' : ''}`);

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(excelFile);
  const ws = wb.getWorksheet('All') || wb.worksheets[0];

  // Find the header row (the export has title lines above it)
  let headerRow = 0;
  const col = {};
  for (let r = 1; r <= Math.min(ws.rowCount, 10) && !headerRow; r++) {
    const names = {};
    ws.getRow(r).eachCell((cell, c) => { names[cellText(cell.value).toLowerCase()] = c; });
    if (names['code'] && names['status'] && names['latitude']) { headerRow = r; Object.assign(col, names); }
  }
  if (!headerRow) { console.error('❌ Could not find the header row (expected columns: Code, Status, Latitude, ...)'); process.exit(1); }
  const need = ['code', 'name', 'status', 'province', 'district', 'district (kh)', 'latitude', 'longitude'];
  const missing = need.filter(n => !col[n]);
  if (missing.length) { console.error(`❌ Missing columns: ${missing.join(', ')}`); process.exit(1); }

  // Existing data = the reviewed baseline
  const fmtA = readJsonKeepFormat(path.join(DATA_DIR, 'pickup_branches.json'));
  const fmtK = readJsonKeepFormat(path.join(DATA_DIR, 'pickup_branches_with_keywords.json'));
  const existing = fmtA.data;
  const existingByCode = new Map(existing.map(b => [b.store_code, b]));

  // Province -> Khmer, learned from existing data so filters keep matching
  const provKh = {};
  for (const b of existing) if (b.province_en && b.province_kh && !provKh[b.province_en]) provKh[b.province_en] = b.province_kh;
  provKh['Siem Reap'] = provKh['Siem Reap'] || provKh['Siemreap'];

  const stats = { rows: 0, kept: 0, outOfEffect: 0, internal: 0, noCoords: 0, swappedFixed: 0, badCoordsNew: 0, badCoordsExisting: 0 };
  const exportRows = new Map();   // code -> normalised export record (valid, in effect)
  const removed = [];             // existing codes dropped because of the export
  const skippedNew = [];          // new codes skipped (reason)
  const seenCodes = new Set();

  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const code = cellText(row.getCell(col['code']).value);
    if (!code) continue;
    stats.rows++;
    seenCodes.add(code);

    const name = cellText(row.getCell(col['name']).value);
    const status = cellText(row.getCell(col['status']).value);
    const isExisting = existingByCode.has(code);

    if (isInternalCode(code, name)) { stats.internal++; if (isExisting) removed.push([code, 'internal/test entry']); continue; }
    if (status.toLowerCase() !== 'in effect') { stats.outOfEffect++; if (isExisting) removed.push([code, `status "${status}"`]); continue; }

    let lat = num(row.getCell(col['latitude']).value);
    let lng = num(row.getCell(col['longitude']).value);
    if (lat !== null && lng !== null && lat > 100 && lng > 8 && lng < 16) { [lat, lng] = [lng, lat]; stats.swappedFixed++; }
    const coordsOk = lat !== null && lng !== null && lat !== 0 && lng !== 0 && inCambodia(lat, lng);
    if (!coordsOk) {
      if (isExisting) stats.badCoordsExisting++;
      else { stats.badCoordsNew++; skippedNew.push([code, name, `bad coordinates (${cellText(row.getCell(col['latitude']).value)}, ${cellText(row.getCell(col['longitude']).value)})`]); continue; }
    }

    const prov = normProvince(cellText(row.getCell(col['province']).value));
    exportRows.set(code, {
      code, name, prov,
      type: col['type'] ? cellText(row.getCell(col['type']).value) : '',
      provKhExport: col['province (kh)'] ? cellText(row.getCell(col['province (kh)']).value) : '',
      distEn: cellText(row.getCell(col['district']).value),
      distKh: cellText(row.getCell(col['district (kh)']).value),
      lat: coordsOk ? round6(lat) : null,
      lng: coordsOk ? round6(lng) : null
    });
    stats.kept++;
  }

  // ── Look-alike guard: a new code whose name+place matches a branch that STAYS is likely a duplicate ──
  const staying = existing.filter(b => !removed.some(([c]) => c === b.store_code));
  const toAdd = [];
  for (const [code, e] of [...exportRows].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (existingByCode.has(code) || e.lat === null) continue;
    const twin = staying.find(b => (b.store_name || '').trim().toLowerCase() === e.name.trim().toLowerCase() &&
      haversineM(parseFloat(b.latitude), parseFloat(b.longitude), e.lat, e.lng) < 100);
    if (twin) { skippedNew.push([code, e.name, `looks like existing ${twin.store_code} (same name, <100 m) - review`]); continue; }
    toAdd.push(e);
  }

  // ── Build output ───────────────────────────────────────────────────────────
  const removedSet = new Set(removed.map(([c]) => c));
  const differences = [];   // kept-vs-export differences for existing codes
  const out = [];
  for (const b of existing) {
    if (removedSet.has(b.store_code)) continue;
    const e = exportRows.get(b.store_code);
    const rec = { ...b };
    if (e) {
      if (e.type) rec.branch_type = e.type;     // Agent / Showroom / Post Office (used by the app's type filter)
      const nameDiff = (b.store_name || '').trim().toLowerCase() !== e.name.trim().toLowerCase();
      const moved = e.lat !== null ? haversineM(parseFloat(b.latitude), parseFloat(b.longitude), e.lat, e.lng) : 0;
      if (nameDiff) differences.push([b.store_code, 'name', b.store_name, e.name]);
      if (moved > 100) differences.push([b.store_code, 'location', `${b.latitude},${b.longitude}`, `${e.lat},${e.lng}  (${(moved / 1000).toFixed(2)} km)`]);
      if (ADOPT) {
        if (e.name) { rec.store_name = e.name; rec.market = e.name; }
        if (e.distEn) rec.district_en = e.distEn;
        if (e.distKh) rec.district_kh = e.distKh;
        if (e.lat !== null) { rec.latitude = e.lat; rec.longitude = e.lng; rec.google_maps_url = `https://www.google.com/maps?q=${e.lat},${e.lng}`; }
      }
    }
    out.push(rec);
  }
  const absent = existing.filter(b => !seenCodes.has(b.store_code)).map(b => b.store_code);

  for (const e of toAdd) {
    out.push({
      id: `po_${e.code}`,
      store_code: e.code,
      store_name: e.name,
      branch_id: e.code,
      market: e.name,
      province: e.prov,
      province_en: e.prov,
      province_kh: provKh[e.prov] || e.provKhExport || PROVINCE_KH_FALLBACK[e.prov] || e.prov,
      district_en: e.distEn,
      district_kh: e.distKh,
      phone_number: '',                       // the export has no phone numbers
      branch_type: e.type || '',
      latitude: e.lat,
      longitude: e.lng,
      google_maps_url: `https://www.google.com/maps?q=${e.lat},${e.lng}`
    });
  }

  // Both files carry identical records (coordinates are numbers)
  const outKeywords = out;

  // ── Report ─────────────────────────────────────────────────────────────────
  console.log('\n=== REPORT ===');
  console.log(`Rows in export            : ${stats.rows}`);
  console.log(`  Out of effect (dropped) : ${stats.outOfEffect}`);
  console.log(`  Internal/test (dropped) : ${stats.internal}`);
  console.log(`  Swapped coords fixed    : ${stats.swappedFixed}`);
  console.log(`  New, bad coordinates    : ${stats.badCoordsNew}  (skipped)`);
  console.log(`  Existing, bad coords    : ${stats.badCoordsExisting}  (kept their current location)`);
  console.log(`Existing branches         : ${existing.length}`);
  console.log(`  Removed                 : ${removed.length}`);
  console.log(`  Not in export (kept)    : ${absent.length}${absent.length ? '  -> ' + absent.join(', ') : ''}`);
  console.log(`New branches added        : ${toAdd.length}`);
  console.log(`FINAL TOTAL               : ${out.length}`);
  if (removed.length) { console.log('\nRemoved:'); removed.forEach(([c, why]) => console.log(`  - ${c}  (${why})`)); }
  if (skippedNew.length) { console.log('\nNew rows skipped:'); skippedNew.forEach(([c, n, why]) => console.log(`  - ${c}  ${n}: ${why}`)); }
  if (differences.length) {
    console.log(`\nExisting branches that differ from the export (${ADOPT ? 'APPLIED' : 'NOT applied - review, then re-run with --adopt-export'}):`);
    differences.forEach(([c, f, a, b]) => console.log(`  - ${c}  ${f}: "${a}"  ->  "${b}"`));
  }

  if (DRY_RUN) { console.log('\n(dry run: no files written)'); return; }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  writeJson(path.join(OUT_DIR, 'pickup_branches.json'), out, fmtA);
  writeJson(path.join(OUT_DIR, 'pickup_branches_with_keywords.json'), outKeywords, fmtK);
  console.log(`\n✅ Wrote pickup_branches.json & pickup_branches_with_keywords.json to ${OUT_DIR}`);
}

rebuild().catch(err => { console.error('❌ Failed:', err.message); process.exit(1); });
