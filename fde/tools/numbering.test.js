// Run from a scratch folder with firestore.rules + firebase.json (emulator port 8181):
//   STORE_JS=<repo>/js/store.js npx firebase emulators:exec --only firestore --project num-test-k30 "node numbering.test.js"
// Runs the app's REAL js/store.js (from the claude branch) on two fake
// devices against the LOCAL emulator with the real firestore.rules, and
// checks that two people saving a new quotation at the same moment get
// DIFFERENT numbers and nothing is overwritten. Never touches live data.
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const fs = require('fs');
const vm = require('vm');
const SRC = fs.readFileSync(process.env.STORE_JS, 'utf8');
let failures = 0;
const check = (cond, label) => { console.log((cond ? 'PASS ' : 'FAIL ') + label); if (!cond) failures++; };

// Objects made inside the vm are "foreign" to the Firestore SDK - hand it
// plain host-side copies (a browser has only one realm, so this is test-only).
const plain = v => JSON.parse(JSON.stringify(v));
function wrapDb(db) {
  const wrapDoc = ref => ({ id: ref.id, set: (d, o) => ref.set(plain(d), o ? plain(o) : undefined), get: () => ref.get(), _ref: ref });
  const wrapQuery = q => ({ where: (a, b, c) => wrapQuery(q.where(a, b, c)), limit: n => wrapQuery(q.limit(n)), get: () => q.get(), onSnapshot: () => () => {} });
  return {
    collection: name => { const c = db.collection(name); return Object.assign(wrapQuery(c), { doc: id => wrapDoc(c.doc(id)) }); },
    runTransaction: fn => db.runTransaction(t => fn({ get: r => t.get(r._ref), set: (r, d) => t.set(r._ref, plain(d)) })),
  };
}
function device(db, empId, online) {
  db = wrapDb(db);
  const ls = new Map();
  const sb = {
    console: { log() {}, warn: (...a) => process.env.DBG && console.log('WARN', ...a.map(String)), error: (...a) => process.env.DBG && console.log('ERR', ...a.map(String)), info() {} },
    localStorage: { getItem: k => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: k => ls.delete(k), clear: () => ls.clear() },
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    addEventListener() {}, removeEventListener() {},
    navigator: { onLine: online, userAgent: 'test' },
    document: { getElementById: () => null, querySelector: () => null, body: null, addEventListener() {} },
    escapeHtml: s => s,
  };
  sb.window = sb; sb.self = sb;
  vm.createContext(sb);
  vm.runInContext(SRC, sb);
  sb.db = db;
  sb.localStorage.setItem('employeeId', empId);
  const S = sb.RevOpsStore;
  S.showSyncWarningBanner = () => {};
  S.syncToGoogleSheet = () => {};
  return { S, sb };
}
const quote = (emp, cust) => ({ employeeId: emp, customerName: cust, status: 'Pending Approval', items: [{ p: cust + ' item', qty: 1 }] });
const opts = (start) => ({ numberField: 'quoteNumber', prefix: 'QT-2027-', startAt: start, idFor: n => n + '-R1' });

(async () => {
  const env = await initializeTestEnvironment({ projectId: 'num-test-k30',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8181 } });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await db.doc('users/uA').set({ role: 'staff', employeeId: 'E-100' });
    await db.doc('users/uB').set({ role: 'staff', employeeId: 'E-101' });
    await db.doc('users/uAdm').set({ role: 'admin', employeeId: 'E-001' });
    await db.doc('quotations/QT-2027-039-R1').set({ quoteNumber: 'QT-2027-039', employeeId: 'E-100', customerName: 'Existing Ltd' });
    // number 041 already used under a DIFFERENT id (e.g. an old offline save)
    await db.doc('quotations/QT-2027-041-R1-OFF-ZZZZ').set({ quoteNumber: 'QT-2027-041', employeeId: 'E-100', customerName: 'Old offline one' });
  });
  const all = async () => { let r; await env.withSecurityRulesDisabled(async c => { r = (await c.firestore().collection('quotations').get()).docs.map(d => ({ id: d.id, ...d.data() })); }); return r; };

  // 1) staff + staff, same moment, both devices think next = 040
  const A = device(env.authenticatedContext('uA').firestore(), 'E-100', true);
  const B = device(env.authenticatedContext('uB').firestore(), 'E-101', true);
  const [ra, rb] = await Promise.all([
    A.S.createNumberedRecord('quotations', quote('E-100', 'Customer of A'), opts(40)),
    B.S.createNumberedRecord('quotations', quote('E-101', 'Customer of B'), opts(40)),
  ]);
  check(ra.number !== rb.number, `staff+staff got different numbers (${ra.number}, ${rb.number})`);
  check(ra.synced && rb.synced, 'both saved to the shared database');
  check(![ra.number, rb.number].includes('QT-2027-041'), 'number already used under another id (041) was skipped');
  let docs = await all();
  check(docs.some(d => d.customerName === 'Customer of A') && docs.some(d => d.customerName === 'Customer of B'), 'both quotations exist in the database');
  check(docs.find(d => d.id === 'QT-2027-039-R1').customerName === 'Existing Ltd', 'existing quotation untouched');

  // 2) staff + ADMIN at the same moment (admin used to OVERWRITE)
  const C = device(env.authenticatedContext('uA').firestore(), 'E-100', true);
  const D = device(env.authenticatedContext('uAdm').firestore(), 'E-001', true);
  const [rc, rd] = await Promise.all([
    C.S.createNumberedRecord('quotations', quote('E-100', 'Customer of C'), opts(40)),
    D.S.createNumberedRecord('quotations', quote('E-001', 'Customer of Admin'), opts(40)),
  ]);
  docs = await all();
  check(rc.number !== rd.number, `staff+admin got different numbers (${rc.number}, ${rd.number})`);
  check(docs.find(d => d.quoteNumber === rc.number).customerName === 'Customer of C' && docs.find(d => d.quoteNumber === rd.number).customerName === 'Customer of Admin', 'nothing overwritten');
  const nums = docs.map(d => d.quoteNumber);
  check(new Set(nums).size === nums.length, `no duplicate numbers in database (${nums.sort().join(', ')})`);

  // 3) offline save: provisional id that can't collide, then confirm online
  const offDb = env.authenticatedContext('uB').firestore();
  const E = device(offDb, 'E-101', false);
  const taken = docs.map(d => parseInt(d.quoteNumber.slice(-3), 10)).sort((x, y) => y - x)[0];
  const re = await E.S.createNumberedRecord('quotations', quote('E-101', 'Offline customer'), opts(taken)); // device's list is stale -> guesses a used number
  check(re.provisional && /-OFF-/.test(re.record.id), `offline save got a provisional, unique id (${re.record.id})`);
  await new Promise(r => setTimeout(r, 1500));
  docs = await all();
  check(docs.filter(d => d.quoteNumber === re.number).length === 2, 'while provisional, the used number appears twice (expected, no overwrite)');
  E.sb.navigator.onLine = true;
  const rec = E.S.getCollection('quotations').find(r => r.id === re.record.id);
  if (rec) delete rec._syncFailed;
  const changes = await E.S.confirmProvisionalNumbers('quotations', 'quoteNumber', n => n.replace(/\d+$/, ''));
  docs = await all();
  const nums2 = docs.map(d => d.quoteNumber);
  check(changes.length === 1 && new Set(nums2).size === nums2.length, `back online it was renumbered ${changes[0] && changes[0].from} -> ${changes[0] && changes[0].to}; no duplicates left`);
  check(docs.find(d => d.id === re.record.id).customerName === 'Offline customer', 'offline quotation kept (same id, new number)');

  // 4) year helpers
  check(A.S.docNumberYear(new Date(2027, 0, 1)) === '2027', 'number year on 1 Jan 2027 = 2027');
  check(A.S.docNumberFinancialYear(new Date(2027, 2, 31)) === '2026-27' && A.S.docNumberFinancialYear(new Date(2027, 3, 1)) === '2027-28', 'invoice FY switches on 1 Apr 2027');

  // 5) 10 people (whole sales team) at once all guess the same number
  const devs = [...Array(10).keys()].map(() => device(env.authenticatedContext('uAdm').firestore(), 'E-001', true));
  const many = await Promise.all(devs.map((d, i) => d.S.createNumberedRecord('quotations', quote('E-001', 'Rush ' + i), opts(40))));
  const prov = many.filter(r => r.provisional).length;
  for (const d of devs) { d.S.getCollection('quotations').forEach(r => delete r._syncFailed); await d.S.confirmProvisionalNumbers('quotations', 'quoteNumber', n => n.replace(/\d+$/, '')); }
  docs = await all();
  const nums3 = docs.map(d => d.quoteNumber);
  check(docs.filter(d => /^Rush /.test(d.customerName)).length === 10 && new Set(nums3).size === nums3.length, `10 people at once: all 10 saved, all numbers unique (${prov} needed the back-up path)`);

  // 6) LEADS (B3, 2026-12-28): two staff save a new lead at once, an old
  // random-numbered lead (LD-2027-5000) already exists -> unique numbers,
  // continuing after the highest one, nothing overwritten.
  await env.withSecurityRulesDisabled(async c => {
    await c.firestore().doc('leads/lea_old').set({ leadNumber: 'LD-2027-5000', employeeId: 'E-100', customerName: 'Old random lead' });
  });
  const lead = (emp, cust) => ({ employeeId: emp, customerName: cust, status: 'New', stage: 'New' });
  const lopts = (start) => ({ numberField: 'leadNumber', prefix: 'LD-2027-', startAt: start, startFromHighest: true, idFor: n => 'lead_' + n });
  const L1 = device(env.authenticatedContext('uA').firestore(), 'E-100', true);
  const L2 = device(env.authenticatedContext('uB').firestore(), 'E-101', true);
  const [la, lb] = await Promise.all([
    L1.S.createNumberedRecord('leads', lead('E-100', 'Lead of A'), lopts(1)),
    L2.S.createNumberedRecord('leads', lead('E-101', 'Lead of B'), lopts(1)),
  ]);
  let ldocs; await env.withSecurityRulesDisabled(async c => { ldocs = (await c.firestore().collection('leads').get()).docs.map(d => ({ id: d.id, ...d.data() })); });
  const lnums = ldocs.map(d => d.leadNumber);
  check(la.number !== lb.number && la.synced && lb.synced, `two staff saving a lead at once got different numbers (${la.number}, ${lb.number})`);
  check(new Set(lnums).size === lnums.length && ldocs.length === 3 && [la.number, lb.number].sort().join() === 'LD-2027-5001,LD-2027-5002', `no duplicate lead numbers, nothing overwritten (${lnums.sort().join(', ')})`);

  await env.cleanup();
  console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
