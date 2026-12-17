// Security-rules check (FDE Round 2, 2026-12-17). Runs ONLY against a local
// emulator - never the live database. From a scratch folder holding a copy of
// firestore.rules + a firebase.json with the firestore emulator on port 8181:
//   npm i --legacy-peer-deps firebase-tools@13 @firebase/rules-unit-testing@3 firebase@10
//   npx firebase emulators:exec --only firestore --project rules-test-k30 "node rules.test.js"
// Every line must print PASS (OPEN = a known S2 item not fixed yet; see
// fde/01-security-audit.md Round 2). Any FAIL = a security regression.
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const fs = require('fs');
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
  await check('KNOWN-OPEN S2: Staff cannot self-approve own discounted quotation', 'block', () => staff.doc('quotations/q10').update({ status: 'Approved' }));
  await check('KNOWN-OPEN S2: Staff cannot read colleagues\' PAN / bank account (employees)', 'block', () => staff.doc('employees/E-011').get());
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
