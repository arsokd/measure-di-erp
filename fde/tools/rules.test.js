// Security-rules check (FDE Round 2, 2026-12-17). Runs ONLY against a local
// emulator - never the live database. From a scratch folder holding a copy of
// firestore.rules + a firebase.json with the firestore emulator on port 8181:
//   npm i --legacy-peer-deps firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
//   npx firebase emulators:exec --only firestore --project rules-test-k30 "node rules.test.js"
// Every line must print PASS (OPEN = a known S2 item not fixed yet; see
// fde/01-security-audit.md Round 2). Any FAIL = a security regression.
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const fs = require('fs');
const firebase = require('firebase/compat/app'); require('firebase/compat/firestore');
const results = [];
async function check(name, expect, fn) {
  let ok;
  try { await fn(); ok = true; } catch (e) { ok = false; }
  const pass = (expect === 'allow') === ok;
  results.push({ name, expect, got: ok ? 'allowed' : 'blocked', pass });
}
(async () => {
  const env = await initializeTestEnvironment({ projectId: 'rules-test-k30',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8181 } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/u_staff').set({ role: 'staff', employeeId: 'E-010' });
    await db.doc('users/u_staff2').set({ role: 'staff', employeeId: 'E-011' });
    await db.doc('users/u_admin').set({ role: 'admin', employeeId: 'E-001' });
    await db.doc('employees/E-011').set({ name: 'Other', panNumber: 'ABCDE1234F', accountNumber: '99887766' });
    await db.doc('payroll/p11').set({ employeeId: 'E-011', net: 50000 });
    await db.doc('leads/l11').set({ employeeId: 'E-011', name: 'Lead of other' });
    await db.doc('leads/l10').set({ employeeId: 'E-010', name: 'Own lead' });
    await db.doc('quotations/q10').set({ employeeId: 'E-010', status: 'Pending Approval', discountPct: 30 });
    await db.doc('auditLogs/a1').set({ action: 'x' });
    await db.doc('activeSessions/u_staff2').set({ token: 't' });
  });
  const staff = env.authenticatedContext('u_staff').firestore();
  const admin = env.authenticatedContext('u_admin').firestore();
  const anon = env.unauthenticatedContext().firestore();

  await check('Logged-out visitor cannot read leads', 'block', () => anon.doc('leads/l10').get());
  await check('Unknown collection blocked even for admin', 'block', () => admin.doc('randomThing/x').set({ a: 1 }));
  await check('Staff cannot create a lead in another person\'s name', 'block', () => staff.doc('leads/new1').set({ employeeId: 'E-011' }));
  await check('Staff can create own lead', 'allow', () => staff.doc('leads/new2').set({ employeeId: 'E-010' }));
  await check('Staff cannot edit another person\'s lead', 'block', () => staff.doc('leads/l11').update({ name: 'x' }));
  await check('Staff cannot delete even own lead', 'block', () => staff.doc('leads/l10').delete());
  await check('Staff cannot read a colleague\'s payroll', 'block', () => staff.doc('payroll/p11').get());
  await check('Staff cannot edit Master Data', 'block', () => staff.doc('productsMaster/x').set({ a: 1 }));
  await check('Staff cannot edit Knowledge Centre content', 'block', () => staff.doc('knowledgeCentre/x').set({ a: 1 }));
  await check('Staff can tick own induction item', 'allow', () => staff.doc('knowledgeAcks/k1').set({ employeeId: 'E-010' }));
  await check('Staff cannot alter audit history', 'block', () => staff.doc('auditLogs/a1').update({ action: 'y' }));
  await check('Staff cannot touch a colleague\'s login session', 'block', () => staff.doc('activeSessions/u_staff2').set({ token: 'evil' }));
  await check('Staff cannot write a colleague\'s users record', 'block', () => staff.doc('users/u_staff2').set({ role: 'super_admin' }, { merge: true }));
  // --- Super Admin hole + strangers (fixed 2026-12-17) ---
  const stranger = env.authenticatedContext('u_stranger').firestore();
  await check('Staff can still update a harmless field on own users record', 'allow', () => staff.doc('users/u_staff').set({ lastSeenNote: 'x' }, { merge: true }));
  await check('Staff re-saving own users record with the SAME role is fine', 'allow', () => staff.doc('users/u_staff').set({ role: 'staff', employeeId: 'E-010' }, { merge: true }));
  await check('Stranger login (no users record) cannot read leads', 'block', () => stranger.doc('leads/l10').get());
  await check('Stranger login cannot read employees', 'block', () => stranger.doc('employees/E-011').get());
  await check('Stranger login cannot create own users record', 'block', () => stranger.doc('users/u_stranger').set({ role: 'super_admin', employeeId: 'E-001' }));
  await check('Stranger login may read own (missing) users record at login', 'allow', () => stranger.doc('users/u_stranger').get());
  await check('Stranger login may write own session token (login flow)', 'allow', () => stranger.doc('activeSessions/u_stranger').set({ token: 't' }));
  await check('Admin can create a users record (Create Login)', 'allow', () => admin.doc('users/u_new').set({ role: 'staff', employeeId: 'E-020' }));
  await check('Admin can change a person\'s role (Employees page)', 'allow', () => admin.doc('users/u_staff2').set({ role: 'manager', isPrimaryApprover: true }, { merge: true }));
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.firestore().doc('users/u_staff2').set({ role: 'staff', employeeId: 'E-011' }); });
  // --- the suspected holes ---
  await check('Staff cannot promote self to Super Admin', 'block', () => staff.doc('users/u_staff').set({ role: 'super_admin' }, { merge: true }));
  await check('Staff cannot give self Director / Finance Head flags', 'block', () => staff.doc('users/u_staff').set({ isDirector: true, isFinanceHead: true }, { merge: true }));
  await check('Staff cannot change own employee ID to a colleague\'s', 'block', () => staff.doc('users/u_staff').set({ employeeId: 'E-011' }, { merge: true }));
  // --- Round 3 (2026-12-27): self-approval + private employee details ---
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.doc('users/u_appr').set({ role: 'manager', employeeId: 'E-030', isPrimaryApprover: true });
    await db.doc('users/u_mgr').set({ role: 'manager', employeeId: 'E-031' });
    await db.doc('quotations/q11').set({ employeeId: 'E-011', status: 'Pending Approval' });
    await db.doc('quotations/q12').set({ employeeId: 'E-010', status: 'Approved', primaryApprovedBy: 'Appr' });
    await db.doc('employeePrivate/E-011').set({ employeeId: 'E-011', panNumber: 'ABCDE1234F', accountNumber: '99887766' });
    await db.doc('employeePrivate/E-010').set({ employeeId: 'E-010', panNumber: 'PQRSX1234Z' });
    await db.doc('employees/E-012').set({ fullName: 'Clean record', email: 'x@example.com' });
  });
  const appr = env.authenticatedContext('u_appr').firestore();
  const mgr = env.authenticatedContext('u_mgr').firestore();
  await check('Staff cannot self-approve own discounted quotation', 'block', () => staff.doc('quotations/q10').update({ status: 'Approved' }));
  await check('Staff cannot mark own pending quotation Sent to Customer', 'block', () => staff.doc('quotations/q10').update({ status: 'Sent to Customer' }));
  await check('Staff cannot write the approver sign-off fields', 'block', () => staff.doc('quotations/q10').update({ primaryApprovedBy: 'Me' }));
  await check('Staff cannot create a quotation already Approved', 'block', () => staff.doc('quotations/qn1').set({ employeeId: 'E-010', status: 'Approved' }));
  await check('Staff can create own quotation for approval', 'allow', () => staff.doc('quotations/qn2').set({ employeeId: 'E-010', status: 'Pending Approval' }));
  await check('Staff can edit own pending quotation (stays pending)', 'allow', () => staff.doc('quotations/q10').update({ status: 'Pending Approval', customerName: 'Edited' }));
  await check('Staff can send own APPROVED quotation to the customer', 'allow', () => staff.doc('quotations/q12').update({ status: 'Sent to Customer' }));
  await check('Staff can mark own quotation Lost', 'allow', () => staff.doc('quotations/q10').update({ status: 'Lost', lostReason: 'Price' }));
  await check('Primary Approver (manager) can approve a colleague\'s quotation', 'allow', () => appr.doc('quotations/q11').update({ status: 'Approved', primaryApprovedBy: 'Appr' }));
  await check('Primary Approver can create own quotation auto-approved', 'allow', () => appr.doc('quotations/qn3').set({ employeeId: 'E-030', status: 'Approved' }));
  await check('Manager without approver tick cannot approve a colleague\'s quotation', 'block', () => mgr.doc('quotations/q10').update({ status: 'Approved' }));
  await check('Admin can approve', 'allow', () => admin.doc('quotations/qn2').update({ status: 'Approved' }));
  await check('Staff can still read the employee list (names/emails)', 'allow', () => staff.doc('employees/E-011').get());
  await check('Staff cannot read colleagues\' PAN / bank account (employeePrivate)', 'block', () => staff.doc('employeePrivate/E-011').get());
  await check('Staff can read OWN private details (payslip)', 'allow', () => staff.doc('employeePrivate/E-010').get());
  await check('Staff cannot list everyone\'s private details', 'block', () => staff.collection('employeePrivate').get());
  await check('Staff can list own private details (filtered)', 'allow', () => staff.collection('employeePrivate').where('employeeId', '==', 'E-010').get());
  await check('Staff cannot write private details', 'block', () => staff.doc('employeePrivate/E-010').set({ employeeId: 'E-010', monthlyCtc: 999999 }));
  await check('Admin can read and write private details', 'allow', async () => { await admin.doc('employeePrivate/E-011').get(); await admin.doc('employeePrivate/E-011').set({ panNumber: 'NEWPN1234X' }, { merge: true }); });
  await check('Admin cannot put PAN back into the open employee list', 'block', () => admin.doc('employees/E-012').set({ panNumber: 'ABCDE1234F' }, { merge: true }));
  await check('Admin cannot create an employee with bank details in the open list', 'block', () => admin.doc('employees/E-013').set({ fullName: 'New', accountNumber: '1234' }));
  await check('Admin can edit a clean employee record', 'allow', () => admin.doc('employees/E-012').set({ mobile: '9876543210' }, { merge: true }));
  await check('Admin can still edit an OLD record that holds PAN (before the move)', 'allow', () => admin.doc('employees/E-011').set({ mobile: '9876500000' }, { merge: true }));
  await check('Admin can move fields out of an old record (delete them)', 'allow', () => admin.doc('employees/E-011').update({ panNumber: firebase.firestore.FieldValue.delete(), accountNumber: firebase.firestore.FieldValue.delete() }));
  // escalation chain proof: after self-promotion, staff can delete a colleague's lead
  await env.withSecurityRulesDisabled(async (ctx) => { await ctx.firestore().doc('users/u_staff').set({ role: 'staff', employeeId: 'E-010' }); });
  let chain = false;
  try { await staff.doc('users/u_staff').set({ role: 'super_admin' }, { merge: true }); await staff.doc('leads/l11').delete(); await staff.doc('payroll/p11').get(); chain = true; } catch (e) {}
  results.push({ name: 'CHAIN: staff self-promotes, then deletes a colleague\'s lead and reads their payroll', expect: 'block', got: chain ? 'allowed' : 'blocked', pass: !chain });
  await env.cleanup();
  fs.writeFileSync('results.json', JSON.stringify(results, null, 1));
  results.forEach(r => console.log((r.pass ? 'PASS ' : (r.name.indexOf('KNOWN-OPEN') === 0 ? 'OPEN ' : 'FAIL ')) + r.name + ' -> ' + r.got));
  if (results.some(r => !r.pass && r.name.indexOf('KNOWN-OPEN') !== 0)) process.exitCode = 1;
})().catch(e => { console.error(e); process.exit(1); });
