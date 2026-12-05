// js/roadmap-dashboard.js - ₹100 Cr Roadmap: 14-Point Review Dashboard
//
// One consolidated view of all 14 Focus Points from the ₹100 Cr roadmap,
// each showing its real Weekly/Monthly/Quarterly/Half-Yearly metric(s) as
// defined in the roadmap doc's own Summary Table - computed fresh from
// actual Firestore data every time, never a second hand-typed number.
// Wherever a point already has its own report/calculation elsewhere in the
// app (Top Accounts, New-Hire Ramp, Margin, Deal-Chain, Growth Pace,
// Training Log), the exact same calculation is reused here rather than a
// second, possibly-diverging version of it.
//
// A handful of the roadmap doc's own Half-Yearly/Quarterly items are
// genuinely qualitative review checkpoints, not computed numbers
// (Accreditation Progress, Pilot Go/No-Go, Event Calendar, OEM Tier
// Review, Pricing Review, Geography Review, WC Model Refresh, Authority
// Matrix Review) - rather than invent a figure for these, they render as a
// manual "Reviewed" toggle (roadmapReviewChecklist collection), consistent
// with this app's standing rule against fabricated numbers.

document.addEventListener('DOMContentLoaded', function() {
  if (checkAuth(['super_admin', 'admin'])) {
    populateRoadmapFilters();
    renderRoadmapDashboard();
  }
});

// ============ Filters ============

function _rmCurrentYearMonth() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function _rmYearMonthLabel(yearMonth) {
  var m = /^(\d{4})-(\d{2})$/.exec(yearMonth || '');
  if (!m) return yearMonth;
  var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return names[parseInt(m[2], 10) - 1] + ' ' + m[1];
}

function populateRoadmapFilters() {
  // Month - last 12 months, same picker convention as the Productivity
  // Dashboard (this one first, most recent to oldest).
  var monthSelect = document.getElementById('roadmap-month-select');
  if (monthSelect) {
    var now = new Date();
    var options = [];
    for (var i = 0; i < 12; i++) {
      var d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      var ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      options.push('<option value="' + ym + '">' + _rmYearMonthLabel(ym) + '</option>');
    }
    monthSelect.innerHTML = options.join('');
    monthSelect.value = _rmCurrentYearMonth();
  }

  // Employee - All, plus every active employee (Business Head excluded,
  // same convention as the Productivity Dashboard leaderboard).
  var empSelect = document.getElementById('roadmap-employee-select');
  if (empSelect) {
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) {
      return e.isActive !== false && e.employeeId !== 'E-001';
    });
    empSelect.innerHTML = '<option value="">All Employees</option>' + employees.map(function(e) {
      return '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.fullName) + '</option>';
    }).join('');
  }

  // Vertical - the app's own existing Vertical taxonomy (Marketing,
  // Projects & production, Onboard, etc. - same field already on
  // Employees/Leads/Orders), not a separate invented list.
  var vertSelect = document.getElementById('roadmap-vertical-select');
  if (vertSelect) {
    var leads = window.RevOpsStore.getCollection('leads') || [];
    var orders = window.RevOpsStore.getCollection('orders') || [];
    var verticals = {};
    leads.concat(orders).forEach(function(r) { if (r.vertical) verticals[r.vertical] = true; });
    var vList = Object.keys(verticals).sort();
    vertSelect.innerHTML = '<option value="">All Verticals</option>' + vList.map(function(v) {
      return '<option value="' + escapeHtml(v) + '">' + escapeHtml(v) + '</option>';
    }).join('');
  }
}

function _rmGetFilters() {
  var monthSelect = document.getElementById('roadmap-month-select');
  var empSelect = document.getElementById('roadmap-employee-select');
  var vertSelect = document.getElementById('roadmap-vertical-select');
  return {
    yearMonth: (monthSelect && monthSelect.value) || _rmCurrentYearMonth(),
    employeeId: (empSelect && empSelect.value) || '',
    vertical: (vertSelect && vertSelect.value) || ''
  };
}

// A record "belongs" to the employee filter if it's their own record, OR
// (for an Order) they hold a contribution split on it - same join logic
// store.js's own getMonthlyPlanActuals/getOrderContributions use
// elsewhere, so "by employee" means the same thing here as everywhere
// else in the app.
function _rmMatchesEmployee(record, filters) {
  if (!filters.employeeId) return true;
  if (record.employeeId === filters.employeeId) return true;
  if (Array.isArray(record.splits)) {
    return record.splits.some(function(s) { return s.employeeId === filters.employeeId; });
  }
  return false;
}

function _rmMatchesVertical(record, filters) {
  if (!filters.vertical) return true;
  return (record.vertical || '') === filters.vertical;
}

function _rmInSelectedMonth(dateStr, filters) {
  return window.RevOpsStore._dateInYearMonth(dateStr, filters.yearMonth);
}

function _rmQuarterStartForMonth(yearMonth) {
  var m = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  var year = parseInt(m[1], 10), month = parseInt(m[2], 10);
  var qStartMonth = Math.floor((month - 1) / 3) * 3; // 0-indexed
  return new Date(year, qStartMonth, 1);
}

// ============ Qualitative review checkpoints (no invented numbers) ============
// A fixed, small set of items the roadmap doc itself defines as a review
// checkpoint rather than a computed metric. Stored as one doc per item in
// roadmapReviewChecklist, id = the key below.
var ROADMAP_QUALITATIVE_ITEMS = {
  accreditationProgress: 'Accreditation Progress (Focus Point 2, Half-Yearly)',
  pilotGoNoGo: 'Pilot Go/No-Go decision (Focus Point 4, Quarterly)',
  eventCalendar: 'Event Calendar reviewed (Focus Point 6, Quarterly)',
  geographyReview: 'Geography Review (Focus Point 8, Half-Yearly)',
  oemTierReview: 'OEM Tier Review (Focus Point 9, Half-Yearly)',
  pricingReview: 'Pricing Review (Focus Point 10, Half-Yearly)',
  wcModelRefresh: 'Working Capital Model Refresh (Focus Point 11, Half-Yearly)',
  authorityMatrixReview: 'Authority Matrix Review (Focus Point 12, Half-Yearly)',
  onboardingAudit: 'New-Employee Onboarding Audit (Focus Point 13, Quarterly)',
  trainingImpactReview: 'Training Impact vs Productivity Review (Focus Point 14, Half-Yearly)'
};

function _rmQualitativeHtml(key) {
  var all = window.RevOpsStore.getCollection('roadmapReviewChecklist') || [];
  var rec = all.find(function(r) { return r.id === key; });
  var reviewed = rec && rec.reviewed;
  var label = ROADMAP_QUALITATIVE_ITEMS[key];
  return '<div class="flex items-center justify-between gap-2 py-1.5">' +
    '<div class="text-xs text-slate-600">' + escapeHtml(label) + '</div>' +
    '<button onclick="toggleRoadmapReviewed(\'' + key + '\')" class="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold ' +
    (reviewed ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500') + '">' +
    (reviewed ? ('Reviewed ' + (rec.lastReviewedDate || '')) : 'Not yet - mark reviewed') +
    '</button></div>';
}

function toggleRoadmapReviewed(key) {
  var all = window.RevOpsStore.getCollection('roadmapReviewChecklist') || [];
  var rec = all.find(function(r) { return r.id === key; });
  var nowReviewed = !(rec && rec.reviewed);
  window.RevOpsStore.saveRecord('roadmapReviewChecklist', {
    id: key,
    reviewed: nowReviewed,
    lastReviewedDate: nowReviewed ? getFormattedToday() : (rec ? rec.lastReviewedDate : ''),
    reviewedBy: nowReviewed ? (localStorage.getItem('userName') || '') : (rec ? rec.reviewedBy : '')
  });
  renderRoadmapDashboard();
}

// ============ Data-completeness indicators ============
// "Of the Leads created in the selected month, how many actually have
// this new field filled in" - the direct, honest answer to "are
// employees entering the data this roadmap point needs."
function _rmCompletenessHtml(label, filled, total) {
  if (total === 0) return '<div class="text-[11px] text-slate-400 mt-1">No Leads this month to check.</div>';
  var pct = Math.round((filled / total) * 100);
  var barClass = pct >= 80 ? 'bg-emerald-500' : (pct >= 50 ? 'bg-amber-500' : 'bg-rose-500');
  return '<div class="mt-1.5">' +
    '<div class="flex items-center justify-between text-[10px] text-slate-400 mb-0.5">' +
    '<span>' + escapeHtml(label) + ' entered</span><span>' + filled + ' / ' + total + ' (' + pct + '%)</span></div>' +
    '<div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ' + barClass + '" style="width:' + pct + '%"></div></div>' +
    '</div>';
}

// ============ Point 1: Nail down baseline & gap ============
function _rmPoint1(filters) {
  var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) {
    return e.isActive !== false && e.employeeId !== 'E-001' && _rmMatchesEmployee(e, filters);
  });
  var totalPlan = 0, totalActual = 0;
  employees.forEach(function(emp) {
    var plan = window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, filters.yearMonth);
    var actual = window.RevOpsStore.getMonthlyPlanActuals(emp.employeeId, filters.yearMonth);
    totalPlan += Number(plan.planValue) || 0;
    totalActual += actual.value || 0;
  });
  var runRatePct = totalPlan > 0 ? Math.round((totalActual / totalPlan) * 100) : 0;

  var invoices = window.RevOpsStore.getCollection('invoices') || [];
  var orders = window.RevOpsStore.getCollection('orders') || [];
  var cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 365);
  var equipRev = 0, serviceRev = 0;
  invoices.forEach(function(inv) {
    if (inv.status === 'Cancelled') return;
    var d = inv.invoiceDate ? new Date(inv.invoiceDate) : null;
    if (!d || isNaN(d.getTime()) || d < cutoff) return;
    var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
    if (!_rmMatchesVertical(ord || inv, filters)) return;
    if (!_rmMatchesEmployee(ord || inv, filters)) return;
    var val = Number(inv.grandTotal) || 0;
    // No single app-wide "this invoice is AMC/Service vs Equipment" flag
    // exists yet - orderId present means it traces back to an Equipment
    // Order; absent means it's AMC/Service (amcInvoices is a separate
    // collection, so anything in plain `invoices` with no orderId is a
    // service-type billing).
    if (ord) equipRev += val; else serviceRev += val;
  });
  var trailing12 = equipRev + serviceRev;

  return {
    title: 'Nail Down Baseline & Gap',
    metrics: [
      { cadence: 'Monthly', label: 'Revenue Run-Rate vs AOP', value: runRatePct + '%', note: formatINR(totalActual) + ' actual vs ' + formatINR(totalPlan) + ' planned, ' + _rmYearMonthLabel(filters.yearMonth) },
      { cadence: 'Quarterly', label: 'Trailing-12-Month Revenue', value: formatINR(trailing12), note: 'Equipment ' + formatINR(equipRev) + ' + Service/AMC ' + formatINR(serviceRev) },
      { cadence: 'Half-Yearly', label: 'Required Monthly Growth Rate', value: 'See AOP Targets page', note: 'Set once under AOP Targets > ₹100 Cr Growth Pace' }
    ]
  };
}

// ============ Point 2: AMC/Service annuity ============
function _rmPoint2(filters) {
  var contracts = window.RevOpsStore.getCollection('amcContracts') || [];
  var amcQuotes = window.RevOpsStore.getCollection('amcQuotations') || [];
  var amcOrders = window.RevOpsStore.getCollection('amcOrders') || [];
  var amcInvoices = window.RevOpsStore.getCollection('amcInvoices') || [];
  var invoices = window.RevOpsStore.getCollection('invoices') || [];

  function daysRemaining(dateStr) {
    if (!dateStr) return 9999;
    var d = new Date(dateStr);
    if (isNaN(d.getTime())) return 9999;
    return Math.round((d - new Date()) / 86400000);
  }
  var renewalsDue = contracts.filter(function(c) { var d = daysRemaining(c.endDate); return d >= 0 && d <= 60; });
  var renewalsActioned = renewalsDue.filter(function(c) {
    return amcOrders.some(function(o) { return o.customerName === c.customerName && new Date(o.startDate || 0) > new Date(c.endDate || 0); });
  });

  var quotesThisMonth = amcQuotes.filter(function(q) { return _rmInSelectedMonth(q.createdDate, filters); });
  var ordersThisMonth = amcOrders.filter(function(o) { return _rmInSelectedMonth(o.startDate, filters); });
  var conversionPct = quotesThisMonth.length > 0 ? Math.round((ordersThisMonth.length / quotesThisMonth.length) * 100) : 0;

  var cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90);
  var equipRevQ = invoices.filter(function(i) { var d = new Date(i.invoiceDate || 0); return i.status !== 'Cancelled' && d >= cutoff; }).reduce(function(s, i) { return s + (Number(i.grandTotal) || 0); }, 0);
  var serviceRevQ = amcInvoices.filter(function(i) { var d = new Date(i.invoiceDate || 0); return d >= cutoff; }).reduce(function(s, i) { return s + (Number(i.grandTotal) || 0); }, 0);
  var serviceRevPct = (equipRevQ + serviceRevQ) > 0 ? Math.round((serviceRevQ / (equipRevQ + serviceRevQ)) * 100) : 0;

  return {
    title: 'AMC / Service Annuity',
    metrics: [
      { cadence: 'Weekly', label: 'Renewal Due Actioned', value: renewalsActioned.length + ' / ' + renewalsDue.length, note: 'Contracts expiring within 60 days with a new AMC Order already booked' },
      { cadence: 'Monthly', label: 'AMC Quote → Order Conversion', value: conversionPct + '%', note: ordersThisMonth.length + ' AMC Orders booked from ' + quotesThisMonth.length + ' AMC Quotes this month' },
      { cadence: 'Quarterly', label: 'Service Revenue % of Total', value: serviceRevPct + '%', note: 'Trailing 90 days: ' + formatINR(serviceRevQ) + ' Service/AMC of ' + formatINR(equipRevQ + serviceRevQ) + ' total' }
    ],
    qualitative: ['accreditationProgress']
  };
}

// ============ Point 3: Deepen key accounts ============
function _rmPoint3(filters) {
  var leads = window.RevOpsStore.getCollection('leads') || [];
  var invoices = (window.RevOpsStore.getCollection('invoices') || []).filter(function(inv) { return inv.status !== 'Cancelled'; });
  var orders = window.RevOpsStore.getCollection('orders') || [];

  var followUpsThisWeek = 0;
  var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  leads.forEach(function(l) {
    (l.followUpHistory || []).forEach(function(f) {
      var d = new Date(f.timestamp || 0);
      if (d >= weekAgo) followUpsThisWeek++;
    });
  });

  var byCustomer = {};
  invoices.forEach(function(inv) {
    var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
    if (!_rmMatchesEmployee(ord || inv, filters)) return;
    if (!_rmMatchesVertical(ord || inv, filters)) return;
    var name = inv.customerName || 'Unknown';
    byCustomer[name] = (byCustomer[name] || 0) + (Number(inv.grandTotal) || 0);
  });
  var totalRevenue = Object.keys(byCustomer).reduce(function(s, k) { return s + byCustomer[k]; }, 0);
  var top10Revenue = Object.keys(byCustomer).map(function(k) { return byCustomer[k]; }).sort(function(a, b) { return b - a; }).slice(0, 10).reduce(function(s, v) { return s + v; }, 0);
  var concentrationPct = totalRevenue > 0 ? Math.round((top10Revenue / totalRevenue) * 100) : 0;

  var quarterStart = _rmQuarterStartForMonth(filters.yearMonth);
  var newSites = {};
  leads.concat(orders).forEach(function(r) {
    if (!r.siteOrPlantName) return;
    var d = new Date(r.createdDate || r.createdAt || r.poDate || 0);
    if (d >= quarterStart) newSites[r.customerName + '|' + r.siteOrPlantName] = true;
  });

  var leadsThisMonth = leads.filter(function(l) { return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  var withSite = leadsThisMonth.filter(function(l) { return (l.siteOrPlantName || '').trim() !== ''; }).length;

  return {
    title: 'Deepen Key Accounts',
    metrics: [
      { cadence: 'Weekly', label: 'Follow-ups Logged', value: String(followUpsThisWeek), note: 'Across all open Leads, last 7 days' },
      { cadence: 'Monthly', label: 'Revenue Concentration (Top 10)', value: concentrationPct + '%', note: formatINR(top10Revenue) + ' of ' + formatINR(totalRevenue) + ' total invoiced revenue' },
      { cadence: 'Quarterly', label: 'New Sites (distinct Customer+Site)', value: String(Object.keys(newSites).length), note: 'This quarter, from Leads/Orders carrying a Site/Plant Name' }
    ],
    completeness: _rmCompletenessHtml('Site/Plant Name', withSite, leadsThisMonth.length)
  };
}

// ============ Point 4: New geographies ============
function _rmPoint4(filters) {
  var leads = window.RevOpsStore.getCollection('leads') || [];
  var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  var newLeadsInCluster = leads.filter(function(l) {
    return (l.targetCluster || '').trim() !== '' && new Date(l.createdAt || l.createdDate || 0) >= weekAgo && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters);
  }).length;

  var leadsThisMonth = leads.filter(function(l) { return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  var byCluster = {};
  leadsThisMonth.forEach(function(l) {
    var c = (l.targetCluster || '').trim();
    if (!c) return;
    if (!byCluster[c]) byCluster[c] = { count: 0, value: 0 };
    byCluster[c].count++;
    byCluster[c].value += Number(l.estimatedValue) || 0;
  });
  var clusterSummary = Object.keys(byCluster).sort(function(a, b) { return byCluster[b].value - byCluster[a].value; }).slice(0, 5).map(function(c) {
    return c + ': ' + byCluster[c].count + ' leads, ' + formatINR(byCluster[c].value);
  }).join('<br>') || 'No Target Cluster data this month yet';

  var withCluster = leadsThisMonth.filter(function(l) { return (l.targetCluster || '').trim() !== ''; }).length;

  return {
    title: 'New Geographies',
    metrics: [
      { cadence: 'Weekly', label: 'New Leads in a Target Cluster', value: String(newLeadsInCluster), note: 'Last 7 days' },
      { cadence: 'Monthly', label: 'Active Leads & Value by Cluster', value: Object.keys(byCluster).length + ' cluster(s)', note: clusterSummary }
    ],
    qualitative: ['pilotGoNoGo'],
    completeness: _rmCompletenessHtml('Target Cluster', withCluster, leadsThisMonth.length)
  };
}

// ============ Point 5: Repeatable sales engine ============
function _rmPoint5(filters) {
  var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) {
    return e.isActive !== false && e.employeeId !== 'E-001' && _rmMatchesEmployee(e, filters);
  });
  var attendance = window.RevOpsStore.getCollection('attendance') || [];
  var dwmActivities = window.RevOpsStore.getCollection('dwmActivities') || [];
  var scores = employees.map(function(emp) {
    return window.RevOpsStore.getProductivityForMonth(emp.employeeId, filters.yearMonth, attendance, dwmActivities);
  });
  var scored = scores.filter(function(s) { return s.daysScored > 0; });
  var avgScore = scored.length > 0 ? Math.round(scored.reduce(function(s, r) { return s + r.avgScore; }, 0) / scored.length) : 0;
  var avgDwm = scores.length > 0 ? Math.round(scores.reduce(function(s, r) { return s + r.dwmPct; }, 0) / scores.length) : 0;

  var leads = window.RevOpsStore.getCollection('leads') || [];
  var quotedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Quoted');
  var openPipelineValue = leads.filter(function(l) {
    var rank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf(l.stage || l.status);
    return rank >= 0 && rank < quotedRank + 2 && l.status !== 'Lost' && l.status !== 'Trashed' && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters);
  }).reduce(function(s, l) { return s + (Number(l.estimatedValue) || 0); }, 0);

  var monthPlan = employees.reduce(function(s, emp) { return s + (Number(window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, filters.yearMonth).planValue) || 0); }, 0);
  var pipelineCoveragePct = monthPlan > 0 ? Math.round((openPipelineValue / monthPlan) * 100) : 0;

  var hires = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) { return e.dateOfJoining && _rmMatchesEmployee(e, filters); });
  var orders = window.RevOpsStore.getCollection('orders') || [];
  var rampDays = hires.map(function(emp) {
    var empOrders = orders.filter(function(o) { return o.employeeId === emp.employeeId || (Array.isArray(o.splits) && o.splits.some(function(s) { return s.employeeId === emp.employeeId; })); });
    empOrders.sort(function(a, b) { return new Date(a.poDate || a.createdAt || 0) - new Date(b.poDate || b.createdAt || 0); });
    if (!empOrders[0]) return null;
    var days = Math.round((new Date(empOrders[0].poDate || empOrders[0].createdAt) - new Date(emp.dateOfJoining)) / 86400000);
    return (isNaN(days) || days < 0) ? null : days;
  }).filter(function(d) { return d !== null; });
  var avgRamp = rampDays.length > 0 ? Math.round(rampDays.reduce(function(s, d) { return s + d; }, 0) / rampDays.length) : null;

  return {
    title: 'Repeatable Sales Engine',
    metrics: [
      { cadence: 'Weekly', label: 'Productivity & DWM (this month, closest cadence available)', value: avgScore + '% / ' + avgDwm + '%', note: 'Team avg Daily Productivity Score / DWM Compliance' },
      { cadence: 'Monthly', label: 'Pipeline Coverage', value: pipelineCoveragePct + '%', note: formatINR(openPipelineValue) + ' open pipeline vs ' + formatINR(monthPlan) + ' this month\'s plan' },
      { cadence: 'Quarterly', label: 'New-Hire Ramp Time', value: avgRamp !== null ? (avgRamp + ' days') : 'No qualifying hire yet', note: 'Date of Joining to first booked Order, across ' + rampDays.length + ' hire(s)' }
    ]
  };
}

// ============ Point 6: Demand generation & brand ============
function _rmPoint6(filters) {
  var leads = window.RevOpsStore.getCollection('leads') || [];
  var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  var inboundThisWeek = leads.filter(function(l) { return new Date(l.createdAt || l.createdDate || 0) >= weekAgo && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); }).length;

  var leadsThisMonth = leads.filter(function(l) { return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  var bySource = {};
  leadsThisMonth.forEach(function(l) {
    var src = l.leadSource || 'Unspecified';
    bySource[src] = (bySource[src] || 0) + 1;
  });
  var sourceMix = Object.keys(bySource).sort(function(a, b) { return bySource[b] - bySource[a]; }).map(function(s) {
    var pct = leadsThisMonth.length > 0 ? Math.round((bySource[s] / leadsThisMonth.length) * 100) : 0;
    return s + ': ' + bySource[s] + ' (' + pct + '%)';
  }).join('<br>') || 'No Leads this month yet';

  return {
    title: 'Demand Generation & Brand',
    metrics: [
      { cadence: 'Weekly', label: 'Inbound Leads', value: String(inboundThisWeek), note: 'Last 7 days, all sources' },
      { cadence: 'Monthly', label: 'Lead Source Mix', value: Object.keys(bySource).length + ' source(s)', note: sourceMix }
    ],
    qualitative: ['eventCalendar']
  };
}

// ============ Point 7: Consultant network ============
function _rmPoint7(filters) {
  var leads = window.RevOpsStore.getCollection('leads') || [];
  var orders = window.RevOpsStore.getCollection('orders') || [];
  var invoices = (window.RevOpsStore.getCollection('invoices') || []).filter(function(inv) { return inv.status !== 'Cancelled'; });

  var cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 30);
  var revFromConsultants = 0, totalRev = 0;
  invoices.forEach(function(inv) {
    var d = inv.invoiceDate ? new Date(inv.invoiceDate) : null;
    if (!d || isNaN(d.getTime()) || d < cutoff) return;
    var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
    if (!_rmMatchesEmployee(ord || inv, filters)) return;
    if (!_rmMatchesVertical(ord || inv, filters)) return;
    var val = Number(inv.grandTotal) || 0;
    totalRev += val;
    var referred = (ord && ord.referredBy) || '';
    if (referred.trim() !== '') revFromConsultants += val;
  });
  var consultantRevPct = totalRev > 0 ? Math.round((revFromConsultants / totalRev) * 100) : 0;

  var quarterStart = _rmQuarterStartForMonth(filters.yearMonth);
  var activeConsultants = {};
  leads.forEach(function(l) {
    if (!l.referredBy || l.referredBy.trim() === '') return;
    var d = new Date(l.createdAt || l.createdDate || 0);
    if (d >= quarterStart) activeConsultants[l.referredBy.trim()] = true;
  });

  var leadsThisMonth = leads.filter(function(l) { return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  var withReferredBy = leadsThisMonth.filter(function(l) { return (l.referredBy || '').trim() !== ''; }).length;

  return {
    title: 'Consultant Network (Steel, Cement, Copper, Aluminium, Zinc, Power)',
    metrics: [
      { cadence: 'Monthly', label: 'Consultant-Referred Revenue %', value: consultantRevPct + '%', note: 'Trailing 30 days: ' + formatINR(revFromConsultants) + ' of ' + formatINR(totalRev) + ' invoiced' },
      { cadence: 'Quarterly', label: 'Active Consultants Engaged', value: String(Object.keys(activeConsultants).length), note: 'Distinct Referred By names on Leads this quarter' }
    ],
    completeness: _rmCompletenessHtml('Referred By', withReferredBy, leadsThisMonth.length)
  };
}

// ============ Point 8: Export revenue ============
function _rmPoint8(filters) {
  var leads = window.RevOpsStore.getCollection('leads') || [];
  var orders = window.RevOpsStore.getCollection('orders') || [];
  var invoices = (window.RevOpsStore.getCollection('invoices') || []).filter(function(inv) { return inv.status !== 'Cancelled'; });

  var exportRev = 0, totalRev = 0;
  invoices.forEach(function(inv) {
    if (!_rmInSelectedMonth(inv.invoiceDate, filters)) return;
    var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
    if (!_rmMatchesEmployee(ord || inv, filters)) return;
    if (!_rmMatchesVertical(ord || inv, filters)) return;
    var val = Number(inv.grandTotal) || 0;
    totalRev += val;
    var currency = (ord && ord.currency) || inv.currency || 'INR';
    if (currency !== 'INR') exportRev += val;
  });
  var exportPct = totalRev > 0 ? Math.round((exportRev / totalRev) * 100) : 0;

  var leadsThisMonth = leads.filter(function(l) { return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  var exportEnquiries = leadsThisMonth.filter(function(l) { return (l.currency || 'INR') !== 'INR'; }).length;

  return {
    title: 'Export Revenue',
    metrics: [
      { cadence: 'Monthly', label: 'Export Revenue % & Enquiries', value: exportPct + '%, ' + exportEnquiries + ' enquiries', note: formatINR(exportRev) + ' non-INR of ' + formatINR(totalRev) + ' invoiced, ' + _rmYearMonthLabel(filters.yearMonth) }
    ],
    qualitative: ['geographyReview']
  };
}

// ============ Point 9: Product lines & OEM ============
function _rmPoint9(filters) {
  var orders = window.RevOpsStore.getCollection('orders') || [];
  var invoices = (window.RevOpsStore.getCollection('invoices') || []).filter(function(inv) { return inv.status !== 'Cancelled'; });
  var leads = window.RevOpsStore.getCollection('leads') || [];

  var byVertical = {};
  invoices.forEach(function(inv) {
    if (!_rmInSelectedMonth(inv.invoiceDate, filters)) return;
    var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
    if (!_rmMatchesEmployee(ord || inv, filters)) return;
    var v = (ord && ord.vertical) || '';
    if (filters.vertical && v !== filters.vertical) return;
    byVertical[v || 'Unspecified'] = (byVertical[v || 'Unspecified'] || 0) + (Number(inv.grandTotal) || 0);
  });
  var vertSummary = Object.keys(byVertical).sort(function(a, b) { return byVertical[b] - byVertical[a]; }).map(function(v) {
    return v + ': ' + formatINR(byVertical[v]);
  }).join('<br>') || 'No invoiced revenue this month yet';

  var newLineEnquiries = leads.filter(function(l) {
    return _rmInSelectedMonth(l.createdDate, filters) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters) &&
      Array.isArray(l.products) && l.products.some(function(p) { return p.isNewProduct === true; });
  }).length;

  return {
    title: 'Product Lines & OEM',
    metrics: [
      { cadence: 'Monthly', label: 'Revenue by Vertical', value: Object.keys(byVertical).length + ' vertical(s)', note: vertSummary },
      { cadence: 'Monthly', label: 'New-Line Enquiries', value: String(newLineEnquiries), note: 'Leads this month flagging a product not yet in the established catalog (where marked)' }
    ],
    qualitative: ['oemTierReview']
  };
}

// ============ Point 10: Pricing & margin discipline ============
function _rmPoint10(filters) {
  var quotations = window.RevOpsStore.getCollection('quotations') || [];
  var quotesThisWeek = quotations.filter(function(q) {
    var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
    return new Date(q.createdDate || 0) >= weekAgo && _rmMatchesEmployee(q, filters) && _rmMatchesVertical(q, filters);
  });
  var withinThreshold = quotesThisWeek.filter(function(q) { return (Number(q.overallDiscountPercent) || 0) <= (Number(q.approvalThreshold) || 15); }).length;
  var compliancePct = quotesThisWeek.length > 0 ? Math.round((withinThreshold / quotesThisWeek.length) * 100) : 0;

  var orders = window.RevOpsStore.getCollection('orders') || [];
  var productsMaster = window.RevOpsStore.getCollection('productsMaster') || [];
  var componentsMaster = window.RevOpsStore.getCollection('componentsMaster') || [];
  var bomLines = window.RevOpsStore.getCollection('productBomLines') || [];
  function bomCost(productId) {
    var lines = bomLines.filter(function(l) { return l.productId === productId; });
    if (lines.length === 0) return null;
    var total = 0;
    for (var i = 0; i < lines.length; i++) {
      var comp = componentsMaster.find(function(c) { return c.id === lines[i].componentId; });
      if (!comp) return null;
      total += (Number(lines[i].quantity) || 0) * (Number(comp.unitCost) || 0);
    }
    return total;
  }
  var margins = [];
  orders.filter(function(o) { return _rmInSelectedMonth(o.poDate, filters) && _rmMatchesEmployee(o, filters) && _rmMatchesVertical(o, filters); }).forEach(function(o) {
    var quote = quotations.find(function(q) { return q.id === o.quotationId; });
    if (!quote || !Array.isArray(quote.items) || quote.items.length === 0) return;
    var totalBomCost = 0, allMatched = true;
    quote.items.forEach(function(item) {
      var candidateName = String(item.description || '').split(' - ')[0].trim().toLowerCase();
      var product = productsMaster.find(function(p) { return (p.productName || p.name || '').trim().toLowerCase() === candidateName; });
      if (!product) { allMatched = false; return; }
      var unitCost = bomCost(product.id);
      if (unitCost === null) { allMatched = false; return; }
      totalBomCost += unitCost * (Number(item.qty) || 1);
    });
    if (!allMatched) return;
    var orderValue = Number(o.orderValue || o.value) || 0;
    if (orderValue <= 0) return;
    margins.push(((orderValue - totalBomCost) / orderValue) * 100);
  });
  var avgMargin = margins.length > 0 ? (margins.reduce(function(s, m) { return s + m; }, 0) / margins.length).toFixed(1) : null;

  return {
    title: 'Pricing & Margin Discipline',
    metrics: [
      { cadence: 'Weekly', label: 'Discount Compliance', value: compliancePct + '%', note: withinThreshold + ' / ' + quotesThisWeek.length + ' Quotations this week within approval threshold' },
      { cadence: 'Monthly', label: 'Realized Margin %', value: avgMargin !== null ? (avgMargin + '%') : 'No qualifying Order yet', note: 'Across ' + margins.length + ' Order(s) with a complete BOM match, ' + _rmYearMonthLabel(filters.yearMonth) }
    ],
    qualitative: ['pricingReview']
  };
}

// ============ Point 11: Working capital readiness ============
function _rmPoint11(filters) {
  var invoices = window.RevOpsStore.getCollection('invoices') || [];
  var today = new Date();
  var overdue = invoices.filter(function(inv) {
    if (!inv.dueDate || inv.status === 'Fully Paid' || inv.status === 'Cancelled') return false;
    var due = inv.dueDate.indexOf('/') !== -1 ? parseDateDDMMYYYY(inv.dueDate) : new Date(inv.dueDate);
    return !isNaN(due.getTime()) && due < today && (Number(inv.balanceDue) || 0) > 1;
  });
  var overdueValue = overdue.reduce(function(s, inv) { return s + (Number(inv.balanceDue) || 0); }, 0);

  // DSO = (total outstanding receivables / credit sales in the period) x days in period - the standard formula, using this month's invoiced value as the period's credit sales.
  var monthInvoices = invoices.filter(function(inv) { return _rmInSelectedMonth(inv.invoiceDate, filters) && inv.status !== 'Cancelled'; });
  var creditSales = monthInvoices.reduce(function(s, inv) { return s + (Number(inv.grandTotal) || 0); }, 0);
  var totalReceivables = invoices.filter(function(inv) { return inv.status !== 'Cancelled' && inv.status !== 'Fully Paid'; }).reduce(function(s, inv) { return s + (Number(inv.balanceDue) || 0); }, 0);
  var m = /^(\d{4})-(\d{2})$/.exec(filters.yearMonth);
  var daysInMonth = m ? new Date(parseInt(m[1], 10), parseInt(m[2], 10), 0).getDate() : 30;
  var dso = creditSales > 0 ? Math.round((totalReceivables / creditSales) * daysInMonth) : null;

  return {
    title: 'Working Capital Readiness',
    metrics: [
      { cadence: 'Weekly', label: 'Overdue Value', value: formatINR(overdueValue), note: overdue.length + ' invoice(s) past due date, unpaid' },
      { cadence: 'Monthly', label: 'Days Sales Outstanding (DSO)', value: dso !== null ? (dso + ' days') : 'No invoiced sales this month', note: 'Total outstanding receivables vs this month\'s invoiced sales' }
    ],
    qualitative: ['wcModelRefresh']
  };
}

// ============ Point 12: Management layer ============
function _rmPoint12(filters) {
  var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) {
    return e.isActive !== false && e.employeeId !== 'E-001' && _rmMatchesEmployee(e, filters);
  });
  var totalPlan = 0, totalActual = 0;
  employees.forEach(function(emp) {
    var plan = window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, filters.yearMonth);
    var actual = window.RevOpsStore.getMonthlyPlanActuals(emp.employeeId, filters.yearMonth);
    totalPlan += Number(plan.planValue) || 0;
    totalActual += actual.value || 0;
  });
  var kraMetPct = totalPlan > 0 ? Math.round((totalActual / totalPlan) * 100) : 0;

  var allEmployees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) { return e.isActive !== false; });
  var managerCounts = {};
  allEmployees.forEach(function(e) {
    if (!e.reportsTo) return;
    managerCounts[e.reportsTo] = (managerCounts[e.reportsTo] || 0) + 1;
  });
  var managerIds = Object.keys(managerCounts);
  var avgSpan = managerIds.length > 0 ? (managerIds.reduce(function(s, id) { return s + managerCounts[id]; }, 0) / managerIds.length).toFixed(1) : null;

  var withReportsTo = allEmployees.filter(function(e) { return e.employeeId !== 'E-001' && (e.reportsTo || '').trim() !== ''; }).length;
  var eligibleForReportsTo = allEmployees.filter(function(e) { return e.employeeId !== 'E-001'; }).length;

  return {
    title: 'Management Layer',
    metrics: [
      { cadence: 'Monthly', label: 'KRA/AOP % Met', value: kraMetPct + '%', note: formatINR(totalActual) + ' achieved vs ' + formatINR(totalPlan) + ' planned, ' + _rmYearMonthLabel(filters.yearMonth) },
      { cadence: 'Quarterly', label: 'Span of Control (avg direct reports)', value: avgSpan !== null ? avgSpan : 'No manager/report links yet', note: 'Across ' + managerIds.length + ' manager(s) with at least one report' }
    ],
    qualitative: ['authorityMatrixReview'],
    completeness: _rmCompletenessHtml('Reports To', withReportsTo, eligibleForReportsTo)
  };
}

// ============ Point 13: ERP as operating backbone ============
function _rmPoint13(filters) {
  var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) { return e.isActive !== false; });
  var activity = window.RevOpsStore.getCollection('userActivity') || [];
  var weekAgo = new Date(); weekAgo.setDate(weekAgo.getDate() - 7);
  var activeCount = employees.filter(function(e) {
    var a = activity.find(function(x) { return x.employeeId === e.employeeId; });
    return a && a.lastActiveAt && new Date(a.lastActiveAt) >= weekAgo;
  }).length;
  var appUsagePct = employees.length > 0 ? Math.round((activeCount / employees.length) * 100) : 0;

  var leads = window.RevOpsStore.getCollection('leads') || [];
  var quotedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Quoted');
  var pastQuoted = leads.filter(function(l) {
    var rank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf(l.stage || l.status);
    return rank >= quotedRank && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters);
  });
  var doneCount = pastQuoted.filter(function(l) { return window.RevOpsStore.getDealChainNextStep('leads', l.id).step === 'done'; }).length;
  var completionPct = pastQuoted.length > 0 ? Math.round((doneCount / pastQuoted.length) * 100) : 0;

  return {
    title: 'ERP as Operating Backbone',
    metrics: [
      { cadence: 'Weekly', label: 'App Usage (active in last 7 days)', value: appUsagePct + '%', note: activeCount + ' / ' + employees.length + ' employees' },
      { cadence: 'Monthly', label: 'Deal-Chain Completion Rate', value: completionPct + '%', note: doneCount + ' / ' + pastQuoted.length + ' Lead(s)/Quotation(s) past Quoted stage fully closed' }
    ],
    qualitative: ['onboardingAudit']
  };
}

// ============ Point 14: Training for Sales & HO support teams ============
function _rmPoint14(filters) {
  var all = window.RevOpsStore.getCollection('trainingLog') || [];
  var sessionsThisMonth = all.filter(function(t) { return _rmInSelectedMonth(t.date, filters); });

  var totalAttendeeSlots = 0, totalEligibleSlots = 0;
  all.forEach(function(t) {
    totalAttendeeSlots += (t.attendeeEmployeeIds || []).length;
    totalEligibleSlots += Number(t.eligibleCount) || 0;
  });
  var attendanceRate = totalEligibleSlots > 0 ? Math.round((totalAttendeeSlots / totalEligibleSlots) * 100) : 0;

  var quarterStart = _rmQuarterStartForMonth(filters.yearMonth);
  var byCategory = {};
  all.forEach(function(t) {
    var d = new Date(t.date);
    if (isNaN(d.getTime()) || d < quarterStart) return;
    var cat = t.category || 'Uncategorized';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  });
  var mix = Object.keys(byCategory).map(function(c) { return c + ': ' + byCategory[c]; }).join('<br>') || 'No sessions logged yet this quarter';

  return {
    title: 'Training for Sales & HO Support Teams',
    metrics: [
      { cadence: 'Monthly', label: 'Trainings vs 3/month benchmark', value: sessionsThisMonth.length + ' / 3', note: _rmYearMonthLabel(filters.yearMonth) },
      { cadence: 'Monthly', label: 'Attendance/Completion Rate', value: attendanceRate + '%', note: 'All-time: ' + totalAttendeeSlots + ' / ' + totalEligibleSlots + ' eligible slots' },
      { cadence: 'Quarterly', label: 'Topic Coverage Mix', value: Object.keys(byCategory).length + ' categor(ies)', note: mix }
    ],
    qualitative: ['trainingImpactReview']
  };
}

// ============ Master render ============
var ROADMAP_POINT_FUNCTIONS = [_rmPoint1, _rmPoint2, _rmPoint3, _rmPoint4, _rmPoint5, _rmPoint6, _rmPoint7, _rmPoint8, _rmPoint9, _rmPoint10, _rmPoint11, _rmPoint12, _rmPoint13, _rmPoint14];

function renderRoadmapDashboard() {
  var filters = _rmGetFilters();
  var container = document.getElementById('roadmap-cards-container');
  if (!container) return;

  var cardsHtml = ROADMAP_POINT_FUNCTIONS.map(function(fn, idx) {
    var pointNum = idx + 1;
    var data;
    try {
      data = fn(filters);
    } catch (e) {
      console.warn('Focus Point ' + pointNum + ' failed to compute:', e);
      data = { title: 'Focus Point ' + pointNum, metrics: [{ cadence: '', label: 'Could not compute', value: '-', note: String(e.message || e) }] };
    }

    var metricsHtml = data.metrics.map(function(m) {
      return '<div class="py-1.5 border-t border-slate-100 first:border-t-0 first:pt-0">' +
        '<div class="flex items-center justify-between gap-2">' +
        '<span class="text-[10px] font-bold uppercase tracking-wide text-indigo-500">' + escapeHtml(m.cadence) + '</span>' +
        '<span class="text-sm font-black text-slate-900">' + m.value + '</span>' +
        '</div>' +
        '<div class="text-[11px] text-slate-500">' + escapeHtml(m.label) + '</div>' +
        (m.note ? '<div class="text-[10px] text-slate-400 mt-0.5">' + m.note + '</div>' : '') +
        '</div>';
    }).join('');

    var qualitativeHtml = (data.qualitative || []).map(function(key) { return _rmQualitativeHtml(key); }).join('');

    return '<div class="bg-white p-5 rounded-2xl shadow-xs border border-slate-200">' +
      '<div class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Focus Point ' + pointNum + '</div>' +
      '<div class="text-sm font-bold text-slate-900 mb-2">' + escapeHtml(data.title) + '</div>' +
      metricsHtml +
      (data.completeness || '') +
      (qualitativeHtml ? '<div class="mt-2 pt-2 border-t border-slate-100">' + qualitativeHtml + '</div>' : '') +
      '</div>';
  }).join('');

  container.innerHTML = cardsHtml;
}
