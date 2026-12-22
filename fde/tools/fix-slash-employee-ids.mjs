// Replaces "/" with "-" in every Employee ID (e.g. "AT/017" -> "AT-017"),
// EVERYWHERE that ID is stored, in one go (owner's request 2026-12-22).
//
// Why: Firestore cannot use "/" inside a record id, which broke Send Client
// for "AT/..." staff. An Employee ID sits on every linked record (attendance,
// DWM, leads, quotations, expenses, KRA, reports-to, approvals, the login's
// users/{uid} record...), so it must change everywhere at once or that
// person loses their history/access.
//
// SAFE BY DEFAULT - a plain run only PREVIEWS (reads, writes nothing):
//   node fde/tools/fix-slash-employee-ids.mjs                 -> preview
//   node fde/tools/fix-slash-employee-ids.mjs --apply         -> make the changes
//   (add --project measure-di-erp-demo to try it on the DEMO database first)
//
// What it changes: any text value that IS an old ID ("AT/017"), or contains
// it as a separate word ("plan_AT/017_2026-12", "Subha (AT/017)"), in any
// field, list or sub-field; and map keys equal to an old ID. Record ids are
// never touched (they can't contain "/"). auditLogs are left as they are:
// they are the history of what happened.
// Cost: reads every document once (live: a few thousand reads = paise).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldPath, FieldValue } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const pIdx = args.indexOf('--project');
const projectId = pIdx >= 0 ? args[pIdx + 1] : (process.env.GOOGLE_CLOUD_PROJECT || 'measure-di-erp-e79e9');
const SKIP = new Set(['auditLogs']);
const PAGE = 25; // small: some sections hold photos/PDFs inside records

const app = initializeApp({ credential: applicationDefault(), projectId });
const db = getFirestore(app);

console.log('Project: ' + projectId + '   Mode: ' + (APPLY ? 'APPLY (writing changes)' : 'PREVIEW (nothing is written)'));

// 1. Which Employee IDs contain "/"?
const empSnap = await db.collection('employees').get();
const allIds = new Set(empSnap.docs.map(d => String(d.data().employeeId || '')));
const map = new Map();
for (const d of empSnap.docs) {
  const id = String(d.data().employeeId || '');
  if (id.includes('/')) map.set(id, id.replace(/\//g, '-'));
}
if (!map.size) { console.log('No Employee ID contains "/". Nothing to do.'); process.exit(0); }
console.log('\nEmployee IDs to change:');
let clash = false;
for (const [o, n] of map) {
  const who = empSnap.docs.find(d => d.data().employeeId === o).data();
  const taken = allIds.has(n);
  if (taken) clash = true;
  console.log('  ' + o.padEnd(14) + ' -> ' + n.padEnd(14) + (who.fullName || who.name || '') + (taken ? '   !! ' + n + ' ALREADY BELONGS TO SOMEONE ELSE' : ''));
}
if (clash) { console.log('\nSTOPPED: a new ID is already in use. Nothing was changed. Tell Claude which person is which.'); process.exit(1); }

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const olds = [...map.keys()].sort((a, b) => b.length - a.length);
// "Separate word": not glued to another letter/digit on either side.
const re = new RegExp('(^|[^A-Za-z0-9])(' + olds.map(esc).join('|') + ')(?![A-Za-z0-9])', 'g');
const fixStr = s => s.replace(re, (m, pre, id) => pre + map.get(id));
const isPlain = v => v && typeof v === 'object' && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);

function fix(v) {
  if (typeof v === 'string') return fixStr(v);
  if (!isPlain(v)) return v; // Timestamps, GeoPoints, numbers... untouched
  if (Array.isArray(v)) return v.map(fix);
  const out = {};
  for (const [k, val] of Object.entries(v)) out[map.has(k) ? map.get(k) : k] = fix(val);
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 2. Walk every collection.
const cols = (await db.listCollections()).sort((a, b) => a.id.localeCompare(b.id));
let totalDocs = 0, writer = APPLY ? db.bulkWriter() : null, failed = 0;
if (writer) writer.onWriteError(err => { failed++; console.log('  WRITE FAILED ' + err.documentRef.path + ': ' + err.message); return false; });
console.log('');
for (const col of cols) {
  if (SKIP.has(col.id)) { console.log(col.id.padEnd(32) + '  skipped (history log)'); continue; }
  // Read in small pages (a big section read in one go looked frozen for
  // 10+ minutes, 2026-12-22) and show progress so it never looks stuck.
  let n = 0, sample = '', seen = 0, last = null;
  for (;;) {
  let q = col.orderBy(FieldPath.documentId()).limit(PAGE);
  if (last) q = q.startAfter(last);
  // Name the section BEFORE reading, so a slow one is visible by name.
  process.stdout.write('\r  reading ' + col.id + ' ... ' + seen + ' records so far   ');
  const snap = await q.get();
  if (snap.empty) break;
  last = snap.docs[snap.docs.length - 1];
  seen += snap.size;
  for (const doc of snap.docs) {
    const data = doc.data();
    const updates = [];
    for (const [k, val] of Object.entries(data)) {
      const nv = fix(val);
      const nk = map.has(k) ? map.get(k) : k;
      if (nk !== k) { updates.push(new FieldPath(nk), nv, new FieldPath(k), FieldValue.delete()); }
      else if (!same(val, nv)) { updates.push(new FieldPath(k), nv); if (!sample) sample = doc.id + '.' + k + ': ' + JSON.stringify(val).slice(0, 60) + ' -> ' + JSON.stringify(nv).slice(0, 60); }
    }
    if (updates.length) { n++; if (writer) writer.update(doc.ref, ...updates); }
  }
  if (snap.size < PAGE) break;
  }
  process.stdout.write('\r' + ' '.repeat(90) + '\r');
  totalDocs += n;
  if (n) console.log(col.id.padEnd(32) + String(n).padStart(6) + ' record(s)   e.g. ' + sample);
}
if (writer) await writer.close();
console.log('\n' + (APPLY ? 'CHANGED ' : 'WOULD CHANGE ') + totalDocs + ' record(s) in total.' + (failed ? '  ' + failed + ' FAILED - tell Claude.' : ''));
if (!APPLY) console.log('Nothing was written. If this looks right, run again with --apply');
else console.log('Done. Ask these staff to LOG OUT and log in again on every device.');
