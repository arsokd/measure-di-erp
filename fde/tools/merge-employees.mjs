// Merges two Employees records that are the SAME person (owner's request
// 2026-12-30: "Mr. Murugan Kumar" and "Murugan Kumar" are one man, so his
// leads/orders/attendance were split over two Employee IDs and the Morning
// Briefing showed him twice).
//
// STEP 1 - find the records (reads only, writes nothing):
//   node merge-employees.mjs --find murugan
//   -> every employee whose name contains "murugan": Employee ID, company,
//      email, active, login, and how many records each ID has per section.
//
// STEP 2 - preview the merge (reads only, writes nothing):
//   node merge-employees.mjs --keep AT-003 --merge AT-103
//   --keep  = the ONE record that stays (his real login / main ID)
//   --merge = the duplicate; everything under it moves to --keep
//
// STEP 3 - do it:
//   node merge-employees.mjs --keep AT-003 --merge AT-103 --apply
//   (add --project measure-di-erp-demo to try on the DEMO database first)
//
// What --apply changes:
//   * every record in every section that stores the duplicate's ID (as a
//     value, a separate word inside text, or a map key) gets the kept ID;
//     in those same records a text that is exactly the duplicate's full name
//     becomes the kept person's full name;
//   * the duplicate's Employees record is NOT renamed (two records with one
//     ID would confuse the app): it is switched off (isActive:false) and
//     marked mergedInto / mergedAt, so it can be checked or undone by hand;
//   * a login (users/...) of the duplicate now points at the kept ID too;
//   * record ids are never changed; auditLogs (history) are left as they are.
// A map key that exists under BOTH IDs is reported and the kept one wins.
// Same day/month entries under both IDs (attendance, DWM, plans) are listed
// so the owner can check them - nothing is deleted.
// Cost: reads every document once (live: a few thousand reads = paise).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const arg = name => { const i = args.indexOf(name); return i >= 0 ? String(args[i + 1] || '').trim() : ''; };
const APPLY = args.includes('--apply');
const projectId = arg('--project') || process.env.GOOGLE_CLOUD_PROJECT || 'measure-di-erp-e79e9';
const FIND = arg('--find');
const KEEP = arg('--keep');
const MERGE = arg('--merge');
const SKIP = new Set(['auditLogs']);
const PAGE = 25; // small: some sections hold photos/PDFs inside records

if (!FIND && !(KEEP && MERGE)) {
  console.log('Use:  --find <part of a name>      or      --keep <ID> --merge <ID> [--apply]');
  process.exit(1);
}
if (KEEP && KEEP === MERGE) { console.log('--keep and --merge are the same ID. Nothing to do.'); process.exit(1); }

const app = initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore(app);
console.log('Project: ' + projectId + '   Mode: ' + (APPLY ? 'APPLY (writing changes)' : 'READ ONLY (nothing is written)'));

const empSnap = await db.collection('employees').get();
const emps = empSnap.docs.map(d => ({ ref: d.ref, docId: d.id, ...d.data() }));
const nameOf = e => String(e.fullName || e.name || '').trim();
const usersSnap = await db.collection('users').get();
const loginsFor = id => usersSnap.docs.filter(d => d.data().employeeId === id).map(d => d.data().email || d.id);

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "Separate word": not glued to another letter/digit on either side.
const wordRe = ids => new RegExp('(^|[^A-Za-z0-9])(' + ids.map(esc).join('|') + ')(?![A-Za-z0-9])', 'g');
const isPlain = v => v && typeof v === 'object' && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);

// Walk every section in small pages; calls onDoc(colId, doc) for each record.
async function walk(onDoc, afterCol) {
  const cols = (await db.listCollections()).sort((a, b) => a.id.localeCompare(b.id));
  for (const col of cols) {
    if (SKIP.has(col.id)) continue;
    let last = null, pageSize = PAGE, seen = 0;
    for (;;) {
      let q = col.orderBy(FieldPath.documentId()).limit(pageSize);
      if (last) q = q.startAfter(last);
      process.stdout.write('\r  reading ' + col.id + ' ... ' + seen + ' records so far   ');
      let snap;
      try { snap = await q.get(); } catch (e) {
        if (pageSize > 1) { pageSize = Math.max(1, Math.floor(pageSize / 5)); continue; }
        throw e;
      }
      if (snap.empty) break;
      last = snap.docs[snap.docs.length - 1];
      seen += snap.size;
      for (const doc of snap.docs) onDoc(col.id, doc);
      if (snap.size < pageSize) break;
    }
    process.stdout.write('\r' + ' '.repeat(90) + '\r');
    if (afterCol) await afterCol(col.id);
  }
}

// Does a value mention one of the ids? Returns the set of ids found.
function idsIn(v, re, found) {
  if (typeof v === 'string') { for (const m of v.matchAll(re)) found.add(m[2]); return found; }
  if (!isPlain(v)) return found;
  if (Array.isArray(v)) { v.forEach(x => idsIn(x, re, found)); return found; }
  for (const [k, val] of Object.entries(v)) { re.lastIndex = 0; if (re.test(k)) { re.lastIndex = 0; for (const m of k.matchAll(re)) found.add(m[2]); } re.lastIndex = 0; idsIn(val, re, found); }
  return found;
}

// ---------------- --find ----------------
if (FIND) {
  const term = FIND.toLowerCase();
  const hits = emps.filter(e => nameOf(e).toLowerCase().includes(term) || String(e.employeeId || '').toLowerCase() === term);
  if (!hits.length) { console.log('No employee name contains "' + FIND + '".'); process.exit(0); }
  const ids = hits.map(e => String(e.employeeId || '')).filter(Boolean);
  const re = wordRe(ids);
  const counts = {}; // id -> {col: n}
  await walk((colId, doc) => {
    if (colId === 'employees' || colId === 'users') return;
    re.lastIndex = 0;
    for (const id of idsIn(doc.data(), re, new Set())) { counts[id] = counts[id] || {}; counts[id][colId] = (counts[id][colId] || 0) + 1; }
  });
  console.log('\nEmployees whose name contains "' + FIND + '":\n');
  for (const e of hits) {
    const id = String(e.employeeId || '(no ID)');
    const c = counts[id] || {};
    const total = Object.values(c).reduce((a, b) => a + b, 0);
    console.log('  ' + id.padEnd(12) + nameOf(e));
    console.log('      company: ' + (e.companyId || 'company_measuredi (default)') + '   active: ' + (e.isActive === false ? 'NO' : 'yes') +
      '   role: ' + (e.role || '-') + '   email: ' + (e.email || '-'));
    console.log('      login(s): ' + (loginsFor(id).join(', ') || 'none') + '   records using this ID: ' + total);
    if (total) console.log('      ' + Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + n).join(', '));
    console.log('');
  }
  console.log('Nothing was written. Send Claude a screenshot of this list.');
  process.exit(0);
}

// ---------------- --keep / --merge ----------------
const keepEmp = emps.find(e => e.employeeId === KEEP);
const dupEmp = emps.find(e => e.employeeId === MERGE);
if (!keepEmp) { console.log('STOPPED: no employee has ID ' + KEEP + '. Nothing was changed.'); process.exit(1); }
if (!dupEmp) { console.log('STOPPED: no employee has ID ' + MERGE + '. Nothing was changed.'); process.exit(1); }
if (emps.filter(e => e.employeeId === KEEP).length > 1 || emps.filter(e => e.employeeId === MERGE).length > 1) {
  console.log('STOPPED: one of these IDs is used by more than one Employees record. Nothing was changed. Tell Claude.'); process.exit(1);
}
const keepName = nameOf(keepEmp), dupName = nameOf(dupEmp);
console.log('\n  KEEP   ' + KEEP.padEnd(12) + keepName + '   logins: ' + (loginsFor(KEEP).join(', ') || 'none'));
console.log('  MERGE  ' + MERGE.padEnd(12) + dupName + '   logins: ' + (loginsFor(MERGE).join(', ') || 'none'));
console.log('  -> everything under ' + MERGE + ' moves to ' + KEEP + ' (' + keepName + '); ' + MERGE + "'s Employees record is switched off.\n");
if ((keepEmp.companyId || 'company_measuredi') !== (dupEmp.companyId || 'company_measuredi')) {
  console.log('  NOTE: the two records are in different companies (' + (keepEmp.companyId || 'company_measuredi') + ' / ' + (dupEmp.companyId || 'company_measuredi') +
    '). Sales records keep their OWN company; only the person changes.\n');
}

const re = wordRe([MERGE]);
const fixStr = s => {
  re.lastIndex = 0;
  return s.replace(re, (m, pre) => pre + KEEP);
};
const keyClashes = [];
function fix(v, path) {
  if (typeof v === 'string') return fixStr(v);
  if (!isPlain(v)) return v; // Timestamps, GeoPoints, numbers... untouched
  if (Array.isArray(v)) return v.map((x, i) => fix(x, path + '[' + i + ']'));
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (k === MERGE) {
      if (Object.prototype.hasOwnProperty.call(v, KEEP)) { keyClashes.push(path + '.' + k); continue; } // kept one wins
      out[KEEP] = fix(val, path + '.' + KEEP);
    } else out[k] = fix(val, path + '.' + k);
  }
  return out;
}
// In a record that mentioned the duplicate's ID, a text that is exactly the
// duplicate's name becomes the kept name (employeeName, bookedBy...).
function fixNames(v) {
  if (typeof v === 'string') return dupName && v.trim() === dupName ? keepName : v;
  if (!isPlain(v)) return v;
  if (Array.isArray(v)) return v.map(fixNames);
  const out = {};
  for (const [k, val] of Object.entries(v)) out[k] = fixNames(val);
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const PERIOD_FIELDS = ['date', 'attendanceDate', 'month', 'day', 'weekStart', 'planDate'];
const periodKey = d => { for (const f of PERIOD_FIELDS) if (typeof d[f] === 'string' && d[f]) return f + '=' + d[f]; return ''; };
const periods = {}; // col -> key -> {keep:[], merge:[]}

let writer = APPLY ? db.bulkWriter() : null, failed = 0, total = 0;
if (writer) writer.onWriteError(err => { failed++; console.log('  WRITE FAILED ' + err.documentRef.path + ': ' + err.message); return false; });
const perCol = {}, samples = {};
await walk((colId, doc) => {
  const data = doc.data();
  if (colId === 'employees' && doc.id === dupEmp.docId) return; // switched off below
  if (colId === 'employeePrivate' && doc.id === dupEmp.docId) return; // the duplicate's own HR details stay with it
  // Same-period entries under both IDs (reported only).
  if (data.employeeId === KEEP || data.employeeId === MERGE) {
    const pk = periodKey(data);
    if (pk) {
      const p = ((periods[colId] = periods[colId] || {})[pk] = periods[colId][pk] || { keep: [], merge: [] });
      p[data.employeeId === KEEP ? 'keep' : 'merge'].push(doc.id);
    }
  }
  re.lastIndex = 0;
  if (!idsIn(data, re, new Set()).size) return;
  const updates = [];
  for (const [k, val] of Object.entries(data)) {
    let nv = fixNames(fix(val, k));
    if (k === MERGE) {
      if (Object.prototype.hasOwnProperty.call(data, KEEP)) { keyClashes.push(colId + '/' + doc.id + '.' + k); updates.push(new FieldPath(k), FieldValue.delete()); }
      else updates.push(new FieldPath(KEEP), nv, new FieldPath(k), FieldValue.delete());
    } else if (!same(val, nv)) {
      updates.push(new FieldPath(k), nv);
      if (!samples[colId]) samples[colId] = doc.id + '.' + k + ': ' + JSON.stringify(val).slice(0, 50) + ' -> ' + JSON.stringify(nv).slice(0, 50);
    }
  }
  if (!updates.length) return;
  perCol[colId] = (perCol[colId] || 0) + 1;
  total++;
  if (writer) writer.update(doc.ref, ...updates);
}, async () => { if (writer) await writer.flush(); });

for (const [c, n] of Object.entries(perCol)) console.log(c.padEnd(28) + String(n).padStart(6) + ' record(s)   e.g. ' + samples[c]);
console.log('employees'.padEnd(28) + '     1 record    ' + MERGE + ' (' + dupName + ') switched off, marked "merged into ' + KEEP + '"');
if (writer) {
  writer.update(dupEmp.ref, { isActive: false, mergedInto: KEEP, mergedAt: new Date().toISOString() });
  await writer.close();
}

const overlaps = [];
for (const [c, keys] of Object.entries(periods)) for (const [k, p] of Object.entries(keys)) if (p.keep.length && p.merge.length) overlaps.push(c + '  ' + k + '  (' + p.keep.join(',') + ' + ' + p.merge.join(',') + ')');
if (overlaps.length) {
  console.log('\nSAME DAY / MONTH under both IDs (' + overlaps.length + ') - both entries are kept, check them in the app:');
  overlaps.slice(0, 40).forEach(l => console.log('  ' + l));
  if (overlaps.length > 40) console.log('  ... and ' + (overlaps.length - 40) + ' more');
}
if (keyClashes.length) {
  console.log('\nSettings stored under BOTH IDs - the ' + KEEP + ' one was kept (' + keyClashes.length + '):');
  keyClashes.slice(0, 20).forEach(l => console.log('  ' + l));
}
console.log('\n' + (APPLY ? 'CHANGED ' : 'WOULD CHANGE ') + total + ' record(s) + the duplicate Employees record.' + (failed ? '  ' + failed + ' FAILED - tell Claude.' : ''));
if (!APPLY) console.log('Nothing was written. If this looks right, run again with --apply');
else console.log('Done. Ask ' + keepName + ' to LOG OUT and log in again on every device.');
process.exit(0);
