// =====================================================================
// DEMO SITE ONLY - "Fill demo data" (2026-12-11)
// Builds a realistic, made-up data set covering every dashboard (FY 2024-25
// to today) and writes it to the demo database. Every record id starts with
// "demofill_", so running it again simply refreshes the same records
// (nothing is duplicated) and "Remove demo data" deletes exactly them.
// This file must never be loaded by the real (main-branch) app.
// =====================================================================
(function () {
  var P = 'demofill_';

  // Small seeded random generator so every run builds the same records.
  function rng(seed) {
    var s = seed % 2147483647; if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dmy(d) { return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function fyOf(d) { var y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return y + '-' + String(y + 1).slice(2); }
  function isWeekday(d) { return d.getDay() !== 0; }

  var CUSTOMERS = [
    'Tata Steel Long Products', 'JSW Steel Vijayanagar', 'UltraTech Cement Ariyalur', 'Ashok Leyland Hosur',
    'NLC India Neyveli', 'Vedanta Jharsuguda', 'Dalmia Cement Kadapa', 'Coromandel Fertilisers Ennore',
    'Larsen & Toubro Kattupalli', 'Adani Ports Kattupalli', 'Chettinad Cement Karikkali', 'SAIL Salem Steel',
    'Hindalco Renukoot', 'BEML Kolar', 'Ramco Cements Virudhunagar', 'Kamarajar Port Ennore',
    'India Cements Sankar Nagar', 'TVS Logistics Chennai', 'Madras Fertilizers Manali', 'Sanmar Chemicals Mettur'
  ];
  var VERTICALS = ['Projects', 'Onboard', 'Crane', 'Service and Parts'];
  var PRODUCTS = {
    'Projects': ['Weighbridge System 60T', 'Belt Scale Integration', 'Truck Loading Automation'],
    'Onboard': ['Onboard Loader Scale', 'Dumper Payload Monitor'],
    'Crane': ['Crane Load Indicator', 'Hoist Overload Protection'],
    'Service and Parts': ['Load Cell Replacement', 'Junction Box & Cabling', 'Calibration Visit', 'Indicator Repair']
  };
  function industryOf(c) {
    if (/Steel|SAIL|JSW/.test(c)) return 'Steel';
    if (/Cement/.test(c)) return 'Cement';
    if (/Port|Logistics/.test(c)) return 'Ports & Logistics';
    if (/Fertili|Chemical/.test(c)) return 'Fertiliser & Chemicals';
    if (/NLC|Vedanta|Hindalco/.test(c)) return 'Power & Metals';
    return 'Engineering';
  }
  var VERTICAL_BASE = { 'Projects': 1800000, 'Onboard': 800000, 'Crane': 500000, 'Service and Parts': 90000 };
  function basePrice(vertical, name) { return Math.round(VERTICAL_BASE[vertical] * (1 + PRODUCTS[vertical].indexOf(name) * 0.3)); }
  var LEAD_SOURCES = ['Website', 'Referral', 'Trade Show', 'Cold Call', 'Existing Customer'];
  var CLUSTERS = ['Chennai', 'Hosur', 'Neyveli', 'Bellary', 'Jharsuguda'];

  function pickEmployees(store) {
    var all = (store.getCollection('employees') || []).filter(function (e) {
      return e && e.isActive !== false && e.employeeId && e.employeeId !== 'E-DEV';
    });
    var extra = [];
    // Three Aditya Technologies people, so the company filter set to
    // Aditya also shows a full set of numbers.
    ['Aditya Sales Demo', 'Aditya Service Demo', 'Aditya Accounts Demo'].forEach(function (n, i) {
      var id = 'E-DA' + (i + 1);
      if (all.some(function (e) { return e.employeeId === id; })) return;
      extra.push({ id: P + 'adi_' + (i + 1), employeeId: id, fullName: n, designation: i === 1 ? 'Service Engineer' : 'Sales Engineer', vertical: i === 1 ? 'Service' : 'Marketing', location: 'Chennai', grade: 'E2', reportsTo: 'E-001', reportsToName: 'Mr. Ravichandran', workArrangement: 'Field', email: 'demo.aditya' + (i + 1) + '@example.com', mobile: '90000001' + pad(i + 1), dateOfJoining: '01/06/2024', primaryAopTarget: 15000000, role: 'staff', isActive: true, companyId: 'company_aditya', remarks: 'Demo data' });
    });
    if (all.length < 6) {
      var names = ['Arjun Demo', 'Kavya Demo', 'Rahul Demo', 'Meena Demo', 'Suresh Demo', 'Divya Demo'];
      names.forEach(function (n, i) {
        var id = 'E-D0' + (i + 1);
        if (all.some(function (e) { return e.employeeId === id; })) return;
        extra.push({
          id: P + 'emp_' + (i + 1), employeeId: id, fullName: n, designation: i < 3 ? 'Sales Engineer' : 'Service Engineer',
          vertical: i < 3 ? 'Marketing' : 'Service', subVertical: '', location: 'Chennai', grade: 'E2',
          reportsTo: 'E-001', reportsToName: 'Mr. Ravichandran', workArrangement: 'Field',
          email: 'demo.user' + (i + 1) + '@example.com', mobile: '90000000' + pad(i + 1),
          dateOfJoining: i === 5 ? '' : '01/0' + (i + 1) + '/2024', role: 'staff', isActive: true,
          companyId: i % 3 === 2 ? 'company_aditya' : 'company_measuredi', remarks: 'Demo data'
        });
      });
    }
    return { list: all.concat(extra), extra: extra };
  }

  function build(store, today) {
    today = today || new Date();
    var r = rng(20261211);
    function rand(a, b) { return a + Math.floor(r() * (b - a + 1)); }
    function pick(arr) { return arr[Math.floor(r() * arr.length)]; }

    var emp = pickEmployees(store);
    var people = emp.list;
    var sales = people.filter(function (e) { return /market|sales/i.test((e.vertical || '') + ' ' + (e.designation || '')); });
    if (sales.length < 3) sales = people.slice(0, Math.max(3, Math.min(6, people.length)));
    // Everyone carrying a revenue target gets some orders, so no one's
    // "Revenue vs Target" row on the dashboard sits at zero.
    var earners = people.filter(function (e) { return Number(e.primaryAopTarget) > 0; });
    sales.forEach(function (e) { if (earners.indexOf(e) === -1) earners.push(e); });
    // Bigger targets get proportionally more deals (one extra slot per
    // ₹1 Cr of target, up to 6), so no one sits at 0% of target.
    var weighted = [];
    earners.forEach(function (e) {
      var slots = Math.min(6, Math.max(1, Math.round((Number(e.primaryAopTarget) || 0) / 10000000)));
      for (var k = 0; k < slots; k++) weighted.push(e);
    });
    var earnersFlat = earners;
    earners = weighted;
    var service = people.filter(function (e) { return /service/i.test((e.vertical || '') + ' ' + (e.designation || '')); });
    if (service.length === 0) service = sales;
    var boss = people.find(function (e) { return e.employeeId === 'E-001'; }) || people[0];
    function compFor(e, i) { return (e && e.companyId) || (i % 4 === 3 ? 'company_aditya' : 'company_measuredi'); }

    var out = {
      employees: emp.extra, sparePartsMaster: [], productsMaster: [], componentsMaster: [], productBomLines: [], clientEquipmentMaster: [], orders: [], amcQuotations: [], amcOrders: [], amcInvoices: [], amcContracts: [],
      leads: [], quotations: [], serviceTickets: [], invoices: [], payments: [], attendance: [],
      dwmActivities: [], commitments: [], monthlyPlans: [], trainingLog: [], userActivity: [],
      kraTargets: [], aopTargets: [], reviews: [], serviceLeads: []
    };

    var start = new Date(2024, 3, 1);
    var months = [];
    for (var m = new Date(start); m <= today; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(new Date(m));

    // Costed products (Master Data) so the Roadmap's margin metric can
    // match quotation items to a bill of materials.
    var prodIds = {};
    Object.keys(PRODUCTS).forEach(function (v, vi) {
      PRODUCTS[v].forEach(function (name, pi) {
        var pid = P + 'prod_' + vi + '_' + pi;
        prodIds[name] = pid;
        out.productsMaster.push({ id: pid, productName: name, name: name, vertical: v, isActive: true });
        var cid = P + 'comp_' + vi + '_' + pi;
        out.componentsMaster.push({ id: cid, name: name + ' - core kit', componentName: name + ' - core kit', unitCost: Math.round(basePrice(v, name) * 0.62), isActive: true });
        out.productBomLines.push({ id: P + 'bom_' + vi + '_' + pi, productId: pid, componentId: cid, quantity: 1 });
      });
    });

    var orderSeq = 0, leadSeq = 0, quoteSeq = 0, ticketSeq = 0, invSeq = 0, amcSeq = 0;

    months.forEach(function (mStart, mi) {
      var lastDay = new Date(mStart.getFullYear(), mStart.getMonth() + 1, 0).getDate();
      var isCurrent = mStart.getFullYear() === today.getFullYear() && mStart.getMonth() === today.getMonth();
      var maxDay = isCurrent ? Math.max(1, today.getDate()) : lastDay;
      function dayIn() { return new Date(mStart.getFullYear(), mStart.getMonth(), rand(1, maxDay)); }
      var growth = 1 + mi * 0.03;

      // A day in the month's last week (the Roadmap's Weekly view shows the
      // last week of the chosen month): one won lead, one lost lead, a
      // ticket and walk-in orders always land in it.
      var lateDay = Math.min(maxDay, 24 + (mi % 3));
      if (isCurrent) lateDay = Math.max(1, maxDay - (mi % 3));
      var late = new Date(mStart.getFullYear(), mStart.getMonth(), lateDay);

      // ---- Leads (+ follow-ups) and quotations ----
      var nLeads = rand(7, 8);
      for (var li = 0; li < nLeads; li++) {
        leadSeq++;
        // The month's guaranteed wins rotate through everyone with a target
        // (no one at 0% for a year), the 4th always to an Aditya person.
        var adityaPeople = earnersFlat.filter(function (e) { return e.companyId === 'company_aditya'; });
        var owner = li === 0 ? earners[(mi * 7) % earners.length] : li <= 2 ? earnersFlat[(mi * 2 + li) % earnersFlat.length]
          : ((li === 3 || li === 6) && adityaPeople.length ? adityaPeople[mi % adityaPeople.length] : earners[leadSeq % earners.length]);
        // The month's three guaranteed wins start early so their quote,
        // order and invoice all land in the same month.
        var created = (li === 4 || li === 5) ? late : li <= 3 ? new Date(mStart.getFullYear(), mStart.getMonth(), Math.min(maxDay, rand(1, 3))) : dayIn();
        var vertical = (li === 1 || li === 2) ? 'Service and Parts'
          : (li === 0 ? ['Projects', 'Onboard', 'Crane'][mi % 3] : (li === 3 ? ['Onboard', 'Crane', 'Projects'][mi % 3] : (r() < 0.35 ? 'Service and Parts' : pick(VERTICALS))));
        var ageDays = Math.round((today - created) / 86400000);
        var stage;
        var roll = r();
        if (ageDays < 7) stage = pick(['New Enquiry', 'Contacted', 'Qualified', 'Quoted']);
        else if (roll < 0.38) stage = r() < 0.5 ? 'Won' : 'Order Received';
        else if (roll < 0.68) stage = 'Lost';
        else if (roll < 0.74) stage = 'Trash';
        else stage = pick(['Contacted', 'Quoted', 'Negotiation', 'Qualified']);
        // Every month: one export (USD) win, one Parts and one Service win.
        if (li <= 3 && ageDays >= 7) stage = 'Won';
        if (li === 4 && ageDays >= 1) stage = 'Won';
        if (li === 5 && ageDays >= 1) stage = 'Lost';
        if (li === 6 && ageDays < 150) stage = 'Negotiation'; // open Aditya pipeline
        var nFu = stage === 'Won' || stage === 'Order Received' ? rand(2, 6) : (stage === 'Lost' ? rand(li === 5 ? 1 : 0, 3) : rand(0, 4));
        var fus = [];
        for (var f = 0; f < nFu; f++) {
          var fd = addDays(created, (li === 4 || li === 5) ? f : 2 + f * rand(3, 8));
          if (fd > today) break;
          fus.push({ loggedAt: fd.toISOString(), note: pick(['Called purchase team', 'Shared revised offer', 'Site visit done', 'Technical clarification sent', 'Negotiated price']), byEmployeeId: owner.employeeId, byName: owner.fullName, outcome: pick(['Positive', 'Neutral', 'Follow up later']) });
        }
        // Price = the product's list price x (0.85-1.45) x slow growth, so
        // the Roadmap's margin over the bill of materials is realistic.
        var prodName = pick(PRODUCTS[vertical]);
        var value = Math.round(basePrice(vertical, prodName) * (0.85 + r() * 0.6) * Math.min(growth, 1.35) * 1.18);
        var leadId = P + 'lead_' + leadSeq;
        var cust = pick(CUSTOMERS);
        var leadRec = {
          id: leadId, leadNumber: 'LD-DEMO-' + leadSeq, employeeId: owner.employeeId, employeeName: owner.fullName,
          assignedTo: owner.employeeId, customerName: cust, contactPerson: 'Purchase Manager', contactPhone: '+91 90000 ' + String(10000 + leadSeq).slice(-5),
          vertical: vertical, subVertical: vertical, stage: stage, status: stage, estimatedValue: value, expectedValue: value,
          currency: li === 0 ? 'USD' : 'INR', leadSource: pick(LEAD_SOURCES), referredBy: (li === 1 || r() < 0.4) ? pick(['Steel Consultants LLP', 'Cement Tech Advisors', 'Power Projects Consultancy']) : '', industry: industryOf(cust),
          targetCluster: pick(CLUSTERS), siteOrPlantName: cust.split(' ').slice(-1)[0] + ' Plant',
          createdDate: dmy(created), createdAt: created.toISOString(), followUpDate: dmy(addDays(created, 7)),
          followUpHistory: fus, lossReason: stage === 'Lost' ? pick(['Price', 'Competitor', 'Budget deferred']) : '',
          companyId: compFor(owner, leadSeq), remarks: 'Demo lead', updatedAt: created.toISOString()
        };
        out.leads.push(leadRec);

        if (['Quoted', 'Negotiation', 'Won', 'Order Received', 'Lost'].indexOf(stage) !== -1) {
          quoteSeq++;
          var qd = addDays(created, li <= 3 ? rand(0, 2) : (li <= 5 ? rand(0, 1) : rand(2, 10))); if (qd > today) qd = today;
          var unit = Math.round(value / 1.18);
          var qFus = [];
          for (var qf = 0; qf < rand(0, 3); qf++) {
            var qfd = addDays(qd, 3 + qf * 5); if (qfd > today) break;
            qFus.push({ loggedAt: qfd.toISOString(), note: 'Quote follow-up', byEmployeeId: owner.employeeId, byName: owner.fullName });
          }
          var won = stage === 'Won' || stage === 'Order Received';
          out.quotations.push({
            id: P + 'quote_' + quoteSeq, quoteNumber: 'QT-DEMO-' + quoteSeq, revision: 1, leadId: leadId,
            customerName: cust, contactPerson: 'Purchase Manager', vertical: vertical, employeeId: owner.employeeId, employeeName: owner.fullName,
            createdDate: dmy(qd), createdAt: qd.toISOString(), validityDays: 30, expiryDate: dmy(addDays(qd, 30)), financialYear: fyOf(qd),
            items: [{ itemId: 'ITEM-' + quoteSeq, description: prodName, productId: prodIds[prodName], hsnCode: '842390', qty: 1, unitPrice: unit, lineDiscountPercent: 0, taxPercent: 18, lineSubtotal: unit, lineTax: Math.round(unit * 0.18), lineTotal: Math.round(unit * 1.18) }],
            subTotal: unit, totalTax: Math.round(unit * 0.18), grandTotal: Math.round(unit * 1.18), overallDiscountPercent: rand(0, 8), approvalThreshold: 10,
            status: won ? 'Converted to Order' : (stage === 'Lost' ? 'Lost' : 'Sent'), approvalLevel: 'MD Approved',
            followUpHistory: qFus, companyId: leadRec.companyId, currency: leadRec.currency
          });

          if (won) {
            orderSeq++;
            var od = addDays(qd, li <= 3 ? rand(1, 3) : rand(5, 25));
            if (od > today) od = new Date(today.getFullYear(), today.getMonth(), rand(1, Math.max(1, today.getDate())));
            var co = earners[(orderSeq + 1) % earners.length];
            var split = co.employeeId !== owner.employeeId && r() < 0.35;
            var contributors = split
              ? [{ employeeId: owner.employeeId, employeeName: owner.fullName, contributionPct: 60, role: 'Closing' }, { employeeId: co.employeeId, employeeName: co.fullName, contributionPct: 40, role: 'Follow-up' }]
              : [{ employeeId: owner.employeeId, employeeName: owner.fullName, contributionPct: 100, role: 'Closing' }];
            var ord = {
              id: P + 'order_' + orderSeq, orderNumber: 'ORD-DEMO-' + orderSeq, poNumber: 'PO-DEMO-' + orderSeq, leadId: leadId,
              quotationId: P + 'quote_' + quoteSeq, customerName: cust, vertical: vertical, subVertical: vertical,
              orderValue: unit, gstPct: 18, gstAmount: Math.round(unit * 0.18), totalInvoiceValue: Math.round(unit * 1.18),
              poDate: iso(od), orderDate: dmy(od), createdDate: dmy(od), createdAt: od.toISOString(), status: 'Booked',
              employeeId: owner.employeeId, employeeName: owner.fullName, contributors: contributors,
              contributorIds: contributors.map(function (c) { return c.employeeId; }), isMultiContributor: split,
              splits: contributors.map(function (c) { return { employeeId: c.employeeId, employeeName: c.employeeName, percent: c.contributionPct, role: c.role }; }),
              referredBy: leadRec.referredBy, currency: leadRec.currency, companyId: leadRec.companyId, remarks: 'Demo order'
            };
            ord.industry = industryOf(cust);
            if (vertical === 'Service and Parts') ord.serviceLine = li === 1 ? 'Parts' : (li === 2 ? 'Service' : (r() < 0.55 ? 'Parts' : 'Service'));
            out.orders.push(ord);

            // Invoice + payment for most orders
            if (li <= 3 || r() < 0.85) {
              invSeq++;
              var idt = addDays(od, li <= 3 ? rand(1, 3) : rand(10, 40)); if (idt > today) idt = today;
              var due = addDays(idt, 30);
              var gt = ord.totalInvoiceValue;
              var paidRoll = r();
              var paid = due < addDays(today, -90) ? (paidRoll < 0.95 ? gt : Math.round(gt / 2)) : (due < addDays(today, -15) ? (paidRoll < 0.7 ? gt : (paidRoll < 0.85 ? Math.round(gt / 2) : 0)) : (paidRoll < 0.3 ? gt : 0));
              out.invoices.push({
                id: P + 'inv_' + invSeq, invoiceNumber: 'INV-DEMO-' + invSeq, orderId: ord.id, quotationId: ord.quotationId,
                customerName: cust, invoiceDate: dmy(idt), dueDate: iso(due), createdAt: idt.toISOString(), financialYear: fyOf(idt),
                subTotal: unit, totalTax: ord.gstAmount, grandTotal: gt, amountPaid: paid, balanceDue: gt - paid,
                status: paid >= gt ? 'Fully Paid' : (paid > 0 ? 'Partially Paid' : (due < today ? 'Overdue' : 'Sent')), employeeId: owner.employeeId,
                vertical: vertical, companyId: ord.companyId, currency: ord.currency
              });
              if (paid > 0) {
                var pd = addDays(idt, rand(10, 45)); if (pd > today) pd = today;
                out.payments.push({ id: P + 'pay_' + invSeq, employeeId: owner.employeeId, customerName: cust, invoiceNumber: 'INV-DEMO-' + invSeq, invoiceId: P + 'inv_' + invSeq, amount: paid, paymentDate: dmy(pd), mode: 'Bank Transfer', remarks: 'Demo payment', companyId: ord.companyId });
              }
            }
          }
        }
      }

      // ---- AMC: a quote, order, invoice and contract most months ----
      {
        amcSeq++;
        var owner2 = earners[amcSeq % earners.length];
        var ad = new Date(mStart.getFullYear(), mStart.getMonth(), Math.min(maxDay, rand(1, 8)));
        var custA = pick(CUSTOMERS);
        var amt = Math.round(rand(80, 450) * 1000 * growth);
        var compA = mi % 3 === 0 ? 'company_aditya' : compFor(owner2, amcSeq);
        var aq = { id: P + 'amcq_' + amcSeq, quoteNumber: 'AMC-QUO-DEMO-' + amcSeq, customerName: custA, contractType: pick(['Comprehensive', 'Non-Comprehensive']), equipmentDetails: 'Weighbridge 60T', quoteDate: iso(ad), createdDate: dmy(ad), amount: amt, gstAmount: Math.round(amt * 0.18), totalAmount: Math.round(amt * 1.18), status: 'Converted to Order', approvalLevel: 'MD Approved', preparedBy: owner2.fullName, employeeId: owner2.employeeId, companyId: compA };
        out.amcQuotations.push(aq);
        var sd = addDays(ad, rand(1, 4)); if (sd > today) sd = today;
        var ed = addDays(sd, 364);
        out.amcOrders.push({ id: P + 'amco_' + amcSeq, orderNumber: 'AMC-ORD-DEMO-' + amcSeq, quoteId: aq.id, customerName: custA, contractType: aq.contractType, startDate: iso(sd), endDate: iso(ed), amount: amt, gstAmount: aq.gstAmount, totalAmount: aq.totalAmount, status: 'Active', bookedBy: owner2.fullName, employeeId: owner2.employeeId, companyId: compA, createdDate: dmy(sd) });
        var invD = addDays(sd, 5); if (invD > today) invD = today;
        var paidA = invD < addDays(today, -30);
        out.amcInvoices.push({ id: P + 'amci_' + amcSeq, invoiceNumber: 'INV/AMC/DEMO/' + amcSeq, customerName: custA, companyId: compA, orderId: P + 'amco_' + amcSeq, invoiceDate: iso(invD), dueDate: iso(addDays(invD, 30)), amount: amt, gstAmount: aq.gstAmount, grandTotal: aq.totalAmount, status: paidA ? 'Paid' : 'Approved', paymentDate: paidA ? iso(addDays(invD, 20)) : '' });
        out.amcContracts.push({
          id: P + 'amcc_' + amcSeq, contractNumber: 'AMC-DEMO-' + amcSeq, customerName: custA, siteLocation: pick(CLUSTERS),
          equipmentModel: 'Weighbridge 60T', serialNumber: 'EQ-D' + amcSeq, contractType: aq.contractType, startDate: iso(sd), endDate: iso(ed),
          annualValue: amt, pmFrequency: 'Quarterly', status: ed < today ? 'Expired' : 'Active', companyId: compA,
          pmVisits: { Q1: { status: 'Completed', date: iso(addDays(sd, 80)), engineer: service[0].fullName } }, createdAt: sd.toISOString(), updatedAt: sd.toISOString()
        });
      }

      // ---- Late-month walk-in Parts / Service orders and an AMC top-up,
      // so the Roadmap's WEEKLY view (last week of a month) has them too ----
      ['Parts', 'Service'].forEach(function (line, k) {
        orderSeq++;
        var who = earners[(orderSeq + k) % earners.length];
        var c2 = pick(CUSTOMERS);
        var v2 = Math.round(rand(40, 160) * 1000 * Math.min(growth, 1.35));
        out.orders.push({ id: P + 'order_' + orderSeq, orderNumber: 'ORD-DEMO-' + orderSeq, poNumber: 'PO-DEMO-' + orderSeq, customerName: c2, vertical: 'Service and Parts', subVertical: 'Service and Parts', serviceLine: line, orderValue: v2, gstPct: 18, gstAmount: Math.round(v2 * 0.18), totalInvoiceValue: Math.round(v2 * 1.18), poDate: iso(late), orderDate: dmy(late), createdDate: dmy(late), createdAt: late.toISOString(), status: 'Booked', employeeId: who.employeeId, employeeName: who.fullName, contributors: [{ employeeId: who.employeeId, employeeName: who.fullName, contributionPct: 100, role: 'Closing' }], contributorIds: [who.employeeId], splits: [{ employeeId: who.employeeId, employeeName: who.fullName, percent: 100, role: 'Closing' }], industry: industryOf(c2), currency: 'INR', companyId: (k === 0 ? mi % 2 === 1 : mi % 3 === 0) ? 'company_aditya' : compFor(who, orderSeq), remarks: 'Demo walk-in ' + line.toLowerCase() + ' order' });
      });
      var whoA = earners[mi % earners.length];
      var amtL = Math.round(rand(40, 120) * 1000);
      out.amcOrders.push({ id: P + 'amco_late_' + mi, orderNumber: 'AMC-ORD-DEMO-L' + mi, customerName: pick(CUSTOMERS), contractType: 'Non-Comprehensive', startDate: iso(late), endDate: iso(addDays(late, 364)), amount: amtL, gstAmount: Math.round(amtL * 0.18), totalAmount: Math.round(amtL * 1.18), status: 'Active', bookedBy: whoA.fullName, employeeId: whoA.employeeId, companyId: compFor(whoA, mi), createdDate: dmy(late) });

      // ---- Service tickets (one always in the month's last week) ----
      var nT = rand(3, 6);
      for (var ti = 0; ti < nT; ti++) {
        ticketSeq++;
        var td = ti === 0 ? late : dayIn();
        var eng = service[ticketSeq % service.length];
        var age = Math.round((today - td) / 86400000);
        var resolved = age > 45 ? true : (ti === 0 && age > 4) ? true : (age > 12 ? r() < 0.85 : r() < 0.4);
        var rd = addDays(td, ti === 0 ? rand(1, 3) : rand(1, 9)); if (rd > today) { rd = today; }
        out.serviceTickets.push({
          id: P + 'tkt_' + ticketSeq, ticketNumber: 'TKT-DEMO-' + ticketSeq, customerName: pick(CUSTOMERS), equipmentModel: 'Weighbridge 60T', equipmentSerial: 'EQ-T' + ticketSeq,
          vertical: 'Service/Parts', complaintCategory: pick(['Load Cell Drift', 'Display Fault', 'Calibration', 'Cable Damage']), complaintDescription: 'Demo complaint',
          severity: pick(['High', 'Medium', 'Low']), status: resolved ? pick(['Resolved', 'Closed']) : pick(['Open', 'In Progress']),
          assignedTo: eng.employeeId, assignedToName: eng.fullName, employeeId: eng.employeeId, createdDate: dmy(td), createdAt: td.toISOString(), targetSlaDate: dmy(addDays(td, 3)),
          resolvedDate: resolved ? iso(rd) : '', resolutionNotes: resolved ? 'Recalibrated and tested' : '', csatRating: resolved ? rand(3, 5) : null,
          isRepetitiveDefect: r() < 0.15, warrantyStatus: pick(['AMC Contract', 'Under Warranty', 'Out of Warranty']), companyId: compFor(eng, ticketSeq)
        });
      }

      // ---- Service leads (spares / paid service enquiries) ----
      if (mi % 2 === 0) {
        var sl = out.serviceLeads.length + 1;
        out.serviceLeads.push({ id: P + 'srvlead_' + sl, leadNumber: 'SRV-DEMO-' + sl, customerName: pick(CUSTOMERS), serviceType: sl % 2 ? 'Spare Parts Lead' : 'Paid Service Lead', estimatedValue: rand(30, 200) * 1000, status: pick(['Open', 'Quoted', 'Won', 'Lost']), createdDate: dmy(dayIn()), assignedTo: service[0].employeeId, companyId: 'company_measuredi', updatedAt: mStart.toISOString() });
      }

      // ---- Monthly plans ----
      var ym = mStart.getFullYear() + '-' + pad(mStart.getMonth() + 1);
      earnersFlat.forEach(function (e) {
        out.monthlyPlans.push({ id: P + 'plan_' + e.employeeId + '_' + ym, employeeId: e.employeeId, month: ym, financialYear: fyOf(mStart), planVisits: rand(8, 15), planEnquiries: rand(1, 2), planQuotations: rand(1, 2), planOrders: 1, originalPlanValue: rand(3, 8) * 100000, carriedFromPrevMonth: 0, planValue: rand(3, 8) * 100000, actualVisits: rand(5, 15), updatedAt: mStart.toISOString() });
      });

      // ---- Training: one session a month ----
      var trD = dayIn();
      var attendees = people.filter(function () { return r() < 0.7; }).map(function (e) { return e.employeeId; });
      if (attendees.length === 0) attendees = [people[0].employeeId];
      out.trainingLog.push({ id: P + 'train_' + ym, topic: pick(['Product knowledge: load cells', 'Negotiation skills', 'Safety at site', 'CRM discipline', 'Calibration practice']), date: iso(trD), durationHours: rand(1, 3), category: pick(['Product', 'Sales Skills', 'Safety', 'Process']), facilitatorEmployeeId: boss.employeeId, facilitatorName: boss.fullName, attendeeEmployeeIds: attendees, eligibleCount: people.length, notes: 'Demo session', createdAt: trD.toISOString(), updatedAt: trD.toISOString() });

      // ---- Reviews (monthly, for sales people) ----
      if (!isCurrent) {
        sales.slice(0, 3).forEach(function (e) {
          out.reviews.push({ id: P + 'rev_' + e.employeeId + '_' + ym, employeeId: e.employeeId, employeeName: e.fullName, reviewerId: boss.employeeId, reviewerName: boss.fullName, periodType: 'Monthly', periodLabel: mStart.toLocaleString('en-GB', { month: 'long', year: 'numeric' }), periodStartDate: dmy(mStart), periodEndDate: dmy(new Date(mStart.getFullYear(), mStart.getMonth() + 1, 0)), kpiAchievementSnapshot: rand(70, 105), dwmComplianceSnapshot: rand(75, 98), attendanceSnapshot: rand(85, 100), rating: pick(['Meets Expectations', 'Exceeds Expectations', 'Needs Improvement']), managerComments: 'Demo review', reviewDate: dmy(new Date(mStart.getFullYear(), mStart.getMonth() + 1, 0)), createdAt: mStart.toISOString() });
        });
      }
    });

    // ---- Attendance + DWM: last 45 days, plus the last month of each
    // finished FY (the dashboard's snapshot for a past FY is its 31 March),
    // every working day, up to 12 people ----
    var attPeople = people.slice();
    var dev = (store.getCollection('employees') || []).find(function (e) { return e.employeeId === 'E-DEV' && e.isActive !== false; });
    if (dev) attPeople.push(dev);
    var todayMid = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    var attDays = [];
    for (var back = 24; back >= 0; back--) attDays.push(addDays(todayMid, -back));
    for (var fyEnd = new Date(2025, 2, 31); fyEnd < addDays(todayMid, -25); fyEnd = new Date(fyEnd.getFullYear() + 1, 2, 31)) {
      for (var b2 = 12; b2 >= 0; b2--) attDays.push(addDays(fyEnd, -b2));
    }
    attDays.forEach(function (d) {
      var back = Math.round((todayMid - d) / 86400000);
      if (!isWeekday(d)) return;
      attPeople.forEach(function (e, ei) {
        if (r() < 0.07) return; // absent
        var inH = 9, inM = rand(0, 40);
        var punchIn = new Date(d.getFullYear(), d.getMonth(), d.getDate(), inH, inM);
        var isToday = back === 0;
        var hours = Math.round((7.5 + r() * 2) * 10) / 10;
        var planned = rand(1, 2), done = Math.max(0, planned - (r() < 0.3 ? 1 : 0));
        out.attendance.push({ id: P + 'att_' + e.employeeId + '_' + iso(d), employeeId: e.employeeId, employeeName: e.fullName, date: dmy(d), punchInTime: punchIn.toISOString(), punchOutTime: isToday ? '' : new Date(punchIn.getTime() + hours * 3600000).toISOString(), workedHours: isToday ? 0 : hours, dwmPlanCount: planned, dwmAccomplishedCount: isToday ? 0 : done, status: isToday ? 'Punched In' : 'Completed', location: 'Chennai',
          // Manager-ratified daily score (Productivity Dashboard); the last
          // few days are left "Pending" so the ratification queue has items.
          systemScore: isToday ? null : rand(60, 98), finalScore: (isToday || back <= 3) ? null : rand(60, 98),
          scoreRatificationStatus: isToday ? '' : (back <= 3 ? 'Pending' : 'Ratified') });
        for (var a = 0; a < planned; a++) {
          var st = isToday ? (a === 0 ? 'Done' : 'Pending') : (a < done ? 'Done' : (r() < 0.5 ? 'Partial' : 'Pending'));
          out.dwmActivities.push({ id: P + 'dwm_' + e.employeeId + '_' + iso(d) + '_' + a, employeeId: e.employeeId, employeeName: e.fullName, date: dmy(d), activityDescription: pick(['Customer visit', 'Quotation preparation', 'Follow-up calls', 'Site calibration', 'Service ticket closure', 'Internal review']), linkedKra: 'Key Operational KRA', planStatus: 'Planned', accomplishmentStatus: st, accomplishmentRemarks: st === 'Done' ? 'Completed' : '', plannedAt: punchIn.toISOString(), accomplishedAt: st === 'Done' ? new Date(punchIn.getTime() + 6 * 3600000).toISOString() : '' });
        }
      });
    });

    // ---- Commitments: mix of completed, pending and overdue ----
    people.slice(0, 8).forEach(function (e, i) {
      for (var c = 0; c < 5; c++) {
        var promised = addDays(today, -50 + c * 14 - (i % 7));
        var status = promised <= today ? (r() < 0.65 ? 'Completed' : 'Pending') : (r() < 0.5 ? 'In Progress' : 'Pending');
        out.commitments.push({ id: P + 'commit_' + e.employeeId + '_' + c, commitment: pick(['Close pending quotation', 'Submit visit report', 'Collect overdue payment', 'Finish calibration schedule']), employeeId: e.employeeId, employeeName: e.fullName, givenByEmployeeId: boss.employeeId, givenByName: boss.fullName, vertical: e.vertical || 'Sales', meetingName: 'Weekly review', datePromised: iso(promised), status: status, dateDone: status === 'Completed' ? iso(addDays(promised, rand(-2, 0))) : '', remarks: '', updatedAt: promised.toISOString() });
      }
    });

    // ---- Customer equipment: expired warranties with no AMC (AMC
    // conversion opportunities) and units with repeated claims ----
    for (var q = 1; q <= 5; q++) {
      var exp = addDays(today, q <= 3 ? -rand(20, 200) : rand(60, 300));
      var claims = [];
      for (var cl = 0; cl < (q % 2 ? 3 : 1); cl++) claims.push({ date: iso(addDays(today, -30 * (cl + 1))), issue: 'Load cell drift', status: 'Closed' });
      out.clientEquipmentMaster.push({ id: P + 'equip_' + q, customerName: 'Demo Plant ' + q + ' Pvt Ltd', modelName: 'Weighbridge 60T', equipmentModel: 'Weighbridge 60T', serialNumber: 'EQ-DM' + q, location: pick(CLUSTERS), vertical: 'Projects', installDate: iso(addDays(exp, -730)), expiryDate: iso(exp), warrantyStatus: q <= 3 ? 'Expired' : 'Under Warranty', claims: claims, isActive: true });
    }

    // ---- One "anchor" order per person per FY worth 6-10% of their
    // target, so nobody's Revenue vs Target row reads 0% ----
    months.filter(function (mm) { return mm.getMonth() === 5 || (mm.getFullYear() === today.getFullYear() && mm.getMonth() === today.getMonth() && today.getMonth() >= 3 && today.getMonth() < 5); }).forEach(function (mm) {
      earnersFlat.forEach(function (e, ei) {
        var tgt = Number(e.primaryAopTarget) || 5000000;
        var av = Math.max(200000, Math.round(tgt * (0.06 + r() * 0.04)));
        var adt = new Date(mm.getFullYear(), mm.getMonth(), Math.min(rand(1, 28), mm.getMonth() === today.getMonth() && mm.getFullYear() === today.getFullYear() ? today.getDate() : 28));
        var isSvc = /service/i.test(e.vertical || '');
        var vv = isSvc ? 'Service and Parts' : ['Projects', 'Onboard', 'Crane'][ei % 3];
        var ac = pick(CUSTOMERS);
        orderSeq++;
        var ao = { id: P + 'order_anchor_' + e.employeeId + '_' + fyOf(mm), orderNumber: 'ORD-DEMO-A' + orderSeq, poNumber: 'PO-DEMO-A' + orderSeq, customerName: ac, vertical: vv, subVertical: vv, orderValue: av, gstPct: 18, gstAmount: Math.round(av * 0.18), totalInvoiceValue: Math.round(av * 1.18), poDate: iso(adt), orderDate: dmy(adt), createdDate: dmy(adt), createdAt: adt.toISOString(), status: 'Booked', employeeId: e.employeeId, employeeName: e.fullName, contributors: [{ employeeId: e.employeeId, employeeName: e.fullName, contributionPct: 100, role: 'Closing' }], contributorIds: [e.employeeId], splits: [{ employeeId: e.employeeId, employeeName: e.fullName, percent: 100, role: 'Closing' }], industry: industryOf(ac), currency: 'INR', companyId: compFor(e, ei), remarks: 'Demo order' };
        if (isSvc) ao.serviceLine = ei % 2 ? 'Service' : 'Parts';
        out.orders.push(ao);
      });
    });

    // ---- One new hire per quarter, with their first order 30-70 days
    // later (Roadmap "New-Hire Ramp Time"). Marked inactive so they stay
    // out of the day-to-day team lists. ----
    for (var hq = new Date(2024, 3, 15), h = 1; hq <= today; hq = new Date(hq.getFullYear(), hq.getMonth() + 3, 15), h++) {
      var hid = 'E-DH' + pad(h);
      out.employees.push({ id: P + 'hire_' + h, employeeId: hid, fullName: 'New Hire ' + h + ' (demo)', designation: 'Sales Trainee', vertical: 'Marketing', location: 'Chennai', reportsTo: boss.employeeId, reportsToName: boss.fullName, email: 'demo.hire' + h + '@example.com', dateOfJoining: iso(hq), role: 'staff', isActive: false, companyId: 'company_measuredi', remarks: 'Demo data - new hire' });
      var fo = addDays(hq, rand(20, 45));
      if (fo > today) continue;
      orderSeq++;
      var hv = rand(60, 200) * 1000;
      out.orders.push({ id: P + 'order_' + orderSeq, orderNumber: 'ORD-DEMO-' + orderSeq, customerName: pick(CUSTOMERS), vertical: 'Service and Parts', serviceLine: 'Parts', orderValue: hv, gstPct: 18, gstAmount: Math.round(hv * 0.18), totalInvoiceValue: Math.round(hv * 1.18), poDate: iso(fo), orderDate: dmy(fo), createdDate: dmy(fo), status: 'Booked', employeeId: hid, employeeName: 'New Hire ' + h + ' (demo)', splits: [{ employeeId: hid, percent: 100, role: 'Closing' }], currency: 'INR', companyId: 'company_measuredi', remarks: 'Demo - first order of a new hire' });
    }

    // ---- AMC renewals: most contracts that have ended, or end within the
    // next 90 days, get a renewal order starting the day after ----
    out.amcContracts.forEach(function (c, i) {
      var end = new Date(c.endDate);
      if (end > addDays(today, 90) || i % 3 === 2) return;
      var rs = addDays(end, 1);
      out.amcOrders.push({ id: P + 'amco_renew_' + i, orderNumber: 'AMC-ORD-DEMO-R' + i, customerName: c.customerName, contractType: c.contractType, startDate: iso(rs), endDate: iso(addDays(rs, 364)), amount: Math.round(c.annualValue * 1.05), gstAmount: Math.round(c.annualValue * 1.05 * 0.18), totalAmount: Math.round(c.annualValue * 1.05 * 1.18), status: 'Active', bookedBy: boss.fullName, employeeId: boss.employeeId, companyId: c.companyId, createdDate: dmy(addDays(end, -20)), isRenewal: true });
    });

    // ---- Two spare parts running low (Parts Sales reorder alerts) ----
    out.sparePartsMaster.push({ id: P + 'part_1', partNumber: 'SP-DEMO-LC30', partName: '30-Ton Load Cell (demo)', vertical: 'Service and Parts', category: 'Load Cells', compatibleModel: 'Weighbridge 60T', hsnCode: '90318000', costPrice: 18000, unitPrice: 32000, gstPercent: 18, stockQty: 2, minReorderLevel: 5, isActive: true });
    out.sparePartsMaster.push({ id: P + 'part_2', partNumber: 'SP-DEMO-JB4', partName: '4-Way Junction Box (demo)', vertical: 'Service and Parts', category: 'Junction Boxes', compatibleModel: 'Weighbridge 60T', hsnCode: '85369090', costPrice: 2500, unitPrice: 5200, gstPercent: 18, stockQty: 3, minReorderLevel: 6, isActive: true });

    // ---- Last active (for "team actively using the app") ----
    people.forEach(function (e, i) {
      out.userActivity.push({ id: e.employeeId, employeeId: e.employeeId, lastActiveAt: addDays(today, -(i % 5)).toISOString() });
    });

    // ---- KRA targets + AOP targets for every FY covered ----
    var fys = [];
    months.forEach(function (mm) { var f = fyOf(mm); if (fys.indexOf(f) === -1) fys.push(f); });
    fys.forEach(function (fy) {
      sales.forEach(function (e) {
        out.kraTargets.push({ id: P + 'kra_ord_' + e.employeeId + '_' + fy, employeeId: e.employeeId, financialYear: fy, kraName: 'over all orders', kpiType: 'Amount', annualTarget: 30000000, targetValue: 30000000, weight: 50, aopLine: 'Sales' });
        out.kraTargets.push({ id: P + 'kra_lead_' + e.employeeId + '_' + fy, employeeId: e.employeeId, financialYear: fy, kraName: 'new leads', kpiType: 'Number', annualTarget: 60, targetValue: 60, weight: 30, aopLine: 'Sales' });
      });
      var existingBench = store.getAopBenchmarkRecord ? store.getAopBenchmarkRecord(fy) : null;
      if (!existingBench || existingBench.id.indexOf(P) === 0) {
        var total = fy === '2024-25' ? 80000000 : (fy === '2025-26' ? 100000000 : 120000000);
        out.aopTargets.push({
          id: P + 'aop_' + fy, financialYear: fy, lineItem: 'Company Total (benchmark)', companyTarget: total,
          verticalTargets: { 'Sales': total * 0.3, 'Service/Parts': total * 0.4, 'Projects': total * 0.3 },
          companySplit: {
            company_measuredi: { total: total * 0.75, verticals: { 'Sales': total * 0.22, 'Service/Parts': total * 0.3, 'Projects': total * 0.23 } },
            company_aditya: { total: total * 0.25, verticals: { 'Sales': total * 0.08, 'Service/Parts': total * 0.1, 'Projects': total * 0.07 } }
          },
          updatedAt: new Date().toISOString()
        });
      }
    });

    // Existing (older) demo orders in the Service and Parts vertical get a
    // Parts/Service mark, so the dashboard's "not yet marked" note isn't
    // the only thing shown for them.
    out._markServiceLine = (store.getCollection('orders') || []).filter(function (o) {
      return o && o.id && o.id.indexOf(P) !== 0 && !o.serviceLine && store.getServiceLine && store.getServiceLine(o) === 'Unmarked';
    }).map(function (o, i) { return { id: o.id, serviceLine: i % 2 ? 'Service' : 'Parts' }; });

    return out;
  }

  function countAll(data) {
    var n = 0;
    Object.keys(data).forEach(function (k) { if (k[0] !== '_') n += data[k].length; });
    return n + (data._markServiceLine || []).length;
  }

  // Writes the records: Firestore in batches of 400 (when connected), and
  // the browser's own copy either way so the pages show them at once.
  function write(store, data, onProgress) {
    var cols = Object.keys(data).filter(function (k) { return k[0] !== '_'; });
    cols.forEach(function (col) {
      var list = (store.getCollection(col) || []).slice();
      data[col].forEach(function (rec) {
        var i = list.findIndex(function (x) { return x.id === rec.id; });
        if (i >= 0) list[i] = rec; else list.push(rec);
      });
      store.saveCollection(col, list);
    });
    (data._markServiceLine || []).forEach(function (m) {
      var list = store.getCollection('orders') || [];
      var o = list.find(function (x) { return x.id === m.id; });
      if (o) { o.serviceLine = m.serviceLine; }
      store.saveCollection('orders', list);
    });
    if (!store.isFirebaseAvailable()) return Promise.resolve({ written: countAll(data), firestore: false });

    // userActivity is NOT sent to Firestore: its rule lets each person write
    // only their OWN last-active entry (not even a Super Admin may write
    // someone else's), and its ids are real employee ids, not demofill_.
    // One refused write fails its whole batch ("Missing or insufficient
    // permissions"), so it stays a local-only copy.
    var LOCAL_ONLY = { userActivity: true };
    var ops = [];
    cols.forEach(function (col) { if (LOCAL_ONLY[col]) return; data[col].forEach(function (rec) { ops.push({ col: col, id: rec.id, data: store.sanitizeRecord(rec) }); }); });
    (data._markServiceLine || []).forEach(function (m) { ops.push({ col: 'orders', id: m.id, data: { serviceLine: m.serviceLine } }); });
    var done = 0;
    var chunks = [];
    for (var i = 0; i < ops.length; i += 400) chunks.push(ops.slice(i, i + 400));
    return chunks.reduce(function (p, chunk) {
      return p.then(function () {
        var batch = window.db.batch();
        chunk.forEach(function (op) { batch.set(window.db.collection(op.col).doc(op.id), op.data, { merge: true }); });
        return batch.commit().then(function () { done += chunk.length; if (onProgress) onProgress(done, ops.length); });
      });
    }, Promise.resolve()).then(function () { return { written: ops.length, firestore: true }; });
  }

  // Deletes every demofill_ record (and the extra demo employees).
  function remove(store, onProgress) {
    var cols = ['employees', 'sparePartsMaster', 'productsMaster', 'componentsMaster', 'productBomLines', 'clientEquipmentMaster', 'orders', 'amcQuotations', 'amcOrders', 'amcInvoices', 'amcContracts', 'leads', 'quotations', 'serviceTickets', 'invoices', 'payments', 'attendance', 'dwmActivities', 'commitments', 'monthlyPlans', 'trainingLog', 'kraTargets', 'aopTargets', 'reviews', 'serviceLeads'];
    var ops = [];
    cols.forEach(function (col) {
      var list = store.getCollection(col) || [];
      var keep = list.filter(function (x) { return !(x && x.id && String(x.id).indexOf(P) === 0); });
      list.forEach(function (x) { if (x && x.id && String(x.id).indexOf(P) === 0) ops.push({ col: col, id: x.id }); });
      store.saveCollection(col, keep);
    });
    if (!store.isFirebaseAvailable()) return Promise.resolve({ removed: ops.length });
    var done = 0, chunks = [];
    for (var i = 0; i < ops.length; i += 400) chunks.push(ops.slice(i, i + 400));
    return chunks.reduce(function (p, chunk) {
      return p.then(function () {
        var batch = window.db.batch();
        chunk.forEach(function (op) { batch.delete(window.db.collection(op.col).doc(op.id)); });
        return batch.commit().then(function () { done += chunk.length; if (onProgress) onProgress(done, ops.length); });
      });
    }, Promise.resolve()).then(function () { return { removed: ops.length }; });
  }

  window.DemoDataFill = { PREFIX: P, build: build, write: write, remove: remove, countAll: countAll };
})();
