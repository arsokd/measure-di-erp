// Counts the documents in every collection of a Firestore database.
// READ-ONLY: it never writes, edits or deletes anything.
// Used for the backup RESTORE DRILL (fde/10-safety-net.md): run it once on
// the live database and once on the restored copy, and compare the numbers.
//
// Run in Google Cloud Shell (signed in as the project owner):
//   node fde/tools/count-collections.mjs                 -> live database
//   node fde/tools/count-collections.mjs restore-drill   -> restored copy
//
// Uses Firestore "count" queries: about 1 read per 1,000 documents, so the
// whole run costs a few paise.
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.env.GOOGLE_CLOUD_PROJECT || 'measure-di-erp-e79e9';
const databaseId = process.argv[2] || '(default)';
const app = initializeApp({ credential: applicationDefault(), projectId });
const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);

const cols = await db.listCollections();
let total = 0;
console.log('Project: ' + projectId + '   Database: ' + databaseId);
for (const col of cols.sort((a, b) => a.id.localeCompare(b.id))) {
  const snap = await col.count().get();
  const n = snap.data().count;
  total += n;
  console.log(col.id.padEnd(32) + String(n).padStart(8));
}
console.log('TOTAL'.padEnd(32) + String(total).padStart(8) + '   (' + cols.length + ' collections)');
