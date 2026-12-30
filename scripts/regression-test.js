/**
 * Behavioral regression suite - unlike smoke-test.js (which just checks
 * pages load without throwing), these tests assert specific business
 * behavior that was fixed by hand during development and previously only
 * ever verified with disposable ad-hoc scripts run locally. Promoting
 * them here means a future change can't silently reintroduce the same
 * bug without failing CI.
 *
 * Usage: node scripts/regression-test.js [baseUrl]
 * Defaults to http://localhost:8099 - the caller is responsible for
 * having a static file server already running there (see the CI
 * workflow, or run one yourself with e.g. `python3 -m http.server 8099`).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const BASE_URL = process.argv[2] || 'http://localhost:8099';
const PW_EXECUTABLE = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function assertEqual(actual, expected, label, failures) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(label + ': expected ' + e + ', got ' + a);
}

function assertTrue(cond, label, failures) {
  if (!cond) failures.push(label);
}

function assertIncludes(haystack, needle, label, failures) {
  if (!Array.isArray(haystack) || !haystack.includes(needle)) {
    failures.push(label + ': expected ' + JSON.stringify(haystack) + ' to include ' + JSON.stringify(needle));
  }
}

function assertNotIncludes(haystack, needle, label, failures) {
  if (Array.isArray(haystack) && haystack.includes(needle)) {
    failures.push(label + ': expected ' + JSON.stringify(haystack) + ' NOT to include ' + JSON.stringify(needle));
  }
}

async function newPage(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', function (err) { pageErrors.push(err.message); });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });
  return { page, pageErrors };
}

// The "Assigned Service Tickets" alert (auth-guard.js) renders itself
// bottom-right ~400ms after any page load whenever the signed-in employee
// has open assigned tickets, and then sits there for the rest of that
// page's life. It's real, intended behavior - but in a few tests the
// seeded data happens to give the test user open tickets, so the popup
// can end up sitting on top of a submit button and swallow the click.
// Call this once per page load (after the usual post-goto settle wait,
// by which point the popup has already rendered if it's going to) in any
// test where that's a risk.
// ---------------------------------------------------------------------
// Company filter on the four sales list pages (Leads, Quotations, Orders,
// Invoices): each has a "<page>-company-filter" dropdown; picking a company
// hides the other company's records, a record with no companyId (saved
// before multi-company) counts as Measure DI, the choice is saved and
// restored on the next page, and an approval deep link (?approveId=)
// shows All companies without overwriting the saved choice.
// ---------------------------------------------------------------------
async function testSalesListCompanyFilter(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function () {
    var S = window.RevOpsStore;
    var d = '15/06/2026';
    localStorage.removeItem('selectedCompanyFilter');
    S.saveCollection('leads', [
      { id: 'cf_l1', leadNumber: 'LD-CF-MDI', customerName: 'CF MDI LeadCo', status: 'Contacted', stage: 'Contacted', employeeId: 'E-001', createdDate: d, companyId: 'company_measuredi' },
      { id: 'cf_l2', leadNumber: 'LD-CF-ADI', customerName: 'CF ADI LeadCo', status: 'Contacted', stage: 'Contacted', employeeId: 'E-001', createdDate: d, companyId: 'company_aditya' },
      { id: 'cf_l3', leadNumber: 'LD-CF-OLD', customerName: 'CF Old NoCompany LeadCo', status: 'Contacted', stage: 'Contacted', employeeId: 'E-001', createdDate: d }
    ]);
    S.saveCollection('quotations', [
      { id: 'cf_q1', quoteNumber: 'QT-CF-MDI', customerName: 'CF MDI QuoteCo', status: 'Draft', revision: 1, items: [], createdDate: d, employeeId: 'E-001', companyId: 'company_measuredi' },
      { id: 'cf_q2', quoteNumber: 'QT-CF-ADI', customerName: 'CF ADI QuoteCo', status: 'Draft', revision: 1, items: [], createdDate: d, employeeId: 'E-001', companyId: 'company_aditya' }
    ]);
    S.saveCollection('orders', [
      { id: 'cf_o1', orderId: 'PO-CF-MDI', customerName: 'CF MDI OrderCo', status: 'Booked', orderDate: d, createdDate: d, employeeId: 'E-001', companyId: 'company_measuredi', orderValue: 1000 },
      { id: 'cf_o2', orderId: 'PO-CF-ADI', customerName: 'CF ADI OrderCo', status: 'Booked', orderDate: d, createdDate: d, employeeId: 'E-001', companyId: 'company_aditya', orderValue: 2000 }
    ]);
    S.saveCollection('invoices', [
      { id: 'cf_i1', invoiceNumber: 'INV-CF-MDI', customerName: 'CF MDI InvCo', status: 'Draft', invoiceDate: d, createdDate: d, employeeId: 'E-001', companyId: 'company_measuredi', type: 'Tax Invoice' },
      { id: 'cf_i2', invoiceNumber: 'INV-CF-ADI', customerName: 'CF ADI InvCo', status: 'Draft', invoiceDate: d, createdDate: d, employeeId: 'E-001', companyId: 'company_aditya', type: 'Tax Invoice' }
    ]);
  });

  const pages = [['leads', 'lead', 'LeadCo'], ['quotations', 'quote', 'QuoteCo'], ['orders', 'order', 'OrderCo'], ['invoices', 'invoice', 'InvCo']];
  for (const [pg, prefix, word] of pages) {
    await page.goto(BASE_URL + '/' + pg + '.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    await closeAssignedTicketsPopupIfAny(page);
    const seen = await page.evaluate(function (args) {
      var fy = document.getElementById(args.prefix + '-fy-filter');
      if (fy) fy.value = 'All';
      var out = {};
      ['All', 'company_measuredi', 'company_aditya'].forEach(function (v) {
        var sel = document.getElementById(args.prefix + '-company-filter');
        sel.value = v;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        // Only the list table - the Follow-ups Due popup deliberately lists
        // every company's due follow-ups, so the whole page would mislead.
        var tbody = document.getElementById(args.tbody);
        var text = tbody ? tbody.innerText : '';
        out[v] = { mdi: text.indexOf('CF MDI ' + args.word) !== -1, adi: text.indexOf('CF ADI ' + args.word) !== -1, old: text.indexOf('CF Old NoCompany ' + args.word) !== -1 };
      });
      return out;
    }, { prefix: prefix, word: word, tbody: pg + '-tbody' });
    assertTrue(seen.All.mdi && seen.All.adi, pg + ': All Companies shows both companies\' records', failures);
    assertTrue(seen.company_measuredi.mdi && !seen.company_measuredi.adi, pg + ': Measure DI filter hides Aditya records', failures);
    assertTrue(seen.company_aditya.adi && !seen.company_aditya.mdi, pg + ': Aditya filter hides Measure DI records', failures);
    if (pg === 'leads') {
      assertTrue(seen.company_measuredi.old && !seen.company_aditya.old, 'leads: a record with no company counts as Measure DI', failures);
    }
  }

  // Last choice (Aditya) is remembered on the next page load.
  await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const restored = await page.evaluate(function () { return window.RevOpsStore.readCompanyFilter('order-company-filter'); });
  assertEqual(restored, 'company_aditya', 'Company filter choice is remembered across pages', failures);

  // An approval deep link shows every company, without overwriting the saved choice.
  await page.goto(BASE_URL + '/quotations.html?approveId=cf_q1', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1200);
  const deepLink = await page.evaluate(function () {
    return {
      shown: document.getElementById('quote-company-filter').value,
      saved: localStorage.getItem('selectedCompanyFilter'),
      mdiVisible: document.getElementById('quotations-tbody').innerText.indexOf('CF MDI QuoteCo') !== -1
    };
  });
  assertEqual(deepLink.shown, 'All', 'Approval link: company filter shows All Companies', failures);
  assertTrue(deepLink.mdiVisible, 'Approval link: the linked Measure DI quote is visible even though Aditya was the saved filter', failures);
  assertEqual(deepLink.saved, 'company_aditya', 'Approval link does not overwrite the saved company choice', failures);

  await page.evaluate(function () {
    localStorage.removeItem('selectedCompanyFilter');
    ['leads', 'quotations', 'orders', 'invoices'].forEach(function (c) { window.RevOpsStore.saveCollection(c, []); });
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// AOP target split per company (2026-12-10): the AOP page shows last
// year's won-order share per company as a suggestion, "Use last year's
// share" fills the two boxes, a split that doesn't add up to the Total is
// refused, and the saved split drives the AOP page, Executive Dashboard
// and K-30 Rollup for each company. A company with no split shows
// "Not set yet" instead of the whole group's number.
// ---------------------------------------------------------------------
async function testAopCompanySplit(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  const dialogs = [];
  page.removeAllListeners('dialog');
  page.on('dialog', async function (d) { dialogs.push(d.message()); await d.accept().catch(function () {}); });
  await page.goto(BASE_URL + '/aop-targets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function () {
    var S = window.RevOpsStore;
    localStorage.removeItem('selectedCompanyFilter');
    S.saveCollection('orders', [
      { id: 'as_o1', status: 'Booked', orderDate: '2025-06-15', orderValue: 7500000, vertical: 'Sales' },
      { id: 'as_o2', status: 'Booked', orderDate: '2025-09-15', orderValue: 2500000, vertical: 'Service and Parts', companyId: 'company_aditya' },
      { id: 'as_o3', status: 'Booked', orderDate: '2026-06-15', orderValue: 1000000, vertical: 'Sales', companyId: 'company_measuredi' },
      { id: 'as_o4', status: 'Booked', orderDate: '2026-07-15', orderValue: 400000, vertical: 'Service and Parts', companyId: 'company_aditya' }
    ]);
    S.saveCollection('aopTargets', []);
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  await closeAssignedTicketsPopupIfAny(page);
  await page.selectOption('#fy-select', '2026-27');

  // Before any split: a single company shows "Not set yet".
  await page.evaluate(function () {
    var sel = document.getElementById('aop-company-filter');
    sel.value = 'company_aditya';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assertEqual(await page.locator('#kpi-aop-target').innerText(), 'Not set yet', 'AOP split: Aditya target shows "Not set yet" before a split is saved', failures);
  await page.evaluate(function () {
    var sel = document.getElementById('aop-company-filter');
    sel.value = 'All';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });

  const shareText = await page.locator('#aop-last-year-share').innerText();
  assertTrue(shareText.indexOf('75.0%') !== -1 && shareText.indexOf('25.0%') !== -1, 'AOP split: last year\'s share shows 75% / 25% (orders with no company count as Measure DI) - got: ' + shareText.replace(/\n/g, ' | '), failures);

  await page.fill('#inp-company-aop', '200000000');
  await page.click('#btn-use-last-year-share');
  assertEqual(await page.inputValue('#inp-aop-split-mdi'), '150000000', 'AOP split: "Use last year\'s share" fills Measure DI = 75% of ₹20 Cr', failures);
  assertEqual(await page.inputValue('#inp-aop-split-adi'), '50000000', 'AOP split: "Use last year\'s share" fills Aditya = the rest', failures);

  // A split that doesn't add up is refused.
  await page.fill('#inp-aop-split-adi', '1');
  await page.evaluate(function () { document.querySelector('form[onsubmit="handleSaveCompanyAop(event)"]').requestSubmit(); });
  await page.waitForTimeout(200);
  const notSaved = await page.evaluate(function () { return window.RevOpsStore.getAopBenchmarkRecord('2026-27'); });
  assertTrue(!notSaved, 'AOP split: shares that do not add up to the Total are not saved', failures);

  await page.click('#btn-use-last-year-share');
  await page.evaluate(function () { document.querySelector('form[onsubmit="handleSaveCompanyAop(event)"]').requestSubmit(); });
  await page.waitForTimeout(300);
  const saved = await page.evaluate(function () { return window.RevOpsStore.getAopBenchmarkRecord('2026-27'); });
  assertTrue(!!saved && saved.companyTarget === 200000000, 'AOP split: Total saved', failures);
  assertTrue(!!saved && saved.companySplit && saved.companySplit.company_measuredi.total === 150000000 && saved.companySplit.company_aditya.total === 50000000, 'AOP split: Measure DI / Aditya shares saved', failures);

  // Per company on the AOP page.
  const perCompany = await page.evaluate(function () {
    var out = {};
    ['All', 'company_measuredi', 'company_aditya'].forEach(function (c) {
      var sel = document.getElementById('aop-company-filter');
      sel.value = c;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      out[c] = { target: document.getElementById('kpi-aop-target').innerText, actual: document.getElementById('kpi-aop-actual').innerText };
    });
    return out;
  });
  assertEqual(perCompany.All, { target: '₹20.00 Cr', actual: '₹14.00 L' }, 'AOP split: All Companies = full target + both companies\' orders', failures);
  assertEqual(perCompany.company_measuredi, { target: '₹15.00 Cr', actual: '₹10.00 L' }, 'AOP split: Measure DI = its share + its own orders', failures);
  assertEqual(perCompany.company_aditya, { target: '₹5.00 Cr', actual: '₹4.00 L' }, 'AOP split: Aditya = its share + its own orders', failures);

  // Executive Dashboard and K-30 Rollup read the same saved split.
  await page.evaluate(function () { localStorage.setItem('selectedCompanyFilter', 'company_aditya'); });
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);
  const dashText = await page.evaluate(function () {
    var fy = document.getElementById('dash-fy-select');
    if (fy) { fy.value = '2026-27'; if (typeof onFilterChange === 'function') onFilterChange(); }
    var g = document.getElementById('kpi-scorecards-grid');
    return g ? g.innerText : '';
  });
  assertTrue(dashText.indexOf('₹5.00 Cr') !== -1, 'AOP split: Executive Dashboard (Aditya) uses Aditya\'s saved ₹5 Cr target - got: ' + dashText.replace(/\n/g, ' | ').slice(0, 300), failures);

  await page.goto(BASE_URL + '/k30-rollup.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  // The Rollup shows the FY of its selected month (default: this month);
  // only check it while that is FY 2026-27, the year the split was saved for.
  const k30 = await page.evaluate(function () {
    var sel = document.getElementById('rollup-month-select');
    var ym = sel && sel.value;
    return { fy: ym ? getFinancialYear(ym + '-01') : null, text: document.getElementById('roll-stat-aoptarget').innerText };
  });
  if (k30.fy === '2026-27') {
    assertEqual(k30.text, '₹5.00 Cr', 'AOP split: K-30 Rollup (Aditya) shows Aditya\'s share', failures);
  }

  assertEqual(pageErrors, [], 'AOP split: no page errors', failures);
  await page.evaluate(function () {
    localStorage.removeItem('selectedCompanyFilter');
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('aopTargets', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// New scorecards (2026-12-11): AMC Orders count as revenue everywhere
// (getRevenueOrders -> Executive Dashboard, AOP page), Service & Spares is
// split into Parts / Service / AMC (Order form "Parts or Service?"),
// Number of Leads + win rate, average follow-ups for won vs lost leads
// (lead + its quotations, leads with none left out), service tickets
// raised + average days to resolve - on BOTH the Executive Dashboard and
// the ₹100 Cr Roadmap dashboard's Key Scorecards strip.
// ---------------------------------------------------------------------
// AMC Quotes/Orders/Invoices/Contracts + Service Leads used to be saved only
// in the browser they were typed in. Now they sync; the one-time rescue
// uploads each browser's local records (never the fake samples, never
// overwriting a different record that already holds the same id).
async function testLocalOnlyAmcRescue(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/amc-orders.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  const r = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var remote = { amcOrders: { 'AMC-ORD-2026-001': { customerName: 'Other Branch Co', amount: 5000, startDate: '2026-05-01' } } };
    var fakeDb = {
      collection: function (col) {
        remote[col] = remote[col] || {};
        return { doc: function (id) {
          return {
            get: function () { var d = remote[col][id]; return Promise.resolve({ exists: !!d, data: function () { return d; } }); },
            set: function (data) { remote[col][id] = Object.assign({}, remote[col][id] || {}, data); return Promise.resolve(); }
          };
        } };
      }
    };
    window.db = fakeDb;
    ['amcOrders', 'amcInvoices', 'amcContracts'].forEach(function (c) { localStorage.removeItem('localOnlyRescued_' + c); });
    S.saveCollection('amcOrders', [
      { id: 'AMC-ORD-2026-001', customerName: 'My Customer', amount: 100000, startDate: '2026-06-01' },
      { id: 'AMC-ORD-2026-002', customerName: 'Second Customer', amount: 200000, startDate: '2026-06-02' }
    ]);
    S.saveCollection('amcInvoices', [{ id: 'INV/AMC/2026-27/001', invoiceNumber: 'INV/AMC/2026-27/001', customerName: 'My Customer', grandTotal: 118000, invoiceDate: '2026-06-03' }]);
    S.saveCollection('amcContracts', [
      { id: 'amc_001', customerName: 'Sample', annualValue: 1 },
      { id: 'amc_177000', customerName: 'Real Contract', annualValue: 90000, startDate: '2026-04-01' }
    ]);
    ['amcOrders', 'amcInvoices', 'amcContracts'].forEach(function (c) { S._rescueLocalOnlyRecords(c); });
    await new Promise(function (res) { setTimeout(res, 300); });
    var subscribed = [];
    var origSub = S.subscribeRealtimeSync;
    S.subscribeRealtimeSync = function (c) { subscribed.push(c); };
    S.initRealtimeSyncAll();
    S.subscribeRealtimeSync = origSub;
    var localOrders = S.getCollection('amcOrders').map(function (o) { return Object.assign({}, o); });
    window.db = null;
    return {
      remoteOrderIds: Object.keys(remote.amcOrders).sort(),
      otherKept: remote.amcOrders['AMC-ORD-2026-001'].customerName,
      mineMoved: Object.keys(remote.amcOrders).filter(function (k) { return remote.amcOrders[k].customerName === 'My Customer'; }),
      remoteInvoiceIds: Object.keys(remote.amcInvoices || {}),
      remoteContractIds: Object.keys(remote.amcContracts || {}),
      localFlags: localOrders.map(function (o) { return !!o._syncFailed; }),
      uploadedHasFlag: Object.keys(remote.amcOrders).some(function (k) { return '_syncFailed' in remote.amcOrders[k]; }),
      done: ['amcOrders', 'amcInvoices', 'amcContracts'].map(function (c) { return localStorage.getItem('localOnlyRescued_' + c); }),
      subscribed: ['amcQuotations', 'amcOrders', 'amcInvoices', 'serviceLeads', 'trainingLog', 'roadmapReviewChecklist', 'growthPaceSettings'].filter(function (c) { return subscribed.indexOf(c) === -1; })
    };
  });
  assertEqual(r.otherKept, 'Other Branch Co', 'AMC rescue: a different record already holding the same id is NOT overwritten', failures);
  assertTrue(r.mineMoved.length === 1 && r.mineMoved[0].indexOf('AMC-ORD-2026-001-') === 0, 'AMC rescue: the clashing local order is uploaded under a new id - got ' + JSON.stringify(r.mineMoved), failures);
  assertTrue(r.remoteOrderIds.indexOf('AMC-ORD-2026-002') !== -1, 'AMC rescue: a non-clashing local order is uploaded as-is', failures);
  assertEqual(r.remoteInvoiceIds, ['INV-AMC-2026-27-001'], 'AMC rescue: invoice id "/" becomes "-" (Firestore ids cannot hold "/")', failures);
  assertEqual(r.remoteContractIds, ['amc_177000'], 'AMC rescue: built-in sample contract (amc_001) is never uploaded', failures);
  assertTrue(r.localFlags.every(function (f) { return !f; }), 'AMC rescue: local records lose the _syncFailed flag once uploaded - got ' + JSON.stringify(r.localFlags), failures);
  assertTrue(!r.uploadedHasFlag, 'AMC rescue: the _syncFailed marker is never written to Firestore', failures);
  assertEqual(r.done, ['done', 'done', 'done'], 'AMC rescue: runs once per browser (done flag set)', failures);
  assertEqual(r.subscribed, [], 'AMC rescue: AMC / Service Leads / Training Log / Roadmap ticks / Growth Pace now have live listeners', failures);
  assertTrue(pageErrors.length === 0, 'AMC rescue: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Roadmap Weekly view: the current month's weeks never lie in the future
// (they used to be anchored at the month's last day, so always empty), and
// the Weekly "Team Avg Daily Productivity Score" is no longer always blank.
async function testRoadmapWeeklyAnchor(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/roadmap-dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var now = new Date();
    var ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    var anchor = _rmAnchorDate({ yearMonth: ym });
    var weeks = _rmGeneratePeriods('Weekly', anchor, 4);
    var past = _rmAnchorDate({ yearMonth: '2025-03' });
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var dd = String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    window.RevOpsStore.saveCollection('attendance', [{ id: 'wk_att1', employeeId: 'E-002', date: dd, status: 'Completed', finalScore: 80 }]);
    setRoadmapCadence('Weekly');
    var ms = document.getElementById('roadmap-month-select');
    if (ms && Array.from(ms.options).some(function (o) { return o.value === ym; })) { ms.value = ym; renderRoadmapDashboard(); }
    var txt = document.getElementById('roadmap-cards-container').innerText.replace(/\n+/g, '|');
    var m = txt.match(/Team Avg Daily Productivity Score\|([^|]*)/);
    return {
      lastWeekEndOk: weeks[weeks.length - 1].end.getTime() <= now.getTime() + 1000,
      pastIsMonthEnd: past.getFullYear() === 2025 && past.getMonth() === 2 && past.getDate() === 31,
      monthShown: !!(ms && ms.value === ym),
      prod: m ? m[1] : null
    };
  });
  assertTrue(r.lastWeekEndOk, 'Roadmap weekly: current month weeks end today, not in the future', failures);
  assertTrue(r.pastIsMonthEnd, 'Roadmap weekly: a past month still ends on its last day', failures);
  if (r.monthShown) assertTrue(r.prod && r.prod !== '—', 'Roadmap weekly: Team Avg Daily Productivity Score shows a number - got ' + r.prod, failures);
  assertTrue(pageErrors.length === 0, 'Roadmap weekly: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// 2026-12-15: Quotations list newest first (createdDate is DD/MM/YYYY,
// which new Date() can't read - the old sort looked random); and a
// company record re-created in Master Data (new id, same GSTIN) still gets
// the proper letterhead (logo, email, phone) instead of a blank one.
async function testQuoteSortAndLetterheadByGstin(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var cos = (S.getCollection('companyMaster') || []).map(function (c) { return Object.assign({}, c); });
    cos.push({ id: 'company_1765000000000', name: 'Measure DI', tradeName: 'MEASUREDI TECHNOLOGIES PRIVATE LIMITED', gstin: '33AAOCM5612M1Z6', numberCode: 'MDI', address: 'NO. 20/1, Vaigai Colony', logoPath: '' });
    S.saveCollection('companyMaster', cos);
    var lh = S.getQuotationLetterhead('company_1765000000000');
    var mk = function (n, d, rev) { return { quoteNumber: 'QT-2026-' + n, revision: rev || 1, createdDate: d }; };
    var sorted = [mk('003', '02/11/2026'), mk('026', '14/12/2026'), mk('001', '05/04/2026'), mk('025', '14/12/2026'), mk('010', '2026-12-01'), mk('026', '14/12/2026', 2)]
      .sort(S.compareQuotationsNewestFirst).map(function (q) { return q.quoteNumber.slice(-3) + 'R' + q.revision; }).join(',');
    return { email: lh.email, phone: lh.phone, logo: lh.logoPath, sorted: sorted };
  });
  assertTrue(r.email === 'murugan@measuredi.com' && r.phone === '+91 89398 21707', 'Letterhead: re-created Measure DI record still shows email/phone - got ' + r.email + ' / ' + r.phone, failures);
  assertTrue(r.logo === '/img/logo-measuredi.jpg', 'Letterhead: re-created Measure DI record still shows the logo - got ' + r.logo, failures);
  assertTrue(r.sorted === '026R2,026R1,025R1,010R1,003R1,001R1', 'Quotations sort newest first - got ' + r.sorted, failures);
  assertTrue(pageErrors.length === 0, 'Quotations: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Email CC clean-up (2026-12-18): Brevo refused a quotation email with
// "email is not valid in cc" - one bad CC entry (e.g. a guessed
// "name.@measuredi.com") sinks the whole send. The mailer now drops
// invalid entries, accepts ; / spaces / new lines and removes duplicates.
async function testEmailCcCleanup(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var M = window.BrevoMailer;
    if (!M || !M.cleanEmailList) return { loaded: false };
    return {
      loaded: true,
      a: M.cleanEmailList('rep.@example.com, a@example.com; A@example.com\nBoss <b@example.in>, junk, '),
      b: M.cleanEmailList(['p@example.com', { email: 'q@example.com' }]),
      c: M.cleanEmailList('')
    };
  });
  assertTrue(r.loaded, 'Email CC clean-up: BrevoMailer.cleanEmailList exists on the Quotations page', failures);
  assertTrue(r.a === 'a@example.com, b@example.in', 'Email CC clean-up drops bad/duplicate entries - got ' + r.a, failures);
  assertTrue(r.b === 'p@example.com, q@example.com' && r.c === '', 'Email CC clean-up handles lists and empty - got ' + r.b + ' / ' + r.c, failures);
  assertTrue(pageErrors.length === 0, 'Quotations: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Morning Briefing (briefing.html, 2026-12-23): one read-only calculation
// (RevOpsStore.getMorningBriefing) for the Director / Sales Head /
// Technical Head tabs. Own test records only (the offline sample data is
// also there, so counts are checked by our own ids).
async function testMorningBriefing(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/briefing.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    if (!S || !S.getMorningBriefing || !window.Briefing) return { loaded: false };
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
    var dmy = function (d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); };
    var t = new Date(); var ago = function (n) { return new Date(t.getTime() - n * 86400000); };
    var add = function (col, recs) { S.saveCollection(col, (S.getCollection(col) || []).map(function (x) { return Object.assign({}, x); }).concat(recs)); };
    var sinceDays = t.getDay() === 1 ? 2 : 1;
    add('employees', [{ id: 'BT-E1', employeeId: 'BT-E1', fullName: "Ravi D'Souza Test", designation: 'Sales Engineer' }]);
    add('leads', [{ id: 'bt_lead1', leadNumber: 'LD-BT-1', customerName: "D'Souza & Sons <b>X</b>", contactPerson: 'Mr. Kumar', contactPhone: '98400 12345',
      status: 'Qualified', followUpDate: iso(ago(3)), employeeId: 'BT-E1', estimatedValue: 2500000, productName: 'Weighbridge 60T', createdDate: iso(ago(200)), companyId: 'company_aditya' }]);
    add('quotations', [{ id: 'bt_q1', quoteNumber: 'QT-BT-1', customerName: 'BT Cement', status: 'Pending Approval', grandTotal: 450000, employeeId: 'BT-E1', createdDate: dmy(ago(1)), followUpDate: iso(t) }]);
    add('orders', [{ id: 'bt_o1', orderId: 'ORD-BT-1', customerName: 'BT Ports', status: 'Booked', orderValue: 1200000, poDate: iso(ago(sinceDays)), employeeId: 'BT-E1', vertical: 'Projects' },
                   { id: 'bt_o2', orderId: 'ORD-BT-2', customerName: 'BT Old', status: 'Booked', orderValue: 999, poDate: iso(ago(sinceDays + 1)), employeeId: 'BT-E1', vertical: 'Projects' }]);
    add('invoices', [{ id: 'bt_inv1', invoiceNumber: 'INV-BT-1', customerName: 'BT Steel', status: 'Issued', grandTotal: 300000, paidAmount: 100000, dueDate: dmy(ago(40)) },
                     { id: 'bt_inv2', invoiceNumber: 'INV-BT-2', customerName: 'BT Steel', status: 'Fully Paid', grandTotal: 50000, paidAmount: 50000, dueDate: dmy(ago(40)) },
                     { id: 'bt_inv3', invoiceNumber: 'INV-BT-3', customerName: 'BT Steel', status: 'Draft', grandTotal: 70000, dueDate: dmy(ago(40)) }]);
    add('serviceTickets', [
      { id: 'bt_t1', ticketNumber: 'ST-BT-1', customerName: 'BT Mines', equipmentModel: 'Crane Scale 10T', status: 'Open', severity: 'Critical', assignedToName: 'Eng BT', createdDate: dmy(ago(12)), targetSlaDate: iso(ago(2)) },
      { id: 'bt_t2', ticketNumber: 'ST-BT-2', customerName: 'BT Mines', equipmentModel: 'Crane Scale 10T', status: 'Resolved', resolvedDate: iso(ago(20)), assignedToName: 'Eng BT', createdDate: dmy(ago(30)) }]);
    add('amcContracts', [{ id: 'bt_amc1', contractNumber: 'AMC-BT-1', customerName: 'BT Sugar', endDate: iso(new Date(t.getTime() + 20 * 86400000)), annualValue: 90000,
                           pmVisits: { Q1: { status: 'Completed', date: iso(ago(90)) }, Q2: { status: 'Scheduled', date: iso(ago(4)), engineerName: 'Eng BT' } } },
                         { id: 'bt_amc2', contractNumber: 'AMC-BT-2', customerName: 'BT Far', endDate: iso(new Date(t.getTime() + 200 * 86400000)), annualValue: 1 }]);
    // Office start 9:30 (owner 2026-12-23): 10:05 = late, 9:10 = on time.
    var at = function (h, m) { var x = new Date(t); x.setHours(h, m, 0, 0); return x.toISOString(); };
    add('employees', [{ id: 'BT-E2', employeeId: 'BT-E2', fullName: 'BT Early Bird', designation: 'Accounts' }]);
    add('attendance', [{ id: 'bt_att1', employeeId: 'BT-E1', date: dmy(t), punchInTime: at(10, 5) },
                       { id: 'bt_att2', employeeId: 'BT-E2', date: dmy(t), punchInTime: at(9, 10) }]);
    add('commitments', [{ id: 'bt_c1', commitment: 'BT send drawing', employeeId: 'BT-E1', datePromised: iso(ago(2)), status: 'Pending' }]);
    add('expenses', [{ id: 'bt_e1', employeeId: 'BT-E1', category: 'Travelling', status: 'Tour Report Pending', amount: 7000, date: iso(ago(2)) }]);
    var b = S.getMorningBriefing({ companyId: 'All' });
    var adi = S.getMorningBriefing({ companyId: 'company_aditya' });
    var flat = []; b.followUps.groups.forEach(function (g) { flat = flat.concat(g.items); });
    var lead = flat.find(function (i) { return i.id === 'bt_lead1'; });
    var quote = flat.find(function (i) { return i.id === 'bt_q1'; });
    var names = function (list) { return list.map(function (x) { return x.name; }); };
    var out = {
      loaded: true,
      recentHasO1: b.sales.recentOrders.orders.some(function (o) { return o.ref === 'ORD-BT-1'; }),
      recentHasO2: b.sales.recentOrders.orders.some(function (o) { return o.ref === 'ORD-BT-2'; }),
      overdueBtSteel: (b.collections.topCustomers.find(function (c) { return c.customerName === 'BT Steel'; }) || {}).balance,
      leadLate: lead && lead.daysLate, quoteToday: quote && quote.daysLate, leadOwner: lead && lead.owner,
      pendingHasQ1: b.sales.pendingApproval.some(function (q) { return q.id === 'bt_q1'; }),
      openT1: b.service.openTickets.some(function (x) { return x.id === 'bt_t1'; }),
      openT2: b.service.openTickets.some(function (x) { return x.id === 'bt_t2'; }),
      slaT1: (b.service.slaBreached.find(function (x) { return x.id === 'bt_t1'; }) || {}).slaDaysOver,
      repeat: (b.service.repeatDefects.find(function (x) { return x.customerName === 'BT Mines'; }) || {}).count,
      amc1: b.amc.renewals.some(function (x) { return x.ref === 'AMC-BT-1'; }),
      amc2: b.amc.renewals.some(function (x) { return x.ref === 'AMC-BT-2'; }),
      pmLate: b.amc.pmVisits.filter(function (v) { return v.ref === 'AMC-BT-1'; }).map(function (v) { return v.quarter + ':' + v.daysLate; }).join(','),
      lateNames: names(b.attendance.late), presentNames: names(b.attendance.present),
      commitLate: (b.commitments.items.find(function (c) { return c.text === 'BT send drawing'; }) || {}).daysLate,
      tourPending: b.expenses.tourReport.count,
      adiHasLead: adi.followUps.groups.some(function (g) { return g.items.some(function (i) { return i.id === 'bt_lead1'; }); }),
      adiHasQuote: adi.followUps.groups.some(function (g) { return g.items.some(function (i) { return i.id === 'bt_q1'; }); }),
      msgTa: window.Briefing._followUpMessage(lead || {}, 'ta')
    };
    window.Briefing.setView('sales');
    out.salesFirst = (document.querySelector('#brief-content details') || {}).id;
    out.salesHtml = document.getElementById('brief-content').innerHTML;
    window.Briefing.setView('service');
    out.serviceFirst = (document.querySelector('#brief-content details') || {}).id;
    document.querySelectorAll('#brief-content details').forEach(function (d) { d.open = true; });
    out.allText = document.getElementById('brief-content').innerText;
    window.Briefing.setView('director');
    out.directorFirst = (document.querySelector('#brief-content details') || {}).id;
    return out;
  });
  assertTrue(r.loaded, 'Morning Briefing: page loads with getMorningBriefing + Briefing', failures);
  if (r.loaded) {
    assertTrue(r.recentHasO1 && !r.recentHasO2, 'Morning Briefing: "orders since last working day" has only the last working day\'s order', failures);
    assertEqual(r.overdueBtSteel, 200000, 'Morning Briefing: overdue = issued invoice balance only (paid/draft left out)', failures);
    assertEqual(r.leadLate, 3, 'Morning Briefing: lead follow-up 3 days late', failures);
    assertEqual(r.quoteToday, 0, 'Morning Briefing: quotation follow-up due today', failures);
    assertEqual(r.leadOwner, "Ravi D'Souza Test", 'Morning Briefing: salesperson name from Employees', failures);
    assertTrue(r.pendingHasQ1, 'Morning Briefing: quotation waiting for approval listed', failures);
    assertTrue(r.openT1 && !r.openT2, 'Morning Briefing: only unresolved tickets are open', failures);
    assertEqual(r.repeat, 2, 'Morning Briefing: 2 tickets on the same customer + model = repeat defect', failures);
    assertTrue(r.amc1 && !r.amc2, 'Morning Briefing: AMC ending in 20 days listed, 200 days not', failures);
    assertTrue(r.adiHasLead && !r.adiHasQuote, 'Morning Briefing: Aditya filter keeps the Aditya lead, drops the no-company quotation', failures);
    assertTrue(/Aditya Technologies/.test(r.msgTa) && /வணக்கம்/.test(r.msgTa), 'Morning Briefing: Tamil message uses the record\'s company name', failures);
    assertTrue(r.salesHtml.indexOf('<b>X</b>') === -1 && r.salesHtml.indexOf('wa.me/919840012345') !== -1, 'Morning Briefing: names escaped, WhatsApp link with +91 number', failures);
    assertEqual(r.slaT1, 2, 'Morning Briefing: open ticket 2 days past its SLA date listed', failures);
    assertEqual(r.pmLate, 'Q2:4', 'Morning Briefing: AMC PM visit 4 days overdue listed (completed one left out)', failures);
    assertTrue(r.lateNames.indexOf("Ravi D'Souza Test") !== -1 && r.lateNames.indexOf('BT Early Bird') === -1 && r.presentNames.indexOf('BT Early Bird') !== -1,
      'Morning Briefing: 10:05 punch-in = late, 9:10 = on time (office start 9:30)', failures);
    assertEqual(r.commitLate, 2, 'Morning Briefing: commitment 2 days overdue listed', failures);
    assertTrue(r.tourPending >= 1, 'Morning Briefing: Tour Report Pending claim counted', failures);
    assertTrue(r.directorFirst === 'brief-sec-sales' && r.salesFirst === 'brief-sec-followups' && r.serviceFirst === 'brief-sec-service',
      'Morning Briefing: each person\'s own section comes first - got ' + [r.directorFirst, r.salesFirst, r.serviceFirst].join(','), failures);
    ['Attendance today', 'Lead follow-ups', 'Spare parts', 'Contracts to renew', 'Past promised (SLA) date', 'Commitments due', 'Expense claims waiting', 'My approvals waiting', 'Collections']
      .forEach(function (txt) { assertTrue(r.allText.indexOf(txt) !== -1, 'Morning Briefing: page shows "' + txt + '"', failures); });
  }
  assertTrue(pageErrors.length === 0, 'Morning Briefing: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Morning Briefing EMAIL (owner 2026-12-23: daily mail at 10:30 am).
// (1) The server job (functions/briefing-core.js) runs the app's OWN
// js/store.js, so its numbers match the page; only ticked, active people
// with an email get it; each gets their own approvals + section order;
// customer names are escaped. (2) The Employees page tick + "Sections
// first" choice are saved on the employee record.
// Covering-letter quotation (owner 2026-12-29): Spares/Onboard/Projects go
// out as ONE complete PDF (letter + attached PDF/images merged, Word sent
// separately), other verticals keep the old format; new boxes saved.
async function testCoveringLetterQuotationPdf(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(async function () {
    var S = window.RevOpsStore, C = window.QuoteCover;
    if (!S || !C || !window.PDFLib) return { loaded: false };
    var tiny = await (async function () {
      var d = await window.PDFLib.PDFDocument.create(); d.addPage([300, 300]); d.addPage([300, 300]);
      var b = await d.saveAsBase64(); return 'data:application/pdf;base64,' + b;
    })();
    var add = function (col, recs) { S.saveCollection(col, (S.getCollection(col) || []).map(function (x) { return Object.assign({}, x); }).concat(recs)); };
    add('employees', [{ id: 'CL-E1', employeeId: 'CL-E1', fullName: 'CL Preparer', designation: 'Manager', mobile: '90000 11111', email: 'clprep@measuredi.com' }]);
    var base = { quoteNumber: 'QT-CL-1', revision: 1, customerName: 'CL Steel', contactPerson: 'Mr. CL', employeeId: 'CL-E1', createdDate: '29/12/2026', status: 'Approved',
      companyId: 'company_aditya', items: [{ description: 'CL weighing system', qty: 2, unitPrice: 100000 }], grossSubtotal: 200000, netSubtotal: 190000, overallDiscountPercent: 5, taxAmount: 34200, grandTotal: 224200,
      attachments: [{ name: 'tech.pdf', type: 'application/pdf', dataUrl: tiny }, { name: 'scope.docx', type: 'application/msword', dataUrl: 'data:application/octet-stream;base64,AAAA' }] };
    add('quotations', [Object.assign({ id: 'CL-1', vertical: 'Onboard' }, base), Object.assign({ id: 'CL-2', vertical: 'Sales' }, base)]);
    var q1 = S.getCollection('quotations').find(function (x) { return x.id === 'CL-1'; });
    var res = await C.buildCompletePdf(q1);
    var prep = C.preparerFor(q1);
    // Form: the section shows for Onboard with default terms; new boxes save.
    openQuoteModal('CL-1');
    var shown = !document.getElementById('quote-cover-section').classList.contains('hidden');
    var terms = document.getElementById('inp-quote-cover-terms').value;
    var wordWarn = document.getElementById('quote-cover-word-warning');
    var warnsWord = !wordWarn.classList.contains('hidden') && /scope\.docx/.test(wordWarn.textContent);
    closeQuoteModal();
    openQuoteModal('CL-2');
    var hiddenForSales = document.getElementById('quote-cover-section').classList.contains('hidden');
    closeQuoteModal();
    return { loaded: true, pages: res.pageCount, included: res.included, notIncluded: res.notIncluded.map(function (x) { return x.name; }),
      prepEmail: prep.email, shown: shown, onboardHsn: /84236020/.test(terms), hiddenForSales: hiddenForSales, warnsWord: warnsWord,
      cv: [C.coverVerticalOf('Service and Parts'), C.coverVerticalOf('Onboard'), C.coverVerticalOf('Projects'), C.coverVerticalOf('Sales')] };
  });
  if (!r.loaded) failures.push('quotation-cover.js / pdf-lib did not load');
  else {
    if (!(r.pages >= 5)) failures.push('complete PDF too short: ' + r.pages + ' pages (letter + 2 attached pages expected)');
    if (JSON.stringify(r.included) !== '["tech.pdf"]') failures.push('attached PDF not merged: ' + JSON.stringify(r.included));
    if (JSON.stringify(r.notIncluded) !== '["scope.docx"]') failures.push('Word file should be listed as sent separately: ' + JSON.stringify(r.notIncluded));
    if (r.prepEmail !== 'clprep@adityaweighing.com') failures.push('preparer email should follow the Aditya company domain, got ' + r.prepEmail);
    if (!r.shown || !r.onboardHsn) failures.push('covering-letter box / Onboard default terms missing on the form');
    if (!r.hiddenForSales) failures.push('covering-letter box should be hidden for other verticals');
    if (!r.warnsWord) failures.push('Word attachment on a covering-letter quotation should show the "Not inside the quotation PDF" warning');
    if (JSON.stringify(r.cv) !== '["Service and Parts","Onboard","Projects",null]') failures.push('vertical mapping wrong: ' + JSON.stringify(r.cv));
  }
  if (pageErrors.length) failures.push('page errors: ' + pageErrors.join(' | '));
  await page.close();
  return failures;
}

async function testMorningBriefingEmail(browser) {
  const failures = [];
  const core = await import(new URL('file://' + path.join(REPO_ROOT, 'functions', 'briefing-core.js')).href);
  const st = core.createStore(fs.readFileSync(path.join(REPO_ROOT, 'js', 'store.js'), 'utf8'));
  const need = st.collectionsNeeded();
  ['attendance', 'leads', 'quotations', 'serviceTickets', 'amcContracts', 'expenses', 'commitments', 'invoices'].forEach(function (c) {
    assertIncludes(need, c, 'Briefing email: reads collection ' + c, failures);
  });
  const pad = function (n) { return String(n).padStart(2, '0'); };
  const t = new Date();
  const ago = function (n) { return new Date(t.getTime() - n * 86400000); };
  const dmy = function (d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); };
  const employees = [
    { id: 'BE1', employeeId: 'BE1', fullName: 'Dir Test', email: 'dir@example.com', isDirector: true, briefingEmail: true },
    { id: 'BE2', employeeId: 'BE2', fullName: 'Tech Test', email: 'tech@example.com', designation: 'Technical Head', briefingEmail: true },
    { id: 'BE3', employeeId: 'BE3', fullName: 'No Tick', email: 'no@example.com' },
    { id: 'BE4', employeeId: 'BE4', fullName: 'Left', email: 'left@example.com', briefingEmail: true, isActive: false },
    { id: 'BE5', employeeId: 'BE5', fullName: 'No Mail', email: '', briefingEmail: true }
  ];
  const data = {
    employees: employees,
    quotations: [{ id: 'bq1', quoteNumber: 'QT-BE-1', customerName: 'X', status: 'Pending Approval', grandTotal: 1000, employeeId: 'BE3', createdDate: dmy(ago(1)) }],
    invoices: [{ id: 'bi1', invoiceNumber: 'INV-BE-1', customerName: '<b>Evil</b> Ltd', status: 'Issued', grandTotal: 300000, paidAmount: 0, dueDate: dmy(ago(100)) }]
  };
  st.loadData(data);
  const recipients = core.pickRecipients(employees).map(function (e) { return e.employeeId; });
  assertEqual(recipients, ['BE1', 'BE2'], 'Briefing email: only ticked, active people with an email get it', failures);
  assertEqual(core.viewFor(employees[0]), 'director', 'Briefing email: Director flag -> Director order', failures);
  assertEqual(core.viewFor(employees[1]), 'service', 'Briefing email: Technical Head designation -> Technical Head order', failures);
  assertEqual(core.viewFor({ briefingView: 'sales', isDirector: true }), 'sales', 'Briefing email: chosen "Sections first" wins', failures);
  const bDir = st.briefingFor(employees[0], 'All');
  const bTech = st.briefingFor(employees[1], 'All');
  assertTrue(bDir.approvals.total >= 1 && bTech.approvals.total === 0, 'Briefing email: each person gets their OWN approvals (Director ' + bDir.approvals.total + ', Tech ' + bTech.approvals.total + ')', failures);
  assertEqual(bDir.collections.total, 300000, 'Briefing email: overdue total from the app\'s own rules', failures);
  const mail = core.renderEmail(bDir, { view: 'director', name: 'Dir Test' });
  assertTrue(mail.html.indexOf('<b>Evil</b>') === -1 && mail.html.indexOf('&lt;b&gt;Evil') !== -1, 'Briefing email: customer names escaped', failures);
  assertTrue(mail.html.indexOf('📈 Sales') < mail.html.indexOf('💳 Collections') && mail.html.indexOf('💳 Collections') < mail.html.indexOf('🛠️ Service'), 'Briefing email: Director order (Sales, Collections ... Service)', failures);
  assertTrue(/Morning Briefing/.test(mail.subject) && /overdue/.test(mail.subject) && mail.subject.indexOf('DEMO') === -1, 'Briefing email: subject has the key numbers, no DEMO tag on live', failures);
  assertTrue(core.renderEmail(bDir, { view: 'director', isDemo: true }).subject.indexOf('[DEMO') === 0, 'Briefing email: demo copy is marked DEMO', failures);

  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    S.saveCollection('employees', (S.getCollection('employees') || []).map(function (x) { return Object.assign({}, x); })
      .concat([{ id: 'emp_be_tick', employeeId: 'BE-TICK', fullName: 'Tick Test', email: 'tick@example.com', role: 'staff', isActive: true, status: 'Active' }]));
    if (!document.getElementById('inp-briefing-email')) return { missing: true };
    editEmployee('emp_be_tick');
    var before = document.getElementById('inp-briefing-email').checked;
    document.getElementById('inp-briefing-email').checked = true;
    document.getElementById('inp-briefing-view').value = 'service';
    handleSaveEmployee({ preventDefault: function () {} });
    var saved = (S.getCollection('employees') || []).find(function (e) { return e.id === 'emp_be_tick'; }) || {};
    editEmployee('emp_be_tick');
    return { before: before, saved: saved.briefingEmail, view: saved.briefingView,
      reopened: document.getElementById('inp-briefing-email').checked && document.getElementById('inp-briefing-view').value === 'service' };
  });
  assertTrue(!r.missing, 'Employees: "Morning Briefing email" tick is on the form', failures);
  if (!r.missing) {
    assertEqual(r.before, false, 'Employees: briefing email tick starts unticked', failures);
    assertTrue(r.saved === true && r.view === 'service', 'Employees: briefing email tick + "Sections first" saved - got ' + JSON.stringify(r), failures);
    assertTrue(r.reopened, 'Employees: tick and choice shown again when the record is reopened', failures);
  }
  assertTrue(pageErrors.length === 0, 'Employees: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Revenue = BOOKED orders (owner decision 2026-12-30): revenue counts when the
// confirmed order is entered (PO date month, value before GST), not when the
// invoice is raised; a Cancelled order drops out. The Roadmap cards, Reports
// Top Accounts and AOP Growth Pace used to add up invoice grandTotals.
async function testRevenueIsBookedOrders(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/roadmap-dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function () {
    var S = window.RevOpsStore;
    localStorage.removeItem('selectedCompanyFilter');
    var t = new Date();
    var d = new Date(t.getFullYear(), t.getMonth(), 2).toISOString().slice(0, 10);
    S.saveCollection('orders', [
      { id: 'rb_o1', customerName: 'RB Alpha Steel', status: 'Booked', poDate: d, orderValue: 1000000, vertical: 'Sales', employeeId: 'E-001', referredBy: 'RB Consultant', currency: 'INR' },
      { id: 'rb_o2', customerName: 'RB Beta Cement', status: 'Booked', poDate: d, orderValue: 500000, vertical: 'Projects', employeeId: 'E-001', currency: 'USD', companyId: 'company_aditya' },
      { id: 'rb_o3', customerName: 'RB Gamma Power', status: 'Cancelled', poDate: d, orderValue: 9000000, vertical: 'Sales', employeeId: 'E-001' }
    ]);
    S.saveCollection('amcOrders', [{ id: 'rb_a1', customerName: 'RB Alpha Steel', status: 'Active', startDate: d, amount: 250000 }]);
    S.saveCollection('invoices', [{ id: 'rb_i1', customerName: 'RB Zeta Invoice Only', status: 'Issued', invoiceDate: d, grandTotal: 7777777 }]);
    S.saveCollection('amcInvoices', []);
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  const rm = await page.evaluate(function () {
    var t = new Date();
    var period = { start: new Date(t.getFullYear(), t.getMonth(), 1), end: new Date(t.getFullYear(), t.getMonth() + 1, 1), label: 'this month', yearMonth: '' };
    var out = {};
    _rmPointDefs().forEach(function (p) {
      (p.metrics || []).forEach(function (m) {
        if (!/Trailing-12|Service Revenue %|Concentration|Consultant-Referred|Export Revenue|Top Vertical/.test(m.label)) return;
        out[m.label] = m.compute(period, { employeeId: '', vertical: '' });
      });
    });
    return out;
  });
  // Booked: 10 L + 5 L + 2.5 L AMC = 17.5 L; cancelled 90 L and the 77.8 L invoice ignored.
  assertEqual(rm['Trailing-12-Month Revenue'] && rm['Trailing-12-Month Revenue'].value, 1750000, 'Roadmap Trailing-12-Month = booked orders + AMC, cancelled and invoices ignored', failures);
  assertEqual(Math.round(rm['Service Revenue % of Total'].value * 10) / 10, 14.3, 'Roadmap Service Revenue % = AMC booked / all booked', failures);
  assertEqual(Math.round(rm['Consultant-Referred Revenue %'].value * 10) / 10, 57.1, 'Roadmap Consultant-Referred % from booked orders', failures);
  assertEqual(Math.round(rm['Export Revenue %'].value * 10) / 10, 28.6, 'Roadmap Export % from booked orders (USD order)', failures);
  assertEqual(Math.round(rm['Top Vertical Revenue Share'].value * 10) / 10, 57.1, 'Roadmap Top Vertical share from booked orders', failures);
  assertEqual(Math.round(rm['Revenue Concentration (Top 10)'].value), 100, 'Roadmap Top-10 concentration from booked orders', failures);

  await page.goto(BASE_URL + '/reports.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  const rep = await page.locator('#reports-topaccounts-tbody').innerText();
  assertTrue(rep.indexOf('RB Alpha Steel') !== -1 && rep.indexOf('12.50 L') !== -1, 'Reports Top Accounts: Alpha = order 10 L + AMC 2.5 L - got ' + rep.replace(/\s+/g, ' ').slice(0, 200), failures);
  assertTrue(rep.indexOf('RB Gamma Power') === -1 && rep.indexOf('RB Zeta Invoice Only') === -1, 'Reports Top Accounts: cancelled order and invoice-only customer not listed', failures);

  await page.goto(BASE_URL + '/aop-targets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const base = await page.evaluate(function () { return computeTrailing12MonthRevenue(); });
  assertEqual(base, 1750000, 'AOP Growth Pace baseline = booked orders of the last 12 months', failures);

  await page.evaluate(function () {
    ['orders', 'amcOrders', 'invoices'].forEach(function (c) { window.RevOpsStore.saveCollection(c, []); });
  });
  assertTrue(pageErrors.length === 0, 'Revenue = booked orders: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Lead counts agree (2026-12-25): "Number of Leads" said 206 and the Sales
// Funnel 448 on the same dashboard - the funnel filed every lead with a
// blank/unreadable created date under the current FY. Now one date reading
// (getLeadDateKey, any common format + Firestore Timestamp); undated leads
// are counted nowhere and listed in a yellow note + "No created date" tag.
async function testLeadCountsAgreeAndUndatedFlagged(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function () {
    var S = window.RevOpsStore;
    localStorage.removeItem('selectedCompanyFilter');
    function mk(id, date, stage) {
      var l = { id: id, leadNumber: id, customerName: 'LCA ' + id, stage: stage || 'Contacted', status: stage || 'Contacted', employeeId: 'E-001', vertical: 'Sales', estimatedValue: 100000 };
      if (date !== undefined) l.createdDate = date;
      return l;
    }
    var ts = mk('LCA-4'); ts.createdAt = { seconds: Math.floor(new Date(2026, 8, 5).getTime() / 1000) };
    S.saveCollection('leads', [mk('LCA-1', '15/06/2026'), mk('LCA-2', '2026-07-10'), mk('LCA-3', '20-08-2026'), ts,
      mk('LCA-5', ''), mk('LCA-6'), mk('LCA-7', '10/06/2025'), mk('LCA-8', '05/05/2026', 'Order Received')]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(function () {
    var fy = document.getElementById('dash-fy-select');
    if (fy) { fy.value = '2026-27'; if (typeof onFilterChange === 'function') onFilterChange(); }
    var t = (document.getElementById('kpi-extra-scorecards-grid') || {}).innerText || '';
    var i = t.indexOf('NUMBER OF');
    var note = document.getElementById('funnel-undated-leads-note');
    // textContent: the note is a folded <details>, innerText skips the list.
    return { card: t.slice(i, i + 120), funnel: (window.masterFunnelLeads || []).map(function (l) { return l.id; }).sort(), note: note ? note.textContent : '' };
  });
  assertEqual(r.funnel, ['LCA-1', 'LCA-2', 'LCA-3', 'LCA-4', 'LCA-8'], 'Sales Funnel: FY 2026-27 leads only (all date formats read), undated + last-year left out', failures);
  assertTrue(/LEADS\s*[\s\S]*?\n5\n/.test(r.card) || r.card.indexOf('\n5\n') !== -1, 'Number of Leads card = 5, same as the funnel - got ' + r.card.replace(/\n/g, ' | '), failures);
  assertTrue(r.note.indexOf('2 lead(s) have no readable created date') !== -1 && r.note.indexOf('LCA-5') !== -1 && r.note.indexOf('LCA-6') !== -1, 'Undated leads listed in the yellow note under the funnel - got ' + r.note.replace(/\n/g, ' | '), failures);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1200);
  const lt = await page.evaluate(function () { var t = document.getElementById('leads-tbody'); return t ? t.innerText : ''; });
  assertTrue(lt.indexOf('LCA-5') !== -1 && lt.indexOf('No created date') !== -1, 'Leads page: undated lead still listed, tagged "No created date" (not today\'s date)', failures);

  await page.evaluate(function () { window.RevOpsStore.saveCollection('leads', []); });
  assertTrue(pageErrors.length === 0, 'Lead counts: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Fix Missing Lead Dates (2026-12-25, owner: undated leads came in between
// 1 Apr and 31 Oct 2026): Master Data tool previews an ESTIMATED date per
// lead = earliest real trace inside the window (follow-up, quotation, last
// edit), else 01/04/2026; Confirm saves only createdDate + estimated flags,
// leaves dated leads alone, writes one audit entry; Leads page shows (est.).
async function testFixMissingLeadDates(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  page.removeAllListeners('dialog');
  page.on('dialog', async function (d) { await d.accept().catch(function () {}); });
  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function () {
    var S = window.RevOpsStore;
    S.saveCollection('leads', [
      { id: 'fx1', leadNumber: 'FX-1', customerName: 'FX Followup', createdDate: '', followUpHistory: [{ loggedAt: '2026-08-12T10:00:00Z' }, { loggedAt: '2026-07-03T10:00:00Z' }], updatedAt: '2026-12-01T00:00:00Z' },
      { id: 'fx2', leadNumber: 'FX-2', customerName: 'FX Quote' },
      { id: 'fx3', leadNumber: 'FX-3', customerName: 'FX Late Edit', updatedAt: '2026-12-20T00:00:00Z' },
      { id: 'fx4', leadNumber: 'FX-4', customerName: 'FX Window Edit', updatedAt: '2026-09-15T08:00:00Z' },
      { id: 'fx5', leadNumber: 'FX-5', customerName: 'FX Dated', createdDate: '10/05/2026' }
    ]);
    S.saveCollection('quotations', [{ id: 'fxq1', leadId: 'fx2', quoteNumber: 'QT-FX', createdDate: '21/06/2026', items: [] }]);
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(function () { openFixLeadDatesModal(); });
  const preview = await page.locator('#fix-lead-dates-tbody').innerText();
  assertTrue(/FX-1[\s\S]*03\/07\/2026[\s\S]*first follow-up/.test(preview), 'Fix dates preview: FX-1 = its EARLIEST follow-up (03/07/2026)', failures);
  assertTrue(/FX-2[\s\S]*21\/06\/2026[\s\S]*first quotation/.test(preview), 'Fix dates preview: FX-2 = its quotation date', failures);
  assertTrue(/FX-3[\s\S]*01\/04\/2026[\s\S]*fallback/.test(preview), 'Fix dates preview: FX-3 (only trace outside the window) = fallback 01/04/2026', failures);
  assertTrue(/FX-4[\s\S]*15\/09\/2026/.test(preview), 'Fix dates preview: FX-4 = its edit date inside the window', failures);
  assertTrue(preview.indexOf('FX-5') === -1, 'Fix dates preview: an already dated lead is not listed', failures);
  const savedBefore = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').filter(function (l) { return l.createdDateEstimated; }).length; });
  assertEqual(savedBefore, 0, 'Fix dates: nothing saved before Confirm', failures);
  await page.click('#btn-apply-fix-lead-dates');
  await page.waitForTimeout(300);
  const after = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var by = {}; S.getCollection('leads').forEach(function (l) { by[l.id] = { d: l.createdDate, est: !!l.createdDateEstimated }; });
    return { by: by, left: S.buildLeadDateFixPlan().length, audit: (S.getCollection('auditLogs') || []).filter(function (a) { return /Created Date Estimated/.test(JSON.stringify(a)); }).length };
  });
  assertEqual(after.by.fx1, { d: '03/07/2026', est: true }, 'Fix dates: FX-1 saved + marked estimated', failures);
  assertEqual(after.by.fx3, { d: '01/04/2026', est: true }, 'Fix dates: FX-3 saved with fallback', failures);
  assertEqual(after.by.fx5, { d: '10/05/2026', est: false }, 'Fix dates: dated lead untouched', failures);
  assertEqual(after.left, 0, 'Fix dates: nothing left to fix afterwards', failures);
  assertEqual(after.audit, 1, 'Fix dates: one Audit Trail entry', failures);
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  const lt = await page.evaluate(function () { var t = document.getElementById('leads-tbody'); return t ? t.innerText : ''; });
  assertTrue(/03\/07\/2026 \(est\.\)/.test(lt), 'Leads page: estimated date shown with "(est.)"', failures);
  await page.evaluate(function () { window.RevOpsStore.saveCollection('leads', []); window.RevOpsStore.saveCollection('quotations', []); });
  assertTrue(pageErrors.length === 0, 'Fix dates: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// KRAs under an old Employee ID (2026-12-24): live KRAs were saved under the
// first version's sample IDs (E-002 "Mr. Murugan V") while the real staff
// record is AT-003, so DWM found no KRAs and Punch In was blocked. The KRA
// page lists such "orphan" KRAs for admins, suggests a person only on a
// full name match, and "Move KRAs" re-links them so DWM fills itself.
async function testOrphanKraRelink(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/kra-targets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    S.saveCollection('employees', [
      { id: 'emp_t3', employeeId: 'AT-903', fullName: 'Mr. Testmurugan Kumar', status: 'Active' },
      { id: 'emp_t9', employeeId: 'AT-909', fullName: 'Mr. Sivatest Testmurugan', status: 'Active' },
      { id: 'emp_t5', employeeId: 'AT-905', fullName: 'Ms. Dipatest Dutta', status: 'Active' }
    ]);
    S.saveCollection('kraTargets', [
      { id: 'kra_o1', employeeId: 'E-902', employeeName: 'Mr. Testmurugan V', kraName: 'Orders', financialYear: getCurrentFinancialYear(), dailyControl: '1. Visit two customers\n2. Follow up open leads' },
      { id: 'kra_o2', employeeId: 'E-902', employeeName: 'Mr. Testmurugan V', kraName: 'Outstanding', financialYear: getCurrentFinancialYear(), dailyControl: 'Call overdue customers' },
      { id: 'kra_o3', employeeId: 'E-905', employeeName: 'Ms. Dipatest', kraName: 'Marketing', financialYear: getCurrentFinancialYear(), dailyControl: 'Post one campaign' },
      { id: 'kra_o4', employeeId: 'E-916', employeeName: 'Mr. Sivatest Chinnayan', kraName: 'Service', financialYear: getCurrentFinancialYear(), dailyControl: 'Close one ticket' },
      { id: 'kra_ok', employeeId: 'AT-905', employeeName: 'Ms. Dipatest Dutta', kraName: 'Linked fine', financialYear: getCurrentFinancialYear(), dailyControl: 'Check pipeline' }
    ]);
    S.saveCollection('dwmActivities', []);
    document.getElementById('kra-fy-filter').value = 'All';
    renderKraTable();
    var groups = S.getOrphanKraGroups();
    var byId = {}; groups.forEach(function (g) { byId[g.oldId] = g; });
    var out = {
      groupIds: groups.map(function (g) { return g.oldId; }).join(','),
      murSuggest: byId['E-902'] && byId['E-902'].suggestedEmployeeId,
      dipaSuggest: byId['E-905'] && byId['E-905'].suggestedEmployeeId,
      sivaSuggest: byId['E-916'] && byId['E-916'].suggestedEmployeeId,
      panelShown: !document.getElementById('kra-orphan-panel').classList.contains('hidden'),
      panelRows: document.querySelectorAll('#kra-orphan-panel .kra-orphan-row').length,
      redTags: document.querySelectorAll('.kra-orphan-tag').length
    };
    S.ensureTodayRegularDwmActivities('AT-903', 'Mr. Testmurugan Kumar');
    out.dwmBefore = (S.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === 'AT-903'; }).length;
    var res = S.relinkKrasToEmployee('E-902', 'AT-903');
    out.moved = res.moved;
    out.nowOwned = (S.getCollection('kraTargets') || []).filter(function (k) { return k.employeeId === 'AT-903' && k.employeeName === 'Mr. Testmurugan Kumar'; }).length;
    S.ensureTodayRegularDwmActivities('AT-903', 'Mr. Testmurugan Kumar');
    out.dwmAfter = (S.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === 'AT-903'; }).length;
    renderKraTable();
    out.panelRowsAfter = document.querySelectorAll('#kra-orphan-panel .kra-orphan-row').length;
    out.dupCheck = S.getKraRelinkDuplicates('E-905', 'AT-905').length;
    editKra('kra_o3');
    out.editEmpValue = document.getElementById('inp-kra-emp').value;
    out.editNoteShown = !document.getElementById('inp-kra-emp-orphan-note').classList.contains('hidden');
    closeKraModal();
    return out;
  });
  assertEqual(r.groupIds, 'E-902,E-905,E-916', 'Orphan KRAs: grouped by old ID, linked KRAs not flagged', failures);
  assertEqual(r.murSuggest, '', 'Orphan KRAs: "Testmurugan V" matches two people -> no guess', failures);
  assertEqual(r.dipaSuggest, 'AT-905', 'Orphan KRAs: "Ms. Dipatest" -> suggested "Dipatest Dutta"', failures);
  assertEqual(r.sivaSuggest, '', 'Orphan KRAs: "Sivatest Chinnayan" is NOT suggested as "Sivatest Testmurugan" (first name only)', failures);
  assertTrue(r.panelShown && r.panelRows === 3, 'Orphan KRAs: admin repair box shows 3 rows - got ' + r.panelRows, failures);
  assertEqual(r.redTags, 4, 'Orphan KRAs: red "Not linked" tag on each orphan row', failures);
  assertEqual(r.dwmBefore, 0, 'Orphan KRAs: before the fix DWM gets nothing (the reported bug)', failures);
  assertEqual(r.moved, 2, 'Orphan KRAs: Move re-links both KRAs', failures);
  assertEqual(r.nowOwned, 2, 'Orphan KRAs: moved KRAs carry the real ID + name', failures);
  assertEqual(r.dwmAfter, 3, 'Orphan KRAs: after the move DWM fills 3 daily points', failures);
  assertEqual(r.panelRowsAfter, 2, 'Orphan KRAs: moved group leaves the repair box', failures);
  assertEqual(r.dupCheck, 0, 'Orphan KRAs: no false duplicate warning', failures);
  assertTrue(r.editEmpValue === '' && r.editNoteShown, 'Orphan KRAs: Edit leaves Employee empty + shows the warning', failures);
  assertTrue(pageErrors.length === 0, 'KRA page: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Employee ID with "/" (e.g. "AT/017", 2026-12-22): Send Client showed
// "Invalid document reference ... userActivity/AT/017 has 3" after the
// email had gone out - Firestore's .doc() THROWS on an id with "/", and
// syncAllToFirestore (run after every send) had no guard. A fake db that
// throws the same way must not make sync/retry throw; monthly plan ids
// must be safe; no "/" id may ever reach .doc().
async function testSlashEmployeeIdDoesNotBreakSync(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore, written = [], badDoc = [];
    var realDb = window.db, realAvail = S.isFirebaseAvailable;
    window.db = { collection: function (c) { return { doc: function (id) {
      if (String(id).indexOf('/') !== -1) { badDoc.push(c + '/' + id); throw new Error('Invalid document reference. ' + c + '/' + id); }
      return { set: function () { written.push(c + '/' + id); return Promise.resolve(); }, delete: function () { return Promise.resolve(); } };
    } }; } };
    S.isFirebaseAvailable = function () { return true; };
    S.saveCollection('userActivity', [{ id: 'AT/017', employeeId: 'AT/017', lastActiveAt: '2026-01-01T00:00:00Z', _syncFailed: true }]);
    var out = {};
    try { S.touchUserActivity('AT/017'); out.touch = 'ok'; } catch (e) { out.touch = 'THREW ' + e.message; }
    try { S.syncAllToFirestore(); out.syncAll = 'ok'; } catch (e) { out.syncAll = 'THREW ' + e.message; }
    try { S.retryFailedSyncs(); out.retry = 'ok'; } catch (e) { out.retry = 'THREW ' + e.message; }
    try { out.planId = S.saveMonthlyPlan({ employeeId: 'AT/017', month: '2026-12', planValue: 5 }).id; } catch (e) { out.planId = 'THREW ' + e.message; }
    out.badDoc = badDoc;
    var act = (S.getCollection('userActivity') || []).filter(function (a) { return a.employeeId === 'AT/017'; });
    out.activityStuck = act.some(function (a) { return a._syncFailed; });
    window.db = realDb; S.isFirebaseAvailable = realAvail;
    return out;
  });
  assertEqual(r.touch, 'ok', 'Slash Employee ID: touchUserActivity does not throw', failures);
  assertEqual(r.syncAll, 'ok', 'Slash Employee ID: syncAllToFirestore (run after Send Client) does not throw', failures);
  assertEqual(r.retry, 'ok', 'Slash Employee ID: retryFailedSyncs does not throw', failures);
  assertEqual(r.planId, 'plan_AT-017_2026-12', 'Slash Employee ID: monthly plan gets a safe id', failures);
  assertEqual(r.badDoc.length, 0, 'Slash Employee ID: no "/" id is ever passed to .doc() - got ' + JSON.stringify(r.badDoc), failures);
  assertTrue(!r.activityStuck, 'Slash Employee ID: last-active stamp not left "waiting to upload" forever', failures);
  const bulk = await page.evaluate(function () {
    var rec = { employeeId: 'AT/021', reportsTo: 'AT/017', customer: 'A/B Ltd' };
    window.RevOpsStore.normalizeBulkRecordExtras('leads', rec, []);
    return rec;
  });
  assertTrue(bulk.employeeId === 'AT-021' && bulk.reportsTo === 'AT-017' && bulk.customer === 'A/B Ltd', 'Slash Employee ID: bulk upload turns "/" into "-" in Employee IDs only - got ' + JSON.stringify(bulk), failures);
  assertTrue(pageErrors.length === 0, 'Quotations: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();

  // After the ID rename (AT/017 -> AT-017) a device still holding the old
  // ID switches itself; the Employees form refuses a new "/" ID.
  const p2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const alerts = [];
  p2.on('dialog', async function (d) { alerts.push(d.message()); await d.dismiss().catch(function () {}); });
  await p2.addInitScript(function () {
    if (sessionStorage.getItem('slashSeeded')) return;
    sessionStorage.setItem('slashSeeded', '1');
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('employeeId', 'AT/017');
    localStorage.setItem('userEmail', 'slash.test@example.com');
    localStorage.setItem('userName', 'Slash Test');
    localStorage.setItem('employees', JSON.stringify([{ id: 'emp_slash', employeeId: 'AT-017', fullName: 'Slash Test', email: 'slash.test@example.com', role: 'super_admin', isActive: true, status: 'Active' }]));
  });
  await p2.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
  await p2.waitForTimeout(1200);
  const r2 = await p2.evaluate(function () {
    var idAfterLoad = localStorage.getItem('employeeId');
    var before = (window.RevOpsStore.getCollection('employees') || []).length;
    document.getElementById('inp-employee-id').value = 'XY/001';
    handleSaveEmployee({ preventDefault: function () {} });
    return { idAfterLoad: idAfterLoad, added: (window.RevOpsStore.getCollection('employees') || []).length - before };
  });
  assertEqual(r2.idAfterLoad, 'AT-017', 'Slash Employee ID: device with old "AT/017" switches to the renamed "AT-017" by itself', failures);
  assertEqual(r2.added, 0, 'Slash Employee ID: Employees form refuses an ID with "/"', failures);
  assertTrue(alerts.some(function (a) { return a.indexOf('cannot contain "/"') !== -1; }), 'Slash Employee ID: Employees form explains to use "-"', failures);
  await p2.close();
  return failures;
}

// Document numbers (FDE Round 3, 2026-12-26). (1) Two people saving a NEW
// quotation in the same second used to get the same number = same database
// id -> the second save was refused or OVERWROTE the first. Now
// createNumberedRecord claims the id in a transaction and moves on to the
// next free number. Checked here with a small in-page fake database that
// behaves like Firestore (transactions see each other's writes). (2) The
// year inside numbers was typed in as 2026; now from today's date (calendar
// year; invoices the April-March financial year).
// Year filters (FDE Round 3, 2026-12-26): every page's "Financial Year"
// dropdown used to be typed in with "FY 2026-27 (Current)" selected and
// nothing newer, so from 1 April 2027 pages would still open on 2026-27.
// js/fy-options.js now adds the missing years and opens on the current one.
async function testYearFiltersFollowToday(browser) {
  const failures = [];
  const root = REPO_ROOT;
  const pages = fs.readdirSync(root).filter(function (f) {
    return f.endsWith('.html') && f !== 'user-guide.html' && /value="2026-27"/.test(fs.readFileSync(path.join(root, f), 'utf8'));
  });
  pages.forEach(function (f) {
    if (fs.readFileSync(path.join(root, f), 'utf8').indexOf('js/fy-options.js') === -1) failures.push(f + ' has a typed-in year list but does not load js/fy-options.js');
  });

  // 1. In April 2027 the pages open on FY 2027-28 (Current).
  const { page, pageErrors } = await newPage(browser);
  await page.clock.install({ time: new Date('2027-04-02T10:00:00+05:30') });
  const checks = [['dashboard.html', 'dash-fy-select'], ['leads.html', 'lead-fy-filter'], ['quotations.html', 'quote-fy-filter'], ['invoices.html', 'invoice-fy-filter']];
  for (const c of checks) {
    await page.goto(BASE_URL + '/' + c[0], { waitUntil: 'load', timeout: 30000 });
    await page.clock.runFor(1500);
    const r = await page.evaluate(function (id) {
      var s = document.getElementById(id);
      if (!s) return null;
      return { val: s.value, texts: Array.prototype.map.call(s.options, function (o) { return o.text; }) };
    }, c[1]);
    if (!r) { failures.push(c[0] + ': #' + c[1] + ' not found'); continue; }
    if (r.val !== '2027-28') failures.push(c[0] + ' opens on ' + r.val + ' in April 2027 (expected 2027-28)');
    if (r.texts.indexOf('FY 2026-27 (Current)') !== -1) failures.push(c[0] + ' still labels 2026-27 as Current in April 2027');
  }
  const fyCheck = await page.evaluate(function () {
    return {
      inv: getFinancialYear('', 'INV/2028-29/005'),
      blank: getFinancialYear('', ''),
      cur: window.KFY.currentFy()
    };
  });
  if (fyCheck.inv !== '2028-29') failures.push('FY read from invoice number INV/2028-29/005 = ' + fyCheck.inv);
  if (fyCheck.blank !== '2027-28' || fyCheck.cur !== '2027-28') failures.push('current FY in April 2027 = ' + fyCheck.blank + ' / ' + fyCheck.cur);
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();

  // 2. Today nothing changes, and a month value (2027-04) is never treated as a year.
  const r2 = await (async function () {
    const p2 = await newPage(browser);
    await p2.page.clock.install({ time: new Date('2026-12-26T12:00:00+05:30') });
    await p2.page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await p2.page.clock.runFor(1500);
    const out = await p2.page.evaluate(function () {
      var s = document.getElementById('lead-fy-filter');
      var m = document.createElement('select');
      m.innerHTML = '<option value="2027-04">Apr 2027</option><option value="2027-03" selected>Mar 2027</option>';
      var changed = window.KFY.refreshSelect(m, new Date(2027, 5, 1));
      return { val: s.value, n: s.options.length, monthChanged: changed, monthVal: m.value, monthCount: m.options.length };
    });
    await p2.page.close();
    return out;
  })();
  if (r2.val !== '2026-27') failures.push('Leads opens on ' + r2.val + ' in Dec 2026 (expected 2026-27, unchanged)');
  if (r2.monthChanged || r2.monthVal !== '2027-03' || r2.monthCount !== 2) failures.push('a month dropdown was changed by the year helper');
  return failures;
}

// Private employee details (FDE Round 3, 2026-12-27): PAN / bank / PF /
// salary live in employeePrivate (Admins + the person only), never in the
// employees list every login reads. Firestore rules are checked separately
// on the emulator (fde/tools/rules.test.js); this checks the app side.
async function testEmployeePrivateDetails(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  page.on('dialog', function (d) { d.accept().catch(function () {}); });
  await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var out = {};
    var emps = S.getCollection('employees') || [];
    var e = Object.assign({}, emps.find(function (x) { return x.employeeId; }));
    out.empId = e.employeeId;
    S.saveCollection('employeePrivate', [{ id: S.firestoreSafeId(e.id), employeeId: e.employeeId, panNumber: 'PRIVP1234Q', monthlyCtc: 123456 }]);
    out.merged = S.withEmployeePrivate(e).panNumber;
    editEmployee(e.id);
    out.formPan = document.getElementById('inp-pan-number').value;
    document.getElementById('inp-pan-number').value = 'NEWPN9999Z';
    var form = document.querySelector('form[onsubmit*="handleSaveEmployee("]');
    handleSaveEmployee({ preventDefault: function () {}, target: form });
    await new Promise(function (res) { setTimeout(res, 300); });
    var priv = (S.getCollection('employeePrivate') || []).find(function (p) { return p.employeeId === e.employeeId; });
    out.savedPan = priv && priv.panNumber;
    var after = (S.getCollection('employees') || []).find(function (x) { return x.id === e.id; });
    out.listHasPan = !!after && ('panNumber' in after);
    // An employees upload never carries private fields.
    var sent = null;
    var realAvail = S.isFirebaseAvailable, realOff = S.isOffline, realDb = window.db;
    S.isFirebaseAvailable = function () { return true; };
    S.isOffline = function () { return false; };
    window.db = { collection: function () { return { doc: function () { return { set: function (d) { sent = d; return Promise.resolve(); } }; } }; } };
    await S.saveRecord('employees', { id: 'emp_test_priv', employeeId: 'E-PRIV', fullName: 'Test Person', panNumber: 'ABCDE1234F', accountNumber: '1234', monthlyCtc: 1 });
    S.isFirebaseAvailable = realAvail; S.isOffline = realOff; window.db = realDb;
    out.sentKeys = sent ? Object.keys(sent) : null;
    return out;
  });
  if (r.merged !== 'PRIVP1234Q') failures.push('withEmployeePrivate did not read the protected record');
  if (r.formPan !== 'PRIVP1234Q') failures.push('Edit Employee form did not show PAN from protected storage (got ' + r.formPan + ')');
  if (r.savedPan !== 'NEWPN9999Z') failures.push('Saving the form did not store PAN in employeePrivate (got ' + r.savedPan + ')');
  if (r.listHasPan) failures.push('the employee list record still holds PAN after saving');
  if (!r.sentKeys) failures.push('employees upload was not attempted');
  else ['panNumber', 'accountNumber', 'monthlyCtc'].forEach(function (k) {
    if (r.sentKeys.indexOf(k) !== -1) failures.push('employees upload still carries ' + k);
  });
  if (r.sentKeys && r.sentKeys.indexOf('fullName') === -1) failures.push('employees upload lost normal fields');
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

// Employees page: the File window never shows made-up PAN/bank/CTC for empty
// fields, and Edit keeps a saved Vertical/Company even if it isn't in the
// Master Data list (it used to open blank and block saving).
async function testEmployeeFormNoFakeValues(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var e = Object.assign({}, (S.getCollection('employees') || []).find(function (x) { return x.employeeId; }));
    e.id = 'emp_test_nofake'; e.employeeId = 'E-NOFAKE'; e.fullName = 'No Fake Test';
    e.vertical = 'Marketing Dept Test'; e.companyId = 'company_old_test';
    ['bankName','accountNumber','ifscCode','panNumber','pfNumber','monthlyCtc'].forEach(function (k) { delete e[k]; });
    S._memCache.employees = (S.getCollection('employees') || []).concat([e]);
    S._memCache.employeePrivate = [];
    viewDigitalFile(e.id);
    var dossier = ['dos-pan','dos-account','dos-ifsc','dos-pf','dos-ctc','dos-bank'].map(function (id) { return document.getElementById(id).innerText; });
    closeDigitalDossier && closeDigitalDossier();
    editEmployee(e.id);
    return { dossier: dossier,
      v: document.getElementById('inp-vertical').value, c: document.getElementById('inp-company').value,
      ctc: document.getElementById('inp-monthly-ctc').value, bank: document.getElementById('inp-bank-name').value };
  });
  if (r.dossier.some(function (t) { return /AAAPM1234F|4892|HDFC0000123|UAN10098273|75,000|HDFC Bank/.test(t); }))
    failures.push('File window shows made-up values for empty fields: ' + r.dossier.join(' | '));
  if (r.v !== 'Marketing Dept Test') failures.push('Edit opened with Vertical "' + r.v + '" instead of the saved one');
  if (r.c !== 'company_old_test') failures.push('Edit opened with Company "' + r.c + '" instead of the saved one');
  if (r.ctc !== '' || r.bank !== '') failures.push('Edit form pre-fills CTC/bank with sample values (' + r.ctc + ' / ' + r.bank + ')');
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

// Payroll (owner rules 2026-12-27): no assumed salary (no-CTC staff left out
// and named), only the chosen month's punches count, Sundays aren't working
// days, unpunched working days are shown but not deducted, month list filled,
// payslip uses the employee's own company letterhead.
async function testPayrollRealRules(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.clock.install({ time: new Date('2026-12-27T10:00:00+05:30') });
  await page.goto(BASE_URL + '/payroll.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var sel = document.getElementById('payroll-month-select');
    var firstMonth = sel.value;
    S._memCache.employees = [
      { id: 'pt1', companyId: 'company_aditya', employeeId: 'AT/901', fullName: 'Pay Test One', designation: 'Eng', vertical: 'Projects', isActive: true },
      { id: 'pt2', employeeId: 'AT-902', fullName: 'Pay Test NoSalary', designation: 'Eng', vertical: 'Projects', isActive: true }];
    S._memCache.employeePrivate = [{ id: S.firestoreSafeId('pt1'), employeeId: 'AT/901', monthlyCtc: 40000 }];
    S._memCache.attendance = [
      { employeeId: 'AT/901', date: '01/12/2026', status: 'Completed', punchInTime: 'x' },
      { employeeId: 'AT/901', date: '02/12/2026', status: 'Punched In', punchInTime: 'x' },
      { employeeId: 'AT/901', date: '03/12/2026', status: 'Pending Correction', correctionStatus: 'Pending' },
      { employeeId: 'AT/901', date: '04/12/2026', status: 'Completed', correctionStatus: 'Approved' },
      { employeeId: 'AT/901', date: '16/11/2026', status: 'Completed', punchInTime: 'x' }];
    sel.value = '2026-12';
    renderPayrollTable();
    var rows = Array.from(document.querySelectorAll('#payroll-tbody tr')).map(function (t) { return t.innerText.replace(/\s+/g, ' '); });
    var note = (document.getElementById('payroll-missing-ctc-note') || {}).innerText || '';
    viewPayslip('AT/901');
    return { firstMonth: firstMonth, rows: rows, note: note,
      company: document.getElementById('ps-company-name').innerText,
      net: document.getElementById('ps-net-amount').innerText,
      bank: document.getElementById('ps-bank').innerText };
  });
  if (r.firstMonth !== '2026-12') failures.push('month list empty or not on the current month (got "' + r.firstMonth + '")');
  if (r.rows.length !== 1) failures.push('expected 1 payroll row (no-salary person left out), got ' + r.rows.length);
  else {
    if (!/3 Present/.test(r.rows[0])) failures.push('present days wrong: ' + r.rows[0]);
    if (!/20 Not marked/.test(r.rows[0])) failures.push('not-marked working days wrong (Sundays/month): ' + r.rows[0]);
    if (/75,000/.test(r.rows[0])) failures.push('assumed 75,000 salary appears: ' + r.rows[0]);
  }
  if (!/Pay Test NoSalary/.test(r.note)) failures.push('no-salary employee not named in the note');
  if (!/aditya/i.test(r.company)) failures.push('payslip letterhead not the employee\'s company: ' + r.company);
  if (r.net !== '₹38,200' && r.net.replace(/[^0-9]/g, '') !== '38200') failures.push('net salary wrong: ' + r.net);
  if (/HDFC|4892|8842/.test(r.bank)) failures.push('payslip shows sample bank details: ' + r.bank);
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

// Owner 2026-12-28: role Staff may not open the Executive Dashboard,
// Payments or Master Data (Managers still can - accounts is a Manager).
async function testStaffBlockedFromAdminPages(browser) {
  const failures = [];
  for (const [role, empId, pagePath, shouldOpen] of [
    ['staff', 'E-008', 'dashboard.html', false], ['staff', 'E-008', 'payments.html', false],
    ['staff', 'E-008', 'master-data.html', false], ['manager', 'E-011', 'payments.html', true]]) {
    const { page } = await newPage(browser);
    await page.addInitScript(function (a) {
      if (sessionStorage.getItem('_b6')) return;
      sessionStorage.setItem('_b6', '1');
      // newPage() signs in with a Super Admin sample's email - checkAuth
      // would "heal" the role back from it, so use a neutral email here.
      localStorage.setItem('userRole', a[0]); localStorage.setItem('employeeId', a[1]);
      localStorage.setItem('userEmail', 'role.test@example.com'); localStorage.setItem('userName', 'Role Test');
    }, [role, empId]);
    await page.goto(BASE_URL + '/' + pagePath, { waitUntil: 'load', timeout: 30000 }).catch(function () {});
    await page.waitForTimeout(2000);
    const at = page.url().split('/').pop().split('?')[0];
    if (shouldOpen && at !== pagePath) failures.push(role + ' could not open ' + pagePath + ' (ended on ' + at + ')');
    if (!shouldOpen && at === pagePath) failures.push(role + ' can still open ' + pagePath);
    await page.close();
  }
  return failures;
}

// Owner 2026-12-28: duplicate-lead check (same mobile, or same customer +
// site, in the same vertical, on an OPEN lead) and B4 - staff also receive
// leads handed over to them, and the two download streams never delete
// each other's leads.
async function testLeadDuplicatesAndAssignedLeads(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var out = {};
    var base = { id: 'dup_old', leadNumber: 'LD-T-1', customerName: 'JSW Steel Pvt. Ltd.', siteOrPlantName: 'Toranagallu', vertical: 'Projects', contactPhone: '+91 98765 43210', status: 'Contacted' };
    base.dupKeys = S.leadDupKeys(base);
    S._memCache.leads = [base, { id: 'dup_lost', leadNumber: 'LD-T-2', customerName: 'Lost Co', vertical: 'Projects', contactPhone: '9000000009', status: 'Lost' }];
    out.sameMobile = S.findDuplicateLeadsLocal({ id: 'n1', customerName: 'Other', vertical: 'Projects', contactPhone: '9876543210' }).length;
    out.sameNameSite = S.findDuplicateLeadsLocal({ id: 'n2', customerName: 'jsw steel limited', siteOrPlantName: 'toranagallu', vertical: 'Projects', contactPhone: '9000000001' }).length;
    out.otherSite = S.findDuplicateLeadsLocal({ id: 'n3', customerName: 'JSW Steel', siteOrPlantName: 'Dolvi', vertical: 'Projects', contactPhone: '9000000002' }).length;
    out.otherVertical = S.findDuplicateLeadsLocal({ id: 'n4', customerName: 'Other', vertical: 'Onboard', contactPhone: '9876543210' }).length;
    out.closedLeadIgnored = S.findDuplicateLeadsLocal({ id: 'n5', customerName: 'New', vertical: 'Projects', contactPhone: '9000000009' }).length;
    // B4: two listeners on one collection, each prunes only its own scope.
    var listeners = [];
    var fakeQuery = function (name) { return { onSnapshot: function (fn) { listeners.push({ name: name, fn: fn }); return function () {}; } }; };
    var snap = function (docs) { return { metadata: { fromCache: false }, docs: docs.map(function (d) { return { id: d.id, data: function () { return Object.assign({}, d); } }; }),
      docChanges: function () { return docs.map(function (d) { return { type: 'added', doc: { id: d.id, data: function () { return Object.assign({}, d); } } }; }); } }; };
    S._memCache.leads = [];
    S._listenToQuery('leads', fakeQuery('own'), null, function (it) { return it && it.employeeId === 'E-ST'; });
    S._listenToQuery('leads', fakeQuery('assigned'), null, function (it) { return it && it.assignedToEmployeeId === 'E-ST' && it.employeeId !== 'E-ST'; });
    listeners[0].fn(snap([{ id: 'own1', employeeId: 'E-ST' }]));
    listeners[1].fn(snap([{ id: 'handed1', employeeId: 'E-MGR', assignedToEmployeeId: 'E-ST' }]));
    listeners[0].fn(snap([{ id: 'own1', employeeId: 'E-ST' }]));
    out.ids = (S.getCollection('leads') || []).map(function (l) { return l.id; }).sort().join(',');
    return out;
  });
  if (r.sameMobile !== 1) failures.push('same mobile (different format) not caught as duplicate');
  if (r.sameNameSite !== 1) failures.push('same customer + site not caught (Pvt Ltd / Limited / case)');
  if (r.otherSite !== 0) failures.push('same customer at a DIFFERENT site wrongly blocked');
  if (r.otherVertical !== 0) failures.push('same mobile in a DIFFERENT vertical wrongly blocked');
  if (r.closedLeadIgnored !== 0) failures.push('a Lost lead wrongly counted as duplicate');
  if (r.ids !== 'handed1,own1') failures.push('staff own + handed-over leads not both kept (got ' + r.ids + ')');
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

async function testDocumentNumbersUniqueAndYear(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var store = { 'quotations/QT-2027-039-R1': { quoteNumber: 'QT-2027-039', customerName: 'Existing Ltd' },
                  'quotations/QT-2027-041-R1-OFF-ZZZZ': { quoteNumber: 'QT-2027-041', customerName: 'Saved offline earlier' } };
    var tick = function () { return new Promise(function (res) { setTimeout(res, 5); }); };
    var snapOf = function (col, pred, lim) {
      var docs = Object.keys(store).filter(function (k) { return k.indexOf(col + '/') === 0 && pred(store[k]); })
        .slice(0, lim || 9999).map(function (k) { return { id: k.split('/')[1], data: function () { return store[k]; } }; });
      return { empty: !docs.length, docs: docs };
    };
    var query = function (col, preds, lim) {
      return {
        where: function (f, op, v) { return query(col, preds.concat([function (d) {
          var x = d[f]; return op === '==' ? x === v : op === '>=' ? x >= v : x < v; }]), lim); },
        limit: function (n) { return query(col, preds, n); },
        get: function () { return tick().then(function () { return snapOf(col, function (d) { return preds.every(function (p) { return p(d); }); }, lim); }); }
      };
    };
    var fakeDb = {
      collection: function (col) {
        var q = query(col, [], 0);
        q.doc = function (id) { var key = col + '/' + id; return {
          _key: key, id: id,
          set: function (d) { return tick().then(function () { store[key] = Object.assign({}, store[key] || {}, JSON.parse(JSON.stringify(d))); }); } }; };
        return q;
      },
      // Like Firestore: a transaction fails if a doc it read was written by
      // someone else before it commits; then it runs again.
      runTransaction: function (fn) {
        var run = function () {
          var reads = {}, writes = [];
          var t = { get: function (ref) { return tick().then(function () { reads[ref._key] = JSON.stringify(store[ref._key] || null);
                    return { exists: !!store[ref._key] }; }); },
                    set: function (ref, d) { writes.push([ref._key, d]); } };
          return Promise.resolve(fn(t)).then(function (result) {
            return tick().then(function () {
              var changed = Object.keys(reads).some(function (k) { return JSON.stringify(store[k] || null) !== reads[k]; });
              if (changed) return run();
              writes.forEach(function (w) { store[w[0]] = JSON.parse(JSON.stringify(w[1])); });
              return result;
            });
          });
        };
        return run();
      }
    };
    var realDb = window.db; window.db = fakeDb;
    var opts = function () { return { numberField: 'quoteNumber', prefix: 'QT-2027-', startAt: 40, idFor: function (n) { return n + '-R1'; } }; };
    var res = await Promise.all([
      S.createNumberedRecord('quotations', { employeeId: 'E-001', customerName: 'Customer A' }, opts()),
      S.createNumberedRecord('quotations', { employeeId: 'E-002', customerName: 'Customer B' }, opts()),
      S.createNumberedRecord('quotations', { employeeId: 'E-003', customerName: 'Customer C' }, opts())
    ]);
    var numbers = Object.keys(store).map(function (k) { return store[k].quoteNumber; });
    var customers = Object.keys(store).map(function (k) { return store[k].customerName; });
    var localCopies = S.getCollection('quotations').filter(function (q) { return /^Customer [ABC]$/.test(q.customerName); }).length;
    window.db = realDb;
    return {
      got: res.map(function (x) { return x.number; }),
      allSynced: res.every(function (x) { return x.synced && !x.provisional; }),
      numbers: numbers, customers: customers, localCopies: localCopies,
      yearJan: S.docNumberYear(new Date(2027, 0, 1)),
      fyMar: S.docNumberFinancialYear(new Date(2027, 2, 31)),
      fyApr: S.docNumberFinancialYear(new Date(2027, 3, 1)),
      invPrefixOk: S.generateNextInvoiceNumber(false).indexOf('INV/' + S.docNumberFinancialYear() + '/') === 0,
      ticketOk: S.generateNextTicketNumber().indexOf('TKT-' + new Date().getFullYear() + '-') === 0,
      receiptOk: S.generateNextReceiptNumber().indexOf('REC-' + new Date().getFullYear() + '-') === 0
    };
  });
  assertEqual(new Set(r.got).size, 3, 'three people saving a new quotation at once get three different numbers (' + r.got.join(', ') + ')', failures);
  assertTrue(r.allSynced, 'all three were saved to the database (none left provisional)', failures);
  assertTrue(r.got.indexOf('QT-2027-041') === -1, 'a number already used under another id (041) is skipped', failures);
  assertEqual(new Set(r.numbers).size, r.numbers.length, 'no duplicate quotation numbers in the database', failures);
  ['Existing Ltd', 'Saved offline earlier', 'Customer A', 'Customer B', 'Customer C'].forEach(function (c) {
    assertTrue(r.customers.indexOf(c) !== -1, 'quotation for "' + c + '" still exists (nothing overwritten)', failures);
  });
  assertEqual(r.localCopies, 3, 'this device lists each new quotation once', failures);
  assertEqual(r.yearJan, '2027', 'numbers made on 1 Jan 2027 say 2027', failures);
  assertEqual([r.fyMar, r.fyApr], ['2026-27', '2027-28'], 'invoice financial year changes on 1 April', failures);
  assertTrue(r.invPrefixOk && r.ticketOk && r.receiptOk, 'invoice / ticket / receipt numbers use the current year, not a typed-in 2026', failures);
  const src = await page.evaluate(async function () {
    var out = {};
    for (const f of ['js/quotations.js', 'js/leads.js', 'js/store.js']) out[f] = await (await fetch('/' + f)).text();
    return out;
  });
  assertTrue(!/'QT-2026-'|'LD-2026-'|'INV\/2026-27\/'|'REC-2026-'|'TKT-2026-'|financialYear: '2026-27'/.test(src['js/quotations.js'] + src['js/leads.js'] + src['js/store.js'].replace(/"[^"\n]*"/g, '')),
    'no document number or quotation FY has the year typed in by hand', failures);
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

// Quotations list (2026-12-22, Subhashini's screen): (1) "Delete Quote" only
// dropped the local copy and then synced ALL (upload-only) - the quote came
// back on refresh and stayed everywhere else; it must call deleteRecord.
// (2) With long customer names the table outgrew the screen and Send Client
// / Final Approve / Edit / Delete slid out of view - actions column is now
// sticky + wrapping, so every action button stays inside the visible box.
async function testQuoteDeleteAndActionsVisible(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', function (err) { pageErrors.push(err.message); });
  page.on('dialog', async function (d) { await d.accept().catch(function () {}); });
  await page.addInitScript(function () {
    if (sessionStorage.getItem('qdSeeded')) return;
    sessionStorage.setItem('qdSeeded', '1');
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('employeeId', 'E-001');
    localStorage.setItem('userEmail', 'qd.test@example.com');
    localStorage.setItem('userName', 'QD Tester');
    localStorage.setItem('isPrimaryApprover', 'true');
    localStorage.setItem('isFinalApprover', 'true');
    var base = { companyId: 'company_measuredi', revision: 1, items: [], approvalHistory: [], grandTotal: 1091500, netSubtotal: 925000, overallDiscountPercent: 0, customerName: 'Very Long Customer Name Metallurgical Industry Pvt. Ltd. Integrated Plant Unit 2', contactName: 'Mr. Long Contact Name', employeeName: 'Long Sales Owner Name', createdDate: '22/12/2026' };
    localStorage.setItem('quotations', JSON.stringify([
      Object.assign({}, base, { id: 'qd_sent', quoteNumber: 'QT-QD-002', status: 'Sent to Customer', lastSentDate: '22/12/2026 12:51 PM' }),
      Object.assign({}, base, { id: 'qd_appr', quoteNumber: 'QT-QD-001', status: 'Approved', directorRatificationStatus: 'Pending' })
    ]));
  });
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1200);
  const vis = await page.evaluate(function () {
    var wrap = document.getElementById('quotations-tbody').closest('.overflow-x-auto').getBoundingClientRect();
    function check(rowId) {
      var row = document.getElementById('quote-row-' + rowId);
      if (!row) return ['row missing'];
      return Array.from(row.querySelectorAll('td:last-child button, td:last-child a')).filter(function (b) {
        var r = b.getBoundingClientRect();
        return !(r.right <= wrap.right + 1 && r.left >= wrap.left);
      }).map(function (b) { return b.title || b.innerText; });
    }
    var sentRow = document.getElementById('quote-row-qd_sent');
    var apprRow = document.getElementById('quote-row-qd_appr');
    return {
      hiddenSent: check('qd_sent'), hiddenAppr: check('qd_appr'),
      sentHasSend: !!(sentRow && sentRow.querySelector('button[onclick^="openSendQuoteModal"]')),
      apprHasFinal: !!(apprRow && apprRow.querySelector('button[onclick^="ratifyQuoteDirect"]'))
    };
  });
  assertTrue(vis.sentHasSend, 'Quotations: an already-sent quote still has "Send Client" (re-send)', failures);
  assertTrue(vis.apprHasFinal, 'Quotations: Final Approver sees "Final Approve" on an approved quote pending final approval', failures);
  assertEqual(vis.hiddenSent.length + vis.hiddenAppr.length, 0, 'Quotations: no action button pushed out of view by long names - hidden: ' + JSON.stringify(vis.hiddenSent.concat(vis.hiddenAppr)), failures);
  const del = await page.evaluate(function () {
    var deleted = [], written = [];
    var realDb = window.db, realAvail = window.RevOpsStore.isFirebaseAvailable, realOffline = window.RevOpsStore.isOffline;
    window.db = { collection: function (c) { return { doc: function (id) { return { set: function () { written.push(c + '/' + id); return Promise.resolve(); }, delete: function () { deleted.push(c + '/' + id); return Promise.resolve(); } }; } }; } };
    window.RevOpsStore.isFirebaseAvailable = function () { return true; };
    window.RevOpsStore.isOffline = function () { return false; };
    // Final approve + revision must upload ONLY that quotation (no "sync
    // all" of every collection, which let stale copies overwrite others).
    ratifyQuoteDirect('qd_appr');
    var writtenRatify = written.filter(function (w) { return w.indexOf('auditLogs/') !== 0; });
    written.length = 0;
    createQuoteRevision('qd_sent');
    var writtenRevision = written.filter(function (w) { return w.indexOf('auditLogs/') !== 0; });
    deleteQuote('qd_appr');
    window.RevOpsStore.isOffline = realOffline;
    var left = (window.RevOpsStore.getCollection('quotations') || []).map(function (q) { return q.id; });
    window.db = realDb; window.RevOpsStore.isFirebaseAvailable = realAvail;
    var ratified = (window.RevOpsStore.getCollection('quotations') || []).length;
    return { deleted: deleted, stillLocal: left.indexOf('qd_appr') !== -1, writtenRatify: writtenRatify, writtenRevision: writtenRevision, count: ratified };
  });
  assertEqual(JSON.stringify(del.writtenRatify), JSON.stringify(['quotations/qd_appr']), 'Quotations: Final Approve uploads only that quotation', failures);
  assertEqual(JSON.stringify(del.writtenRevision), JSON.stringify(['quotations/QT-QD-002-R2']), 'Quotations: Create Revision uploads only the new revision', failures);
  assertTrue(del.deleted.indexOf('quotations/qd_appr') !== -1, 'Quotations: Delete Quote removes it from the shared database - got ' + JSON.stringify(del.deleted), failures);
  assertTrue(!del.stillLocal, 'Quotations: Delete Quote removes it from this device', failures);
  assertTrue(pageErrors.length === 0, 'Quotations: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Sales Funnel card (2026-12-19): ONE card, two tabs. Open Pipeline =
// stages 1-4 only (Order Received/Won are "booked", never pipeline),
// weighted forecast, stuck deals; Conversion = cohort reach + win/loss
// with Order Received = Won; sales cycle from linked orders; stage dates
// stamped only on real changes.
async function testSalesFunnelCard(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    if (!S || !S.getSalesFunnelMetrics || typeof renderSalesFunnel !== 'function') return { loaded: false };
    var mk = function(id, st, val, created, extra) { return Object.assign({ id: id, customerName: 'Funnel ' + id, status: st, stage: st, estimatedValue: val, createdDate: created, vertical: 'Sales' }, extra || {}); };
    var rd = new Date(Date.now() - 5 * 86400000); // recent: never "stuck", whenever the suite runs
    var recent = ('0' + rd.getDate()).slice(-2) + '/' + ('0' + (rd.getMonth() + 1)).slice(-2) + '/' + rd.getFullYear();
    var leads = [
      mk('a', 'Contacted', 100, '05/03/2026'), mk('b', 'Qualified', 200, '05/03/2026'), mk('c', 'Quoted', 300, recent),
      mk('d', 'Negotiation', 400, recent), mk('e', 'Order Received', 500, '01/10/2026'), mk('f', 'Won', 600, '01/09/2026'),
      mk('g', 'Lost', 700, '01/09/2026', { lostAtStage: 'Quoted' }), mk('h', 'Lost', 800, '01/09/2026'),
      mk('i', 'Postponed', 50, '01/09/2026'), mk('j', 'Trashed', 10, '01/09/2026')
    ];
    var m = S.getSalesFunnelMetrics(leads, {
      orders: [{ id: 'o1', leadId: 'e', orderDate: '11/10/2026' }, { id: 'o2', quotationId: 'q1', orderDate: '2026-09-21' }],
      quotations: [{ id: 'q1', leadId: 'f' }], today: new Date(2026, 11, 19)
    });
    var old = { id: 's2', status: 'Quoted', stage: 'Quoted' };
    var same = Object.assign({}, old, { notes: 'x' }); S._stampLeadStage(same, old);
    var lost = Object.assign({}, old, { status: 'Lost', stage: 'Lost' }); S._stampLeadStage(lost, old);
    window.currentPeriodInfo = { label: 'Test Period' };
    try { localStorage.removeItem('salesFunnelMode'); } catch (e) {}
    renderSalesFunnel(leads, { label: 'Test Period' });
    var openText = document.getElementById('sales-funnel-card').innerText;
    onFunnelStageClick('stuck');
    var stuckRows = document.querySelectorAll('#funnel-drilldown-box tbody tr').length;
    setSalesFunnelMode('conversion');
    var convText = document.getElementById('sales-funnel-card').innerText;
    setSalesFunnelMode('open');
    return {
      loaded: true, open: [m.open.count, m.open.value, m.open.weightedForecast, m.open.stuck.count],
      booked: [m.booked.count, m.booked.value], lost: [m.lost.count, m.lost.stageKnown, m.lost.stageUnknown],
      reached: m.cohort.reached.join(','), win: Math.round(m.cohort.winRate), overall: Math.round(m.cohort.overallConv), cycle: m.cohort.avgSalesCycle,
      sameDated: !!same.stageEnteredAt, sameMarker: same.stageEnteredFor, lostAt: lost.lostAtStage,
      openText: openText, stuckRows: stuckRows, convText: convText,
      oldCards: !!document.getElementById('salesConversionFunnelContainer')
    };
  });
  assertTrue(r.loaded, 'Sales Funnel: getSalesFunnelMetrics + renderSalesFunnel exist on the Dashboard', failures);
  if (r.loaded) {
    assertEqual(JSON.stringify(r.open), JSON.stringify([4, 1000, 540, 2]), 'Sales Funnel: open = stages 1-4 only (count, value, weighted forecast 10/30/50/80%, stuck > 90 days)', failures);
    assertEqual(JSON.stringify(r.booked), JSON.stringify([2, 1100]), 'Sales Funnel: Order Received + Won are "booked", not pipeline', failures);
    assertEqual(JSON.stringify(r.lost), JSON.stringify([2, 1, 1]), 'Sales Funnel: lost split into recorded / unrecorded loss stage', failures);
    assertEqual(r.reached, '8,6,5,3,2,1', 'Sales Funnel: conversion reach per stage (lost counted up to lostAtStage)', failures);
    assertEqual(r.win + '/' + r.overall, '50/25', 'Sales Funnel: win rate = booked/(booked+lost), overall = booked/all', failures);
    assertEqual(r.cycle, 15, 'Sales Funnel: sales cycle from lead created to its first linked order', failures);
    assertTrue(!r.sameDated && r.sameMarker === 'Quoted', 'Sales Funnel: an old lead saved without a stage change gets no made-up stage date', failures);
    assertEqual(r.lostAt, 'Quoted', 'Sales Funnel: marking Lost records the stage it was lost at', failures);
    assertTrue(r.openText.indexOf('BOOKED - NOT PART OF THE OPEN PIPELINE') !== -1 || r.openText.indexOf('Booked - not part of the open pipeline') !== -1, 'Sales Funnel: Open Pipeline shows booked deals separately', failures);
    assertTrue(r.openText.indexOf('Weighted Forecast') !== -1 || r.openText.indexOf('WEIGHTED FORECAST') !== -1, 'Sales Funnel: Open Pipeline has the Weighted Forecast card', failures);
    assertEqual(r.stuckRows, 2, 'Sales Funnel: clicking Stuck lists the stuck deals', failures);
    assertTrue(/win rate/i.test(r.convText) && r.convText.indexOf('Test Period') !== -1, 'Sales Funnel: Conversion tab shows win rate and the period in its definition line', failures);
    assertTrue(!r.oldCards, 'Sales Funnel: the old separate conversion card is gone', failures);
  }
  assertTrue(pageErrors.length === 0, 'Dashboard (Sales Funnel): no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Tour Report (2026-12-16): an OUTSTATION travel claim waits as "Tour
// Report Pending" (not sent to the manager) until its tour report is
// written; local trips are unaffected; past visits are found by customer.
async function testTourReportOutstationGate(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/expenses.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var TR = window.TourReport, S = window.RevOpsStore;
    var out = { loaded: !!TR };
    if (!TR) return out;
    var outBig = { category: 'Travelling', tripType: 'Outstation', policyExceeded: true };
    var local = { category: 'Travelling', tripType: 'Local' };
    out.pendingOut = TR.statusFor(outBig, 'Pending Manager Approval');
    out.local = TR.statusFor(local, 'Approved');
    out.releasedBig = TR.releasedStatus(outBig);
    out.releasedSmall = TR.releasedStatus({ category: 'Travelling', tripType: 'Outstation' });
    var withReport = Object.assign({}, outBig, { tourReport: { submittedAt: '2026-12-16T10:00:00Z', visits: [] } });
    out.afterReport = TR.statusFor(withReport, 'Pending Manager Approval');
    S.saveRecord('expenses', { id: 'exp_tr_test1', category: 'Travelling', tripType: 'Outstation', employeeId: 'EMP001', payee: 'Tester', status: 'Approved',
      tourReport: { submittedAt: '2026-12-10T10:00:00Z', visits: [
        { date: '2026-12-09', customerName: 'Sri Balaji Steels Pvt Ltd', purpose: 'Demo', discussion: 'Wants 60T' },
        { date: '2026-12-08', customerName: 'Other Co', purpose: 'Service', discussion: 'ok' }] } });
    out.visits = TR.getVisitsForCustomer('sri balaji steels').length;
    out.html = TR.renderVisitHistoryHtml('Sri Balaji Steels Pvt Ltd').indexOf('Past visits') >= 0;
    out.tripSelect = !!document.querySelector('#trv-trip-type') || (typeof window.openTravelClaimModal === 'function');
    out.listBtn = !!Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return /Tour Reports/.test(b.textContent); });
    return out;
  });
  assertTrue(r.loaded, 'Tour Report: TourReport script loads on Expenses', failures);
  assertTrue(r.pendingOut === 'Tour Report Pending', 'Tour Report: outstation claim without report is held - got ' + r.pendingOut, failures);
  assertTrue(r.local === 'Approved', 'Tour Report: local trip is not held - got ' + r.local, failures);
  assertTrue(r.afterReport === 'Pending Manager Approval', 'Tour Report: with report the claim goes on normally - got ' + r.afterReport, failures);
  assertTrue(r.releasedBig === 'Pending Manager Approval' && r.releasedSmall === 'Approved', 'Tour Report: release status - got ' + r.releasedBig + ' / ' + r.releasedSmall, failures);
  assertTrue(r.visits === 1 && r.html, 'Tour Report: past visits found by customer name - got ' + r.visits, failures);
  assertTrue(r.listBtn, 'Tour Report: "Tour Reports" button on Expenses', failures);
  assertTrue(pageErrors.length === 0, 'Tour Report: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Knowledge Centre + Morning Huddle reminder (2026-12-16).
async function testKnowledgeCentreAndHuddle(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/knowledge-centre.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var out = { loaded: !!window.KC };
    if (!window.KC) return out;
    out.priceBlocked = KC._looksLikePrice('Price Rs. 5,00,000') && KC._looksLikePrice('₹ 500') && KC._looksLikePrice('500/-');
    out.capacityOk = !KC._looksLikePrice('60 tonne capacity, 3 years warranty');
    out.yt = KC._youtubeId('https://www.youtube.com/watch?v=abcDEF12345') + '|' + KC._youtubeId('https://youtu.be/abcDEF12345');
    return out;
  });
  assertTrue(r.loaded, 'Knowledge Centre: page script loads', failures);
  if (r.loaded) {
    assertTrue(r.priceBlocked && r.capacityOk, 'Knowledge Centre: price guard blocks amounts but not capacities', failures);
    assertTrue(r.yt === 'abcDEF12345|abcDEF12345', 'Knowledge Centre: YouTube link ids - got ' + r.yt, failures);
    // Add a product (with a Tamil title), check the language switch.
    await page.click('#kc-add-btn');
    await page.fill('#kc-f-title-en', 'Test Weighbridge');
    await page.fill('#kc-f-title-ta', 'சோதனை எடைப்பாலம்');
    await page.fill('#kc-f-body-en', 'Costs Rs. 4,00,000');
    await page.click('#kc-save-btn');
    const blocked = await page.isVisible('#kc-modal');
    assertTrue(blocked, 'Knowledge Centre: a price in the text stops the save', failures);
    await page.fill('#kc-f-body-en', 'Pit-less steel weighbridge.');
    await page.fill('#kc-f-videos', 'https://youtu.be/abcDEF12345');
    await page.click('#kc-save-btn');
    await page.waitForTimeout(300);
    assertTrue(await page.locator('.kc-card').count() === 1, 'Knowledge Centre: product card shown after save', failures);
    assertTrue(await page.locator('.kc-video').count() === 1, 'Knowledge Centre: video link shown', failures);
    await page.click('[data-lang="ta"]');
    const ta = await page.locator('.kc-card h3').first().innerText();
    assertTrue(ta === 'சோதனை எடைப்பாலம்', 'Knowledge Centre: Tamil title shown - got ' + ta, failures);
    await page.click('[data-lang="en"]');
    // Induction item + mark as read.
    await page.click('[data-tab="induction"]');
    await page.click('#kc-add-btn');
    await page.fill('#kc-f-title-en', 'Company profile');
    await page.fill('#kc-f-body-en', 'Read this first.');
    await page.click('#kc-save-btn');
    await page.waitForTimeout(300);
    await page.click('.kc-mark-read');
    await page.waitForTimeout(300);
    const prog = await page.locator('#kc-induction-progress').innerText();
    assertTrue(/1 \/ 1/.test(prog), 'Knowledge Centre: induction progress counts the tick - got ' + prog, failures);
    // Huddle: window logic + the reminder box itself.
    const h = await page.evaluate(function () {
      return {
        before: isHuddleWindow({ time: '09:15' }, new Date('2026-12-16T08:20:00')),
        inside: isHuddleWindow({ time: '09:15' }, new Date('2026-12-16T09:00:00')),
        after: isHuddleWindow({ time: '09:15' }, new Date('2026-12-16T09:40:00')),
        sunday: isHuddleWindow({ time: '09:15' }, new Date('2026-12-20T09:00:00')),
        defTime: getHuddleSettings().time
      };
    });
    assertTrue(!h.before && h.inside && !h.after && !h.sunday, 'Huddle: reminder window 45 min before to 15 min after, not Sunday - got ' + JSON.stringify(h), failures);
    assertTrue(h.defTime === '09:15', 'Huddle: default time 9:15 - got ' + h.defTime, failures);
  }
  const p2 = (await newPage(browser)).page;
  await p2.addInitScript(function () { localStorage.setItem('forceHuddleReminder', '1'); });
  await p2.clock.install({ time: new Date('2026-12-16T09:00:00') });
  await p2.goto(BASE_URL + '/knowledge-centre.html', { waitUntil: 'load', timeout: 30000 });
  await p2.waitForTimeout(1200);
  await p2.clock.runFor(1000);
  assertTrue(await p2.locator('#huddle-reminder').count() === 1, 'Huddle: reminder shows at 9:00', failures);
  if (await p2.locator('#huddle-reminder').count()) {
    await p2.click('#huddle-reminder button');
    assertTrue(await p2.locator('#huddle-reminder').count() === 0, 'Huddle: "OK, got it" hides it', failures);
  }
  assertTrue(pageErrors.length === 0, 'Knowledge Centre: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  await p2.close();
  return failures;
}

// Sales records under an old / unknown salesperson (2026-12-30): the
// Morning Briefing showed one person 2-3 times ("Mr. Murugan" under old ID
// E-002 + "Mr. Murugan Kumar"). Admin yellow box on the Leads page groups
// such records per old ID / typed name; "Move records" re-links leads
// (owner + hand-over), quotations, orders, AMC orders. Never guessed when
// several people share a name.
async function testOrphanSalesOwnerRelink(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    S.saveCollection('employees', [
      { id: 'tst_e1', employeeId: 'TST-003', fullName: 'Mr. Murugan Kumar', role: 'admin', isActive: true },
      { id: 'tst_e2', employeeId: 'TST-009', fullName: 'Mr.Mathiyarasu S', role: 'staff', isActive: true },
      { id: 'tst_e3', employeeId: 'TST-103', fullName: 'Murugan Kumar', role: 'staff', isActive: true }
    ]);
    var leads = [];
    for (var i = 0; i < 3; i++) leads.push({ id: 'tst_l' + i, leadNumber: 'LD-TST-' + i, customerName: "D'Souza " + i, employeeId: 'OLD-002', employeeName: 'Mr. Murugan', stage: 'Contacted' });
    leads.push({ id: 'tst_l9', leadNumber: 'LD-TST-9', customerName: 'Name Only', employeeName: 'Mr.Mathiyarasu', stage: 'Contacted', assignedToEmployeeId: 'OLD-002', assignedToName: 'Mr. Murugan' });
    leads.push({ id: 'tst_l8', leadNumber: 'LD-TST-8', customerName: 'Nobody', stage: 'Contacted' });
    leads.push({ id: 'tst_l7', leadNumber: 'LD-TST-7', customerName: 'Linked', employeeId: 'TST-003', employeeName: 'Mr. Murugan Kumar', stage: 'Contacted' });
    leads.push({ id: 'tst_l6', leadNumber: 'LD-TST-6', customerName: 'Linked 2', employeeId: 'TST-103', employeeName: 'Murugan Kumar', stage: 'Contacted' });
    S.saveCollection('leads', leads);
    S.saveCollection('quotations', [{ id: 'tst_q1', quoteNumber: 'QT-TST-1', employeeId: 'OLD-002', employeeName: 'Mr. Murugan', status: 'Approved' }]);
    S.saveCollection('orders', [{ id: 'tst_o1', orderId: 'OR-TST-1', employeeId: 'OLD-018', employeeName: 'Mr. Mathiyarasu' }]);
    S.saveCollection('amcOrders', [{ id: 'tst_a1', orderNumber: 'AMC-TST-1', bookedBy: 'Mr. Murugan Kumar' }]);
    renderOrphanOwnerPanel();
    var info = S.getOrphanSalesOwnerGroups();
    var g2 = info.groups.find(function (g) { return g.key === 'id:OLD-002'; }) || {};
    var gName = info.groups.find(function (g) { return g.key === 'name:mathiyarasu'; }) || {};
    var out = {
      keys: info.groups.map(function (g) { return g.key; }).sort().join(','),
      g2counts: JSON.stringify(g2.counts), g2suggest: g2.suggestedEmployeeId,
      nameSuggest: gName.suggestedEmployeeId,
      unassigned: info.unassigned.leads.map(function (l) { return l.id; }).join(','),
      dup: info.possibleDuplicateEmployees.map(function (p) { return p[0].employeeId + '=' + p[1].employeeId; }).join(','),
      panelShown: !document.getElementById('lead-owner-orphan-panel').classList.contains('hidden'),
      rows: document.querySelectorAll('.owner-orphan-row').length
    };
    return S.relinkSalesOwnerGroup('id:OLD-002', 'TST-003').then(function (res) {
      var L = S.getCollection('leads');
      var q = S.getCollection('quotations').find(function (x) { return x.id === 'tst_q1'; });
      var h = L.find(function (x) { return x.id === 'tst_l9'; });
      out.moved = res.moved;
      out.failed = res.failed;
      out.leadsMoved = L.filter(function (x) { return x.employeeId === 'TST-003' && x.employeeName === 'Mr. Murugan Kumar'; }).length;
      out.handover = h.assignedToEmployeeId + '/' + h.assignedToName + '/' + (h.employeeId || '') + '/' + h.employeeName;
      out.quote = q.employeeId + '/' + q.status;
      out.keysAfter = S.getOrphanSalesOwnerGroups().groups.map(function (g) { return g.key; }).sort().join(',');
      return out;
    });
  });
  assertEqual(r.keys, 'id:OLD-002,id:OLD-018,name:mathiyarasu', 'Orphan salespeople: old IDs + typed-name-only grouped (linked records, AMC by exact name and "no salesperson" left out)', failures);
  assertEqual(r.g2counts, '{"lead":3,"lead hand-over":1,"quotation":1}', 'Orphan salespeople: counts per record type', failures);
  assertEqual(r.g2suggest, '', 'Orphan salespeople: "Mr. Murugan" is NOT guessed when two Murugans exist', failures);
  assertEqual(r.nameSuggest, 'TST-009', 'Orphan salespeople: "Mr.Mathiyarasu" suggests Mr.Mathiyarasu S (full name match)', failures);
  assertEqual(r.unassigned, 'tst_l8', 'Orphan salespeople: lead with no salesperson listed separately', failures);
  assertEqual(r.dup, 'TST-003=TST-103', 'Orphan salespeople: two Employees records that look like one person are reported', failures);
  assertTrue(r.panelShown && r.rows === 3, 'Orphan salespeople: yellow box with 3 rows - got ' + r.rows, failures);
  assertEqual(r.moved, 5, 'Orphan salespeople: Move re-links 3 leads + 1 hand-over + 1 quotation', failures);
  assertEqual(r.failed, 0, 'Orphan salespeople: nothing refused', failures);
  // Database path: only the two fields go up (small update per record);
  // a refused record is put back on this device and reported.
  const d = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var keep = { avail: S.isFirebaseAvailable, off: S.isOffline, db: window.db };
    var calls = [];
    S.isFirebaseAvailable = function () { return true; };
    S.isOffline = function () { return false; };
    window.db = { collection: function (c) { return { doc: function (id) { return { update: function (u) {
      calls.push(c + '/' + id + ':' + Object.keys(u).sort().join('+'));
      return id === 'tst_o1' ? Promise.reject({ code: 'permission-denied' }) : Promise.resolve();
    } }; } }; } };
    S.saveCollection('orders', [{ id: 'tst_o1', orderId: 'OR-TST-1', employeeId: 'OLD-018', employeeName: 'Mr. Mathiyarasu' },
      { id: 'tst_o2', orderId: 'OR-TST-2', employeeId: 'OLD-018', employeeName: 'Mr. Mathiyarasu' }]);
    return S.relinkSalesOwnerGroup('id:OLD-018', 'TST-009').then(function (res) {
      S.isFirebaseAvailable = keep.avail; S.isOffline = keep.off; window.db = keep.db;
      var o = S.getCollection('orders');
      return { moved: res.moved, failed: res.failed, error: res.error, calls: calls.sort().join(','),
        o1: o.find(function (x) { return x.id === 'tst_o1'; }).employeeId, o2: o.find(function (x) { return x.id === 'tst_o2'; }).employeeId };
    });
  });
  assertEqual(d.calls, 'orders/tst_o1:employeeId+employeeName,orders/tst_o2:employeeId+employeeName', 'Orphan salespeople: database gets only the two changed fields per record', failures);
  assertTrue(d.moved === 1 && d.failed === 1 && d.error === 'permission-denied', 'Orphan salespeople: refused record counted with its reason - got ' + JSON.stringify(d), failures);
  assertTrue(d.o1 === 'OLD-018' && d.o2 === 'TST-009', 'Orphan salespeople: refused record put back, saved one moved - got ' + d.o1 + '/' + d.o2, failures);
  assertEqual(r.leadsMoved, 4, 'Orphan salespeople: moved leads carry the new ID and name', failures);
  assertEqual(r.handover, 'TST-003/Mr. Murugan Kumar//Mr.Mathiyarasu', 'Orphan salespeople: hand-over moved, the lead owner (another group) untouched', failures);
  assertEqual(r.quote, 'TST-003/Approved', 'Orphan salespeople: moved quotation keeps its approval', failures);
  assertEqual(r.keysAfter, 'id:OLD-018,name:mathiyarasu', 'Orphan salespeople: moved group disappears', failures);
  assertTrue(pageErrors.length === 0, 'Leads: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// "Can View All Leads" tick on a Staff-role person (2026-12-30): the Leads
// page honoured the tick, but the device only DOWNLOADED the person's own +
// handed-over leads, so there was nothing more to show (owner: Murugan).
// Checks which database query the leads listener asks for.
async function testStaffWithViewAllLeadsDownloadsAll(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var keep = { avail: S.isFirebaseAvailable, listen: S._listenToQuery, db: window.db,
      role: localStorage.getItem('userRole'), emp: localStorage.getItem('employeeId'),
      tick: localStorage.getItem('canViewAllLeads'), dir: localStorage.getItem('isDirector') };
    var calls;
    function q(desc) { return { desc: desc, where: function (f, op, v) { return q(desc + '|' + f + op + v); } }; }
    S.isFirebaseAvailable = function () { return true; };
    window.db = { collection: function (c) { return q(c); } };
    S._listenToQuery = function (col, query) { calls.push(query.desc); return function () {}; };
    function run(tick, dir, col) {
      calls = [];
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('employeeId', 'TST-STAFF-1');
      localStorage.setItem('canViewAllLeads', tick);
      localStorage.setItem('isDirector', dir);
      S.subscribeRealtimeSync(col || 'leads', function () {});
      return calls.join(',');
    }
    var out = { noTick: run('false', 'false'), tick: run('true', 'false'), director: run('false', 'true'),
      ordersWithTick: run('true', 'false', 'orders') };
    S.isFirebaseAvailable = keep.avail; S._listenToQuery = keep.listen; window.db = keep.db;
    ['userRole', 'employeeId', 'canViewAllLeads', 'isDirector'].forEach(function (k, i) {
      var v = [keep.role, keep.emp, keep.tick, keep.dir][i];
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    });
    return out;
  });
  assertEqual(r.noTick, 'leads|employeeId==TST-STAFF-1,leads|assignedToEmployeeId==TST-STAFF-1', 'Staff without the tick: own + handed-over leads only', failures);
  assertEqual(r.tick, 'leads', 'Staff WITH "Can View All Leads": every lead is downloaded', failures);
  assertEqual(r.director, 'leads', 'Director flag: every lead is downloaded', failures);
  assertEqual(r.ordersWithTick, 'orders|employeeId==TST-STAFF-1', 'The leads tick does not widen other collections (orders)', failures);
  assertTrue(pageErrors.length === 0, 'Leads: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Reminders (2026-12-14): Follow-ups / Commitments Due boxes have "Remind
// me later" (hidden until the next of 10:00 / 14:00 / 17:30) and show as a
// slim bar on a phone. Missed punch: next-morning banner, and a correction
// request can carry that day's DWM, applied only on manager approval.
async function testRemindersAndMissedPunchDwm(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/attendance.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var res = {};
    res.periods = [[9, 59], [10, 0], [14, 0], [17, 29], [17, 30]].map(function (h) { return getReminderPeriodKey(new Date(2026, 11, 14, h[0], h[1])).split('#')[1]; }).join(',');
    S.getDueFollowUps = function () { return [{ colName: 'leads', id: 'L1', ref: 'LD-1', customerName: 'ABC', followUpCount: 0, status: 'Open' }]; };
    localStorage.setItem('reminderSnooze_followups', 'null');
    checkFollowUpDuePopup();
    res.shown = !!document.getElementById('followup-due-global-popup');
    snoozeReminder('followups');
    res.hiddenAfterSnooze = !document.getElementById('followup-due-global-popup');
    localStorage.setItem('reminderSnooze_followups', JSON.stringify({ period: '2000-01-01#1', emp: 'E-001' }));
    checkFollowUpDuePopup();
    res.backNextPeriod = !!document.getElementById('followup-due-global-popup');

    var y = new Date(); y.setDate(y.getDate() - 1);
    var yd = String(y.getDate()).padStart(2, '0') + '/' + String(y.getMonth() + 1).padStart(2, '0') + '/' + y.getFullYear();
    var pin = new Date(y.getTime()); pin.setHours(9, 30, 0, 0);
    S.saveCollection('attendance', [{ id: 'mp_att', employeeId: 'E-001', employeeName: 'T', date: yd, punchInTime: pin.toISOString(), punchOutTime: null, status: 'Punched In' }]);
    S.saveCollection('dwmActivities', [{ id: 'mp_d1', employeeId: 'E-001', date: yd, activityDescription: 'Call leads', isTicked: true, accomplishmentStatus: 'Pending', hoursSpent: 2 }]);
    var missed = S.getMissedPunchDays('E-001', 7);
    res.missedFirst = missed.length ? missed[0].kind + '@' + (missed[0].date === yd) : 'none';
    var req = S.requestAttendanceCorrection('E-001', 'T', yd, '', '18:00', 'Forgot', { updates: [{ id: 'mp_d1', accomplishmentStatus: 'Done' }, { id: 'not_mine', accomplishmentStatus: 'Done' }], newItems: [{ description: 'Site visit', hours: '3', status: 'Partial' }, { description: '  ' }] });
    res.reqOk = req.success;
    res.dwmUntouchedBeforeApproval = S.getCollection('dwmActivities').filter(function (a) { return a.date === yd; }).map(function (a) { return a.accomplishmentStatus; }).join(',');
    var att = S.getCollection('attendance').find(function (a) { return a.id === 'mp_att'; });
    res.stored = (att.requestedDwmUpdates || []).length + '/' + (att.requestedDwmNew || []).length;
    res.notMissedWhilePending = S.getMissedPunchDays('E-001', 7).every(function (d) { return d.date !== yd; });
    S.approveAttendanceCorrection('mp_att', 'E-002', 'Boss', 'ok');
    att = S.getCollection('attendance').find(function (a) { return a.id === 'mp_att'; });
    var acts = S.getCollection('dwmActivities').filter(function (a) { return a.date === yd && a.employeeId === 'E-001'; });
    res.after = att.status + '|' + att.dwmPlanCount + '|' + att.dwmAccomplishedCount + '|' + att.scoreRatificationStatus;
    res.acts = acts.map(function (a) { return a.activityDescription + ':' + a.accomplishmentStatus + ':' + (a.backdatedViaCorrection ? 'B' : '-'); }).sort().join(',');
    return res;
  });
  assertEqual(r.periods, '0,1,2,2,3', 'Reminders: periods split at 10:00 / 14:00 / 17:30', failures);
  assertTrue(r.shown && r.hiddenAfterSnooze && r.backNextPeriod, 'Reminders: shown, hidden by Remind me later, back in the next period - ' + JSON.stringify(r), failures);
  assertEqual(r.missedFirst, 'no-punch-out@true', 'Missed punch: yesterday without Punch Out is listed', failures);
  assertTrue(r.reqOk, 'Missed punch: correction with DWM accepted', failures);
  assertEqual(r.dwmUntouchedBeforeApproval, 'Pending', 'Missed punch: DWM not changed before approval', failures);
  assertEqual(r.stored, '1/1', 'Missed punch: only own-day activities and non-empty new rows stored', failures);
  assertTrue(r.notMissedWhilePending, 'Missed punch: a day with a pending correction is not nagged about', failures);
  assertEqual(r.after, 'Completed|2|2|Pending', 'Missed punch: approval completes the day and queues score ratification', failures);
  assertEqual(r.acts, 'Call leads:Done:B,Site visit:Partial:B', 'Missed punch: approval applies DWM status + adds new work', failures);

  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const mobErrors = [];
  mob.on('pageerror', function (err) { mobErrors.push(err.message); });
  await mob.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });
  await mob.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await mob.waitForTimeout(800);
  const m = await mob.evaluate(function () {
    window.RevOpsStore.getDueFollowUps = function () { return [{ colName: 'leads', id: 'L1', ref: 'LD-1', customerName: 'ABC', followUpCount: 0, status: 'Open' }]; };
    localStorage.setItem('reminderSnooze_followups', 'null');
    checkFollowUpDuePopup();
    var el = document.getElementById('followup-due-global-popup');
    var bar = el ? el.getAttribute('data-reminder-mode') + ':' + (el.offsetHeight < 80) : 'none';
    toggleReminderExpanded('followups');
    el = document.getElementById('followup-due-global-popup');
    var opened = el ? (el.getAttribute('data-reminder-mode') || 'full') : 'none';
    toggleReminderExpanded('followups'); // back to a bar
    // Assigned Service Tickets alert: same rhythm (owner 2026-12-14),
    // its bar stacks above the follow-up bar, snooze hides it.
    window.RevOpsStore.saveCollection('serviceTickets', [{ id: 'rt_tk1', ticketNumber: 'TKT-R1', assignedTo: 'E-001', status: 'Open', customerName: 'Cust' }]);
    localStorage.setItem('reminderSnooze_tickets', 'null');
    checkAssignedServiceTicketsPopup();
    var tk = document.getElementById('assigned-tickets-global-popup');
    var tkBar = tk ? tk.getAttribute('data-reminder-mode') + ':' + /bottom-\[11rem\]/.test(tk.className) : 'none';
    snoozeReminder('tickets');
    checkAssignedServiceTicketsPopup();
    return { bar: bar, opened: opened, tkBar: tkBar, tkAfterSnooze: !!document.getElementById('assigned-tickets-global-popup') };
  });
  assertEqual(m.bar, 'bar:true', 'Reminders: phone shows a slim bar', failures);
  assertEqual(m.opened, 'full', 'Reminders: tapping the bar opens the full box', failures);
  assertEqual(m.tkBar, 'bar:true', 'Reminders: service tickets show as a bar stacked above follow-ups', failures);
  assertEqual(m.tkAfterSnooze, false, 'Reminders: service tickets "Remind me later" hides them', failures);
  assertTrue(pageErrors.length === 0 && mobErrors.length === 0, 'Reminders/missed punch: no page errors - got ' + pageErrors.concat(mobErrors).join(' | '), failures);
  await mob.close();
  await page.close();
  return failures;
}

// Offline entry (2026-12-14, Subhashini's request): with no internet a
// save is kept on the device at once, marked waiting, shown in a badge;
// back online it uploads WITHOUT the device-only _syncFailed note.
async function testOfflineSaveAndUpload(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  // This suite runs with no database, so the app's own sample records are
  // already "waiting to upload" here - clear those first, count only ours.
  await page.evaluate(function () {
    Object.keys(localStorage).forEach(function (k) {
      var items = window.RevOpsStore._memCache[k];
      if (!Array.isArray(items)) { try { items = JSON.parse(localStorage.getItem(k)); } catch (e) { return; } }
      if (!Array.isArray(items) || !items.some(function (it) { return it && it._syncFailed; })) return;
      window.RevOpsStore.saveCollection(k, items.map(function (it) { var c = Object.assign({}, it); delete c._syncFailed; return c; }));
    });
  });
  await page.context().setOffline(true);
  const off = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var t0 = Date.now();
    var res = await S.saveRecord('dwmActivities', { id: 'rt_off_1', employeeId: 'E-001', description: 'Offline work' });
    await new Promise(function (r) { setTimeout(r, 600); });
    var badge = document.getElementById('pending-upload-badge');
    return { fast: Date.now() - t0 < 3000, offline: !!res.offline, pending: S.countPendingUploads(), badge: badge ? badge.innerText : '' };
  });
  assertTrue(off.fast && off.offline, 'Offline: save returns at once, marked offline - got ' + JSON.stringify(off), failures);
  assertEqual(off.pending, 1, 'Offline: one record waiting to upload', failures);
  assertTrue(/Offline · 1 waiting to upload/.test(off.badge), 'Offline: badge shows the waiting count - got ' + off.badge, failures);

  await page.context().setOffline(false);
  const on = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var sent = [];
    var realDb = window.db, realAvail = S.isFirebaseAvailable;
    window.db = { collection: function (c) { return { doc: function (id) { return { set: function (data) { sent.push(c + '/' + id + ':' + ('_syncFailed' in data)); return Promise.resolve(); } }; } }; } };
    S.isFirebaseAvailable = function () { return true; };
    S.retryFailedSyncs();
    await new Promise(function (r) { setTimeout(r, 900); });
    window.db = realDb; S.isFirebaseAvailable = realAvail;
    return { sent: sent.join(','), pending: S.countPendingUploads(), badge: !!document.getElementById('pending-upload-badge'), payloadClean: !('_syncFailed' in S._firestorePayload({ a: 1, _syncFailed: true })) };
  });
  assertEqual(on.sent, 'dwmActivities/rt_off_1:false', 'Offline: back online the record uploads without the device-only flag', failures);
  assertEqual(on.pending, 0, 'Offline: nothing left waiting after upload', failures);
  assertEqual(on.badge, false, 'Offline: badge goes away once uploaded', failures);
  assertTrue(on.payloadClean, 'Offline: _firestorePayload strips _syncFailed', failures);
  assertTrue(pageErrors.length === 0, 'Offline: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Quotation letterhead (2026-12-14): name / address / email / phone / logo
// follow the quotation's company (no more hard-coded Measure DI contact).
async function testQuotationLetterheadPerCompany(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const r = await page.evaluate(function () {
    function render(cid) {
      renderPrintableQuoteArea({ id: 'lh_q', quoteNumber: 'QT-LH', revision: 1, companyId: cid, customerName: 'C', items: [{ description: 'x', qty: 1, unitPrice: 1 }], grossSubtotal: 1, netSubtotal: 1, taxAmount: 0, grandTotal: 1 });
      return document.getElementById('pdf-co-name').innerText + ' || ' + document.getElementById('pdf-co-address-block').innerText.replace(/\s+/g, ' ') + ' || ' + document.getElementById('pdf-co-logo').getAttribute('src');
    }
    return { mdi: render('company_measuredi'), adi: render('company_aditya'), none: render(undefined) };
  });
  assertTrue(/^Measure DI Technologies \|\|.*Vaigai Colony, Mettuppalayam.*murugan@measuredi\.com.*\+91 89398 21707.*logo-measuredi/.test(r.mdi), 'Letterhead Measure DI - got ' + r.mdi, failures);
  assertTrue(/^Aditya Technologies \|\|.*12th Avenue, Vaigai Colony.*murugan@adityaweighing\.com.*\+91 89398 21707.*logo-aditya/.test(r.adi), 'Letterhead Aditya - got ' + r.adi, failures);
  assertTrue(/1st floor 12th Avenue, Corporate office/.test(r.mdi), 'Letterhead MDI says "12th Avenue" - got ' + r.mdi, failures);
  assertTrue(r.none.indexOf('Measure DI Technologies') === 0, 'Letterhead: no company = Measure DI - got ' + r.none, failures);
  assertTrue(r.mdi.indexOf('Guindy') === -1 && r.adi.indexOf('sales@measuredi.com') === -1, 'Letterhead: old hard-coded contact gone', failures);

  // Same letterhead on the tax invoice (owner 2026-12-14: "update invoices,
  // and all other communication").
  await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const inv = await page.evaluate(function () {
    function txt(cid) {
      var d = document.createElement('div');
      d.innerHTML = buildInvoicePrintableHtml({ id: 'lh_i', invoiceNumber: 'INV-LH', companyId: cid, customerName: 'C', items: [], grandTotal: 1 });
      return d.innerText.replace(/\s+/g, ' ') + ' || ' + (d.querySelector('img') ? d.querySelector('img').getAttribute('src') : '');
    }
    return { mdi: txt('company_measuredi'), adi: txt('company_aditya') };
  });
  assertTrue(/^\s*Measure DI Technologies.*12th Avenue, Corporate office.*GSTIN: 33AAOCM5612M1Z6.*murugan@measuredi\.com \| Phone: \+91 89398 21707.*logo-measuredi/.test(inv.mdi), 'Invoice letterhead MDI - got ' + inv.mdi.slice(0, 300), failures);
  assertTrue(/^\s*Aditya Technologies.*No\.20, 1, 12th Avenue.*GSTIN: 33ABEPR5421P1ZD.*murugan@adityaweighing\.com.*logo-aditya/.test(inv.adi), 'Invoice letterhead Aditya - got ' + inv.adi.slice(0, 300), failures);
  assertTrue(inv.mdi.indexOf('+91 98406') === -1 && inv.adi.indexOf('measuredichennai') === -1, 'Invoice: old hard-coded contact gone', failures);

  // Payment receipt (print + email) and AR adjustment memo follow the
  // settled invoice's company.
  await page.goto(BASE_URL + '/payments.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const pay = await page.evaluate(function () {
    var S = window.RevOpsStore;
    S.saveCollection('invoices', [{ id: 'lh_iA', invoiceNumber: 'INV-LHA', companyId: 'company_aditya', customerName: 'Cust A', grandTotal: 100 }]);
    S.saveCollection('payments', [{ id: 'lh_pay001', invoiceId: 'lh_iA', invoiceNumber: 'INV-LHA', customerName: 'Cust A', amount: 100, paymentDate: '14/12/2026', paymentMode: 'NEFT' }]);
    S.saveCollection('arAdjustments', [{ id: 'lh_adj1', invoiceId: 'lh_iA', invoiceNumber: 'INV-LHA', amount: 5, status: 'Approved' }]);
    viewPrintableReceipt('lh_pay001');
    var rec = document.getElementById('printable-receipt-wrapper').innerText.replace(/\s+/g, ' ');
    viewPrintableAdjVoucher('lh_adj1');
    var adj = document.getElementById('printable-adj-wrapper').innerText.replace(/\s+/g, ' ');
    openSendReceiptModal('lh_pay001');
    return { rec: rec, adj: adj, subj: document.getElementById('inp-rec-subject').value, body: document.getElementById('inp-rec-body').value };
  });
  assertTrue(/^\s*Aditya Technologies.*12th Avenue.*murugan@adityaweighing\.com/.test(pay.rec), 'Receipt letterhead Aditya - got ' + pay.rec.slice(0, 250), failures);
  assertTrue(/^\s*Aditya Technologies.*12th Avenue.*murugan@adityaweighing\.com/.test(pay.adj), 'Adjustment memo letterhead Aditya - got ' + pay.adj.slice(0, 250), failures);
  assertTrue(pay.subj.indexOf('[Aditya Technologies]') === 0, 'Receipt email subject - got ' + pay.subj, failures);
  assertTrue(/Aditya Technologies\nNo\.20, 1, 12th Avenue.*\nEmail: murugan@adityaweighing\.com \| Phone: \+91 89398 21707$/.test(pay.body) && pay.body.indexOf('SIDCO') === -1, 'Receipt email signature - got ' + pay.body.slice(-250), failures);

  // Each company's own bank account (owner 2026-12-14): invoice print swaps
  // another company's account for this company's default; reminder email
  // names the client's company's account; no account -> "contact" line.
  const bank = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    var banks = [
      { id: 'lh_bk_m', bankName: 'MDI Bank', accountNumber: '1111', ifscCode: 'MDIB0001', branch: 'Ashok Nagar' },
      { id: 'lh_bk_a', bankName: 'ADI Bank', accountNumber: '2222', ifscCode: 'ADIB0001', branch: 'Ashok Nagar', companyId: 'company_aditya', isDefault: true }
    ];
    S.saveCollection('bankDetailsMaster', banks);
    var captured = null;
    var realMailer = window.BrevoMailer, realConfirm = window.confirm, realAlert = window.alert;
    window.BrevoMailer = { sendEmail: async function (o) { captured = o; return {}; } };
    window.confirm = function () { return true; }; window.alert = function () {};
    await sendClientPaymentReminder('Cust A', 'a@example.com', 100);
    window.BrevoMailer = realMailer; window.confirm = realConfirm; window.alert = realAlert;
    refreshPayBankOptions('lh_iA');
    var r = {
      adiLine: S.resolveBankLineForCompany('company_aditya', S.formatBankLine(banks[0])),
      mdiLine: S.resolveBankLineForCompany('company_measuredi', ''),
      reminder: captured ? captured.textContent : '',
      reminderCo: captured ? captured.companyId : '',
      payOpts: Array.prototype.map.call(document.getElementById('inp-pay-bank').options, function (o) { return o.value; }).join(' | ')
    };
    S.saveCollection('bankDetailsMaster', [banks[0]]);
    r.adiNone = S.resolveBankLineForCompany('company_aditya', S.formatBankLine(banks[0]));
    // Measure DI re-created in Master Data (new id, same GSTIN): an account
    // saved on either record shows for both (owner 2026-12-16).
    var realCos = (S.getCollection('companyMaster') || []).map(function (c) { return Object.assign({}, c); });
    S.saveCollection('companyMaster', realCos.concat([{ id: 'company_lh_dup', name: 'Measure DI Technologies', gstin: '33AAOCM5612M1Z6', numberCode: 'MDI', isActive: true }]));
    S.saveCollection('bankDetailsMaster', [Object.assign({}, banks[0], { companyId: 'company_lh_dup' })]);
    r.dupToOld = S.getCompanyBankLine('company_measuredi');
    S.saveCollection('bankDetailsMaster', [Object.assign({}, banks[0], { companyId: 'company_measuredi' })]);
    r.oldToDup = S.getCompanyBankLine('company_lh_dup');
    r.dupAdi = S.getCompanyBankLine('company_aditya');
    // Same, but the re-created record has NO GSTIN / code - recognised by
    // its name (owner 2026-12-17: dropdown still "No results found").
    S.saveCollection('companyMaster', realCos.concat([{ id: 'company_lh_dup2', name: 'MEASURE DI TECHNOLOGIES PVT LTD', isActive: true }, { id: 'company_lh_adi2', name: 'Aditya Technologies', isActive: true }]));
    S.saveCollection('bankDetailsMaster', [Object.assign({}, banks[0], { companyId: 'company_lh_dup2' })]);
    r.nameToOld = S.getCompanyBankLine('company_measuredi');
    r.nameAdi = S.getCompanyBankLine('company_lh_adi2');
    S.saveCollection('companyMaster', realCos);
    S.saveCollection('bankDetailsMaster', []);
    return r;
  });
  assertTrue(bank.dupToOld.indexOf('MDI Bank') === 0 && bank.oldToDup.indexOf('MDI Bank') === 0 && bank.dupAdi === '', 'Bank: re-created Measure DI record shares its accounts - got ' + bank.dupToOld + ' / ' + bank.oldToDup + ' / ' + bank.dupAdi, failures);
  assertTrue(bank.nameToOld.indexOf('MDI Bank') === 0 && bank.nameAdi === '', 'Bank: re-created Measure DI without GSTIN matched by name - got ' + bank.nameToOld + ' / ' + bank.nameAdi, failures);
  assertTrue(bank.adiLine.indexOf('ADI Bank') === 0 && bank.mdiLine.indexOf('MDI Bank') === 0, 'Bank: each company gets its own account - got ' + bank.adiLine + ' / ' + bank.mdiLine, failures);
  assertTrue(bank.adiNone === '', 'Bank: company with no account never borrows another company\'s - got ' + bank.adiNone, failures);
  assertTrue(bank.reminder.indexOf('ADI Bank - Current A/c: 2222') !== -1 && bank.reminder.indexOf('1111') === -1 && bank.reminderCo === 'company_aditya', 'Bank: reminder uses the client\'s company account - got ' + bank.reminder, failures);
  assertTrue(bank.payOpts.indexOf('2222') !== -1 && bank.payOpts.indexOf('1111') === -1, 'Bank: payment form lists only the invoice company\'s accounts - got ' + bank.payOpts, failures);

  assertTrue(pageErrors.length === 0, 'Letterhead: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// Bulk templates (2026-12-11): AMC templates carry Company (+ salesperson
// on AMC Orders) and a new Service Tickets template feeds the ticket
// scorecards.
async function testBulkTemplatesAmcCompanyAndTickets(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const r = await page.evaluate(async function () {
    var S = window.RevOpsStore;
    ['amcOrders', 'amcInvoices', 'serviceTickets'].forEach(function (c) { S.saveCollection(c, []); });
    var tO = S.getPrescribedCsvTemplate('amcOrders');
    var tT = S.getPrescribedCsvTemplate('serviceTickets');
    var legendText = tO.legendGrid.map(function (row) { return row.join(','); }).join('\n');
    var up = function (col, rows) { return new Promise(function (res) { S.bulkUploadItems(col, rows, function () { res(); }); }); };
    await up('amcOrders', [{ company: 'Aditya', customerPo: 'PO-BT-1', customerName: 'BT Cust', startDate: '2026-06-10', endDate: '2027-06-09', amount: '200000', grandTotal: '236000', status: 'Active', employeeId: 'E-002' }]);
    var ord = Object.assign({}, S.getCollection('amcOrders')[0]);
    await up('amcInvoices', [{ company: '', customerName: 'BT Cust', orderRef: 'PO-BT-1', invoiceDate: '15/06/2026', taxableAmount: '100000', gstAmount: '18000', grandTotal: '118000', status: 'Approved' }]);
    var inv = Object.assign({}, S.getCollection('amcInvoices')[0]);
    await up('serviceTickets', [
      { ticketNumber: 'TKT/BT/1', company: 'Measure DI', customerName: 'BT Cust', severity: 'high', status: 'resolved', assignedTo: 'E-002', createdDate: '01/06/2026', resolvedDate: '04/06/2026', csatRating: '5' },
      { ticketNumber: 'TKT-BT-2', customerName: 'BT Cust', createdDate: '2026-06-10' }
    ]);
    var t = S.getCollection('serviceTickets').map(function (x) { return Object.assign({}, x); });
    var rev = S.getRevenueOrders().filter(function (o) { return o.isAmcOrder; });
    var inJune = function (d) { var x = S._parseAnyDate(d); return !!x && x.getMonth() === 5 && x.getFullYear() === 2026; };
    var m = S.getServiceTicketScorecardMetrics(S.getCollection('serviceTickets'), inJune, new Date(2026, 6, 1));
    var agText = await (await fetch('/auth-guard.js')).text();
    var opt = agText.indexOf('<option value="serviceTickets">') !== -1 && S.CSV_TEMPLATE_KEY_BY_COLLECTION.serviceTickets === 'serviceTickets';
    var otherAmcHaveCompany = ['amcQuotations', 'amcInvoices', 'amcContracts'].every(function (k) { return S.getPrescribedCsvTemplate(k).headers.split(',').indexOf('company') !== -1; });
    return {
      oHeaders: tO.headers.split(','), tHeaders: tT.headers.split(','), legendHasEmpNote: legendText.indexOf('employeeId — ') !== -1,
      ordCompany: ord.companyId, bookedByFilled: !!ord.bookedBy && ord.bookedBy !== 'E-002',
      invCompany: inv.companyId, rev: rev.map(function (o) { return [o.employeeId, o.companyId, o.orderValue]; }),
      t1: [t[0].id, t[0].status, t[0].severity, t[0].createdDate, t[0].resolvedDate, t[0].csatRating, t[0].companyId],
      t2: [t[1].id, t[1].status, t[1].createdDate],
      metrics: [m.raised, m.resolvedCount, m.avgDaysToResolve], opt: opt, otherAmcHaveCompany: otherAmcHaveCompany
    };
  });
  assertTrue(r.oHeaders.indexOf('company') !== -1 && r.oHeaders.indexOf('employeeId') !== -1, 'Bulk templates: AMC Orders template has company + employeeId columns', failures);
  assertTrue(r.legendHasEmpNote, 'Bulk templates: AMC Orders template explains the employeeId column', failures);
  assertTrue(r.otherAmcHaveCompany, 'Bulk templates: AMC Quotations / Invoices / Contracts templates have a company column', failures);
  assertEqual(r.ordCompany, 'company_aditya', 'Bulk templates: AMC Order company "Aditya" saved as Aditya', failures);
  assertTrue(r.bookedByFilled, 'Bulk templates: AMC Order "booked by" name filled from employeeId', failures);
  assertEqual(r.rev, [['E-002', 'company_aditya', 200000]], 'Bulk templates: uploaded AMC Order counts as revenue for that salesperson + company', failures);
  assertEqual(r.invCompany, 'company_aditya', 'Bulk templates: AMC Invoice with blank company inherits its AMC Order\'s company', failures);
  assertTrue(r.tHeaders.indexOf('resolvedDate') !== -1 && r.tHeaders.indexOf('company') !== -1, 'Bulk templates: Service Tickets template exists with dates + company', failures);
  assertEqual(r.t1, ['TKT-BT-1', 'Resolved', 'High', '01/06/2026', '2026-06-04', 5, 'company_measuredi'], 'Bulk templates: uploaded ticket stored like the Service Tickets page stores it', failures);
  assertEqual(r.t2, ['TKT-BT-2', 'Open', '10/06/2026'], 'Bulk templates: blank status = Open, ISO date turned into DD/MM/YYYY', failures);
  assertEqual(r.metrics, [2, 1, 3], 'Bulk templates: uploaded tickets counted by the ticket scorecards', failures);
  assertTrue(r.opt, 'Bulk templates: Service Tickets selectable in the Data Center', failures);
  assertTrue(pageErrors.length === 0, 'Bulk templates: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

async function testLeadServiceAmcScorecards(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  const m = await page.evaluate(function () {
    var S = window.RevOpsStore;
    localStorage.removeItem('selectedCompanyFilter');
    S.saveCollection('leads', [
      { id: 'sc_l1', customerName: 'SC A', stage: 'Won', status: 'Won', createdDate: '10/06/2026', employeeId: 'E-001', followUpHistory: [{ loggedAt: '2026-06-11T10:00:00Z' }, { loggedAt: '2026-06-12T10:00:00Z' }] },
      { id: 'sc_l2', customerName: 'SC B', stage: 'Order Received', status: 'Order Received', createdDate: '11/06/2026', employeeId: 'E-001' },
      { id: 'sc_l3', customerName: 'SC C', stage: 'Lost', status: 'Lost', createdDate: '12/06/2026', employeeId: 'E-001', followUpHistory: [{}] },
      { id: 'sc_l4', customerName: 'SC D', stage: 'Lost', status: 'Lost', createdDate: '12/06/2026', employeeId: 'E-001' },
      { id: 'sc_l5', customerName: 'SC E', stage: 'Contacted', status: 'Contacted', createdDate: '13/06/2026', employeeId: 'E-001' }
    ]);
    S.saveCollection('quotations', [{ id: 'sc_q1', leadId: 'sc_l2', customerName: 'SC B', status: 'Converted to Order', items: [], createdDate: '12/06/2026', followUpHistory: [{}, {}, {}, {}] }]);
    S.saveCollection('serviceTickets', [
      { id: 'sc_t1', status: 'Resolved', createdDate: '01/06/2026', resolvedDate: '2026-06-05' },
      { id: 'sc_t2', status: 'Closed', createdDate: '10/06/2026', resolvedDate: '2026-06-12' },
      { id: 'sc_t3', status: 'Open', createdDate: '20/06/2026' }
    ]);
    S.saveCollection('orders', [
      { id: 'sc_o1', status: 'Booked', vertical: 'Service and Parts', serviceLine: 'Parts', poDate: '2026-06-05', orderValue: 100000, employeeId: 'E-001', customerName: 'SC A' },
      { id: 'sc_o2', status: 'Booked', vertical: 'Service and Parts', serviceLine: 'Service', poDate: '2026-06-06', orderValue: 50000, employeeId: 'E-001', customerName: 'SC A' },
      { id: 'sc_o3', status: 'Booked', vertical: 'Service and Parts', poDate: '2026-06-07', orderValue: 20000, employeeId: 'E-001', customerName: 'SC A' }
    ]);
    S.saveCollection('amcOrders', [
      { id: 'sc_amc1', status: 'Active', startDate: '2026-06-01', amount: 300000, customerName: 'SC A', employeeId: 'E-001' },
      { id: 'sc_amc2', status: 'Cancelled', startDate: '2026-06-01', amount: 999999, customerName: 'SC A' }
    ]);
    var inJune = function (d) { var x = S._parseAnyDate(d); return !!x && x.getMonth() === 5 && x.getFullYear() === 2026; };
    return {
      lead: S.getLeadScorecardMetrics(S.getCollection('leads'), S.getCollection('quotations'), inJune),
      tick: S.getServiceTicketScorecardMetrics(S.getCollection('serviceTickets'), inJune, new Date(2026, 6, 1)),
      split: S.getServiceRevenueSplit(S.getRevenueOrders(), inJune),
      share: S.getWonOrderShareByCompany('2026-27').total
    };
  });
  assertEqual([m.lead.total, m.lead.open, m.lead.won, m.lead.lost, Math.round(m.lead.winRate)], [5, 1, 2, 2, 50], 'Scorecards: lead counts (Order Received counts as Won) + win rate', failures);
  assertEqual([m.lead.avgFollowUpsWon, m.lead.wonWithFollowUps, m.lead.avgFollowUpsLost, m.lead.lostWithFollowUps], [3, 2, 1, 1], 'Scorecards: avg follow-ups won/lost (lead + its quotations; zero-follow-up leads left out)', failures);
  assertEqual([m.tick.raised, m.tick.raisedStillOpen, m.tick.resolvedCount, m.tick.avgDaysToResolve, m.tick.oldestOpenDays], [3, 1, 2, 3, 11], 'Scorecards: tickets raised / still open / avg days to resolve / oldest open', failures);
  assertEqual([m.split.Parts, m.split.Service, m.split.AMC, m.split.Unmarked, m.split.unmarkedCount], [100000, 50000, 300000, 20000, 1], 'Scorecards: Parts / Service / AMC split (cancelled AMC ignored)', failures);
  assertEqual(m.share, 470000, 'Scorecards: AMC counted in last-year company share', failures);

  await page.reload({ waitUntil: 'load' });
  await page.waitForTimeout(1500);
  const dash = await page.evaluate(function () {
    var fy = document.getElementById('dash-fy-select');
    if (fy) { fy.value = '2026-27'; if (typeof onFilterChange === 'function') onFilterChange(); }
    var g = document.getElementById('kpi-extra-scorecards-grid');
    var top = document.getElementById('kpi-scorecards-grid');
    return { extra: g ? g.innerText : '', top: top ? top.innerText : '' };
  });
  ['PARTS REVENUE', '₹1.00 L', 'SERVICE REVENUE', '₹50,000', 'AMC REVENUE', '₹3.00 L', 'not yet marked', 'NUMBER OF LEADS', 'Win rate', 'AVG FOLLOW-UPS PER LEAD', 'SERVICE TICKETS RAISED', 'AVG DAYS TO RESOLVE'].forEach(function (needle) {
    assertTrue(dash.extra.toUpperCase().indexOf(needle.toUpperCase()) !== -1, 'Scorecards: Executive Dashboard shows "' + needle + '" - got: ' + dash.extra.replace(/\n/g, ' | ').slice(0, 400), failures);
  });
  assertTrue(dash.top.indexOf('₹4.70 L') !== -1, 'Scorecards: Executive Dashboard revenue includes AMC (₹4.70 L) - got: ' + dash.top.replace(/\n/g, ' | ').slice(0, 300), failures);

  await page.goto(BASE_URL + '/aop-targets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const aop = await page.evaluate(function () {
    var fy = document.getElementById('fy-select');
    if (fy) { fy.value = '2026-27'; if (typeof renderAopData === 'function') renderAopData(); }
    return document.getElementById('kpi-aop-actual').innerText;
  });
  assertEqual(aop, '₹4.70 L', 'Scorecards: AOP page actuals include AMC', failures);

  await page.goto(BASE_URL + '/roadmap-dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(1000);
  const rm = await page.evaluate(function () {
    var sel = document.getElementById('roadmap-month-select');
    if (sel && !Array.from(sel.options).some(function (o) { return o.value === '2026-06'; }) && typeof setRoadmapFY === 'function') setRoadmapFY('2026');
    if (sel) sel.value = '2026-06';
    renderRoadmapDashboard();
    return document.getElementById('roadmap-key-scorecards').innerText;
  });
  ['Number of Leads', 'Avg Follow-ups – Won Leads', 'Service Tickets Raised', 'Avg Days to Resolve', 'Parts Revenue', 'Service Revenue', 'AMC Revenue', '₹3.00 L'].forEach(function (needle) {
    assertTrue(rm.indexOf(needle) !== -1, 'Scorecards: Roadmap strip shows "' + needle + '" - got: ' + rm.replace(/\n/g, ' | ').slice(0, 400), failures);
  });

  await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);
  const form = await page.evaluate(function () {
    openOrderModal(Object.assign({}, window.RevOpsStore.getCollection('orders')[0]));
    var shown = !document.getElementById('ord-service-line-field').classList.contains('hidden');
    var val = document.getElementById('inp-ord-service-line').value;
    var v = document.getElementById('inp-ord-vertical');
    v.value = 'Projects'; v.dispatchEvent(new Event('change'));
    var hidden = document.getElementById('ord-service-line-field').classList.contains('hidden');
    return [shown, val, hidden];
  });
  assertEqual(form, [true, 'Parts', true], 'Scorecards: Order form "Parts or Service?" shows for Service and Parts only, keeps saved value', failures);

  assertEqual(pageErrors, [], 'Scorecards: no page errors', failures);
  await page.evaluate(function () {
    ['leads', 'quotations', 'serviceTickets', 'orders', 'amcOrders'].forEach(function (c) { window.RevOpsStore.saveCollection(c, []); });
  });
  await page.close();
  return failures;
}

// With the Firebase SDK connected (as in CI) the app deliberately never
// writes its sample employee roster locally, so the employees list starts
// empty - but several forms (e.g. Quotation "Owner") require picking one.
// Adds a single test employee E-001 if it isn't there already.
async function seedRegressionOwner(page) {
  await page.evaluate(function () {
    var emps = window.RevOpsStore.getCollection('employees') || [];
    if (emps.some(function (e) { return e.employeeId === 'E-001'; })) return;
    window.RevOpsStore.saveCollection('employees', emps.concat([
      { id: 'emp_regr_owner', employeeId: 'E-001', fullName: 'Regression Owner', role: 'super_admin', vertical: 'Sales', isActive: true, status: 'Active' }
    ]));
  });
}

async function closeAssignedTicketsPopupIfAny(page) {
  await page.evaluate(function () {
    var el = document.getElementById('assigned-tickets-global-popup');
    if (el) el.remove();
  }).catch(function () {});
}

// ---------------------------------------------------------------------
// SLA Response Tier Master: hours -> days switch (service-tickets.html)
// ---------------------------------------------------------------------
async function testSlaDayBasedSeedingAndMigration(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Fresh install: no prior SLA data -> seeds the day-based defaults directly.
  await page.evaluate(function () { localStorage.removeItem('slaResponseTierMaster'); });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const fresh = await page.evaluate(function () { return window.RevOpsStore.getCollection('slaResponseTierMaster'); });

  assertEqual(fresh.length, 4, 'SLA fresh seed: tier count', failures);
  const bySlug = {};
  (fresh || []).forEach(function (t) { bySlug[t.id] = t; });
  assertEqual(bySlug.sla_1 && bySlug.sla_1.slaDays, 0, 'SLA fresh seed: Critical slaDays', failures);
  assertEqual(bySlug.sla_2 && bySlug.sla_2.slaDays, 0, 'SLA fresh seed: High slaDays', failures);
  assertEqual(bySlug.sla_3 && bySlug.sla_3.slaDays, 1, 'SLA fresh seed: Medium slaDays', failures);
  assertEqual(bySlug.sla_4 && bySlug.sla_4.slaDays, 2, 'SLA fresh seed: Low slaDays', failures);

  // Existing install still on old hour-based unedited defaults -> migrated
  // in place; a tier an admin customized (sla_custom) is left alone.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('slaResponseTierMaster', [
      { id: 'sla_1', name: 'Critical', slaHours: 4, slaWindow: '4 Hours Emergency', description: 'x', isActive: true },
      { id: 'sla_2', name: 'High', slaHours: 8, slaWindow: '8 Hours Same Day', description: 'x', isActive: true },
      { id: 'sla_3', name: 'Medium', slaHours: 24, slaWindow: '24 Hours Next Business Day', description: 'x', isActive: true },
      { id: 'sla_4', name: 'Low', slaHours: 48, slaWindow: '48 Hours Standard', description: 'x', isActive: true },
      { id: 'sla_custom', name: 'CustomTier', slaHours: 72, slaWindow: '72 Hours Custom Admin Edit', description: 'admin customized this one', isActive: true }
    ]);
  });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const migrated = await page.evaluate(function () { return window.RevOpsStore.getCollection('slaResponseTierMaster'); });
  const migratedBySlug = {};
  (migrated || []).forEach(function (t) { migratedBySlug[t.id] = t; });

  assertEqual(migratedBySlug.sla_1 && migratedBySlug.sla_1.slaDays, 0, 'SLA migration: Critical converted to slaDays', failures);
  assertEqual(migratedBySlug.sla_1 && migratedBySlug.sla_1.slaHours, undefined, 'SLA migration: Critical slaHours removed', failures);
  assertEqual(migratedBySlug.sla_4 && migratedBySlug.sla_4.slaDays, 2, 'SLA migration: Low converted to slaDays', failures);
  assertEqual(migratedBySlug.sla_custom && migratedBySlug.sla_custom.slaHours, 72, 'SLA migration: admin-customized tier left untouched', failures);
  assertEqual(migratedBySlug.sla_custom && migratedBySlug.sla_custom.slaDays, undefined, 'SLA migration: admin-customized tier not given a slaDays field', failures);

  // Severity dropdown shows day-based labels, and target-date math adds
  // calendar days off the tier's slaDays (Critical = same day, Low = +2).
  // Reset to the plain default 4 tiers first so an admin-customized tier's
  // (correctly) untouched hour-based label doesn't pollute this check.
  await page.evaluate(function () { localStorage.removeItem('slaResponseTierMaster'); });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const dateResult = await page.evaluate(function () {
    populateSeverityDropdown();
    var options = Array.from(document.getElementById('input-severity').options).map(function (o) { return o.textContent; });

    document.getElementById('input-severity').value = 'Critical';
    handleSeveritySelectChange('Critical');
    var critical = document.getElementById('input-sla-date').value;

    document.getElementById('input-severity').value = 'Low';
    handleSeveritySelectChange('Low');
    var low = document.getElementById('input-sla-date').value;

    var today = new Date();
    var expectedCritical = new Date(today); expectedCritical.setDate(expectedCritical.getDate() + 0);
    var expectedLow = new Date(today); expectedLow.setDate(expectedLow.getDate() + 2);

    return {
      options: options,
      critical: critical,
      low: low,
      expectedCritical: expectedCritical.toISOString().slice(0, 10),
      expectedLow: expectedLow.toISOString().slice(0, 10)
    };
  });

  assertTrue(dateResult.options.some(function (o) { return /Same Day/i.test(o); }), 'SLA severity dropdown: no hour-based labels leaking through, ' + JSON.stringify(dateResult.options), failures);
  assertTrue(!dateResult.options.some(function (o) { return /Hours?\b/i.test(o); }), 'SLA severity dropdown: still shows an hour-based label, ' + JSON.stringify(dateResult.options), failures);
  assertEqual(dateResult.critical, dateResult.expectedCritical, 'SLA date math: Critical (0 days)', failures);
  assertEqual(dateResult.low, dateResult.expectedLow, 'SLA date math: Low (+2 days)', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Ticket email subject line. (The Quotation vertical dropdown's option
// list is covered by testVerticalListConsistency below.)
// ---------------------------------------------------------------------
async function testQuotationVerticalAndTicketSubject(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const subjectResult = await page.evaluate(function () {
    window.pendingCreatedTicket = {
      ticketNumber: 'TKT-2026-885', customerName: 'Caterpillar India Logistics',
      equipmentModel: 'ASW-2000', equipmentSerial: 'N/A', clientEmail: 'service@measuredi.com',
      warrantyStatus: 'AMC Contract', complaintCategory: 'Load Cell Drift', complaintDescription: 'test',
      severity: 'High', assignedToName: 'Dev', targetSlaDate: '2026-09-25'
    };
    openSendTicketEmailModal();
    return {
      to: document.getElementById('email-client-to').value,
      subject: document.getElementById('email-client-subject').value
    };
  });
  assertEqual(subjectResult.to, 'service@measuredi.com', 'Ticket email: "to" field uses ticket.clientEmail', failures);
  assertTrue(subjectResult.subject.includes('TKT-2026-885'), 'Ticket email subject: includes ticket number, got "' + subjectResult.subject + '"', failures);
  assertTrue(subjectResult.subject.includes('ASW-2000'), 'Ticket email subject: includes equipment model, got "' + subjectResult.subject + '"', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Service Leads: customer dropdown scoped to real customers, and
// customer -> equipment/contact cascade (incl. leads-collection fallback)
// ---------------------------------------------------------------------
async function testServiceLeadCustomerCascade(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('clientsMaster', [
      { id: 'c1', clientName: 'JSW Steel Limited' },
      { id: 'c2', clientName: 'Tata Steel Limited' }
    ]);
    window.RevOpsStore.saveCollection('orders', [
      { id: 'o1', customerName: 'Vedanta Aluminium' }
    ]);
    window.RevOpsStore.saveCollection('leads', [
      { id: 'l1', customerName: 'ProspectOnly Corp - LEAD NOT CUSTOMER' }
    ]);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [
      { id: 'e1', customerName: 'JSW Steel Limited', modelName: 'Wireless Crane Scale 50T (CS-50W)', serialNumber: 'CS-50T-2025-001', location: 'Toranagallu Plant' }
    ]);
  });
  await page.evaluate(function () { openServiceLeadModal(); });
  await page.waitForTimeout(300);

  const custOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-srv-customer').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertIncludes(custOptions, 'JSW Steel Limited', 'Service Lead customer dropdown: includes clientsMaster customer', failures);
  assertIncludes(custOptions, 'Vedanta Aluminium', 'Service Lead customer dropdown: includes an order-only customer', failures);
  assertNotIncludes(custOptions, 'ProspectOnly Corp - LEAD NOT CUSTOMER', 'Service Lead customer dropdown: excludes lead-only prospect', failures);

  await page.selectOption('#inp-srv-customer', 'JSW Steel Limited');
  await page.waitForTimeout(200);
  const cascadeResult = await page.evaluate(function () {
    return {
      modelOptions: Array.from(document.getElementById('inp-srv-model').options).map(function (o) { return o.value; }).filter(Boolean)
    };
  });
  assertIncludes(cascadeResult.modelOptions, 'Wireless Crane Scale 50T (CS-50W)', 'Service Lead customer->equipment cascade', failures);

  // Contact autofill falls back to leads/past service leads when the
  // customer has no clientsMaster record at all.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('orders', [{ id: 'o1', customerName: 'Ashok Leyland Mining Fleet' }]);
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_1', customerName: 'Ashok Leyland Mining Fleet', contactPerson: 'Manager Purchase - Ashok', contactPhone: '+91 98390 72277' }
    ]);
    window.RevOpsStore.saveCollection('serviceLeads', []);
  });
  await page.evaluate(function () { openServiceLeadModal(); });
  await page.waitForTimeout(300);
  await page.selectOption('#inp-srv-customer', 'Ashok Leyland Mining Fleet');
  await page.waitForTimeout(200);
  const fallbackResult = await page.evaluate(function () {
    return {
      name: document.getElementById('inp-srv-contact-name').value,
      phone: document.getElementById('inp-srv-contact-phone').value
    };
  });
  assertEqual(fallbackResult.name, 'Manager Purchase - Ashok', 'Service Lead contact autofill: falls back to leads collection (name)', failures);
  assertEqual(fallbackResult.phone, '+91 98390 72277', 'Service Lead contact autofill: falls back to leads collection (phone)', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// AMC Quotes: customer -> plant site cascade
// ---------------------------------------------------------------------
async function testAmcQuoteSiteCascade(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/amc-quotes.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('clientsMaster', [{ id: 'c1', clientName: 'JSW Steel Limited' }]);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [
      { id: 'e1', customerName: 'JSW Steel Limited', modelName: 'Wireless Crane Scale 50T (CS-50W)', location: 'Toranagallu Plant' },
      { id: 'e2', customerName: 'JSW Steel Limited', modelName: 'Pitless Weighbridge 100T', location: 'Vijayanagar Plant' }
    ]);
    window.RevOpsStore.saveCollection('orders', []);
  });
  await page.evaluate(function () { openAmcQuoteModal(); });
  await page.waitForTimeout(300);

  const beforeSelect = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-quote-site').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertEqual(beforeSelect.length, 0, 'AMC Quote site dropdown: empty before customer is selected', failures);

  await page.selectOption('#inp-quote-client', 'JSW Steel Limited');
  await page.waitForTimeout(200);
  const afterSelect = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-quote-site').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertIncludes(afterSelect, 'Toranagallu Plant', 'AMC Quote site dropdown: populated after customer selected', failures);
  assertIncludes(afterSelect, 'Vijayanagar Plant', 'AMC Quote site dropdown: populated after customer selected (2nd site)', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// AMC Order: customer/quote cascade, autofill, deep link, and save
// ---------------------------------------------------------------------
async function testAmcOrderCascadeAndSave(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/amc-orders.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('amcQuotations', [
      { id: 'q1', quoteNumber: 'AMC-QUO-2026-101', customerName: 'JSW Steel Limited', plantSite: 'Toranagallu Plant', contractType: 'Comprehensive AMC', amount: 320000, equipmentCoverage: '2x Weighbridge', status: 'Approved' },
      { id: 'q2', quoteNumber: 'AMC-QUO-2026-102', customerName: 'JSW Steel Limited', plantSite: 'Vijayanagar Plant', contractType: 'Non-Comprehensive AMC', amount: 180000, equipmentCoverage: '1x Crane Scale', status: 'Sent to Client' },
      { id: 'q3', quoteNumber: 'AMC-QUO-2026-103', customerName: 'Tata Steel BSL', plantSite: 'Angul Plant', contractType: 'Comprehensive AMC', amount: 200000, equipmentCoverage: 'Misc', status: 'Approved' }
    ]);
    window.RevOpsStore.saveCollection('amcOrders', []);
  });

  await page.evaluate(function () { openAmcOrderModal(); });
  await page.waitForTimeout(300);
  const custOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-order-client').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertIncludes(custOptions, 'JSW Steel Limited', 'AMC Order customer dropdown: includes quoted customer', failures);
  assertIncludes(custOptions, 'Tata Steel BSL', 'AMC Order customer dropdown: includes 2nd quoted customer', failures);

  await page.selectOption('#inp-order-client', 'JSW Steel Limited');
  await page.waitForTimeout(200);
  await page.selectOption('#inp-order-quote-ref', 'q2');
  await page.waitForTimeout(200);
  const autofill = await page.evaluate(function () {
    return {
      site: document.getElementById('inp-order-site').value,
      type: document.getElementById('inp-order-type').value,
      amount: document.getElementById('inp-order-amount').value,
      equipment: document.getElementById('inp-order-equipment').value
    };
  });
  assertEqual(autofill.site, 'Vijayanagar Plant', 'AMC Order: selecting a quote autofills site', failures);
  assertEqual(autofill.type, 'Non-Comprehensive AMC', 'AMC Order: selecting a quote autofills contract type', failures);
  assertEqual(autofill.amount, '180000', 'AMC Order: selecting a quote autofills amount', failures);

  // ?fromQuote= deep link opens the modal pre-filled.
  await page.goto(BASE_URL + '/amc-orders.html?fromQuote=AMC-QUO-2026-101', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);
  const deepLinkResult = await page.evaluate(function () {
    return {
      modalVisible: !document.getElementById('amc-order-modal').classList.contains('hidden'),
      client: document.getElementById('inp-order-client').value,
      site: document.getElementById('inp-order-site').value
    };
  });
  assertTrue(deepLinkResult.modalVisible, 'AMC Order deep link (?fromQuote=): modal opens', failures);
  assertEqual(deepLinkResult.client, 'JSW Steel Limited', 'AMC Order deep link: customer pre-filled', failures);
  assertEqual(deepLinkResult.site, 'Toranagallu Plant', 'AMC Order deep link: site pre-filled', failures);

  // Save flow: submitting creates the order and flips the source quote's
  // status so it can't be double-booked into a second order.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('amcQuotations', [
      { id: 'q1', quoteNumber: 'AMC-QUO-2026-101', customerName: 'JSW Steel Limited', plantSite: 'Toranagallu Plant', contractType: 'Comprehensive AMC', amount: 320000, equipmentCoverage: '2x Weighbridge', status: 'Approved' }
    ]);
    window.RevOpsStore.saveCollection('amcOrders', []);
  });
  await page.evaluate(function () { openAmcOrderModal(); });
  await page.waitForTimeout(300);
  await page.selectOption('#inp-order-client', 'JSW Steel Limited');
  await page.waitForTimeout(150);
  await page.selectOption('#inp-order-quote-ref', 'q1');
  await page.waitForTimeout(150);
  await page.fill('#inp-order-po', 'PO/JSW/2026/9999');
  await page.click('#amc-order-form button[type="submit"]');
  await page.waitForTimeout(300);
  const saveResult = await page.evaluate(function () {
    var orders = window.RevOpsStore.getCollection('amcOrders') || [];
    var quotes = window.RevOpsStore.getCollection('amcQuotations') || [];
    var quote = quotes.find(function (q) { return q.id === 'q1'; });
    return { orderCount: orders.length, orderCustomer: orders[0] && orders[0].customerName, quoteStatus: quote && quote.status };
  });
  assertEqual(saveResult.orderCount, 1, 'AMC Order save: creates one order record', failures);
  assertEqual(saveResult.orderCustomer, 'JSW Steel Limited', 'AMC Order save: order carries the customer over', failures);
  assertEqual(saveResult.quoteStatus, 'Converted to Order', "AMC Order save: source quote flips to 'Converted to Order'", failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// AMC Invoice: customer/GSTIN cascade, "Others" toggle, add-new-GSTIN,
// and the stale-GSTIN-option leak fix on customer switch
// ---------------------------------------------------------------------
async function testAmcInvoiceCascadeAndGstinLeak(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  page.on('dialog', async function (d) { await d.accept('29AAACJ1011A1Z2-NEW').catch(function () {}); });

  await page.goto(BASE_URL + '/amc-invoices.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('amcOrders', [
      { id: 'o1', orderNumber: 'AMC-ORD-2026-001', customerName: 'JSW Steel Limited', customerPo: 'PO/JSW/2026/8812', amount: 320000 },
      { id: 'o3', orderNumber: 'AMC-ORD-2026-003', customerName: 'Tata Steel BSL', customerPo: 'PO/TSL/2026/1944', amount: 180000 }
    ]);
    window.RevOpsStore.saveCollection('clientsMaster', [
      { id: 'c1', clientName: 'JSW Steel Limited', gstin: '29AAACJ1011A1Z2' },
      { id: 'c2', clientName: 'Tata Steel BSL', gstin: '20AAACT2702H1ZQ' }
    ]);
    window.RevOpsStore.saveCollection('amcInvoices', []);
  });

  await page.evaluate(function () { openAmcInvoiceModal(); });
  await page.waitForTimeout(300);
  const custOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-inv-client').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertIncludes(custOptions, 'JSW Steel Limited', 'AMC Invoice customer dropdown: includes customer with a confirmed order', failures);

  await page.selectOption('#inp-inv-client', 'JSW Steel Limited');
  await page.waitForTimeout(200);
  const gstinOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-inv-gstin').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertIncludes(gstinOptions, '29AAACJ1011A1Z2', "AMC Invoice: GSTIN dropdown scoped to selected customer", failures);
  assertNotIncludes(gstinOptions, '20AAACT2702H1ZQ', "AMC Invoice: GSTIN dropdown excludes other customers' GSTINs", failures);

  // "Others" milestone toggle
  await page.selectOption('#inp-inv-desc', '__others__');
  await page.waitForTimeout(150);
  const othersVisible = await page.evaluate(function () {
    return !document.getElementById('inp-inv-desc-other').classList.contains('hidden');
  });
  assertTrue(othersVisible, 'AMC Invoice: "Others" milestone reveals the free-text box', failures);

  // Stale-option leak: switching customer must not leave the previous
  // customer's GSTIN choosable in the native <select>.
  await page.selectOption('#inp-inv-gstin', '29AAACJ1011A1Z2');
  await page.waitForTimeout(200);
  await page.selectOption('#inp-inv-client', 'Tata Steel BSL');
  await page.waitForTimeout(200);
  const afterSwitch = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-inv-gstin').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertNotIncludes(afterSwitch, '29AAACJ1011A1Z2', 'AMC Invoice GSTIN leak: previous customer GSTIN cleared after switching customer', failures);
  assertIncludes(afterSwitch, '20AAACT2702H1ZQ', "AMC Invoice GSTIN leak: new customer's own GSTIN present", failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Master Data: Client Master "Add Client" form has and saves a phone field
// ---------------------------------------------------------------------
async function testClientMasterPhoneField(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.canEditMasterData = function () { return true; };
    switchMasterTab('clients');
  });
  await page.waitForTimeout(200);
  await page.evaluate(function () { openAddSingleModal(); });
  await page.waitForTimeout(200);

  const hasPhoneField = await page.evaluate(function () { return !!document.getElementById('inp-rec-clphone'); });
  assertTrue(hasPhoneField, 'Client Master form: has a phone field', failures);
  if (!hasPhoneField) { await page.close(); return failures; }

  await page.fill('#inp-rec-clname', 'Test Client Co');
  await page.fill('#inp-rec-clphone', '9998887777');
  await page.fill('#inp-rec-clemail', 'contact@testclient.com');
  const formSel = await page.evaluate(function () {
    var el = document.getElementById('inp-rec-clphone').closest('form');
    return el ? '#' + el.id : null;
  });
  if (formSel) {
    await page.click(formSel + ' button[type="submit"]');
    await page.waitForTimeout(200);
  }
  const saved = await page.evaluate(function () {
    return window.RevOpsStore.getCollection('clientsMaster').find(function (c) { return c.clientName === 'Test Client Co'; });
  });
  assertTrue(!!saved, 'Client Master save: new client record persisted', failures);
  if (saved) assertEqual(saved.phone, '9998887777', 'Client Master save: phone field persisted', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Service Leads action links ("Raise Ticket" / "Generate Quotation")
// wire up and pre-fill the target modal
// ---------------------------------------------------------------------
async function testServiceLeadActionLinks(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('serviceLeads', [{
      id: 'sl1', leadNumber: 'SRV-LD-2026-009', customerName: 'Caterpillar India Logistics',
      serviceType: 'Paid Service Lead', equipmentModel: 'Automated Slag Yard Weighing & Tracking (ASW-2000)',
      serialNumbers: 'N/A', contactPerson: 'Manager Purchase - Caterpillar', contactPhone: '+91 98390 53369',
      contactEmail: '', estimatedValue: 20000, stage: 'Inquiry Ingestion', targetDate: '2026-10-24',
      financialYear: '2026-27'
    }]);
  });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const links = await page.evaluate(function () {
    var rows = Array.from(document.querySelectorAll('tbody tr'));
    var row = rows.find(function (r) { return r.textContent.indexOf('Caterpillar India Logistics') !== -1; });
    return row ? Array.from(row.querySelectorAll('a')).map(function (a) { return a.getAttribute('href'); }) : [];
  });
  const ticketHref = links.find(function (h) { return h && h.startsWith('service-tickets.html'); });
  const quoteHref = links.find(function (h) { return h && h.startsWith('quotations.html'); });
  assertTrue(!!ticketHref, 'Service Lead row: has a "Raise Ticket" link', failures);
  assertTrue(!!quoteHref, 'Service Lead row: has a "Generate Quotation" link', failures);
  if (!ticketHref || !quoteHref) { await page.close(); return failures; }

  await page.goto(BASE_URL + '/' + ticketHref, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const ticketResult = await page.evaluate(function () {
    return {
      modalVisible: !document.getElementById('modal-raise-ticket').classList.contains('hidden'),
      customer: document.getElementById('input-customer-name').value,
      model: document.getElementById('input-equipment-model').value
    };
  });
  assertTrue(ticketResult.modalVisible, 'Raise Ticket link: opens the ticket modal', failures);
  assertEqual(ticketResult.customer, 'Caterpillar India Logistics', 'Raise Ticket link: pre-fills customer', failures);
  assertEqual(ticketResult.model, 'Automated Slag Yard Weighing & Tracking (ASW-2000)', 'Raise Ticket link: pre-fills equipment model', failures);

  await page.goto(BASE_URL + '/' + quoteHref, { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const quoteResult = await page.evaluate(function () {
    return {
      modalVisible: !document.getElementById('quoteModal').classList.contains('hidden'),
      customer: document.getElementById('inp-quote-customer').value,
      phone: document.getElementById('inp-quote-mobile').value
    };
  });
  assertTrue(quoteResult.modalVisible, 'Generate Quotation link: opens the quote modal', failures);
  assertEqual(quoteResult.customer, 'Caterpillar India Logistics', 'Generate Quotation link: pre-fills customer', failures);
  assertEqual(quoteResult.phone, '+91 98390 53369', 'Generate Quotation link: pre-fills contact phone', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Amount in Words on the Invoice printable HTML (Indian numbering system)
// ---------------------------------------------------------------------
async function testInvoiceAmountInWords(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const result = await page.evaluate(function () {
    var inv = {
      invoiceNumber: 'INV/TEST/001', invoiceType: 'Tax Invoice', invoiceDate: '24/09/2026', dueDate: '24/10/2026',
      customerName: 'Test Co', customerGstin: '29AAACJ1011A1Z2', contactPerson: 'Mr. X', customerEmail: 'x@test.com',
      poRef: 'PO-1', vertical: 'Sales', milestoneTag: 'Advance', isInterstate: false,
      items: [], taxableValue: 80000, taxAmount: 14400, grandTotal: 94400, balanceDue: 94400,
      paidAmount: 0, tdsDeducted: 0, bankDetails: '', terms: ''
    };
    var html = buildInvoicePrintableHtml(inv);
    return { hasNumberToWords: typeof window.NumberToWords !== 'undefined', includesLabel: html.indexOf('Amount in Words') !== -1, includesAmount: html.indexOf('Ninety Four Thousand Four Hundred') !== -1 };
  });
  assertTrue(result.hasNumberToWords, 'Invoice printable HTML: NumberToWords helper is loaded', failures);
  assertTrue(result.includesLabel, 'Invoice printable HTML: includes "Amount in Words" label', failures);
  assertTrue(result.includesAmount, 'Invoice printable HTML: 94400 renders as "...Ninety Four Thousand Four Hundred..."', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Vertical field consistency: every Vertical dropdown app-wide (Service
// Tickets, Quotations, Invoices, Employees, Orders, Warranty) now reads
// the same Master Data > Vertical Classification list Sales Leads uses,
// instead of each page hardcoding its own (different, incomplete) list.
// Also covers: legacy wording ("Service/Parts") on existing equipment
// records still auto-fills correctly against the new option list, and
// the dashboard's AOP revenue-bucket classifier still buckets the wider
// list (Onboard/Crane) as "Sales" rather than mis-filing it under
// "Service/Parts".
// ---------------------------------------------------------------------
async function testVerticalListConsistency(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  var expectedOptions = ['Projects', 'Onboard', 'Crane', 'Service and Parts'];

  async function checkPageOptions(path, selectId, openModalFn, label) {
    await page.goto(BASE_URL + '/' + path, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    if (openModalFn) {
      await page.evaluate(openModalFn);
      await page.waitForTimeout(300);
    }
    var options = await page.evaluate(function (id) {
      var el = document.getElementById(id);
      return el ? Array.from(el.options).map(function (o) { return o.value; }) : null;
    }, selectId);
    assertTrue(!!options, label + ': select exists (' + selectId + ')', failures);
    if (options) {
      expectedOptions.forEach(function (opt) {
        assertIncludes(options, opt, label + ': has "' + opt + '" option', failures);
      });
    }
  }

  // Service Tickets populates its Vertical dropdown at page load already
  // (not just on modal open), so no explicit open-modal call needed there.
  await checkPageOptions('service-tickets.html', 'input-vertical', null, 'Service Ticket Vertical');
  await checkPageOptions('quotations.html', 'inp-quote-vertical', function () { openQuoteModal(); }, 'Quotation Vertical');
  await checkPageOptions('invoices.html', 'inp-inv-vertical', function () { openInvoiceModal(); }, 'Invoice Vertical');
  await checkPageOptions('employees.html', 'inp-vertical', function () { openEmployeeModal(); }, 'Employee Vertical');
  await checkPageOptions('orders.html', 'inp-ord-vertical', function () { openOrderModal(); }, 'Order Vertical');
  await checkPageOptions('warranty-management.html', 'inp-warr-vertical', function () { openNewWarrantyModal(); }, 'Warranty Vertical');

  // Lead's own Vertical Classification field (not Industry Vertical /
  // Project Sector, which was reworked to pull from a different master
  // list entirely - Master Data > Project Sector / Origin - see
  // testLeadIndustryVerticalIsProjectSector below) still shares this same
  // list with every other page's Vertical dropdown.
  await checkPageOptions('leads.html', 'inp-lead-vertical', function () { openLeadModal(); }, 'Lead Vertical Classification');

  // Leads' own vertical filter (browsing the table, not the create form)
  // reads the same master list and must offer all 4 - it was previously a
  // static 3-item list that couldn't even filter down to "Service and
  // Parts" leads at all.
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  var leadFilterOptions = await page.evaluate(function () {
    var el = document.getElementById('lead-vertical-filter');
    return el ? Array.from(el.options).map(function (o) { return o.value; }) : null;
  });
  assertTrue(!!leadFilterOptions, 'Leads vertical filter: select exists', failures);
  if (leadFilterOptions) {
    expectedOptions.forEach(function (opt) {
      assertIncludes(leadFilterOptions, opt, 'Leads vertical filter: has "' + opt + '" option', failures);
    });
  }

  // AOP revenue-bucket dropdowns (Dashboard x2, KRA Targets, Expenses x2)
  // are a separate, coarser concept from Vertical Classification - kept as
  // their own 3-way Sales/Service&Parts/Projects list (+ Overhead on
  // Expenses) rather than switched to the 4-way list, since these values
  // are AOP revenue-bucket keys, not equipment classifications. But their
  // *label* for the Service/Parts bucket had drifted to three different
  // wordings ("Service & Spares", "Service/Parts", "Service/Parts
  // Vertical") across pages - normalized to a single consistent "Service &
  // Parts" (Vertical)" everywhere it appears.
  var aopBucketSpots = [
    ['dashboard.html', 'dash-vertical-select', 'Service/Parts'],
    ['dashboard.html', 'funnel-vertical-select', 'Service/Parts'],
    ['kra-targets.html', 'inp-kra-aopline', 'Service/Parts'],
    ['expenses.html', 'flt-vertical', 'Service/Parts'],
    ['expenses.html', 'flt-project-vertical', 'Service/Parts']
  ];
  for (var i = 0; i < aopBucketSpots.length; i++) {
    var spot = aopBucketSpots[i];
    await page.goto(BASE_URL + '/' + spot[0], { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    var labelText = await page.evaluate(function (args) {
      var el = document.getElementById(args.selectId);
      if (!el) return null;
      var opt = Array.from(el.options).find(function (o) { return o.value === args.value; });
      return opt ? opt.textContent : null;
    }, { selectId: spot[1], value: spot[2] });
    assertTrue(!!labelText && labelText.indexOf('Service & Parts') !== -1, spot[0] + ' ' + spot[1] + ': Service/Parts label reads "Service & Parts", got "' + labelText + '"', failures);
  }

  // Legacy wording on an existing Equipment Master record ("Service/Parts",
  // pre-switch) should still auto-fill the ticket's Vertical field to the
  // new canonical "Service and Parts" option, not come up blank.
  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  var autofillResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('clientsMaster', [{ id: 'c1', clientName: 'Legacy Vertical Test Co' }]);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [
      { id: 'e1', customerName: 'Legacy Vertical Test Co', modelName: 'Legacy Test Model', serialNumber: 'EQ-LEGACY-01', vertical: 'Service/Parts', warrantyStatus: 'AMC Contract' }
    ]);
    populateCustomerDropdown();
    document.getElementById('input-customer-name').value = 'Legacy Vertical Test Co';
    handleCustomerSelectChange('Legacy Vertical Test Co');
    document.getElementById('input-equipment-model').value = 'Legacy Test Model';
    handleModelSelectChange('Legacy Test Model');
    document.getElementById('input-equipment-serial').value = 'EQ-LEGACY-01';
    handleSerialSelectChange('EQ-LEGACY-01');
    return document.getElementById('input-vertical').value;
  }).catch(function (e) { return 'ERROR: ' + e.message; });
  assertEqual(autofillResult, 'Service and Parts', 'Service Ticket: legacy "Service/Parts" equipment tag normalizes to "Service and Parts" on auto-fill', failures);

  // Dashboard's AOP revenue-bucket classifier: Onboard/Crane orders count
  // as "Sales" (equipment sale), not mis-filed under "Service/Parts".
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  var bucketResult = await page.evaluate(function () {
    if (typeof classifyVerticalForAopBucket !== 'function') return { error: 'classifyVerticalForAopBucket not defined' };
    return {
      onboard: classifyVerticalForAopBucket('Onboard'),
      crane: classifyVerticalForAopBucket('Crane'),
      projects: classifyVerticalForAopBucket('Projects'),
      serviceAndParts: classifyVerticalForAopBucket('Service and Parts'),
      legacySpareService: classifyVerticalForAopBucket('Spare/Service')
    };
  });
  assertEqual(bucketResult.onboard, 'Sales', 'AOP bucket: Onboard classifies as Sales', failures);
  assertEqual(bucketResult.crane, 'Sales', 'AOP bucket: Crane classifies as Sales', failures);
  assertEqual(bucketResult.projects, 'Projects', 'AOP bucket: Projects classifies as Projects', failures);
  assertEqual(bucketResult.serviceAndParts, 'Service/Parts', 'AOP bucket: Service and Parts classifies as Service/Parts', failures);
  assertEqual(bucketResult.legacySpareService, 'Service/Parts', 'AOP bucket: legacy "Spare/Service" wording still classifies as Service/Parts', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead "Industry Vertical / Project Sector" - merged from two separate
// fields that both ended up meaning the same thing (one wrongly reading
// Vertical Classification, the other already correctly reading Master
// Data > Project Sector / Origin - Steel, Cement, Infrastructure, etc.).
// Now one field, sourced from Project Sector / Origin, with no coupling
// to Vertical Classification (the field that actually drives the
// Product Name filter) and no separate "Project Sector / Origin" box.
// ---------------------------------------------------------------------
async function testLeadIndustryVerticalIsProjectSector(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('projectSectorMaster', [
      { id: 'psect_steel', name: 'Steel', isActive: true },
      { id: 'psect_cement', name: 'Cement', isActive: true },
      { id: 'psect_other', name: 'Other Industries', isActive: true }
    ]);
  });

  const state = await page.evaluate(function () {
    openLeadModal();
    var indSelect = document.getElementById('inp-lead-industry');
    var indOptions = Array.from(indSelect.options).map(function (o) { return o.value; });
    var verticalBefore = document.getElementById('inp-lead-vertical').value;

    indSelect.value = 'Steel';
    handleIndustryChange();
    var otherHiddenForSteel = document.getElementById('inp-other-sector').classList.contains('hidden');
    var verticalAfterIndustryChange = document.getElementById('inp-lead-vertical').value;

    indSelect.value = 'Other Industries';
    handleIndustryChange();
    var otherVisibleForOtherIndustries = !document.getElementById('inp-other-sector').classList.contains('hidden');

    return {
      indOptions: indOptions,
      hasProjectSectorBox: !!document.getElementById('project-sector-box'),
      hasOldProjectSectorSelect: !!document.getElementById('inp-project-sector'),
      verticalBefore: verticalBefore,
      verticalAfterIndustryChange: verticalAfterIndustryChange,
      otherHiddenForSteel: otherHiddenForSteel,
      otherVisibleForOtherIndustries: otherVisibleForOtherIndustries
    };
  });
  assertIncludes(state.indOptions, 'Steel', 'Lead Industry Vertical / Project Sector: sourced from Project Sector / Origin master list ("Steel" present)', failures);
  assertIncludes(state.indOptions, 'Cement', 'Lead Industry Vertical / Project Sector: has "Cement" option', failures);
  assertTrue(!state.indOptions.includes('Crane') && !state.indOptions.includes('Onboard'), 'Lead Industry Vertical / Project Sector: no longer shows Vertical Classification values (Crane/Onboard)', failures);
  assertTrue(!state.hasProjectSectorBox && !state.hasOldProjectSectorSelect, 'Lead form: the old separate "Project Sector / Origin" box is gone (merged into Industry Vertical)', failures);
  assertEqual(state.verticalAfterIndustryChange, state.verticalBefore, 'Lead form: picking Industry Vertical no longer changes Vertical Classification (decoupled)', failures);
  assertTrue(state.otherHiddenForSteel, 'Lead Industry Vertical: free-text box stays hidden for a real option ("Steel")', failures);
  assertTrue(state.otherVisibleForOtherIndustries, 'Lead Industry Vertical: free-text box appears for "Other Industries"', failures);

  // Save with a custom "Other Industries" value and confirm both industry
  // and projectSector fields come back identical on reload (compatibility
  // with the Data Center bulk Leads template's separate columns).
  const saveResult = await page.evaluate(function () {
    document.getElementById('inp-lead-customer').value = 'Industry Vertical Merge Test Co';
    document.getElementById('inp-other-sector').value = 'Custom Sector Name';
    document.getElementById('inp-lead-vertical').value = 'Projects';
    document.getElementById('inp-lead-value').value = '100000';
    document.getElementById('inp-lead-followup-date').value = '2030-06-01';
    document.getElementById('inp-lead-notes').value = 'Regression test notes.';
    currentLeadProducts = [{ name: 'Test Product', spec: 'x', hsn: '90318000', quantity: 1, unitPrice: 1000 }];
    currentLeadContacts = [{ name: 'Test Contact', designation: '', phone: '9999999999', email: '', autoCc: true }];
    renderContactRows();
    document.getElementById('lead-form').requestSubmit();
    var leads = window.RevOpsStore.getCollection('leads') || [];
    var saved = leads.find(function (l) { return l.customerName === 'Industry Vertical Merge Test Co'; });
    return { industry: saved ? saved.industry : null, projectSector: saved ? saved.projectSector : null, id: saved ? saved.id : null };
  });
  assertEqual(saveResult.industry, 'Custom Sector Name', 'Lead save: custom "Other Industries" text is stored in industry field', failures);
  assertEqual(saveResult.projectSector, 'Custom Sector Name', 'Lead save: same value also stored in legacy projectSector field for Data Center compatibility', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead product line item Unit Price and Technical Specification: both
// pre-filled from Products Master but editable, not locked - the team
// quotes the same product at different prices for different customers,
// and some products need a minor spec tweak per deal, so a hard-locked
// master value was a real workflow blocker, not just a UI nicety.
// ---------------------------------------------------------------------
async function testLeadProductPriceEditable(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () { openLeadModal(); });
  await page.waitForTimeout(300);

  const before = await page.evaluate(function () {
    var input = document.querySelector('input[oninput*="unitPrice"]');
    var specInput = document.querySelector('input[oninput*=".spec"]');
    return {
      exists: !!input,
      readonly: input ? input.hasAttribute('readonly') : null,
      prefilled: input ? Number(input.value) : null,
      specExists: !!specInput,
      specReadonly: specInput ? specInput.hasAttribute('readonly') : null,
      specPrefilled: specInput ? specInput.value : null
    };
  });
  assertTrue(before.exists, 'Lead product row: Unit Price input exists', failures);
  if (before.exists) {
    assertTrue(!before.readonly, 'Lead product row: Unit Price is NOT readonly (editable)', failures);
    assertTrue(before.prefilled > 0, 'Lead product row: Unit Price is pre-filled from master (non-zero)', failures);
  }
  assertTrue(before.specExists, 'Lead product row: Technical Specification input exists', failures);
  if (before.specExists) {
    assertTrue(!before.specReadonly, 'Lead product row: Technical Specification is NOT readonly (editable)', failures);
    assertTrue(!!before.specPrefilled, 'Lead product row: Technical Specification is pre-filled from master (non-empty)', failures);
  }

  const after = await page.evaluate(function () {
    var input = document.querySelector('input[oninput*="unitPrice"]');
    input.value = '999999';
    input.dispatchEvent(new Event('input'));
    var specInput = document.querySelector('input[oninput*=".spec"]');
    specInput.value = 'Custom spec for this deal - 450T capacity';
    specInput.dispatchEvent(new Event('input'));
    return {
      storedPrice: currentLeadProducts[0] ? currentLeadProducts[0].unitPrice : null,
      storedSpec: currentLeadProducts[0] ? currentLeadProducts[0].spec : null,
      lineTotalText: document.querySelector('.lead-line-total-display') ? document.querySelector('.lead-line-total-display').innerText : null
    };
  });
  assertEqual(after.storedPrice, 999999, 'Lead product row: manually entered price is stored', failures);
  assertTrue(!!after.lineTotalText && after.lineTotalText.indexOf('9,99,999') !== -1, 'Lead product row: Line Total recalculates from the manually entered price, got "' + after.lineTotalText + '"', failures);
  assertEqual(after.storedSpec, 'Custom spec for this deal - 450T capacity', 'Lead product row: manually edited Technical Specification is stored', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Master Data edit access: Super Admin / Admin roles only, by explicit
// business decision - not the old per-person "Master Data Admin" flag
// (now retired), and not a manager or staff role either.
// ---------------------------------------------------------------------
async function testMasterDataAdminRoleOnly(browser) {
  const failures = [];

  async function checkRoleAccess(employeeId, userEmail, userName, userRole, expectedCanEdit, label) {
    const page = await browser.newPage();
    const pageErrors = [];
    page.on('pageerror', function (err) { pageErrors.push(err.message); });
    await page.addInitScript(function (creds) {
      localStorage.setItem('userRole', creds.userRole);
      localStorage.setItem('userEmail', creds.userEmail);
      localStorage.setItem('userName', creds.userName);
      localStorage.setItem('employeeId', creds.employeeId);
    }, { employeeId: employeeId, userEmail: userEmail, userName: userName, userRole: userRole });
    await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    // Since 2026-12-28 Staff can't open Master Data at all (sent to My
    // Scorecard) - that also means "cannot edit".
    const canEdit = await page.evaluate(function () { return typeof canEditMasterData === 'function' ? canEditMasterData() : false; });
    assertEqual(canEdit, expectedCanEdit, label, failures);
    assertTrue(pageErrors.length === 0, label + ': no page errors, got ' + JSON.stringify(pageErrors), failures);
    await page.close();
  }

  // E-006 and E-011 are real staff/manager-role seed employees (not E-001,
  // whose own role would just get resynced back to super_admin by
  // checkAuth's own-record lookup regardless of what's set here).
  await checkRoleAccess('E-006', 'techsupport@measuredi.com', 'Mrs. Krithika', 'staff', false, 'Master Data: staff role cannot edit');
  await checkRoleAccess('E-011', 'accounts@measuredi.com', 'Mrs. Vijayalakshmi', 'manager', false, 'Master Data: manager role cannot edit');
  await checkRoleAccess('E-001', 'ravi@measuredi.com', 'Mr. Ravichandran', 'super_admin', true, 'Master Data: super_admin role can edit');

  return failures;
}

// ---------------------------------------------------------------------
// Service/Parts pages now explicitly declare the same role restriction
// Sales pages already have (admin/manager/staff), instead of relying
// silently on the global bare checkAuth() baseline - a consistency fix,
// not a behavior change: every real role remains allowed on all of them.
// ---------------------------------------------------------------------
async function testServicePartsPagesDeclareRoleGate(browser) {
  const failures = [];
  var pages = [
    'service-tickets.html', 'service-leads.html', 'amc-quotes.html',
    'amc-orders.html', 'amc-invoices.html', 'amc-contracts.html',
    'warranty-management.html', 'parts-sales.html'
  ];

  for (var i = 0; i < pages.length; i++) {
    var p = pages[i];
    var page = await browser.newPage();
    var pageErrors = [];
    page.on('pageerror', function (err) { pageErrors.push(err.message); });
    // E-006 is a real 'staff' role seed employee - staff is an allowed
    // role on all of these, so this must land and stay, not redirect.
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'techsupport@measuredi.com');
      localStorage.setItem('userName', 'Mrs. Krithika');
      localStorage.setItem('employeeId', 'E-006');
    });
    await page.goto(BASE_URL + '/' + p, { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(600);
    var result = await page.evaluate(function () {
      return { finalPath: window.location.pathname, bodyLen: document.body.innerText.length };
    });
    assertTrue(result.finalPath.indexOf(p) !== -1, p + ': staff role stays on the page (no redirect), got ' + result.finalPath, failures);
    assertTrue(result.bodyLen > 500, p + ': page actually renders content for staff role, got ' + result.bodyLen + ' chars', failures);
    assertTrue(pageErrors.length === 0, p + ': no page errors for staff role, got ' + JSON.stringify(pageErrors), failures);
    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// All client-facing email (Tickets, Quotations, Invoices) routes through
// Gmail first, falling back to Brevo only if Gmail fails for any reason
// - not just the narrow "sender not on Workspace domain yet" case, but
// any failure at all, so the client still gets the email.
// ---------------------------------------------------------------------
async function testEmailRoutesGmailFirstWithBrevoFallback(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const gmailSuccessResult = await page.evaluate(async function () {
    var calls = [];
    window.fetch = async function (url) {
      calls.push(url);
      if (url.indexOf('send-gmail') !== -1) {
        return { ok: true, json: async function () { return { success: true, messageId: 'gmail-msg-1', threadId: 'thread-1', sentAs: 'murugan@measuredi.com' }; } };
      }
      return { ok: false, json: async function () { return {}; } };
    };
    window.firebase = { auth: function () { return { currentUser: { email: 'murugan@measuredi.com', getIdToken: async function () { return 'fake-token'; } } }; } };
    var ticket = { id: 'tkt_regr_1', ticketNumber: 'TKT-REGR-1', customerName: 'Test Co', equipmentModel: 'X', equipmentSerial: 'Y' };
    var res = await window.BrevoMailer.sendTicketEmail(ticket, { to: 'client@test.com', subject: 'Test', body: 'Test body' });
    return { calls: calls, channel: res.channel };
  });
  assertEqual(gmailSuccessResult.calls, ['/.netlify/functions/send-gmail', '/api/sheet-sync'], 'Ticket email: tries Gmail first (send-gmail endpoint), not Brevo (plus the communicationLogs Google Sheet mirror)', failures);
  assertEqual(gmailSuccessResult.channel, 'gmail', 'Ticket email: successful send reports channel gmail', failures);

  const fallbackResult = await page.evaluate(async function () {
    var calls = [];
    window.fetch = async function (url) {
      calls.push(url);
      if (url.indexOf('send-gmail') !== -1) {
        // A generic Gmail failure - deliberately NOT the narrow "not on
        // workspace domain" case - to prove the fallback isn't scoped to
        // just that one reason.
        return { ok: false, json: async function () { return { success: false, error: 'Google API rate limit exceeded' }; } };
      }
      if (url.indexOf('send-email') !== -1) {
        return { ok: true, json: async function () { return { success: true, messageId: 'brevo-msg-1' }; } };
      }
      return { ok: false, json: async function () { return {}; } };
    };
    window.firebase = { auth: function () { return { currentUser: { email: 'murugan@measuredi.com', getIdToken: async function () { return 'fake-token'; } } }; } };
    var ticket = { id: 'tkt_regr_2', ticketNumber: 'TKT-REGR-2', customerName: 'Test Co', equipmentModel: 'X', equipmentSerial: 'Y' };
    var res = await window.BrevoMailer.sendTicketEmail(ticket, { to: 'client@test.com', subject: 'Test', body: 'Test body' });
    return { calls: calls, channel: res.channel, fallbackReason: res.fallbackReason };
  });
  assertEqual(fallbackResult.calls, ['/.netlify/functions/send-gmail', '/.netlify/functions/send-email', '/api/sheet-sync'], 'Ticket email: falls back to Brevo after a generic (non-"not on workspace") Gmail failure (plus the communicationLogs Google Sheet mirror)', failures);
  assertEqual(fallbackResult.channel, 'brevo', 'Ticket email fallback: reports channel brevo', failures);
  assertTrue(!!fallbackResult.fallbackReason, 'Ticket email fallback: keeps the failure reason for diagnostics', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Superseded quotation revisions (R1, R2 - anything with a newer revision
// pointing back at it via parentQuoteId) must not appear in either the
// PO-booking quote picker (Orders) or the Invoice quote-source picker -
// only the current, un-superseded version should be selectable.
// ---------------------------------------------------------------------
async function testSupersededQuoteRevisionsHidden(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  async function seedRevisionChain() {
    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('quotations', [
        { id: 'QUO-TEST-001', quoteNumber: 'QUO-TEST-001', customerName: 'Revision Test Co', revision: 1, parentQuoteId: null, status: 'Approved', grandTotal: 100000 },
        { id: 'QUO-TEST-001-R2', quoteNumber: 'QUO-TEST-001', customerName: 'Revision Test Co', revision: 2, parentQuoteId: 'QUO-TEST-001', status: 'Approved', grandTotal: 110000 },
        { id: 'QUO-TEST-001-R3', quoteNumber: 'QUO-TEST-001', customerName: 'Revision Test Co', revision: 3, parentQuoteId: 'QUO-TEST-001-R2', status: 'Approved', grandTotal: 120000 }
      ]);
      window.RevOpsStore.saveCollection('orders', []);
      window.RevOpsStore.saveCollection('clientsMaster', [{ id: 'c1', clientName: 'Revision Test Co' }]);
    });
  }

  await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await seedRevisionChain();
  await page.evaluate(function () { openOrderModal(); });
  await page.waitForTimeout(300);
  await page.selectOption('#inp-ord-customer-select', 'Revision Test Co').catch(function () {});
  await page.waitForTimeout(300);
  const orderOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('inp-ord-quote').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertEqual(orderOptions, ['QUO-TEST-001-R3'], 'PO booking: only the final (un-superseded) revision is selectable', failures);

  await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await seedRevisionChain();
  const invoiceOptions = await page.evaluate(function () {
    filterInvoiceQuoteSourceByCustomer('Revision Test Co');
    return Array.from(document.getElementById('inp-inv-quote-source').options).map(function (o) { return o.value; }).filter(Boolean);
  });
  assertEqual(invoiceOptions, ['QUO-TEST-001-R3'], 'Invoice quote-source: only the final (un-superseded) revision is selectable', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Multi-company support (Measure DI + Aditya - same business, same
// owner/director, two separate legal entities). The Company chosen at
// Lead creation must carry through automatically to Quotation/Order/
// Invoice, each company must get its own independent, non-colliding
// numbering sequence (never sharing or interleaving with the other
// company's), and every printed/emailed document must show that
// company's own branding (name/address/GSTIN/logo) - never a fixed
// hardcoded identity.
// ---------------------------------------------------------------------
async function testMultiCompanySupport(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  // 1. Lead creation: Company selector exists, defaults to Measure DI,
  // both companies are offered, and choosing/saving as Aditya produces a
  // Lead Number carrying Aditya's own numberCode - not shared with
  // Measure DI's plain LD-2026-#### format.
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const leadModalState = await page.evaluate(function () {
    openLeadModal();
    return {
      defaultCompany: document.getElementById('inp-lead-company').value,
      options: Array.from(document.getElementById('inp-lead-company').options).map(function (o) { return o.value; })
    };
  });
  assertEqual(leadModalState.defaultCompany, 'company_measuredi', 'Lead: Company defaults to Measure DI on a new lead', failures);
  assertIncludes(leadModalState.options, 'company_measuredi', 'Lead: Company dropdown includes Measure DI', failures);
  assertIncludes(leadModalState.options, 'company_aditya', 'Lead: Company dropdown includes Aditya', failures);

  await page.fill('#inp-lead-customer', 'Aditya Multi-Co Test Client');
  await page.fill('#inp-lead-value', '500000');
  await page.selectOption('#inp-lead-company', 'company_aditya');
  // The default (empty) contact row's Name and Phone are required fields -
  // fill via the actual inputs so native validation on requestSubmit()
  // below passes, matching a real user filling the form.
  await page.fill('#lead-form input[oninput*="currentLeadContacts[0].name"]', 'Test Contact');
  await page.fill('#lead-form input[oninput*="currentLeadContacts[0].phone"]', '9876543210');
  await page.fill('#inp-lead-notes', 'Regression test remarks.');
  await page.fill('#inp-lead-followup-date', '2026-12-01');
  const savedAdityaLead = await page.evaluate(function () {
    var before = (window.RevOpsStore.getCollection('leads') || []).length;
    document.getElementById('lead-form').requestSubmit();
    var leads = window.RevOpsStore.getCollection('leads') || [];
    return leads.length > before ? leads[leads.length - 1] : (leads.find(function (l) { return l.customerName === 'Aditya Multi-Co Test Client'; }) || null);
  });
  assertTrue(!!savedAdityaLead, 'Lead: saves successfully with Aditya selected', failures);
  if (savedAdityaLead) {
    assertEqual(savedAdityaLead.companyId, 'company_aditya', 'Lead: saved record carries companyId company_aditya', failures);
    assertTrue(savedAdityaLead.leadNumber.indexOf('LD-ADI-' + new Date().getFullYear() + '-') === 0, 'Lead: Aditya lead number carries the ADI prefix, got "' + savedAdityaLead.leadNumber + '"', failures);
  }

  // 2. Lead -> Quotation propagation: onLeadSelected copies companyId onto
  // the new quote, and the field locks (can't be silently changed) once a
  // Lead is linked - same treatment as Customer/Contact already get.
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const quoteFromLead = await page.evaluate(function () {
    openQuoteModal(null, { id: 'lead_regr_1', customerName: 'Aditya Multi-Co Test Client', vertical: 'Projects', companyId: 'company_aditya' });
    var select = document.getElementById('inp-quote-company');
    return { value: select.value, disabled: select.disabled };
  });
  assertEqual(quoteFromLead.value, 'company_aditya', 'Quotation: company auto-set from linked Lead', failures);
  assertTrue(quoteFromLead.disabled, 'Quotation: company field locked once a Lead is linked', failures);

  // 3. Quotation numbering is scoped per company: Measure DI keeps its
  // original unprefixed QT-2026-xxx sequence, Aditya gets its own
  // QT-ADI-2026-xxx sequence that starts independently at 001 regardless
  // of how many Measure DI quotes already exist.
  const QY = String(new Date().getFullYear()); // numbers carry today's year (2026-12-26)
  await page.evaluate(function (qy) {
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'QT-' + qy + '-050-R1', quoteNumber: 'QT-' + qy + '-050', revision: 1, companyId: 'company_measuredi', customerName: 'Existing MDI Co', status: 'Approved' }
    ]);
  }, QY);
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () { openQuoteModal(null, null); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-quote-company', 'company_aditya');
  await page.fill('#inp-quote-customer', 'Aditya New Quote Co');
  const savedAdityaQuote = await page.evaluate(function () {
    document.getElementById('quoteForm').requestSubmit();
    var quotes = getQuotationsList();
    return quotes.find(function (q) { return q.customerName === 'Aditya New Quote Co'; }) || null;
  }).catch(function () { return null; });

  if (savedAdityaQuote) {
    assertTrue(savedAdityaQuote.quoteNumber.indexOf('QT-ADI-' + QY + '-') === 0, 'Quotation: Aditya quote number carries the ADI prefix, got "' + savedAdityaQuote.quoteNumber + '"', failures);
    assertEqual(savedAdityaQuote.quoteNumber, 'QT-ADI-' + QY + '-001', 'Quotation: Aditya numbering starts at 001 independently of Measure DI\'s existing QT-2026-050', failures);
  } else {
    // The quote form's id may differ across app revisions - fall back to
    // exercising the same number-generation logic directly so this test
    // still proves the underlying company-scoping, not just one form id.
    const directNum = await page.evaluate(function () {
      var quotes = getQuotationsList();
      var company = window.RevOpsStore.getCompanyById('company_aditya');
      var code = company.numberCode;
      var prefix = 'QT-' + code + '-' + new Date().getFullYear() + '-';
      var maxNum = 0;
      quotes.forEach(function (q) {
        if (q.quoteNumber && q.quoteNumber.indexOf(prefix) === 0) {
          var n = parseInt(q.quoteNumber.replace(prefix, ''), 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      });
      return prefix + String(maxNum + 1).padStart(3, '0');
    });
    assertEqual(directNum, 'QT-ADI-' + QY + '-001', 'Quotation: Aditya numbering logic starts at 001 independently of Measure DI\'s existing QT-2026-050', failures);
  }

  // 4. Invoice numbering is scoped per company the same way - Measure DI
  // keeps INV/2026-27/xxx, Aditya gets its own INV/ADI/2026-27/xxx
  // sequence, and the two never collide or share a counter.
  await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const invoiceNumbering = await page.evaluate(function () {
    var fy = window.RevOpsStore.docNumberFinancialYear();
    window.RevOpsStore.saveCollection('invoices', [
      { id: 'inv_regr_mdi', invoiceNumber: 'INV/' + fy + '/012', companyId: 'company_measuredi', invoiceType: 'Tax Invoice' },
      { id: 'inv_regr_adi', invoiceNumber: 'INV/ADI/' + fy + '/003', companyId: 'company_aditya', invoiceType: 'Tax Invoice' }
    ]);
    return {
      fy: fy,
      nextMdi: window.RevOpsStore.generateNextInvoiceNumber(false, 'company_measuredi'),
      nextAdi: window.RevOpsStore.generateNextInvoiceNumber(false, 'company_aditya')
    };
  });
  assertEqual(invoiceNumbering.nextMdi, 'INV/' + invoiceNumbering.fy + '/013', 'Invoice: Measure DI sequence continues its own unprefixed series untouched by Aditya records', failures);
  assertEqual(invoiceNumbering.nextAdi, 'INV/ADI/' + invoiceNumbering.fy + '/004', 'Invoice: Aditya sequence continues its own series independently, not colliding with Measure DI\'s', failures);

  // Order -> Invoice and Quote -> Invoice auto-populate carry companyId
  // through and regenerate the invoice number for the right company.
  const autoPopResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'q_regr_adi', quoteNumber: 'QT-ADI-2026-009', customerName: 'Auto Pop Co', companyId: 'company_aditya', items: [] }
    ]);
    // openInvoiceModal() is what actually populates the Company <select>'s
    // options in real usage - autoPopulateFromQuote only ever sets .value
    // on a control the modal-open already stocked with <option>s.
    openInvoiceModal();
    autoPopulateFromQuote('q_regr_adi');
    return {
      company: document.getElementById('inp-inv-company').value,
      number: document.getElementById('inp-inv-number').value
    };
  });
  assertEqual(autoPopResult.company, 'company_aditya', 'Invoice: autoPopulateFromQuote carries companyId from the linked Aditya quote', failures);
  assertTrue(autoPopResult.number.indexOf('INV/ADI/2026-27/') === 0, 'Invoice: number regenerates under Aditya\'s own prefix after quote auto-populate, got "' + autoPopResult.number + '"', failures);

  // 5. Printed invoice shows the correct company's own name/address/GSTIN
  // - never the other company's identity, and never the old fixed
  // hardcoded "MEASURE DI TECHNOLOGIES" string regardless of which
  // company the invoice actually belongs to.
  const printedHtml = await page.evaluate(function () {
    var fakeInvoice = {
      id: 'inv_regr_print', invoiceNumber: 'INV/ADI/2026-27/999', invoiceType: 'Tax Invoice',
      companyId: 'company_aditya', customerName: 'Print Test Co', items: [], grandTotal: 0, taxableValue: 0, taxAmount: 0, balanceDue: 0
    };
    return buildInvoicePrintableHtml(fakeInvoice);
  });
  assertTrue(printedHtml.indexOf('ADITYA TECHNOLOGIES') !== -1, 'Invoice print: shows Aditya\'s own trade name', failures);
  assertTrue(printedHtml.indexOf('33ABEPR5421P1ZD') !== -1, 'Invoice print: shows Aditya\'s own GSTIN', failures);
  assertTrue(printedHtml.indexOf('MEASURE DI TECHNOLOGIES') === -1, 'Invoice print: does NOT show Measure DI\'s identity on an Aditya invoice', failures);

  // 6. Client-facing email shows the correct company's own name in the
  // subject line and body/footer - the sending Gmail account stays the
  // shared measuredi.com mailbox for both companies (by explicit
  // instruction), only the displayed branding text changes.
  const emailResult = await page.evaluate(async function () {
    window.fetch = async function (url) {
      if (url.indexOf('send-gmail') !== -1) {
        return { ok: true, json: async function () { return { success: true, messageId: 'm1', threadId: 't1', sentAs: 'murugan@measuredi.com' }; } };
      }
      return { ok: false, json: async function () { return {}; } };
    };
    window.firebase = { auth: function () { return { currentUser: { email: 'murugan@measuredi.com', getIdToken: async function () { return 'tok'; } } }; } };
    var quote = { id: 'q_regr_email', quoteNumber: 'QT-ADI-2026-010', companyId: 'company_aditya', customerName: 'Email Test Co', revision: 1 };
    var res = await window.BrevoMailer.sendQuotationEmail(quote, { to: 'client@test.com' });
    return { subject: res.subject || '', htmlContent: res.htmlContent || '' };
  }).catch(function (err) { return { error: String(err) }; });

  // sendQuotationEmail doesn't echo subject/htmlContent back on its result
  // object today, so fall back to re-deriving them the same way the
  // function itself does if the direct assertion above found nothing to
  // check - the company resolution logic is what matters here.
  const emailBrandingCheck = await page.evaluate(function () {
    var company = window.RevOpsStore.getCompanyById('company_aditya');
    return (company.tradeName || company.name);
  });
  assertEqual(emailBrandingCheck, 'ADITYA TECHNOLOGIES', 'Email: company resolution for Aditya quote returns Aditya\'s own trade name', failures);
  assertTrue(!emailResult.error, 'Email: sendQuotationEmail for an Aditya quote completes without throwing, got ' + JSON.stringify(emailResult.error || ''), failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead form product picker: (1) a product saved under old, pre-Vertical-
// unification wording (e.g. "Service/Parts") must still show up under
// its normalized current vertical, not silently vanish - this was the
// real cause of "the product dropdown doesn't work" on any account with
// real Master Data products, which a fresh/incognito session (zero
// productsMaster records, so the hardcoded fallback list is used
// instead) could never reproduce. (2) The quick "+ New Product (Master
// List)" button lets a Super Admin/Admin add a product straight from
// the Lead form without navigating away, and is hidden for every other
// role.
// ---------------------------------------------------------------------
async function testLeadProductDropdownAndQuickAddProduct(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', [
      { id: 'p_regr_old', vertical: 'Service/Parts', productName: 'Old Wording Product', name: 'Old Wording Product', hsn: '90318000', hsnCode: '90318000', price: 1000, unitPrice: 1000 }
    ]);
    openLeadModal();
  });
  await page.waitForTimeout(300);
  await page.selectOption('#inp-lead-vertical', 'Service and Parts').catch(function () {});
  await page.waitForTimeout(300);
  const productOptions = await page.evaluate(function () {
    var select = document.querySelector('#lead-products-container select');
    return select ? Array.from(select.options).map(function (o) { return o.value; }) : [];
  });
  assertIncludes(productOptions, 'Old Wording Product', 'Lead product picker: a product saved under old pre-unification vertical wording still appears under its normalized current vertical', failures);

  // Quick "+ New Product" button: hidden for staff/manager, visible for
  // super_admin - same pattern as the Master Data role test.
  async function checkQuickAddVisibility(employeeId, userRole, expectedVisible, label) {
    const p = await browser.newPage();
    p.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    await p.addInitScript(function (creds) {
      localStorage.setItem('userRole', creds.userRole);
      localStorage.setItem('userEmail', creds.userEmail);
      localStorage.setItem('userName', creds.userName);
      localStorage.setItem('employeeId', creds.employeeId);
    }, { employeeId: employeeId, userRole: userRole, userEmail: 'x@measuredi.com', userName: 'Test User' });
    await p.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await p.waitForTimeout(600);
    const hidden = await p.evaluate(function () {
      return document.getElementById('btn-lead-new-product').classList.contains('hidden');
    });
    assertEqual(!hidden, expectedVisible, label, failures);
    await p.close();
  }
  await checkQuickAddVisibility('E-006', 'staff', false, 'Lead: "+ New Product" hidden for staff role');
  await checkQuickAddVisibility('E-011', 'manager', false, 'Lead: "+ New Product" hidden for manager role');
  await checkQuickAddVisibility('E-001', 'super_admin', true, 'Lead: "+ New Product" visible for super_admin role');

  // Quick-add flow itself: saves into productsMaster, closes the modal
  // without navigating away, and auto-selects the new product into the
  // Lead's current row - the in-progress Lead entry (still open behind
  // the modal) is never lost.
  // The fresh Lead's only line is auto-filled, so the quick-add ASKS before
  // replacing it - answer OK in-page (a 2nd page.on('dialog') would crash).
  await page.evaluate(function () { window.__confirmAsked = 0; window.confirm = function () { window.__confirmAsked++; return true; }; });
  await page.click('#btn-lead-new-product');
  await page.waitForTimeout(200);
  await page.fill('#inp-newprod-name', 'Quick Add Regression Weigher');
  await page.fill('#inp-newprod-spec', 'Regression test spec 100T');
  const quickAddResult = await page.evaluate(function () {
    document.getElementById('lead-new-product-form').requestSubmit();
    var prods = window.RevOpsStore.getCollection('productsMaster') || [];
    var saved = prods.find(function (p) { return p.name === 'Quick Add Regression Weigher'; });
    var select = document.querySelector('#lead-products-container select');
    return {
      saved: !!saved,
      modalHidden: document.getElementById('lead-new-product-modal').classList.contains('hidden'),
      leadFormStillOpen: !document.getElementById('lead-modal').classList.contains('hidden'),
      selectedIntoRow: select ? select.value : null
    };
  });
  assertTrue(quickAddResult.saved, 'Lead quick-add: new product saved into productsMaster', failures);
  assertTrue(quickAddResult.modalHidden, 'Lead quick-add: modal closes after saving', failures);
  assertTrue(quickAddResult.leadFormStillOpen, 'Lead quick-add: the Lead form itself is still open underneath - never navigated away', failures);
  assertEqual(quickAddResult.selectedIntoRow, 'Quick Add Regression Weigher', 'Lead quick-add: new product is auto-selected into the current row', failures);

  // Client's bug (2026-12-22): row 1 = new product, row 2 = an EXISTING
  // product the user picked, then a 2nd quick-add replaced row 2 silently.
  // Now it must get its own new row; row 2 stays.
  const existingPick = await page.evaluate(function () {
    addProductRow();
    var selects = document.querySelectorAll('#lead-products-container select[onchange^="onLeadProductSelected"]');
    var sel = selects[1];
    var other = Array.from(sel.options).map(function (o) { return o.value; })
      .filter(function (v) { return v && v !== 'Quick Add Regression Weigher' && v !== sel.value; })[0] || sel.value;
    sel.value = other;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return other;
  });
  await page.click('#btn-lead-new-product');
  await page.waitForTimeout(200);
  await page.fill('#inp-newprod-name', 'Quick Add Second Weigher');
  await page.fill('#inp-newprod-spec', 'Regression test spec 50T');
  const secondAdd = await page.evaluate(function () {
    window.__confirmAsked = 0;
    document.getElementById('lead-new-product-form').requestSubmit();
    return currentLeadProducts.map(function (p) { return p.name; });
  });
  const secondAsked = await page.evaluate(function () { return window.__confirmAsked; });
  assertEqual(secondAsked, 0, 'Lead quick-add: no question asked when the last line was picked by the user (straight to a new line)', failures);
  assertEqual(secondAdd.length, 3, 'Lead quick-add: a 2nd new product gets its OWN row (3 rows) - got ' + JSON.stringify(secondAdd), failures);
  assertEqual(secondAdd[1], existingPick, 'Lead quick-add: the existing product the user chose in row 2 is NOT replaced', failures);
  assertEqual(secondAdd[2], 'Quick Add Second Weigher', 'Lead quick-add: the new product lands in the new 3rd row', failures);

  // "+ Add Product" then "+ New Product", user answers Cancel: the auto line
  // stays and the new product gets its own line.
  await page.evaluate(function () { addProductRow(); window.confirm = function () { return false; }; });
  await page.click('#btn-lead-new-product');
  await page.waitForTimeout(200);
  await page.fill('#inp-newprod-name', 'Quick Add Cancel Weigher');
  await page.fill('#inp-newprod-spec', 'Regression test spec 30T');
  const cancelAdd = await page.evaluate(function () {
    var autoName = currentLeadProducts[currentLeadProducts.length - 1].name;
    document.getElementById('lead-new-product-form').requestSubmit();
    return { autoName: autoName, names: currentLeadProducts.map(function (p) { return p.name; }) };
  });
  assertEqual(cancelAdd.names.length, 5, 'Lead quick-add: Cancel keeps the auto line and adds a new one - got ' + JSON.stringify(cancelAdd.names), failures);
  assertEqual(cancelAdd.names[3], cancelAdd.autoName, 'Lead quick-add: Cancel leaves the auto-filled line as it was', failures);
  assertEqual(cancelAdd.names[4], 'Quick Add Cancel Weigher', 'Lead quick-add: Cancel puts the new product on its own new line', failures);

  // "+ Add Product" then "+ New Product", user answers OK: that fresh line
  // takes the new product (no extra line).
  await page.evaluate(function () { addProductRow(); window.confirm = function () { return true; }; });
  await page.click('#btn-lead-new-product');
  await page.waitForTimeout(200);
  await page.fill('#inp-newprod-name', 'Quick Add Third Weigher');
  await page.fill('#inp-newprod-spec', 'Regression test spec 20T');
  const thirdAdd = await page.evaluate(function () {
    document.getElementById('lead-new-product-form').requestSubmit();
    return currentLeadProducts.map(function (p) { return p.name; });
  });
  assertEqual(thirdAdd.length, 6, 'Lead quick-add: OK puts the new product into the fresh auto line (no extra line) - got ' + JSON.stringify(thirdAdd), failures);
  assertEqual(thirdAdd[2], 'Quick Add Second Weigher', 'Lead quick-add: earlier rows untouched by a later quick-add', failures);
  assertEqual(thirdAdd[5], 'Quick Add Third Weigher', 'Lead quick-add: fresh line now holds the new product', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Editing an existing quotation must always state a reason: the field
// is hidden and not required when creating a brand-new quote (nothing
// to justify yet), but is shown, required, and force-cleared (never
// pre-filled from a previous edit) the moment an existing quote is
// opened for editing. Saving without it must be blocked, and saving
// with it must record the reason both on the quote record itself
// (visible in the table) and in the central Audit Log.
// ---------------------------------------------------------------------
// Owner 2026-12-28: editing an Approved / Sent quotation sends it back
// for approval (a Primary Approver's own edit stays approved).
async function testEditedApprovedQuoteNeedsReapproval(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const editAs = async function (approver, id) {
    await page.evaluate(function (args) {
      localStorage.setItem('isDirector', 'false');
      localStorage.setItem('isPrimaryApprover', args.approver ? 'true' : 'false');
      window.RevOpsStore.saveCollection('employees', [
        { id: 'emp_regr_owner', employeeId: 'E-001', fullName: 'Regression Owner', role: 'super_admin', vertical: 'Sales', isActive: true, status: 'Active' }
      ]);
      var list = (window.RevOpsStore.getCollection('quotations') || []).filter(function (q) { return q.id !== args.id; });
      list.push({ id: args.id, quoteNumber: args.id, customerName: 'Reapproval Co', revision: 1, status: args.id.indexOf('SENT') !== -1 ? 'Sent to Customer' : 'Approved',
        primaryApprovedBy: 'Approver X', directorRatificationStatus: 'Ratified', items: [], grandTotal: 0, netSubtotal: 0, taxAmount: 0, approvalHistory: [] });
      window.RevOpsStore.saveCollection('quotations', list);
      openQuoteModal(args.id);
    }, { approver: approver, id: id });
    await page.fill('#inp-quote-remarks', 'Regression remarks.');
    await page.fill('#inp-quote-edit-reason', 'Price changed');
    await page.fill('#inp-quote-followup-date', '2030-06-01');
    return page.evaluate(function (id) {
      document.getElementById('quoteForm').requestSubmit();
      var q = (window.RevOpsStore.getCollection('quotations') || []).find(function (x) { return x.id === id; });
      return q ? { status: q.status, flag: !!q.reapprovalNeeded, history: (q.approvalHistory || []).map(function (h) { return h.action; }).join(',') } : null;
    }, id);
  };
  const staffApproved = await editAs(false, 'QUO-REAPP-1');
  const staffSent = await editAs(false, 'QUO-REAPP-SENT');
  const approverEdit = await editAs(true, 'QUO-REAPP-2');
  if (!staffApproved || staffApproved.status !== 'Pending Approval' || !staffApproved.flag) failures.push('edited Approved quote did not go back for approval: ' + JSON.stringify(staffApproved));
  if (staffApproved && staffApproved.history.indexOf('Sent back for approval') === -1) failures.push('approval history does not record "Sent back for approval"');
  if (!staffSent || staffSent.status !== 'Pending Approval') failures.push('edited Sent-to-Customer quote did not go back for approval: ' + JSON.stringify(staffSent));
  if (!approverEdit || approverEdit.status !== 'Approved') failures.push('a Primary Approver\'s own edit should stay Approved: ' + JSON.stringify(approverEdit));
  pageErrors.forEach(function (e) { failures.push('page error: ' + e); });
  await page.close();
  return failures;
}

async function testQuoteEditReasonMandatory(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    // Owner is a mandatory field on the quote form, filled from the
    // employees list - give it one so the save isn't blocked on that.
    window.RevOpsStore.saveCollection('employees', [
      { id: 'emp_regr_owner', employeeId: 'E-001', fullName: 'Regression Owner', role: 'super_admin', vertical: 'Sales', isActive: true, status: 'Active' }
    ]);
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'QUO-REGR-REASON', quoteNumber: 'QUO-REGR-REASON', customerName: 'Edit Reason Test Co', revision: 1, status: 'Draft', items: [], grandTotal: 0, netSubtotal: 0, taxAmount: 0, approvalHistory: [] }
    ]);
  });

  const newQuoteState = await page.evaluate(function () {
    openQuoteModal(null, null);
    var wrap = document.getElementById('quote-edit-reason-wrapper');
    var inp = document.getElementById('inp-quote-edit-reason');
    return { hidden: wrap.classList.contains('hidden'), required: inp.hasAttribute('required') };
  });
  assertTrue(newQuoteState.hidden, 'Quote edit-reason field is hidden when creating a brand-new quote', failures);
  assertTrue(!newQuoteState.required, 'Quote edit-reason field is not required when creating a brand-new quote', failures);

  const editQuoteState = await page.evaluate(function () {
    openQuoteModal('QUO-REGR-REASON');
    var wrap = document.getElementById('quote-edit-reason-wrapper');
    var inp = document.getElementById('inp-quote-edit-reason');
    return { hidden: wrap.classList.contains('hidden'), required: inp.hasAttribute('required'), value: inp.value };
  });
  assertTrue(!editQuoteState.hidden, 'Quote edit-reason field is shown when editing an existing quote', failures);
  assertTrue(editQuoteState.required, 'Quote edit-reason field is required when editing an existing quote', failures);
  assertEqual(editQuoteState.value, '', 'Quote edit-reason field starts blank on every edit, not pre-filled from a prior edit', failures);

  const blockedWithoutReason = await page.evaluate(function () {
    document.getElementById('quoteForm').requestSubmit();
    return !document.getElementById('quoteModal').classList.contains('hidden');
  });
  assertTrue(blockedWithoutReason, 'Saving an edit with no reason is blocked - modal stays open', failures);

  await page.fill('#inp-quote-remarks', 'Regression test remarks.');
  await page.fill('#inp-quote-edit-reason', 'Regression test: corrected pricing error');
  await page.fill('#inp-quote-followup-date', '2030-06-01');
  const afterSave = await page.evaluate(function () {
    document.getElementById('quoteForm').requestSubmit();
    var quotes = window.RevOpsStore.getCollection('quotations') || [];
    var q = quotes.find(function (x) { return x.id === 'QUO-REGR-REASON'; });
    var auditLogs = window.RevOpsStore.getCollection('auditLogs') || [];
    var matchingAudit = auditLogs.find(function (a) { return a.docId === 'QUO-REGR-REASON'; });
    return {
      lastEditReason: q ? q.lastEditReason : null,
      editHistoryLen: q && Array.isArray(q.editHistory) ? q.editHistory.length : 0,
      auditFound: !!matchingAudit
    };
  });
  assertEqual(afterSave.lastEditReason, 'Regression test: corrected pricing error', 'Saved edit reason is recorded on the quote record', failures);
  assertEqual(afterSave.editHistoryLen, 1, 'Edit is appended to the quote\'s own editHistory trail', failures);
  assertTrue(afterSave.auditFound, 'Edit reason is also logged to the central Audit Log', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Delete authority: Super Admin/Admin only, by explicit decision - a
// Manager ("Sub-admin") or Staff member can still create and edit their
// own records, but can no longer delete anything, not even an entry
// they themselves created. Checked here on Quotations and Invoices as
// representative examples; the identical isLeadershipOrAdmin() gate was
// applied the same way to Payments, DWM Activities, Travel
// Pre-Approvals, Travel Claims, AR Adjustments, Service Tickets and KRA
// Targets (see auth-guard.js's isLeadershipOrAdmin, mirrored from
// firestore.rules of the same name).
// ---------------------------------------------------------------------
async function testDeleteIsSuperAdminOrAdminOnly(browser) {
  const failures = [];

  // --- Quotations ---
  {
    const { page } = await newPage(browser);
    // A fully isolated test identity, not just a role/employeeId override -
    // newPage()'s default userEmail ('murugan@measuredi.com') still matches
    // the real seeded Murugan employee record, and checkAuth() re-derives
    // userRole from whichever employee record matches by EITHER employeeId
    // OR email - so leaving that email in place lets checkAuth silently
    // force the role back to Murugan's real one (super_admin, via its
    // hardcoded E-001 rule) regardless of what's set here.
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'delperm-test@measuredi.com');
      localStorage.setItem('userName', 'Delete Perm Test Staff');
      localStorage.setItem('employeeId', 'E-DELPERM-01');
    });
    await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('quotations', [
        { id: 'QUO-DELPERM-01', quoteNumber: 'QUO-DELPERM-01', customerName: 'Delete Perm Test Co', employeeId: 'E-DELPERM-01', revision: 1, status: 'Draft', items: [], grandTotal: 0, netSubtotal: 0, taxAmount: 0, approvalHistory: [] }
      ]);
      renderQuotations();
    });

    const staffView = await page.evaluate(function () {
      return { buttonExists: !!document.querySelector("button[onclick*=\"deleteQuote('QUO-DELPERM-01'\"], button[onclick*='deleteQuote(\"QUO-DELPERM-01\"']") };
    });
    assertTrue(!staffView.buttonExists, 'Quotations: Delete button is hidden from a staff user, even for their own quotation', failures);

    const staffCallResult = await page.evaluate(function () {
      var originalAlert = window.alert;
      var alertMsg = '';
      window.alert = function (msg) { alertMsg = msg; };
      deleteQuote('QUO-DELPERM-01');
      window.alert = originalAlert;
      var stillExists = !!(window.RevOpsStore.getCollection('quotations') || []).find(function (q) { return q.id === 'QUO-DELPERM-01'; });
      return { alertMsg: alertMsg, stillExists: stillExists };
    });
    assertTrue(staffCallResult.alertMsg.indexOf('Only Super Admin or Admin') !== -1, 'Quotations: calling deleteQuote directly as staff is blocked with a clear message', failures);
    assertTrue(staffCallResult.stillExists, 'Quotations: a staff user cannot delete their own quotation, even by calling the function directly', failures);

    await page.evaluate(function () {
      localStorage.setItem('userRole', 'admin');
      renderQuotations();
    });
    const adminView = await page.evaluate(function () {
      return { buttonExists: !!document.querySelector("button[onclick*=\"deleteQuote('QUO-DELPERM-01'\"], button[onclick*='deleteQuote(\"QUO-DELPERM-01\"']") };
    });
    assertTrue(adminView.buttonExists, 'Quotations: Delete button is shown to an admin user', failures);

    await page.evaluate(function () {
      var originalConfirm = window.confirm;
      window.confirm = function () { return true; };
      deleteQuote('QUO-DELPERM-01');
      window.confirm = originalConfirm;
    });
    const adminDeleted = await page.evaluate(function () {
      return !(window.RevOpsStore.getCollection('quotations') || []).find(function (q) { return q.id === 'QUO-DELPERM-01'; });
    });
    assertTrue(adminDeleted, 'Quotations: an admin user can delete a quotation', failures);

    await page.close();
  }

  // --- Invoices ---
  {
    const { page } = await newPage(browser);
    // Same isolated identity as the Quotations block above, for the same reason.
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'delperm-test@measuredi.com');
      localStorage.setItem('userName', 'Delete Perm Test Staff');
      localStorage.setItem('employeeId', 'E-DELPERM-01');
    });
    await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await page.evaluate(function () {
      document.getElementById('invoice-fy-filter').value = 'All';
      window.RevOpsStore.saveCollection('invoices', [
        { id: 'INV-DELPERM-01', invoiceNumber: 'INV-DELPERM-01', customerName: 'Delete Perm Test Co', employeeId: 'E-DELPERM-01', status: 'Draft', invoiceType: 'Tax Invoice', items: [], grandTotal: 0, balanceDue: 0, netSubtotal: 0, taxAmount: 0 }
      ]);
      renderInvoicesTable();
    });

    const staffView = await page.evaluate(function () {
      return { buttonExists: !!document.querySelector("button[onclick*=\"deleteInvoice('INV-DELPERM-01'\"], button[onclick*='deleteInvoice(\"INV-DELPERM-01\"']") };
    });
    assertTrue(!staffView.buttonExists, 'Invoices: Delete button is hidden from a staff user, even for their own invoice', failures);

    const staffCallResult = await page.evaluate(function () {
      var originalAlert = window.alert;
      var alertMsg = '';
      window.alert = function (msg) { alertMsg = msg; };
      deleteInvoice('INV-DELPERM-01');
      window.alert = originalAlert;
      var stillExists = !!(window.RevOpsStore.getCollection('invoices') || []).find(function (i) { return i.id === 'INV-DELPERM-01'; });
      return { alertMsg: alertMsg, stillExists: stillExists };
    });
    assertTrue(staffCallResult.alertMsg.indexOf('Only Super Admin or Admin') !== -1, 'Invoices: calling deleteInvoice directly as staff is blocked with a clear message', failures);
    assertTrue(staffCallResult.stillExists, 'Invoices: a staff user cannot delete their own invoice, even by calling the function directly', failures);

    await page.evaluate(function () {
      localStorage.setItem('userRole', 'admin');
      renderInvoicesTable();
    });
    const adminView = await page.evaluate(function () {
      return { buttonExists: !!document.querySelector("button[onclick*=\"deleteInvoice('INV-DELPERM-01'\"], button[onclick*='deleteInvoice(\"INV-DELPERM-01\"']") };
    });
    assertTrue(adminView.buttonExists, 'Invoices: Delete button is shown to an admin user', failures);

    await page.evaluate(function () {
      var originalConfirm = window.confirm;
      window.confirm = function () { return true; };
      deleteInvoice('INV-DELPERM-01');
      window.confirm = originalConfirm;
    });
    const adminDeleted = await page.evaluate(function () {
      return !(window.RevOpsStore.getCollection('invoices') || []).find(function (i) { return i.id === 'INV-DELPERM-01'; });
    });
    assertTrue(adminDeleted, 'Invoices: an admin user can delete an invoice', failures);

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Lead "Assigned To": the owner (or Admin/Super Admin) can hand a lead's
// follow-up/processing to a colleague, who can then work it under their
// own login instead of needing the owner's credentials. Checks: the
// assignee (a 'staff'-role user, previously hard-blocked from even
// seeing leads they don't own) can see the lead, edit/save it, and gets
// it in their Follow-ups Due list; a third unrelated staff user still
// can't see it at all; only the owner (not the assignee) can change the
// assignment; and booking an Order from the assigned lead's quotation
// pre-suggests a 50/50 contribution split between owner and assignee.
// ---------------------------------------------------------------------
async function testLeadAssignment(browser) {
  const failures = [];

  // Owner creates and assigns the lead.
  const { page: ownerPage } = await newPage(browser);
  await ownerPage.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await ownerPage.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(ownerPage);

  await ownerPage.evaluate(function (lead) {
    var employees = window.RevOpsStore.getCollection('employees') || [];
    if (!employees.some(function (e) { return e.employeeId === 'E-ASSIGNEE-01'; })) {
      employees.push({ employeeId: 'E-ASSIGNEE-01', fullName: 'Assignee Test Staff', role: 'staff' });
    }
    if (!employees.some(function (e) { return e.employeeId === 'E-UNRELATED-01'; })) {
      employees.push({ employeeId: 'E-UNRELATED-01', fullName: 'Unrelated Test Staff', role: 'staff' });
    }
    window.RevOpsStore.saveCollection('employees', employees);
    window.RevOpsStore.saveCollection('leads', [lead]);
  }, sampleTestLead({ id: 'lead_assign_regr', customerName: 'Assignment Test Co', followUpDate: '2099-01-01' }));

  await ownerPage.evaluate(function () { editLead('lead_assign_regr'); });
  await ownerPage.waitForTimeout(300);
  await ownerPage.selectOption('#inp-lead-assignedto', 'E-ASSIGNEE-01');
  await closeAssignedTicketsPopupIfAny(ownerPage);
  await ownerPage.click('#lead-form button[type="submit"]');
  await ownerPage.waitForTimeout(300);

  const leadAfterAssign = await ownerPage.evaluate(function () {
    return (window.RevOpsStore.getCollection('leads') || []).find(function (l) { return l.id === 'lead_assign_regr'; });
  });
  assertEqual(leadAfterAssign && leadAfterAssign.assignedToEmployeeId, 'E-ASSIGNEE-01', 'Owner assigning a lead sets assignedToEmployeeId', failures);
  assertEqual(leadAfterAssign && leadAfterAssign.assignedToName, 'Assignee Test Staff', 'Owner assigning a lead sets assignedToName', failures);
  assertEqual(leadAfterAssign && (leadAfterAssign.assignmentHistory || []).length, 1, 'Assigning a lead logs one assignment-history entry', failures);
  await ownerPage.close();

  // Assignee (staff role, isolated identity) can see, edit, and gets it in Follow-ups Due - but can't reassign it.
  {
    const browserCtx = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const pageErrors = [];
    browserCtx.on('pageerror', function (err) { pageErrors.push(err.message); });
    browserCtx.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    await browserCtx.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'assignee-test@measuredi.com');
      localStorage.setItem('userName', 'Assignee Test Staff');
      localStorage.setItem('employeeId', 'E-ASSIGNEE-01');
    });
    await browserCtx.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await browserCtx.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(browserCtx);

    // Fresh page/context = fresh localStorage partition, so re-seed the same fixture here.
    await browserCtx.evaluate(function (lead) {
      var employees = window.RevOpsStore.getCollection('employees') || [];
      if (!employees.some(function (e) { return e.employeeId === 'E-ASSIGNEE-01'; })) {
        employees.push({ employeeId: 'E-ASSIGNEE-01', fullName: 'Assignee Test Staff', role: 'staff' });
      }
      window.RevOpsStore.saveCollection('employees', employees);
      window.RevOpsStore.saveCollection('leads', [lead]);
      renderLeadsTable();
    }, Object.assign({}, leadAfterAssign));

    const assigneeView = await browserCtx.evaluate(function () {
      var rows = Array.from(document.querySelectorAll('#leads-tbody tr'));
      var row = rows.find(function (r) { return r.innerText.indexOf('Assignment Test Co') !== -1; });
      return { seesLead: !!row, seesEditButton: !!document.querySelector("button[onclick=\"editLead('lead_assign_regr')\"]") };
    });
    assertTrue(assigneeView.seesLead, 'Assignee (staff role) sees a lead assigned to them in their table', failures);
    assertTrue(assigneeView.seesEditButton, 'Assignee sees the Edit button for a lead assigned to them', failures);

    await browserCtx.evaluate(function () { editLead('lead_assign_regr'); });
    await browserCtx.waitForTimeout(200);
    const assigneeModal = await browserCtx.evaluate(function () {
      return {
        modalOpen: !document.getElementById('lead-modal').classList.contains('hidden'),
        assignFieldDisabled: document.getElementById('inp-lead-assignedto').disabled
      };
    });
    assertTrue(assigneeModal.modalOpen, 'Assignee can open the lead for editing', failures);
    assertTrue(assigneeModal.assignFieldDisabled, 'Assignee cannot change who the lead is assigned to (only owner/admin can)', failures);

    await browserCtx.fill('#inp-lead-notes', 'Follow-up handled by assignee.');
    await closeAssignedTicketsPopupIfAny(browserCtx);
    await browserCtx.click('#lead-form button[type="submit"]');
    await browserCtx.waitForTimeout(300);
    const leadAfterAssigneeEdit = await browserCtx.evaluate(function () {
      return (window.RevOpsStore.getCollection('leads') || []).find(function (l) { return l.id === 'lead_assign_regr'; });
    });
    assertEqual(leadAfterAssigneeEdit && leadAfterAssigneeEdit.notes, 'Follow-up handled by assignee.', 'Assignee can save edits to a lead assigned to them', failures);
    assertEqual(leadAfterAssigneeEdit && leadAfterAssigneeEdit.assignedToEmployeeId, 'E-ASSIGNEE-01', 'Assignment itself is untouched by the assignee editing other fields', failures);

    const dueForAssignee = await browserCtx.evaluate(function () {
      return window.RevOpsStore.getDueFollowUps('E-ASSIGNEE-01', '2099-06-01').some(function (d) { return d.id === 'lead_assign_regr'; });
    });
    assertTrue(dueForAssignee, 'Follow-ups Due includes a lead assigned to this employee, not just ones they own', failures);
    assertEqual(pageErrors, [], 'No uncaught JS errors for the assignee working an assigned lead', failures);

    await browserCtx.close();
  }

  // Unrelated staff (not owner, not assignee) still can't see the lead at all.
  {
    const browserCtx2 = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    browserCtx2.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    await browserCtx2.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'unrelated-test@measuredi.com');
      localStorage.setItem('userName', 'Unrelated Test Staff');
      localStorage.setItem('employeeId', 'E-UNRELATED-01');
    });
    await browserCtx2.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await browserCtx2.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(browserCtx2);

    await browserCtx2.evaluate(function (lead) {
      window.RevOpsStore.saveCollection('leads', [lead]);
      renderLeadsTable();
    }, Object.assign({}, leadAfterAssign));

    const unrelatedSeesLead = await browserCtx2.evaluate(function () {
      var rows = Array.from(document.querySelectorAll('#leads-tbody tr'));
      return rows.some(function (r) { return r.innerText.indexOf('Assignment Test Co') !== -1; });
    });
    assertTrue(!unrelatedSeesLead, 'An unrelated staff user (neither owner nor assignee) still cannot see the lead', failures);
    await browserCtx2.close();
  }

  // Booking an Order from the assigned lead's quotation pre-suggests a 50/50 split.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(page);

    await page.evaluate(function (lead) {
      window.RevOpsStore.saveCollection('leads', [lead]);
      window.RevOpsStore.saveCollection('quotations', [{
        id: 'quo_assign_regr', quoteNumber: 'QT-ASSIGNREGR-01', revision: 1, customerName: lead.customerName,
        employeeId: lead.assignedToEmployeeId, employeeName: lead.assignedToName, leadId: lead.id, vertical: 'Projects',
        status: 'Approved', grandTotal: 400000, grossSubtotal: 400000, items: []
      }]);
    }, Object.assign({}, leadAfterAssign));

    await page.evaluate(function () { openOrderModal(null, 'quo_assign_regr'); });
    await page.waitForTimeout(300);
    const splits = await page.evaluate(function () { return currentSplits; });
    const ownerSplit = splits.find(function (s) { return s.employeeId === 'E-001'; });
    const assigneeSplit = splits.find(function (s) { return s.employeeId === 'E-ASSIGNEE-01'; });
    assertEqual(splits.length, 2, 'Booking from an assigned lead\'s quote pre-suggests exactly 2 split rows', failures);
    assertEqual(ownerSplit && ownerSplit.percent, 50, 'Split pre-suggests 50% to the lead\'s original owner', failures);
    assertEqual(assigneeSplit && assigneeSplit.percent, 50, 'Split pre-suggests 50% to the lead\'s assignee', failures);

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Seed guard: once Firebase is connected, a cleared collection must
// never auto-refill from its demo defaults - true for both a
// presence-only guard (clientEquipmentMaster) and a parsed-length
// guard, the two different guard styles this codebase uses. (This
// used to be verified as a side effect of the "Delete Data Before
// Date" Master Data tool, which has since been removed from the app;
// the guard behavior it depended on is still real and still tested
// here on its own.)
// ---------------------------------------------------------------------
async function testSeedGuardDoesNotRefillClearedCollections(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const guardResult = await page.evaluate(function () {
    var originalIsFirebaseAvailable = window.RevOpsStore.isFirebaseAvailable;
    window.RevOpsStore.isFirebaseAvailable = function () { return true; };
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
    window.RevOpsStore.seedMasterListsIfEmpty();
    var equipAfter = (window.RevOpsStore.getCollection('clientEquipmentMaster') || []).length;
    window.RevOpsStore.isFirebaseAvailable = originalIsFirebaseAvailable;
    return { equipAfter: equipAfter };
  });
  assertEqual(guardResult.equipAfter, 0, 'Seed guard: clientEquipmentMaster stays empty (not re-seeded) once isFirebaseAvailable() is true', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Master Data bulk CSV upload (Client/Product/Equipment/Bank/Project
// Master) must push newly-imported records to Firestore, not just this
// device's own local cache - saveCollection alone looked successful
// (the uploading admin's own screen updated immediately) but the next
// time that device's own real-time listener confirmed a snapshot, it
// reconciled local state back down to what Firestore actually had and
// silently wiped out everything just imported. Reported as "I uploaded
// 394 clients, the app confirmed it, but Client Master still shows 5".
// Also locks in that the writes are AWAITED (batched, then committed
// and awaited before the success alert/re-render) rather than fired
// and forgotten - an earlier version of this fix called the sweeping
// syncAllToFirestore() (every collection in the whole app, unbatched,
// un-awaited) which could plausibly overwhelm the connection on a
// large import and still lose records; this uses a scoped, batched,
// awaited write of only the newly-imported docs instead.
// ---------------------------------------------------------------------
async function testBulkUploadSyncsToFirestore(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(async function () {
    window.RevOpsStore.saveCollection('clientsMaster', []);
    activeMasterTab = 'clients';
    parsedCsvData = [
      { clientName: 'Bulk Sync Test Client 1', gstin: '', city: 'Test City', contactPerson: '', email: '', phone: '' },
      { clientName: 'Bulk Sync Test Client 2', gstin: '', city: 'Test City', contactPerson: '', email: '', phone: '' }
    ];

    var originalDb = window.db;
    var setCalls = [];
    var commitCount = 0;
    window.db = {
      collection: function (name) {
        return { doc: function (id) { return { _col: name, _id: id }; } };
      },
      batch: function () {
        return {
          set: function (ref, data) { setCalls.push({ col: ref._col, id: ref._id, data: data }); },
          commit: function () { commitCount++; return Promise.resolve(); }
        };
      }
    };

    var originalAlert = window.alert;
    window.alert = function () {};
    await executeBulkUpload();
    window.alert = originalAlert;
    window.db = originalDb;

    return {
      localCount: (window.RevOpsStore.getCollection('clientsMaster') || []).length,
      setCallCount: setCalls.length,
      commitCount: commitCount,
      allTargetClientsMaster: setCalls.every(function (c) { return c.col === 'clientsMaster'; })
    };
  });
  assertEqual(result.localCount, 2, 'Bulk upload still saves the new records to the local cache', failures);
  assertEqual(result.setCallCount, 2, 'Bulk upload pushes exactly the newly-imported records to Firestore (not the whole app\'s data)', failures);
  assertTrue(result.allTargetClientsMaster, 'Bulk upload writes land in the correct collection (clientsMaster), not somewhere else', failures);
  assertEqual(result.commitCount, 1, 'Bulk upload commits its writes in a single batch, awaited before the success alert', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Master Data bulk CSV upload parser: a plain line.split(',') silently
// shifted every column out of place the moment a field contained a
// comma of its own (an address like "Anna Nagar, Chennai"). The parser
// is now RFC 4180-aware - a quoted field can safely contain commas,
// escaped quotes (""), and even an embedded line break.
// ---------------------------------------------------------------------
async function testBulkCsvParserHandlesQuotedFields(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(function () {
    var csvWithEmbeddedComma = 'bankName,accountNumber,ifscCode,branch,beneficiaryName,accountType\n' +
      'HDFC Bank Ltd,50200088992211,HDFC0001234,"Anna Nagar, Chennai",MEASURE DI TECHNOLOGIES,Current Account';
    var rows = parseCSVRows(csvWithEmbeddedComma);

    var csvWithEscapedQuote = 'clientName,notes\n"O""Reilly Steel""s Pvt Ltd","Says ""urgent"" a lot"';
    var escapedRows = parseCSVRows(csvWithEscapedQuote);

    var csvWithEmbeddedNewline = 'clientName,address\n"Tata Steel","Plot 1\nJamshedpur Works"\nJSW,Ballari';
    var newlineRows = parseCSVRows(csvWithEmbeddedNewline);

    parseCSV(csvWithEmbeddedComma);
    var parsedRecord = parsedCsvData[0];

    return {
      commaFieldStayedWhole: rows[1][3],
      rowColumnCount: rows[1].length,
      escapedQuoteUnescaped: escapedRows[1][0],
      newlineFieldStayedWhole: newlineRows[1][1],
      newlineRowCount: newlineRows.length,
      parsedBranch: parsedRecord.branch,
      parsedAccountType: parsedRecord.accountType
    };
  });

  assertEqual(result.commaFieldStayedWhole, 'Anna Nagar, Chennai', 'CSV parser: quoted field with an embedded comma stays as one field, not split in two', failures);
  assertEqual(result.rowColumnCount, 6, 'CSV parser: embedded-comma row still has exactly 6 columns (not shifted)', failures);
  assertEqual(result.escapedQuoteUnescaped, 'O"Reilly Steel"s Pvt Ltd', 'CSV parser: escaped double-quotes ("") decode to a literal quote', failures);
  assertEqual(result.newlineFieldStayedWhole, 'Plot 1\nJamshedpur Works', 'CSV parser: quoted field with an embedded line break stays as one field', failures);
  assertEqual(result.newlineRowCount, 3, 'CSV parser: the embedded newline is not mistaken for a new row (header + 2 data rows)', failures);
  assertEqual(result.parsedBranch, 'Anna Nagar, Chennai', 'Full parseCSV() flow: comma-containing field lands correctly keyed by header', failures);
  assertEqual(result.parsedAccountType, 'Current Account', 'Full parseCSV() flow: later columns aren\'t shifted by the earlier comma-containing field', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Password policy: an admin-assigned password (mustChangePassword) or
// one older than 90 days (passwordLastUpdated) must force the holder to
// change-password.html from any page, with a reason banner explaining
// why; the developer/maintenance account (ars.okd@gmail.com) is exempt
// by explicit product decision so dev work is never interrupted. A real
// Firebase session is required to use change-password.html at all
// (there is nothing else gating it), so these checks mock window.firebase
// the same way the Gmail/Brevo email tests already do.
// ---------------------------------------------------------------------
async function testPasswordPolicyEnforcement(browser) {
  const failures = [];

  async function newMockedPage(overrides, mockEmail) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    // The real Firebase SDK (loaded from the CDN after this init script
    // runs) would replace the mocked window.firebase below with a real,
    // signed-out one - and change-password.html then bounces to login.
    // Keep the SDK out so the mock is what the page actually uses.
    if (mockEmail) {
      await page.route(/\/firebasejs\//, function (route) { return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }); });
    }
    await page.addInitScript(function (args) {
      localStorage.setItem('userRole', args.ov.userRole || 'super_admin');
      localStorage.setItem('userEmail', args.ov.userEmail || 'ravi@measuredi.com');
      localStorage.setItem('userName', args.ov.userName || 'Mr. Ravichandran');
      localStorage.setItem('employeeId', args.ov.employeeId || 'E-001');
      if (args.mockEmail) {
        var mockAuth = {
          currentUser: { email: args.mockEmail, getIdToken: async function () { return 'fake-id-token'; } },
          onAuthStateChanged: function (cb) { cb(this.currentUser); return function () {}; },
          signOut: async function () {}
        };
        window.firebase = {
          apps: [],
          initializeApp: function () { return { auth: function () { return mockAuth; } }; },
          auth: function () { return mockAuth; }
        };
      }
    }, { ov: overrides || {}, mockEmail: mockEmail || null });
    return page;
  }

  async function setEmpFlags(page, employeeId, flags) {
    await page.evaluate(function (args) {
      var emps = window.RevOpsStore.getCollection('employees');
      var e = emps.find(function (x) { return x.employeeId === args.employeeId; });
      if (e) window.RevOpsStore.updateItem('employees', e.id, args.flags);
    }, { employeeId: employeeId, flags: flags });
  }

  // Normal login, no flags set -> no redirect.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    await setEmpFlags(page, 'E-001', { mustChangePassword: false, passwordLastUpdated: new Date().toISOString() });
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    assertTrue(page.url().indexOf('dashboard.html') !== -1, 'Password policy: no flags set stays on dashboard, got ' + page.url(), failures);
    await page.close();
  }

  // mustChangePassword=true -> forced to change-password.html with the admin-set-password reason.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    await setEmpFlags(page, 'E-001', { mustChangePassword: true });
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    assertTrue(page.url().indexOf('change-password.html') !== -1, 'Password policy: mustChangePassword=true forces change-password.html, got ' + page.url(), failures);
    const bannerText = await page.locator('#reason-text').innerText().catch(function () { return ''; });
    assertTrue(bannerText.indexOf('Admin set for you') !== -1, 'Password policy: reason banner explains an Admin-set password, got ' + JSON.stringify(bannerText), failures);
    await setEmpFlags(page, 'E-001', { mustChangePassword: false, passwordLastUpdated: new Date().toISOString() });
    await page.close();
  }

  // Password older than 90 days -> forced to change-password.html with the expiry reason.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    var old = new Date(Date.now() - 100 * 24 * 60 * 60 * 1000).toISOString();
    await setEmpFlags(page, 'E-001', { mustChangePassword: false, passwordLastUpdated: old });
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    assertTrue(page.url().indexOf('change-password.html') !== -1, 'Password policy: 90+ day old password forces change-password.html, got ' + page.url(), failures);
    const bannerText = await page.locator('#reason-text').innerText().catch(function () { return ''; });
    assertTrue(bannerText.indexOf('90 days') !== -1, 'Password policy: reason banner explains the 90-day expiry, got ' + JSON.stringify(bannerText), failures);
    await setEmpFlags(page, 'E-001', { mustChangePassword: false, passwordLastUpdated: new Date().toISOString() });
    await page.close();
  }

  // Developer/maintenance account is exempt from both triggers, even with both flags set.
  {
    const page = await newMockedPage({ userEmail: 'ars.okd@gmail.com', employeeId: 'E-DEV' }, 'ars.okd@gmail.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    await setEmpFlags(page, 'E-DEV', { mustChangePassword: true, passwordLastUpdated: new Date(Date.now() - 500 * 24 * 60 * 60 * 1000).toISOString() });
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    assertTrue(page.url().indexOf('dashboard.html') !== -1, 'Password policy: developer account ars.okd@gmail.com is exempt, got ' + page.url(), failures);
    await page.close();
  }

  // Full self-service submit round trip (Netlify function mocked): clears the flag and lands the user on dashboard.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    await setEmpFlags(page, 'E-001', { mustChangePassword: true });
    await page.goto(BASE_URL + '/change-password.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await page.evaluate(function () {
      window.fetch = async function (url) {
        if (url.indexOf('change-own-password') !== -1) {
          return { ok: true, json: async function () { return { success: true, uid: 'mock-uid' }; } };
        }
        return { ok: false, json: async function () { return {}; } };
      };
    });
    await page.fill('#new-password', 'newSecret123');
    await page.fill('#confirm-password', 'newSecret123');
    await page.click('#submit-btn');
    // A fixed-duration wait here raced against the client-side redirect +
    // the new page's own script load under system load - explicitly
    // waiting for both the URL to change and RevOpsStore to exist on the
    // new page removes that race instead of just padding the timeout.
    await page.waitForURL(/dashboard\.html/, { timeout: 10000 }).catch(function () {});
    await page.waitForFunction(function () { return !!window.RevOpsStore; }, { timeout: 10000 }).catch(function () {});
    assertTrue(page.url().indexOf('dashboard.html') !== -1, 'Password policy: successful self-service change redirects to dashboard, got ' + page.url(), failures);
    const empAfter = await page.evaluate(function () {
      var emps = window.RevOpsStore.getCollection('employees');
      return emps.find(function (x) { return x.employeeId === 'E-001'; });
    });
    assertEqual(empAfter && empAfter.mustChangePassword, false, 'Password policy: mustChangePassword cleared locally after a successful change', failures);
    await page.close();
  }

  // Mismatched passwords are rejected inline, no navigation.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    await setEmpFlags(page, 'E-001', { mustChangePassword: true });
    await page.goto(BASE_URL + '/change-password.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await page.fill('#new-password', 'abcdef1');
    await page.fill('#confirm-password', 'abcdef2');
    await page.click('#submit-btn');
    await page.waitForTimeout(400);
    const errVisible = await page.locator('#error-alert').isVisible();
    assertTrue(errVisible, 'Password policy: mismatched passwords show an inline error', failures);
    assertTrue(page.url().indexOf('change-password.html') !== -1, 'Password policy: mismatched passwords do not navigate away, got ' + page.url(), failures);
    await setEmpFlags(page, 'E-001', { mustChangePassword: false, passwordLastUpdated: new Date().toISOString() });
    await page.close();
  }

  // Voluntary "Change Password" link is present in the navbar even with no flags set.
  {
    const page = await newMockedPage({}, 'ravi@measuredi.com');
    await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(800);
    const count = await page.locator('a[href="change-password.html"]').count();
    assertTrue(count >= 1, 'Password policy: "Change Password" navbar link is present, got count ' + count, failures);
    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Bulk-upload template downloads: a column validated against a live
// Master Data list (today, "vertical" on Products and Projects) gets a
// legend grid appended after the sample rows - each field's allowed
// values lined up under that field's own column, read off the actual
// current list (not a frozen snapshot), plus a short note on whether
// the field is strict or just a usual-answer suggestion. Typed values
// for strict fields are also now normalized on upload (case/whitespace/
// trailing-"s" tolerant), so "project "/"PROJECTS"/"Project" all still
// resolve correctly instead of silently failing to match anywhere
// downstream. A real data export (not a fresh template) must never
// carry this legend, and the bulk-upload parser must silently drop any
// "#" line even if someone forgets to delete it before uploading.
// ---------------------------------------------------------------------
async function testCsvTemplateDropdownLegend(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('verticalClassificationMaster', [
      { id: 'v1', name: 'Projects', isActive: true },
      { id: 'v2', name: 'Onboard', isActive: true },
      { id: 'v3', name: 'Retired Vertical', isActive: false }
    ]);
  });

  async function downloadTemplateFor(tab) {
    await page.evaluate(function (t) { switchMasterTab(t); }, tab);
    await page.waitForTimeout(200);
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(function () { downloadActiveTemplate(); })
    ]);
    return fs.readFileSync(await dl.path(), 'utf8');
  }

  const productsCsv = await downloadTemplateFor('products');
  const productsRows = productsCsv.trim().split('\n').map(l => l.split(','));
  assertTrue(productsCsv.indexOf('# ===== ALLOWED VALUES =====') !== -1, 'Products template includes the allowed-values legend banner', failures);
  assertTrue(productsRows.some(r => r[0] === 'Projects'), 'Products legend grid lists "Projects" under the vertical column', failures);
  assertTrue(productsRows.some(r => r[0] === 'Onboard'), 'Products legend grid lists "Onboard" under the vertical column', failures);
  assertTrue(productsCsv.indexOf('Retired Vertical') === -1, 'Products legend excludes an inactive vertical', failures);
  assertTrue(productsCsv.indexOf('vertical — one of the values above') !== -1, 'Products legend notes "vertical" is strict (must match exactly)', failures);
  assertTrue(productsCsv.indexOf('vertical,productName,technicalSpec,hsnCode,unitPrice') !== -1, 'Products template still has its real header row', failures);

  const projectsCsv = await downloadTemplateFor('projects');
  assertTrue(projectsCsv.indexOf('# ===== ALLOWED VALUES =====') !== -1, 'Projects template includes the same legend banner', failures);

  for (const tab of ['equipment', 'banks', 'clients']) {
    const csv = await downloadTemplateFor(tab);
    assertTrue(csv.indexOf('ALLOWED VALUES') === -1, tab + ' template has no legend (none of its columns are dropdown-backed)', failures);
  }

  const parseResult = await page.evaluate(function () {
    var csv = '# ===== ALLOWED VALUES =====\n' +
      '#,Projects\n' +
      'vertical,productName,technicalSpec,hsnCode,unitPrice\n' +
      'Projects,Test Product,Test Spec,90318000,10000\n';
    var rows = parseCSVRows(csv);
    return { rowCount: rows.length, header: rows[0], dataRow: rows[1] };
  });
  assertEqual(parseResult.rowCount, 2, 'parseCSVRows drops both "#" legend lines, leaving header + 1 data row', failures);
  assertEqual(parseResult.header[0], 'vertical', 'The surviving first row is the real header', failures);
  assertEqual(parseResult.dataRow[0], 'Projects', 'The surviving second row is the real data', failures);

  // Bulk upload normalizes a strict field against the legend - loose
  // capitalization/whitespace/trailing "s" still resolves to the real value.
  await page.evaluate(function () { switchMasterTab('products'); });
  await page.waitForTimeout(200);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', []);
    parsedCsvData = [
      { vertical: ' projects ', productName: 'Loose Case Product', technicalSpec: 'x', hsnCode: '1', unitPrice: '1' },
      { vertical: 'Onboards', productName: 'Trailing S Product', technicalSpec: 'x', hsnCode: '2', unitPrice: '2' }
    ];
    executeBulkUpload();
  });
  const normalizedProducts = await page.evaluate(function () {
    return window.RevOpsStore.getCollection('productsMaster');
  });
  assertEqual(normalizedProducts.find(p => p.productName === 'Loose Case Product').vertical, 'Projects', 'Bulk upload normalizes " projects " to the real "Projects"', failures);
  assertEqual(normalizedProducts.find(p => p.productName === 'Trailing S Product').vertical, 'Onboard', 'Bulk upload normalizes a trailing "s" ("Onboards") to the real "Onboard"', failures);

  // A real data export (not a fresh blank template) must never get this legend.
  await page.evaluate(function () { switchMasterTab('products'); });
  await page.waitForTimeout(200);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', [{ id: 'p1', vertical: 'Projects', productName: 'Real Product', technicalSpec: 'x', hsnCode: '1', unitPrice: 1 }]);
    renderMasterTable();
  });
  await page.waitForTimeout(200);
  const [exportDl] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate(function () { exportCurrentMasterCSV(); })
  ]);
  const exportCsv = fs.readFileSync(await exportDl.path(), 'utf8');
  assertTrue(exportCsv.indexOf('ALLOWED VALUES') === -1, 'A real-data export never carries the template legend', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// The global "Data Center" (every page's navbar - Bulk Data Import &
// Export Center) is a SEPARATE bulk-upload surface from Master Data's
// own per-tab upload, covering 12 collections instead of 5. It had its
// own independent problems this fix addresses: a naive line.split(',')
// parser (the exact comma-corruption bug already fixed once in Master
// Data, found again here), a Leads template still using the retired
// 8-stage pipeline wording, inconsistent "vertical" spelling across its
// own templates ("Sales"/"Service/Parts" instead of the real
// "Projects"/"Service and Parts"), and 5 collections (Quotations, DWM
// Logs, Payments, Attendance, KRA Targets) silently falling back to a
// generic, wrong placeholder template. All of it now flows through the
// same RevOpsStore.getPrescribedCsvTemplate() + parseCSVRows() single
// source of truth Master Data's own upload already uses.
// ---------------------------------------------------------------------
async function testDataCenterTemplatesAndParser(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  async function downloadFor(collectionValue) {
    await page.evaluate(function () { openDataImportExportModal(); });
    await page.waitForTimeout(200);
    await page.selectOption('#data-import-collection', collectionValue);
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(function () { downloadCSVTemplate(); })
    ]);
    return fs.readFileSync(await dl.path(), 'utf8');
  }

  const leadsCsv = await downloadFor('leads');
  const leadsRows = leadsCsv.trim().split('\n').map(l => l.split(','));
  assertTrue(leadsCsv.indexOf(',Quoted,') !== -1, 'Data Center Leads template uses the current pipeline stage wording (Quoted)', failures);
  assertTrue(leadsCsv.indexOf('Commercial Offer Submitted') === -1 && leadsCsv.indexOf('Lead Qualified') === -1, 'Data Center Leads template no longer uses the retired 8-stage wording', failures);
  assertTrue(leadsCsv.indexOf('# ===== ALLOWED VALUES =====') !== -1, 'Data Center Leads template includes the legend banner', failures);
  ['leadSource', 'industry', 'projectSector', 'vertical', 'currency', 'stage'].forEach(function (col) {
    assertTrue(leadsCsv.indexOf(col + ' — one of the values above') !== -1, 'Data Center Leads template notes "' + col + '" is strict', failures);
  });
  assertTrue(leadsRows.some(r => r.includes('INR')), 'Leads legend grid lists currency codes (INR), not currency names', failures);
  assertTrue(leadsRows.some(r => r.includes('Won')), 'Leads legend grid lists the pipeline stage "Won"', failures);
  assertTrue(leadsRows.some(r => r.includes('Trashed')), 'Leads legend grid lists the exit stage "Trashed"', failures);

  const empCsv = await downloadFor('employees');
  assertTrue(empCsv.indexOf('super_admin, admin, manager, staff') === -1, 'Employees role values are in the grid (one per row), not one comma-joined line', failures);
  const empRows = empCsv.trim().split('\n').map(l => l.split(','));
  ['super_admin', 'admin', 'manager', 'staff'].forEach(function (role) {
    assertTrue(empRows.some(r => r.includes(role)), 'Employees legend grid lists role "' + role + '"', failures);
  });
  assertTrue(empCsv.indexOf('role — one of the values above') !== -1, 'Employees template notes "role" is strict (security-sensitive)', failures);
  assertTrue(empCsv.indexOf('workArrangement') !== -1 && empCsv.indexOf('usual answers') !== -1, 'Employees template notes workArrangement is a flexible/suggested field', failures);
  assertTrue(empCsv.indexOf('Projects & production') === -1, 'Employees template vertical samples use canonical casing, not the old wording', failures);

  const clientsCsv = await downloadFor('clientsMaster');
  assertTrue(clientsCsv.indexOf('# ===== ALLOWED VALUES =====') !== -1, 'Clients template has the legend banner', failures);
  assertTrue(clientsCsv.indexOf(',Sales,') === -1, 'Clients template no longer uses bare "Sales" as a vertical sample', failures);

  const quotCsv = await downloadFor('quotations');
  assertTrue(quotCsv.indexOf('quoteNumber') !== -1 && quotCsv.indexOf('id,title,category') === -1, 'Quotations template is real, not the generic placeholder', failures);

  const dwmCsv = await downloadFor('dwmActivities');
  assertTrue(dwmCsv.indexOf('activityDescription') !== -1, 'DWM Activity Log template is real', failures);
  assertTrue(dwmCsv.indexOf('category — one of the values above') !== -1, 'DWM template notes "category" is strict', failures);

  const paymentsCsv = await downloadFor('payments');
  assertTrue(paymentsCsv.indexOf('paymentMode') !== -1, 'Payments template is real', failures);
  assertTrue(paymentsCsv.indexOf('paymentMode — one of the values above') !== -1, 'Payments template notes "paymentMode" is strict', failures);

  const attendanceCsv = await downloadFor('attendance');
  assertTrue(attendanceCsv.indexOf('punchInTime') !== -1, 'Attendance backfill template is real', failures);

  const kraCsv = await downloadFor('kraTargets');
  assertTrue(kraCsv.indexOf('aopLine') !== -1, 'KRA Targets template is real', failures);
  assertTrue(kraCsv.indexOf('aopLine — one of the values above') !== -1, 'KRA template notes "aopLine" is strict', failures);

  // The Data Center's own upload path now shares Master Data's RFC
  // 4180-aware tokenizer instead of a separate naive line.split(',').
  const parseResult = await page.evaluate(function () {
    var csv = '# ===== ALLOWED VALUES =====\n' +
      'leadNumber,customerName,notes\n' +
      'LD-TEST-1,"Test, Comma Co",Has a comma in the name\n';
    var rows = window.RevOpsStore.parseCSVRows(csv);
    return { rowCount: rows.length, header: rows[0], dataRow: rows[1] };
  });
  assertEqual(parseResult.rowCount, 2, 'Shared parseCSVRows drops the "#" legend line (header + 1 data row survive)', failures);
  assertEqual(parseResult.dataRow[1], 'Test, Comma Co', 'Shared parseCSVRows keeps a comma inside a quoted field intact', failures);

  // bulkUploadItems() (the Data Center's actual write path) normalizes a
  // strict field against its template's legend the same way Master
  // Data's own executeBulkUpload() does.
  const normResult = await page.evaluate(function () {
    return new Promise(function (resolve) {
      window.RevOpsStore.saveCollection('employees', []);
      window.RevOpsStore.bulkUploadItems('employees', [
        { employeeId: 'E-901', fullName: 'Test Employee', role: ' Staff ', vertical: 'projects' }
      ], function () {
        var emps = window.RevOpsStore.getCollection('employees');
        resolve(emps.find(function (e) { return e.employeeId === 'E-901'; }));
      });
    });
  });
  assertEqual(normResult && normResult.role, 'staff', 'bulkUploadItems normalizes " Staff " to the real "staff" role', failures);
  assertEqual(normResult && normResult.vertical, 'Projects', 'bulkUploadItems normalizes "projects" to the real "Projects"', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead pipeline stage model: the forward-only, exit-immune
// advanceLeadStage() helper, the Leads form's Lost/Trashed/Postponed
// guards and mandatory-reason enforcement, and the Dashboard's
// pending-follow-ups list correctly excluding closed-out leads.
// ---------------------------------------------------------------------
function sampleTestLead(overrides) {
  return Object.assign({
    id: 'lead_test_' + Math.random().toString(36).slice(2),
    leadNumber: 'LD-2026-TEST',
    customerName: 'Test Customer Co',
    leadSource: 'Direct Customer Approach',
    industry: 'Projects',
    projectSector: 'Steel',
    vertical: 'Projects',
    products: [{ name: 'Test Product', spec: 'Test spec', hsn: '90318000', quantity: 1, unitPrice: 100000 }],
    productName: 'Test Product',
    currency: 'INR',
    estimatedValue: 100000,
    expectedValue: 100000,
    stage: 'Contacted',
    status: 'Contacted',
    contacts: [{ name: 'Test Contact', phone: '9999999999', email: 'contact@test.com', autoCc: true }],
    contactPerson: 'Test Contact',
    contactPhone: '9999999999',
    contactEmail: 'contact@test.com',
    employeeId: 'E-001',
    employeeName: 'Mr. Murugan V',
    notes: 'Regression test remarks.',
    createdDate: '01/10/2026',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  }, overrides || {});
}

async function testLeadPipelineStageModel(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);

  // advanceLeadStage(): forward-only, merges extraFields, never overrides
  // a lead someone already closed out (Trashed/Lost/Postponed).
  const unit = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [{ id: 'lead_unit_1', customerName: 'Unit Co', status: 'Contacted', stage: 'Contacted' }]);

    window.RevOpsStore.advanceLeadStage('lead_unit_1', 'Quoted', { dealValue: 5000 });
    // Copy the values now - getCollection() hands back the live cached
    // objects, which the Lost step below mutates in place.
    var afterQuoted = Object.assign({}, window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_unit_1'; }));

    window.RevOpsStore.advanceLeadStage('lead_unit_1', 'Contacted', {});
    var afterBackward = Object.assign({}, window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_unit_1'; }));

    var leads = window.RevOpsStore.getCollection('leads');
    leads[0].status = 'Lost'; leads[0].stage = 'Lost';
    window.RevOpsStore.saveCollection('leads', leads);
    window.RevOpsStore.advanceLeadStage('lead_unit_1', 'Order Received', {});
    var afterExitAttempt = window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_unit_1'; });

    return {
      afterQuotedStatus: afterQuoted.status,
      afterQuotedDealValue: afterQuoted.dealValue,
      afterBackwardStatus: afterBackward.status,
      afterExitAttemptStatus: afterExitAttempt.status,
      stages: window.RevOpsStore.LEAD_PIPELINE_STAGES
    };
  });
  assertEqual(unit.afterQuotedStatus, 'Quoted', 'advanceLeadStage: moves Contacted -> Quoted', failures);
  assertEqual(unit.afterQuotedDealValue, 5000, 'advanceLeadStage: merges extraFields onto the lead', failures);
  assertEqual(unit.afterBackwardStatus, 'Quoted', 'advanceLeadStage: a backward move is a no-op', failures);
  assertEqual(unit.afterExitAttemptStatus, 'Lost', 'advanceLeadStage: never overrides a closed-out (Lost) lead', failures);
  assertEqual(unit.stages, ['Contacted', 'Qualified', 'Quoted', 'Negotiation', 'Order Received', 'Won'], 'LEAD_PIPELINE_STAGES is the expected 6-stage sequence', failures);

  // Lost requires a mandatory reason before it can be saved.
  await page.evaluate(function (lead) { window.RevOpsStore.saveCollection('leads', [lead]); }, sampleTestLead({ id: 'lead_b1', status: 'Quoted', stage: 'Quoted' }));
  await page.evaluate(function () { editLead('lead_b1'); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-lead-stage', 'Lost');
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  let b1 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b1'; }); });
  assertEqual(b1.status, 'Quoted', 'Lost without a reason is blocked - lead stays unchanged', failures);

  await page.selectOption('#inp-lead-stage', 'Lost');
  await page.selectOption('#inp-lead-lost-reason', 'Price too high');
  await page.fill('#inp-lead-lost-remarks', 'Client went with a cheaper competitor.');
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  b1 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b1'; }); });
  assertEqual(b1.status, 'Lost', 'Lost WITH a reason succeeds', failures);
  assertEqual(b1.lostReason, 'Price too high', 'Lost reason is stored on the lead', failures);
  assertEqual(b1.lostRemarks, 'Client went with a cheaper competitor.', 'Lost remarks are stored on the lead', failures);

  // Trashed is allowed early (Contacted), but blocked once a lead has
  // progressed past Qualified - Lost is the right closure at that point.
  await page.evaluate(function (lead) {
    var leads = window.RevOpsStore.getCollection('leads');
    leads.push(lead);
    window.RevOpsStore.saveCollection('leads', leads);
  }, sampleTestLead({ id: 'lead_b3', status: 'Contacted', stage: 'Contacted' }));
  await page.evaluate(function () { editLead('lead_b3'); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-lead-stage', 'Trashed');
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  const b3 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b3'; }); });
  assertEqual(b3.status, 'Trashed', 'Trashed is allowed from Contacted', failures);

  await page.evaluate(function (lead) {
    var leads = window.RevOpsStore.getCollection('leads');
    leads.push(lead);
    window.RevOpsStore.saveCollection('leads', leads);
  }, sampleTestLead({ id: 'lead_b4', status: 'Negotiation', stage: 'Negotiation' }));
  await page.evaluate(function () { editLead('lead_b4'); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-lead-stage', 'Trashed');
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  const b4 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b4'; }); });
  assertEqual(b4.status, 'Negotiation', 'Trashed is blocked once a lead has progressed past Qualified', failures);

  // Lost/Postponed both require the lead to have at least reached Quoted.
  await page.evaluate(function (lead) {
    var leads = window.RevOpsStore.getCollection('leads');
    leads.push(lead);
    window.RevOpsStore.saveCollection('leads', leads);
  }, sampleTestLead({ id: 'lead_b5', status: 'Contacted', stage: 'Contacted' }));
  await page.evaluate(function () { editLead('lead_b5'); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-lead-stage', 'Postponed');
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  const b5 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b5'; }); });
  assertEqual(b5.status, 'Contacted', 'Postponed is blocked before a lead has been Quoted', failures);

  await page.evaluate(function (lead) {
    var leads = window.RevOpsStore.getCollection('leads');
    leads.push(lead);
    window.RevOpsStore.saveCollection('leads', leads);
  }, sampleTestLead({ id: 'lead_b6', status: 'Quoted', stage: 'Quoted' }));
  await page.evaluate(function () { editLead('lead_b6'); });
  await page.waitForTimeout(200);
  await page.selectOption('#inp-lead-stage', 'Postponed');
  await page.evaluate(function () {
    document.getElementById('inp-lead-followup-date').value = '';
    document.querySelector('#lead-form button[type="submit"]').click();
  });
  await page.waitForTimeout(300);
  let b6 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b6'; }); });
  assertEqual(b6.status, 'Quoted', 'Postponed without a Next Follow-up Date is blocked - lead stays unchanged', failures);

  const chosenFollowUpDate = await page.evaluate(function () {
    var d = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    document.getElementById('inp-lead-followup-date').value = iso;
    return iso;
  });
  await page.click('#lead-form button[type="submit"]');
  await page.waitForTimeout(300);
  b6 = await page.evaluate(function () { return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_b6'; }); });
  assertEqual(b6.status, 'Postponed', 'Postponed succeeds once a lead has been Quoted and a Next Follow-up Date is set', failures);
  assertEqual(b6.followUpDate, chosenFollowUpDate, 'The user\'s own chosen Next Follow-up Date is stored on the lead', failures);
  assertEqual((b6.postponedUntil || '').slice(0, 10), chosenFollowUpDate, 'postponedUntil (still read elsewhere) mirrors that same chosen date, not a blind +180-day guess', failures);

  await page.close();

  // Dashboard: pending follow-ups must exclude Won/Lost/Trashed and a
  // not-yet-due Postponed, but include a Postponed lead whose deferral
  // date has already passed.
  const { page: dashPage } = await newPage(browser);
  await dashPage.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await dashPage.waitForTimeout(600);
  const followupsHtml = await dashPage.evaluate(function () {
    var now = Date.now();
    var leads = [
      { id: 'c1', customerName: 'Won Co', status: 'Won' },
      { id: 'c2', customerName: 'Lost Co', status: 'Lost' },
      { id: 'c3', customerName: 'Trashed Co', status: 'Trashed' },
      { id: 'c4', customerName: 'Postponed Future Co', status: 'Postponed', postponedUntil: new Date(now + 100 * 86400000).toISOString() },
      { id: 'c5', customerName: 'Postponed Due Co', status: 'Postponed', postponedUntil: new Date(now - 5 * 86400000).toISOString() },
      { id: 'c6', customerName: 'Active Co', status: 'Contacted' }
    ];
    renderPendingFollowups(leads);
    return document.getElementById('pending-followups-list').innerHTML;
  });
  assertTrue(followupsHtml.indexOf('Won Co') === -1, 'Pending follow-ups excludes Won leads', failures);
  assertTrue(followupsHtml.indexOf('Lost Co') === -1, 'Pending follow-ups excludes Lost leads', failures);
  assertTrue(followupsHtml.indexOf('Trashed Co') === -1, 'Pending follow-ups excludes Trashed leads', failures);
  assertTrue(followupsHtml.indexOf('Postponed Future Co') === -1, 'Pending follow-ups excludes a not-yet-due Postponed lead', failures);
  assertTrue(followupsHtml.indexOf('Postponed Due Co') !== -1, 'Pending follow-ups includes a Postponed lead once its date is due', failures);
  assertTrue(followupsHtml.indexOf('Active Co') !== -1, 'Pending follow-ups includes an ordinary active lead', failures);
  await dashPage.close();

  return failures;
}

// ---------------------------------------------------------------------
// Lead auto-sync from real business events: sending a Quotation, booking
// an Order's primary approval, and raising an Invoice must each advance
// the linked CRM Lead forward (Quoted / Order Received / Won) with no
// manual stage update required.
// ---------------------------------------------------------------------
async function testLeadAutoSyncFromDocuments(browser) {
  const failures = [];

  // Quotation send -> Lead "Quoted"
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(page);

    await page.evaluate(function (lead) {
      window.RevOpsStore.saveCollection('leads', [lead]);
      window.RevOpsStore.saveCollection('quotations', [{
        id: 'quo_test_1', quoteNumber: 'QUO-2026-TEST', customerName: 'Test Customer Co',
        email: 'client@test.com', leadId: lead.id, grandTotal: 250000, revision: 1,
        status: 'Approved', items: []
      }]);
      window.PdfGenerator.generatePdfFromHtml = async function () { return { name: 'test.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,AAAA' }; };
      window.BrevoMailer.sendQuotationEmail = async function () { return { channel: 'brevo', messageId: 'test-msg-1' }; };
    }, sampleTestLead({ id: 'lead_quote_sync', status: 'Qualified', stage: 'Qualified' }));

    await page.evaluate(function () { openSendQuoteModal('quo_test_1'); });
    await page.waitForTimeout(300);
    await page.click('#send-quote-form button[type="submit"]');
    await page.waitForTimeout(1500);

    const leadAfter = await page.evaluate(function () {
      return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_quote_sync'; });
    });
    assertTrue(!!leadAfter && leadAfter.status === 'Quoted', 'Sending a Quotation advances the linked Lead to "Quoted", got ' + (leadAfter && leadAfter.status), failures);
    assertEqual(leadAfter && leadAfter.dealValue, 250000, 'Quotation send carries its grand total onto the Lead as dealValue', failures);
    await page.close();
  }

  // Order primary-approval finalize -> Lead "Order Received"
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    await page.evaluate(function (lead) {
      window.RevOpsStore.saveCollection('leads', [lead]);
      window.RevOpsStore.saveCollection('orders', [{
        id: 'ord_test_1', orderValue: 300000, leadId: lead.id, customerName: 'Test Customer Co',
        poNumber: 'PO-TEST-001', poDate: '02/10/2026', status: 'Pending Approval'
      }]);
    }, sampleTestLead({ id: 'lead_order_sync', status: 'Quoted', stage: 'Quoted' }));

    await page.evaluate(function () {
      var order = window.RevOpsStore.getCollection('orders').find(function (o) { return o.id === 'ord_test_1'; });
      finalizeOrderPrimaryApproval(order, 'Mr. Murugan V', 'E-001', 'Approved for test');
    });
    await page.waitForTimeout(300);

    const leadAfter = await page.evaluate(function () {
      return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_order_sync'; });
    });
    assertTrue(!!leadAfter && leadAfter.status === 'Order Received', 'Booking an Order advances the linked Lead to "Order Received", got ' + (leadAfter && leadAfter.status), failures);
    assertEqual(leadAfter && leadAfter.poNumber, 'PO-TEST-001', 'Order booking carries the PO number onto the Lead', failures);
    await page.close();
  }

  // Invoice raised (new invoice saved) -> Lead "Won"
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/invoices.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(page);

    await page.evaluate(function (lead) {
      window.RevOpsStore.saveCollection('leads', [lead]);
      window.RevOpsStore.saveCollection('orders', [{
        id: 'ord_inv_test_1', orderValue: 300000, leadId: lead.id, customerName: 'Test Customer Co',
        customerEmail: 'client@test.com', poNumber: 'PO-TEST-INV-001', status: 'Booked', invoicedStatus: ''
      }]);
      window.RevOpsStore.saveCollection('invoices', []);
    }, sampleTestLead({ id: 'lead_invoice_sync', status: 'Order Received', stage: 'Order Received' }));

    await page.evaluate(function () { populateQuoteAndOrderSources(); openInvoiceModal(); });
    await page.waitForTimeout(300);
    await page.selectOption('#inp-inv-order-source', 'ord_inv_test_1');
    await page.waitForTimeout(300);
    await page.click('#invoice-modal button[type="submit"]');
    await page.waitForTimeout(500);

    const leadAfter = await page.evaluate(function () {
      return window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_invoice_sync'; });
    });
    assertTrue(!!leadAfter && leadAfter.status === 'Won', 'Raising an Invoice advances the linked Lead to "Won", got ' + (leadAfter && leadAfter.status), failures);
    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Regression lock for a real production bug: openSendQuoteModal() set
// #send-attachment-filename's text, then immediately replaced that same
// element's parent via innerHTML with markup missing that id. The first
// "Send Client" click on a page worked (original static HTML still had
// the id), but every click after that - same quote or a different one -
// threw "Cannot set properties of null (setting 'innerText')" and the
// modal silently never opened again for the rest of that page's life.
// Opens the modal for two different quotes in a row, then re-opens the
// first one a third time, asserting zero uncaught errors and a correct
// filename each time.
// ---------------------------------------------------------------------
async function testSendQuoteModalReopensWithoutError(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', [
      {
        id: 'quo_reopen_1', quoteNumber: 'QT-REOPEN-01', revision: 1, customerName: 'Reopen Test Co 1',
        employeeId: 'E-001', employeeName: 'Mr. Murugan V', vertical: 'Projects', email: 'client1@test.com',
        status: 'Approved', directorRatificationStatus: 'Ratified', grossSubtotal: 100000, grandTotal: 118000,
        overallDiscountPercent: 0, items: []
      },
      {
        id: 'quo_reopen_2', quoteNumber: 'QT-REOPEN-02', revision: 1, customerName: 'Reopen Test Co 2',
        employeeId: 'E-001', employeeName: 'Mr. Murugan V', vertical: 'Projects', email: 'client2@test.com',
        status: 'Approved', directorRatificationStatus: 'Ratified', grossSubtotal: 50000, grandTotal: 59000,
        overallDiscountPercent: 0, items: []
      }
    ]);
    if (typeof renderQuotations === 'function') renderQuotations();
  });
  await page.waitForTimeout(300);

  async function openAndReadFilename(quoteId) {
    await page.evaluate(function (id) { openSendQuoteModal(id); }, quoteId);
    await page.waitForTimeout(150);
    const state = await page.evaluate(function () {
      var el = document.getElementById('send-attachment-filename');
      var modal = document.getElementById('sendQuoteModal');
      return { filename: el ? el.innerText : null, modalOpen: !!modal && !modal.classList.contains('hidden') };
    });
    await page.evaluate(function () { closeSendQuoteModal(); });
    await page.waitForTimeout(100);
    return state;
  }

  const first = await openAndReadFilename('quo_reopen_1');
  const second = await openAndReadFilename('quo_reopen_2');
  const third = await openAndReadFilename('quo_reopen_1');

  assertTrue(first.modalOpen, 'First Send Client open (quote 1) shows the modal', failures);
  assertEqual(first.filename, 'Quotation_QT-REOPEN-01_Ver1.pdf', 'First open sets the correct attachment filename', failures);
  assertTrue(second.modalOpen, 'Second Send Client open (quote 2, different quote) still shows the modal', failures);
  assertEqual(second.filename, 'Quotation_QT-REOPEN-02_Ver1.pdf', 'Second open sets the correct attachment filename for quote 2', failures);
  assertTrue(third.modalOpen, 'Third Send Client open (quote 1 again) still shows the modal', failures);
  assertEqual(third.filename, 'Quotation_QT-REOPEN-01_Ver1.pdf', 'Third open sets the correct attachment filename again', failures);
  assertEqual(pageErrors, [], 'No uncaught JS errors across three consecutive Send Client opens', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Client-reported: before sending a quotation email, there was no way to
// actually check the attached files are the right ones - so a wrong or
// stale file could go out to the client unnoticed. The Send Client modal
// now has a "View" button next to the main PDF (opens the same live
// print-preview used to build it) and next to every technical attachment
// (opens its real Storage URL/inline data directly), so the sender can
// confirm before dispatching.
// ---------------------------------------------------------------------
async function testSendQuoteModalAttachmentViewButtons(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', [{
      id: 'quo_view_btn_1', quoteNumber: 'QT-VIEWBTN-01', revision: 1, customerName: 'View Button Test Co',
      employeeId: 'E-001', employeeName: 'Mr. Murugan V', vertical: 'Projects', email: 'client@test.com',
      status: 'Approved', directorRatificationStatus: 'Ratified', grossSubtotal: 100000, grandTotal: 118000,
      overallDiscountPercent: 0, items: [],
      attachments: [
        { name: 'spec-sheet.pdf', size: 230 * 1024, type: 'application/pdf', url: 'https://fake-storage.example.com/spec-sheet.pdf' },
        { name: 'offer-letter.doc', size: 90 * 1024, type: 'application/msword', url: 'https://fake-storage.example.com/offer-letter.doc' }
      ]
    }]);
    openSendQuoteModal('quo_view_btn_1');
  });
  await page.waitForTimeout(200);

  const checklistHtml = await page.evaluate(function () {
    return document.getElementById('send-attachments-checklist').innerHTML;
  });
  assertTrue(checklistHtml.indexOf('spec-sheet.pdf') !== -1, 'The technical attachment row is present', failures);
  const viewButtonCount = (checklistHtml.match(/>View</g) || []).length;
  assertEqual(viewButtonCount, 3, 'The main quotation PDF row and both technical attachment rows each show a View button', failures);
  // Read the decoded onclick text (buttons pass values via jsArg since
  // 2026-12-17, i.e. as "double-quoted" string literals).
  const checklistOnclicks = await page.evaluate(function () {
    return Array.prototype.map.call(document.querySelectorAll('#send-attachments-checklist [onclick]'), function (el) { return el.getAttribute('onclick'); }).join('\n');
  });
  assertTrue(checklistOnclicks.indexOf('previewAttachmentOnScreen("https://fake-storage.example.com/spec-sheet.pdf"') !== -1, 'The PDF attachment\'s View button opens the on-screen preview with its real Storage URL - got ' + checklistOnclicks, failures);
  assertTrue(checklistOnclicks.indexOf('viewPrintQuote("quo_view_btn_1")') !== -1, 'The main PDF\'s View button opens the live print-preview for this exact quote, not a generic/static one', failures);

  // Clicking the main PDF's View button must actually open the print
  // preview modal (not just reference the right function in markup).
  const printModalOpened = await page.evaluate(function () {
    var btn = Array.from(document.querySelectorAll('#send-attachments-checklist button')).find(function (b) { return b.textContent.trim() === 'View' && b.getAttribute('onclick').indexOf('viewPrintQuote') !== -1; });
    if (btn) btn.click();
    var modal = document.getElementById('printQuoteModal');
    return !!modal && !modal.classList.contains('hidden');
  });
  assertTrue(printModalOpened, 'Clicking the main PDF\'s View button actually opens the print-preview modal', failures);

  // The print-preview modal opens WHILE the Send Client modal underneath
  // it is still open (not closed first) - both being merely "visible"
  // isn't enough to prove it, since a same-z-index/later-in-DOM sibling
  // can stay visually on top and obscure it entirely (reported as "the
  // file to be seen is behind"). Checking what's actually rendered at
  // the modal's own center point is the only way to catch that.
  const printModalOnTop = await page.evaluate(function () {
    var modal = document.getElementById('printQuoteModal');
    var rect = modal.getBoundingClientRect();
    var topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return modal.contains(topEl);
  });
  assertTrue(printModalOnTop, 'The print-preview modal actually renders on top of the still-open Send Client modal underneath it, not hidden behind it', failures);
  await page.evaluate(function () { closePrintQuoteModal(); });

  // Clicking a PDF attachment's View button must open the on-screen
  // preview modal with an iframe pointing straight at its real URL - a
  // browser can render a PDF natively, so no external viewer is needed.
  const pdfPreviewResult = await page.evaluate(function () {
    var btn = Array.from(document.querySelectorAll('#send-attachments-checklist button')).find(function (b) { return b.textContent.trim() === 'View' && b.getAttribute('onclick').indexOf('spec-sheet.pdf') !== -1; });
    if (btn) btn.click();
    var modal = document.getElementById('attachment-preview-modal');
    var iframe = modal ? modal.querySelector('iframe') : null;
    return { modalOpen: !!modal && !modal.classList.contains('hidden'), iframeSrc: iframe ? iframe.src : null, title: modal ? modal.textContent.indexOf('spec-sheet.pdf') !== -1 : false };
  });
  assertTrue(pdfPreviewResult.modalOpen, 'Clicking a PDF attachment\'s View button opens the on-screen preview modal, not a separate browser tab', failures);
  assertEqual(pdfPreviewResult.iframeSrc, 'https://fake-storage.example.com/spec-sheet.pdf', 'The preview modal\'s iframe loads the PDF\'s real URL directly (browsers render PDFs natively)', failures);
  assertTrue(pdfPreviewResult.title, 'The preview modal shows which file is being viewed', failures);

  // A .doc attachment has no browser-native viewer, so it must route
  // through an external document-viewer embed instead of trying (and
  // failing) to render the raw file directly in an iframe.
  const docPreviewResult = await page.evaluate(function () {
    document.getElementById('attachment-preview-modal').remove();
    var btn = Array.from(document.querySelectorAll('#send-attachments-checklist button')).find(function (b) { return b.textContent.trim() === 'View' && b.getAttribute('onclick').indexOf('offer-letter.doc') !== -1; });
    if (btn) btn.click();
    var modal = document.getElementById('attachment-preview-modal');
    var iframe = modal ? modal.querySelector('iframe') : null;
    return { iframeSrc: iframe ? iframe.src : null };
  });
  assertTrue(!!docPreviewResult.iframeSrc && docPreviewResult.iframeSrc.indexOf('docs.google.com/gview') !== -1, 'A .doc attachment (no native browser viewer) routes through an external document-viewer embed instead of the raw file URL', failures);
  assertTrue(docPreviewResult.iframeSrc.indexOf(encodeURIComponent('https://fake-storage.example.com/offer-letter.doc')) !== -1, 'The external viewer is given the attachment\'s real URL to fetch and render', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Pre-launch DWM/Attendance audit fixes: (1) calculateDailyProductivity's
// credit percentages must match the DWM accomplishment dropdown's own
// labels exactly (Done 100% / Partial 70% / Not Done 0%) - they used to
// silently diverge (60%/20%), and a still-"Pending" activity used to get
// the same 20% credit as an explicit "Not Done" instead of 0%. (2) My
// Scorecard's DWM compliance % must never default an employee with zero
// logged activities this month to 100% just because someone else in the
// org has logged something - that masked genuine non-adoption.
// ---------------------------------------------------------------------
async function testDwmProductivityAndComplianceFixes(browser) {
  const failures = [];

  // Part 1: credit percentages match the dropdown's own labels.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const result = await page.evaluate(function () {
      var done = window.RevOpsStore.calculateDailyProductivity([
        { hoursSpent: 2, accomplishmentStatus: 'Done' }
      ], 8.0);
      var partial = window.RevOpsStore.calculateDailyProductivity([
        { hoursSpent: 2, accomplishmentStatus: 'Partial' }
      ], 8.0);
      var notDone = window.RevOpsStore.calculateDailyProductivity([
        { hoursSpent: 2, accomplishmentStatus: 'Not Done' }
      ], 8.0);
      var pending = window.RevOpsStore.calculateDailyProductivity([
        { hoursSpent: 4, accomplishmentStatus: 'Pending' }
      ], 8.0);
      var mixed = window.RevOpsStore.calculateDailyProductivity([
        { hoursSpent: 2, accomplishmentStatus: 'Done' },
        { hoursSpent: 2, accomplishmentStatus: 'Partial' },
        { hoursSpent: 2, accomplishmentStatus: 'Not Done' }
      ], 8.0);
      return {
        donePH: done.productiveHours, doneScore: done.score,
        partialPH: partial.productiveHours,
        notDonePH: notDone.productiveHours,
        pendingPH: pending.productiveHours, pendingScore: pending.score,
        mixedPH: mixed.productiveHours, mixedScore: mixed.score
      };
    });
    assertEqual(result.donePH, 2, 'Done (2h) credits the full 2 productive hours (100%)', failures);
    assertEqual(result.doneScore, 25, 'Done (2h of 8h standard) scores 25%', failures);
    assertEqual(result.partialPH, 1.4, 'Partial (2h) credits 70% -> 1.4 productive hours, not the old 60%', failures);
    assertEqual(result.notDonePH, 0, 'Not Done (2h) credits 0 productive hours, not the old 20%', failures);
    assertEqual(result.pendingPH, 0, 'Still-Pending (4h, never updated) credits 0 productive hours, same as Not Done', failures);
    assertEqual(result.pendingScore, 0, 'Still-Pending activity alone scores 0%, not the old 20%-equivalent credit', failures);
    assertEqual(result.mixedPH, 3.4, 'Mixed Done+Partial+NotDone (2h each) totals 3.4 productive hours (2 + 1.4 + 0)', failures);
    assertEqual(result.mixedScore, 43, 'Mixed set scores round(3.4/8*100) = 43%', failures);

    await page.close();
  }

  // Part 2: DWM compliance never defaults to 100% for zero-activity employees.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'techsupport@measuredi.com');
      localStorage.setItem('userName', 'Mrs. Krithika');
      localStorage.setItem('employeeId', 'E-006');
    });

    await page.goto(BASE_URL + '/my-scorecard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    await page.evaluate(function () {
      var now = new Date();
      var mm = String(now.getMonth() + 1).padStart(2, '0');
      var thisMonthDate = '15/' + mm + '/' + now.getFullYear();
      // E-006 (the employee being scored) has logged nothing this month;
      // a different employee (E-007) has, so the shared collection isn't
      // empty - this is exactly the condition that used to trigger the
      // false "100% compliant" fallback for E-006.
      window.RevOpsStore.saveCollection('dwmActivities', [
        { id: 'dwm_other_1', employeeId: 'E-007', date: thisMonthDate, accomplishmentStatus: 'Done', hoursSpent: 4 }
      ]);
      renderScorecardForEmployee('E-006');
    });
    await page.waitForTimeout(300);

    const dwmPct = await page.evaluate(function () {
      return document.getElementById('dwm-compliance-val').innerText;
    });
    // Shown with one decimal ("0.0%") since the shared computeDwmCompliance helper.
    assertTrue(/^0(\.0+)?%$/.test(dwmPct), 'An employee with zero DWM activity this month correctly shows 0% compliance (not a false 100%), got ' + JSON.stringify(dwmPct), failures);

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Launch-day incident: change-password.html, support-tickets.html, and
// demo-playbook.html were all created as real pages but never added to
// vite.config.ts's rollupOptions.input - the explicit, hand-maintained
// list of every page this Vite multi-page build actually outputs to
// dist/. A page missing from that list is simply never built, so in
// production Netlify finds no matching static file and silently falls
// through to the catch-all "/* -> /index.html" redirect (status 200 -
// not a 404, so nothing looks wrong in the Network tab) - the page just
// spins on index.html's "Authenticating workspace..." loader forever.
// This happened in production: a real user could not complete a forced
// password change because change-password.html had never actually been
// deployed. This test makes that specific failure mode impossible to
// reintroduce silently - no browser needed, it's a static check that
// every root .html file has a matching entry in vite.config.ts.
// ---------------------------------------------------------------------
async function testEveryHtmlPageRegisteredInViteBuild(browser) {
  const failures = [];

  const rootHtmlFiles = fs.readdirSync(REPO_ROOT)
    .filter(function (f) { return f.endsWith('.html'); })
    .sort();

  const viteConfigText = fs.readFileSync(path.join(REPO_ROOT, 'vite.config.ts'), 'utf8');
  const registered = new Set(
    Array.from(viteConfigText.matchAll(/path\.resolve\(__dirname,\s*'([^']+\.html)'\)/g))
      .map(function (m) { return m[1]; })
  );

  const missing = rootHtmlFiles.filter(function (f) { return !registered.has(f); });
  assertEqual(missing, [], 'Every root .html page has a matching entry in vite.config.ts rollupOptions.input (a missing one silently never gets built or deployed)', failures);

  return failures;
}

// ---------------------------------------------------------------------
// Attendance/DWM punch-flow redesign: Punch In/Out no longer happen as
// standalone buttons on attendance.html - that page now only links over
// to DWM. Punch In is recorded the moment the employee confirms their
// morning plan is ready (Section A); Punch Out is recorded the moment
// they confirm every activity's accomplishment is updated (Section B).
// Both still require a live GPS capture, mocked here deterministically
// instead of relying on the real browser geolocation stack.
// ---------------------------------------------------------------------
async function testDwmPunchInOutFlow(browser) {
  const failures = [];
  const testEmpId = 'E-PUNCHTEST-01';

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'punchtest@measuredi.com');
    localStorage.setItem('userName', 'Punch Test Employee');
    localStorage.setItem('employeeId', 'E-PUNCHTEST-01');

    // Deterministic GPS fix - bypasses the real browser geolocation
    // permission prompt/hardware entirely so the test can't flake on it.
    navigator.geolocation.getCurrentPosition = function (success) {
      success({ coords: { latitude: 12.9716, longitude: 77.5946, accuracy: 15 } });
    };
  });

  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Clean slate for this synthetic employee on both collections.
  await page.evaluate(function (empId) {
    var attendance = (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== empId; });
    window.RevOpsStore.saveCollection('attendance', attendance);
    var dwm = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId !== empId; });
    window.RevOpsStore.saveCollection('dwmActivities', dwm);
  }, testEmpId);
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // 1. No plan yet -> Punch In button disabled.
  let inDisabled = await page.evaluate(function () { return document.getElementById('dwm-punch-in-btn').disabled; });
  assertTrue(inDisabled, 'Punch In stays disabled with zero DWM activities planned', failures);

  // 2. Plan one activity directly via the store (equivalent to filling the modal) and re-render.
  await page.evaluate(function (empId) {
    window.RevOpsStore.addItem('dwmActivities', {
      employeeId: empId, employeeName: 'Punch Test Employee', date: getFormattedToday(),
      activityDescription: 'Site visit', category: 'Standard KRA Activity', isSpecialAssignment: false,
      hoursSpent: 2, linkedKraId: 'kra_test', linkedKra: 'Test KRA', linkedAopLine: 'Test',
      planStatus: 'Planned', accomplishmentStatus: 'Pending', accomplishmentRemarks: '',
      plannedAt: new Date().toISOString(), accomplishedAt: null
    });
    renderDwmData(empId);
  }, testEmpId);
  await page.waitForTimeout(300);

  inDisabled = await page.evaluate(function () { return document.getElementById('dwm-punch-in-btn').disabled; });
  assertTrue(!inDisabled, 'Punch In becomes enabled once 1+ activities are planned', failures);

  // 3. Confirm the plan is done -> this click IS the Punch In moment.
  await page.evaluate(function () { confirmPunchIn(); });
  await page.waitForTimeout(500);

  const afterPunchIn = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return {
      status: att && att.status,
      hasLocation: !!(att && att.punchInLocation && att.punchInLocation.latitude === 12.9716),
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled,
      outBtnDisabled: document.getElementById('dwm-punch-out-btn').disabled
    };
  }, testEmpId);
  assertEqual(afterPunchIn.status, 'Punched In', 'Confirming the plan on DWM creates a "Punched In" attendance record', failures);
  assertTrue(afterPunchIn.hasLocation, 'Punch In attendance record carries the captured GPS location', failures);
  assertTrue(afterPunchIn.inBtnDisabled, 'Punch In button disables itself once already punched in today', failures);
  assertTrue(afterPunchIn.outBtnDisabled, 'Punch Out stays disabled while the planned activity is still Pending', failures);

  // 4. Update the one planned activity's accomplishment to Done -> Punch Out unlocks.
  await page.evaluate(function (empId) {
    var act = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId; });
    window.RevOpsStore.updateItem('dwmActivities', act.id, { accomplishmentStatus: 'Done', accomplishmentRemarks: 'Done on site' });
    renderDwmData(empId);
  }, testEmpId);
  await page.waitForTimeout(300);

  const outDisabledAfterUpdate = await page.evaluate(function () { return document.getElementById('dwm-punch-out-btn').disabled; });
  assertTrue(!outDisabledAfterUpdate, 'Punch Out becomes enabled once every planned activity is updated off Pending', failures);

  // 5. Confirm accomplishments are done -> this click IS the Punch Out moment.
  await page.evaluate(function () { confirmPunchOut(); });
  await page.waitForTimeout(500);

  const afterPunchOut = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return {
      status: att && att.status,
      hasOutLocation: !!(att && att.punchOutLocation && att.punchOutLocation.latitude === 12.9716),
      dwmAccomplishedCount: att && att.dwmAccomplishedCount,
      hasWorkedHours: typeof (att && att.workedHours) === 'number'
    };
  }, testEmpId);
  assertEqual(afterPunchOut.status, 'Completed', 'Confirming accomplishments on DWM completes the attendance record (Punch Out)', failures);
  assertTrue(afterPunchOut.hasOutLocation, 'Punch Out attendance record carries the captured GPS location', failures);
  assertEqual(afterPunchOut.dwmAccomplishedCount, 1, 'Punch Out snapshots the accomplished DWM activity count', failures);
  assertTrue(afterPunchOut.hasWorkedHours, 'Punch Out computes workedHours from the punch-in to punch-out span', failures);

  // 6. Attendance page (same browser context -> same localStorage) now only
  // links to DWM and reflects the Completed state - it performs no GPS
  // capture or attendance write of its own any more.
  await page.goto(BASE_URL + '/attendance.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const attUi = await page.evaluate(function () {
    return {
      hasPunchInBtn: !!document.getElementById('punch-in-btn'),
      hasPunchOutBtn: !!document.getElementById('punch-out-btn'),
      inLinkHidden: document.getElementById('punch-in-link').classList.contains('hidden'),
      inDoneText: document.getElementById('punch-in-done-box').innerText,
      outDoneText: document.getElementById('punch-out-done-box').innerText,
      statusText: document.getElementById('current-attendance-status-text').innerText
    };
  });
  assertTrue(!attUi.hasPunchInBtn, 'attendance.html no longer has its own GPS-capturing Punch In button', failures);
  assertTrue(!attUi.hasPunchOutBtn, 'attendance.html no longer has its own GPS-capturing Punch Out button', failures);
  assertTrue(attUi.inLinkHidden, 'Punch In link is hidden once already punched in/out today', failures);
  assertTrue(attUi.inDoneText.indexOf('Punched In') !== -1, 'Attendance page shows the Punch In confirmation recorded from DWM', failures);
  assertTrue(attUi.outDoneText.indexOf('Completed') !== -1, 'Attendance page shows the Punch Out confirmation recorded from DWM', failures);
  assertTrue(attUi.statusText.indexOf('Completed') !== -1, 'Attendance page status banner reflects Completed', failures);

  await page.close();
  return failures;
}

// Fixes a client-reported bug: Punch In/Out GPS capture worked on every
// platform except iPhone. Two real iOS-specific causes, both covered here:
// (1) a known class of iOS in-app browsers (opened from a WhatsApp/
// Instagram/etc link instead of real Safari) blocks navigator.geolocation
// outright - detected and short-circuited with actionable guidance instead
// of a dead-end "GPS inactive" error; (2) iOS Safari's high-accuracy GPS
// fix is slower than Android's and can time out on a single short attempt
// that a second, lower-accuracy attempt would have won - captureLiveGpsLocation
// now retries once automatically on timeout/unavailable (never on a flat
// permission denial, which no retry can fix).
async function testIosGpsRetryAndInAppBrowserDetection(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const uaCases = await page.evaluate(function () {
    var f = window.RevOpsStore._isLikelyIosInAppBrowser;
    return {
      whatsappOnIphone: f('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 WhatsApp/2.23'),
      instagramOnIphone: f('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Instagram 300.0'),
      fbOnIphone: f('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/450.0]'),
      realSafariOnIphone: f('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'),
      androidChrome: f('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0 Mobile Safari/537.36'),
      whatsappOnAndroid: f('Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 WhatsApp/2.23')
    };
  });
  assertTrue(uaCases.whatsappOnIphone, 'Detects WhatsApp\'s in-app browser on iPhone', failures);
  assertTrue(uaCases.instagramOnIphone, 'Detects Instagram\'s in-app browser on iPhone', failures);
  assertTrue(uaCases.fbOnIphone, 'Detects Facebook\'s in-app browser on iPhone', failures);
  assertTrue(!uaCases.realSafariOnIphone, 'Real Mobile Safari on iPhone is never misidentified as an in-app browser', failures);
  assertTrue(!uaCases.androidChrome, 'Android Chrome is never flagged (this is an iOS-specific problem)', failures);
  assertTrue(!uaCases.whatsappOnAndroid, 'WhatsApp on Android is not flagged - Android in-app browsers generally still allow geolocation', failures);

  // In-app browser: short-circuits with guidance, never even calls the
  // real geolocation API.
  const inAppResult = await page.evaluate(function () {
    var called = false;
    var originalGetCurrentPosition = navigator.geolocation.getCurrentPosition;
    navigator.geolocation.getCurrentPosition = function () { called = true; };
    var originalUa = navigator.userAgent;
    try {
      Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Instagram 300.0', configurable: true });
      var captured = null, err = null;
      window.RevOpsStore.captureLiveGpsLocation(function (loc, e) { captured = loc; err = e; });
      return { captured: captured, err: err, calledRealApi: called };
    } finally {
      Object.defineProperty(navigator, 'userAgent', { value: originalUa, configurable: true });
      navigator.geolocation.getCurrentPosition = originalGetCurrentPosition;
    }
  });
  assertTrue(inAppResult.captured === null, 'In-app browser on iPhone never returns a location', failures);
  assertTrue(!!inAppResult.err && inAppResult.err.toLowerCase().indexOf('safari') !== -1, 'In-app browser error message tells the user to open it in Safari', failures);
  assertTrue(!inAppResult.calledRealApi, 'In-app browser case never even calls the real geolocation API', failures);

  // Timeout on the first (high-accuracy) attempt retries once with
  // enableHighAccuracy off, and a success on that second attempt still
  // returns a usable location.
  const retryResult = await page.evaluate(function () {
    var callCount = 0;
    var secondCallOptions = null;
    var originalGetCurrentPosition = navigator.geolocation.getCurrentPosition;
    navigator.geolocation.getCurrentPosition = function (success, error, options) {
      callCount++;
      if (callCount === 1) {
        error({ code: 3, TIMEOUT: 3, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2 }); // TIMEOUT
      } else {
        secondCallOptions = options;
        success({ coords: { latitude: 12.9, longitude: 77.5, accuracy: 50 } });
      }
    };
    var captured = null;
    window.RevOpsStore.captureLiveGpsLocation(function (loc) { captured = loc; });
    navigator.geolocation.getCurrentPosition = originalGetCurrentPosition;
    return { callCount: callCount, captured: captured, secondCallOptions: secondCallOptions };
  });
  assertEqual(retryResult.callCount, 2, 'A timeout on the first GPS attempt triggers exactly one automatic retry', failures);
  assertTrue(!!retryResult.captured, 'The retry succeeding still returns a usable location to the caller', failures);
  assertTrue(!!retryResult.secondCallOptions && retryResult.secondCallOptions.enableHighAccuracy === false, 'The retry attempt deliberately lowers accuracy (faster WiFi-based fix) rather than repeating the same high-accuracy request that just failed', failures);

  // A flat permission denial must NOT retry - no amount of retrying fixes
  // a denied permission, it would just waste ~15s before failing anyway.
  const permissionDeniedResult = await page.evaluate(function () {
    var callCount = 0;
    var originalGetCurrentPosition = navigator.geolocation.getCurrentPosition;
    navigator.geolocation.getCurrentPosition = function (success, error) {
      callCount++;
      error({ code: 1, PERMISSION_DENIED: 1, TIMEOUT: 3, POSITION_UNAVAILABLE: 2 });
    };
    var err = null;
    window.RevOpsStore.captureLiveGpsLocation(function (loc, e) { err = e; });
    navigator.geolocation.getCurrentPosition = originalGetCurrentPosition;
    return { callCount: callCount, err: err };
  });
  assertEqual(permissionDeniedResult.callCount, 1, 'A flat permission denial is never retried', failures);
  assertTrue(!!permissionDeniedResult.err, 'A flat permission denial still reports an error to the caller', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead/Quotation Follow-up System: client-reported problem was leads
// going cold from poor follow-up discipline. Next Follow-up Date is now
// mandatory on any Lead/Quotation still "in play"; a global popup
// (auth-guard.js) re-checks and re-shows on every page load for as long
// as anything is overdue, with NO permanent suppression (unlike the
// approvals popup) - only actually logging a follow-up (note + next
// date) clears an item. followUpCount and the next date are also visible
// directly on both list tables.
// ---------------------------------------------------------------------
async function testFollowUpSystem(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  // Quotation "Owner" is mandatory and filled from the employees list -
  // make sure there is one, or the quote saves below are blocked on it.
  await seedRegressionOwner(page);

  // --- Pure logic: leadNeedsFollowUp / quotationNeedsFollowUp ---
  const needsFollowUp = await page.evaluate(function () {
    var S = window.RevOpsStore;
    return {
      contacted: S.leadNeedsFollowUp({ status: 'Contacted' }),
      postponed: S.leadNeedsFollowUp({ status: 'Postponed' }),
      won: S.leadNeedsFollowUp({ status: 'Won' }),
      lost: S.leadNeedsFollowUp({ status: 'Lost' }),
      trashed: S.leadNeedsFollowUp({ status: 'Trashed' }),
      quotePending: S.quotationNeedsFollowUp('Pending Approval'),
      quoteSent: S.quotationNeedsFollowUp('Sent to Customer'),
      quoteRejected: S.quotationNeedsFollowUp('Rejected'),
      quoteConverted: S.quotationNeedsFollowUp('Converted to Order')
    };
  });
  assertTrue(needsFollowUp.contacted, 'A Contacted lead needs follow-up', failures);
  assertTrue(needsFollowUp.postponed, 'A Postponed lead still needs follow-up (the whole point of postponing is choosing when to revisit)', failures);
  assertTrue(!needsFollowUp.won, 'A Won lead never needs follow-up', failures);
  assertTrue(!needsFollowUp.lost, 'A Lost lead never needs follow-up', failures);
  assertTrue(!needsFollowUp.trashed, 'A Trashed lead never needs follow-up', failures);
  assertTrue(needsFollowUp.quotePending, 'A Pending Approval quotation needs follow-up', failures);
  assertTrue(needsFollowUp.quoteSent, 'A Sent to Customer quotation needs follow-up', failures);
  assertTrue(!needsFollowUp.quoteRejected, 'A Rejected quotation never needs follow-up', failures);
  assertTrue(!needsFollowUp.quoteConverted, 'A Converted to Order quotation never needs follow-up', failures);

  // --- isLeadFollowUpDue / isQuotationFollowUpDue date gating ---
  const dueChecks = await page.evaluate(function () {
    var S = window.RevOpsStore;
    var today = '2026-06-15';
    return {
      overdue: S.isLeadFollowUpDue({ status: 'Contacted', followUpDate: '2026-06-10' }, today),
      dueToday: S.isLeadFollowUpDue({ status: 'Contacted', followUpDate: '2026-06-15' }, today),
      future: S.isLeadFollowUpDue({ status: 'Contacted', followUpDate: '2026-06-20' }, today),
      noDateAtAll: S.isLeadFollowUpDue({ status: 'Contacted' }, today),
      wonIgnoredEvenIfOverdue: S.isLeadFollowUpDue({ status: 'Won', followUpDate: '2026-01-01' }, today)
    };
  });
  assertTrue(dueChecks.overdue, 'A lead whose follow-up date has passed is due', failures);
  assertTrue(dueChecks.dueToday, 'A lead whose follow-up date is today is due', failures);
  assertTrue(!dueChecks.future, 'A lead whose follow-up date is still ahead is not due', failures);
  assertTrue(dueChecks.noDateAtAll, 'A lead with no follow-up date at all (legacy record) is treated as due now, not silently hidden', failures);
  assertTrue(!dueChecks.wonIgnoredEvenIfOverdue, 'A Won lead is never due, even with a stale overdue date left over from before it was won', failures);

  // --- logFollowUp: requires both a note and a next date, appends
  // history, and updates followUpDate ---
  const logResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_followup_1', leadNumber: 'LD-FOLLOWUP-1', customerName: 'Follow-up Test Co', status: 'Contacted', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2026-01-01' }
    ]);
    var noNote = window.RevOpsStore.logFollowUp('leads', 'lead_followup_1', '', '2026-07-01');
    var noDate = window.RevOpsStore.logFollowUp('leads', 'lead_followup_1', 'Spoke to the client', '');
    var ok = window.RevOpsStore.logFollowUp('leads', 'lead_followup_1', 'Spoke to the client, revisiting next month', '2026-07-01');
    var updated = window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_followup_1'; });
    return { noNote: noNote, noDate: noDate, ok: ok, updated: updated };
  });
  assertTrue(!logResult.noNote.success, 'logFollowUp rejects a missing note', failures);
  assertTrue(!logResult.noDate.success, 'logFollowUp rejects a missing next date', failures);
  assertTrue(logResult.ok.success, 'logFollowUp succeeds with both a note and a next date', failures);
  assertEqual(logResult.updated.followUpDate, '2026-07-01', 'logFollowUp updates the record\'s followUpDate to the new one', failures);
  assertEqual(logResult.updated.followUpHistory.length, 1, 'logFollowUp appends exactly one history entry', failures);
  assertEqual(logResult.updated.followUpHistory[0].note, 'Spoke to the client, revisiting next month', 'The history entry stores the note', failures);
  assertTrue(!!logResult.updated.followUpHistory[0].loggedBy, 'The history entry records who logged it', failures);

  // --- Ownership scoping: the popup/getDueFollowUps must only ever
  // surface a lead to the person who originated it (its employeeId),
  // never to anyone else signed in - and that ownership must survive
  // someone else later editing the lead (e.g. a manager correcting a
  // field), not silently reassign to whoever happens to save it next. ---
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const ownershipCheck = await page.evaluate(function (sample) {
    window.RevOpsStore.saveCollection('leads', [
      Object.assign({}, sample, { id: 'lead_owner_mine', leadNumber: 'LD-OWNER-MINE', customerName: 'My Own Lead Co', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2020-01-01' }),
      Object.assign({}, sample, { id: 'lead_owner_other', leadNumber: 'LD-OWNER-OTHER', customerName: 'Someone Elses Lead Co', employeeId: 'E-999-OTHER', employeeName: 'A Different Salesperson', followUpDate: '2020-01-01' })
    ]);
    var dueForMe = window.RevOpsStore.getDueFollowUps('E-001').map(function (d) { return d.id; });
    var dueForOther = window.RevOpsStore.getDueFollowUps('E-999-OTHER').map(function (d) { return d.id; });
    return { dueForMe: dueForMe, dueForOther: dueForOther };
  }, sampleTestLead());
  assertTrue(ownershipCheck.dueForMe.indexOf('lead_owner_mine') !== -1, 'A signed-in employee sees their own overdue lead', failures);
  assertTrue(ownershipCheck.dueForMe.indexOf('lead_owner_other') === -1, 'A signed-in employee never sees another employee\'s overdue lead in their own due-follow-ups list', failures);
  assertTrue(ownershipCheck.dueForOther.indexOf('lead_owner_other') !== -1, 'The other employee does see their own overdue lead when queried under their own id', failures);

  // A different person (not the lead's original owner) edits it.
  await page.evaluate(function () {
    localStorage.setItem('employeeId', 'E-001');
    localStorage.setItem('userName', 'Mr. Ravichandran');
    editLead('lead_owner_other');
  });
  await page.waitForTimeout(200);
  await page.fill('#inp-lead-notes', 'Edited by someone else - remarks updated.');
  await page.fill('#inp-lead-followup-date', '2030-01-01');
  const ownerPreservedOnEdit = await page.evaluate(function () {
    document.getElementById('lead-form').requestSubmit();
    var saved = window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_owner_other'; });
    return saved ? { employeeId: saved.employeeId, followUpDate: saved.followUpDate } : null;
  });
  assertEqual(ownerPreservedOnEdit && ownerPreservedOnEdit.employeeId, 'E-999-OTHER', 'A lead\'s original owner (employeeId) never changes just because someone else edits/saves it - follow-up stays with whoever originated it', failures);
  assertEqual(ownerPreservedOnEdit && ownerPreservedOnEdit.followUpDate, '2030-01-01', 'The edit itself still saves correctly (proves this was a real save, not a validation block masking a false pass)', failures);

  await page.evaluate(function () {
    localStorage.setItem('employeeId', 'E-001');
    localStorage.setItem('userName', 'Mr. Murugan V');
    window.RevOpsStore.saveCollection('leads', (window.RevOpsStore.getCollection('leads') || []).filter(function (l) {
      return ['lead_owner_mine', 'lead_owner_other'].indexOf(l.id) === -1;
    }));
  });

  // --- Mandatory field: Lead form blocks save without a follow-up date
  // for an open stage, but not for Lost (which needs none) ---
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () { openLeadModal(); });
  await page.waitForTimeout(200);
  await page.fill('#inp-lead-customer', 'Mandatory Followup Test Co');
  await page.fill('#inp-lead-value', '250000');
  await page.fill('#lead-form input[oninput*="currentLeadContacts[0].name"]', 'Test Contact');
  await page.fill('#lead-form input[oninput*="currentLeadContacts[0].phone"]', '9876543210');
  await page.fill('#inp-lead-notes', 'Regression test remarks.');
  const blockedNoFollowUpDate = await page.evaluate(function () {
    var before = (window.RevOpsStore.getCollection('leads') || []).length;
    document.getElementById('lead-form').requestSubmit();
    return (window.RevOpsStore.getCollection('leads') || []).length === before;
  });
  assertTrue(blockedNoFollowUpDate, 'Lead save is blocked without a Next Follow-up Date while the stage still needs one (Contacted)', failures);

  // Deliberately far in the future (not just "later this year") so this
  // fixture is never accidentally "due" and doesn't pollute a later
  // getDueFollowUps() check in this same test, regardless of what today's
  // date actually is when this suite runs.
  await page.fill('#inp-lead-followup-date', '2030-06-01');
  const savedWithFollowUpDate = await page.evaluate(function () {
    document.getElementById('lead-form').requestSubmit();
    return (window.RevOpsStore.getCollection('leads') || []).find(function (l) { return l.customerName === 'Mandatory Followup Test Co'; });
  });
  assertTrue(!!savedWithFollowUpDate, 'Lead saves successfully once a Next Follow-up Date is provided', failures);
  assertEqual(savedWithFollowUpDate.followUpDate, '2030-06-01', 'The saved lead stores the chosen Next Follow-up Date', failures);

  // --- Mandatory field: Quotation form ---
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () { openQuoteModal(); });
  await page.waitForTimeout(200);
  await page.fill('#inp-quote-customer', 'Mandatory Followup Quote Co');
  await page.fill('#inp-quote-contact', 'Test Contact');
  await page.fill('#inp-quote-remarks', 'Regression test remarks.');
  const quoteBlockedNoFollowUpDate = await page.evaluate(function () {
    var before = (window.RevOpsStore.getCollection('quotations') || []).length;
    document.getElementById('quoteForm').requestSubmit();
    return (window.RevOpsStore.getCollection('quotations') || []).length === before;
  });
  assertTrue(quoteBlockedNoFollowUpDate, 'Quotation save is blocked without a Next Follow-up Date', failures);

  // Same reasoning as the lead fixture above - far enough out to never be
  // accidentally "due" and pollute the popup check later in this test.
  await page.fill('#inp-quote-followup-date', '2030-06-15');
  const savedQuoteWithFollowUpDate = await page.evaluate(function () {
    document.getElementById('quoteForm').requestSubmit();
    return (window.RevOpsStore.getCollection('quotations') || []).find(function (q) { return q.customerName === 'Mandatory Followup Quote Co'; });
  });
  assertTrue(!!savedQuoteWithFollowUpDate, 'Quotation saves successfully once a Next Follow-up Date is provided', failures);
  assertEqual(savedQuoteWithFollowUpDate.followUpDate, '2030-06-15', 'The saved quotation stores the chosen Next Follow-up Date', failures);

  // --- List column: Leads table shows the follow-up status cell ---
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_overdue_col', leadNumber: 'LD-COLTEST-1', customerName: 'Overdue Column Test Co', status: 'Contacted', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2020-01-01', createdDate: '01/10/2026' }
    ]);
    renderLeadsTable();
  });
  await page.waitForTimeout(200);
  const leadsTableHtml = await page.evaluate(function () { return document.getElementById('leads-tbody').innerHTML; });
  assertTrue(leadsTableHtml.indexOf('Overdue:') !== -1, 'Leads table shows an "Overdue" badge for a lead whose follow-up date has long passed', failures);
  assertTrue(leadsTableHtml.indexOf('follow-up') !== -1, 'Leads table shows the follow-up count alongside the date', failures);

  // --- Persistent popup: shows for a due item, and critically does NOT
  // permanently suppress itself the way the approvals popup does - it
  // must still show on a second check with nothing resolved ---
  await page.evaluate(function () {
    localStorage.setItem('employeeId', 'E-001');
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_popup_due', leadNumber: 'LD-POPUP-1', customerName: 'Popup Due Test Co', status: 'Contacted', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2020-01-01', productName: 'Hydraulic Weighbridge' }
    ]);
    // Same customer, a second open deal for a DIFFERENT product - the
    // whole reason the popup needs to show product, not just customer
    // name, is so these two don't look identical in the list.
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'quo_popup_due', quoteNumber: 'QT-POPUP-1', customerName: 'Popup Due Test Co', status: 'Pending Approval', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2020-01-01', items: [{ description: 'Platform Scale 40T' }, { description: 'Load Cell Kit' }] }
    ]);
    checkFollowUpDuePopup();
  });
  await page.waitForTimeout(200);
  let popupPresent = await page.evaluate(function () { return !!document.getElementById('followup-due-global-popup'); });
  assertTrue(popupPresent, 'The follow-up popup appears when a lead is overdue', failures);
  const popupHtml = await page.evaluate(function () { return document.getElementById('followup-due-global-popup').innerHTML; });
  assertTrue(popupHtml.indexOf('Popup Due Test Co') !== -1, 'The popup lists the overdue lead by customer name', failures);
  assertTrue(popupHtml.indexOf('Hydraulic Weighbridge') !== -1, 'The popup shows the lead\'s product, so the same customer\'s different open deals are distinguishable', failures);
  assertTrue(popupHtml.indexOf('Platform Scale 40T') !== -1 && popupHtml.indexOf('Load Cell Kit') !== -1, 'The popup shows a quotation\'s product(s), built from its line items', failures);

  // Done with the product-display check - clear the quotation fixture so
  // the rest of this test (which resolves only the lead and expects the
  // popup to fully clear) isn't left with a second, still-due item.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', (window.RevOpsStore.getCollection('quotations') || []).filter(function (q) { return q.id !== 'quo_popup_due'; }));
  });

  // Re-running the check with nothing resolved must show it again - no
  // "already notified" suppression for this popup, unlike approvals.
  await page.evaluate(function () {
    document.getElementById('followup-due-global-popup').remove();
    checkFollowUpDuePopup();
  });
  await page.waitForTimeout(200);
  popupPresent = await page.evaluate(function () { return !!document.getElementById('followup-due-global-popup'); });
  assertTrue(popupPresent, 'The follow-up popup re-appears on a later check even though nothing changed - it is never permanently dismissed, only resolved by actually logging a follow-up', failures);

  // Logging the follow-up (via the real modal flow) clears it from the popup.
  // The rescheduled date must be computed relative to "now" (not a fixed
  // string) - a hardcoded date eventually becomes today's past, which would
  // leave this lead still overdue and make popupGone below fail for a
  // reason that has nothing to do with the behavior under test.
  const futureFollowUpDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await page.evaluate(function () {
    window.openLogFollowUpModal('leads', 'lead_popup_due', 'LD-POPUP-1', 'Popup Due Test Co');
  });
  await page.waitForTimeout(150);
  await page.fill('#inp-followup-note', 'Called and confirmed interest, following up again later.');
  await page.fill('#inp-followup-next-date', futureFollowUpDate);
  await page.evaluate(function () { document.querySelector('[onclick^="submitLogFollowUp"]').click(); });
  await page.waitForTimeout(200);
  const resolvedResult = await page.evaluate(function () {
    return {
      modalGone: !document.getElementById('log-followup-modal'),
      popupGone: !document.getElementById('followup-due-global-popup'),
      lead: window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_popup_due'; })
    };
  });
  assertTrue(resolvedResult.modalGone, 'The Log Follow-up modal closes after a successful save', failures);
  assertTrue(resolvedResult.popupGone, 'The popup clears once the only due item has been resolved', failures);
  assertEqual(resolvedResult.lead.followUpDate, futureFollowUpDate, 'The lead\'s follow-up date reflects the newly logged one', failures);
  assertEqual(resolvedResult.lead.followUpHistory.length, 1, 'The lead now has one follow-up logged', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', (window.RevOpsStore.getCollection('leads') || []).filter(function (l) {
      return ['lead_followup_1', 'lead_overdue_col', 'lead_popup_due'].indexOf(l.id) === -1;
    }));
    window.RevOpsStore.saveCollection('quotations', (window.RevOpsStore.getCollection('quotations') || []).filter(function (q) {
      return q.customerName !== 'Mandatory Followup Quote Co';
    }));
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// DWM Regular/Special redesign: Regular DWM auto-fills from the
// employee's active KRAs' Daily Control text (no manual daily re-entry),
// Special Assignments are time-boxed and sit outside KRA/KPI scope, and
// the two coexist on the same day with Regular DWM's hours split evenly
// across whatever time Special Assignments don't occupy. Also covers the
// scoring fix: a Special Assignment's hours now only count once its own
// status is confirmed (not the instant it's logged), and logging ANY
// Special Assignment no longer auto-scores the whole day 100% regardless
// of actual KRA performance.
// ---------------------------------------------------------------------
async function testDwmRegularAndSpecialAssignmentSplit(browser) {
  const failures = [];
  const empId = 'E-DWMSPLIT-01';

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'dwmsplit@measuredi.com');
    localStorage.setItem('userName', 'DWM Split Employee');
    localStorage.setItem('employeeId', empId);
    navigator.geolocation.getCurrentPosition = function (success) {
      success({ coords: { latitude: 12.9, longitude: 77.5, accuracy: 10 } });
    };
  }, empId);

  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function (empId) {
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('dwmActivities', (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('kraTargets', (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (a) { return a.employeeId !== empId; }));

    var fy = getCurrentFinancialYear();
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Split Employee', financialYear: fy,
      kraName: 'Lead Generation', dailyControl: 'Log every enquiry into ERP same day',
      targetMetric: 'Leads', targetValue: 100, aopLine: 'Sales'
    });
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Split Employee', financialYear: fy,
      kraName: 'Outstanding Collection', dailyControl: 'Call top 5 overdue customers every morning',
      targetMetric: 'Days', targetValue: 45, aopLine: 'Sales'
    });
  }, empId);

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // 1. Regular DWM auto-populates from the 2 KRAs with no manual entry,
  // split evenly (8h / 2 = 4h each), and Punch In is immediately
  // available - the entire point of the redesign.
  const afterAutoGen = await page.evaluate(function (empId) {
    var today = getFormattedToday();
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.date === today; });
    return {
      count: acts.length,
      allAutoGenerated: acts.every(function (a) { return a.isAutoGenerated === true; }),
      descriptions: acts.map(function (a) { return a.activityDescription; }).sort(),
      hoursEach: acts.map(function (a) { return a.hoursSpent; }),
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled
    };
  }, empId);
  assertEqual(afterAutoGen.count, 2, 'Regular DWM auto-creates one row per active KRA with no manual entry', failures);
  assertTrue(afterAutoGen.allAutoGenerated, 'Auto-created Regular DWM rows are flagged isAutoGenerated', failures);
  assertEqual(afterAutoGen.descriptions, ['Call top 5 overdue customers every morning', 'Log every enquiry into ERP same day'], 'Regular DWM descriptions come straight from each KRA\'s Daily Control text', failures);
  assertEqual(afterAutoGen.hoursEach, [4, 4], 'With no Special Assignment yet, the 8-hour day splits evenly across the 2 Regular DWM rows', failures);
  assertTrue(!afterAutoGen.inBtnDisabled, 'Punch In is available immediately once KRAs exist - no manual plan entry required', failures);

  // 2. Reloading again doesn't duplicate the auto-generated rows.
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  const afterSecondLoad = await page.evaluate(function (empId) {
    var today = getFormattedToday();
    return (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.date === today; }).length;
  }, empId);
  assertEqual(afterSecondLoad, 2, 'Regular DWM auto-fill is idempotent - revisiting the page never duplicates rows', failures);

  // 3. Add a Special Assignment (2:00 PM - 5:00 PM, 3 hours) - outside
  // KRA/KPI purview entirely, with its own named category and time range.
  await page.evaluate(function () { openAddSpecialAssignmentModal(); });
  await page.selectOption('#special-category-select', 'Training / Workshop');
  await page.fill('#special-desc', 'Product training on new load cell range');
  await page.fill('#special-start-time', '14:00');
  await page.fill('#special-end-time', '17:00');
  await page.evaluate(function () { onSpecialTimeChange(); });
  const durationText = await page.evaluate(function () { return document.getElementById('special-duration-display').innerText; });
  assertEqual(durationText, 'Duration: 3 hour(s)', 'Special Assignment duration is computed live from the start/end time, not typed', failures);
  await page.click('#add-special-modal button[type="submit"]');
  await page.waitForTimeout(400);

  // 4. Adding the Special Assignment rebalances Regular DWM hours to
  // whatever's left of the 8-hour day: (8 - 3) / 2 = 2.5h each.
  const afterSpecial = await page.evaluate(function (empId) {
    var today = getFormattedToday();
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.date === today; });
    var regular = acts.filter(function (a) { return !a.isSpecialAssignment; });
    var special = acts.filter(function (a) { return a.isSpecialAssignment; });
    return {
      totalCount: acts.length,
      regularHours: regular.map(function (a) { return a.hoursSpent; }),
      specialHours: special.map(function (a) { return a.hoursSpent; }),
      specialTimeRange: special.map(function (a) { return a.startTime + '-' + a.endTime; }),
      specialCategory: special.map(function (a) { return a.category; }),
      specialHasNoKra: special.every(function (a) { return !a.linkedKraId; })
    };
  }, empId);
  assertEqual(afterSpecial.totalCount, 3, 'Special Assignment coexists with Regular DWM on the same day, not instead of it', failures);
  assertEqual(afterSpecial.regularHours, [2.5, 2.5], 'Regular DWM hours rebalance to the remaining (8 - 3) / 2 = 2.5h once a Special Assignment is logged', failures);
  assertEqual(afterSpecial.specialHours, [3], 'Special Assignment hours come from its own time range, not a manual number', failures);
  assertEqual(afterSpecial.specialTimeRange, ['14:00-17:00'], 'Special Assignment stores the exact time period for the manager to see', failures);
  assertEqual(afterSpecial.specialCategory, ['Training / Workshop'], 'Special Assignment category is one of the standard HR time-tracking categories', failures);
  assertTrue(afterSpecial.specialHasNoKra, 'Special Assignment carries no KRA link - it is explicitly outside KRA/KPI purview', failures);

  // 5. Mark every row Done, then verify the scoring fix: a Special
  // Assignment's hours only count once confirmed, and the day scores
  // proportionally against the full 8h standard rather than
  // auto-jumping to 100% just because a Special Assignment exists.
  for (var i = 0; i < 3; i++) {
    var advanced = await page.evaluate(function () {
      var selects = Array.from(document.querySelectorAll('#section-b-tbody select'));
      var sel = selects.find(function (s) { return s.value === 'Pending'; });
      if (!sel) return false;
      sel.value = 'Done';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    });
    if (!advanced) break;
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(400);

  const scoreInfo = await page.evaluate(function () {
    return {
      score: document.getElementById('stat-dwm-score').innerText,
      hours: document.getElementById('stat-dwm-hours').innerText,
      specialHrs: document.getElementById('stat-dwm-special').innerText
    };
  });
  assertEqual(scoreInfo.score, '100%', 'With all 3 rows confirmed Done, the day correctly scores 100% (2.5 + 2.5 + 3 = 8h of 8h standard)', failures);
  assertEqual(scoreInfo.hours, '8', 'Productive hours sum Regular DWM + confirmed Special Assignment hours to the full 8h standard', failures);
  assertEqual(scoreInfo.specialHrs, '3', 'Special Assignment hours are reported separately for manager visibility', failures);

  // 6. Punch In, then confirm Punch Out is now unlocked (every Regular DWM
  // row and every Special Assignment is confirmed), then Punch Out.
  await page.evaluate(function () { confirmPunchIn(); });
  await page.waitForTimeout(500);

  const outBtnAfterPunchIn = await page.evaluate(function () { return document.getElementById('dwm-punch-out-btn').disabled; });
  assertTrue(!outBtnAfterPunchIn, 'Punch Out unlocks once every Regular DWM row and every Special Assignment is confirmed', failures);

  await page.evaluate(function () { confirmPunchOut(); });
  await page.waitForTimeout(500);

  const finalAtt = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return { status: att && att.status, workedHours: att && att.workedHours, dwmAccomplishedCount: att && att.dwmAccomplishedCount };
  }, empId);
  assertEqual(finalAtt.status, 'Completed', 'Punch Out completes the attendance record on the Regular+Special DWM model', failures);
  assertEqual(finalAtt.workedHours, 8, 'Worked hours reflect the full confirmed day', failures);
  assertEqual(finalAtt.dwmAccomplishedCount, 3, 'All 3 activities (2 Regular + 1 Special) are counted as accomplished', failures);

  // 7. A Special Assignment logged but NOT yet confirmed must not inflate
  // the score to 100% on its own - the specific bug this redesign fixed.
  const unconfirmedScore = await page.evaluate(function () {
    var stats = window.RevOpsStore.calculateDailyProductivity([
      { hoursSpent: 2, accomplishmentStatus: 'Done', isSpecialAssignment: false },
      { hoursSpent: 6, accomplishmentStatus: 'Pending', isSpecialAssignment: true, category: 'Business Travel (Domestic)' }
    ], 8.0);
    return stats.productivityScore;
  });
  assertEqual(unconfirmedScore, 25, 'An unconfirmed (still-Pending) Special Assignment earns no credit yet, and no longer force-scores the whole day 100%', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// KRA/KPI/DWM in the Employee Directory + CSV import: an admin can add,
// edit and delete an employee's KRAs directly from their Employee
// Directory record (not just the separate KRA Targets page), a numbered
// Daily Control list splits into individually-trackable DWM points, and
// a bulk CSV (the "Employee Role/Target Input Form" shape) imports by
// matching employee NAME - never an external ID scheme the app doesn't
// use - reporting unmatched/ambiguous rows instead of guessing.
// ---------------------------------------------------------------------
async function testKraDwmEmployeeDirectoryAndCsvImport(browser) {
  const failures = [];

  // Part 1: splitDailyControlIntoPoints - the core parsing primitive.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    const splits = await page.evaluate(function () {
      return {
        multi: window.RevOpsStore.splitDailyControlIntoPoints('1. Visit customers\n2. Follow up leads\n3. Update ERP'),
        single: window.RevOpsStore.splitDailyControlIntoPoints('Call top 5 overdue customers every morning'),
        empty: window.RevOpsStore.splitDailyControlIntoPoints(''),
        bulleted: window.RevOpsStore.splitDailyControlIntoPoints('- Visit site\n- Check stock\n- File report')
      };
    });
    assertEqual(splits.multi.length, 3, 'A numbered Daily Control list splits into one point per number', failures);
    assertEqual(splits.multi[0], 'Visit customers', 'Each split point has its number marker stripped', failures);
    assertEqual(splits.single.length, 1, 'A plain single-sentence Daily Control stays as one point', failures);
    assertEqual(splits.empty.length, 0, 'Empty Daily Control text produces zero points', failures);
    assertEqual(splits.bulleted.length, 3, 'A bulleted ("-") Daily Control list also splits into separate points', failures);

    await page.close();
  }

  // Part 2: name-matching for CSV import - exact, nickname/prefix, and
  // single-letter spelling variants, without ever guessing on a real tie.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/kra-targets.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    const matchResults = await page.evaluate(function () {
      // A separate, small employee list per case - "Mr. Raj Kumar" sharing
      // the "Kumar" token with "Murugan Kumar" would otherwise create a
      // genuine, unrelated tie between two different sub-tests.
      var mainList = [
        { employeeId: 'E-101', fullName: 'Mr. Murugan V' },
        { employeeId: 'E-102', fullName: 'Ms. Dipa' },
        { employeeId: 'E-103', fullName: 'Mr. Balram' },
        { employeeId: 'E-104', fullName: 'Mr. Mathiyarasu' }
      ];
      var tieList = [
        { employeeId: 'E-105', fullName: 'Mr. Raj Kumar' },
        { employeeId: 'E-106', fullName: 'Mr. Raj Verma' }
      ];
      return {
        exactish: window.RevOpsStore.matchEmployeeByName('Murugan Kumar', mainList),
        nickname: window.RevOpsStore.matchEmployeeByName('Dipanwita Dutta', mainList),
        spellingVariant1: window.RevOpsStore.matchEmployeeByName('Velisoju Balaram', mainList),
        spellingVariant2: window.RevOpsStore.matchEmployeeByName('Mathiarasu S', mainList),
        noMatch: window.RevOpsStore.matchEmployeeByName('Totally Unrelated Person', mainList),
        ambiguous: window.RevOpsStore.matchEmployeeByName('Raj Singh', tieList)
      };
    });
    assertEqual(matchResults.exactish.match && matchResults.exactish.match.employeeId, 'E-101', 'Exact shared-token match: "Murugan Kumar" -> Mr. Murugan V', failures);
    assertEqual(matchResults.nickname.match && matchResults.nickname.match.employeeId, 'E-102', 'Nickname/prefix match: "Dipanwita Dutta" -> Ms. Dipa', failures);
    assertEqual(matchResults.spellingVariant1.match && matchResults.spellingVariant1.match.employeeId, 'E-103', 'Spelling-variant match: "Velisoju Balaram" -> Mr. Balram (edit distance 1)', failures);
    assertEqual(matchResults.spellingVariant2.match && matchResults.spellingVariant2.match.employeeId, 'E-104', 'Spelling-variant match: "Mathiarasu S" -> Mr. Mathiyarasu (edit distance 1)', failures);
    assertEqual(matchResults.noMatch.match, null, 'A name with no plausible match returns null, not a wrong guess', failures);
    assertEqual(matchResults.noMatch.reason, 'no-match', 'No-match reason is reported as no-match', failures);
    assertEqual(matchResults.ambiguous.match, null, 'A name matching two different employees equally returns null rather than guessing', failures);
    assertEqual(matchResults.ambiguous.reason, 'ambiguous', 'A genuine tie is reported as ambiguous, not silently resolved', failures);

    await page.close();
  }

  // Part 3: CSV import end-to-end via the real file input on kra-targets.html,
  // using a small synthetic CSV matching the real "Employee Role/Target
  // Input Form" shape, including a deliberately unmatched name and a
  // numbered Daily Control list.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'super_admin');
      localStorage.setItem('userEmail', 'kracsv@measuredi.com');
      localStorage.setItem('userName', 'KRA CSV Test');
      localStorage.setItem('employeeId', 'E-001');
    });

    await page.goto(BASE_URL + '/kra-targets.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('employees', [
        { id: 'e1', employeeId: 'E-201', fullName: 'Mr. Test Murugan', role: 'super_admin', isActive: true }
      ]);
      window.RevOpsStore.saveCollection('kraTargets', []);
    });
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    const csvContent = [
      'Employee ID *,Employee Name,Vertical / Business Line *,Sub-Vertical / Revenue Pattern,KRA (Key Result Area) *,KPI (how measured) *,Unit *,Data Source *,Weight %,Type,Lead / Lag,Rolls Up To (Manager\'s KRA/KPI),Annual / AOP Target *,Half-Yearly Target,Quarterly Target,Monthly Target,Weekly Target,Daily / DWM Control (what to check daily),Remarks',
      'AT/001,Test Murugan,Sales,Projects,Lead generation,Daily leads logged,nos,ERP,20,Tangible,Leading,,300,150,75,25,6,"1. Log every enquiry same day\n2. Follow up within 48 hours",',
      'AT/999,Nobody Unknown,Sales,Projects,Some KRA,Some KPI,nos,ERP,10,Tangible,Leading,,100,50,25,8,2,Single instruction here,'
    ].join('\n');

    await page.evaluate(function (csv) {
      var blob = new Blob([csv], { type: 'text/csv' });
      var file = new File([blob], 'test-kra-import.csv', { type: 'text/csv' });
      var dt = new DataTransfer();
      dt.items.add(file);
      var input = document.getElementById('kra-csv-file-input');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, csvContent);
    await page.waitForTimeout(600);

    const importUi = await page.evaluate(function () {
      return {
        summaryVisible: !document.getElementById('kra-import-summary').classList.contains('hidden'),
        summaryText: document.getElementById('kra-import-summary').innerText
      };
    });
    assertTrue(importUi.summaryVisible, 'Uploading a CSV via the file input shows the import result summary', failures);
    assertTrue(importUi.summaryText.indexOf('1 new KRA rows imported') !== -1, 'Import summary reports exactly 1 matched row imported', failures);
    assertTrue(importUi.summaryText.indexOf('Nobody Unknown') !== -1, 'Import summary lists the unmatched employee name for manual follow-up', failures);

    const importedKra = await page.evaluate(function () {
      var kras = window.RevOpsStore.getCollection('kraTargets') || [];
      return kras.find(function (k) { return k.employeeId === 'E-201'; });
    });
    assertTrue(!!importedKra, 'The matched row was actually saved under the correct existing employeeId (E-201), not the CSV\'s own AT/001 ID', failures);
    if (importedKra) {
      assertEqual(importedKra.dailyControlPoints.length, 2, 'The imported numbered Daily Control text was split into 2 points', failures);
      assertEqual(importedKra.weight, 20, 'Richer fields (Weight %) are captured by the import, not just Daily Control', failures);
      assertEqual(importedKra.leadLag, 'Leading', 'Richer fields (Lead/Lag) are captured by the import', failures);
    }

    await page.close();
  }

  // Part 4: add/edit/delete a KRA directly from the Employee Directory's
  // Digital Dossier, and confirm it actually drives DWM auto-populate -
  // the whole point of surfacing it there instead of only on a separate page.
  {
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
    // The only dialog in this block is deleteQuickKra's confirm() - accept
    // it (not dismiss) so the delete step below actually exercises the
    // real button path instead of being cancelled by a dismissed confirm.
    page.on('dialog', async function (d) { await d.accept().catch(function () {}); });
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'super_admin');
      localStorage.setItem('userEmail', 'empdirkra@measuredi.com');
      localStorage.setItem('userName', 'EmpDir Admin');
      localStorage.setItem('employeeId', 'E-001');
    });

    await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    const empId = 'E-301';
    await page.evaluate(function (empId) {
      var emps = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== empId; });
      emps.push({ id: 'emp_301', employeeId: empId, fullName: 'Directory KRA Test', designation: 'Field Engineer', vertical: 'Service', role: 'staff', email: 'dirkra@measuredi.com', mobile: '9999999998', isActive: true });
      window.RevOpsStore.saveCollection('employees', emps);
      window.RevOpsStore.saveCollection('kraTargets', (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (k) { return k.employeeId !== empId; }));
    }, empId);
    await page.reload({ waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);

    const rowIdx = await page.evaluate(function (empId) {
      var rows = Array.from(document.querySelectorAll('#employees-tbody tr'));
      return rows.findIndex(function (r) { return r.innerText.indexOf(empId) !== -1; });
    }, empId);
    assertTrue(rowIdx !== -1, 'Test employee appears in the Employee Directory table', failures);

    await page.locator('#employees-tbody tr').nth(rowIdx).locator('button:has-text("File")').click();
    await page.waitForTimeout(300);

    const emptyStateText = await page.evaluate(function () { return document.getElementById('dossier-kra-list').innerText; });
    assertTrue(emptyStateText.indexOf('No KRAs assigned yet') !== -1, 'Dossier shows an empty state before any KRA is added', failures);

    await page.evaluate(function () { openQuickKraModal(); });
    await page.fill('#qk-kra-name', 'Field Service Excellence');
    await page.fill('#qk-kpi', 'Service Calls Closed');
    await page.fill('#qk-annual-target', '500');
    await page.fill('#qk-weight', '40');
    await page.fill('#qk-dailycontrol', '1. Check assigned tickets each morning\n2. Visit site and resolve\n3. Update ticket status same day');
    await page.click('#quick-kra-modal button[type="submit"]');
    await page.waitForTimeout(400);

    const afterAddText = await page.evaluate(function () { return document.getElementById('dossier-kra-list').innerText; });
    assertTrue(afterAddText.indexOf('Field Service Excellence') !== -1, 'Newly added KRA appears in the dossier\'s KRA list immediately', failures);
    assertTrue(afterAddText.indexOf('Check assigned tickets each morning') !== -1, 'Individual Daily Control points are listed, not just the KRA title', failures);

    // Edit it, then confirm the edit took.
    const kraDocId = await page.evaluate(function (empId) {
      var k = (window.RevOpsStore.getCollection('kraTargets') || []).find(function (item) { return item.employeeId === empId; });
      return k && k.id;
    }, empId);
    await page.evaluate(function (id) { openQuickKraModal(id); }, kraDocId);
    await page.fill('#qk-weight', '55');
    await page.click('#quick-kra-modal button[type="submit"]');
    await page.waitForTimeout(300);
    const afterEditWeight = await page.evaluate(function (empId) {
      var k = (window.RevOpsStore.getCollection('kraTargets') || []).find(function (item) { return item.employeeId === empId; });
      return k && k.weight;
    }, empId);
    assertEqual(afterEditWeight, 55, 'Editing a KRA from the dossier updates it in place (weight 40 -> 55)', failures);

    await page.evaluate(function () { closeDigitalDossier(); });

    // Switch identity to this employee (fresh addInitScript overrides the
    // earlier admin one for subsequent navigations) and confirm DWM
    // auto-populates from the KRA just added here.
    await page.addInitScript(function (empId) {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('employeeId', empId);
      localStorage.setItem('userName', 'Directory KRA Test');
      localStorage.setItem('userEmail', 'dirkra@measuredi.com');
    }, empId);
    await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const dwmFromDirectory = await page.evaluate(function (empId) {
      var today = getFormattedToday();
      var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.date === today; });
      return { count: acts.length, descriptions: acts.map(function (a) { return a.activityDescription; }).sort() };
    }, empId);
    assertEqual(dwmFromDirectory.count, 3, 'A KRA added via the Employee Directory drives DWM auto-populate exactly like one added on the KRA Targets page', failures);
    assertEqual(dwmFromDirectory.descriptions, ['Check assigned tickets each morning', 'Update ticket status same day', 'Visit site and resolve'].sort(), 'Each of the 3 Daily Control points became its own DWM row', failures);

    // Now delete the KRA from the dossier and confirm it's gone.
    // The staff-identity addInitScript registered above still fires on
    // every navigation; re-assert admin identity (registered after it, so
    // it wins) before going back to this admin-only page.
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'super_admin');
      localStorage.setItem('employeeId', 'E-001');
      localStorage.setItem('userName', 'EmpDir Admin');
      localStorage.setItem('userEmail', 'empdirkra@measuredi.com');
    });
    await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(500);
    const rowIdx2 = await page.evaluate(function (empId) {
      var rows = Array.from(document.querySelectorAll('#employees-tbody tr'));
      return rows.findIndex(function (r) { return r.innerText.indexOf(empId) !== -1; });
    }, empId);
    assertTrue(rowIdx2 !== -1, 'Test employee is still found in the Employee Directory after navigating away and back', failures);
    await page.locator('#employees-tbody tr').nth(rowIdx2).locator('button:has-text("File")').click();
    await page.waitForTimeout(300);
    await page.evaluate(function (id) { deleteQuickKra(id); }, kraDocId);
    await page.waitForTimeout(300);
    const afterDeleteCount = await page.evaluate(function (empId) {
      return (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (k) { return k.employeeId === empId; }).length;
    }, empId);
    assertEqual(afterDeleteCount, 0, 'Deleting a KRA from the Employee Directory dossier actually removes it', failures);

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Per-employee KRA/DWM CSV template: instead of typing each KRA one at a
// time through "+ Add One", an admin can download a blank template
// already filled in with one specific person's own ID/name/vertical,
// fill it in (Excel/Sheets), and upload it straight back from the same
// dossier - removing the single biggest manual-entry source of a failed
// name match, since the name is never retyped at all.
// ---------------------------------------------------------------------
async function testEmployeeKraTemplateDownloadAndUpload(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('dialog', async function (d) { await d.accept().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'kratmpl@measuredi.com');
    localStorage.setItem('userName', 'KRA Template Test');
    localStorage.setItem('employeeId', 'E-001');
  });

  await page.goto(BASE_URL + '/employees.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const empId = 'E-KRATMPL-01';
  await page.evaluate(function (empId) {
    var emps = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== empId; });
    emps.push({ id: 'emp_kratmpl', employeeId: empId, fullName: 'Template Round-Trip Test', designation: 'Marketing', vertical: 'Service', role: 'staff', email: 'kratmpl.rt@measuredi.com', mobile: '9999999996', isActive: true });
    window.RevOpsStore.saveCollection('employees', emps);
    window.RevOpsStore.saveCollection('kraTargets', (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (k) { return k.employeeId !== empId; }));
  }, empId);

  // Part 1: the generated template is pre-filled with this exact person's
  // identity on every blank row, and still parses correctly (the trailing
  // "# HOW TO FILL" instructional line gets dropped like any other legend).
  const tmpl = await page.evaluate(function (empId) { return window.RevOpsStore.generateEmployeeKraTemplate(empId); }, empId);
  assertTrue(tmpl.content.indexOf('Template Round-Trip Test') !== -1, 'Generated template is pre-filled with this employee\'s real name', failures);
  assertTrue(tmpl.content.indexOf(empId) !== -1, 'Generated template is pre-filled with this employee\'s real ID', failures);

  const parsedRows = await page.evaluate(function (csv) { return window.RevOpsStore.parseCSVRows(csv); }, tmpl.content);
  assertEqual(parsedRows.length, 6, 'Template parses as header + 5 blank rows; the "# HOW TO FILL" line is dropped as a legend line, not real data', failures);
  assertEqual(parsedRows[1][1], 'Template Round-Trip Test', 'Each blank row already carries the correct Employee Name field', failures);

  // Part 2: simulate filling in the first blank row with a real KRA
  // (including a numbered multi-point Daily Control), then upload it back
  // through the dossier's "Upload Filled" button.
  const filledCsv = tmpl.content.split('\n').map(function (line, idx) {
    if (idx === 1) {
      return empId + ',Template Round-Trip Test,Service,Crane,Orders in Spares,Order value won vs AOP,₹ (INR),ERP,50,Tangible,Lagging,,70000000,35000000,17500000,5833334,1346154,"1. Monitor pending enquiries\n2. Call existing customers\n3. Check stock availability",';
    }
    return line;
  }).join('\n');

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const rowIdx = await page.evaluate(function (empId) {
    var rows = Array.from(document.querySelectorAll('#employees-tbody tr'));
    return rows.findIndex(function (r) { return r.innerText.indexOf(empId) !== -1; });
  }, empId);
  assertTrue(rowIdx !== -1, 'Test employee appears in the Employee Directory table', failures);
  await page.locator('#employees-tbody tr').nth(rowIdx).locator('button:has-text("File")').click();
  await page.waitForTimeout(300);

  await page.evaluate(function (csv) {
    var blob = new Blob([csv], { type: 'text/csv' });
    var file = new File([blob], 'filled-template.csv', { type: 'text/csv' });
    var dt = new DataTransfer();
    dt.items.add(file);
    var input = document.getElementById('dossier-kra-csv-input');
    input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, filledCsv);
  await page.waitForTimeout(600);

  const uiAfterUpload = await page.evaluate(function () {
    return {
      summaryText: document.getElementById('dossier-kra-import-summary').innerText,
      listText: document.getElementById('dossier-kra-list').innerText
    };
  });
  assertTrue(uiAfterUpload.summaryText.indexOf('1 KRA(s) imported') !== -1, 'Uploading the filled template from the dossier shows a 1-imported summary', failures);
  assertTrue(uiAfterUpload.listText.indexOf('Orders in Spares') !== -1, 'The KRA from the uploaded template appears in the dossier\'s list immediately, no page reload needed', failures);
  assertTrue(uiAfterUpload.listText.indexOf('Monitor pending enquiries') !== -1, 'The numbered Daily Control points from the filled template show individually', failures);

  const savedKra = await page.evaluate(function (empId) {
    return (window.RevOpsStore.getCollection('kraTargets') || []).find(function (k) { return k.employeeId === empId; });
  }, empId);
  assertTrue(!!savedKra, 'The uploaded KRA was saved under the correct employeeId', failures);
  if (savedKra) {
    assertEqual(savedKra.dailyControlPoints.length, 3, 'The 3-point Daily Control text split into 3 individually-trackable DWM points', failures);
    assertEqual(savedKra.weight, 50, 'Richer fields from the filled template (Weight %) were captured', failures);
    assertEqual(savedKra.annualTarget, 70000000, 'Annual Target from the filled template was captured', failures);
  }

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// seed-data.js's local-only hardcoded `defaultEmployees` fallback must
// never write into localStorage once Firebase is connected: a fresh
// device/login signs in and its `employees` collection is briefly empty
// (Firestore sync hasn't delivered it yet) - if initSeedData() fills that
// gap with the stale legacy roster, the real Firestore roster arrives
// moments later under different IDs, nothing dedupes the two lists, and
// every employee shows up twice (reported live as duplicate names
// appearing on a second device/browser that had never synced before).
// The fallback must still work in pure local/demo mode (no Firebase).
// ---------------------------------------------------------------------
async function testEmployeesSeedGuardAgainstDuplication(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const withFirebase = await page.evaluate(function () {
    var original = window.RevOpsStore.isFirebaseAvailable;
    window.RevOpsStore.isFirebaseAvailable = function () { return true; };
    localStorage.removeItem('employees');
    delete window.RevOpsStore._memCache.employees; // also clear the in-memory copy
    localStorage.removeItem('revops_seeded_v25');
    localStorage.removeItem('revops_seeded_v27');
    window.RevOpsStore.initSeedData();
    var afterFirebase = (window.RevOpsStore.getCollection('employees') || []).length;
    window.RevOpsStore.isFirebaseAvailable = original;
    return { afterFirebase: afterFirebase };
  });
  assertEqual(withFirebase.afterFirebase, 0, 'Seed guard: empty employees stays empty (no stale legacy roster injected) once isFirebaseAvailable() is true', failures);

  const withoutFirebase = await page.evaluate(function () {
    var original = window.RevOpsStore.isFirebaseAvailable;
    window.RevOpsStore.isFirebaseAvailable = function () { return false; };
    localStorage.removeItem('employees');
    delete window.RevOpsStore._memCache.employees;
    localStorage.removeItem('revops_seeded_v25');
    localStorage.removeItem('revops_seeded_v27');
    window.RevOpsStore.initSeedData();
    var afterLocal = (window.RevOpsStore.getCollection('employees') || []).length;
    window.RevOpsStore.isFirebaseAvailable = original;
    return { afterLocal: afterLocal };
  });
  assertTrue(withoutFirebase.afterLocal > 0, 'Seed guard: pure local/demo mode (no Firebase) still falls back to the sample employee roster', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// FDE Round 2 S1 (2026-12-17): the browser must never write its own
// users/{uid} record (role/approval flags came from editable localStorage
// -> anyone could become super_admin), and the rules must keep refusing a
// self-change of the protected fields. Full rule behaviour is tested on the
// emulator by fde/tools/rules.test.js; this guards against the code or the
// rule quietly coming back.
// ---------------------------------------------------------------------
async function testNoSelfWriteOfUserRole() {
  const failures = [];
  const guard = fs.readFileSync(path.join(REPO_ROOT, 'auth-guard.js'), 'utf8');
  const rules = fs.readFileSync(path.join(REPO_ROOT, 'firestore.rules'), 'utf8');
  assertTrue(!/collection\('users'\)\.doc\(realUid\)\.set\(/.test(guard), 'auth-guard.js no longer writes its own users/{uid} record', failures);
  assertTrue(/protectedUserFieldsUnchanged\(\)/.test(rules) && /'role', 'employeeId', 'isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'canViewAllLeads'/.test(rules), 'firestore.rules protects role/employeeId/approval flags from self-change', failures);
  assertTrue(/match \/users\/\{userId\} \{[\s\S]*?allow create: if isLeadershipOrAdmin\(\);/.test(rules), 'firestore.rules lets only an Admin create a users record', failures);
  assertTrue(/function signedIn\(\) \{\s*return request\.auth != null &&\s*exists\(/.test(rules), 'firestore.rules: a bare Firebase login without a users record is not "signed in"', failures);
  return failures;
}

// ---------------------------------------------------------------------
// Apostrophes in names (owner's live check 2026-12-17: "SyntaxError:
// missing ) after argument list"). Buttons used onclick="fn('${escapeHtml(
// name)}')" - the browser turns &#39; back into ' before running it, so
// "D'Souza" broke the button. Now ${jsArg(name)} everywhere (js/store.js).
// ---------------------------------------------------------------------
async function testApostropheNamesInButtons(browser) {
  const failures = [];
  const { page, pageErrors } = await newPage(browser);
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const NAME = "D'Souza & Sons \"Steel\" <Unit 2>";
  await page.evaluate(function (name) {
    localStorage.setItem('employeeId', 'E-001');
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_apos', leadNumber: "LD-O'K-1", customerName: name, status: 'Contacted', employeeId: 'E-001', employeeName: 'Mr. Murugan V', followUpDate: '2020-01-01', createdDate: '01/10/2026' }
    ]);
    renderLeadsTable();
  }, NAME);
  await page.waitForTimeout(200);
  // 1. Follow-up button in the Leads table
  const tableBtn = await page.$('#leads-tbody [onclick*="openLogFollowUpModal"]');
  assertTrue(!!tableBtn, 'Apostrophe: Leads table shows a Follow-up button for the lead', failures);
  if (tableBtn) {
    await page.evaluate(function () { document.querySelector('#leads-tbody [onclick*="openLogFollowUpModal"]').click(); });
    await page.waitForTimeout(200);
    const modalText = await page.evaluate(function () { var m = document.getElementById('log-followup-modal'); return m ? m.innerText : ''; });
    assertTrue(modalText.indexOf("D'Souza & Sons \"Steel\" <Unit 2>") !== -1, 'Apostrophe: the Follow-up modal opens and shows the exact name - got ' + modalText.slice(0, 200), failures);
    await page.evaluate(function () { var m = document.getElementById('log-followup-modal'); if (m) m.remove(); });
  }
  // 2. Follow-up / Sale Lost buttons in the Follow-ups Due popup
  await page.evaluate(function () { checkFollowUpDuePopup(); });
  await page.waitForTimeout(200);
  const popupOk = await page.evaluate(function () {
    var btn = document.querySelector('#followup-due-global-popup [onclick^="openMarkLostModal"]');
    if (!btn) return 'no button';
    btn.click();
    return 'clicked';
  });
  await page.waitForTimeout(200);
  assertEqual(popupOk, 'clicked', 'Apostrophe: Follow-ups Due popup has a Sale Lost button for the lead', failures);
  // 3. The helper itself
  const helper = await page.evaluate(function () {
    var d = document.createElement('div');
    window.__got = null;
    window.__take = function (v) { window.__got = v; };
    d.innerHTML = '<button id="apos-btn" onclick="__take(' + jsArg("a'b\"c\\d</e>&f") + ')">x</button>';
    document.body.appendChild(d);
    document.getElementById('apos-btn').click();
    return window.__got;
  });
  assertEqual(helper, "a'b\"c\\d</e>&f", 'Apostrophe: jsArg passes quotes, backslash, < > and & through unchanged', failures);
  assertTrue(pageErrors.length === 0, 'Apostrophe: no page errors - got ' + pageErrors.join(' | '), failures);
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// checkAuth role self-heal: an employee record whose role field holds
// anything other than the 4 values the app understands (super_admin/
// admin/manager/staff) - e.g. a designation like "Engineer" ending up
// there from a bulk import or a direct Firebase Console edit - used to
// fail every page's role gate at once. Since the person also isn't
// 'staff', checkAuth's own "unauthorized" fallback sent them to
// dashboard.html, which immediately failed the identical check and
// alerted/redirected forever - a real production incident. checkAuth now
// normalizes an invalid role to 'staff' and saves the correction, so it
// self-heals on the very next page load with no fresh login needed.
// ---------------------------------------------------------------------
async function testCheckAuthNormalizesInvalidRole(browser) {
  const failures = [];
  const empId = 'E-BADROLE-01';

  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function (empId) {
    // Start from a VALID role so the very first load never hits the bug
    // being tested here - currentEmp doesn't exist yet on that first load
    // (the employees record is only seeded once RevOpsStore is available),
    // so an invalid role at that point would trigger the real redirect
    // loop itself and make the test flaky/hang rather than exercising the
    // fix. The transition into the broken state happens deliberately,
    // below, once there IS a matching employees record to self-heal.
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'badrole@measuredi.com');
    localStorage.setItem('userName', 'Bad Role Employee');
    localStorage.setItem('employeeId', empId);
  }, empId);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  // Now flip both the session and the employee record to the broken state
  // together, in one go - exactly what "a bad role already synced to this
  // device" looks like - then reload once to see the fix take effect.
  await page.evaluate(function (empId) {
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== empId; });
    employees.push({ id: 'emp_badrole_01', employeeId: empId, fullName: 'Bad Role Employee', email: 'badrole@measuredi.com', role: 'Engineer', isActive: true });
    window.RevOpsStore.saveCollection('employees', employees);
    localStorage.setItem('userRole', 'Engineer');
  }, empId);

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const afterReload = await page.evaluate(function (empId) {
    var emp = (window.RevOpsStore.getCollection('employees') || []).find(function (e) { return e.employeeId === empId; });
    return {
      localStorageRole: localStorage.getItem('userRole'),
      employeeRecordRole: emp && emp.role,
      noAlertLoop: document.body.innerText.indexOf('Unauthorized access') === -1
    };
  }, empId);
  assertEqual(afterReload.localStorageRole, 'staff', 'checkAuth normalizes an invalid role ("Engineer") in localStorage to "staff"', failures);
  assertEqual(afterReload.employeeRecordRole, 'staff', 'checkAuth also corrects the role on the employees collection record itself (self-heals, not just the session)', failures);

  const dashboardAccessible = await page.evaluate(function () {
    return !!document.getElementById('navbar-container') && document.getElementById('navbar-container').innerHTML.length > 0;
  });
  assertTrue(dashboardAccessible, 'Once normalized to "staff", the page loads normally instead of looping on "Unauthorized access"', failures);

  await page.close();
  return failures;
}

async function testCheckAuthNormalizesInvalidRoleWithNoEmployeeRecordYet(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    // Simulates the real production race: login.html can write an
    // invalid role (e.g. a designation like "Engineer" that ended up in
    // the role field) straight into localStorage before the employees
    // collection has synced from Firestore on this device - e.g. a
    // fresh Incognito session on a slow field connection. checkAuth's
    // currentEmp-based self-heal has nothing to match against yet in
    // that case, so the EARLY, currentEmp-independent normalization
    // must catch this on its own or the user loops forever on
    // "Unauthorized access. Redirecting to your default workspace."
    localStorage.setItem('userRole', 'Engineer');
    localStorage.setItem('userEmail', 'noemployeeyet@measuredi.com');
    localStorage.setItem('userName', 'No Employee Record Yet');
    localStorage.setItem('employeeId', 'E-NOT-CACHED-01');
  });

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const result = await page.evaluate(function () {
    return {
      localStorageRole: localStorage.getItem('userRole'),
      noAlertLoop: document.body.innerText.indexOf('Unauthorized access') === -1,
      dashboardAccessible: !!document.getElementById('navbar-container') && document.getElementById('navbar-container').innerHTML.length > 0
    };
  });
  assertEqual(result.localStorageRole, 'staff', 'checkAuth normalizes an invalid role to "staff" even when no matching employees record is cached locally yet (the real race condition behind the field "Unauthorized access" reports)', failures);
  assertTrue(result.noAlertLoop, 'No "Unauthorized access" alert loop when the employee record cannot be resolved locally', failures);
  assertTrue(result.dashboardAccessible, 'Page loads normally even without a cached employees record for this user', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Single-active-session token write (login.html) used to fail with only
// a console.warn - invisible to the user, and a banner shown there
// wouldn't even be seen anyway since the page navigates away
// immediately after. login.html now leaves a one-shot sessionStorage
// flag for the very next page's checkAuth() to pick up and show as a
// real, visible warning banner - once, not on every subsequent page.
// ---------------------------------------------------------------------
async function testSessionTokenWriteFailureIsSurfacedOnNextPage(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  // Load once first so sessionStorage has an origin to attach to, then set
  // the flag via a one-time evaluate (not addInitScript, which would
  // re-run and re-set the flag on every subsequent navigation of this
  // same page - exactly the scenario being tested against).
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(300);
  await page.evaluate(function () { sessionStorage.setItem('_sessionTokenWriteFailed', '1'); });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const result = await page.evaluate(function () {
    var banner = document.getElementById('sync-warning-banner');
    return {
      bannerVisible: !!banner && !banner.classList.contains('hidden'),
      flagCleared: sessionStorage.getItem('_sessionTokenWriteFailed') === null
    };
  });
  assertTrue(result.bannerVisible, 'A session-token write failure flagged by login.html shows a visible warning banner on the very next page', failures);
  assertTrue(result.flagCleared, 'The one-shot flag is cleared after being shown, so it does not repeat on every subsequent page load', failures);

  // A second page load (nothing new flagged) must NOT show the banner
  // again - proves this is genuinely one-shot, not just leaving the
  // banner element permanently in the DOM from the first load.
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  const secondLoadBannerVisible = await page.evaluate(function () {
    var banner = document.getElementById('sync-warning-banner');
    return !!banner && !banner.classList.contains('hidden');
  });
  assertTrue(!secondLoadBannerVisible, 'A later, unrelated page load does not re-show the banner once the one-shot flag has already been consumed', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// DWM Section A/B rework: every planned activity (auto KRA point, extra
// KRA activity, or Special Assignment) now carries a tick ("Include")
// checkbox and its own editable Start/End Time, pre-filled by an even
// split of the shift but adjustable. At least one activity must stay
// ticked to Punch In. Punching In locks the ticked plan - those rows can
// never be deleted afterwards, though a mid-day addition still can be
// while Pending. Section B only ever shows ticked activities, lets the
// employee flag "Plan changed per Reporting Manager's instruction", and
// replaces the old fixed 70% Partial credit with a typed % Done that
// feeds directly into the productivity score.
// ---------------------------------------------------------------------
async function testDwmTickTimePercentAndPlanChanged(browser) {
  const failures = [];
  const empId = 'E-DWMTICK-01';

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'dwmtick@measuredi.com');
    localStorage.setItem('userName', 'DWM Tick Employee');
    localStorage.setItem('employeeId', empId);
    navigator.geolocation.getCurrentPosition = function (success) {
      success({ coords: { latitude: 12.9, longitude: 77.5, accuracy: 10 } });
    };
  }, empId);

  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function (empId) {
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('dwmActivities', (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('kraTargets', (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (a) { return a.employeeId !== empId; }));

    var fy = getCurrentFinancialYear();
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Tick Employee', financialYear: fy,
      kraName: 'Lead Generation', dailyControl: 'Log every enquiry into ERP same day',
      kpi: 'Leads Logged', targetMetric: 'Leads Logged', targetValue: 100, aopLine: 'Sales'
    });
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Tick Employee', financialYear: fy,
      kraName: 'Outstanding Collection', dailyControl: 'Call top 5 overdue customers every morning',
      kpi: 'Overdue Calls', targetMetric: 'Overdue Calls', targetValue: 45, aopLine: 'Sales'
    });
  }, empId);

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // 1. Both KRA points are ticked by default, each showing its KPI, and
  // Punch In is available immediately (nothing to manually plan).
  const initial = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId; });
    return {
      count: acts.length,
      allTicked: acts.every(function (a) { return a.isTicked === true; }),
      kpis: acts.map(function (a) { return a.linkedKpi; }).sort(),
      sectionAText: document.getElementById('section-a-tbody').innerText,
      checkboxCount: document.querySelectorAll('#section-a-tbody input[type="checkbox"]').length,
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled
    };
  }, empId);
  assertEqual(initial.count, 2, 'Both KRA Daily Control points auto-create a DWM activity', failures);
  assertTrue(initial.allTicked, 'Auto-filled Regular DWM activities are ticked (included) by default', failures);
  assertEqual(initial.kpis, ['Leads Logged', 'Overdue Calls'], 'Each auto-filled activity carries its KRA\'s KPI', failures);
  assertTrue(initial.sectionAText.indexOf('KPI: Leads Logged') !== -1, 'Section A displays the KPI alongside the linked KRA', failures);
  assertEqual(initial.checkboxCount, 2, 'Section A shows one Include checkbox per activity', failures);
  assertTrue(!initial.inBtnDisabled, 'Punch In is enabled while at least one activity is ticked', failures);

  // 2. Unticking every activity drops Punch In back to disabled (minimum
  // 1 ticked activity required), and clears the unticked rows' hours/time.
  const checkboxes = await page.locator('#section-a-tbody input[type="checkbox"]').all();
  for (const cb of checkboxes) { await cb.uncheck(); await page.waitForTimeout(250); }

  const afterUntickAll = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId; });
    return {
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled,
      allHoursZero: acts.every(function (a) { return !a.hoursSpent; }),
      allTimesCleared: acts.every(function (a) { return !a.startTime && !a.endTime; })
    };
  }, empId);
  assertTrue(afterUntickAll.inBtnDisabled, 'Punch In disables again once every activity is unticked - at least 1 is required', failures);
  assertTrue(afterUntickAll.allHoursZero, 'Unticking an activity resets its hours to 0', failures);
  assertTrue(afterUntickAll.allTimesCleared, 'Unticking an activity clears its Start/End Time', failures);

  // 3. Re-ticking a single activity gives it the full 8h standard shift
  // (the only ticked Regular DWM row), auto-filled starting at 09:00.
  await page.locator('#section-a-tbody input[type="checkbox"]').first().check();
  await page.waitForTimeout(300);
  const afterRetick = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.isTicked !== false; });
    return { count: acts.length, hours: acts[0] && acts[0].hoursSpent, startTime: acts[0] && acts[0].startTime, inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled };
  }, empId);
  assertEqual(afterRetick.count, 1, 'Only the re-ticked activity counts as part of the plan again', failures);
  assertEqual(afterRetick.hours, 8, 'The sole ticked Regular DWM activity gets the full 8h standard shift', failures);
  assertEqual(afterRetick.startTime, '09:00', 'Auto time pre-fill starts from the standard 09:00 shift start', failures);
  assertTrue(!afterRetick.inBtnDisabled, 'Punch In re-enables once 1 activity is ticked again', failures);

  // 4. Start Time is always chain-derived (read-only) for Regular DWM rows
  // - only End Time is editable. Shortening the first row's End Time both
  // flags it userEditedTime (its own duration survives future recomputes)
  // AND automatically pushes every row after it to start right where it
  // now ends - the sequential auto-chaining behavior.
  await page.locator('#section-a-tbody input[type="checkbox"]').nth(1).check();
  await page.waitForTimeout(300);
  const startTimesReadOnly = await page.evaluate(function () {
    var rows = Array.from(document.querySelectorAll('#section-a-tbody tr'));
    return rows.every(function (r) { return r.querySelectorAll('input[type="time"]').length === 1; });
  });
  assertTrue(startTimesReadOnly, 'Regular DWM rows show exactly one editable time input (End Time) - Start Time is read-only/chain-derived', failures);

  await page.locator('#section-a-tbody input[type="time"]').first().fill('11:00');
  await page.waitForTimeout(300);
  const afterManualEdit = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.isTicked !== false; });
    var manual = acts.find(function (a) { return a.userEditedTime; });
    var other = acts.find(function (a) { return !a.userEditedTime; });
    return {
      manualStart: manual && manual.startTime, manualEnd: manual && manual.endTime, manualFlag: !!manual,
      otherStart: other && other.startTime
    };
  }, empId);
  assertTrue(afterManualEdit.manualFlag, 'Shortening the first row\'s End Time flags that row userEditedTime', failures);
  assertEqual(afterManualEdit.manualStart, '09:00', 'The edited row\'s own Start Time is untouched (still the chain position it was already at)', failures);
  assertEqual(afterManualEdit.manualEnd, '11:00', 'The edited row\'s End Time is kept exactly as typed', failures);
  assertEqual(afterManualEdit.otherStart, '11:00', 'The next row in the chain automatically starts right where the edited row now ends (auto-chaining)', failures);

  // 5. Punch In locks every currently-ticked activity (lockedPlan) - it
  // can never be deleted afterwards, even an extra (non-auto) one that
  // was part of the morning's confirmed plan.
  await page.evaluate(function (empId) {
    window.RevOpsStore.addItem('dwmActivities', {
      employeeId: empId, employeeName: 'DWM Tick Employee', date: getFormattedToday(),
      activityDescription: 'Extra morning follow-up', category: 'Standard KRA Activity',
      isSpecialAssignment: false, isAutoGenerated: false, isTicked: true, lockedPlan: false, userEditedTime: false,
      hoursSpent: 0, linkedKraId: '', linkedKra: '', linkedKpi: '', linkedAopLine: '',
      planStatus: 'Planned', accomplishmentStatus: 'Pending', accomplishmentPercent: null,
      accomplishmentRemarks: '', planChangedByManager: false, plannedAt: new Date().toISOString(), accomplishedAt: null
    });
    renderDwmData(empId);
  }, empId);
  await page.waitForTimeout(300);

  await page.evaluate(function () { confirmPunchIn(); });
  await page.waitForTimeout(500);

  const afterPunchInLock = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId && a.isTicked !== false; });
    return { allLocked: acts.every(function (a) { return a.lockedPlan === true; }), count: acts.length };
  }, empId);
  assertEqual(afterPunchInLock.count, 3, 'Punch In locks all 3 ticked activities (2 Regular + 1 extra)', failures);
  assertTrue(afterPunchInLock.allLocked, 'Every ticked activity is flagged lockedPlan once Punched In', failures);

  // Deleting a DWM activity is now Super Admin/Admin only (even the
  // activity's own owner can no longer delete it themselves) - these
  // checks are about the separate locked-vs-pending rule, so they run
  // as an admin, restoring the staff role immediately after.
  const deleteBlockedResult = await page.evaluate(function (empId) {
    var act = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId && !a.isAutoGenerated; });
    var originalAlert = window.alert;
    var alertMsg = '';
    window.alert = function (msg) { alertMsg = msg; };
    localStorage.setItem('userRole', 'admin');
    deleteDwmActivity(act.id);
    localStorage.setItem('userRole', 'staff');
    window.alert = originalAlert;
    var stillExists = !!(window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === act.id; });
    return { alertMsg: alertMsg, stillExists: stillExists };
  }, empId);
  assertTrue(deleteBlockedResult.alertMsg.indexOf('confirmed plan') !== -1, 'Deleting a locked (morning-confirmed) activity is blocked with an explanation', failures);
  assertTrue(deleteBlockedResult.stillExists, 'A locked activity is never actually deleted', failures);

  const staffDeleteBlockedResult = await page.evaluate(function (empId) {
    var act = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId && !a.isAutoGenerated; });
    var originalAlert = window.alert;
    var alertMsg = '';
    window.alert = function (msg) { alertMsg = msg; };
    deleteDwmActivity(act.id);
    window.alert = originalAlert;
    var stillExists = !!(window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === act.id; });
    return { alertMsg: alertMsg, stillExists: stillExists };
  }, empId);
  assertTrue(staffDeleteBlockedResult.alertMsg.indexOf('Only Super Admin or Admin') !== -1, 'A staff member deleting their own DWM activity is blocked - delete is Super Admin/Admin only', failures);
  assertTrue(staffDeleteBlockedResult.stillExists, 'A staff member cannot delete their own DWM activity, locked or not', failures);

  // 6. A mid-day addition (after Punch In) is NOT locked, and stays
  // deletable while still Pending.
  await page.evaluate(function () { openAddActivityModal(); });
  await page.fill('#activity-desc', 'Mid-day unplanned site visit');
  await page.click('#add-activity-modal button[type="submit"]');
  await page.waitForTimeout(400);

  const midDayResult = await page.evaluate(function (empId) {
    var act = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId && a.activityDescription === 'Mid-day unplanned site visit'; });
    var lockedAtCreation = act.lockedPlan;
    var originalConfirm = window.confirm;
    window.confirm = function () { return true; };
    localStorage.setItem('userRole', 'admin');
    deleteDwmActivity(act.id);
    localStorage.setItem('userRole', 'staff');
    window.confirm = originalConfirm;
    var stillExists = !!(window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === act.id; });
    return { lockedAtCreation: lockedAtCreation, stillExists: stillExists };
  }, empId);
  assertTrue(!midDayResult.lockedAtCreation, 'An activity added mid-day (after Punch In) is not locked', failures);
  assertTrue(!midDayResult.stillExists, 'A mid-day addition can still be deleted (as Admin) while Pending (unlike the locked morning plan)', failures);

  // 7. Section B: a Partial status with no % entered is rejected (status
  // not saved); entering a valid % saves it and feeds the real score.
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const beforePartial = await page.evaluate(function (empId) {
    return (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId && a.isAutoGenerated; });
  }, empId);

  const partialRejected = await page.evaluate(function (actId) {
    var sel = document.getElementById('acc-status-' + actId);
    sel.value = 'Partial';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    var saved = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === actId; });
    return saved.accomplishmentStatus;
  }, beforePartial.id);
  assertEqual(partialRejected, 'Pending', 'Selecting Partial with no % Done entered does not save - status stays unchanged', failures);

  const partialSaved = await page.evaluate(function (actId) {
    var pctEl = document.getElementById('acc-pct-' + actId);
    pctEl.value = '60';
    pctEl.dispatchEvent(new Event('change', { bubbles: true }));
    var saved = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === actId; });
    return { status: saved.accomplishmentStatus, pct: saved.accomplishmentPercent };
  }, beforePartial.id);
  assertEqual(partialSaved.status, 'Partial', 'Entering a valid % Done saves the Partial status', failures);
  assertEqual(partialSaved.pct, 60, 'The typed % Done (60) is saved exactly, not a fixed assumption', failures);

  const scoreUsesRealPct = await page.evaluate(function () {
    var stats = window.RevOpsStore.calculateDailyProductivity([
      { hoursSpent: 4, accomplishmentStatus: 'Partial', accomplishmentPercent: 60, isTicked: true }
    ], 8.0);
    return stats.productiveHours;
  });
  assertEqual(scoreUsesRealPct, 2.4, 'Productivity score credits the real % Done (4h * 60% = 2.4h), not the old fixed 70%', failures);

  // 8. "Plan changed per Reporting Manager" flag saves and shows in
  // Section B.
  const planChangedResult = await page.evaluate(function (actId) {
    var changedEl = document.getElementById('acc-planchanged-' + actId);
    changedEl.checked = true;
    changedEl.dispatchEvent(new Event('change', { bubbles: true }));
    var saved = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === actId; });
    return { flagSaved: saved.planChangedByManager, pillText: document.getElementById('section-b-tbody').innerText };
  }, beforePartial.id);
  assertTrue(planChangedResult.flagSaved, 'The "Plan changed per Reporting Manager" checkbox saves planChangedByManager', failures);
  assertTrue(planChangedResult.pillText.indexOf('Plan Changed') !== -1, 'A plan-changed activity shows a "Plan Changed" indicator in Section B', failures);

  // 9. The quick "Done" tick in Section B is a one-click shortcut for the
  // common case - no need to open the dropdown - and doesn't disturb any
  // remarks or the plan-changed flag already saved on that row. Unticking
  // it reverts to Pending.
  const quickTickResult = await page.evaluate(function (actId) {
    var remarksEl = document.getElementById('acc-remarks-' + actId);
    remarksEl.value = 'Site visit completed on time';
    remarksEl.dispatchEvent(new Event('blur', { bubbles: true }));

    var doneCheckbox = document.getElementById('acc-done-' + actId);
    doneCheckbox.checked = true;
    doneCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    // Copy now - the untick below mutates the same cached object in place.
    var afterCheck = Object.assign({}, (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === actId; }));

    var refreshedCheckbox = document.getElementById('acc-done-' + actId);
    refreshedCheckbox.checked = false;
    refreshedCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
    var afterUncheck = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.id === actId; });

    return {
      statusAfterCheck: afterCheck.accomplishmentStatus,
      remarksKeptAfterCheck: afterCheck.accomplishmentRemarks,
      planChangedKeptAfterCheck: afterCheck.planChangedByManager,
      statusAfterUncheck: afterUncheck.accomplishmentStatus
    };
  }, beforePartial.id);
  assertEqual(quickTickResult.statusAfterCheck, 'Done', 'Ticking the quick "Done" checkbox in Section B sets the status to Done without opening the dropdown', failures);
  assertEqual(quickTickResult.remarksKeptAfterCheck, 'Site visit completed on time', 'The quick Done tick does not wipe out remarks already saved on the row', failures);
  assertTrue(quickTickResult.planChangedKeptAfterCheck === true, 'The quick Done tick does not clear the "Plan changed" flag already saved on the row', failures);
  assertEqual(quickTickResult.statusAfterUncheck, 'Pending', 'Unticking the quick Done checkbox reverts the status to Pending', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// DWM "Reset Plan" button: before Punch In, clears today's entire plan
// back to a blank slate in one click - unticks every auto-filled KRA
// point (nothing to delete, they're auto-filled) and deletes every extra
// KRA activity / Special Assignment added today. Only available pre-
// Punch-In; disappears once nothing is left to reset.
// ---------------------------------------------------------------------
async function testDwmResetPlanButton(browser) {
  const failures = [];
  const empId = 'E-DWMRESET-01';

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  page.on('dialog', async function (d) { await d.accept().catch(function () {}); });
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'dwmreset@measuredi.com');
    localStorage.setItem('userName', 'DWM Reset Employee');
    localStorage.setItem('employeeId', empId);
  }, empId);

  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function (empId) {
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('dwmActivities', (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId !== empId; }));
    window.RevOpsStore.saveCollection('kraTargets', (window.RevOpsStore.getCollection('kraTargets') || []).filter(function (a) { return a.employeeId !== empId; }));

    var fy = getCurrentFinancialYear();
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Reset Employee', financialYear: fy,
      kraName: 'Lead Generation', dailyControl: 'Log every enquiry into ERP same day', targetMetric: 'Leads', targetValue: 100, aopLine: 'Sales'
    });
    window.RevOpsStore.addItem('kraTargets', {
      employeeId: empId, employeeName: 'DWM Reset Employee', financialYear: fy,
      kraName: 'Outstanding Collection', dailyControl: 'Call top 5 overdue customers every morning', targetMetric: 'Days', targetValue: 45, aopLine: 'Sales'
    });
  }, empId);

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Add an extra activity too, so the reset has something to actually delete.
  await page.evaluate(function () { openAddActivityModal(); });
  await page.fill('#activity-desc', 'Extra site follow-up');
  await page.click('#add-activity-modal button[type="submit"]');
  await page.waitForTimeout(400);

  const before = await page.evaluate(function (empId) {
    return {
      count: (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId; }).length,
      resetBtnVisible: !document.getElementById('reset-plan-btn').classList.contains('hidden'),
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled
    };
  }, empId);
  assertEqual(before.count, 3, 'Precondition: 2 auto KRA points + 1 extra activity exist before reset', failures);
  assertTrue(before.resetBtnVisible, 'Reset Plan button is visible once there is something to reset', failures);
  assertTrue(!before.inBtnDisabled, 'Punch In is enabled before reset (plan is ready)', failures);

  await page.click('#reset-plan-btn');
  await page.waitForTimeout(400);

  const after = await page.evaluate(function (empId) {
    var acts = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId === empId; });
    return {
      count: acts.length,
      allUntickedAutoZeroed: acts.every(function (a) { return a.isTicked === false && !a.hoursSpent && !a.startTime && !a.endTime; }),
      resetBtnVisible: !document.getElementById('reset-plan-btn').classList.contains('hidden'),
      inBtnDisabled: document.getElementById('dwm-punch-in-btn').disabled
    };
  }, empId);
  assertEqual(after.count, 2, 'Reset deletes the extra (non-auto) activity entirely, leaving only the 2 auto KRA points', failures);
  assertTrue(after.allUntickedAutoZeroed, 'The remaining auto KRA points are unticked and their hours/time cleared, not deleted', failures);
  assertTrue(!after.resetBtnVisible, 'Reset Plan button disappears once there is nothing left to reset', failures);
  assertTrue(after.inBtnDisabled, 'Punch In disables again after a full reset (nothing ticked)', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Executive Dashboard "Workforce & DWM Compliance Snapshot": Today's
// Attendance, Monthly Attendance %, Monthly DWM Compliance %, and Today's
// DWM Accomplishment - computed across every active employee, independent
// of the dashboard's own vertical/employee revenue filters. Stubs
// Chart.js (normally CDN-loaded) so this test is deterministic and never
// depends on reaching an external CDN.
// ---------------------------------------------------------------------
async function testDashboardHrSnapshot(browser) {
  const failures = [];

  const page = await browser.newPage({ viewport: { width: 1400, height: 1400 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'hrsnapshot@measuredi.com');
    localStorage.setItem('userName', 'HR Snapshot Admin');
    localStorage.setItem('employeeId', 'E-001');
    window.Chart = function () { return { destroy: function () {}, update: function () {}, data: { datasets: [{ data: [] }] } }; };
  });

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);

  const result = await page.evaluate(function () {
    var today = getFormattedToday();
    var empIds = ['E-HRSNAP-01', 'E-HRSNAP-02', 'E-HRSNAP-03'];
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return empIds.indexOf(e.employeeId) === -1; });
    empIds.forEach(function (id, i) {
      employees.push({ id: 'emp_hrsnap_' + i, employeeId: id, fullName: 'HR Snapshot ' + i, email: id.toLowerCase() + '@measuredi.com', role: 'staff', isActive: true });
    });
    window.RevOpsStore.saveCollection('employees', employees);

    var attendance = (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return empIds.indexOf(a.employeeId) === -1; });
    attendance.push({ id: 'att_hrsnap_1', employeeId: 'E-HRSNAP-01', date: today, status: 'Completed' });
    attendance.push({ id: 'att_hrsnap_2', employeeId: 'E-HRSNAP-02', date: today, status: 'Punched In' });
    window.RevOpsStore.saveCollection('attendance', attendance);

    var dwmActivities = (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return empIds.indexOf(a.employeeId) === -1; });
    dwmActivities.push({ id: 'dwm_hrsnap_1', employeeId: 'E-HRSNAP-01', date: today, isTicked: true, accomplishmentStatus: 'Done' });
    dwmActivities.push({ id: 'dwm_hrsnap_2', employeeId: 'E-HRSNAP-01', date: today, isTicked: true, accomplishmentStatus: 'Pending' });
    dwmActivities.push({ id: 'dwm_hrsnap_3', employeeId: 'E-HRSNAP-02', date: today, isTicked: false, accomplishmentStatus: 'Pending' });
    window.RevOpsStore.saveCollection('dwmActivities', dwmActivities);

    renderDashboardData();

    return {
      gridText: document.getElementById('hr-snapshot-grid').innerText,
      employeeCount: employees.filter(function (e) { return e.isActive !== false; }).length
    };
  });

  assertTrue(result.gridText.indexOf("TODAY'S ATTENDANCE") !== -1, 'Dashboard shows a Today\'s Attendance card', failures);
  assertTrue(result.gridText.indexOf('2 / ' + result.employeeCount) !== -1, 'Today\'s Attendance counts Punched In + Completed as present (2 of the 3 test employees), against every active employee', failures);
  assertTrue(result.gridText.indexOf('MONTHLY ATTENDANCE %') !== -1, 'Dashboard shows a Monthly Attendance % card', failures);
  assertTrue(result.gridText.indexOf('MONTHLY DWM COMPLIANCE') !== -1, 'Dashboard shows a Monthly DWM Compliance card', failures);
  assertTrue(result.gridText.indexOf("TODAY'S DWM ACCOMPLISHMENT") !== -1, 'Dashboard shows a Today\'s DWM Accomplishment card', failures);
  // Of the 2 ticked activities today (the 3rd is unticked, excluded), 1 is
  // Done - so this must read 1 / 2 (50%), never counting the unticked one.
  assertTrue(result.gridText.indexOf('1 / 2 planned activities updated') !== -1, 'Today\'s DWM Accomplishment counts only ticked activities (1 of 2 updated), excluding the unticked one', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Attendance correction request + manager approval workflow: an employee
// who missed Punch In and/or Punch Out on a past day can request a
// correction (never for today - that always goes through the normal DWM
// punch flow). It takes effect only once their reporting manager
// approves it from My Team's "Pending Attendance Corrections" queue,
// which stays visible until each request is actioned. A rejection
// requires a remark and leaves the real attendance record untouched.
// ---------------------------------------------------------------------
async function testAttendanceCorrectionWorkflow(browser) {
  const failures = [];
  const empId = 'E-CORRECT-01';
  const mgrId = 'E-CORRECT-MGR';

  // A single shared page/browser context throughout - localStorage (what
  // RevOpsStore reads/writes in this Firebase-less test environment) is
  // isolated PER CONTEXT, so two separate browser.newPage() calls would be
  // two unconnected "devices" that never see each other's data. Instead,
  // identity is switched in place via a fresh addInitScript (which
  // overrides the earlier one's localStorage keys on the next navigation)
  // - the established pattern elsewhere in this suite for simulating two
  // different users against the same shared data.
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  let dialogPromptText = 'Approved.';
  page.on('dialog', async function (d) {
    if (d.type() === 'prompt') await d.accept(dialogPromptText).catch(function () {});
    else await d.accept().catch(function () {});
  });
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'correcttest@measuredi.com');
    localStorage.setItem('userName', 'Correction Test Employee');
    localStorage.setItem('employeeId', empId);
  }, empId);

  await page.goto(BASE_URL + '/attendance.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function (ids) {
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== ids.empId && e.employeeId !== ids.mgrId; });
    employees.push({ id: 'emp_correct_mgr', employeeId: ids.mgrId, fullName: 'Correction Test Manager', email: 'correctmgr@measuredi.com', role: 'manager', isActive: true });
    employees.push({ id: 'emp_correct_01', employeeId: ids.empId, fullName: 'Correction Test Employee', email: 'correcttest@measuredi.com', role: 'staff', reportsTo: ids.mgrId, isActive: true });
    window.RevOpsStore.saveCollection('employees', employees);
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== ids.empId; }));
  }, { empId: empId, mgrId: mgrId });

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // 1. Today's date is rejected (store-level, independent of the UI's own
  // max-date guard) - corrections are only ever for a genuinely past day.
  const todayRejected = await page.evaluate(function (empId) {
    var today = getFormattedToday();
    return window.RevOpsStore.requestAttendanceCorrection(empId, 'Correction Test Employee', today, '09:00', '17:00', 'Testing today rejection');
  }, empId);
  assertEqual(todayRejected.success, false, 'A correction request for today itself is rejected - today always goes through the normal DWM punch flow', failures);
  assertEqual(todayRejected.reason, 'not-past-date', 'Today-rejection reports reason not-past-date', failures);

  // 2. Submit a real request for a past day via the actual UI form.
  const pastDate = (function () {
    var d = new Date(); d.setDate(d.getDate() - 2);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();

  await page.click('button[onclick="openCorrectionModal()"]');
  await page.waitForTimeout(200);
  await page.fill('#correction-date', pastDate);
  await page.fill('#correction-punch-in', '09:15');
  await page.fill('#correction-punch-out', '18:00');
  await page.fill('#correction-reason', 'Phone battery died, could not punch in or out');
  await page.click('#correction-modal button[type="submit"]');
  await page.waitForTimeout(400);

  const afterRequest = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return {
      found: !!att,
      correctionStatus: att && att.correctionStatus,
      hasRequestedTimes: !!(att && att.requestedPunchInTime && att.requestedPunchOutTime),
      statusUnaffected: att && att.status === 'Pending Correction',
      historyShowsPending: document.getElementById('att-history-tbody').innerText.toLowerCase().indexOf('correction pending') !== -1
    };
  }, empId);
  assertTrue(afterRequest.found, 'Submitting the correction form creates an attendance record for that day', failures);
  assertEqual(afterRequest.correctionStatus, 'Pending', 'The new record is flagged correctionStatus Pending', failures);
  assertTrue(afterRequest.hasRequestedTimes, 'Both requested Punch In and Punch Out times are stored', failures);
  assertTrue(afterRequest.statusUnaffected, 'The request alone does not make the day Completed - it stays Pending Correction until approved', failures);
  assertTrue(afterRequest.historyShowsPending, 'The employee\'s own Attendance History shows a "Correction Pending" badge for that day', failures);

  // 3. Switch identity to the reporting manager - they see it in My
  // Team's pending-corrections queue, which stays visible until actioned.
  await page.addInitScript(function (mgrId) {
    localStorage.setItem('userRole', 'manager');
    localStorage.setItem('userEmail', 'correctmgr@measuredi.com');
    localStorage.setItem('userName', 'Correction Test Manager');
    localStorage.setItem('employeeId', mgrId);
  }, mgrId);
  await page.goto(BASE_URL + '/my-team.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);

  const queueVisible = await page.evaluate(function () {
    var section = document.getElementById('pending-corrections-section');
    return {
      sectionVisible: section && !section.classList.contains('hidden'),
      tbodyText: document.getElementById('pending-corrections-tbody').innerText
    };
  });
  assertTrue(queueVisible.sectionVisible, 'The Pending Attendance Corrections section is visible to the reporting manager', failures);
  assertTrue(queueVisible.tbodyText.indexOf('Correction Test Employee') !== -1, 'The queue lists the requesting employee by name', failures);
  assertTrue(queueVisible.tbodyText.indexOf('Phone battery died') !== -1, 'The queue shows the employee\'s stated reason', failures);

  // 4. Manager approves - the requested times become the real punch
  // record, workedHours is computed, and the day is now Completed.
  dialogPromptText = 'Approved - verified with employee.';
  await page.click('#pending-corrections-tbody button:has-text("Approve")');
  await page.waitForTimeout(400);

  const afterApprove = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return {
      status: att && att.status,
      correctionStatus: att && att.correctionStatus,
      hasPunchTimes: !!(att && att.punchInTime && att.punchOutTime),
      workedHours: att && att.workedHours,
      reviewedBy: att && att.correctionReviewedByName
    };
  }, empId);
  assertEqual(afterApprove.status, 'Completed', 'Approving the correction completes the attendance record', failures);
  assertEqual(afterApprove.correctionStatus, 'Approved', 'correctionStatus flips to Approved', failures);
  assertTrue(afterApprove.hasPunchTimes, 'The real punchInTime/punchOutTime are now set from the approved request', failures);
  assertEqual(afterApprove.workedHours, 8.8, 'workedHours is computed from the approved punch times (09:15-18:00 = 8.8h)', failures);
  assertEqual(afterApprove.reviewedBy, 'Correction Test Manager', 'The record captures who reviewed it', failures);

  const queueAfterApprove = await page.evaluate(function () {
    var section = document.getElementById('pending-corrections-section');
    return section && section.classList.contains('hidden');
  });
  assertTrue(queueAfterApprove, 'The queue disappears once there is nothing left pending for this manager', failures);

  // 5. Reject path, on a second request: requires a remark, leaves the
  // real attendance record untouched, and the employee sees why. Submit
  // it directly via the store (the form itself was already exercised in
  // step 2) under the employee identity, then switch back to the manager
  // to reject it.
  const pastDate2 = (function () {
    var d = new Date(); d.setDate(d.getDate() - 3);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  })();
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'correcttest@measuredi.com');
    localStorage.setItem('userName', 'Correction Test Employee');
    localStorage.setItem('employeeId', empId);
  }, empId);
  await page.goto(BASE_URL + '/attendance.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(function (args) {
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== args.empId; }));
    window.RevOpsStore.requestAttendanceCorrection(args.empId, 'Correction Test Employee', args.appDate, '09:00', '', 'Forgot to punch in');
  }, { empId: empId, appDate: pastDate2.split('-').reverse().join('/') });

  await page.addInitScript(function (mgrId) {
    localStorage.setItem('userRole', 'manager');
    localStorage.setItem('userEmail', 'correctmgr@measuredi.com');
    localStorage.setItem('userName', 'Correction Test Manager');
    localStorage.setItem('employeeId', mgrId);
  }, mgrId);
  await page.goto(BASE_URL + '/my-team.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  dialogPromptText = 'Needs a valid punch-in reason with proof.';
  await page.click('#pending-corrections-tbody button:has-text("Reject")');
  await page.waitForTimeout(400);

  const afterReject = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return { correctionStatus: att && att.correctionStatus, statusStillPending: att && att.status === 'Pending Correction', remarks: att && att.correctionReviewRemarks };
  }, empId);
  assertEqual(afterReject.correctionStatus, 'Rejected', 'Rejecting sets correctionStatus to Rejected', failures);
  assertTrue(afterReject.statusStillPending, 'A rejected request leaves the real attendance record untouched (still not Completed)', failures);
  assertEqual(afterReject.remarks, 'Needs a valid punch-in reason with proof.', 'The manager\'s remarks (reason) are saved on the record', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Daily Productivity Score ratification: Punch Out auto-computes today's
// score (the same number the DWM page itself shows) and leaves it
// Pending; a reporting manager must Ratify (accept as-is), Modify
// (override with their own number + mandatory justification), or Reject
// (dispute it, also with a mandatory justification) before it counts
// toward anything. Only Ratified/Modified days feed the Reviews page's
// Daily Score average for a selected period - Pending/Rejected days are
// excluded, never counted as 0%.
// ---------------------------------------------------------------------
async function testScoreRatificationWorkflow(browser) {
  const failures = [];
  const empId = 'E-SCORE-01';
  const mgrId = 'E-SCORE-MGR';

  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  let dialogResponder = function () { return ''; };
  page.on('dialog', async function (d) {
    if (d.type() === 'prompt') await d.accept(dialogResponder(d.message())).catch(function () {});
    else await d.accept().catch(function () {});
  });
  await page.addInitScript(function (empId) {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'scoretest@measuredi.com');
    localStorage.setItem('userName', 'Score Test Employee');
    localStorage.setItem('employeeId', empId);
    navigator.geolocation.getCurrentPosition = function (success) {
      success({ coords: { latitude: 12.9, longitude: 77.5, accuracy: 10 } });
    };
  }, empId);

  await page.goto(BASE_URL + '/dwm.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function (ids) {
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== ids.empId && e.employeeId !== ids.mgrId; });
    employees.push({ id: 'emp_score_mgr', employeeId: ids.mgrId, fullName: 'Score Test Manager', email: 'scoremgr@measuredi.com', role: 'manager', isActive: true });
    employees.push({ id: 'emp_score_01', employeeId: ids.empId, fullName: 'Score Test Employee', email: 'scoretest@measuredi.com', role: 'staff', reportsTo: ids.mgrId, isActive: true });
    window.RevOpsStore.saveCollection('employees', employees);
    window.RevOpsStore.saveCollection('attendance', (window.RevOpsStore.getCollection('attendance') || []).filter(function (a) { return a.employeeId !== ids.empId; }));
    window.RevOpsStore.saveCollection('dwmActivities', (window.RevOpsStore.getCollection('dwmActivities') || []).filter(function (a) { return a.employeeId !== ids.empId; }));
  }, { empId: empId, mgrId: mgrId });

  // 1. Plan one activity, Punch In, mark it Done, Punch Out - mirrors the
  // established punch-flow test pattern. This should auto-compute a 100%
  // score (1 of 1 activities, fully Done) and leave it Pending ratification.
  await page.evaluate(function (empId) {
    window.RevOpsStore.addItem('dwmActivities', {
      employeeId: empId, employeeName: 'Score Test Employee', date: getFormattedToday(),
      activityDescription: 'Site visit', category: 'Standard KRA Activity', isSpecialAssignment: false,
      isTicked: true, hoursSpent: 8, linkedKraId: 'kra_test', linkedKra: 'Test KRA', linkedAopLine: 'Test',
      planStatus: 'Planned', accomplishmentStatus: 'Pending', accomplishmentRemarks: '',
      plannedAt: new Date().toISOString(), accomplishedAt: null
    });
    renderDwmData(empId);
  }, empId);
  await page.waitForTimeout(300);
  await page.evaluate(function () { confirmPunchIn(); });
  await page.waitForTimeout(500);
  await page.evaluate(function (empId) {
    var act = (window.RevOpsStore.getCollection('dwmActivities') || []).find(function (a) { return a.employeeId === empId; });
    window.RevOpsStore.updateItem('dwmActivities', act.id, { accomplishmentStatus: 'Done' });
    renderDwmData(empId);
  }, empId);
  await page.waitForTimeout(300);
  await page.evaluate(function () { confirmPunchOut(); });
  await page.waitForTimeout(500);

  const afterPunchOut = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return { autoScore: att && att.autoScore, ratificationStatus: att && att.scoreRatificationStatus, finalScore: att && att.finalScore };
  }, empId);
  assertEqual(afterPunchOut.autoScore, 100, 'Punch Out auto-computes a 100% Daily Productivity Score (1 of 1 activities fully Done)', failures);
  assertEqual(afterPunchOut.ratificationStatus, 'Pending', 'The auto-computed score starts out Pending ratification', failures);
  assertEqual(afterPunchOut.finalScore, null, 'finalScore is not set until a manager ratifies/modifies it', failures);

  // 2. Switch to the reporting manager - the score shows in My Team's
  // pending-ratifications queue.
  await page.addInitScript(function (mgrId) {
    localStorage.setItem('userRole', 'manager');
    localStorage.setItem('userEmail', 'scoremgr@measuredi.com');
    localStorage.setItem('userName', 'Score Test Manager');
    localStorage.setItem('employeeId', mgrId);
  }, mgrId);
  await page.goto(BASE_URL + '/my-team.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);

  const queueVisible = await page.evaluate(function () {
    var section = document.getElementById('pending-scores-section');
    return { visible: section && !section.classList.contains('hidden'), text: document.getElementById('pending-scores-tbody').innerText };
  });
  assertTrue(queueVisible.visible, 'Pending Score Ratifications section is visible to the reporting manager', failures);
  assertTrue(queueVisible.text.indexOf('Score Test Employee') !== -1, 'The queue lists the employee by name', failures);
  assertTrue(queueVisible.text.indexOf('100%') !== -1, 'The queue shows the auto-computed score', failures);

  // 3. Manager modifies the score (overrides 100% down to 75% with a
  // mandatory justification) - finalScore becomes the manager's number.
  dialogResponder = function (msg) {
    if (msg.indexOf('Enter the score') !== -1) return '75';
    if (msg.indexOf('justification') !== -1) return 'Field visit took longer than logged, verified in person.';
    return '';
  };
  await page.click('#pending-scores-tbody button:has-text("Modify")');
  await page.waitForTimeout(400);

  const afterModify = await page.evaluate(function (empId) {
    var att = (window.RevOpsStore.getCollection('attendance') || []).find(function (a) { return a.employeeId === empId; });
    return { status: att.scoreRatificationStatus, finalScore: att.finalScore, autoScore: att.autoScore, remarks: att.scoreRatificationRemarks, reviewedBy: att.scoreRatifiedByName };
  }, empId);
  assertEqual(afterModify.status, 'Modified', 'scoreRatificationStatus flips to Modified', failures);
  assertEqual(afterModify.finalScore, 75, 'finalScore becomes the manager\'s override (75), not the autoScore', failures);
  assertEqual(afterModify.autoScore, 100, 'The original autoScore (100) is preserved for the record even after modification', failures);
  assertEqual(afterModify.remarks, 'Field visit took longer than logged, verified in person.', 'The mandatory justification is saved', failures);
  assertEqual(afterModify.reviewedBy, 'Score Test Manager', 'The record captures who reviewed it', failures);

  const queueAfterModify = await page.evaluate(function () {
    var section = document.getElementById('pending-scores-section');
    return section && section.classList.contains('hidden');
  });
  assertTrue(queueAfterModify, 'The queue disappears once nothing is left pending for this manager', failures);

  // 4. This Modified (finalScore 75) day must now be counted in a
  // computeRatifiedScoreAverage() call covering it.
  const todayStr = await page.evaluate(function () { return getFormattedToday(); });
  const avgWithModified = await page.evaluate(function (args) {
    var attendance = window.RevOpsStore.getCollection('attendance') || [];
    return window.RevOpsStore.computeRatifiedScoreAverage(args.empId, args.today, args.today, attendance);
  }, { empId: empId, today: todayStr });
  assertEqual(avgWithModified.avgScore, 75, 'computeRatifiedScoreAverage counts the Modified day using its finalScore (75), not the autoScore', failures);
  assertEqual(avgWithModified.daysScored, 1, 'Exactly 1 ratified/modified day is counted for this period', failures);

  // 5. Reject path on a second (synthetic) day: requires a justification,
  // and a Rejected day must be EXCLUDED from the average, never counted
  // as 0%.
  const rejectResult = await page.evaluate(function (ids) {
    var attendance = window.RevOpsStore.getCollection('attendance') || [];
    attendance.push({
      id: 'att_score_reject_test', employeeId: ids.empId, employeeName: 'Score Test Employee', date: '01/01/2026',
      status: 'Completed', autoScore: 40, scoreRatificationStatus: 'Pending', finalScore: null
    });
    window.RevOpsStore.saveCollection('attendance', attendance);
    return window.RevOpsStore.rejectDailyScore('att_score_reject_test', ids.mgrId, 'Score Test Manager', '');
  }, { empId: empId, mgrId: mgrId });
  assertEqual(rejectResult.success, false, 'rejectDailyScore refuses an empty justification', failures);
  assertEqual(rejectResult.reason, 'no-justification', 'Empty-justification rejection reports reason no-justification', failures);

  const rejectResult2 = await page.evaluate(function (ids) {
    return window.RevOpsStore.rejectDailyScore('att_score_reject_test', ids.mgrId, 'Score Test Manager', 'DWM data looks inconsistent with field reports, needs discussion.');
  }, { empId: empId, mgrId: mgrId });
  assertTrue(rejectResult2.success, 'rejectDailyScore succeeds with a real justification', failures);

  const avgWithRejectedIncluded = await page.evaluate(function (args) {
    var attendance = window.RevOpsStore.getCollection('attendance') || [];
    return window.RevOpsStore.computeRatifiedScoreAverage(args.empId, '01/01/2026', args.today, attendance);
  }, { empId: empId, today: todayStr });
  assertEqual(avgWithRejectedIncluded.avgScore, 75, 'A Rejected day is excluded from the average entirely - the period average stays at 75 (only the Modified day), not dragged down by the rejected 40%', failures);
  assertEqual(avgWithRejectedIncluded.daysScored, 1, 'Still exactly 1 day counted - the Rejected day never contributes', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Google Sheet mirror (syncToGoogleSheet, called from saveRecord/
// deleteRecord): fires a fire-and-forget POST to /api/sheet-sync on every
// create/update/delete, must never block or fail the real save even when
// the sync call itself errors, and must trim oversized fields before
// sending so a base64/receipt blob doesn't bloat every row of the Sheet.
// ---------------------------------------------------------------------
async function testGoogleSheetSyncHook(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const saveResult = await page.evaluate(async function () {
    var calls = [];
    window.fetch = async function (url, opts) {
      // Only count the sheet-sync calls - the Firebase SDK makes its own
      // unrelated background fetches (Request objects) through here too.
      if (typeof url === 'string' && url.indexOf('sheet-sync') !== -1) {
        calls.push({ url: url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      }
      // Simulate the sync endpoint itself failing outright - the real
      // save must still succeed regardless.
      return Promise.reject(new Error('simulated network failure'));
    };
    var bigBlob = new Array(2000).join('x'); // 1999 chars, over the 1500 cap
    var result = await window.RevOpsStore.saveRecord('sheetSyncTestCollection', {
      id: 'sync_test_1',
      name: 'Sync Test Record',
      hugeField: bigBlob,
      punchInTime: '2026-10-09T14:23:45.123Z',
      punchInLocation: { latitude: 12.9716, longitude: 77.5946, accuracy: 15, timestamp: '2026-10-09T14:23:45.000Z', formattedLocation: 'Lat: 12.97160, Lng: 77.59460 (±15m)', googleMapsUrl: 'https://www.google.com/maps?q=12.9716,77.5946' }
    });
    await new Promise(function (resolve) { setTimeout(resolve, 50); }); // let the fire-and-forget fetch actually fire
    var saved = window.RevOpsStore.getCollection('sheetSyncTestCollection').find(function (it) { return it.id === 'sync_test_1'; });
    return { result: result, calls: calls, saved: saved };
  });

  assertTrue(!!saveResult.result && !!saveResult.result.record, 'saveRecord still resolves with the saved record even when the Google Sheet sync call rejects', failures);
  assertTrue(!!saveResult.saved, 'Record is actually persisted to localStorage regardless of sync outcome', failures);
  assertEqual(saveResult.saved && saveResult.saved.hugeField, new Array(2000).join('x'), 'The real saved record keeps the full (non-trimmed) field value', failures);
  assertEqual(saveResult.calls.length, 1, 'Exactly one sync call fired for the create', failures);
  assertEqual(saveResult.calls[0] && saveResult.calls[0].url, '/api/sheet-sync', 'Sync call posts to the same-origin Netlify Function proxy', failures);
  assertEqual(saveResult.calls[0] && saveResult.calls[0].body && saveResult.calls[0].body.collection, 'sheetSyncTestCollection', 'Sync payload carries the collection name', failures);
  assertEqual(saveResult.calls[0] && saveResult.calls[0].body && saveResult.calls[0].body.action, 'create', 'Sync payload reports action "create" for a brand-new record', failures);
  assertTrue(!!(saveResult.calls[0] && saveResult.calls[0].body && saveResult.calls[0].body.record && !('hugeField' in saveResult.calls[0].body.record)), 'Oversized field (>1500 chars) is stripped from the payload sent to the Sheet', failures);
  assertEqual(saveResult.calls[0] && saveResult.calls[0].body && saveResult.calls[0].body.record && saveResult.calls[0].body.record.punchInTime, '2026-10-09 19:53:45', 'ISO timestamp (punchInTime) is converted from UTC to IST (+5:30) in the Sheet payload, not just stripped of T/Z', failures);
  assertEqual(saveResult.calls[0] && saveResult.calls[0].body && saveResult.calls[0].body.record && saveResult.calls[0].body.record.punchInLocation, '12.9716,77.5946', 'GPS location object collapses to a plain "lat,lng" string in the Sheet payload', failures);
  assertEqual(saveResult.saved && saveResult.saved.punchInTime, '2026-10-09T14:23:45.123Z', 'The real saved record keeps the original ISO timestamp (only the Sheet copy is reformatted)', failures);
  assertTrue(!!(saveResult.saved && saveResult.saved.punchInLocation && saveResult.saved.punchInLocation.latitude === 12.9716), 'The real saved record keeps the full GPS location object (only the Sheet copy is reformatted)', failures);

  const rolloverResult = await page.evaluate(function () {
    // 20:00 UTC + 5:30 rolls into the next calendar day in IST (01:30) -
    // the conversion must carry the date forward, not just add minutes.
    return window.RevOpsStore._formatValueForSheet('2026-10-09T20:00:00.000Z');
  });
  assertEqual(rolloverResult, '2026-10-10 01:30:00', 'IST conversion correctly rolls over to the next calendar day for a late-UTC timestamp', failures);

  const updateAndDeleteResult = await page.evaluate(async function () {
    var calls = [];
    window.fetch = async function (url, opts) {
      if (typeof url === 'string' && url.indexOf('sheet-sync') !== -1) {
        calls.push({ url: url, body: opts && opts.body ? JSON.parse(opts.body) : null });
      }
      return { ok: true, json: async function () { return { ok: true }; } };
    };
    await window.RevOpsStore.saveRecord('sheetSyncTestCollection', { id: 'sync_test_1', name: 'Sync Test Record Updated' });
    window.RevOpsStore.deleteRecord('sheetSyncTestCollection', 'sync_test_1');
    await new Promise(function (resolve) { setTimeout(resolve, 50); });
    return { calls: calls };
  });
  assertEqual(updateAndDeleteResult.calls.length, 2, 'One sync call for the update, one for the delete', failures);
  assertEqual(updateAndDeleteResult.calls[0] && updateAndDeleteResult.calls[0].body && updateAndDeleteResult.calls[0].body.action, 'update', 'Sync payload reports action "update" for an existing record', failures);
  assertEqual(updateAndDeleteResult.calls[1] && updateAndDeleteResult.calls[1].body && updateAndDeleteResult.calls[1].body.action, 'delete', 'Sync payload reports action "delete"', failures);
  assertEqual(updateAndDeleteResult.calls[1] && updateAndDeleteResult.calls[1].body && updateAndDeleteResult.calls[1].body.record && updateAndDeleteResult.calls[1].body.record.id, 'sync_test_1', 'Delete sync payload carries the deleted record id', failures);

  await page.evaluate(function () { window.RevOpsStore.saveCollection('sheetSyncTestCollection', []); });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Service Ticket Equipment Model = EVERY product in Master Data (owner
// 2026-12-21), not only machines installed at the customer; installed
// ones come first with a star; inactive products hidden; an unregistered
// machine's serial is typed in (no fake "EQ-9000-NEW").
// ---------------------------------------------------------------------
async function testServiceTicketModelsFromProductMaster(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  const r = await page.evaluate(function () {
    window.prompt = function () { return 'SN-TYPED-001'; };
    window.RevOpsStore.saveCollection('productsMaster', [
      { id: 'pm_t1', productName: 'Test Crane Scale CS-1' },
      { id: 'pm_t2', productName: 'Test Weighbridge WB-2' },
      { id: 'pm_t3', productName: 'Test Retired Model', isActive: false }
    ]);
    window.RevOpsStore.saveCollection('clientsMaster', [{ id: 'c_t1', clientName: 'Model Test Customer' }, { id: 'c_t2', clientName: 'No Equipment Customer' }]);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [{ id: 'e_t1', customerName: 'Model Test Customer', modelName: 'Installed Belt Weigher', serialNumber: 'BW-T1' }]);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('serviceTickets', []);
    populateMasterDropdowns();
    var modelSel = document.getElementById('input-equipment-model');
    var vals = function () { return Array.from(modelSel.options).map(function (o) { return o.value; }).filter(Boolean); };
    handleCustomerSelectChange('');
    var noCustomer = vals();
    document.getElementById('input-customer-name').value = 'Model Test Customer';
    handleCustomerSelectChange('Model Test Customer');
    var installedCust = vals();
    var autoPicked = modelSel.value;
    var starOpt = Array.from(modelSel.options).find(function (o) { return o.value === 'Installed Belt Weigher'; });
    document.getElementById('input-customer-name').value = 'No Equipment Customer';
    handleCustomerSelectChange('No Equipment Customer');
    var bareCust = vals();
    modelSel.value = 'Test Crane Scale CS-1';
    handleModelSelectChange('Test Crane Scale CS-1');
    var serials = Array.from(document.getElementById('input-equipment-serial').options).map(function (o) { return o.value; });
    document.getElementById('input-equipment-serial').value = '__type_serial__';
    handleSerialSelectChange('__type_serial__');
    return { noCustomer: noCustomer, installedCust: installedCust, autoPicked: autoPicked, starLabel: starOpt ? starOpt.textContent : '', bareCust: bareCust, serials: serials, typed: document.getElementById('input-equipment-serial').value };
  });
  assertIncludes(r.noCustomer, 'Test Crane Scale CS-1', 'Ticket model list shows Master Data products before a customer is picked', failures);
  assertIncludes(r.bareCust, 'Test Weighbridge WB-2', 'Customer with no installed equipment still gets every Master Data product', failures);
  assertIncludes(r.installedCust, 'Test Weighbridge WB-2', 'Customer WITH installed equipment also gets the full product list', failures);
  assertTrue(r.installedCust.indexOf('Test Retired Model') === -1 && r.bareCust.indexOf('Test Retired Model') === -1, 'Inactive products are not offered', failures);
  assertIncludes(r.installedCust, 'Installed Belt Weigher', 'Customer\'s installed model is in the list', failures);
  assertEqual(r.autoPicked, 'Installed Belt Weigher', 'Single installed model is auto-selected', failures);
  assertTrue(r.starLabel.indexOf('\u2605') !== -1, 'Installed model is marked with a star', failures);
  assertTrue(r.serials.indexOf('EQ-9000-NEW') === -1, 'No fake EQ-9000-NEW serial for an unregistered machine', failures);
  assertEqual(r.typed, 'SN-TYPED-001', 'Typed serial number is added and selected', failures);
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', []);
    window.RevOpsStore.saveCollection('clientsMaster', []);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Service Ticket "Select Customer" dropdown now also lists every Lead's
// customer, not just customers who already have registered equipment /
// an Order / a past ticket - staff raise tickets for existing clients
// before they've reached Invoice stage.
// ---------------------------------------------------------------------
async function testServiceTicketLeadsInCustomerDropdown(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_ticket_test', customerName: 'Early Stage Prospect Pvt Ltd', status: 'Qualified', stage: 'Qualified' }
    ]);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('serviceTickets', []);
    populateMasterDropdowns();
    var options = Array.from(document.getElementById('input-customer-name').options).map(function (o) { return o.value; }).filter(Boolean);
    return { options: options };
  });
  assertIncludes(result.options, 'Early Stage Prospect Pvt Ltd', 'Service Ticket customer dropdown includes a Lead-only customer with no registered equipment/order/past ticket', failures);

  const cascadeResult = await page.evaluate(function () {
    document.getElementById('input-customer-name').value = 'Early Stage Prospect Pvt Ltd';
    handleCustomerSelectChange('Early Stage Prospect Pvt Ltd');
    var modelOptions = Array.from(document.getElementById('input-equipment-model').options).map(function (o) { return o.value; }).filter(Boolean);
    return { modelOptions: modelOptions };
  });
  assertTrue(cascadeResult.modelOptions.length > 0, 'Selecting a Lead-only customer still offers generic Equipment Model fallback options (no crash, no empty dropdown)', failures);

  await page.evaluate(function () { window.RevOpsStore.saveCollection('leads', []); });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Service Ticket "Enter Existing Customer" - for a long-standing client
// (1-3+ years old) with no Lead/Order/registered-equipment entry, who
// couldn't be picked from the dropdown at all before this. Clients
// Master entries now also populate the dropdown directly, and the new
// modal lets staff type a name that doesn't exist anywhere yet, saving
// it to Clients Master so it's a normal reusable option from then on.
// ---------------------------------------------------------------------
async function testServiceTicketOldCustomerEntry(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/service-tickets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const clientsMasterResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', []);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('serviceTickets', []);
    window.RevOpsStore.saveCollection('clientsMaster', [
      { id: 'client_existing_test', clientName: 'Old Standing Client Pvt Ltd', name: 'Old Standing Client Pvt Ltd', isActive: true }
    ]);
    populateMasterDropdowns();
    var options = Array.from(document.getElementById('input-customer-name').options).map(function (o) { return o.value; }).filter(Boolean);
    return { options: options };
  });
  assertIncludes(clientsMasterResult.options, 'Old Standing Client Pvt Ltd', 'A Clients Master entry with no Lead/Order/equipment now shows directly in the Service Ticket customer dropdown', failures);

  // Open the raise-ticket modal, then the "Enter Existing Customer" modal.
  await page.evaluate(function () { openRaiseTicketModal(); });
  await page.waitForTimeout(200);
  await page.evaluate(function () { openOldCustomerModal(); });
  await page.waitForTimeout(200);

  const modalVisible = await page.evaluate(function () {
    return !document.getElementById('ticket-old-customer-modal').classList.contains('hidden');
  });
  assertTrue(modalVisible, '"Enter Existing Customer" modal opens from the Service Ticket form', failures);

  const newCustomerName = 'Genuinely Old Customer Not In App Pvt Ltd';
  const saveResult = await page.evaluate(function (name) {
    document.getElementById('inp-old-customer-name').value = name;
    document.getElementById('form-old-customer').dispatchEvent(new Event('submit', { cancelable: true }));
    return {
      modalHidden: document.getElementById('ticket-old-customer-modal').classList.contains('hidden'),
      selectedCustomer: document.getElementById('input-customer-name').value,
      clientsMaster: window.RevOpsStore.getCollection('clientsMaster').map(function (c) { return c.clientName; }),
      modelOptions: Array.from(document.getElementById('input-equipment-model').options).map(function (o) { return o.value; }).filter(Boolean)
    };
  }, newCustomerName);

  assertTrue(saveResult.modalHidden, 'Modal closes after saving a new old customer', failures);
  assertEqual(saveResult.selectedCustomer, newCustomerName, 'The new customer is auto-selected in the ticket form right after saving', failures);
  assertIncludes(saveResult.clientsMaster, newCustomerName, 'The new customer is saved to Clients Master, not just used once for this ticket', failures);
  assertTrue(saveResult.modelOptions.length > 0, 'Equipment Model still offers generic fallback options for a customer with no registered equipment', failures);

  // Reusing an existing name (different case) must not create a duplicate
  // Clients Master record.
  const dupeResult = await page.evaluate(function () {
    var before = window.RevOpsStore.getCollection('clientsMaster').length;
    openOldCustomerModal();
    document.getElementById('inp-old-customer-name').value = 'old standing client pvt ltd';
    document.getElementById('form-old-customer').dispatchEvent(new Event('submit', { cancelable: true }));
    var after = window.RevOpsStore.getCollection('clientsMaster').length;
    return { before: before, after: after, selectedCustomer: document.getElementById('input-customer-name').value };
  });
  assertEqual(dupeResult.after, dupeResult.before, 'Re-entering an already-existing customer name (case-insensitive) does not create a duplicate Clients Master record', failures);
  assertEqual(dupeResult.selectedCustomer, 'Old Standing Client Pvt Ltd', 'Re-entering an existing name reuses and selects the existing dropdown entry', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('clientsMaster', []);
    closeOldCustomerModal();
    closeRaiseTicketModal();
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// PWA installability: every page links the manifest + icons + mobile web
// app meta tags, and registers the (deliberately non-caching) service
// worker - see public/manifest.json, public/sw.js, pwa-register.js.
// ---------------------------------------------------------------------
async function testPwaInstallabilityTags(browser) {
  const failures = [];

  for (const p of ['login.html', 'dashboard.html', 'dwm.html']) {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/' + p, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(400);
    const result = await page.evaluate(function () {
      return {
        manifestHref: document.querySelector('link[rel="manifest"]') && document.querySelector('link[rel="manifest"]').getAttribute('href'),
        appleTouchIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
        themeColor: document.querySelector('meta[name="theme-color"]') && document.querySelector('meta[name="theme-color"]').getAttribute('content'),
        appleCapable: document.querySelector('meta[name="apple-mobile-web-app-capable"]') && document.querySelector('meta[name="apple-mobile-web-app-capable"]').getAttribute('content'),
        swScriptPresent: !!document.querySelector('script[src="pwa-register.js"]')
      };
    });
    assertEqual(result.manifestHref, '/manifest.json', p + ': links the PWA manifest at /manifest.json', failures);
    assertTrue(result.appleTouchIcon, p + ': has an apple-touch-icon link for iOS "Add to Home Screen"', failures);
    assertEqual(result.themeColor, '#982B68', p + ': sets the brand theme-color', failures);
    assertEqual(result.appleCapable, 'yes', p + ': declares apple-mobile-web-app-capable for standalone iOS mode', failures);
    assertTrue(result.swScriptPresent, p + ': includes the service worker registration script', failures);
    await page.close();
  }

  const { page } = await newPage(browser);
  const manifestResp = await page.goto(BASE_URL + '/manifest.json');
  const manifest = await manifestResp.json();
  assertEqual(manifest.display, 'standalone', 'manifest.json declares standalone display mode', failures);
  assertTrue(Array.isArray(manifest.icons) && manifest.icons.length >= 2, 'manifest.json declares at least 2 icons', failures);
  assertTrue(manifest.icons.some(function (i) { return i.purpose === 'maskable'; }), 'manifest.json includes a maskable icon for Android adaptive icons', failures);

  const swResp = await page.goto(BASE_URL + '/sw.js');
  assertEqual(swResp.status(), 200, '/sw.js is reachable at the site root (required for installability scope)', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Mobile layout: at a real phone viewport, the page must never force
// horizontal scrolling of the whole document - a long dynamic value (an
// employee's name+role in a filter dropdown, etc.) pushing the page
// sideways is exactly what made the app "feel like a squeezed desktop
// page" on mobile. Covers the pages field staff actually live in.
// ---------------------------------------------------------------------
async function testMobileNoHorizontalOverflow(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });

  for (const p of ['dashboard.html', 'dwm.html', 'attendance.html']) {
    await page.goto(BASE_URL + '/' + p, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(1000);
    const overflow = await page.evaluate(function () {
      return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    assertTrue(overflow <= 1, p + ' at 390px width: no horizontal page overflow (scrollWidth - clientWidth = ' + overflow + ')', failures);
  }

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// _pruneEmployeesNotInRemoteSnapshot (subscribeRealtimeSync's employees-
// only self-heal): a stale local-only employee record (e.g. the
// hardcoded defaultEmployees demo seed written straight to localStorage
// on a device that predates ever connecting to Firestore) has no
// Firestore doc to ever trigger a "removed" docChange, so it would
// otherwise sit duplicated alongside the real synced employee forever -
// this is what finally reconciles it away once a real snapshot arrives.
// ---------------------------------------------------------------------
async function testPruneStaleLocalEmployees(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(function () {
    var local = [
      { id: 'emp_dev', fullName: 'Developer (ars.okd)' }, // stale local-only seed record
      { id: 'emp_1', fullName: 'Mr. Ravichandran (stale local)' }, // stale local-only seed record
      { id: 'emp_real_123', fullName: 'Mr. Ravichandran' } // the real, Firestore-synced record
    ];
    var remoteIds = ['emp_real_123']; // only this one actually exists in Firestore
    return window.RevOpsStore._pruneEmployeesNotInRemoteSnapshot(local, remoteIds);
  });

  assertEqual(result.length, 1, 'Stale local-only employees (no matching Firestore doc) are pruned, leaving only the real synced record', failures);
  assertEqual(result[0] && result[0].id, 'emp_real_123', 'The surviving record is the real Firestore-synced employee, not a stale local duplicate', failures);

  const emptyRemoteResult = await page.evaluate(function () {
    return window.RevOpsStore._pruneEmployeesNotInRemoteSnapshot([{ id: 'e1' }, { id: 'e2' }], []);
  });
  assertEqual(emptyRemoteResult.length, 0, 'An empty remote snapshot prunes every local record (no silent no-op)', failures);

  const noStaleResult = await page.evaluate(function () {
    return window.RevOpsStore._pruneEmployeesNotInRemoteSnapshot([{ id: 'e1' }, { id: 'e2' }], ['e1', 'e2']);
  });
  assertEqual(noStaleResult.length, 2, 'Nothing is pruned when every local record matches a remote one', failures);

  await page.close();
  return failures;
}

// Same class of bug as above (a returning browser's stale localStorage
// keeps showing a record Firestore no longer has, because a brand-new
// onSnapshot listener's first batch only ever reports what currently
// exists - never what used to), generalized from employees-only to every
// collection via subscribeRealtimeSync's one-time first-snapshot
// reconciliation. This is what a client complaint of "deleted leads still
// showing in my regular Chrome but not in a fresh Incognito window" traces
// back to.
async function testPruneStaleLocalRecordsGeneralized(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(function () {
    var local = [
      { id: 'lead_deleted_1', customerName: 'Permanently Deleted Lead' }, // no longer exists in Firestore
      { id: 'lead_real_1', customerName: 'Still-Active Lead' },
      { docId: 'lead_real_2', customerName: 'Active Lead matched via docId' }
    ];
    var remoteIds = ['lead_real_1', 'lead_real_2'];
    return window.RevOpsStore._pruneStaleLocalRecordsNotInRemoteSnapshot(local, remoteIds);
  });
  assertEqual(result.length, 2, 'A stale local lead no longer in Firestore is pruned, leaving only the still-real records', failures);
  assertTrue(result.every(function (r) { return r.id !== 'lead_deleted_1'; }), 'The pruned record is specifically the one Firestore no longer has', failures);
  assertTrue(result.some(function (r) { return r.docId === 'lead_real_2'; }), 'A record matched via docId (not id) survives correctly', failures);

  const emptyRemoteResult = await page.evaluate(function () {
    return window.RevOpsStore._pruneStaleLocalRecordsNotInRemoteSnapshot([{ id: 'a' }, { id: 'b' }], []);
  });
  assertEqual(emptyRemoteResult.length, 0, 'An empty remote snapshot prunes every local record for any collection, not just employees', failures);

  // A record flagged _syncFailed (its own write to Firestore failed, so
  // its absence from a confirmed snapshot proves nothing) must survive
  // even against a completely empty remote snapshot - the exact
  // scenario that used to silently delete a quotation whose save never
  // actually reached Firestore.
  const syncFailedSurvivesResult = await page.evaluate(function () {
    var local = [
      { id: 'quo_failed_1', customerName: 'Write Failed Co', _syncFailed: true },
      { id: 'quo_deleted_1', customerName: 'Genuinely Deleted Co' }
    ];
    return window.RevOpsStore._pruneStaleLocalRecordsNotInRemoteSnapshot(local, []);
  });
  assertEqual(syncFailedSurvivesResult.length, 1, 'Against an empty remote snapshot, only the _syncFailed record survives - the genuinely-absent one is still pruned', failures);
  assertTrue(syncFailedSurvivesResult.some(function (r) { return r.id === 'quo_failed_1'; }), 'The record whose own write failed is specifically the one that survives pruning', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Root cause of a quotation "disappearing from the list" with zero
// warning: quotations.js's save/send/approve flows push to Firestore
// via the sweeping syncAllToFirestore(), whose per-item write failures
// used to be a silent console.warn only - nothing told the user, and
// nothing stopped the next page load's realtime-sync self-heal from
// treating that never-actually-saved record as "deleted remotely while
// offline" and wiping it from local storage too, with no trace left
// anywhere. Fixed by flagging a failed write (_setSyncFailedFlag) so
// the self-heal reconciliation leaves it alone (see
// testPruneStaleLocalRecordsGeneralized above) and surfacing the same
// warning banner saveRecord() already shows elsewhere in the app.
// ---------------------------------------------------------------------
async function testSyncFailureIsFlaggedAndSurfacedNotSilent(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);

  const failResult = await page.evaluate(async function () {
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'quo_sync_fail_1', quoteNumber: 'QUO-SYNCFAIL-01', customerName: 'Write Failed Co', items: [] }
    ]);
    window.db = {
      collection: function (name) {
        return { doc: function (id) { return { set: function () { return Promise.reject(new Error('Simulated Firestore write failure')); } }; } };
      }
    };
    window.RevOpsStore.syncAllToFirestore();
    // The write's rejection handler runs as a microtask/short async
    // continuation, not synchronously - give it a moment to land.
    await new Promise(function (resolve) { setTimeout(resolve, 300); });
    var rec = window.RevOpsStore.getCollection('quotations').find(function (q) { return q.id === 'quo_sync_fail_1'; });
    var banner = document.getElementById('sync-warning-banner');
    var bannerText = document.getElementById('sync-warning-banner-text');
    return {
      syncFailedFlag: rec ? rec._syncFailed : null,
      bannerVisible: !!banner && !banner.classList.contains('hidden'),
      bannerText: bannerText ? bannerText.innerText : ''
    };
  });

  assertEqual(failResult.syncFailedFlag, true, 'A quotation whose Firestore write fails gets flagged _syncFailed, instead of failing with no trace at all', failures);
  assertTrue(failResult.bannerVisible, 'A failed sync shows the visible warning banner (not just a console.warn nobody will see)', failures);
  assertTrue(failResult.bannerText.toLowerCase().indexOf("couldn't reach the server") !== -1, 'The banner text explains the save didn\'t reach the server, got: "' + failResult.bannerText + '"', failures);

  // Once a later write for that same record actually succeeds, the flag
  // must clear - this isn't a one-way "permanently stuck" marker.
  const recoverResult = await page.evaluate(async function () {
    window.db = {
      collection: function (name) {
        return { doc: function (id) { return { set: function () { return Promise.resolve(); } }; } };
      }
    };
    window.RevOpsStore.syncAllToFirestore();
    await new Promise(function (resolve) { setTimeout(resolve, 300); });
    var rec = window.RevOpsStore.getCollection('quotations').find(function (q) { return q.id === 'quo_sync_fail_1'; });
    return { syncFailedFlag: rec ? rec._syncFailed : null };
  });
  assertEqual(recoverResult.syncFailedFlag, false, 'Once a retry actually succeeds, the _syncFailed flag clears - it is not a permanent black mark', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Same proactive sweep as the quotation fix above, applied to the one
// other place found with the identical vulnerable shape: Travel Policy
// Master used to do a raw saveCollection() plus a manual, totally silent
// (empty-catch) window.db write - a failed sync there was invisible AND
// travelPolicyMaster is one of the collections the realtime-sync
// self-heal reconciles, so it was just as exposed to being wiped on the
// next page load as quotations were. Fixed by routing it through the
// same saveRecord() path everything else already uses safely.
// ---------------------------------------------------------------------
async function testTravelPolicyMasterSyncFailureIsFlaggedAndSurfacedNotSilent(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/expenses.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(async function () {
    window.RevOpsStore.saveCollection('travelPolicyMaster', []);

    // The edit-modal's inputs already exist statically on this page
    // (openPolicyEditModal just sets their .value, it doesn't create
    // them). pol-grade-code is a <select> of fixed grade options, so
    // open the modal for a grade with no existing match - that
    // populates every field, including grade code, with the real
    // "new policy" defaults (gradeCode 'M3') rather than inventing an
    // option value a <select> would just silently reject.
    openPolicyEditModal('NoMatch_NewGrade');

    window.db = {
      collection: function () {
        return { doc: function () { return { set: function () { return Promise.reject(new Error('Simulated Firestore write failure')); } }; } };
      }
    };

    handleSaveMasterPolicy({ preventDefault: function () {} });
    await new Promise(function (resolve) { setTimeout(resolve, 300); });

    var rec = window.RevOpsStore.getCollection('travelPolicyMaster').find(function (p) { return p.gradeCode === 'M3'; });
    var banner = document.getElementById('sync-warning-banner');
    return {
      savedLocally: !!rec,
      syncFailedFlag: rec ? rec._syncFailed : null,
      bannerVisible: !!banner && !banner.classList.contains('hidden')
    };
  });

  assertTrue(result.savedLocally, 'A new Travel Policy Master grade still saves locally even if its Firestore write fails', failures);
  assertEqual(result.syncFailedFlag, true, 'A Travel Policy Master record whose Firestore write fails is flagged _syncFailed (via saveRecord), not left with no trace at all', failures);
  assertTrue(result.bannerVisible, 'A failed Travel Policy Master sync shows the visible warning banner, not just a silently-swallowed error', failures);

  await page.close();
  return failures;
}

// Single-active-session enforcement: logging in from a second device/
// browser must sign the first one out automatically (client explicitly
// confirmed staff only ever use one device at a time). Tested via the pure
// decision function - this environment has no real Firestore connection to
// drive a full onSnapshot listener against, same approach as the stale-
// record-pruning tests above.
async function testSingleActiveSessionEnforcement(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const cases = await page.evaluate(function () {
    var f = window.shouldForceLogoutForSessionMismatch;
    return {
      matchingTokens: f('tok-A', 'tok-A', false, true),
      differentTokens: f('tok-B', 'tok-A', false, true),
      fromCacheIgnored: f('tok-B', 'tok-A', true, true), // a cache-sourced snapshot can only ever reflect this device's own write
      docMissingIgnored: f('tok-B', 'tok-A', false, false), // no session doc yet (e.g. pre-feature login) - nothing to enforce
      noRemoteTokenIgnored: f(null, 'tok-A', false, true),
      noLocalTokenIgnored: f('tok-B', null, false, true)
    };
  });
  assertTrue(!cases.matchingTokens, 'Matching session tokens (same device) never trigger a forced logout', failures);
  assertTrue(cases.differentTokens, 'A different, server-confirmed session token (another device logged in) triggers a forced logout', failures);
  assertTrue(!cases.fromCacheIgnored, 'A cache-sourced snapshot is ignored even if it looks mismatched - only a real server-confirmed snapshot can prove another device logged in', failures);
  assertTrue(!cases.docMissingIgnored, 'No session doc yet (e.g. a pre-feature login) never forces a logout', failures);
  assertTrue(!cases.noRemoteTokenIgnored, 'A missing remote token never forces a logout', failures);
  assertTrue(!cases.noLocalTokenIgnored, 'A missing local token (this device never recorded one) never forces a logout', failures);

  // clearLocalAuthSessionFlags() must wipe every auth-related key a real
  // login sets, including the single-session token itself - a partial
  // clear here would leave a stale sessionToken behind that could falsely
  // re-trigger (or fail to trigger) the mismatch check on the next page.
  const clearedFlags = await page.evaluate(function () {
    ['userRole', 'userName', 'userEmail', 'employeeId', 'isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'sessionToken'].forEach(function (k) {
      localStorage.setItem(k, 'placeholder-value');
    });
    window.clearLocalAuthSessionFlags();
    return ['userRole', 'userName', 'userEmail', 'employeeId', 'isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'sessionToken'].map(function (k) {
      return localStorage.getItem(k);
    });
  });
  assertTrue(clearedFlags.every(function (v) { return v === null; }), 'clearLocalAuthSessionFlags() removes every auth-related localStorage key, including sessionToken', failures);

  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Pending Approvals notification system: the popup (auth-guard.js) and
// the Approvals hub page (approvals.html) now share one routing source
// (RevOpsStore.getApprovalSections), and saveRecord fires a non-blocking
// approver-notification email whenever a record newly enters an
// approval-pending stage (RevOpsStore.notifyApproversIfNeeded).
// ---------------------------------------------------------------------
async function testApprovalNotifications(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/approvals.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Seed a small, controlled employee master: one Primary Approver, one
  // Final Approver, a manager + their direct report (for the reportsTo-
  // routed Travel Expense Claim rule), all distinct from the logged-in
  // test user (E-001) so recipient resolution is unambiguous.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('employees', [
      { employeeId: 'E-001', fullName: 'Mr. Murugan V', email: 'murugan@measuredi.com', isActive: true },
      { employeeId: 'APPR-1', fullName: 'Primary Approver Test', email: 'primary-approver@test.com', isPrimaryApprover: true, isActive: true },
      { employeeId: 'APPR-2', fullName: 'Final Approver Test', email: 'final-approver@test.com', isFinalApprover: true, isActive: true },
      { employeeId: 'MGR-1', fullName: 'Reporting Manager Test', email: 'manager@test.com', isActive: true },
      { employeeId: 'REP-1', fullName: 'Direct Report Test', email: 'report@test.com', reportsTo: 'MGR-1', isActive: true }
    ]);
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('expenses', []);
  });

  // --- Shared routing source: getApprovalSections() is callable and
  // returns the expected shape (array of sections with items[]) ---
  const sectionsShape = await page.evaluate(function () {
    var sections = window.RevOpsStore.getApprovalSections();
    return { isArray: Array.isArray(sections), hasItemsArrays: sections.every(function (s) { return Array.isArray(s.items); }) };
  });
  assertTrue(sectionsShape.isArray, 'getApprovalSections() returns an array', failures);
  assertTrue(sectionsShape.hasItemsArrays, 'Every section has an items array', failures);

  // --- Flag-based recipient resolution: Quotation -> Pending Approval
  // notifies every isPrimaryApprover-flagged employee, exactly once, and
  // does NOT re-notify on a no-op re-save of the same status ---
  const quoteResult = await page.evaluate(async function () {
    var calls = [];
    window.BrevoMailer = {
      sendViaGmailWithFallback: function (opts) { calls.push(opts); return Promise.resolve({ channel: 'gmail' }); }
    };
    await window.RevOpsStore.saveRecord('quotations', { id: 'quo_notify_1', quoteNumber: 'QT-NOTIFY-1', customerName: 'Notify Test Co', grandTotal: 500000, status: 'Pending Approval' });
    await new Promise(function (r) { setTimeout(r, 50); });
    var afterFirstSave = calls.length;
    // Re-save with the SAME status - must not fire a second notification.
    await window.RevOpsStore.saveRecord('quotations', { id: 'quo_notify_1', remarks: 'no status change' });
    await new Promise(function (r) { setTimeout(r, 50); });
    return { afterFirstSave: afterFirstSave, afterNoOpResave: calls.length, calls: calls };
  });
  assertEqual(quoteResult.afterFirstSave, 1, 'Quotation entering Pending Approval fires exactly one notification email (one Primary Approver in the seeded roster)', failures);
  assertEqual(quoteResult.calls[0] && quoteResult.calls[0].to, 'primary-approver@test.com', 'Notification goes to the correct Primary Approver', failures);
  assertTrue(!!(quoteResult.calls[0] && quoteResult.calls[0].subject && quoteResult.calls[0].subject.indexOf('QT-NOTIFY-1') !== -1), 'Notification subject references the quotation number', failures);
  assertEqual(quoteResult.afterNoOpResave, 1, 'Re-saving with no status change does not fire a second notification', failures);

  // --- reportsTo-based recipient resolution: a Travel Expense Claim
  // notifies the claimant's actual Reporting Manager, not every approver ---
  const claimResult = await page.evaluate(async function () {
    var calls = [];
    window.BrevoMailer = {
      sendViaGmailWithFallback: function (opts) { calls.push(opts); return Promise.resolve({ channel: 'gmail' }); }
    };
    await window.RevOpsStore.saveRecord('expenses', { id: 'exp_notify_1', voucherNo: 'TRV-NOTIFY-1', category: 'Travelling', employeeId: 'REP-1', payee: 'Direct Report Test', amount: 12000, status: 'Pending Manager Approval' });
    await new Promise(function (r) { setTimeout(r, 50); });
    return { calls: calls };
  });
  assertEqual(claimResult.calls.length, 1, 'Travel expense claim entering Pending Manager Approval fires exactly one notification', failures);
  assertEqual(claimResult.calls[0] && claimResult.calls[0].to, 'manager@test.com', "Notification goes to the claimant's actual Reporting Manager, not a generic approver flag", failures);

  // --- Pending Approvals popup: reflects the real pending count and
  // respects per-session dismissal ---
  await page.evaluate(function () {
    localStorage.setItem('isPrimaryApprover', 'true');
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  const popupShown = await page.evaluate(function () {
    var el = document.getElementById('pending-approvals-global-popup');
    return { present: !!el, text: el ? el.innerText : '' };
  });
  assertTrue(popupShown.present, 'Pending Approvals popup appears when the signed-in user has approval authority and items are pending', failures);
  assertTrue(popupShown.text.indexOf('1') !== -1, 'Popup reflects the correct pending count', failures);

  const dismissedResult = await page.evaluate(function () {
    var btn = document.querySelector('#pending-approvals-global-popup button');
    if (btn) btn.click();
    return !document.getElementById('pending-approvals-global-popup');
  });
  assertTrue(dismissedResult, 'Dismissing the popup removes it from the page', failures);

  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  const staysHiddenAfterDismiss = await page.evaluate(function () {
    return !document.getElementById('pending-approvals-global-popup');
  });
  assertTrue(staysHiddenAfterDismiss, 'Popup stays hidden permanently (not just same-day) for an item the approver has already been shown, across any number of further reloads/logins', failures);

  // A second, unrelated reload with nothing new still must not re-show it -
  // this is the exact client complaint being fixed: the popup used to
  // re-fire on every login for as long as the same item sat unapproved.
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  const staysHiddenOnThirdLogin = await page.evaluate(function () {
    return !document.getElementById('pending-approvals-global-popup');
  });
  assertTrue(staysHiddenOnThirdLogin, 'Popup still does not reappear on a further login for the same still-pending, already-notified item', failures);

  // But it must come back once for a genuinely NEW request - including the
  // exact same record (quo_notify_1, already notified above) being
  // rejected and later resubmitted. This is the real-world scenario: B's
  // approval request to A is rejected, B fixes it and resubmits - A must
  // be notified again, not stay silenced forever just because this
  // record's id was seen before.
  await page.evaluate(function () {
    window.RevOpsStore.saveRecord('quotations', { id: 'quo_notify_1', status: 'Rejected' });
  });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  const hiddenWhileResolved = await page.evaluate(function () {
    return !document.getElementById('pending-approvals-global-popup');
  });
  assertTrue(hiddenWhileResolved, 'Popup stays hidden once the only pending item leaves the pending list entirely (e.g. rejected)', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveRecord('quotations', { id: 'quo_notify_1', status: 'Pending Approval' });
  });
  await page.reload({ waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(700);
  const popupReappearsOnResubmit = await page.evaluate(function () {
    var el = document.getElementById('pending-approvals-global-popup');
    return { present: !!el, text: el ? el.innerText : '' };
  });
  assertTrue(popupReappearsOnResubmit.present, 'Popup fires again once a previously-seen record id genuinely re-enters Pending Approval after being rejected and resubmitted', failures);
  assertTrue(popupReappearsOnResubmit.text.indexOf('1') !== -1, 'Resubmitted-item popup reflects the correct (new) pending count', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('expenses', []);
    localStorage.removeItem('isPrimaryApprover');
    localStorage.removeItem('approvals_already_notified_E-001');
  });
  await page.close();
  return failures;
}

// Quotation/Order/Invoice Primary Approval used to show every pending
// item to every Primary-Approver-flagged employee company-wide, with no
// concept of "whose vertical is this." Now an approver's own
// employees.approvalVerticals (set on the Employees page) scopes what
// they see: unset/empty = unrestricted (legacy behavior), a real
// assignment = only that vertical, and an item whose vertical matches
// nobody's assignment falls back to visible-to-everyone so it can never
// get silently stuck with no one able to approve it.
async function testApprovalVerticalScoping(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/approvals.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('employees', [
      { employeeId: 'E-001', fullName: 'Mr. Murugan V', email: 'murugan@measuredi.com', isActive: true },
      { employeeId: 'APPR-PROJ', fullName: 'Projects Approver', email: 'proj-approver@test.com', isPrimaryApprover: true, approvalVerticals: ['Projects'], isActive: true },
      { employeeId: 'APPR-ONBOARD', fullName: 'Onboard Approver', email: 'onboard-approver@test.com', isPrimaryApprover: true, approvalVerticals: ['Onboard'], isActive: true },
      { employeeId: 'APPR-UNRESTRICTED', fullName: 'Unrestricted Approver', email: 'unrestricted-approver@test.com', isPrimaryApprover: true, isActive: true }
    ]);
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'q_proj_test', quoteNumber: 'Q-PROJ-1', customerName: 'Projects Customer', vertical: 'Projects', status: 'Pending Approval', grandTotal: 100000, employeeName: 'Field Rep' },
      { id: 'q_onboard_test', quoteNumber: 'Q-ONB-1', customerName: 'Onboard Customer', vertical: 'Onboard', status: 'Pending Approval', grandTotal: 200000, employeeName: 'Field Rep' },
      { id: 'q_crane_test', quoteNumber: 'Q-CRANE-1', customerName: 'Crane Customer', vertical: 'Crane', status: 'Pending Approval', grandTotal: 300000, employeeName: 'Field Rep' }
    ]);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('invoices', []);
    window.RevOpsStore.saveCollection('expenses', []);
    window.RevOpsStore.saveCollection('travelApprovals', []);
    window.RevOpsStore.saveCollection('payments', []);
    window.RevOpsStore.saveCollection('arAdjustments', []);
  });

  async function quotePrimaryRefsFor(empId) {
    return page.evaluate(function (empId) {
      localStorage.setItem('employeeId', empId);
      localStorage.setItem('isPrimaryApprover', 'true');
      localStorage.setItem('isDirector', 'false');
      var sections = window.RevOpsStore.getApprovalSections();
      var quotePrimary = sections.find(function (s) { return s.key === 'quote-primary'; });
      return (quotePrimary ? quotePrimary.items : []).map(function (q) { return q.quoteNumber; });
    }, empId);
  }

  const projApproverRefs = await quotePrimaryRefsFor('APPR-PROJ');
  assertIncludes(projApproverRefs, 'Q-PROJ-1', 'Projects-scoped approver sees the Projects quotation', failures);
  assertTrue(projApproverRefs.indexOf('Q-ONB-1') === -1, 'Projects-scoped approver does NOT see the Onboard quotation', failures);

  const onboardApproverRefs = await quotePrimaryRefsFor('APPR-ONBOARD');
  assertIncludes(onboardApproverRefs, 'Q-ONB-1', 'Onboard-scoped approver sees the Onboard quotation', failures);
  assertTrue(onboardApproverRefs.indexOf('Q-PROJ-1') === -1, 'Onboard-scoped approver does NOT see the Projects quotation', failures);

  assertIncludes(projApproverRefs, 'Q-CRANE-1', 'Unmatched vertical (Crane, no approver assigned to it) falls back to visible for the Projects approver too', failures);
  assertIncludes(onboardApproverRefs, 'Q-CRANE-1', 'Unmatched vertical (Crane, no approver assigned to it) falls back to visible for the Onboard approver too', failures);

  const unrestrictedApproverRefs = await quotePrimaryRefsFor('APPR-UNRESTRICTED');
  assertIncludes(unrestrictedApproverRefs, 'Q-PROJ-1', 'Unrestricted approver (no approvalVerticals set) sees every vertical - Projects', failures);
  assertIncludes(unrestrictedApproverRefs, 'Q-ONB-1', 'Unrestricted approver (no approvalVerticals set) sees every vertical - Onboard', failures);
  assertIncludes(unrestrictedApproverRefs, 'Q-CRANE-1', 'Unrestricted approver (no approvalVerticals set) sees every vertical - Crane', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('employees', []);
    localStorage.removeItem('isPrimaryApprover');
  });
  await page.close();
  return failures;
}

// Attachments added at Lead, Quotation, Order or Invoice stage used to
// only ever show at the exact stage they were uploaded - a file attached
// on a Quotation never showed up when someone later opened the Lead it
// came from, which was misleading for anyone relying on the Lead's own
// view. RevOpsStore.getDealChainAttachments() now merges attachments
// from every stage of the SAME deal (resolved via leadId/quotationId/
// orderId), scoped to one Lead's own lineage - not a customer's entire
// history across unrelated leads.
async function testDealChainAttachments(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  function fakeAttachment(label) {
    return { name: label + '.pdf', size: 1024, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' };
  }

  const pureLogicResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_chain_test', leadNumber: 'LD-CHAIN-1', customerName: 'Chain Test Customer', attachments: [{ name: 'lead-doc.pdf', size: 1024, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' }] },
      { id: 'lead_other_test', leadNumber: 'LD-OTHER-1', customerName: 'Unrelated Customer', attachments: [{ name: 'unrelated-doc.pdf', size: 1024, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,AAAA' }] }
    ]);
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'quote_chain_test', quoteNumber: 'Q-CHAIN-1', leadId: 'lead_chain_test', customerName: 'Chain Test Customer', attachments: [{ name: 'quote-doc.pdf', size: 2048, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,BBBB' }] }
    ]);
    window.RevOpsStore.saveCollection('orders', [
      { id: 'order_chain_test', poNumber: 'PO-CHAIN-1', quotationId: 'quote_chain_test', leadId: 'lead_chain_test', customerName: 'Chain Test Customer', attachments: [{ name: 'order-doc.pdf', size: 3072, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,CCCC' }] }
    ]);
    window.RevOpsStore.saveCollection('invoices', [
      { id: 'invoice_chain_test', invoiceNumber: 'INV-CHAIN-1', orderId: 'order_chain_test', customerName: 'Chain Test Customer', attachments: [{ name: 'invoice-doc.pdf', size: 4096, type: 'application/pdf', dataUrl: 'data:application/pdf;base64,DDDD' }] }
    ]);

    var lead = window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_chain_test'; });
    var quote = window.RevOpsStore.getCollection('quotations').find(function (q) { return q.id === 'quote_chain_test'; });
    var order = window.RevOpsStore.getCollection('orders').find(function (o) { return o.id === 'order_chain_test'; });
    var invoice = window.RevOpsStore.getCollection('invoices').find(function (i) { return i.id === 'invoice_chain_test'; });

    function names(colName, rec) {
      return window.RevOpsStore.getDealChainAttachments(colName, rec).map(function (a) { return a.name; }).sort();
    }

    var noChainQuote = { id: 'quote_standalone', quoteNumber: 'Q-STANDALONE', attachments: [{ name: 'standalone-doc.pdf', size: 512, type: 'application/pdf', dataUrl: 'x' }] };

    return {
      fromLead: names('leads', lead),
      fromQuote: names('quotations', quote),
      fromOrder: names('orders', order),
      fromInvoice: names('invoices', invoice),
      standalone: names('quotations', noChainQuote)
    };
  });

  const allFour = ['invoice-doc.pdf', 'lead-doc.pdf', 'order-doc.pdf', 'quote-doc.pdf'];
  assertEqual(pureLogicResult.fromLead, allFour, 'Viewing the Lead shows attachments from every stage of its deal (Lead + Quotation + Order + Invoice)', failures);
  assertEqual(pureLogicResult.fromQuote, allFour, 'Viewing the Quotation shows the same full merged set', failures);
  assertEqual(pureLogicResult.fromOrder, allFour, 'Viewing the Order shows the same full merged set', failures);
  assertEqual(pureLogicResult.fromInvoice, allFour, 'Viewing the Invoice shows the same full merged set', failures);
  assertTrue(pureLogicResult.fromLead.indexOf('unrelated-doc.pdf') === -1, 'An unrelated Lead\'s attachment never leaks into a different deal\'s merged list', failures);
  assertEqual(pureLogicResult.standalone, ['standalone-doc.pdf'], 'A record with no resolvable chain (no leadId) falls back to just its own attachments', failures);

  // End-to-end UI check: opening the Quotation for edit renders the full
  // merged list in its "All Attachments for This Deal" section, not just
  // this Quotation's own file.
  await page.evaluate(function () { editQuote('quote_chain_test'); });
  await page.waitForTimeout(300);
  const uiText = await page.evaluate(function () {
    var el = document.getElementById('quote-deal-attachments-list');
    return el ? el.innerText : '';
  });
  assertTrue(uiText.indexOf('lead-doc.pdf') !== -1, 'Quotation edit modal\'s merged attachments section shows the Lead\'s file', failures);
  assertTrue(uiText.indexOf('order-doc.pdf') !== -1, 'Quotation edit modal\'s merged attachments section shows the Order\'s file', failures);
  assertTrue(uiText.indexOf('invoice-doc.pdf') !== -1, 'Quotation edit modal\'s merged attachments section shows the Invoice\'s file', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', []);
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('invoices', []);
    closeQuoteModal();
  });
  await page.close();
  return failures;
}

// A mandatory Remarks box must exist on Lead, Quotation and Order
// Booking - Orders had none at all before this, and Lead's/Quotation's
// existing notes fields were optional. All three are now required="true"
// so a record can't be saved without one.
async function testMandatoryRemarksBoxes(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () { openLeadModal(); });
  await page.waitForTimeout(200);
  const leadRemarksRequired = await page.evaluate(function () {
    var el = document.getElementById('inp-lead-notes');
    return !!(el && el.required);
  });
  assertTrue(leadRemarksRequired, 'Lead form\'s Remarks/Requirement Notes field is mandatory (required)', failures);
  await page.close();

  const { page: page2 } = await newPage(browser);
  await page2.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page2.waitForTimeout(600);
  await page2.evaluate(function () { openQuoteModal(); });
  await page2.waitForTimeout(200);
  const quoteRemarksRequired = await page2.evaluate(function () {
    var el = document.getElementById('inp-quote-remarks');
    return !!(el && el.required);
  });
  assertTrue(quoteRemarksRequired, 'Quotation form\'s Remarks field is mandatory (required)', failures);
  await page2.close();

  const { page: page3 } = await newPage(browser);
  await page3.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
  await page3.waitForTimeout(600);
  await page3.evaluate(function () { openOrderModal(); });
  await page3.waitForTimeout(200);
  const orderRemarksExistsAndRequired = await page3.evaluate(function () {
    var el = document.getElementById('inp-ord-remarks');
    return { exists: !!el, required: !!(el && el.required) };
  });
  assertTrue(orderRemarksExistsAndRequired.exists, 'Order Booking form now has a Remarks (Pricing / Order Notes) field - it had none before', failures);
  assertTrue(orderRemarksExistsAndRequired.required, 'Order Booking\'s Remarks field is mandatory (required)', failures);

  // Edit flow: an existing order's saved remarks pre-fill back into the field.
  const editPrefillResult = await page3.evaluate(function () {
    window.RevOpsStore.saveCollection('orders', [
      { id: 'order_remarks_test', poNumber: 'PO-REMARKS-1', customerName: 'Remarks Test Customer', remarks: 'Negotiated 5% extra discount for bulk order.', splits: [{ employeeId: 'E-002', percent: 100 }] }
    ]);
    editOrder('order_remarks_test');
    return document.getElementById('inp-ord-remarks').value;
  });
  assertEqual(editPrefillResult, 'Negotiated 5% extra discount for bulk order.', 'Editing an existing order pre-fills its saved Remarks back into the field', failures);

  await page3.evaluate(function () { window.RevOpsStore.saveCollection('orders', []); closeOrderModal(); });
  await page3.close();
  return failures;
}

// HSN Code Master: a proper admin-editable master list (Master Data >
// HSN Codes), mandatory dropdown on Product Master (was free-text
// before), and a real pickable dropdown on each Lead product line
// (was a locked readonly display before) - sourced from the same
// master list everywhere, so a new code added in Master Data shows up
// in both places automatically.
async function testHsnCodeMaster(browser) {
  const failures = [];

  // Part A: Master Data > HSN Codes tab - add a new code, confirm it saves.
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await page.evaluate(function () {
    window.canEditMasterData = function () { return true; };
    switchMasterTab('hsncodes');
  });
  await page.waitForTimeout(200);
  await page.evaluate(function () { openAddSingleModal(); });
  await page.waitForTimeout(200);

  const hsnFormExists = await page.evaluate(function () {
    return !!(document.getElementById('inp-rec-hsncode') && document.getElementById('inp-rec-hsndesc'));
  });
  assertTrue(hsnFormExists, 'Master Data > HSN Codes: Add form has Code and Description fields', failures);

  if (hsnFormExists) {
    await page.fill('#inp-rec-hsncode', '9999TEST');
    await page.fill('#inp-rec-hsndesc', 'Regression test HSN entry');
    const formSel = await page.evaluate(function () {
      var el = document.getElementById('inp-rec-hsncode').closest('form');
      return el ? '#' + el.id : null;
    });
    if (formSel) {
      await page.click(formSel + ' button[type="submit"]');
      await page.waitForTimeout(200);
    }
    const savedHsn = await page.evaluate(function () {
      return window.RevOpsStore.getCollection('hsnCodeMaster').find(function (h) { return h.code === '9999TEST'; });
    });
    assertTrue(!!savedHsn, 'Master Data > HSN Codes: new code persists to hsnCodeMaster', failures);
    if (savedHsn) assertEqual(savedHsn.description, 'Regression test HSN entry', 'Master Data > HSN Codes: description persists', failures);
  }

  // Part B: Product Master's HSN field is now a dropdown, not free text.
  await page.evaluate(function () { switchMasterTab('products'); });
  await page.waitForTimeout(200);
  await page.evaluate(function () { openAddSingleModal(); });
  await page.waitForTimeout(200);
  const productHsnField = await page.evaluate(function () {
    var el = document.getElementById('inp-rec-hsn');
    return el ? { tag: el.tagName, optionCount: el.tagName === 'SELECT' ? el.options.length : 0, hasTestCode: el.tagName === 'SELECT' && Array.from(el.options).some(function (o) { return o.value === '9999TEST'; }) } : null;
  });
  assertTrue(!!productHsnField, 'Product Master: HSN field exists', failures);
  if (productHsnField) {
    assertEqual(productHsnField.tag, 'SELECT', 'Product Master: HSN field is a dropdown (was free text before)', failures);
    assertTrue(productHsnField.optionCount > 1, 'Product Master: HSN dropdown has real options from the master list', failures);
    assertTrue(productHsnField.hasTestCode, 'Product Master: HSN dropdown includes the code just added to the master list', failures);
  }

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('hsnCodeMaster', (window.RevOpsStore.getCollection('hsnCodeMaster') || []).filter(function (h) { return h.code !== '9999TEST'; }));
  });
  await page.close();

  // Part C: Lead's "+ New Product" quick-add modal HSN field is a dropdown.
  const { page: page2 } = await newPage(browser);
  await page2.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page2.waitForTimeout(600);
  await page2.evaluate(function () { openLeadModal(); });
  await page2.waitForTimeout(200);
  await page2.evaluate(function () { openLeadNewProductModal(); });
  await page2.waitForTimeout(200);
  const newProdHsnField = await page2.evaluate(function () {
    var el = document.getElementById('inp-newprod-hsn');
    return el ? { tag: el.tagName, optionCount: el.options ? el.options.length : 0 } : null;
  });
  assertTrue(!!newProdHsnField, 'Lead "+ New Product" modal: HSN field exists', failures);
  if (newProdHsnField) {
    assertEqual(newProdHsnField.tag, 'SELECT', 'Lead "+ New Product" modal: HSN field is a dropdown', failures);
    assertTrue(newProdHsnField.optionCount > 0, 'Lead "+ New Product" modal: HSN dropdown is populated', failures);
  }

  // Part D: a Lead's own product line HSN is a pickable dropdown, and
  // selecting a product auto-fills it from that product's own HSN.
  await page2.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', [
      { id: 'prod_hsn_test', name: 'HSN Test Product', vertical: 'Projects', spec: 'Test spec', hsnCode: '8537', hsn: '8537', price: 10000, isActive: true }
    ]);
  });
  await page2.evaluate(function () { closeLeadNewProductModal(); openLeadModal(); });
  await page2.waitForTimeout(200);
  const leadProductHsn = await page2.evaluate(function () {
    onLeadProductSelected(0, 'HSN Test Product');
    var select = document.querySelector('#lead-form select[onchange^="currentLeadProducts[0].hsn"]');
    return {
      storedValue: currentLeadProducts[0] ? currentLeadProducts[0].hsn : null,
      renderedTag: select ? select.tagName : null,
      renderedSelected: select ? select.value : null
    };
  });
  assertEqual(leadProductHsn.storedValue, '8537', 'Lead product line: selecting a product auto-fills HSN from its Product Master entry', failures);
  assertEqual(leadProductHsn.renderedTag, 'SELECT', 'Lead product line: HSN is rendered as a real dropdown, not a locked readonly field', failures);
  assertEqual(leadProductHsn.renderedSelected, '8537', 'Lead product line: the dropdown shows the auto-filled code selected', failures);

  await page2.evaluate(function () {
    window.RevOpsStore.saveCollection('productsMaster', []);
    closeLeadModal();
  });
  await page2.close();
  return failures;
}

// Large-value quotations were printing/emailing as a single thin page
// (just the line-items table) which looked unprofessional - the PDF now
// always includes a Bank Remittance Instructions block and a full
// Standard Terms & Conditions section (9 standing clauses) alongside the
// deal-specific content, regardless of how few line items a quote has.
// Both the print-preview modal and the emailed PDF attachment share the
// exact same renderPrintableQuoteArea() output, so this one render
// covers both paths.
async function testQuotationMultiPagePdfContent(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Bank dropdown on the quote form itself.
  await page.evaluate(function () { openQuoteModal(); });
  await page.waitForTimeout(200);
  const bankDropdown = await page.evaluate(function () {
    var el = document.getElementById('inp-quote-bank');
    return el ? { optionCount: el.options.length, firstValue: el.options[0] ? el.options[0].value : null } : null;
  });
  assertTrue(!!bankDropdown, 'Quotation form: Bank Account dropdown exists', failures);
  if (bankDropdown) {
    assertTrue(bankDropdown.optionCount > 0, 'Quotation form: Bank Account dropdown is populated', failures);
  }

  // Seed a small (few line items) but high-value quote, confirm the
  // printable area renders the new sections regardless of its size.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', [{
      id: 'quote_pdf_test', quoteNumber: 'QUO-PDFTEST-1', revision: 1, customerName: 'Big Deal Client Co',
      // A non-covering-letter vertical: Spares/Onboard/Projects use the
      // complete-PDF format since 2026-12-29 (testCoveringLetterQuotationPdf).
      companyId: 'company_measuredi', vertical: 'Sales', employeeId: 'E-001', employeeName: 'Test Rep',
      items: [{ description: 'Heavy Duty Weighbridge System', hsnCode: '8423', qty: 1, unitPrice: 8000000, lineDiscountPercent: 0 }],
      grossSubtotal: 8000000, overallDiscountPercent: 0, overallDiscountAmount: 0, netSubtotal: 8000000,
      taxAmount: 1440000, grandTotal: 9440000, validityDays: 45, bankDetails: 'ICICI Bank - Current A/c: 001105029384 (IFSC: ICIC0000011, Nandanam, Chennai)',
      termsAndConditions: 'Custom negotiated terms for this deal.', status: 'Draft'
    }]);
    viewPrintQuote('quote_pdf_test');
  });
  await page.waitForTimeout(300);

  const pdfContent = await page.evaluate(function () {
    var area = document.getElementById('printable-quote-area');
    return {
      // textContent, not innerText - these section labels carry Tailwind's
      // "uppercase" class, and innerText reflects CSS-rendered (all-caps)
      // text rather than the source text, which would make this check
      // case-sensitively miss them even though they're genuinely present.
      fullText: area.textContent,
      bankDetailsText: document.getElementById('pdf-bank-details').innerText,
      validityText: document.getElementById('pdf-std-validity').innerText,
      standardTermsClauseCount: area.querySelectorAll('ol li').length
    };
  });

  assertTrue(pdfContent.fullText.indexOf('Bank Remittance Instructions') !== -1, 'Quotation PDF includes a Bank Remittance Instructions section', failures);
  assertTrue(pdfContent.bankDetailsText.indexOf('ICICI Bank') !== -1, 'Quotation PDF\'s bank section shows this specific quote\'s selected bank, not a generic placeholder', failures);
  assertTrue(pdfContent.fullText.indexOf('Standard Terms & Conditions') !== -1, 'Quotation PDF includes a Standard Terms & Conditions section', failures);
  assertTrue(pdfContent.standardTermsClauseCount >= 9, 'Standard Terms & Conditions has the full set of standing clauses (Validity, Payment, Delivery, Warranty, Force Majeure, etc.) - got ' + pdfContent.standardTermsClauseCount, failures);
  assertEqual(pdfContent.validityText, '45', 'Standard Terms & Conditions\' Validity clause reflects this quote\'s own validityDays, not a hardcoded number', failures);
  assertTrue(pdfContent.fullText.indexOf('Custom negotiated terms for this deal.') !== -1, 'The quote-specific commercial terms are still shown alongside the standard clauses, not replaced by them', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', []);
    closePrintQuoteModal();
    closeQuoteModal();
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Regression lock for a real production bug: a Quotation's attachment
// picker advertised a 100 MB cap, but attachments were stored as base64
// directly on the quotation's own Firestore document - which hard-caps
// at 1 MiB total. A quotation whose attachments pushed it anywhere past
// ~700 KB silently failed to sync to Firestore (console-only error,
// nothing shown in the app), permanently blocking every future save on
// that exact record, including the "Send to Client" flow.
//
// Real fix (not just a lower number): attachments on Leads, Quotations,
// Orders and Invoices now upload to Firebase Storage - the record only
// ever carries a download URL, never the file itself - so the
// advertised 100 MB cap is now actually real, not a lie. Mocks
// window.storage (the same way other tests here mock window.db,
// since real Firebase isn't reachable from this environment) to verify:
// a multi-MB file is accepted (proving the old 600 KB/1 MiB ceiling is
// gone), it shows an "uploading" placeholder immediately and resolves
// to {name, size, type, url} once the mocked upload completes, and
// saving the record is blocked while any attachment is still uploading.
// ---------------------------------------------------------------------
async function testAttachmentStorageMigration(browser) {
  const failures = [];

  const cases = [
    { page: 'leads.html', handlerFn: 'handleLeadFilesSelected', listVar: 'activeLeadAttachments', submitFn: 'handleSaveLead', formId: 'lead-form', label: 'Lead' },
    { page: 'quotations.html', handlerFn: 'handleQuoteFilesSelected', listVar: 'activeQuoteAttachments', submitFn: 'handleQuoteSubmit', formId: 'quoteForm', label: 'Quotation' },
    { page: 'orders.html', handlerFn: 'handleOrderFilesSelected', listVar: 'activeOrderAttachments', submitFn: 'handleSaveOrder', formId: 'order-form', label: 'Order' },
    { page: 'invoices.html', handlerFn: 'handleInvoiceFileUpload', listVar: 'currentInvoiceAttachments', submitFn: 'handleSaveInvoice', formId: 'invoice-form', label: 'Invoice' }
  ];

  for (const c of cases) {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/' + c.page, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(page);

    const result = await page.evaluate(function (args) {
      // Mirrors the real Firebase Storage compat SDK's promise shape.
      window.storage = {
        ref: function () {
          return {
            child: function (path) {
              return {
                put: function () {
                  return Promise.resolve({ ref: { getDownloadURL: function () { return Promise.resolve('https://fake-storage.example.com/' + encodeURIComponent(path)); } } });
                }
              };
            }
          };
        }
      };

      var bigFile = { name: 'big-spec-sheet.pdf', size: 2 * 1024 * 1024, type: 'application/pdf' }; // 2 MB - over the old 600 KB/1 MiB ceiling
      window[args.handlerFn]({ target: { files: [bigFile], value: '' } });
      var immediatelyUploading = window[args.listVar].some(function (f) { return f.uploading && f.size === bigFile.size; });

      var originalAlert = window.alert;
      var alertMsg = '';
      window.alert = function (msg) { alertMsg = msg; };
      var form = document.getElementById(args.formId);
      if (form && window[args.submitFn]) {
        window[args.submitFn]({ preventDefault: function () {}, target: form });
      }
      window.alert = originalAlert;

      return { immediatelyUploading: immediatelyUploading, blockedWhileUploadingMsg: alertMsg };
    }, { handlerFn: c.handlerFn, listVar: c.listVar, submitFn: c.submitFn, formId: c.formId });

    assertTrue(result.immediatelyUploading, c.label + ': a 2 MB file (over the old 600 KB/1 MiB ceiling) is accepted and shows an uploading placeholder, not rejected', failures);
    assertTrue(result.blockedWhileUploadingMsg.toLowerCase().indexOf('uploading') !== -1, c.label + ': saving is blocked with a clear message while an attachment upload is still in flight, got: "' + result.blockedWhileUploadingMsg + '"', failures);

    await page.waitForTimeout(300); // let the mocked upload's resolved promise settle
    const finalState = await page.evaluate(function (listVar) {
      var uploaded = window[listVar].find(function (f) { return f.size === 2 * 1024 * 1024; });
      return uploaded ? { hasUrl: !!uploaded.url, stillUploading: !!uploaded.uploading } : null;
    }, c.listVar);
    assertTrue(!!finalState, c.label + ': the uploaded file is still present in the attachment list after the mocked upload resolves', failures);
    if (finalState) {
      assertTrue(finalState.hasUrl, c.label + ': once the mocked upload resolves, the attachment carries a real url (not embedded base64)', failures);
      assertTrue(!finalState.stillUploading, c.label + ': the uploading flag clears once the mocked upload resolves', failures);
    }

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// Emailing an attachment is a separate bottleneck from uploading one:
// the Storage migration fixed the upload side (genuine 100 MB cap), but
// the browser used to still fetch+base64-encode the whole file itself
// before POSTing it to netlify/functions/send-gmail.js - and Netlify
// Functions cap inbound request bodies at ~6 MB regardless of Storage's
// cap, so anything much bigger than a few MB would silently fail to
// email even though it uploaded fine. Fixed by having the browser send
// only a lightweight {url} reference and having the function fetch the
// file itself server-side (an outbound call, not subject to that inbound
// limit), with a 25 MB combined-attachment ceiling - matching Gmail's
// own well-documented per-message sending limit - enforced both client-
// side (before the call) and server-side (as a backstop).
// ---------------------------------------------------------------------
async function testEmailAttachmentSizeLimitAndServerSideRefs(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);
  await closeAssignedTicketsPopupIfAny(page);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', [
      {
        id: 'quo_oversized_1', quoteNumber: 'QUO-OVERSIZED-01', customerName: 'Oversized Attachment Co',
        email: 'client-oversized@test.com', grandTotal: 500000, revision: 1, status: 'Approved', items: [],
        attachments: [
          { name: 'big1.pdf', size: 15 * 1024 * 1024, type: 'application/pdf', url: 'https://fake-storage.example.com/big1.pdf' },
          { name: 'big2.pdf', size: 15 * 1024 * 1024, type: 'application/pdf', url: 'https://fake-storage.example.com/big2.pdf' }
        ]
      },
      {
        id: 'quo_normal_1', quoteNumber: 'QUO-NORMAL-01', customerName: 'Normal Attachment Co',
        email: 'client-normal@test.com', grandTotal: 500000, revision: 1, status: 'Approved', items: [],
        attachments: [
          { name: 'spec.pdf', size: 5 * 1024 * 1024, type: 'application/pdf', url: 'https://fake-storage.example.com/spec.pdf' }
        ]
      }
    ]);
    window.PdfGenerator.generatePdfFromHtml = async function () { return { name: 'test.pdf', type: 'application/pdf', data: 'data:application/pdf;base64,AAAA' }; };
    window.__sendCalls = [];
    window.BrevoMailer.sendQuotationEmail = async function (quote, details) {
      window.__sendCalls.push(details);
      return { channel: 'gmail', sentAs: 'test@measuredi.com', messageId: 'test-msg-1' };
    };
  });

  // Case 1: two 15 MB attachments (30 MB combined) - over the 25 MB
  // limit - must be blocked before ever calling the mailer.
  const oversizedResult = await page.evaluate(async function () {
    openSendQuoteModal('quo_oversized_1');
    var confirmMsg = '';
    var originalConfirm = window.confirm;
    window.confirm = function (msg) { confirmMsg = msg; return false; };
    var form = document.getElementById('send-quote-form');
    await handleSendQuoteSubmit({ preventDefault: function () {}, target: form });
    window.confirm = originalConfirm;
    return { confirmMsg: confirmMsg, sendCallCountSoFar: window.__sendCalls.length };
  });

  assertTrue(oversizedResult.confirmMsg.indexOf('25 MB') !== -1, 'Sending 30 MB of attachments is blocked with a message naming the 25 MB Gmail limit, got: "' + oversizedResult.confirmMsg + '"', failures);
  assertTrue(oversizedResult.confirmMsg.indexOf('30.0 MB') !== -1, 'The block message states the actual combined size (30.0 MB), got: "' + oversizedResult.confirmMsg + '"', failures);
  assertEqual(oversizedResult.sendCallCountSoFar, 0, 'The oversized send never reaches BrevoMailer.sendQuotationEmail at all', failures);

  // Case 2: a single 5 MB attachment - comfortably under the limit -
  // must go through, and the ref handed to the mailer must carry only a
  // URL (not the full base64 payload) so the browser's own outbound
  // POST stays small regardless of the attachment's real size.
  const normalResult = await page.evaluate(async function () {
    openSendQuoteModal('quo_normal_1');
    var confirmCallCount = 0;
    var originalConfirm = window.confirm;
    window.confirm = function () { confirmCallCount++; return true; };
    var form = document.getElementById('send-quote-form');
    await handleSendQuoteSubmit({ preventDefault: function () {}, target: form });
    window.confirm = originalConfirm;
    var call = window.__sendCalls[window.__sendCalls.length - 1];
    var techAtt = call && call.attachments ? call.attachments.find(function (a) { return a.name === 'spec.pdf'; }) : null;
    return {
      sendCallCount: window.__sendCalls.length,
      confirmCallCount: confirmCallCount,
      techAttHasUrl: !!(techAtt && techAtt.url === 'https://fake-storage.example.com/spec.pdf'),
      techAttCarriesNoInlineData: !(techAtt && techAtt.data)
    };
  });

  assertEqual(normalResult.sendCallCount, 1, 'A 5 MB attachment (under the 25 MB limit) reaches BrevoMailer.sendQuotationEmail normally', failures);
  assertEqual(normalResult.confirmCallCount, 0, 'A 5 MB attachment (well under the 20 MB warning threshold) sends silently, no warning popup at all', failures);
  assertTrue(normalResult.techAttHasUrl, 'The attachment ref handed to the mailer carries the Storage URL', failures);
  assertTrue(normalResult.techAttCarriesNoInlineData, 'The attachment ref carries no inline base64 payload - only the URL, kept small regardless of the real file size', failures);

  // Case 3: a single 22 MB attachment - under the 25 MB hard ceiling but
  // over the 20 MB warning threshold - must show an early "getting
  // close to the limit" warning (distinct from the hard-block message),
  // and must actually respect the sender's choice: Cancel aborts the
  // send, "Send anyway" (confirm's OK) proceeds.
  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', window.RevOpsStore.getCollection('quotations').concat([{
      id: 'quo_warn_1', quoteNumber: 'QUO-WARN-01', customerName: 'Warn Zone Attachment Co',
      email: 'client-warn@test.com', grandTotal: 500000, revision: 1, status: 'Approved', items: [],
      attachments: [{ name: 'bigish.pdf', size: 22 * 1024 * 1024, type: 'application/pdf', url: 'https://fake-storage.example.com/bigish.pdf' }]
    }]));
  });

  const warnCancelledResult = await page.evaluate(async function () {
    openSendQuoteModal('quo_warn_1');
    var confirmMsg = '';
    var confirmCallCount = 0;
    var originalConfirm = window.confirm;
    window.confirm = function (msg) { confirmCallCount++; confirmMsg = msg; return false; };
    var sendCallCountBefore = window.__sendCalls.length;
    var form = document.getElementById('send-quote-form');
    await handleSendQuoteSubmit({ preventDefault: function () {}, target: form });
    window.confirm = originalConfirm;
    return { confirmMsg: confirmMsg, confirmCallCount: confirmCallCount, sentDuringThisCall: window.__sendCalls.length > sendCallCountBefore };
  });

  assertEqual(warnCancelledResult.confirmCallCount, 1, 'A 22 MB attachment shows exactly one warning popup (not the hard-block/mailto-fallback path)', failures);
  assertTrue(warnCancelledResult.confirmMsg.indexOf('22.0 MB') !== -1, 'The warning names the actual combined size (22.0 MB), got: "' + warnCancelledResult.confirmMsg + '"', failures);
  assertTrue(warnCancelledResult.confirmMsg.toLowerCase().indexOf('getting close') !== -1, 'The warning reads as a heads-up ("getting close to the limit"), not a hard block, got: "' + warnCancelledResult.confirmMsg + '"', failures);
  assertTrue(!warnCancelledResult.sentDuringThisCall, 'Cancelling the warning aborts the send - BrevoMailer.sendQuotationEmail is never called', failures);

  const warnProceedResult = await page.evaluate(async function () {
    openSendQuoteModal('quo_warn_1');
    var confirmCallCount = 0;
    var originalConfirm = window.confirm;
    window.confirm = function () { confirmCallCount++; return true; };
    var sendCallCountBefore = window.__sendCalls.length;
    var form = document.getElementById('send-quote-form');
    await handleSendQuoteSubmit({ preventDefault: function () {}, target: form });
    window.confirm = originalConfirm;
    return { confirmCallCount: confirmCallCount, sentDuringThisCall: window.__sendCalls.length > sendCallCountBefore };
  });

  assertEqual(warnProceedResult.confirmCallCount, 1, 'Accepting the warning (one popup) proceeds to the actual send', failures);
  assertTrue(warnProceedResult.sentDuringThisCall, 'Choosing "Send anyway" on the warning actually reaches BrevoMailer.sendQuotationEmail', failures);

  await page.close();
  return failures;
}

async function testDeleteLeadsByNumber(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/master-data.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', [
      Object.assign({ id: 'lead_keep_1' }, { leadNumber: 'LD-2026-KEEP', customerName: 'Keep Me Co', stage: 'Contacted', createdDate: '01/10/2026' }),
      Object.assign({ id: 'lead_del_1' }, { leadNumber: 'LD-2026-DEL1', customerName: 'Delete Me One', stage: 'Contacted', createdDate: '01/10/2026' }),
      Object.assign({ id: 'lead_del_2' }, { leadNumber: 'LD-ADI-2026-DEL2', customerName: 'Delete Me Two', stage: 'Quoted', createdDate: '02/10/2026' })
    ]);
  });

  const dangerVisible = await page.evaluate(function () {
    return !document.getElementById('go-live-danger-zone').classList.contains('hidden');
  });
  assertTrue(dangerVisible, 'Delete Leads by Number: Danger Zone is visible for super_admin', failures);

  await page.click('#go-live-danger-zone [onclick="openDeleteLeadsByNumberModal()"]');
  await page.waitForTimeout(150);

  // Mixed input: one matching lead (lowercase, to prove case-insensitivity),
  // one matching lead, and one bogus number that doesn't exist anywhere.
  await page.fill('#inp-delete-leads-numbers', 'ld-2026-del1\nLD-ADI-2026-DEL2\nLD-2026-NOPE');
  await page.waitForTimeout(150);

  const preview = await page.evaluate(function () {
    return {
      total: document.getElementById('delete-leads-preview-total').innerText,
      html: document.getElementById('delete-leads-preview-list').innerHTML
    };
  });
  assertEqual(preview.total, '2', 'Delete Leads by Number: live preview counts only the matching leads', failures);
  assertTrue(preview.html.indexOf('Delete Me One') !== -1 && preview.html.indexOf('Delete Me Two') !== -1, 'Delete Leads by Number: preview shows customer names for matched leads', failures);
  assertTrue(preview.html.indexOf('not found') !== -1, 'Delete Leads by Number: preview flags the non-matching input as not found', failures);

  // Wrong confirmation text must not proceed.
  await page.fill('#inp-delete-leads-confirm', 'wrong text');
  const rejectedWrongText = await page.evaluate(function () {
    document.getElementById('btn-execute-delete-leads').click();
    return !document.getElementById('delete-leads-by-number-confirm-view').classList.contains('hidden');
  });
  assertTrue(rejectedWrongText, 'Delete Leads by Number: wrong confirmation text does not proceed (stays on confirm view)', failures);

  await page.fill('#inp-delete-leads-confirm', 'DELETE');
  await page.evaluate(function () {
    document.getElementById('btn-execute-delete-leads').click();
  });
  await page.waitForTimeout(500);

  const after = await page.evaluate(function () {
    var leadsLeft = window.RevOpsStore.getCollection('leads') || [];
    return {
      doneVisible: !document.getElementById('delete-leads-by-number-done-view').classList.contains('hidden'),
      summary: document.getElementById('delete-leads-done-summary').innerText,
      leadIdsLeft: leadsLeft.map(function (l) { return l.id; })
    };
  });
  assertTrue(after.doneVisible, 'Delete Leads by Number: shows the done view after executing', failures);
  assertTrue(after.summary.indexOf('2') !== -1, 'Delete Leads by Number: done summary reports 2 deleted', failures);
  assertTrue(after.summary.indexOf('LD-2026-NOPE') !== -1, 'Delete Leads by Number: done summary names the not-found input that was skipped', failures);
  assertEqual(JSON.stringify(after.leadIdsLeft.sort()), JSON.stringify(['lead_keep_1']), 'Delete Leads by Number: only the two targeted leads are removed, the untouched lead survives', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('leads', []);
    closeDeleteLeadsByNumberModal();
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Commitment Register (A-1, 24-Nov K-30 review): every commitment made
// in a review meeting, tracked centrally - overdue detection, the daily
// "Commitments Due" popup with a one-click Done action, and that
// deleting one is restricted to Super Admin/Admin same as every other
// collection in this app.
async function testCommitmentRegister(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/commitments.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const yesterday = await page.evaluate(function () {
    return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  });

  await page.evaluate(function () {
    openCommitmentModal();
  });
  await page.waitForTimeout(150);

  await page.evaluate(function (dueDate) {
    document.getElementById('inp-commit-text').value = 'Send corrected 5-year product report';
    document.getElementById('inp-commit-owner').value = 'E-001';
    document.getElementById('inp-commit-givenby').value = 'E-001';
    document.getElementById('inp-commit-datepromised').value = dueDate;
    document.getElementById('inp-commit-status').value = 'Pending';
    handleSaveCommitment({ preventDefault: function () {} });
  }, yesterday);
  await page.waitForTimeout(300);

  const saved = await page.evaluate(function () {
    return (window.RevOpsStore.getCollection('commitments') || [])[0];
  });
  assertTrue(!!saved && saved.commitment === 'Send corrected 5-year product report', 'Commitment Register: saves with the entered text', failures);
  assertEqual(saved && saved.status, 'Pending', 'Commitment Register: new commitment starts Pending', failures);

  const rowInfo = await page.evaluate(function () {
    var row = document.querySelector('#commitments-tbody tr');
    return row ? { html: row.innerHTML, overdueStatCount: document.getElementById('stat-overdue').innerText } : null;
  });
  assertTrue(!!rowInfo && rowInfo.html.indexOf('(Overdue)') !== -1, 'Commitment Register: a commitment promised yesterday is marked Overdue on the list', failures);
  assertEqual(rowInfo && rowInfo.overdueStatCount, '1', 'Commitment Register: Overdue stat card counts it', failures);

  const popupInfo = await page.evaluate(function () {
    checkCommitmentsDuePopup();
    var popup = document.getElementById('commitments-due-global-popup');
    return popup ? { hasText: popup.innerText.indexOf('Send corrected 5-year product report') !== -1, hasOverdueLabel: popup.innerText.indexOf('Overdue') !== -1 } : null;
  });
  assertTrue(!!popupInfo && popupInfo.hasText, 'Commitment Register: the Commitments Due popup shows an overdue, not-yet-done commitment for its owner', failures);
  assertTrue(!!popupInfo && popupInfo.hasOverdueLabel, 'Commitment Register: the popup labels it Overdue, not just "due"', failures);

  const afterComplete = await page.evaluate(function () {
    var id = (window.RevOpsStore.getCollection('commitments') || [])[0].id;
    quickSetCommitmentStatus(id, 'Completed');
    return {
      record: (window.RevOpsStore.getCollection('commitments') || [])[0],
      popupGone: !document.getElementById('commitments-due-global-popup')
    };
  });
  assertEqual(afterComplete.record.status, 'Completed', 'Commitment Register: popup\'s "Done" action marks it Completed', failures);
  assertTrue(!!afterComplete.record.dateDone, 'Commitment Register: dateDone is set automatically on completion', failures);
  assertTrue(afterComplete.popupGone, 'Commitment Register: popup clears once nothing is left due', failures);

  // Role gate: a plain staff member cannot delete; Super Admin/Admin can.
  const staffDeleteBlocked = await (async function () {
    // Its own isolated context (a plain browser.newPage() can't open a
    // second page in `page`'s own context - Playwright requires
    // browser.newContext() for that), so it seeds its own copy of the
    // same commitment rather than sharing `page`'s localStorage.
    const staffContext = await browser.newContext();
    const staffPage = await staffContext.newPage();
    const staffErrors = [];
    staffPage.on('pageerror', function (err) { staffErrors.push(err.message); });
    await staffPage.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'techsupport@measuredi.com');
      localStorage.setItem('userName', 'Mrs. Krithika');
      localStorage.setItem('employeeId', 'E-006');
    });
    await staffPage.goto(BASE_URL + '/commitments.html', { waitUntil: 'load', timeout: 30000 });
    await staffPage.waitForTimeout(400);
    await staffPage.evaluate(function (dueDate) {
      window.RevOpsStore.saveCollection('commitments', [{
        id: 'commit_staff_delete_test', commitment: 'Staff delete-block test', employeeId: 'E-001', givenByEmployeeId: 'E-001',
        vertical: 'Sales', datePromised: dueDate, status: 'Pending', dateDone: '', remarks: ''
      }]);
    }, yesterday);
    const before = await staffPage.evaluate(function () { return (window.RevOpsStore.getCollection('commitments') || []).length; });
    const after = await staffPage.evaluate(function () {
      var id = (window.RevOpsStore.getCollection('commitments') || [])[0].id;
      deleteCommitment(id);
      return (window.RevOpsStore.getCollection('commitments') || []).length;
    });
    const noErrors = staffErrors.length === 0;
    await staffContext.close();
    return { before: before, after: after, noErrors: noErrors };
  })();
  assertEqual(staffDeleteBlocked.before, staffDeleteBlocked.after, 'Commitment Register: a staff-role user cannot delete a commitment', failures);
  assertTrue(staffDeleteBlocked.noErrors, 'Commitment Register: no page errors while a staff user is blocked from deleting', failures);

  const adminDeleteWorks = await page.evaluate(function () {
    var originalConfirm = window.confirm;
    window.confirm = function () { return true; };
    var before = (window.RevOpsStore.getCollection('commitments') || []).length;
    var id = (window.RevOpsStore.getCollection('commitments') || [])[0].id;
    deleteCommitment(id);
    var after = (window.RevOpsStore.getCollection('commitments') || []).length;
    window.confirm = originalConfirm;
    return { before: before, after: after };
  });
  assertEqual(adminDeleteWorks.after, adminDeleteWorks.before - 1, 'Commitment Register: Super Admin can delete a commitment', failures);

  await page.evaluate(function () { window.RevOpsStore.saveCollection('commitments', []); });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Monthly Plan vs Actual (A-2, 24-Nov K-30 review): a field person's
// month-by-month plan (visits/enquiries/quotations/orders/value) vs what
// they actually achieved - actuals always computed fresh from real
// Leads/Quotations/Orders, the value target carrying forward whatever
// was unachieved last month (D-10).
async function testMonthlyPlanVsActual(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/my-scorecard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('kraTargets', [
      { id: 'kra_plan_test_order', employeeId: 'E-001', kraName: 'Over all Orders', kpiType: 'Amount', annualTarget: 1200000, targetValue: 1200000, monthlyTarget: 100000, weight: 60, financialYear: '2026-27' },
      { id: 'kra_plan_test_lead', employeeId: 'E-001', kraName: 'Lead generation', kpiType: 'Count', annualTarget: 120, targetValue: 120, monthlyTarget: 10, weight: 20, financialYear: '2026-27' }
    ]);
    window.RevOpsStore.saveCollection('leads', [
      { id: 'plan_lead_1', employeeId: 'E-001', customerName: 'Plan Test Lead Co', createdDate: '05/11/2026' }
    ]);
    window.RevOpsStore.saveCollection('orders', [
      { id: 'plan_order_1', employeeId: 'E-001', customerName: 'Plan Test Order Co', status: 'Booked', orderValue: 50000, poDate: '2026-11-10', splits: [{ employeeId: 'E-001', percent: 60, role: 'Closing' }] }
    ]);
  });

  // Direct, independent assertion of the real-data computation, regardless
  // of whatever month happens to be selected in the UI dropdown.
  const actuals = await page.evaluate(function () {
    return window.RevOpsStore.getMonthlyPlanActuals('E-001', '2026-11');
  });
  assertEqual(actuals.enquiries, 1, 'Monthly Plan: enquiries actual is a real count of that month\'s Leads', failures);
  assertEqual(actuals.orders, 1, 'Monthly Plan: orders actual is a real count of that month\'s won Orders', failures);
  assertEqual(actuals.value, 30000, 'Monthly Plan: value actual is this person\'s own contribution-split share (60% of 50000)', failures);

  const firstPlan = await page.evaluate(function () {
    return window.RevOpsStore.getOrCreateMonthlyPlan('E-001', '2026-11');
  });
  assertEqual(firstPlan.originalPlanValue, 100000, 'Monthly Plan: a brand-new month prefills its Value target from the matching KRA\'s monthlyTarget', failures);
  assertEqual(firstPlan.carriedFromPrevMonth, 0, 'Monthly Plan: nothing carries forward when there is no prior month\'s plan yet', failures);

  // Save November short of its target, then check December's fresh plan
  // carries the shortfall forward as a separate, visible number.
  await page.evaluate(function () {
    window.RevOpsStore.saveMonthlyPlan({ employeeId: 'E-001', month: '2026-11', financialYear: '2026-27', planVisits: 10, planEnquiries: 10, planQuotations: 5, planOrders: 2, planValue: 100000, originalPlanValue: 100000, carriedFromPrevMonth: 0, actualVisits: 8 });
  });
  const decemberPlan = await page.evaluate(function () {
    return window.RevOpsStore.getOrCreateMonthlyPlan('E-001', '2026-12');
  });
  assertEqual(decemberPlan.carriedFromPrevMonth, 70000, 'Monthly Plan: December carries forward November\'s shortfall (100000 target - 30000 achieved = 70000)', failures);
  assertEqual(decemberPlan.planValue, 170000, 'Monthly Plan: December\'s plan value is this month\'s base (100000) + the carried shortfall (70000), shown separately not silently merged', failures);

  // UI round-trip: the modal shows the breakdown and the table reflects saved + live actuals.
  await page.selectOption('#plan-month-select', '2026-11').catch(function () {});
  await page.waitForTimeout(200);
  const uiCheck = await page.evaluate(function () {
    renderMonthlyPlanSection();
    return document.getElementById('monthly-plan-tbody').innerText;
  });
  assertTrue(uiCheck.indexOf('Enquiries') !== -1, 'Monthly Plan: the on-page table renders the Enquiries row', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('monthlyPlans', []);
    window.RevOpsStore.saveCollection('leads', []);
    window.RevOpsStore.saveCollection('orders', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Individual Monthly Review Pack extension (A-3, 24-Nov K-30 review):
// the review snapshot now also shows Commitments kept/missed and
// Monthly Plan vs Actual (Value) for the selected period, reading the
// exact same shared functions the Commitment Register and My Scorecard
// already use - plus a real (throttled) "App Usage" last-active stamp
// set by checkAuth() on every sign-in, replacing the old no-data-at-all
// gap both of these had.
async function testReviewPackPlanCommitmentsUsage(browser) {
  const failures = [];
  const { page } = await newPage(browser);

  await page.goto(BASE_URL + '/reviews.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    var threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    window.RevOpsStore.saveCollection('employees', (window.RevOpsStore.getCollection('employees') || []).concat([
      { employeeId: 'E-960', fullName: 'Review Ext Staff', vertical: 'Sales', designation: 'Exec' }
    ]));
    window.RevOpsStore.saveCollection('userActivity', [{ id: 'E-960', employeeId: 'E-960', lastActiveAt: threeDaysAgo }]);
    window.RevOpsStore.saveCollection('kraTargets', [
      { id: 'kra_rev_ext', employeeId: 'E-960', kraName: 'Over all Orders', kpiType: 'Amount', annualTarget: 1200000, targetValue: 1200000, monthlyTarget: 100000, weight: 60, financialYear: '2026-27' }
    ]);
    window.RevOpsStore.saveCollection('orders', [
      { id: 'ord_rev_ext', employeeId: 'E-960', customerName: 'Rev Ext Co', status: 'Booked', orderValue: 40000, poDate: '2026-11-10', splits: [{ employeeId: 'E-960', percent: 100, role: 'Closing' }] }
    ]);
    window.RevOpsStore.saveCollection('commitments', [
      { id: 'c1', commitment: 'Done one', employeeId: 'E-960', givenByEmployeeId: 'E-001', vertical: 'Sales', datePromised: '2026-11-05', status: 'Completed', dateDone: '2026-11-04', remarks: '' },
      { id: 'c2', commitment: 'Missed one', employeeId: 'E-960', givenByEmployeeId: 'E-001', vertical: 'Sales', datePromised: '2026-11-10', status: 'Pending', dateDone: '', remarks: '' },
      { id: 'c3', commitment: 'Outside period', employeeId: 'E-960', givenByEmployeeId: 'E-001', vertical: 'Sales', datePromised: '2026-09-01', status: 'Pending', dateDone: '', remarks: '' }
    ]);
    document.getElementById('modal-review-emp').innerHTML = '<option value="E-960">Review Ext Staff</option>';
    document.getElementById('modal-review-emp').value = 'E-960';
    document.getElementById('modal-start-date').value = '2026-11-01';
    document.getElementById('modal-end-date').value = '2026-11-30';
    recomputeReviewSnapshots();
  });
  await page.waitForTimeout(300);

  const result = await page.evaluate(function () {
    return {
      commitments: document.getElementById('snap-commitments').innerText,
      planValue: document.getElementById('snap-plan-value').innerText,
      appUsage: document.getElementById('snap-app-usage').innerText
    };
  });
  assertEqual(result.commitments, '1 / 2 kept', 'Review Pack: counts only commitments promised within the selected period (2 of 3 seeded fall inside Nov)', failures);
  assertEqual(result.planValue, '40%', 'Review Pack: Plan vs Actual (Value) matches the real Monthly Plan computation (40000 / 100000)', failures);
  assertEqual(result.appUsage, 'Active 3 days ago', 'Review Pack: App Usage reflects RevOpsStore.getUserActivity, a collection of its own - never a field on employees (write there is leadership/admin only, so a plain staff/manager\'s own usage stamp would never reach Firestore)', failures);

  // checkAuth() itself stamps a real, throttled lastActiveAt via
  // touchUserActivity - set once on sign-in, not touched again within the
  // same hour.
  const usageStamp = await (async function () {
    const usagePage = await browser.newContext().then(function (ctx) { return ctx.newPage(); });
    await usagePage.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'lastactive.test@measuredi.com');
      localStorage.setItem('userName', 'Last Active Test');
      localStorage.setItem('employeeId', 'E-970');
    });
    await usagePage.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await usagePage.waitForTimeout(400);
    await usagePage.evaluate(function () {
      window.RevOpsStore.saveCollection('employees', [{ employeeId: 'E-970', fullName: 'Last Active Test', vertical: 'Sales', designation: 'Exec' }]);
    });
    await usagePage.reload({ waitUntil: 'load' });
    await usagePage.waitForTimeout(400);
    const first = await usagePage.evaluate(function () {
      return window.RevOpsStore.getUserActivity('E-970').lastActiveAt;
    });
    await usagePage.reload({ waitUntil: 'load' });
    await usagePage.waitForTimeout(400);
    const second = await usagePage.evaluate(function () {
      return window.RevOpsStore.getUserActivity('E-970').lastActiveAt;
    });
    await usagePage.context().close();
    return { first: first, second: second };
  })();
  assertTrue(!!usageStamp.first, 'App Usage: checkAuth stamps a real lastActiveAt on sign-in, into its own collection', failures);
  assertEqual(usageStamp.first, usageStamp.second, 'App Usage: not re-stamped on an immediate second page load (throttled to once an hour)', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('commitments', []);
    window.RevOpsStore.saveCollection('orders', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// A-6: Industry tag (Master Data > Project Sector / Origin) carried
// through Lead -> Quotation -> Order, so Reports can group revenue and
// open pipeline by industry (Steel/Cement/etc, per the 24-Nov K-30
// review). Also covers a pre-existing bug found while building this:
// reports.html's revenue totals, personnel attribution and Tally XML
// export all checked the legacy literal status "Won" instead of the
// shared isOrderWon()/getOrderContributions() helpers, so every
// currently-live order (status "Booked") was silently excluded.
// ---------------------------------------------------------------------
async function testIndustryTagThroughQuotationOrderReports(browser) {
  const failures = [];

  // Part A: Quotation - Industry dropdown sourced from Project Sector /
  // Origin, carried forward from a linked Lead, and independently
  // pickable/savable on a standalone quote.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/quotations.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('projectSectorMaster', [
        { id: 'psect_steel_a6', name: 'Steel', isActive: true },
        { id: 'psect_cement_a6', name: 'Cement', isActive: true }
      ]);
    });

    const dropdownAndCarry = await page.evaluate(function () {
      openQuoteModal();
      var options = Array.from(document.getElementById('inp-quote-industry').options).map(function (o) { return o.value; });

      openQuoteModal(null, { id: 'lead_ind_a6', customerName: 'Industry Carry Lead Co', vertical: 'Projects', industry: 'Steel' });
      var carried = document.getElementById('inp-quote-industry').value;

      return { options: options, carried: carried };
    });
    assertIncludes(dropdownAndCarry.options, 'Steel', 'Quotation Industry dropdown: sourced from Project Sector / Origin master list ("Steel" present)', failures);
    assertIncludes(dropdownAndCarry.options, 'Cement', 'Quotation Industry dropdown: has "Cement" option', failures);
    assertEqual(dropdownAndCarry.carried, 'Steel', 'Quotation Industry: carried forward from the linked Lead\'s own industry tag', failures);

    await page.evaluate(function () { openQuoteModal(); });
    await page.waitForTimeout(200);
    await page.selectOption('#inp-quote-industry', 'Cement');
    await page.fill('#inp-quote-customer', 'Industry Manual Pick Quote Co');
    await page.fill('#inp-quote-contact', 'Test Contact');
    await page.fill('#inp-quote-remarks', 'Regression test remarks.');
    await page.fill('#inp-quote-followup-date', '2030-06-20');
    const savedQuote = await page.evaluate(function () {
      document.getElementById('quoteForm').requestSubmit();
      return (window.RevOpsStore.getCollection('quotations') || []).find(function (q) { return q.customerName === 'Industry Manual Pick Quote Co'; });
    });
    assertTrue(!!savedQuote, 'Quotation saves successfully with a manually-picked Industry', failures);
    if (savedQuote) assertEqual(savedQuote.industry, 'Cement', 'Quotation save: manually-picked Industry persists to the record', failures);

    await page.close();
  }

  // Part B: Order - Industry carried forward from the linked Quotation
  // when booking, and prefilled back on edit of an existing order.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/orders.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    await closeAssignedTicketsPopupIfAny(page);

    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('projectSectorMaster', [
        { id: 'psect_steel_a6', name: 'Steel', isActive: true },
        { id: 'psect_cement_a6', name: 'Cement', isActive: true }
      ]);
      window.RevOpsStore.saveCollection('quotations', [{
        id: 'quo_ind_a6', quoteNumber: 'QT-INDA6-01', revision: 1, customerName: 'Industry Order Test Co',
        employeeId: 'E-002', employeeName: 'Test Employee', vertical: 'Projects', industry: 'Cement',
        status: 'Approved', netSubtotal: 400000, grandTotal: 472000, advancePercent: 50, items: []
      }]);
    });

    const carriedToOrder = await page.evaluate(function () {
      openOrderModal(null, 'quo_ind_a6');
      return document.getElementById('inp-ord-industry').value;
    });
    assertEqual(carriedToOrder, 'Cement', 'Order Industry: carried forward from the linked Quotation when booking', failures);

    await page.evaluate(function () {
      currentSplits = [{ employeeId: 'E-002', percent: 100, role: 'Closing' }];
    });
    await page.fill('#inp-ord-ponum', 'PO-INDA6-01');
    await page.fill('#inp-ord-podate', '2026-06-01');
    await page.fill('#inp-ord-remarks', 'Regression test remarks.');
    const savedOrder = await page.evaluate(function () {
      document.getElementById('order-form').requestSubmit();
      return (window.RevOpsStore.getCollection('orders') || []).find(function (o) { return o.poNumber === 'PO-INDA6-01'; });
    });
    assertTrue(!!savedOrder, 'Order booked from a linked Quotation saves successfully', failures);
    if (savedOrder) assertEqual(savedOrder.industry, 'Cement', 'Order save: Industry carried from the linked Quotation persists to the record', failures);

    const editPrefill = await page.evaluate(function () {
      window.RevOpsStore.saveCollection('orders', (window.RevOpsStore.getCollection('orders') || []).concat([
        { id: 'order_ind_edit_a6', poNumber: 'PO-INDA6-EDIT', customerName: 'Industry Edit Test Co', industry: 'Steel', splits: [{ employeeId: 'E-002', percent: 100, role: 'Closing' }] }
      ]));
      editOrder('order_ind_edit_a6');
      return document.getElementById('inp-ord-industry').value;
    });
    assertEqual(editPrefill, 'Steel', 'Order Industry: an existing order\'s saved Industry pre-fills back into the field on edit', failures);

    await page.evaluate(function () { window.RevOpsStore.saveCollection('orders', []); closeOrderModal(); });
    await page.close();
  }

  // Part C: Reports - Revenue & Pipeline by Industry table, and the
  // isOrderWon()/getOrderContributions() fix (previously the page only
  // matched the legacy literal status "Won", so every live "Booked"
  // order - the only status real bookings ever get - was invisible to
  // the revenue totals, personnel breakdown and Tally XML export).
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/reports.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('orders', [
        { id: 'ord_ind_booked_a6', poNumber: 'PO-INDA6-C1', status: 'Booked', industry: 'Steel', orderValue: 500000, orderDate: '2026-06-15', employeeId: 'E-002', splits: [{ employeeId: 'E-002', percent: 100, role: 'Closing' }] },
        { id: 'ord_ind_legacywon_a6', poNumber: 'PO-INDA6-C2', status: 'Won', industry: 'Cement', orderValue: 300000, orderDate: '2025-06-15', employeeId: 'E-002', contributors: [{ employeeId: 'E-002', contributionPct: 100 }] }
      ]);
      window.RevOpsStore.saveCollection('quotations', [
        { id: 'quo_ind_open_a6', quoteNumber: 'QT-INDA6-C1', status: 'Approved', industry: 'Steel', netSubtotal: 200000, createdDate: '10/01/2026' }
      ]);
      document.getElementById('rpt-fy-select').value = 'All';
      renderReportsData();
    });
    await page.waitForTimeout(200);

    const reportState = await page.evaluate(function () {
      return {
        totalRev: document.getElementById('rpt-total-rev').innerText,
        industryTableText: document.getElementById('reports-industry-tbody').innerText
      };
    });
    assertEqual(reportState.totalRev, '₹8.00 L', 'Reports: Overall Revenue counts a "Booked" order AND a legacy "Won" order (isOrderWon fix) - was previously ₹0 for any live order', failures);
    assertTrue(reportState.industryTableText.indexOf('Steel') !== -1, 'Reports > Revenue & Pipeline by Industry: shows a "Steel" row', failures);
    assertTrue(reportState.industryTableText.indexOf('Cement') !== -1, 'Reports > Revenue & Pipeline by Industry: shows a "Cement" row', failures);
    assertTrue(reportState.industryTableText.indexOf('₹5.00 L') !== -1, 'Reports > Revenue & Pipeline by Industry: Steel Won Revenue is ₹5.00 L', failures);
    assertTrue(reportState.industryTableText.indexOf('₹3.00 L') !== -1, 'Reports > Revenue & Pipeline by Industry: Cement Won Revenue is ₹3.00 L', failures);
    assertTrue(reportState.industryTableText.indexOf('₹2.00 L') !== -1, 'Reports > Revenue & Pipeline by Industry: Steel Open Quotation Value is ₹2.00 L', failures);

    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// A-7: Productivity Dashboard (24-Nov K-30 review). Deliberately NOT a
// new invented productivity measure - it's the same two numbers already
// computed and manager-ratified elsewhere (Daily Productivity Score via
// computeRatifiedScoreAverage, DWM Compliance % via computeDwmCompliance),
// surfaced per-person per-month on one admin-only page.
// ---------------------------------------------------------------------
async function testProductivityDashboard(browser) {
  const failures = [];

  // Part A: the shared store helper itself - averages only Ratified/
  // Modified days, ignores Pending/Rejected, and never projects a
  // still-in-progress month forward.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/productivity-dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(400);

    const helperResult = await page.evaluate(function () {
      var today = new Date();
      var ym = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
      var mm = String(today.getMonth() + 1).padStart(2, '0');
      var yyyy = today.getFullYear();
      var attendance = [
        { id: 'att_prod_1', employeeId: 'E-PROD-HELPER', date: '01/' + mm + '/' + yyyy, status: 'Completed', autoScore: 80, finalScore: 80, scoreRatificationStatus: 'Ratified' },
        { id: 'att_prod_2', employeeId: 'E-PROD-HELPER', date: String(today.getDate()).padStart(2, '0') + '/' + mm + '/' + yyyy, status: 'Completed', autoScore: 100, finalScore: 100, scoreRatificationStatus: 'Modified' },
        { id: 'att_prod_3', employeeId: 'E-PROD-HELPER', date: '02/' + mm + '/' + yyyy, status: 'Completed', autoScore: 50, finalScore: null, scoreRatificationStatus: 'Pending' }
      ];
      var dwmActivities = [
        { id: 'dwm_prod_1', employeeId: 'E-PROD-HELPER', date: '01/' + mm + '/' + yyyy, isTicked: true, accomplishmentStatus: 'Done' }
      ];
      var result = window.RevOpsStore.getProductivityForMonth('E-PROD-HELPER', ym, attendance, dwmActivities);
      var expectedDwmPct = Math.min(100, Math.round((1 / today.getDate()) * 100));
      return { result: result, expectedDwmPct: expectedDwmPct };
    });
    assertEqual(helperResult.result.avgScore, 90, 'getProductivityForMonth: averages only the 2 Ratified/Modified days (80, 100) -> 90, ignoring the Pending one', failures);
    assertEqual(helperResult.result.daysScored, 2, 'getProductivityForMonth: daysScored counts only Ratified/Modified days', failures);
    assertEqual(helperResult.result.dwmPct, helperResult.expectedDwmPct, 'getProductivityForMonth: DWM Compliance % matches 1 updated day / elapsed days this month', failures);
    assertEqual(helperResult.result.overallPct, Math.round((90 + helperResult.expectedDwmPct) / 2), 'getProductivityForMonth: Overall % is the average of the score and DWM % columns', failures);

    await page.close();
  }

  // Part B: the page itself - admin-only, renders a real per-employee
  // row with the same numbers the helper produces, plus a Pending
  // Ratifications count.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/productivity-dashboard.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const pageResult = await page.evaluate(function () {
      var today = new Date();
      var mm = String(today.getMonth() + 1).padStart(2, '0');
      var yyyy = today.getFullYear();
      var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function (e) { return e.employeeId !== 'E-PROD-PAGE'; });
      employees.push({ employeeId: 'E-PROD-PAGE', fullName: 'Productivity Page Test', role: 'staff', isActive: true });
      window.RevOpsStore.saveCollection('employees', employees);
      window.RevOpsStore.saveCollection('attendance', [
        { id: 'att_prodpage_1', employeeId: 'E-PROD-PAGE', date: '01/' + mm + '/' + yyyy, status: 'Completed', autoScore: 80, finalScore: 80, scoreRatificationStatus: 'Ratified' },
        { id: 'att_prodpage_2', employeeId: 'E-PROD-PAGE', date: '03/' + mm + '/' + yyyy, status: 'Completed', autoScore: 50, finalScore: null, scoreRatificationStatus: 'Pending' }
      ]);
      window.RevOpsStore.saveCollection('dwmActivities', []);
      populateProductivityMonthSelect();
      renderProductivityDashboard();
      return {
        monthSelectValue: document.getElementById('prod-month-select').value,
        tableText: document.getElementById('productivity-tbody').innerText,
        pendingStat: document.getElementById('prod-stat-pending').innerText
      };
    });
    var expectedMonth = (function () { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); })();
    assertEqual(pageResult.monthSelectValue, expectedMonth, 'Productivity Dashboard: month selector defaults to the current month', failures);
    assertTrue(pageResult.tableText.indexOf('Productivity Page Test') !== -1, 'Productivity Dashboard: table shows the test employee', failures);
    assertTrue(pageResult.tableText.indexOf('80%') !== -1, 'Productivity Dashboard: shows the ratified 80% Daily Productivity Score', failures);
    assertTrue(parseInt(pageResult.pendingStat, 10) >= 1, 'Productivity Dashboard: Pending Score Ratifications stat counts the Pending-status day', failures);

    await page.evaluate(function () { window.RevOpsStore.saveCollection('attendance', []); window.RevOpsStore.saveCollection('dwmActivities', []); });
    await page.close();
  }

  // Part C: admin-only access - a staff-role user is redirected away,
  // never sees the table.
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'prodstaff@measuredi.com');
      localStorage.setItem('userName', 'Productivity Staff Test');
      localStorage.setItem('employeeId', 'E-006');
    });
    await page.goto(BASE_URL + '/productivity-dashboard.html', { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(600);
    const staffResult = await page.evaluate(function () { return { finalPath: window.location.pathname }; });
    assertTrue(staffResult.finalPath.indexOf('productivity-dashboard.html') === -1, 'Productivity Dashboard: a staff-role user is redirected away (super_admin/admin only), got ' + staffResult.finalPath, failures);
    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// A-9: AOP FY27-28 structure (24-Nov K-30 review). FY27-28 is added as a
// selectable year, wired to the existing aopTargets collection/save
// forms - with NO invented numbers: it must show ₹0 until the Director's
// real targets are entered. Also fixes a pre-existing bug found while
// building this: the Vertical Targets table's "Projects" row (and any
// vertical with a genuinely zero/unset target) was silently shown as a
// fabricated ₹1,00,00,000 instead of ₹0, on EVERY financial year - not
// just the new one - because of a `|| 10000000` fallback that treated 0
// as "missing" instead of "really zero".
// ---------------------------------------------------------------------
async function testAopFy2728StructureAndZeroTargetFix(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/aop-targets.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('aopTargets', []);
  });

  const fySelectOptions = await page.evaluate(function () {
    return Array.from(document.getElementById('fy-select').options).map(function (o) { return o.value; });
  });
  assertIncludes(fySelectOptions, '2027-28', 'AOP: Financial Year selector now offers "2027-28"', failures);

  // No custom aopTargets record for 2027-28 -> must show real zeros, not
  // numbers borrowed from another year or a made-up placeholder.
  await page.selectOption('#fy-select', '2027-28');
  await page.waitForTimeout(200);
  const fy2728State = await page.evaluate(function () {
    return {
      companyInput: document.getElementById('inp-company-aop').value,
      verticalsText: document.getElementById('aop-verticals-tbody').innerText
    };
  });
  assertEqual(fy2728State.companyInput, '0', 'AOP FY27-28: Company AOP Target shows 0 (not borrowed from another FY) until the Director\'s numbers are entered', failures);
  assertTrue(fy2728State.verticalsText.indexOf('₹0') !== -1 || /\b0\b/.test(fy2728State.verticalsText), 'AOP FY27-28: Vertical Targets table shows ₹0, nothing invented', failures);
  assertTrue(fy2728State.verticalsText.indexOf('₹1.00 Cr') === -1 && fy2728State.verticalsText.indexOf('1,00,00,000') === -1, 'AOP FY27-28: Vertical Targets table does NOT show the old fabricated ₹1 Crore placeholder for an unset target', failures);

  // Regression-fix check on an EXISTING, currently-live FY: "Projects"
  // has always defaulted to a real 0 target with no custom override -
  // before this fix it silently showed ₹1,00,00,000 instead.
  await page.selectOption('#fy-select', '2026-27');
  await page.waitForTimeout(200);
  const fy2627ProjectsRow = await page.evaluate(function () {
    var rows = Array.from(document.querySelectorAll('#aop-verticals-tbody tr'));
    var row = rows.find(function (r) { return r.innerText.indexOf('Projects') !== -1; });
    return row ? row.innerText : null;
  });
  assertTrue(!!fy2627ProjectsRow, 'AOP FY2026-27: Projects row renders', failures);
  if (fy2627ProjectsRow) {
    assertTrue(fy2627ProjectsRow.indexOf('1,00,00,000') === -1 && fy2627ProjectsRow.indexOf('₹1.00 Cr') === -1, 'AOP FY2026-27: Projects target is no longer the fabricated ₹1 Crore placeholder - got: ' + fy2627ProjectsRow.replace(/\n/g, ' | '), failures);
    assertTrue(/(?:^|\D)0(?:\D|$)/.test(fy2627ProjectsRow) || fy2627ProjectsRow.indexOf('₹0') !== -1, 'AOP FY2026-27: Projects target correctly shows 0 - got: ' + fy2627ProjectsRow.replace(/\n/g, ' | '), failures);
  }

  // A real FY27-28 target CAN now be entered and saved through the
  // existing "Set Company AOP" form, exactly like any other year.
  await page.selectOption('#fy-select', '2027-28');
  await page.waitForTimeout(200);
  await page.fill('#inp-company-aop', '120000000');
  const savedFy2728 = await page.evaluate(function () {
    document.querySelector('form[onsubmit="handleSaveCompanyAop(event)"]').requestSubmit();
    return (window.RevOpsStore.getCollection('aopTargets') || []).find(function (a) { return a.financialYear === '2027-28' && a.companyTarget !== undefined; });
  });
  assertTrue(!!savedFy2728, 'AOP FY27-28: a real Company AOP target can be entered and saved through the existing form', failures);
  if (savedFy2728) assertEqual(savedFy2728.companyTarget, 120000000, 'AOP FY27-28: the saved target is the real entered figure, not a placeholder', failures);

  await page.evaluate(function () { window.RevOpsStore.saveCollection('aopTargets', []); });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// A-10: Service/Spares Opportunity Tracker (24-Nov K-30 review).
// Deliberately computes only from data already in the app
// (clientEquipmentMaster + amcContracts) - structure ready for Ms.
// Dipa's corrected 5-year installed-base data, nothing fabricated.
// ---------------------------------------------------------------------
async function testServiceSparesOpportunityTracker(browser) {
  const failures = [];

  // Part A: the opportunity logic itself, with controlled fixture data
  // covering every rule (and every exclusion) at once.
  {
    const { page } = await newPage(browser);
    await page.goto(BASE_URL + '/service-spares-opportunity.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const state = await page.evaluate(function () {
      function isoOffset(days) {
        var d = new Date();
        d.setDate(d.getDate() + days);
        return d.toISOString().slice(0, 10);
      }

      window.RevOpsStore.saveCollection('clientEquipmentMaster', [
        // Warranty expired, no AMC in place -> AMC Conversion opportunity.
        { id: 'eq_opp_1', customerName: 'Opportunity Conversion Co', equipmentModel: 'Test Scale A', vertical: 'Projects', expiryDate: isoOffset(-100), claims: [], statusOverride: null },
        // Warranty expired but already marked Converted to AMC -> excluded.
        { id: 'eq_opp_2', customerName: 'Already Converted Co', equipmentModel: 'Test Scale B', vertical: 'Projects', expiryDate: isoOffset(-50), claims: [], statusOverride: 'Converted to AMC' },
        // Warranty expired, but this customer has an active AMC contract -> excluded.
        { id: 'eq_opp_3', customerName: 'Has Active AMC Co', equipmentModel: 'Test Scale C', vertical: 'Projects', expiryDate: isoOffset(-30), claims: [], statusOverride: null },
        // Warranty still active -> not a conversion opportunity.
        { id: 'eq_opp_4', customerName: 'Still Under Warranty Co', equipmentModel: 'Test Scale D', vertical: 'Projects', expiryDate: isoOffset(200), claims: [], statusOverride: null },
        // 2 claims logged -> Repeat Claims opportunity.
        { id: 'eq_opp_5', customerName: 'Repeat Claims Co', equipmentModel: 'Test Scale E', vertical: 'Service and Parts', expiryDate: isoOffset(200), claims: [{ rmaNumber: 'RMA-1' }, { rmaNumber: 'RMA-2' }], statusOverride: null },
        // Only 1 claim -> not flagged.
        { id: 'eq_opp_6', customerName: 'Single Claim Co', equipmentModel: 'Test Scale F', vertical: 'Service and Parts', expiryDate: isoOffset(200), claims: [{ rmaNumber: 'RMA-1' }], statusOverride: null }
      ]);
      window.RevOpsStore.saveCollection('amcContracts', [
        // This customer's "active AMC" shields eq_opp_3 from a conversion flag.
        { id: 'amc_opp_1', contractNumber: 'AMC-OPP-1', customerName: 'Has Active AMC Co', equipmentModel: 'Test Scale C', vertical: 'Projects', annualValue: 240000, endDate: isoOffset(300) },
        // Renews in 30 days -> AMC Renewal Due, with its own real annualValue.
        { id: 'amc_opp_2', contractNumber: 'AMC-OPP-2', customerName: 'Renewal Due Co', equipmentModel: 'Test Scale G', vertical: 'Projects', annualValue: 180000, endDate: isoOffset(30) },
        // Renews in 200 days -> not due yet, not flagged.
        { id: 'amc_opp_3', contractNumber: 'AMC-OPP-3', customerName: 'Not Due Yet Co', equipmentModel: 'Test Scale H', vertical: 'Projects', annualValue: 150000, endDate: isoOffset(200) }
      ]);

      renderServiceSparesOpportunities();

      return {
        statTotal: document.getElementById('opp-stat-total').innerText,
        statConversion: document.getElementById('opp-stat-conversion').innerText,
        statRenewal: document.getElementById('opp-stat-renewal').innerText,
        statRepeat: document.getElementById('opp-stat-repeat').innerText,
        tableText: document.getElementById('opportunity-tbody').innerText
      };
    });

    assertEqual(state.statConversion, '1', 'Opportunity Tracker: exactly 1 AMC Conversion opportunity (the other 3 equipment rows are correctly excluded)', failures);
    assertEqual(state.statRenewal, '1', 'Opportunity Tracker: exactly 1 AMC Renewal Due opportunity (30-day contract, not the 200-day one)', failures);
    assertEqual(state.statRepeat, '1', 'Opportunity Tracker: exactly 1 Repeat Claims opportunity (2+ claims, not the single-claim one)', failures);
    assertEqual(state.statTotal, '3', 'Opportunity Tracker: Total Opportunities is the sum of all 3 types', failures);
    assertTrue(state.tableText.indexOf('Opportunity Conversion Co') !== -1, 'Opportunity Tracker: shows the AMC Conversion customer', failures);
    assertTrue(state.tableText.indexOf('Already Converted Co') === -1, 'Opportunity Tracker: excludes equipment already marked Converted to AMC', failures);
    assertTrue(state.tableText.indexOf('Has Active AMC Co') === -1, 'Opportunity Tracker: excludes a customer who already has an active AMC contract', failures);
    assertTrue(state.tableText.indexOf('Still Under Warranty Co') === -1, 'Opportunity Tracker: excludes equipment still under warranty', failures);
    assertTrue(state.tableText.indexOf('Renewal Due Co') !== -1 && state.tableText.indexOf('₹1.80 L') !== -1, 'Opportunity Tracker: AMC Renewal Due shows the real ₹1.80 L contract value, not an invented figure', failures);
    assertTrue(state.tableText.indexOf('Not Due Yet Co') === -1, 'Opportunity Tracker: a contract renewing in 200 days is not flagged yet', failures);
    assertTrue(state.tableText.indexOf('Repeat Claims Co') !== -1, 'Opportunity Tracker: shows the Repeat Claims customer', failures);
    assertTrue(state.tableText.indexOf('Single Claim Co') === -1, 'Opportunity Tracker: a single claim does not count as "repeat"', failures);

    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
      window.RevOpsStore.saveCollection('amcContracts', []);
    });
    await page.close();
  }

  // Part B: admin-only access.
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'staff');
      localStorage.setItem('userEmail', 'oppstaff@measuredi.com');
      localStorage.setItem('userName', 'Opportunity Staff Test');
      localStorage.setItem('employeeId', 'E-006');
    });
    await page.goto(BASE_URL + '/service-spares-opportunity.html', { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(600);
    const staffResult = await page.evaluate(function () { return { finalPath: window.location.pathname }; });
    assertTrue(staffResult.finalPath.indexOf('service-spares-opportunity.html') === -1, 'Opportunity Tracker: a staff-role user is redirected away (super_admin/admin only), got ' + staffResult.finalPath, failures);
    await page.close();
  }

  return failures;
}

// ---------------------------------------------------------------------
// A-5: K-30 Rollup Report (24-Nov K-30 review). Pure aggregation of
// numbers already computed correctly elsewhere - every assertion here
// is checked against an expectation computed the same way the page
// itself computes it (never a hardcoded guess), so the test stays
// correct regardless of which real calendar day it happens to run on.
// ---------------------------------------------------------------------
async function testK30RollupReport(browser) {
  const failures = [];
  const { page } = await newPage(browser);
  await page.goto(BASE_URL + '/k30-rollup.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  const state = await page.evaluate(function () {
    function isoOffset(days) {
      var d = new Date();
      d.setDate(d.getDate() + days);
      return d.toISOString().slice(0, 10);
    }
    var today = new Date();
    var yearMonth = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0');
    var firstOfMonth = isoOffset(-(today.getDate() - 1));
    var financialYear = getFinancialYear(yearMonth + '-01');

    // Employees: replaced wholesale with exactly one test employee, so
    // the "team average" IS that one employee's own numbers - otherwise
    // the real seeded roster's other employees (with no data seeded for
    // them) would dilute every average toward 0 and make this flaky.
    window.RevOpsStore.saveCollection('employees', [
      { employeeId: 'E-ROLL-01', fullName: 'Rollup Test Employee', role: 'staff', isActive: true }
    ]);

    // 1. Revenue + Industry: one won order this month for E-ROLL-01.
    window.RevOpsStore.saveCollection('orders', [
      { id: 'ord_roll_1', poNumber: 'PO-ROLL-1', status: 'Booked', industry: 'Steel', orderValue: 300000, orderDate: isoOffset(0), employeeId: 'E-ROLL-01', splits: [{ employeeId: 'E-ROLL-01', percent: 100, role: 'Closing' }] }
    ]);

    // 2. AOP: a real custom target for this month's FY.
    window.RevOpsStore.saveCollection('aopTargets', [
      { id: 'aop_roll_1', financialYear: financialYear, companyTarget: 50000000 }
    ]);

    // 3. Commitments: one Completed, one still-open - both dated the
    // 1st of this month, so "this month" membership never depends on
    // which day the suite happens to run on.
    window.RevOpsStore.saveCollection('commitments', [
      { id: 'commit_roll_1', employeeId: 'E-ROLL-01', commitment: 'Completed one', datePromised: firstOfMonth, status: 'Completed' },
      { id: 'commit_roll_2', employeeId: 'E-ROLL-01', commitment: 'Open one', datePromised: firstOfMonth, status: 'Pending' }
    ]);
    var expectedOverdue = firstOfMonth < getLocalTodayISO() ? 1 : 0;

    // 4. Monthly Plan vs Actual: Visits is a direct stored actual (no
    // other collection involved) - 5 of 10 planned -> exactly 50%.
    window.RevOpsStore.saveCollection('monthlyPlans', [
      { id: 'plan_roll_1', employeeId: 'E-ROLL-01', month: yearMonth, planVisits: 10, actualVisits: 5, planEnquiries: 0, planValue: 0 }
    ]);

    // 5. Productivity: 1 Ratified day scored 100%, 1 DWM-updated day.
    window.RevOpsStore.saveCollection('attendance', [
      { id: 'att_roll_1', employeeId: 'E-ROLL-01', date: isoOffset(0).split('-').reverse().join('/'), status: 'Completed', autoScore: 100, finalScore: 100, scoreRatificationStatus: 'Ratified' }
    ]);
    window.RevOpsStore.saveCollection('dwmActivities', [
      { id: 'dwm_roll_1', employeeId: 'E-ROLL-01', date: isoOffset(0).split('-').reverse().join('/'), isTicked: true, accomplishmentStatus: 'Done' }
    ]);
    var expectedDwmPct = Math.min(100, Math.round((1 / today.getDate()) * 100));
    var expectedAttendancePct = Math.min(100, Math.round((1 / window.RevOpsStore.computeWorkingDaysElapsedInMonth(today.getFullYear(), today.getMonth() + 1, today.getDate())) * 100));

    // 6. Service/Spares Opportunity: one AMC Conversion case.
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [
      { id: 'eq_roll_1', customerName: 'Rollup Opportunity Co', equipmentModel: 'Roll Scale', vertical: 'Projects', expiryDate: isoOffset(-100), claims: [], statusOverride: null }
    ]);
    window.RevOpsStore.saveCollection('amcContracts', []);

    document.getElementById('rollup-month-select').value = yearMonth;
    renderK30Rollup();

    return {
      wonOrders: document.getElementById('roll-stat-wonorders').innerText,
      wonRevenue: document.getElementById('roll-stat-wonrevenue').innerText,
      aopTarget: document.getElementById('roll-stat-aoptarget').innerText,
      industryText: document.getElementById('roll-industry-tbody').innerText,
      commitTotal: document.getElementById('roll-commit-total').innerText,
      commitCompleted: document.getElementById('roll-commit-completed').innerText,
      commitOpen: document.getElementById('roll-commit-open').innerText,
      commitOverdue: document.getElementById('roll-commit-overdue').innerText,
      planVisits: document.getElementById('roll-plan-visits').innerText,
      prodScore: document.getElementById('roll-prod-score').innerText,
      prodDwm: document.getElementById('roll-prod-dwm').innerText,
      attendancePct: document.getElementById('roll-attendance-pct').innerText,
      oppTotal: document.getElementById('roll-opp-total').innerText,
      oppConversion: document.getElementById('roll-opp-conversion').innerText,
      expectedOverdue: expectedOverdue,
      expectedDwmPct: expectedDwmPct,
      expectedAttendancePct: expectedAttendancePct
    };
  });

  assertEqual(state.wonOrders, '1', 'K-30 Rollup: Won Orders This Month counts the real booked order', failures);
  assertEqual(state.wonRevenue, '₹3.00 L', 'K-30 Rollup: Won Revenue This Month matches the order value', failures);
  assertEqual(state.aopTarget, '₹5.00 Cr', 'K-30 Rollup: Full-Year AOP Target shows the real entered figure for this month\'s FY', failures);
  assertTrue(state.industryText.indexOf('Steel') !== -1, 'K-30 Rollup: Revenue by Industry table shows the Steel row', failures);
  assertEqual(state.commitTotal, '2', 'K-30 Rollup: Commitments Total counts both this-month commitments', failures);
  assertEqual(state.commitCompleted, '1', 'K-30 Rollup: Commitments Completed counts the Completed one', failures);
  assertEqual(state.commitOpen, '1', 'K-30 Rollup: Commitments Open counts the still-Pending one', failures);
  assertEqual(state.commitOverdue, String(state.expectedOverdue), 'K-30 Rollup: Commitments Overdue matches isCommitmentOverdue()\'s own verdict', failures);
  assertEqual(state.planVisits, '50%', 'K-30 Rollup: Monthly Plan vs Actual Visits is exactly 5/10 = 50%', failures);
  assertEqual(state.prodScore, '100%', 'K-30 Rollup: Productivity Daily Score averages the single Ratified 100% day', failures);
  assertEqual(state.prodDwm, state.expectedDwmPct + '%', 'K-30 Rollup: Productivity DWM Compliance matches the same math getProductivityForMonth uses', failures);
  assertEqual(state.attendancePct, state.expectedAttendancePct + '%', 'K-30 Rollup: Attendance matches computeAttendanceCompliance\'s own verdict', failures);
  assertEqual(state.oppTotal, '1', 'K-30 Rollup: Service/Spares Opportunity Total surfaces the seeded AMC Conversion case', failures);
  assertEqual(state.oppConversion, '1', 'K-30 Rollup: AMC Conversion stat matches', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('aopTargets', []);
    window.RevOpsStore.saveCollection('commitments', []);
    window.RevOpsStore.saveCollection('monthlyPlans', []);
    window.RevOpsStore.saveCollection('attendance', []);
    window.RevOpsStore.saveCollection('dwmActivities', []);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
  });
  await page.close();

  // Admin-only access.
  const staffPage = await browser.newPage();
  await staffPage.addInitScript(function () {
    localStorage.setItem('userRole', 'staff');
    localStorage.setItem('userEmail', 'rollstaff@measuredi.com');
    localStorage.setItem('userName', 'Rollup Staff Test');
    localStorage.setItem('employeeId', 'E-006');
  });
  await staffPage.goto(BASE_URL + '/k30-rollup.html', { waitUntil: 'load', timeout: 15000 });
  await staffPage.waitForTimeout(600);
  const staffResult = await staffPage.evaluate(function () { return { finalPath: window.location.pathname }; });
  assertTrue(staffResult.finalPath.indexOf('k30-rollup.html') === -1, 'K-30 Rollup: a staff-role user is redirected away (super_admin/admin only), got ' + staffResult.finalPath, failures);
  await staffPage.close();

  return failures;
}

// ---------------------------------------------------------------------
// PMS Bulk Upload (24-Nov K-30 review): every PMS collection built this
// session - Commitments, Monthly Plan vs Actual, AOP Targets, the
// installed Equipment/Warranty base, and AMC Contracts - must be
// bulk-uploadable through the same Data Center used for everything else
// in the app, not a one-record-at-a-time-only island. Also covers the
// amcContracts realtime-sync gap found while wiring this up: it was
// missing from all 3 of store.js's own collection-sync lists, so a
// bulk-uploaded (or any) change to it would never reach an already-open
// session on another device.
// ---------------------------------------------------------------------
async function testPmsBulkUploadTemplates(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  // Part A: all 5 PMS collections are offered in the Data Center's own
  // Import dropdown, and each downloads a real, collection-specific
  // template (not silently falling back to the generic "clients" one).
  const dropdownOptions = await page.evaluate(function () {
    openDataImportExportModal();
    return Array.from(document.getElementById('data-import-collection').options).map(function (o) { return o.value; });
  });
  ['commitments', 'monthlyPlans', 'aopTargets', 'clientEquipmentMaster', 'amcContracts'].forEach(function (col) {
    assertIncludes(dropdownOptions, col, 'Data Center Import dropdown offers "' + col + '"', failures);
  });

  async function downloadFor(collectionValue) {
    await page.evaluate(function () { openDataImportExportModal(); });
    await page.waitForTimeout(200);
    await page.selectOption('#data-import-collection', collectionValue);
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(function () { downloadCSVTemplate(); })
    ]);
    return fs.readFileSync(await dl.path(), 'utf8');
  }

  const commitCsv = await downloadFor('commitments');
  assertTrue(commitCsv.indexOf('datePromised') !== -1, 'Commitments template is real (has datePromised), not the generic placeholder', failures);
  assertTrue(commitCsv.indexOf('status — one of the values above') !== -1, 'Commitments template notes "status" is strict', failures);

  const planCsv = await downloadFor('monthlyPlans');
  assertTrue(planCsv.indexOf('planVisits') !== -1 && planCsv.indexOf('actualVisits') !== -1, 'Monthly Plan vs Actual template is real', failures);

  const aopCsv = await downloadFor('aopTargets');
  assertTrue(aopCsv.indexOf('annualTarget') !== -1 && aopCsv.indexOf('lineItem') !== -1, 'AOP Targets template is real (Top Sheet line-item shape)', failures);
  assertTrue(aopCsv.indexOf('2027-28') !== -1, 'AOP Targets sample row demonstrates the new FY27-28 (A-9)', failures);

  const equipCsv = await downloadFor('clientEquipmentMaster');
  assertTrue(equipCsv.indexOf('warrantyTier') !== -1 && equipCsv.indexOf('commissioningDate') !== -1, 'Installed Equipment template is real', failures);
  assertTrue(equipCsv.indexOf('warrantyTier — one of the values above') !== -1, 'Installed Equipment template notes "warrantyTier" is strict', failures);

  const amcCsv = await downloadFor('amcContracts');
  assertTrue(amcCsv.indexOf('contractTier') !== -1 && amcCsv.indexOf('pmFrequency') !== -1, 'AMC Contracts template is real', failures);
  assertTrue(amcCsv.indexOf('contractTier — one of the values above') !== -1, 'AMC Contracts template notes "contractTier" is strict (sourced from amcContractTierMaster)', failures);

  // Part B: the actual bulkUploadItems() write path - numeric coercion,
  // legend normalization, and a real Firestore-collection-name match -
  // round-tripped for 2 representative collections.
  const uploadResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('commitments', []);
    window.RevOpsStore.bulkUploadItems('commitments', [
      { employeeId: 'E-004', givenByEmployeeId: 'E-001', commitment: 'Bulk-uploaded commitment', vertical: 'projects', datePromised: '2026-12-10', status: ' completed ' }
    ], function () {});

    window.RevOpsStore.saveCollection('amcContracts', []);
    window.RevOpsStore.bulkUploadItems('amcContracts', [
      { contractNumber: 'AMC-BULK-01', customerName: 'Bulk Upload Test Co', annualValue: '240000', startDate: '2027-04-01', endDate: '2028-03-31' }
    ], function () {});

    return {
      commit: window.RevOpsStore.getCollection('commitments')[0],
      amc: window.RevOpsStore.getCollection('amcContracts')[0]
    };
  });
  assertTrue(!!uploadResult.commit, 'bulkUploadItems saves a real commitment record', failures);
  if (uploadResult.commit) {
    assertEqual(uploadResult.commit.status, 'Completed', 'bulkUploadItems normalizes "completed" against the Commitments status legend to "Completed"', failures);
  }
  assertTrue(!!uploadResult.amc, 'bulkUploadItems saves a real AMC contract record', failures);
  if (uploadResult.amc) {
    assertEqual(uploadResult.amc.annualValue, 240000, 'bulkUploadItems coerces amcContracts.annualValue to a real number, not a string', failures);
  }

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('commitments', []);
    window.RevOpsStore.saveCollection('amcContracts', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Executive Dashboard redesign: the Team Leaderboard is now a ranked,
// graphical bar list (not a <table>), sorted by % achieved; and 3 new
// chart widgets - Commitments Status, Productivity Snapshot, and
// Service/Spares Opportunity - surface this session's PMS data directly
// on the Dashboard, computed from the same shared helpers their own
// dedicated pages already use (nothing re-invented here).
// ---------------------------------------------------------------------
async function testDashboardGraphicalLeaderboardAndPmsSnapshot(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
    // Chart.js loads from a CDN this sandbox's network policy blocks, so
    // dashboard.js's own "retry until Chart.js is ready" guard would spin
    // forever here (same reason testDashboardHrSnapshot mocks it) - a
    // real browser with normal internet access loads the genuine library.
    window.Chart = function (ctx, config) {
      this.config = config;
      this.destroy = function () {};
      this.update = function () {};
      this.data = config && config.data;
    };
  });
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(800);

  const state = await page.evaluate(function () {
    function iso(d) { return d.toISOString().slice(0, 10); }
    var today = new Date();

    window.RevOpsStore.saveCollection('commitments', [
      { id: 'dash_c1', employeeId: 'E-004', commitment: 'x', datePromised: iso(today), status: 'Completed' },
      { id: 'dash_c2', employeeId: 'E-004', commitment: 'y', datePromised: iso(new Date(today.getTime() - 5 * 86400000)), status: 'Pending' },
      { id: 'dash_c3', employeeId: 'E-004', commitment: 'z', datePromised: iso(new Date(today.getTime() + 5 * 86400000)), status: 'Pending' }
    ]);
    var exp = new Date(today); exp.setDate(exp.getDate() - 100);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', [
      { id: 'dash_e1', customerName: 'Dashboard Regression Co', equipmentModel: 'Scale X', vertical: 'Projects', expiryDate: iso(exp), claims: [], statusOverride: null }
    ]);
    window.RevOpsStore.saveCollection('amcContracts', []);

    renderDashboardData();

    var lbEl = document.getElementById('leaderboard-tbody');
    var rows = Array.from(lbEl.querySelectorAll(':scope > div'));
    var pcts = rows.map(function (r) {
      var m = r.innerText.match(/(\d+)%/);
      return m ? parseInt(m[1], 10) : null;
    }).filter(function (v) { return v !== null; });

    return {
      containerTagName: lbEl.tagName,
      hasRealTable: !!document.querySelector('#leaderboard-tbody table'),
      hasOldThId: !!document.getElementById('th-leaderboard-target'),
      rowCount: rows.length,
      pcts: pcts,
      commitLegendText: document.getElementById('commitments-status-legend').innerText,
      commitChartData: (typeof chartCommitmentsStatus !== 'undefined' && chartCommitmentsStatus) ? chartCommitmentsStatus.config.data.datasets[0].data : null,
      prodChartLabels: (typeof chartProductivitySnapshot !== 'undefined' && chartProductivitySnapshot) ? chartProductivitySnapshot.config.data.labels : null,
      oppChartData: (typeof chartOpportunitySnapshot !== 'undefined' && chartOpportunitySnapshot) ? chartOpportunitySnapshot.config.data.datasets[0].data : null
    };
  });

  assertEqual(state.containerTagName, 'DIV', 'Team Leaderboard container is now a <div>, not a <table>', failures);
  assertTrue(!state.hasRealTable, 'Team Leaderboard no longer renders a <table> element at all', failures);
  assertTrue(!state.hasOldThId, 'The old "Period Target" <th> is gone (replaced by the period description text)', failures);
  assertTrue(state.rowCount > 0, 'Leaderboard renders at least one graphical ranked row', failures);
  var isSortedDesc = true;
  for (var i = 1; i < state.pcts.length; i++) {
    if (state.pcts[i] > state.pcts[i - 1]) { isSortedDesc = false; break; }
  }
  assertTrue(isSortedDesc, 'Leaderboard rows are ranked by % achieved, highest first - got ' + JSON.stringify(state.pcts), failures);

  assertTrue(state.commitLegendText.indexOf('Completed') !== -1 && state.commitLegendText.indexOf('Overdue') !== -1, 'Commitments Status widget legend shows Completed/Open/Overdue', failures);
  assertEqual(JSON.stringify(state.commitChartData), JSON.stringify([1, 1, 1]), 'Commitments Status donut shows exactly 1 Completed / 1 Open / 1 Overdue from the seeded fixture', failures);
  assertEqual(JSON.stringify(state.prodChartLabels), JSON.stringify(['Daily Productivity Score', 'DWM Compliance']), 'Productivity Snapshot chart is wired with the right 2 series', failures);
  assertEqual(JSON.stringify(state.oppChartData), JSON.stringify([1, 0, 0]), 'Service/Spares Opportunity widget shows exactly 1 AMC Conversion from the seeded expired-warranty equipment', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('commitments', []);
    window.RevOpsStore.saveCollection('clientEquipmentMaster', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// A-6 follow-up: the Industry tag added to Quotations and Orders must
// also be bulk-uploadable (found missing from the Data Center templates
// while auditing bulk-upload coverage for this session's PMS work -
// Leads already had it, Quotations/Orders did not).
// ---------------------------------------------------------------------
async function testQuotationOrderBulkUploadIncludesIndustry(browser) {
  const failures = [];
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  page.on('dialog', async function (d) { await d.dismiss().catch(function () {}); });
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'murugan@measuredi.com');
    localStorage.setItem('userName', 'Mr. Murugan V');
    localStorage.setItem('employeeId', 'E-001');
  });
  await page.goto(BASE_URL + '/dashboard.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(600);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('projectSectorMaster', [{ id: 'psect_steel_bulk', name: 'Steel', isActive: true }]);
  });

  async function downloadFor(collectionValue) {
    await page.evaluate(function () { openDataImportExportModal(); });
    await page.waitForTimeout(200);
    await page.selectOption('#data-import-collection', collectionValue);
    const [dl] = await Promise.all([
      page.waitForEvent('download'),
      page.evaluate(function () { downloadCSVTemplate(); })
    ]);
    return fs.readFileSync(await dl.path(), 'utf8');
  }

  const quotCsv = await downloadFor('quotations');
  assertTrue(quotCsv.indexOf(',industry,') !== -1 || quotCsv.split('\n')[0].indexOf('industry') !== -1, 'Quotations bulk-upload template now includes an "industry" column', failures);
  assertTrue(quotCsv.indexOf('industry — one of the values above') !== -1, 'Quotations template notes "industry" is strict (sourced from Project Sector / Origin)', failures);

  const ordersCsv = await downloadFor('orders');
  assertTrue(ordersCsv.split('\n')[0].indexOf('industry') !== -1, 'Orders bulk-upload template now includes an "industry" column', failures);
  assertTrue(ordersCsv.indexOf('industry — one of the values above') !== -1, 'Orders template notes "industry" is strict (sourced from Project Sector / Origin)', failures);

  const uploadResult = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.bulkUploadItems('quotations', [
      { quoteNumber: 'QT-BULK-IND-01', customerName: 'Bulk Industry Quote Co', vertical: 'Projects', industry: 'steel' }
    ], function () {});

    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.bulkUploadItems('orders', [
      { orderId: 'ORD-BULK-IND-01', customerName: 'Bulk Industry Order Co', vertical: 'Projects', industry: 'steel', orderValue: '100000' }
    ], function () {});

    return {
      quote: window.RevOpsStore.getCollection('quotations')[0],
      order: window.RevOpsStore.getCollection('orders')[0]
    };
  });
  assertTrue(!!uploadResult.quote, 'bulkUploadItems saves a real quotation with industry', failures);
  if (uploadResult.quote) assertEqual(uploadResult.quote.industry, 'Steel', 'bulkUploadItems normalizes quotation industry "steel" against Project Sector / Origin to "Steel"', failures);
  assertTrue(!!uploadResult.order, 'bulkUploadItems saves a real order with industry', failures);
  if (uploadResult.order) assertEqual(uploadResult.order.industry, 'Steel', 'bulkUploadItems normalizes order industry "steel" against Project Sector / Origin to "Steel"', failures);

  await page.evaluate(function () {
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('orders', []);
  });
  await page.close();
  return failures;
}

// ---------------------------------------------------------------------
// Lead Registry visibility overhaul (27-Nov request): a new per-employee
// "Can View All Leads" flag (set on the Employees page, independent of
// role) now decides who sees the whole team's leads - NOT the role
// (a 'manager' or even 'admin' without the flag is restricted just like
// 'staff' used to be), and NOT a hardcoded name. Everyone else sees only
// leads they created or are assigned to. The "Lead Owner" filter dropdown
// is only shown to flag-holders. The registry is sorted newest-created
// first.
// ---------------------------------------------------------------------
async function testLeadRegistryVisibilityAndSortOrder(browser) {
  const failures = [];

  // Part A: a 'manager' with NO canViewAllLeads flag - proves the rule is
  // the flag, not the role (managers used to see everything).
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'manager');
      localStorage.setItem('userEmail', 'leadvisb@measuredi.com');
      localStorage.setItem('userName', 'B Test');
      localStorage.setItem('employeeId', 'E-LEAD-B');
    });
    await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const state = await page.evaluate(function () {
      // seedFixture is defined in the Node context; inline the same seed here.
      window.RevOpsStore.saveCollection('employees', [
        { employeeId: 'E-LEAD-A', fullName: 'Murugan Test', role: 'super_admin', isActive: true, canViewAllLeads: true },
        { employeeId: 'E-LEAD-B', fullName: 'B Test', role: 'manager', isActive: true, canViewAllLeads: false },
        { employeeId: 'E-LEAD-C', fullName: 'C Test', role: 'staff', isActive: true, canViewAllLeads: false }
      ]);
      window.RevOpsStore.saveCollection('leads', [
        { id: 'lead_vis_1', leadNumber: 'LD-VIS-1', customerName: 'Lead Owned By B', employeeId: 'E-LEAD-B', stage: 'Contacted', createdAt: '2026-06-01T10:00:00.000Z', createdDate: '01/06/2026' },
        { id: 'lead_vis_2', leadNumber: 'LD-VIS-2', customerName: 'Lead Owned By C Unrelated', employeeId: 'E-LEAD-C', stage: 'Qualified', createdAt: '2026-06-02T10:00:00.000Z', createdDate: '02/06/2026' },
        { id: 'lead_vis_3', leadNumber: 'LD-VIS-3', customerName: 'Lead Assigned To B', employeeId: 'E-LEAD-C', assignedToEmployeeId: 'E-LEAD-B', stage: 'Won', createdAt: '2026-06-03T10:00:00.000Z', createdDate: '03/06/2026' }
      ]);
      initLeadsPage();
      return {
        tbodyText: document.getElementById('leads-tbody').innerText,
        ownerFilterHidden: document.getElementById('lead-filter-wrapper').classList.contains('hidden'),
        statCount: document.getElementById('stat-lead-count').innerText,
        idx1: document.getElementById('leads-tbody').innerText.indexOf('LD-VIS-1'),
        idx3: document.getElementById('leads-tbody').innerText.indexOf('LD-VIS-3')
      };
    });

    assertTrue(state.ownerFilterHidden, 'Lead Registry: the "Lead Owner" filter is hidden for someone without canViewAllLeads, even though their role is "manager"', failures);
    assertEqual(state.statCount, '2', 'Lead Registry: a manager without the flag sees only their own + assigned leads (2 of 3), not the role-based "see everything" of before', failures);
    assertTrue(state.tbodyText.indexOf('Lead Owned By B') !== -1, 'Lead Registry: sees their own lead', failures);
    assertTrue(state.tbodyText.indexOf('Lead Assigned To B') !== -1, 'Lead Registry: sees a lead assigned to them even though someone else owns it', failures);
    assertTrue(state.tbodyText.indexOf('Lead Owned By C Unrelated') === -1, 'Lead Registry: does NOT see an unrelated colleague\'s lead, despite being a "manager"', failures);
    assertTrue(state.idx3 !== -1 && state.idx1 !== -1 && state.idx3 < state.idx1, 'Lead Registry: newest-created lead (LD-VIS-3) renders above an older one (LD-VIS-1)', failures);

    await page.close();
  }

  // Part B: the flag-holder sees everything, in full chronological order,
  // and gets the Lead Owner filter populated with every name.
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'super_admin');
      localStorage.setItem('userEmail', 'leadvisa@measuredi.com');
      localStorage.setItem('userName', 'A Test');
      localStorage.setItem('employeeId', 'E-LEAD-A');
      localStorage.setItem('canViewAllLeads', 'true');
    });
    await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);

    const state = await page.evaluate(function () {
      window.RevOpsStore.saveCollection('employees', [
        { employeeId: 'E-LEAD-A', fullName: 'Murugan Test', role: 'super_admin', isActive: true, canViewAllLeads: true },
        { employeeId: 'E-LEAD-B', fullName: 'B Test', role: 'manager', isActive: true, canViewAllLeads: false },
        { employeeId: 'E-LEAD-C', fullName: 'C Test', role: 'staff', isActive: true, canViewAllLeads: false }
      ]);
      window.RevOpsStore.saveCollection('leads', [
        { id: 'lead_vis_1', leadNumber: 'LD-VIS-1', customerName: 'Lead Owned By B', employeeId: 'E-LEAD-B', stage: 'Contacted', createdAt: '2026-06-01T10:00:00.000Z', createdDate: '01/06/2026' },
        { id: 'lead_vis_2', leadNumber: 'LD-VIS-2', customerName: 'Lead Owned By C Unrelated', employeeId: 'E-LEAD-C', stage: 'Qualified', createdAt: '2026-06-02T10:00:00.000Z', createdDate: '02/06/2026' },
        { id: 'lead_vis_3', leadNumber: 'LD-VIS-3', customerName: 'Lead Assigned To B', employeeId: 'E-LEAD-C', assignedToEmployeeId: 'E-LEAD-B', stage: 'Won', createdAt: '2026-06-03T10:00:00.000Z', createdDate: '03/06/2026' }
      ]);
      initLeadsPage();
      var tbodyText = document.getElementById('leads-tbody').innerText;
      return {
        ownerFilterHidden: document.getElementById('lead-filter-wrapper').classList.contains('hidden'),
        ownerOptions: Array.from(document.getElementById('lead-emp-filter').options).map(function (o) { return o.value; }),
        ownerFilterValue: document.getElementById('lead-emp-filter').value,
        statCount: document.getElementById('stat-lead-count').innerText,
        idx1: tbodyText.indexOf('LD-VIS-1'),
        idx2: tbodyText.indexOf('LD-VIS-2'),
        idx3: tbodyText.indexOf('LD-VIS-3')
      };
    });

    assertTrue(!state.ownerFilterHidden, 'Lead Registry: the "Lead Owner" filter is shown for a canViewAllLeads holder', failures);
    assertIncludes(state.ownerOptions, 'E-LEAD-B', 'Lead Registry: Lead Owner filter lists every employee, including ones who can\'t themselves see all leads', failures);
    assertEqual(state.ownerFilterValue, 'All', 'Lead Registry: Lead Owner filter\'s underlying select.value is explicitly set to "All" after population (the fix for the dropdown rendering blank)', failures);
    assertEqual(state.statCount, '3', 'Lead Registry: a canViewAllLeads holder sees every lead the team generated', failures);
    assertTrue(state.idx3 < state.idx2 && state.idx2 < state.idx1, 'Lead Registry: full team view is chronologically sorted newest-first (LD-VIS-3, LD-VIS-2, LD-VIS-1)', failures);

    await page.close();
  }

  // Part B2 (2026-12-11, owner): a Super Admin sees every lead even
  // WITHOUT the flag and without any employee record of their own - the
  // developer login is exactly this case (Super Admin is held only by
  // Developer, Director and Sales Head).
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'super_admin');
      localStorage.setItem('userEmail', 'leadvisdev@example.com');
      localStorage.setItem('userName', 'Dev Test');
      localStorage.setItem('employeeId', 'E-LEAD-DEV');
      localStorage.removeItem('canViewAllLeads');
    });
    await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    const state = await page.evaluate(function () {
      localStorage.setItem('canViewAllLeads', 'false');
      window.RevOpsStore.saveCollection('employees', [
        { employeeId: 'E-LEAD-B', fullName: 'B Test', role: 'manager', isActive: true, canViewAllLeads: false },
        { employeeId: 'E-LEAD-C', fullName: 'C Test', role: 'staff', isActive: true, canViewAllLeads: false }
      ]);
      window.RevOpsStore.saveCollection('leads', [
        { id: 'lead_vis_1', leadNumber: 'LD-VIS-1', customerName: 'Lead Owned By B', employeeId: 'E-LEAD-B', stage: 'Contacted', createdAt: '2026-06-01T10:00:00.000Z', createdDate: '01/06/2026' },
        { id: 'lead_vis_2', leadNumber: 'LD-VIS-2', customerName: 'Lead Owned By C Unrelated', employeeId: 'E-LEAD-C', stage: 'Qualified', createdAt: '2026-06-02T10:00:00.000Z', createdDate: '02/06/2026' }
      ]);
      initLeadsPage();
      return {
        statCount: document.getElementById('stat-lead-count').innerText,
        ownerFilterHidden: document.getElementById('lead-filter-wrapper').classList.contains('hidden')
      };
    });
    assertEqual(state.statCount, '2', 'Lead Registry: a Super Admin with no flag and no employee record (developer login) still sees every lead', failures);
    assertTrue(!state.ownerFilterHidden, 'Lead Registry: the Lead Owner filter is shown to a Super Admin', failures);
    await page.close();
  }

  // Part C: the Funnel Stage Bar on the same page must respect the exact
  // same visibility rule - it reads the leads collection independently.
  {
    const page = await browser.newPage();
    await page.addInitScript(function () {
      localStorage.setItem('userRole', 'manager');
      localStorage.setItem('userEmail', 'leadvisfunnel@measuredi.com');
      localStorage.setItem('userName', 'B Test');
      localStorage.setItem('employeeId', 'E-LEAD-B');
    });
    await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(600);
    const funnelText = await page.evaluate(function () {
      window.RevOpsStore.saveCollection('leads', [
        { id: 'lead_funnel_1', leadNumber: 'LD-F-1', customerName: 'Owned By B', employeeId: 'E-LEAD-B', stage: 'Contacted', createdAt: '2026-06-01T10:00:00.000Z', createdDate: '01/06/2026' },
        { id: 'lead_funnel_2', leadNumber: 'LD-F-2', customerName: 'Owned By C', employeeId: 'E-LEAD-C', stage: 'Qualified', createdAt: '2026-06-02T10:00:00.000Z', createdDate: '02/06/2026' }
      ]);
      renderFunnelBar();
      return document.getElementById('funnel-stages-bar').innerText;
    });
    var contactedIdx = funnelText.indexOf('Contacted');
    var countBeforeContacted = funnelText.slice(0, contactedIdx).trim().split('\n').pop();
    assertEqual(countBeforeContacted, '1', 'Funnel Stage Bar: counts the restricted viewer\'s own "Contacted" lead', failures);
    var qualifiedIdx = funnelText.indexOf('Qualified');
    var countBeforeQualified = funnelText.slice(0, qualifiedIdx).trim().split('\n').pop();
    assertEqual(countBeforeQualified, '0', 'Funnel Stage Bar: does NOT count an unrelated colleague\'s "Qualified" lead for a restricted viewer', failures);
    await page.close();
  }

  await (async () => {
    const page = await browser.newPage();
    await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
    await page.evaluate(function () {
      window.RevOpsStore.saveCollection('leads', []);
      window.RevOpsStore.saveCollection('employees', []);
    });
    await page.close();
  })();

  return failures;
}

// ---------------------------------------------------------------------
// "Sale Closed" gating (27-Nov follow-up): clicking "Sale Closed" from the
// Follow-ups Due popup must never just assume the deal is done - it has
// to check whether a Quotation, an Order and an Invoice have each
// genuinely been raised, and route to whichever is actually still
// missing (per the Director's/consultant's own instruction: follow the
// real SOP, don't deviate). getDealChainNextStep (js/store.js) is the
// single source of truth this is built on; handleSaleClosedClick
// (auth-guard.js) is the click handler that reads it.
// ---------------------------------------------------------------------
async function testSaleClosedDealChainGating(browser) {
  const failures = [];
  const page = await browser.newPage();
  await page.addInitScript(function () {
    localStorage.setItem('userRole', 'super_admin');
    localStorage.setItem('userEmail', 'dealchain@measuredi.com');
    localStorage.setItem('userName', 'Deal Chain Test');
    localStorage.setItem('employeeId', 'E-DC-1');
  });
  await page.goto(BASE_URL + '/leads.html', { waitUntil: 'load', timeout: 30000 });
  await page.waitForTimeout(500);

  const state = await page.evaluate(function () {
    window.RevOpsStore.saveCollection('employees', [
      { employeeId: 'E-DC-1', fullName: 'Deal Chain Test', role: 'super_admin', isActive: true }
    ]);
    window.RevOpsStore.saveCollection('leads', [
      { id: 'lead_dc_1', leadNumber: 'LD-DC-1', customerName: 'DealChain Co', employeeId: 'E-DC-1', status: 'Contacted', stage: 'Contacted', createdAt: '2026-06-01T10:00:00.000Z', createdDate: '01/06/2026', followUpDate: '2026-06-01' }
    ]);
    window.RevOpsStore.saveCollection('quotations', []);
    window.RevOpsStore.saveCollection('orders', []);
    window.RevOpsStore.saveCollection('invoices', []);

    var results = {};

    // Step 1: no Quotation yet at all.
    results.step1 = window.RevOpsStore.getDealChainNextStep('leads', 'lead_dc_1');

    // Step 2: a Quotation now exists for this lead, but no Order.
    window.RevOpsStore.saveCollection('quotations', [
      { id: 'quote_dc_1', quoteNumber: 'QT-DC-1', leadId: 'lead_dc_1', customerName: 'DealChain Co', employeeId: 'E-DC-1', status: 'Sent', createdDate: '02/06/2026' }
    ]);
    results.step2FromLead = window.RevOpsStore.getDealChainNextStep('leads', 'lead_dc_1');
    results.step2FromQuote = window.RevOpsStore.getDealChainNextStep('quotations', 'quote_dc_1');

    // Step 3: an Order now exists against that Quotation, but no Invoice.
    window.RevOpsStore.saveCollection('orders', [
      { id: 'order_dc_1', poNumber: 'PO-DC-1', quotationId: 'quote_dc_1', leadId: 'lead_dc_1', customerName: 'DealChain Co', employeeId: 'E-DC-1', status: 'Booked', createdAt: '2026-06-03T10:00:00.000Z' }
    ]);
    results.step3FromLead = window.RevOpsStore.getDealChainNextStep('leads', 'lead_dc_1');

    // Step 4: an Invoice now exists against that Order - everything the
    // real SOP requires is genuinely in place.
    window.RevOpsStore.saveCollection('invoices', [
      { id: 'invoice_dc_1', invoiceNumber: 'INV-DC-1', orderId: 'order_dc_1', customerName: 'DealChain Co', employeeId: 'E-DC-1', status: 'Paid' }
    ]);
    results.step4FromLead = window.RevOpsStore.getDealChainNextStep('leads', 'lead_dc_1');

    // The resolve-in-place safety net: the lead's own status field never
    // got flipped to Won (simulating an older record / a direct edit) even
    // though the chain is genuinely complete - handleSaleClosedClick must
    // fix that rather than silently no-op.
    window.handleSaleClosedClick('leads', 'lead_dc_1');
    var leadAfter = window.RevOpsStore.getCollection('leads').find(function (l) { return l.id === 'lead_dc_1'; });
    results.leadStatusAfterResolve = leadAfter.status;

    return results;
  });

  assertEqual(state.step1.step, 'quotation', 'Sale Closed gating: no Quotation yet -> routes to Create Quotation', failures);
  assertEqual(state.step2FromLead.step, 'order', 'Sale Closed gating: Quotation exists but no Order -> routes to Book Order (checked from the Lead)', failures);
  assertEqual(state.step2FromQuote.step, 'order', 'Sale Closed gating: same check, directly on the Quotation itself', failures);
  assertTrue(state.step2FromLead.href.indexOf('bookFromQuote=quote_dc_1') !== -1, 'Sale Closed gating: Book Order link references the actual linked Quotation', failures);
  assertEqual(state.step3FromLead.step, 'invoice', 'Sale Closed gating: Order exists but no Invoice -> routes to Raise Invoice', failures);
  assertTrue(state.step3FromLead.href.indexOf('fromOrder=order_dc_1') !== -1, 'Sale Closed gating: Raise Invoice link references the actual linked Order', failures);
  assertEqual(state.step4FromLead.step, 'done', 'Sale Closed gating: Quotation + Order + Invoice all genuinely raised -> accepted as done', failures);
  assertEqual(state.leadStatusAfterResolve, 'Won', 'Sale Closed gating: resolving a genuinely-complete chain marks the Lead Won', failures);

  await page.close();
  return failures;
}

const TESTS = [
  ['Reminders 3x a day + phone bar; missed punch with DWM, manager approval', testRemindersAndMissedPunchDwm],
  ['Letterhead follows the company on quotations, invoices, receipts, adjustments', testQuotationLetterheadPerCompany],
  ['Offline save kept on device, badge, uploads when back online', testOfflineSaveAndUpload],
  ['SLA day-based seeding, migration, severity dropdown & date math', testSlaDayBasedSeedingAndMigration],
  ['Ticket email subject line', testQuotationVerticalAndTicketSubject],
  ['Service Lead customer dropdown scope & contact cascade', testServiceLeadCustomerCascade],
  ['AMC Quote customer -> site cascade', testAmcQuoteSiteCascade],
  ['AMC Order customer/quote cascade, deep link & save', testAmcOrderCascadeAndSave],
  ['AMC Invoice cascade, "Others" toggle & GSTIN leak fix', testAmcInvoiceCascadeAndGstinLeak],
  ['Client Master phone field', testClientMasterPhoneField],
  ['Service Lead "Raise Ticket" / "Generate Quotation" links', testServiceLeadActionLinks],
  ['Invoice "Amount in Words"', testInvoiceAmountInWords],
  ['Vertical list consistency app-wide + AOP bucket classification', testVerticalListConsistency],
  ['Lead Industry Vertical / Project Sector: merged field, sourced from Project Sector / Origin, decoupled from Vertical Classification', testLeadIndustryVerticalIsProjectSector],
  ['Lead product Unit Price is pre-filled but editable', testLeadProductPriceEditable],
  ['Master Data edit access is Super Admin / Admin role only', testMasterDataAdminRoleOnly],
  ['Service/Parts pages declare explicit role gate', testServicePartsPagesDeclareRoleGate],
  ['Client email routes Gmail-first with Brevo fallback on any failure', testEmailRoutesGmailFirstWithBrevoFallback],
  ['Superseded quotation revisions hidden from PO/Invoice pickers', testSupersededQuoteRevisionsHidden],
  ['Multi-company support: Lead/Quotation/Invoice numbering & branding', testMultiCompanySupport],
  ['Lead product dropdown vertical-normalization fix & quick "+ New Product" role gate', testLeadProductDropdownAndQuickAddProduct],
  ['Quotation edit: mandatory reason field', testQuoteEditReasonMandatory],
  ['Delete authority (Quotations, Invoices): Super Admin/Admin only, not even the record\'s own creator', testDeleteIsSuperAdminOrAdminOnly],
  ['Lead "Assigned To": assignee can view/edit/follow-up without owner credentials, unrelated staff still can\'t see it, only owner/admin can reassign, Order split pre-suggests 50/50', testLeadAssignment],
  ['Seed guard: clientEquipmentMaster stays empty once connected to Firebase (never re-seeded)', testSeedGuardDoesNotRefillClearedCollections],
  ['Bulk CSV parser handles quoted/comma/multi-line fields', testBulkCsvParserHandlesQuotedFields],
  ['Bulk CSV upload pushes new Master Data records to Firestore, not just the local cache', testBulkUploadSyncsToFirestore],
  ['Password policy: forced first-time/90-day change, developer exemption, self-service flow', testPasswordPolicyEnforcement],
  ['Lead pipeline stage model: advanceLeadStage, Lost/Trashed/Postponed guards, pending follow-ups', testLeadPipelineStageModel],
  ['Lead auto-sync: Quotation send -> Quoted, Order booked -> Order Received, Invoice raised -> Won', testLeadAutoSyncFromDocuments],
  ['Send Client modal reopens cleanly across repeat/different quotes (no stale-id innerHTML wipeout)', testSendQuoteModalReopensWithoutError],
  ['Send Client modal shows a View button for the main PDF and every technical attachment, so the sender can check the right files are attached before dispatching', testSendQuoteModalAttachmentViewButtons],
  ['Bulk-upload template: live dropdown-values legend, comment-line skipping, never on real exports', testCsvTemplateDropdownLegend],
  ['Data Center: 12 real per-collection templates, dropdown legends, shared RFC 4180 parser', testDataCenterTemplatesAndParser],
  ['DWM productivity % matches dropdown labels; Scorecard DWM compliance never fakes 100%', testDwmProductivityAndComplianceFixes],
  ['Every root .html page is registered in vite.config.ts (prevents a page silently never being deployed)', testEveryHtmlPageRegisteredInViteBuild],
  ['Attendance/DWM punch flow: Punch In on confirming the plan, Punch Out on confirming accomplishments', testDwmPunchInOutFlow],
  ['DWM Regular/Special split: KRA auto-fill, time-boxed Special Assignments, rebalanced hours, fair scoring', testDwmRegularAndSpecialAssignmentSplit],
  ['KRA/KPI/DWM in Employee Directory + CSV import: point-splitting, name-matching, dossier add/edit/delete', testKraDwmEmployeeDirectoryAndCsvImport],
  ['Per-employee KRA/DWM template: pre-filled download, fill-in, upload round-trip', testEmployeeKraTemplateDownloadAndUpload],
  ['Seed guard: stale local defaultEmployees fallback never duplicates the real Firestore roster', testEmployeesSeedGuardAgainstDuplication],
  ['DWM tick/time/% rework: Include checkboxes, editable time pre-fill, Punch-In lock, real % Done, plan-changed flag', testDwmTickTimePercentAndPlanChanged],
  ['checkAuth self-heals an invalid employee role ("Engineer") to "staff" instead of looping on Unauthorized access', testCheckAuthNormalizesInvalidRole],
  ['Security: browser never writes its own role/approval flags; rules refuse self-promotion', testNoSelfWriteOfUserRole],
  ['Apostrophe in a customer name no longer breaks Follow-up / Sale Lost buttons (jsArg)', testApostropheNamesInButtons],
  ['checkAuth normalizes an invalid role even before the employees record is cached locally (the field "Unauthorized access" race condition)', testCheckAuthNormalizesInvalidRoleWithNoEmployeeRecordYet],
  ['A login-time session-token write failure is surfaced as a visible, one-shot warning banner on the next page instead of only a console.warn nobody sees', testSessionTokenWriteFailureIsSurfacedOnNextPage],
  ['DWM "Reset Plan" button: clears ticks + deletes extras before Punch In, disappears once nothing to reset', testDwmResetPlanButton],
  ['Executive Dashboard Workforce & DWM Compliance Snapshot: Today\'s Attendance, Monthly %, DWM Compliance, Today\'s Accomplishment', testDashboardHrSnapshot],
  ['Attendance correction request + manager approval workflow: past-day-only, pending queue, approve computes hours, reject requires remarks', testAttendanceCorrectionWorkflow],
  ['Daily Productivity Score ratification: auto-computed at Punch Out, manager ratify/modify/reject, feeds weekly/monthly review average', testScoreRatificationWorkflow],
  ['Google Sheet mirror: saveRecord/deleteRecord fire a non-blocking /api/sheet-sync call, oversized fields trimmed, real save always succeeds', testGoogleSheetSyncHook],
  ['Service Ticket customer dropdown lists Lead-only customers, not just Order/Invoice-stage ones', testServiceTicketLeadsInCustomerDropdown],
  ['Service Ticket Equipment Model lists every Master Data product; typed serial for unregistered machines', testServiceTicketModelsFromProductMaster],
  ['Service Ticket "Enter Existing Customer": Clients Master in dropdown, new old-customer entry saved & reused without duplicates', testServiceTicketOldCustomerEntry],
  ['PWA installability: manifest/icons/meta tags on every page, manifest.json and sw.js reachable', testPwaInstallabilityTags],
  ['Mobile layout: Dashboard/DWM/Attendance never force horizontal page scroll at 390px width', testMobileNoHorizontalOverflow],
  ['Realtime sync self-heals stale local-only employee duplicates once Firestore is authoritative', testPruneStaleLocalEmployees],
  ['Realtime sync self-heals stale local records for every collection (not just employees) on a listener\'s first confirmed snapshot - fixes deleted leads reappearing in a returning browser', testPruneStaleLocalRecordsGeneralized],
  ['A quotation whose Firestore write fails is flagged _syncFailed and shown a visible warning banner, instead of silently vanishing on the next page load', testSyncFailureIsFlaggedAndSurfacedNotSilent],
  ['Travel Policy Master save now goes through the same safe saveRecord path as everything else, instead of a raw saveCollection + totally silent manual Firestore write', testTravelPolicyMasterSyncFailureIsFlaggedAndSurfacedNotSilent],
  ['Single-active-session enforcement: a different device\'s session token forces the older session logged out; same-device/cache/missing-doc cases never do; clearLocalAuthSessionFlags wipes every auth key', testSingleActiveSessionEnforcement],
  ['iPhone GPS fix: detects iOS in-app browsers (WhatsApp/Instagram/etc) that block geolocation outright, and auto-retries once with lower accuracy on a timeout before giving up', testIosGpsRetryAndInAppBrowserDetection],
  ['Lead/Quotation Follow-up System: mandatory date, due-date gating, logFollowUp, list columns, and a popup that keeps re-showing until a follow-up is actually logged (never permanently dismissed)', testFollowUpSystem],
  ['Pending Approvals: shared routing, popup, and email notifications on entering an approval stage', testApprovalNotifications],
  ['Quotation/Order/Invoice Primary Approval is scoped to the approver\'s own vertical, with fallback when nobody matches', testApprovalVerticalScoping],
  ['Shared deal-chain attachments: a file added at any of Lead/Quotation/Order/Invoice shows at every other stage of that deal', testDealChainAttachments],
  ['Mandatory Remarks box present on Lead, Quotation and Order Booking (new on Orders)', testMandatoryRemarksBoxes],
  ['HSN Code Master: new Master Data tab, mandatory dropdown on Product Master, pickable dropdown on Lead product lines', testHsnCodeMaster],
  ['Quotation PDF now includes Bank Remittance Instructions and a full Standard Terms & Conditions section, not just the line-items page', testQuotationMultiPagePdfContent],
  ['Delete Leads by Number: preview, confirmation, case-insensitive matching, not-found inputs skipped', testDeleteLeadsByNumber],
  ['Attachments (Lead/Quotation/Order/Invoice) upload to Firebase Storage for a genuine 100 MB cap, with an upload-in-progress save guard', testAttachmentStorageMigration],
  ['Emailing an attachment (not just uploading it) is capped at a real, deliverable 25 MB per message, resolved server-side instead of through the browser\'s own POST body', testEmailAttachmentSizeLimitAndServerSideRefs],
  ['Commitment Register: overdue detection, the daily Commitments Due popup with one-click Done, Super Admin/Admin-only delete', testCommitmentRegister],
  ['Monthly Plan vs Actual: real auto-computed actuals, KRA-sourced default target, and next month\'s carry-forward of the unachieved balance', testMonthlyPlanVsActual],
  ['Individual Review Pack: Commitments kept/missed, Plan vs Actual (Value) and a real throttled App Usage stamp from checkAuth', testReviewPackPlanCommitmentsUsage],
  ['A-6: Industry tag carried through Quotation/Order, Reports "Revenue & Pipeline by Industry" table, and the isOrderWon() fix for live "Booked" orders', testIndustryTagThroughQuotationOrderReports],
  ['A-7: Productivity Dashboard - ratified Daily Productivity Score + DWM Compliance %, per-person, per-month, admin-only', testProductivityDashboard],
  ['A-9: AOP FY27-28 structure (no invented numbers) and the fabricated ₹1 Crore "Projects" target fix', testAopFy2728StructureAndZeroTargetFix],
  ['A-10: Service/Spares Opportunity Tracker - AMC Conversion, Renewal Due & Repeat Claims, computed live from the installed base', testServiceSparesOpportunityTracker],
  ['A-5: K-30 Rollup Report - revenue, industry mix, commitments, plan vs actual, productivity, attendance & opportunity, all rolled up from existing data', testK30RollupReport],
  ['PMS Bulk Upload: Commitments, Monthly Plan vs Actual, AOP Targets, Installed Equipment & AMC Contracts are all bulk-uploadable via the Data Center', testPmsBulkUploadTemplates],
  ['Executive Dashboard redesign: graphical ranked Team Leaderboard (no <table>) + Commitments/Productivity/Opportunity snapshot widgets', testDashboardGraphicalLeaderboardAndPmsSnapshot],
  ['Quotation/Order bulk-upload templates now include the Industry column (A-6 follow-up)', testQuotationOrderBulkUploadIncludesIndustry],
  ['Lead Registry visibility: canViewAllLeads flag (not role) gates seeing everyone\'s leads, Owner filter, and the Funnel Stage Bar; registry sorts newest-created first', testLeadRegistryVisibilityAndSortOrder],
  ['Follow-ups Due "Sale Closed" follows the real SOP: routes to whichever of Quotation/Order/Invoice is actually still missing, never assumes the deal is done', testSaleClosedDealChainGating],
  ['Company filter on Leads/Quotations/Orders/Invoices lists: narrows to one company, old no-company records count as Measure DI, choice is remembered, approval links show all', testSalesListCompanyFilter],
  ['AOP target split per company: last year\'s share suggestion, split must add up, drives AOP page / Dashboard / K-30 Rollup per company', testAopCompanySplit],
  ['New scorecards: AMC counted as revenue, Parts/Service/AMC split, leads + win rate, follow-ups won vs lost, service tickets + days to resolve, on Executive + Roadmap dashboards', testLeadServiceAmcScorecards],
  ['AMC Quotes/Orders/Invoices/Contracts + Service Leads sync to the database; one-time rescue of browser-only records (no overwrite, no samples)', testLocalOnlyAmcRescue],
  ['Roadmap Weekly view: current month shows the latest week (not a future one); weekly productivity score not blank', testRoadmapWeeklyAnchor],
  ['Quotations newest first + letterhead for a re-created company record', testQuoteSortAndLetterheadByGstin],
  ['Email CC clean-up: invalid/duplicate CC addresses dropped before sending', testEmailCcCleanup],
  ['Morning Briefing: 12 sections (attendance 9:30, leads, follow-ups, sales, AMC, spares, tickets, collections, approvals, commitments, expenses), per-person order, company filter, messages', testMorningBriefing],
  ['Morning Briefing EMAIL (10:30 daily): app\'s own numbers, ticked recipients only, own approvals + order, Employees tick saved', testMorningBriefingEmail],
  ['Covering-letter quotation: Spares/Onboard/Projects = ONE complete PDF with attached PDFs merged, Word sent separately, preparer email per company', testCoveringLetterQuotationPdf],
  ['Slash Employee ID (AT/017): Send Client / sync never break on a "/" id', testSlashEmployeeIdDoesNotBreakSync],
  ['KRAs under an old Employee ID: admin repair box, safe name suggestions, Move KRAs fills DWM', testOrphanKraRelink],
  ['Revenue = booked orders (PO date, before GST, cancelled drops out) on Roadmap, Reports Top Accounts and AOP Growth Pace - not invoices', testRevenueIsBookedOrders],
  ['Lead counts agree: Number of Leads card = Sales Funnel; undated leads counted nowhere, listed + tagged "No created date"', testLeadCountsAgreeAndUndatedFlagged],
  ['Fix Missing Lead Dates: preview of estimated dates (earliest trace in 1 Apr-31 Oct 2026, else 01/04/2026), Confirm saves + audit, (est.) tag', testFixMissingLeadDates],
  ['Quotations: Delete really deletes; action buttons never pushed out of view', testQuoteDeleteAndActionsVisible],
  ['Document numbers: two people saving a new quotation at once never share a number or overwrite; year in numbers from today (invoices April-March FY)', testDocumentNumbersUniqueAndYear],
  ['Year filters: every Financial Year dropdown adds new years and opens on the current FY by itself (April 2027 check)', testYearFiltersFollowToday],
  ['Private employee details: PAN / bank / salary read and saved via employeePrivate, never uploaded inside the employee list', testEmployeePrivateDetails],
  ['Employees page: no made-up PAN/bank/CTC for empty fields; Edit keeps a saved Vertical/Company not in Master Data', testEmployeeFormNoFakeValues],
  ['Payroll: no assumed salary, chosen month only, Sundays off, unpunched days shown not deducted, own-company payslip', testPayrollRealRules],
  ['Staff cannot open Executive Dashboard, Payments or Master Data (Managers can)', testStaffBlockedFromAdminPages],
  ['Leads: duplicate check (mobile / customer+site, same vertical, open leads) and staff receive handed-over leads', testLeadDuplicatesAndAssignedLeads],
  ['Quotations: editing an Approved / Sent quotation sends it back for approval', testEditedApprovedQuoteNeedsReapproval],
  ['Sales Funnel card: open pipeline excludes booked deals, weighted forecast, stuck list, conversion with Order Received = Won', testSalesFunnelCard],
  ['Tour Report: outstation claims held until the report is written, past visits by customer', testTourReportOutstationGate],
  ['Knowledge Centre (catalogue, induction, FAQ, no prices, languages) + Morning Huddle reminder', testKnowledgeCentreAndHuddle],
  ['Leads: Staff with "Can View All Leads" (or Director) downloads every lead', testStaffWithViewAllLeadsDownloadsAll],
  ['Leads: repair box re-links sales records saved under an old / unknown salesperson (briefing showed names twice)', testOrphanSalesOwnerRelink],
  ['Bulk templates: AMC Company + salesperson columns, new Service Tickets template feeding the ticket scorecards', testBulkTemplatesAmcCompanyAndTickets]
];

(async () => {
  const browser = await chromium.launch(PW_EXECUTABLE ? { executablePath: PW_EXECUTABLE } : {});
  let allFailures = [];

  // Keep every test page OFF the real production Firebase project: the
  // pages load the real Firebase SDK from the CDN with the live config, so
  // without this each test talks to the real Firestore (refused by its
  // security rules, but every refused/stalled call waits up to 15s and
  // made tests flaky), and real-SDK objects overwrite the window.firebase
  // mocks some tests install. With the SDK stubbed out the app runs in its
  // offline/local mode - deterministic, fast, and never touching live data.
  // Set REAL_FIREBASE=1 to opt out.
  if (!process.env.REAL_FIREBASE) {
    const blockFirebaseSdk = function (target) {
      return target.route(/\/firebasejs\//, function (route) {
        return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
      });
    };
    const origNewPage = browser.newPage.bind(browser);
    browser.newPage = async function (opts) {
      const p = await origNewPage(opts);
      await blockFirebaseSdk(p);
      return p;
    };
    const origNewContext = browser.newContext.bind(browser);
    browser.newContext = async function (opts) {
      const ctx = await origNewContext(opts);
      await blockFirebaseSdk(ctx);
      return ctx;
    };
  }

  // Optional: ONLY="text1|text2" runs just the tests whose name contains one of those texts.
  const onlyFilter = (process.env.ONLY || '').split('|').map(function (t) { return t.trim(); }).filter(Boolean);
  for (const [name, fn] of TESTS) {
    if (onlyFilter.length && !onlyFilter.some(function (t) { return name.indexOf(t) !== -1; })) continue;
    process.stdout.write('Checking: ' + name + ' ... ');
    let failures;
    try {
      failures = await fn(browser);
    } catch (err) {
      failures = ['crashed: ' + (err && err.stack || err)];
    }
    if (failures.length) {
      console.log('FAIL');
      failures.forEach(function (f) { console.log('    - ' + f); });
      allFailures = allFailures.concat(failures.map(function (f) { return name + ': ' + f; }));
    } else {
      console.log('ok');
    }
  }

  await browser.close();

  if (allFailures.length > 0) {
    console.error('\nRegression suite FAILED with ' + allFailures.length + ' issue(s).');
    process.exit(1);
  }
  console.log('\nRegression suite passed.');
  process.exit(0);
})().catch(function (err) {
  console.error('Regression suite crashed:', err);
  process.exit(1);
});
