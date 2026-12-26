// LOAD + RACE test - LOCAL EMULATOR ONLY (never live). Real firestore.rules.
// A) 9:30 rush: 50 staff punch in, write DWM, add a lead, log a follow-up,
//    all within ~10 s.  B) two salespeople save a NEW quotation in the same
//    second (app numbering = highest number on the device + 1).
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');
const fs = require('fs');
const N = 50;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0;
(async () => {
  const env = await initializeTestEnvironment({ projectId: 'load-test-k30',
    firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8181 } });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (let i = 0; i < N; i++) await db.doc(`users/u${i}`).set({ role: 'staff', employeeId: `E-${100 + i}` });
    await db.doc('users/uadmin').set({ role: 'admin', employeeId: 'E-001' });
    await db.doc('quotations/QT-2026-039-R1').set({ quoteNumber: 'QT-2026-039', employeeId: 'E-100', customerName: 'Existing Ltd' });
  });

  // ---------- A) morning rush ----------
  const lat = [], errs = {};
  const op = async (name, fn) => { const t = Date.now(); try { await fn(); lat.push(Date.now() - t); } catch (e) { errs[name] = (errs[name] || 0) + 1; } };
  const t0 = Date.now();
  await Promise.all([...Array(N).keys()].map(async i => {
    await sleep(Math.random() * 10000);
    const db = env.authenticatedContext(`u${i}`).firestore();
    const emp = `E-${100 + i}`, day = '2026-12-28';
    await op('session', () => db.doc(`activeSessions/u${i}`).set({ token: 't' + i, at: Date.now() }));
    await op('lastActive', () => db.doc(`userActivity/${emp}`).set({ employeeId: emp, lastActive: Date.now() }));
    await op('punchIn', () => db.doc(`attendance/att_${emp}_${day}`).set({ employeeId: emp, date: day, punchIn: '09:2' + (i % 10) }));
    for (let k = 0; k < 3; k++) await op('dwm', () => db.doc(`dwmActivities/dwm_${emp}_${day}_${k}`).set({ employeeId: emp, date: day, status: 'Planned' }));
    const lid = `lead_${Date.now()}_${i}`;
    await op('newLead', () => db.doc(`leads/${lid}`).set({ employeeId: emp, customerName: 'Cust ' + i, stage: 'Contacted' }));
    await op('followUp', () => db.doc(`leads/${lid}`).set({ followUps: [{ note: 'called', loggedAt: new Date().toISOString() }] }, { merge: true }));
    await op('readLeads', () => db.collection('leads').where('employeeId', '==', emp).get());
  }));
  const wall = Date.now() - t0;
  const total = lat.length + Object.values(errs).reduce((a, b) => a + b, 0);
  console.log(`A) MORNING RUSH: ${N} users, ${total} saves/reads in ${(wall / 1000).toFixed(1)} s`);
  console.log(`   ok=${lat.length} failed=${JSON.stringify(errs)}  median=${pct(lat, 0.5)} ms  95%=${pct(lat, 0.95)} ms  slowest=${pct(lat, 1)} ms`);
  const chk = env.unauthenticatedContext && null;
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    const a = await db.collection('attendance').get(), d = await db.collection('dwmActivities').get(), l = await db.collection('leads').get();
    console.log(`   stored: attendance=${a.size}/${N}  dwm=${d.size}/${N * 3}  leads=${l.size}/${N}  leads with follow-up=${l.docs.filter(x => (x.data().followUps || []).length).length}`);
  });

  // ---------- B) same-second quotation numbering ----------
  async function race(label, uidA, empA, uidB, empB) {
    // Both devices hold the same list (highest = 039) -> both pick 040.
    const dA = env.authenticatedContext(uidA).firestore(), dB = env.authenticatedContext(uidB).firestore();
    const all = (await dA.collection('quotations').get()).docs.map(x => x.data().quoteNumber);
    const next = 'QT-2026-' + String(Math.max(...all.map(q => parseInt(q.split('-')[2], 10))) + 1).padStart(3, '0');
    const id = next + '-R1';
    const res = await Promise.allSettled([
      dA.doc(`quotations/${id}`).set({ quoteNumber: next, employeeId: empA, customerName: 'Customer of A', items: [{ p: 'Weighbridge', qty: 1 }] }, { merge: true }),
      sleep(300).then(() => dB.doc(`quotations/${id}`).set({ quoteNumber: next, employeeId: empB, customerName: 'Customer of B', items: [{ p: 'Crane scale', qty: 2 }] }, { merge: true })),
    ]);
    let stored;
    await env.withSecurityRulesDisabled(async ctx => { stored = (await ctx.firestore().doc(`quotations/${id}`).get()).data(); });
    console.log(`B) ${label}: both got number ${next}. A save: ${res[0].status}, B save: ${res[1].status}.`);
    console.log(`   database now holds ONE quotation ${id}: customer="${stored.customerName}", owner=${stored.employeeId} -> ${stored.customerName === 'Customer of A' ? "B's quotation was REFUSED (stays only on B's device, then disappears)" : "A's quotation was OVERWRITTEN by B's"}`);
  }
  await race('two STAFF salespeople', 'u0', 'E-100', 'u1', 'E-101');
  await race('staff + an ADMIN (e.g. Sales Head)', 'u2', 'E-102', 'uadmin', 'E-001');
  await env.cleanup();
  process.exit(0);
})();
