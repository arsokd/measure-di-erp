// Permanently deletes specific DUMMY quotations and leads, by their numbers
// (owner's request 2026-12-24: test records made "for dummy purpose").
//
// SAFE BY DEFAULT - a plain run only PREVIEWS (reads, writes nothing):
//   node fde/tools/delete-dummy-records.mjs --quotes "QT-2026-038,QT-2026-036" --leads "LD-2026-6048,187"
//   ... same line + --apply                       -> really delete
//   (add --project measure-di-erp-demo to use the DEMO database instead)
//
// What it deletes, and ONLY this:
//   - every quotation record whose quoteNumber is in --quotes (all
//     revisions: QT-2026-038-R1, -R2 ... are separate records);
//   - every lead whose leadNumber (or record id) is in --leads.
// What it only REPORTS (never deletes): near-matches for a number that was
// not found exactly, other quotations still linked to a deleted lead, and
// orders / invoices / AMC records linked to anything being deleted - so the
// owner can decide about those separately.
// One auditLogs entry is written per run (--apply), like the app's own
// "Delete Leads by Number" tool. Reads only a few small fields per record
// (quotations hold attached files and are slow to read in full).
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
function arg(name) { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] || '') : ''; }
const list = s => s.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
const QUOTES = list(arg('--quotes'));
const LEADS = list(arg('--leads'));
const projectId = arg('--project') || process.env.GOOGLE_CLOUD_PROJECT || 'measure-di-erp-e79e9';
if (!QUOTES.length && !LEADS.length) {
  console.log('Nothing asked for. Use --quotes "QT-...,QT-..." and/or --leads "LD-...,187"');
  process.exit(1);
}

const db = getFirestore(initializeApp({ credential: applicationDefault(), projectId }));
const low = s => String(s == null ? '' : s).trim().toLowerCase();
const pad = (s, n) => String(s == null ? '' : s).slice(0, n).padEnd(n);

console.log('Project: ' + projectId + '   Mode: ' + (APPLY ? 'APPLY (deleting)' : 'PREVIEW (nothing is deleted)'));

async function readFields(col, fields) {
  try { return (await db.collection(col).select(...fields).get()).docs; }
  catch (e) { console.log('  (could not read ' + col + ': ' + e.message + ')'); return []; }
}

// ---- 1. Quotations ---------------------------------------------------------
const qDocs = await readFields('quotations', ['quoteNumber', 'revision', 'leadId', 'customerName', 'status', 'createdDate']);
const qDel = [];
console.log('\nQUOTATIONS asked for:');
for (const want of QUOTES) {
  const hits = qDocs.filter(d => low(d.get('quoteNumber')) === low(want) || low(d.id) === low(want));
  if (!hits.length) {
    const near = qDocs.filter(d => low(d.get('quoteNumber')).includes(low(want)) || low(d.id).includes(low(want))).slice(0, 5);
    console.log('  ' + pad(want, 18) + ' NOT FOUND - skipped' + (near.length ? '   (similar: ' + near.map(d => d.get('quoteNumber') || d.id).join(', ') + ')' : ''));
    continue;
  }
  for (const d of hits) {
    qDel.push(d);
    console.log('  ' + pad(want, 18) + ' -> record ' + pad(d.id, 24) + pad(d.get('customerName'), 30) + ' status ' + (d.get('status') || '-') + ', created ' + (d.get('createdDate') || '-'));
  }
}

// ---- 2. Leads ---------------------------------------------------------------
const lDocs = await readFields('leads', ['leadNumber', 'customerName', 'stage', 'createdDate', 'companyId']);
const lDel = [];
console.log('\nLEADS asked for:');
for (const want of LEADS) {
  const hits = lDocs.filter(d => low(d.get('leadNumber')) === low(want) || low(d.id) === low(want));
  if (!hits.length) {
    const near = lDocs.filter(d => {
      const n = low(d.get('leadNumber'));
      return n.endsWith('-' + low(want)) || n.endsWith(low(want)) || low(d.id).endsWith(low(want));
    }).slice(0, 6);
    console.log('  ' + pad(want, 18) + ' NOT FOUND exactly - skipped' + (near.length ? '\n' + near.map(d => '       similar: ' + pad(d.get('leadNumber') || '(no number)', 20) + ' record ' + pad(d.id, 22) + (d.get('customerName') || '')).join('\n') : ''));
    continue;
  }
  for (const d of hits) {
    lDel.push(d);
    console.log('  ' + pad(want, 18) + ' -> record ' + pad(d.id, 24) + pad(d.get('customerName'), 30) + ' stage ' + (d.get('stage') || '-') + ', created ' + (d.get('createdDate') || '-'));
  }
}

// ---- 3. Linked records (REPORT ONLY) -----------------------------------------
const qKeys = new Set(qDel.flatMap(d => [low(d.id), low(d.get('quoteNumber'))]).filter(Boolean));
const lKeys = new Set(lDel.flatMap(d => [low(d.id), low(d.get('leadNumber'))]).filter(Boolean));
const qDelIds = new Set(qDel.map(d => d.id));
const warnings = [];
for (const d of qDocs) {
  if (!qDelIds.has(d.id) && lKeys.has(low(d.get('leadId')))) {
    warnings.push('quotation ' + (d.get('quoteNumber') || d.id) + ' (' + d.id + ', ' + (d.get('customerName') || '') + ') belongs to a lead being deleted, but is NOT in your list');
  }
}
const orderKeys = new Set();
for (const col of ['orders', 'amcOrders']) {
  for (const d of await readFields(col, ['quotationId', 'quoteId', 'leadId', 'poNumber', 'customerName', 'status'])) {
    if (qKeys.has(low(d.get('quotationId'))) || qKeys.has(low(d.get('quoteId'))) || lKeys.has(low(d.get('leadId')))) {
      orderKeys.add(low(d.id));
      warnings.push(col + ' record ' + d.id + ' (PO ' + (d.get('poNumber') || '-') + ', ' + (d.get('customerName') || '') + ', ' + (d.get('status') || '') + ') is linked - it would stay and still count as revenue');
    }
  }
}
for (const col of ['invoices', 'amcInvoices', 'amcQuotations', 'amcContracts']) {
  for (const d of await readFields(col, ['quotationId', 'quoteId', 'leadId', 'orderId', 'invoiceNumber', 'customerName'])) {
    if (qKeys.has(low(d.get('quotationId'))) || qKeys.has(low(d.get('quoteId'))) || lKeys.has(low(d.get('leadId'))) || orderKeys.has(low(d.get('orderId')))) {
      warnings.push(col + ' record ' + d.id + ' (' + (d.get('invoiceNumber') || '') + ' ' + (d.get('customerName') || '') + ') is linked - it would stay');
    }
  }
}
console.log('\nLINKED RECORDS (not deleted by this tool):');
console.log(warnings.length ? warnings.map(w => '  ! ' + w).join('\n') : '  none - nothing else points to these records.');

// ---- 4. Delete -------------------------------------------------------------
console.log('\n' + (APPLY ? 'DELETING ' : 'WOULD DELETE ') + qDel.length + ' quotation record(s) and ' + lDel.length + ' lead(s).');
if (!APPLY) {
  console.log('Nothing was deleted. If the list above is right, run the SAME command again with --apply at the end.');
  process.exit(0);
}
let failed = 0;
for (const d of [...qDel, ...lDel]) {
  try { await d.ref.delete(); console.log('  deleted ' + d.ref.path); }
  catch (e) { failed++; console.log('  FAILED ' + d.ref.path + ': ' + e.message); }
}
const now = new Date();
const auditId = 'audit_' + now.getTime() + '_cs' + Math.random().toString(36).slice(2, 6);
await db.collection('auditLogs').doc(auditId).set({
  id: auditId,
  timestamp: now.toISOString(),
  formattedDate: now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
  employeeId: 'CLOUD-SHELL',
  employeeName: 'Owner (Cloud Shell tool)',
  employeeRole: 'super_admin',
  module: 'Quotations / Leads',
  docId: [...qDel.map(d => d.get('quoteNumber') || d.id), ...lDel.map(d => d.get('leadNumber') || d.id)].join(', ').slice(0, 900),
  action: 'DELETE',
  summary: 'Permanently deleted dummy records from Cloud Shell: ' + qDel.length + ' quotation record(s) (' + [...new Set(qDel.map(d => d.get('quoteNumber') || d.id))].join(', ') + ') and ' + lDel.length + ' lead(s) (' + lDel.map(d => d.get('leadNumber') || d.id).join(', ') + ').',
  oldValue: null,
  newValue: null
}).catch(e => console.log('  (audit entry not written: ' + e.message + ')'));
console.log('\nDone.' + (failed ? ' ' + failed + ' FAILED - tell Claude.' : ' Ask the team to reopen the app (F5) - the records disappear from every screen.'));
