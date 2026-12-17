// Lists every Firebase login and whether it has a users/{uid} record.
// READ-ONLY: never writes, edits or deletes anything.
//
// Why: since the 2026-12-17 rules (FDE Round 2), a login WITHOUT a users
// record can no longer read or save anything (this blocks strangers who
// make themselves a login). Every real employee must therefore have one.
// Run this BEFORE deploying those rules to a project; anyone listed under
// "MISSING" must be re-saved by an Admin on the Employees page (open the
// person -> Save) or get a fresh "Create Login" on My Team.
//
// Google Cloud Shell, inside the repo folder:
//   npm install --no-save firebase-admin
//   node fde/tools/check-user-records.mjs                       (live)
//   node fde/tools/check-user-records.mjs measure-di-erp-demo   (demo)
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const projectId = process.argv[2] || 'measure-di-erp-e79e9';
const app = initializeApp({ credential: applicationDefault(), projectId });
const auth = getAuth(app);
const db = getFirestore(app);

const logins = [];
let pageToken;
do {
  const page = await auth.listUsers(1000, pageToken);
  logins.push(...page.users);
  pageToken = page.pageToken;
} while (pageToken);

const ok = [];
const missing = [];
for (const u of logins) {
  const snap = await db.collection('users').doc(u.uid).get();
  const label = (u.email || u.uid) + (u.disabled ? '  (login disabled)' : '');
  if (snap.exists) ok.push(label + '  role=' + (snap.data().role || '?'));
  else missing.push(label + '  last sign-in: ' + (u.metadata.lastSignInTime || 'never'));
}
console.log('Project: ' + projectId + '   Logins: ' + logins.length);
console.log('\nHAVE a users record (' + ok.length + '):');
ok.sort().forEach((l) => console.log('  ' + l));
console.log('\nMISSING a users record (' + missing.length + ') - would lose access:');
missing.sort().forEach((l) => console.log('  ' + l));
if (!missing.length) console.log('  none - safe to deploy the rules.');
