// js/roadmap-dashboard.js - ₹100 Cr Roadmap: 14-Point Review Dashboard
//
// One consolidated view of all 14 Focus Points from the ₹100 Cr roadmap.
// Metrics are grouped by their own real cadence (Weekly/Monthly/Quarterly/
// Half-Yearly, as the roadmap doc's own Summary Table defines each one) -
// a cadence toggle shows only that cadence's metrics, each as a stat tile
// with a trend sparkline computed across several of that cadence's own
// periods, ending at whichever month is selected as the "as of" anchor.
// Wherever a point already has its own report/calculation elsewhere in the
// app (Top Accounts, New-Hire Ramp, Margin, Deal-Chain, Growth Pace,
// Training Log), the exact same calculation is reused here, just
// re-expressed to run once per historical period instead of once for
// "now" - never a second, possibly-diverging version of it.
//
// A handful of the roadmap doc's own Half-Yearly/Quarterly items are
// genuinely qualitative review checkpoints, not computed numbers
// (Accreditation Progress, Pilot Go/No-Go, Event Calendar, OEM Tier
// Review, Pricing Review, Geography Review, WC Model Refresh, Authority
// Matrix Review) - rather than invent a figure (or a fake trend) for
// these, they render as a manual "Reviewed" toggle (roadmapReviewChecklist
// collection), shown under their own cadence like everything else.
//
// Data-completeness indicators (is the team actually entering the new
// fields this roadmap depends on) have no real per-period history to
// trend - they're shown once, under the Monthly view only, as a current
// snapshot.

document.addEventListener('DOMContentLoaded', function() {
  if (checkAuth(['super_admin', 'admin'])) {
    // renderRoadmapDashboard() below always runs before Firestore's
    // real-time listeners (just started by checkAuth) have delivered their
    // first real snapshot, so every metric would otherwise be computed from
    // whatever happened to already be cached on this device. This redraws
    // the whole page automatically the moment live data actually arrives.
    window.RevOpsStore.onAnySync = renderRoadmapDashboard;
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

var ROADMAP_CADENCES = ['Weekly', 'Monthly', 'Quarterly', 'Half-Yearly'];
var _rmActiveCadence = 'Monthly';

// Indian financial year: Apr(startYear) - Mar(startYear+1). Returns the
// startYear of whichever FY "today" falls in.
//
// DEMO BRANCH: hardcoded to 2025 (FY2025-26 - the year this demo
// project's data lives in) so the roadmap opens on it by default instead
// of main's real "today" FY, which has no data in this project. Never
// merge this override back into main.
function _rmCurrentFyStartYear() {
  return 2025;
}

function _rmFyLabel(startYear, currentStartYear) {
  var label = 'FY ' + startYear + '-' + String(startYear + 1).slice(2);
  return startYear === currentStartYear ? label + ' (Current)' : label;
}

// A reviewable roadmap always spans more than just "the current year" -
// last year's close-out and the year before both matter for a trend, so
// the selector offers the default FY plus 3 more around it, not just
// whatever the clock says "now".
//
// DEMO BRANCH: the list is built from today's real FY so FY2026-27 stays
// reachable in the dropdown even though 2025 (hardcoded above) is what
// opens by default - never merge this override back into main.
function _rmFyOptionsList() {
  var current = _rmCurrentFyStartYear();
  var realCurrent = (function() { var d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; })();
  var years = [realCurrent, realCurrent - 1, realCurrent - 2, realCurrent - 3];
  if (years.indexOf(current) === -1) years.unshift(current);
  return years.map(function(y) { return { startYear: y, label: _rmFyLabel(y, current) }; });
}

// All 12 (yearMonth, label) pairs for the FY starting in fyStartYear,
// April through March, oldest first.
function _rmMonthsForFy(fyStartYear) {
  var months = [];
  for (var i = 0; i < 12; i++) {
    var d = new Date(fyStartYear, 3 + i, 1); // Apr=3
    var ym = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    months.push({ yearMonth: ym, label: _rmYearMonthLabel(ym) });
  }
  return months;
}

// Repopulates the month dropdown for a given FY and selects a sensible
// default: "today" if that FY is still in progress, otherwise the FY's
// own last month (Mar) so a completed year opens showing real data
// instead of an empty "current month" that never happened in that year.
function _rmPopulateMonthsForFy(fyStartYear) {
  var monthSelect = document.getElementById('roadmap-month-select');
  if (!monthSelect) return;
  var months = _rmMonthsForFy(fyStartYear);
  monthSelect.innerHTML = months.map(function(m) {
    return '<option value="' + m.yearMonth + '">' + m.label + '</option>';
  }).join('');
  var currentYm = _rmCurrentYearMonth();
  var isCurrentFy = fyStartYear === _rmCurrentFyStartYear();
  monthSelect.value = (isCurrentFy && months.some(function(m) { return m.yearMonth === currentYm; }))
    ? currentYm
    : months[months.length - 1].yearMonth;
}

function setRoadmapFY(fyStartYearStr) {
  _rmPopulateMonthsForFy(parseInt(fyStartYearStr, 10));
  renderRoadmapDashboard();
}

function populateRoadmapFilters() {
  var fySelect = document.getElementById('roadmap-fy-select');
  var currentFy = _rmCurrentFyStartYear();
  if (fySelect) {
    fySelect.innerHTML = _rmFyOptionsList().map(function(f) {
      return '<option value="' + f.startYear + '">' + f.label + '</option>';
    }).join('');
    fySelect.value = String(currentFy);
  }
  _rmPopulateMonthsForFy(currentFy);

  var empSelect = document.getElementById('roadmap-employee-select');
  if (empSelect) {
    var employees = (window.RevOpsStore.getCollection('employees') || []).filter(function(e) {
      return e.isActive !== false && e.employeeId !== 'E-001';
    });
    empSelect.innerHTML = '<option value="">All Employees</option>' + employees.map(function(e) {
      return '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.fullName) + '</option>';
    }).join('');
  }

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

  var companySelect = document.getElementById('roadmap-company-select');
  if (companySelect) {
    var companies = (window.RevOpsStore.getCollection('companyMaster') || []).filter(function(c) { return c.isActive !== false; });
    companySelect.innerHTML = '<option value="All">All Companies</option>' + companies.map(function(c) {
      return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</option>';
    }).join('');
    var savedCompany = window.RevOpsStore.getSelectedCompany();
    if (savedCompany && (savedCompany === 'All' || companies.some(function(c) { return c.id === savedCompany; }))) {
      companySelect.value = savedCompany;
    }
  }

  var cadenceBar = document.getElementById('roadmap-cadence-toggle');
  if (cadenceBar) {
    cadenceBar.innerHTML = ROADMAP_CADENCES.map(function(c) {
      return '<button onclick="setRoadmapCadence(\'' + c + '\')" data-cadence="' + c + '" class="px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ' +
        (c === _rmActiveCadence ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50') + '">' + c + '</button>';
    }).join('');
  }
}

function onRoadmapCompanyFilterChange() {
  var sel = document.getElementById('roadmap-company-select');
  window.RevOpsStore.setSelectedCompany(sel ? sel.value : 'All');
  renderRoadmapDashboard();
}

function setRoadmapCadence(cadence) {
  _rmActiveCadence = cadence;
  var cadenceBar = document.getElementById('roadmap-cadence-toggle');
  if (cadenceBar) {
    Array.prototype.forEach.call(cadenceBar.querySelectorAll('button'), function(btn) {
      var isActive = btn.getAttribute('data-cadence') === cadence;
      btn.className = 'px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ' +
        (isActive ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200 text-slate-500 hover:bg-slate-50');
    });
  }
  renderRoadmapDashboard();
}

// Puts cadence, month, employee and vertical all back to their defaults
// (Monthly, current month, All Employees, All Verticals) in one click,
// instead of having to undo each selection one at a time.
function resetRoadmapFilters() {
  setRoadmapCadence('Monthly');
  var currentFy = _rmCurrentFyStartYear();
  var fySelect = document.getElementById('roadmap-fy-select');
  if (fySelect) fySelect.value = String(currentFy);
  _rmPopulateMonthsForFy(currentFy);
  var empSelect = document.getElementById('roadmap-employee-select');
  if (empSelect) empSelect.value = '';
  var vertSelect = document.getElementById('roadmap-vertical-select');
  if (vertSelect) vertSelect.value = '';
  var companySelect = document.getElementById('roadmap-company-select');
  if (companySelect) companySelect.value = 'All';
  window.RevOpsStore.setSelectedCompany('All');
  renderRoadmapDashboard();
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

// A single date-field read, honoring both the dd/mm/yyyy strings this app
// often stores and plain ISO strings, reused by every period-scoped
// metric below instead of each one re-parsing dates its own way.
function _rmParseDate(dateStr) {
  if (!dateStr) return null;
  var d = String(dateStr).indexOf('/') !== -1 ? parseDateDDMMYYYY(dateStr) : new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

function _rmInPeriod(dateStr, period) {
  var d = _rmParseDate(dateStr);
  return !!(d && d >= period.start && d < period.end);
}

// ============ Period generators (end-exclusive [start, end) windows,
// oldest to newest, the last one containing the "as of" anchor month) ============

function _rmAnchorDate(filters) {
  var m = /^(\d{4})-(\d{2})$/.exec(filters.yearMonth);
  if (!m) return new Date();
  var monthEnd = new Date(parseInt(m[1], 10), parseInt(m[2], 10), 0, 23, 59, 59); // last instant of that month
  // The current month's Weekly view used to show the month's LAST week -
  // still in the future, so always empty. Never anchor past today (2026-12-11).
  var now = new Date();
  return monthEnd > now ? now : monthEnd;
}

function _rmFyQuarterStartMonth(month) {
  // FY quarters: Apr-Jun, Jul-Sep, Oct-Dec, Jan-Mar (Indian financial year)
  if (month >= 3 && month <= 5) return 3;
  if (month >= 6 && month <= 8) return 6;
  if (month >= 9 && month <= 11) return 9;
  return 0;
}

function _rmFyHalfStartMonth(month) {
  return (month >= 3 && month <= 8) ? 3 : 9; // Apr (H1) or Oct (H2)
}

function _rmGeneratePeriods(cadence, anchor, count) {
  var periods = [];
  if (cadence === 'Weekly') {
    for (var i = count - 1; i >= 0; i--) {
      var end = new Date(anchor.getTime() - i * 7 * 86400000);
      var start = new Date(end.getTime() - 7 * 86400000);
      periods.push({ label: (start.getMonth() + 1) + '/' + start.getDate(), start: start, end: end });
    }
  } else if (cadence === 'Monthly') {
    for (var i2 = count - 1; i2 >= 0; i2--) {
      var start2 = new Date(anchor.getFullYear(), anchor.getMonth() - i2, 1);
      var end2 = new Date(start2.getFullYear(), start2.getMonth() + 1, 1);
      var ym = start2.getFullYear() + '-' + String(start2.getMonth() + 1).padStart(2, '0');
      periods.push({ label: _rmYearMonthLabel(ym), start: start2, end: end2, yearMonth: ym });
    }
  } else if (cadence === 'Quarterly') {
    var qStartMonth = _rmFyQuarterStartMonth(anchor.getMonth());
    var qAnchorStart = new Date(anchor.getFullYear(), qStartMonth, 1);
    var qNames = ['Jan-Mar', 'Apr-Jun', 'Jul-Sep', 'Oct-Dec'];
    for (var i3 = count - 1; i3 >= 0; i3--) {
      var start3 = new Date(qAnchorStart.getFullYear(), qAnchorStart.getMonth() - i3 * 3, 1);
      var end3 = new Date(start3.getFullYear(), start3.getMonth() + 3, 1);
      periods.push({ label: qNames[start3.getMonth() / 3] + " '" + String(start3.getFullYear()).slice(2), start: start3, end: end3 });
    }
  } else { // Half-Yearly
    var hStartMonth = _rmFyHalfStartMonth(anchor.getMonth());
    var hAnchorStart = new Date(anchor.getFullYear(), hStartMonth, 1);
    for (var i4 = count - 1; i4 >= 0; i4--) {
      var start4 = new Date(hAnchorStart.getFullYear(), hAnchorStart.getMonth() - i4 * 6, 1);
      var end4 = new Date(start4.getFullYear(), start4.getMonth() + 6, 1);
      var label4 = (start4.getMonth() === 3 ? 'H1 (Apr-Sep) ' : 'H2 (Oct-Mar) ') + "'" + String(start4.getFullYear()).slice(2);
      periods.push({ label: label4, start: start4, end: end4 });
    }
  }
  return periods;
}

var ROADMAP_CADENCE_PERIOD_COUNT = { 'Weekly': 10, 'Monthly': 12, 'Quarterly': 8, 'Half-Yearly': 4 };

// ============ Formatting ============

function _rmFormatValue(value, format) {
  if (value === null || value === undefined) return '—';
  if (format === 'percent') return Math.round(value) + '%';
  if (format === 'currency') return formatINR(Math.round(value));
  if (format === 'days') return (Math.round(value * 10) / 10) + ' days';
  if (format === 'decimal') return (Math.round(value * 10) / 10).toFixed(1);
  return String(Math.round(value));
}

// Returns an HTML span, not plain text - green for a move in the good
// direction, red for a move the wrong way. Most metrics are "higher is
// better" (revenue, conversion, counts of good things); a handful are
// the opposite (days-to-close/outstanding metrics, Overdue Value), so
// lowerIsBetter flips which sign reads as good news.
function _rmFormatDelta(latest, previous, format, lowerIsBetter) {
  if (latest === null || previous === null || latest === undefined || previous === undefined) return '';
  var diff = latest - previous;
  if (Math.abs(diff) < 0.5 && format !== 'currency') return '';
  if (diff === 0) return ''; // no change - no "▼ ₹0" badge
  var sign = diff > 0 ? '+' : '';
  var text = format === 'currency' ? (sign + formatINR(Math.round(diff))) : (sign + Math.round(diff) + (format === 'percent' ? 'pp' : ''));
  var isGood = lowerIsBetter ? diff < 0 : diff > 0;
  var colorClass = isGood ? 'text-emerald-600' : 'text-rose-600';
  var arrow = diff > 0 ? '▲' : '▼';
  return '<span class="' + colorClass + ' font-bold">' + arrow + ' ' + escapeHtml(text) + '</span> vs prior period';
}

// ============ Sparkline (inline SVG, per the dataviz skill's stat-tile
// spec: a de-emphasis-hue line/area across all points, the current/last
// period picked out in the accent hue) ============
function _rmSparkline(series) {
  var vals = series.map(function(p) { return (p.value === null || p.value === undefined) ? null : p.value; });
  var known = vals.filter(function(v) { return v !== null; });
  if (known.length < 2) return '';
  var min = Math.min.apply(null, known), max = Math.max.apply(null, known);
  var range = (max - min) || 1;
  var w = 160, h = 32, pad = 3;
  var stepX = (w - pad * 2) / (vals.length - 1);
  var points = [];
  vals.forEach(function(v, i) {
    if (v === null) return;
    var x = pad + i * stepX;
    var y = h - pad - ((v - min) / range) * (h - pad * 2);
    points.push([x, y]);
  });
  if (points.length < 2) return '';
  var pathD = points.map(function(p, i) { return (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
  var last = points[points.length - 1];
  return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" class="text-slate-300 overflow-visible">' +
    '<path d="' + pathD + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3" class="text-indigo-600" fill="currentColor"/>' +
    '</svg>';
}

// Renders one metric as a stat tile: label, current value (+ delta), and
// its trend sparkline across the active cadence's recent periods.
function _rmStatTile(metricDef, periods, filters) {
  var series = periods.map(function(p) {
    var r = metricDef.compute(p, filters);
    return { period: p, value: r ? r.value : null, note: r ? r.note : '' };
  });
  var latest = series[series.length - 1];
  var previous = series.length > 1 ? series[series.length - 2] : null;

  var lowerIsBetter = !!metricDef.lowerIsBetter || metricDef.format === 'days';
  var deltaHtml = previous ? _rmFormatDelta(latest.value, previous.value, metricDef.format, lowerIsBetter) : '';
  var spark = _rmSparkline(series);

  // "How is this calculated" info icon - a reviewer can see the exact
  // formula plus this period's own inputs without the card itself
  // carrying that much permanent text. Falls back to the live note alone
  // when a metric has no formula string yet, rather than showing nothing.
  var infoHtml = '';
  if (metricDef.formula || latest.note) {
    infoHtml = '<div class="relative inline-block group shrink-0">' +
      '<button type="button" class="text-slate-400 hover:text-indigo-600 transition-colors" tabindex="-1" aria-label="How this is calculated">' +
      '<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>' +
      '</button>' +
      '<div class="absolute left-0 top-full mt-1.5 hidden group-hover:block z-50 w-72 p-3 bg-slate-900 text-white text-sm rounded-xl shadow-2xl border border-slate-700 leading-snug pointer-events-none">' +
      '<div class="font-bold text-slate-200 mb-1.5">How this is calculated</div>' +
      (metricDef.formula ? '<div class="text-slate-300">' + escapeHtml(metricDef.formula) + '</div>' : '') +
      (latest.note ? '<div class="text-slate-400 mt-1.5 pt-1.5 border-t border-slate-700">This period: ' + escapeHtml(latest.note) + '</div>' : '') +
      '</div></div>';
  }

  return '<div class="py-2 border-t border-slate-100 first:border-t-0 first:pt-0">' +
    '<div class="flex items-center justify-between gap-3">' +
    '<div class="min-w-0">' +
    '<div class="flex items-center gap-1.5">' +
    '<span class="text-lg text-slate-500">' + escapeHtml(metricDef.label) + '</span>' +
    infoHtml +
    '</div>' +
    '<div class="text-4xl font-black text-slate-900">' + _rmFormatValue(latest.value, metricDef.format) + '</div>' +
    (deltaHtml ? '<div class="text-base text-slate-400">' + deltaHtml + '</div>' : '') +
    (latest.note ? '<div class="text-base text-slate-400 mt-0.5">' + latest.note + '</div>' : '') +
    '</div>' +
    (spark ? '<div class="shrink-0">' + spark + '</div>' : '') +
    '</div></div>';
}

// ============ Qualitative review checkpoints (no invented numbers, no fake trend) ============
var ROADMAP_QUALITATIVE_ITEMS = {
  accreditationProgress: { label: 'Accreditation Progress', cadence: 'Half-Yearly' },
  pilotGoNoGo: { label: 'Pilot Go/No-Go decision', cadence: 'Quarterly' },
  eventCalendar: { label: 'Event Calendar reviewed', cadence: 'Quarterly' },
  geographyReview: { label: 'Geography Review', cadence: 'Half-Yearly' },
  oemTierReview: { label: 'OEM Tier Review', cadence: 'Half-Yearly' },
  pricingReview: { label: 'Pricing Review', cadence: 'Half-Yearly' },
  wcModelRefresh: { label: 'Working Capital Model Refresh', cadence: 'Half-Yearly' },
  authorityMatrixReview: { label: 'Authority Matrix Review', cadence: 'Half-Yearly' },
  onboardingAudit: { label: 'New-Employee Onboarding Audit', cadence: 'Quarterly' },
  trainingImpactReview: { label: 'Training Impact vs Productivity Review', cadence: 'Half-Yearly' }
};

function _rmQualitativeHtml(key) {
  var all = window.RevOpsStore.getCollection('roadmapReviewChecklist') || [];
  var rec = all.find(function(r) { return r.id === key; });
  var reviewed = rec && rec.reviewed;
  var item = ROADMAP_QUALITATIVE_ITEMS[key];
  return '<div class="flex items-center justify-between gap-2 py-1.5 border-t border-slate-100 first:border-t-0 first:pt-0">' +
    '<div class="text-lg text-slate-600">' + escapeHtml(item.label) + '</div>' +
    '<button onclick="toggleRoadmapReviewed(\'' + key + '\')" class="shrink-0 px-2.5 py-1 rounded-lg text-base font-bold ' +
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

// ============ Data-completeness (Monthly view only - a current snapshot,
// not trended, since there's no historical per-period record of who
// filled in which field when) ============
function _rmCompletenessHtml(label, filled, total) {
  if (total === 0) return '<div class="text-base text-slate-400 mt-1">No Leads this month to check.</div>';
  var pct = Math.round((filled / total) * 100);
  var barClass = pct >= 80 ? 'bg-emerald-500' : (pct >= 50 ? 'bg-amber-500' : 'bg-rose-500');
  return '<div class="mt-1.5 pt-1.5 border-t border-slate-100">' +
    '<div class="flex items-center justify-between text-base text-slate-400 mb-0.5">' +
    '<span>' + escapeHtml(label) + ' entered</span><span>' + filled + ' / ' + total + ' (' + pct + '%)</span></div>' +
    '<div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ' + barClass + '" style="width:' + pct + '%"></div></div>' +
    '</div>';
}

// ============ Point definitions ============
// Each point returns { title, metrics: [{cadence,label,format,compute(period,filters)}],
// qualitative: [keys], completeness: html|null }. compute() must only read
// data inside [period.start, period.end) - that's what makes the trend
// honest (every point on the sparkline is a real, independently-computed
// historical value, not a single "now" number copy-pasted backwards).

function _rmPointDefs() {
  var _rmCompany = window.RevOpsStore.getSelectedCompany();
  var orders = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('orders') || [], _rmCompany);
  var invoices = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('invoices') || [], _rmCompany);
  var leads = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('leads') || [], _rmCompany);
  var quotations = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('quotations') || [], _rmCompany);
  var employees = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('employees') || [], _rmCompany);
  var activeEmployees = employees.filter(function(e) { return e.isActive !== false && e.employeeId !== 'E-001'; });

  function nonCancelledInvoices() { return invoices.filter(function(inv) { return inv.status !== 'Cancelled'; }); }

  return [
    // ---- Point 1: Nail down baseline & gap ----
    {
      title: 'Nail Down Baseline & Gap',
      metrics: [
        {
          cadence: 'Monthly', label: 'Revenue Run-Rate vs AOP', format: 'percent', formula: 'Actual revenue booked this month ÷ planned revenue (AOP) this month × 100',
          compute: function(period, filters) {
            if (!period.yearMonth) return null;
            var totalPlan = 0, totalActual = 0;
            activeEmployees.filter(function(e) { return _rmMatchesEmployee(e, filters); }).forEach(function(emp) {
              totalPlan += Number(window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, period.yearMonth).planValue) || 0;
              totalActual += window.RevOpsStore.getMonthlyPlanActuals(emp.employeeId, period.yearMonth).value || 0;
            });
            return { value: totalPlan > 0 ? (totalActual / totalPlan) * 100 : 0, note: formatINR(totalActual) + ' vs ' + formatINR(totalPlan) + ' planned' };
          }
        },
        {
          cadence: 'Quarterly', label: 'Trailing-12-Month Revenue', format: 'currency', formula: 'Sum of grandTotal on every non-cancelled invoice dated in the trailing 12 months',
          compute: function(period, filters) {
            var cutoff = new Date(period.end.getTime() - 365 * 86400000);
            var total = 0;
            nonCancelledInvoices().forEach(function(inv) {
              var d = _rmParseDate(inv.invoiceDate);
              if (!d || d < cutoff || d >= period.end) return;
              var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
              if (!_rmMatchesVertical(ord || inv, filters) || !_rmMatchesEmployee(ord || inv, filters)) return;
              total += Number(inv.grandTotal) || 0;
            });
            return { value: total, note: '12 months ending ' + period.label };
          }
        }
      ]
    },

    // ---- Point 2: AMC / Service annuity ----
    {
      title: 'AMC / Service Annuity',
      metrics: [
        {
          cadence: 'Weekly', label: 'Renewal Due Actioned', format: 'percent', formula: 'AMC contracts re-ordered before/at expiry ÷ AMC contracts expiring within 60 days × 100',
          compute: function(period) {
            var contracts = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('amcContracts') || [], _rmCompany);
            var amcOrders = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('amcOrders') || [], _rmCompany);
            var due = contracts.filter(function(c) {
              var end = _rmParseDate(c.endDate);
              if (!end) return false;
              var daysOut = Math.round((end - period.end) / 86400000);
              return daysOut >= 0 && daysOut <= 60;
            });
            if (due.length === 0) return { value: null, note: 'No renewals due this week' };
            var actioned = due.filter(function(c) {
              return amcOrders.some(function(o) { var s = _rmParseDate(o.startDate); return o.customerName === c.customerName && s && s > (_rmParseDate(c.endDate) || period.end); });
            });
            return { value: (actioned.length / due.length) * 100, note: actioned.length + ' / ' + due.length + ' contracts' };
          }
        },
        {
          cadence: 'Monthly', label: 'AMC Quote → Order Conversion', format: 'percent', formula: 'AMC Orders created this month ÷ AMC Quotations created this month × 100',
          compute: function(period) {
            var amcQuotes = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('amcQuotations') || [], _rmCompany);
            var amcOrders = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('amcOrders') || [], _rmCompany);
            var quotesIn = amcQuotes.filter(function(q) { return _rmInPeriod(q.createdDate, period); });
            var ordersIn = amcOrders.filter(function(o) { return _rmInPeriod(o.startDate, period); });
            return { value: quotesIn.length > 0 ? (ordersIn.length / quotesIn.length) * 100 : 0, note: ordersIn.length + ' orders from ' + quotesIn.length + ' quotes' };
          }
        },
        {
          cadence: 'Quarterly', label: 'Service Revenue % of Total', format: 'percent', formula: 'AMC invoiced value ÷ (Equipment invoiced value + AMC invoiced value) × 100',
          compute: function(period) {
            var amcInvoices = window.RevOpsStore.filterRecordsByCompany(window.RevOpsStore.getCollection('amcInvoices') || [], _rmCompany);
            var equip = nonCancelledInvoices().filter(function(i) { return _rmInPeriod(i.invoiceDate, period); }).reduce(function(s, i) { return s + (Number(i.grandTotal) || 0); }, 0);
            var service = amcInvoices.filter(function(i) { return _rmInPeriod(i.invoiceDate, period); }).reduce(function(s, i) { return s + (Number(i.grandTotal) || 0); }, 0);
            return { value: (equip + service) > 0 ? (service / (equip + service)) * 100 : 0, note: formatINR(service) + ' service of ' + formatINR(equip + service) };
          }
        }
      ],
      qualitative: ['accreditationProgress']
    },

    // ---- Point 3: Deepen key accounts ----
    {
      title: 'Deepen Key Accounts',
      metrics: [
        {
          cadence: 'Weekly', label: 'Follow-ups Logged', format: 'count', formula: 'Count of logged follow-up entries across all Leads, dated in this period',
          compute: function(period) {
            var count = 0;
            // loggedAt is what RevOpsStore.logFollowUp saves (this read only
            // f.timestamp, so it always showed 0 - fixed 2026-12-11).
            leads.forEach(function(l) { (l.followUpHistory || []).forEach(function(f) { if (_rmInPeriod(f.loggedAt || f.timestamp, period)) count++; }); });
            return { value: count, note: '' };
          }
        },
        {
          cadence: 'Monthly', label: 'Revenue Concentration (Top 10)', format: 'percent', formula: 'Invoiced value from the top 10 customers by revenue ÷ total invoiced value × 100',
          compute: function(period, filters) {
            var byCustomer = {};
            nonCancelledInvoices().forEach(function(inv) {
              if (!_rmInPeriod(inv.invoiceDate, period)) return;
              var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
              if (!_rmMatchesEmployee(ord || inv, filters) || !_rmMatchesVertical(ord || inv, filters)) return;
              var name = inv.customerName || 'Unknown';
              byCustomer[name] = (byCustomer[name] || 0) + (Number(inv.grandTotal) || 0);
            });
            var vals = Object.keys(byCustomer).map(function(k) { return byCustomer[k]; }).sort(function(a, b) { return b - a; });
            var total = vals.reduce(function(s, v) { return s + v; }, 0);
            var top10 = vals.slice(0, 10).reduce(function(s, v) { return s + v; }, 0);
            return { value: total > 0 ? (top10 / total) * 100 : 0, note: formatINR(top10) + ' of ' + formatINR(total) };
          }
        },
        {
          cadence: 'Quarterly', label: 'New Sites (distinct Customer+Site)', format: 'count', formula: 'Count of distinct Customer + Site/Plant Name combinations recorded this period',
          compute: function(period) {
            var sites = {};
            leads.concat(orders).forEach(function(r) {
              if (!r.siteOrPlantName) return;
              if (_rmInPeriod(r.createdDate || r.createdAt || r.poDate, period)) sites[r.customerName + '|' + r.siteOrPlantName] = true;
            });
            return { value: Object.keys(sites).length, note: '' };
          }
        }
      ],
      completeness: function(filters) {
        var ym = filters.yearMonth;
        var inMonth = leads.filter(function(l) { return window.RevOpsStore._dateInYearMonth(l.createdDate, ym) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
        var withSite = inMonth.filter(function(l) { return (l.siteOrPlantName || '').trim() !== ''; }).length;
        return _rmCompletenessHtml('Site/Plant Name', withSite, inMonth.length);
      }
    },

    // ---- Point 4: New geographies ----
    {
      title: 'New Geographies',
      metrics: [
        {
          cadence: 'Weekly', label: 'New Leads in a Target Cluster', format: 'count', formula: 'Count of Leads created this period with a Target Cluster filled in',
          compute: function(period, filters) {
            var n = leads.filter(function(l) { return (l.targetCluster || '').trim() !== '' && _rmInPeriod(l.createdAt || l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); }).length;
            return { value: n, note: '' };
          }
        },
        {
          cadence: 'Monthly', label: 'Active Leads & Value by Cluster', format: 'currency', formula: 'Sum of Estimated Value on Leads created this period that have a Target Cluster set',
          compute: function(period, filters) {
            var inMonth = leads.filter(function(l) { return (l.targetCluster || '').trim() !== '' && _rmInPeriod(l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
            var value = inMonth.reduce(function(s, l) { return s + (Number(l.estimatedValue) || 0); }, 0);
            var clusters = {};
            inMonth.forEach(function(l) { clusters[l.targetCluster] = true; });
            return { value: value, note: Object.keys(clusters).length + ' cluster(s), ' + inMonth.length + ' leads' };
          }
        }
      ],
      qualitative: ['pilotGoNoGo'],
      completeness: function(filters) {
        var ym = filters.yearMonth;
        var inMonth = leads.filter(function(l) { return window.RevOpsStore._dateInYearMonth(l.createdDate, ym) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
        var withCluster = inMonth.filter(function(l) { return (l.targetCluster || '').trim() !== ''; }).length;
        return _rmCompletenessHtml('Target Cluster', withCluster, inMonth.length);
      }
    },

    // ---- Point 5: Repeatable sales engine ----
    {
      title: 'Repeatable Sales Engine',
      metrics: [
        {
          cadence: 'Weekly', label: 'Team Avg Daily Productivity Score', format: 'percent', formula: 'Average of each employee\'s Ratified Daily Productivity Score (Attendance + DWM) for this month',
          compute: function(period, filters) {
            // A Weekly period carries no yearMonth, which left this Weekly
            // metric always blank - use the month the week ends in (2026-12-11).
            var lastDay = period.end ? new Date(period.end.getTime() - 86400000) : null;
            var ym = period.yearMonth || (lastDay ? lastDay.getFullYear() + '-' + String(lastDay.getMonth() + 1).padStart(2, '0') : null);
            if (!ym) return null;
            var attendance = window.RevOpsStore.getCollection('attendance') || [];
            var dwmActivities = window.RevOpsStore.getCollection('dwmActivities') || [];
            var rows = activeEmployees.filter(function(e) { return _rmMatchesEmployee(e, filters); }).map(function(emp) {
              return window.RevOpsStore.getProductivityForMonth(emp.employeeId, ym, attendance, dwmActivities);
            }).filter(function(r) { return r.daysScored > 0; });
            return { value: rows.length > 0 ? (rows.reduce(function(s, r) { return s + r.avgScore; }, 0) / rows.length) : 0, note: '' };
          }
        },
        {
          cadence: 'Monthly', label: 'Pipeline Coverage', format: 'percent', formula: 'Open pipeline value (Leads at or before Negotiation) ÷ this month’s planned revenue × 100',
          compute: function(period, filters) {
            if (!period.yearMonth) return null;
            var quotedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Quoted');
            var openPipeline = leads.filter(function(l) {
              var rank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf(l.stage || l.status);
              return rank >= 0 && rank < quotedRank + 2 && l.status !== 'Lost' && l.status !== 'Trashed' && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters);
            }).reduce(function(s, l) { return s + (Number(l.estimatedValue) || 0); }, 0);
            var plan = activeEmployees.filter(function(e) { return _rmMatchesEmployee(e, filters); }).reduce(function(s, emp) { return s + (Number(window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, period.yearMonth).planValue) || 0); }, 0);
            return { value: plan > 0 ? (openPipeline / plan) * 100 : 0, note: formatINR(openPipeline) + ' open pipeline' };
          }
        },
        {
          cadence: 'Quarterly', label: 'New-Hire Ramp Time', format: 'days', formula: 'Average days from Date of Joining to an employee’s first Order, for hires in this period',
          compute: function(period, filters) {
            var hires = employees.filter(function(e) { return e.dateOfJoining && _rmInPeriod(e.dateOfJoining, period) && _rmMatchesEmployee(e, filters); });
            var days = hires.map(function(emp) {
              var empOrders = orders.filter(function(o) { return o.employeeId === emp.employeeId || (Array.isArray(o.splits) && o.splits.some(function(s) { return s.employeeId === emp.employeeId; })); });
              empOrders.sort(function(a, b) { return new Date(a.poDate || a.createdAt || 0) - new Date(b.poDate || b.createdAt || 0); });
              if (!empOrders[0]) return null;
              var d = Math.round((new Date(empOrders[0].poDate || empOrders[0].createdAt) - new Date(emp.dateOfJoining)) / 86400000);
              return (isNaN(d) || d < 0) ? null : d;
            }).filter(function(d) { return d !== null; });
            return { value: days.length > 0 ? (days.reduce(function(s, d) { return s + d; }, 0) / days.length) : null, note: days.length + ' hire(s) this period' };
          }
        }
      ]
    },

    // ---- Point 6: Demand generation & brand ----
    {
      title: 'Demand Generation & Brand',
      metrics: [
        {
          cadence: 'Weekly', label: 'Inbound Leads', format: 'count', formula: 'Count of Leads created in this period',
          compute: function(period, filters) {
            return { value: leads.filter(function(l) { return _rmInPeriod(l.createdAt || l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); }).length, note: '' };
          }
        },
        {
          cadence: 'Monthly', label: 'Top Lead Source Share', format: 'percent', formula: 'Leads from the single most common Lead Source ÷ total Leads this period × 100',
          compute: function(period, filters) {
            var inMonth = leads.filter(function(l) { return _rmInPeriod(l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
            if (inMonth.length === 0) return { value: null, note: 'No Leads this period' };
            var bySource = {};
            inMonth.forEach(function(l) { var s = l.leadSource || 'Unspecified'; bySource[s] = (bySource[s] || 0) + 1; });
            var topSource = Object.keys(bySource).sort(function(a, b) { return bySource[b] - bySource[a]; })[0];
            return { value: (bySource[topSource] / inMonth.length) * 100, note: topSource + ': ' + bySource[topSource] + ' of ' + inMonth.length };
          }
        }
      ],
      qualitative: ['eventCalendar']
    },

    // ---- Point 7: Consultant network ----
    {
      title: 'Consultant Network (Steel, Cement, Copper, Aluminium, Zinc, Power)',
      metrics: [
        {
          cadence: 'Monthly', label: 'Consultant-Referred Revenue %', format: 'percent', formula: 'Invoiced value of Orders with a Referred By consultant set ÷ total invoiced value × 100',
          compute: function(period, filters) {
            var revFromConsultants = 0, totalRev = 0;
            nonCancelledInvoices().forEach(function(inv) {
              if (!_rmInPeriod(inv.invoiceDate, period)) return;
              var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
              if (!_rmMatchesEmployee(ord || inv, filters) || !_rmMatchesVertical(ord || inv, filters)) return;
              var val = Number(inv.grandTotal) || 0;
              totalRev += val;
              if (((ord && ord.referredBy) || '').trim() !== '') revFromConsultants += val;
            });
            return { value: totalRev > 0 ? (revFromConsultants / totalRev) * 100 : 0, note: formatINR(revFromConsultants) + ' of ' + formatINR(totalRev) };
          }
        },
        {
          cadence: 'Quarterly', label: 'Active Consultants Engaged', format: 'count', formula: 'Count of distinct Referred By consultant names on Leads created this period',
          compute: function(period, filters) {
            var names = {};
            leads.forEach(function(l) {
              if (!l.referredBy || l.referredBy.trim() === '') return;
              if (_rmInPeriod(l.createdAt || l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters)) names[l.referredBy.trim()] = true;
            });
            return { value: Object.keys(names).length, note: '' };
          }
        }
      ],
      completeness: function(filters) {
        var ym = filters.yearMonth;
        var inMonth = leads.filter(function(l) { return window.RevOpsStore._dateInYearMonth(l.createdDate, ym) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
        var withReferredBy = inMonth.filter(function(l) { return (l.referredBy || '').trim() !== ''; }).length;
        return _rmCompletenessHtml('Referred By', withReferredBy, inMonth.length);
      }
    },

    // ---- Point 8: Export revenue ----
    {
      title: 'Export Revenue',
      metrics: [
        {
          cadence: 'Monthly', label: 'Export Revenue %', format: 'percent', formula: 'Invoiced value in a non-INR currency ÷ total invoiced value × 100',
          compute: function(period, filters) {
            var exportRev = 0, totalRev = 0;
            nonCancelledInvoices().forEach(function(inv) {
              if (!_rmInPeriod(inv.invoiceDate, period)) return;
              var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
              if (!_rmMatchesEmployee(ord || inv, filters) || !_rmMatchesVertical(ord || inv, filters)) return;
              var val = Number(inv.grandTotal) || 0;
              totalRev += val;
              if (((ord && ord.currency) || inv.currency || 'INR') !== 'INR') exportRev += val;
            });
            var enquiries = leads.filter(function(l) { return _rmInPeriod(l.createdDate, period) && (l.currency || 'INR') !== 'INR' && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); }).length;
            return { value: totalRev > 0 ? (exportRev / totalRev) * 100 : 0, note: enquiries + ' export enquir(ies) this period' };
          }
        }
      ],
      qualitative: ['geographyReview']
    },

    // ---- Point 9: Product lines & OEM ----
    {
      title: 'Product Lines & OEM',
      metrics: [
        {
          cadence: 'Monthly', label: 'Top Vertical Revenue Share', format: 'percent', formula: 'Invoiced value of the single largest Vertical this period ÷ total invoiced value × 100',
          compute: function(period, filters) {
            var byVertical = {};
            nonCancelledInvoices().forEach(function(inv) {
              if (!_rmInPeriod(inv.invoiceDate, period)) return;
              var ord = inv.orderId ? orders.find(function(o) { return o.id === inv.orderId; }) : null;
              if (!_rmMatchesEmployee(ord || inv, filters)) return;
              var v = (ord && ord.vertical) || 'Unspecified';
              if (filters.vertical && v !== filters.vertical) return;
              byVertical[v] = (byVertical[v] || 0) + (Number(inv.grandTotal) || 0);
            });
            var vals = Object.keys(byVertical);
            if (vals.length === 0) return { value: null, note: 'No invoiced revenue this period' };
            var total = vals.reduce(function(s, k) { return s + byVertical[k]; }, 0);
            var top = vals.sort(function(a, b) { return byVertical[b] - byVertical[a]; })[0];
            return { value: total > 0 ? (byVertical[top] / total) * 100 : 0, note: top + ': ' + formatINR(byVertical[top]) };
          }
        }
      ],
      qualitative: ['oemTierReview']
    },

    // ---- Point 10: Pricing & margin discipline ----
    {
      title: 'Pricing & Margin Discipline',
      metrics: [
        {
          cadence: 'Weekly', label: 'Discount Compliance', format: 'percent', formula: 'Quotations with Overall Discount % at or below the approval threshold (15% default) ÷ total Quotations this period × 100',
          compute: function(period, filters) {
            var inPeriod = quotations.filter(function(q) { return _rmInPeriod(q.createdDate, period) && _rmMatchesEmployee(q, filters) && _rmMatchesVertical(q, filters); });
            if (inPeriod.length === 0) return { value: null, note: 'No Quotations this week' };
            var within = inPeriod.filter(function(q) { return (Number(q.overallDiscountPercent) || 0) <= (Number(q.approvalThreshold) || 15); }).length;
            return { value: (within / inPeriod.length) * 100, note: within + ' / ' + inPeriod.length };
          }
        },
        {
          cadence: 'Monthly', label: 'Realized Margin %', format: 'percent', formula: '(Order Value − BOM Cost) ÷ Order Value × 100, averaged across Orders whose Quotation items all matched a costed product',
          compute: function(period, filters) {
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
            orders.filter(function(o) { return _rmInPeriod(o.poDate, period) && _rmMatchesEmployee(o, filters) && _rmMatchesVertical(o, filters); }).forEach(function(o) {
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
            return { value: margins.length > 0 ? (margins.reduce(function(s, m) { return s + m; }, 0) / margins.length) : null, note: margins.length + ' Order(s) with a full BOM match' };
          }
        }
      ],
      qualitative: ['pricingReview']
    },

    // ---- Point 11: Working capital readiness ----
    {
      title: 'Working Capital Readiness',
      metrics: [
        {
          cadence: 'Weekly', label: 'Overdue Value', format: 'currency', lowerIsBetter: true, formula: 'Sum of Balance Due on invoices whose Due Date has passed and aren’t fully paid or cancelled',
          compute: function(period) {
            var overdue = invoices.filter(function(inv) {
              if (!inv.dueDate || inv.status === 'Fully Paid' || inv.status === 'Cancelled') return false;
              var due = _rmParseDate(inv.dueDate);
              return due && due < period.end && (Number(inv.balanceDue) || 0) > 1;
            });
            return { value: overdue.reduce(function(s, inv) { return s + (Number(inv.balanceDue) || 0); }, 0), note: overdue.length + ' invoice(s) overdue' };
          }
        },
        {
          cadence: 'Monthly', label: 'Days Sales Outstanding (DSO)', format: 'days', formula: 'Total unpaid Balance Due ÷ invoiced value this period × days in period',
          compute: function(period) {
            var creditSales = invoices.filter(function(inv) { return inv.status !== 'Cancelled' && _rmInPeriod(inv.invoiceDate, period); }).reduce(function(s, inv) { return s + (Number(inv.grandTotal) || 0); }, 0);
            var receivables = invoices.filter(function(inv) { return inv.status !== 'Cancelled' && inv.status !== 'Fully Paid'; }).reduce(function(s, inv) { return s + (Number(inv.balanceDue) || 0); }, 0);
            var daysInPeriod = Math.round((period.end - period.start) / 86400000);
            return { value: creditSales > 0 ? (receivables / creditSales) * daysInPeriod : null, note: '' };
          }
        }
      ],
      qualitative: ['wcModelRefresh']
    },

    // ---- Point 12: Management layer ----
    {
      title: 'Management Layer',
      metrics: [
        {
          cadence: 'Monthly', label: 'KRA/AOP % Met', format: 'percent', formula: 'Actual revenue this month ÷ planned revenue (AOP) this month × 100, team-wide',
          compute: function(period, filters) {
            if (!period.yearMonth) return null;
            var totalPlan = 0, totalActual = 0;
            activeEmployees.filter(function(e) { return _rmMatchesEmployee(e, filters); }).forEach(function(emp) {
              totalPlan += Number(window.RevOpsStore.getOrCreateMonthlyPlan(emp.employeeId, period.yearMonth).planValue) || 0;
              totalActual += window.RevOpsStore.getMonthlyPlanActuals(emp.employeeId, period.yearMonth).value || 0;
            });
            return { value: totalPlan > 0 ? (totalActual / totalPlan) * 100 : 0, note: '' };
          }
        },
        {
          cadence: 'Quarterly', label: 'Span of Control (avg direct reports)', format: 'count', formula: 'Total direct reports across all managers ÷ number of managers with at least one report (current org chart)',
          compute: function() {
            var allActive = employees.filter(function(e) { return e.isActive !== false; });
            var counts = {};
            allActive.forEach(function(e) { if (e.reportsTo) counts[e.reportsTo] = (counts[e.reportsTo] || 0) + 1; });
            var ids = Object.keys(counts);
            return { value: ids.length > 0 ? (ids.reduce(function(s, id) { return s + counts[id]; }, 0) / ids.length) : null, note: ids.length + ' manager(s) with a report - current org structure, not historical' };
          }
        }
      ],
      qualitative: ['authorityMatrixReview'],
      completeness: function() {
        var allActive = employees.filter(function(e) { return e.isActive !== false && e.employeeId !== 'E-001'; });
        var withReportsTo = allActive.filter(function(e) { return (e.reportsTo || '').trim() !== ''; }).length;
        return _rmCompletenessHtml('Reports To', withReportsTo, allActive.length);
      }
    },

    // ---- Point 13: ERP as operating backbone ----
    {
      title: 'ERP as Operating Backbone',
      metrics: [
        {
          cadence: 'Weekly', label: 'App Usage (active that week)', format: 'percent', formula: 'Employees active (lastActiveAt) in this week ÷ total active employees × 100',
          compute: function(period) {
            var allActive = employees.filter(function(e) { return e.isActive !== false; });
            var activity = window.RevOpsStore.getCollection('userActivity') || [];
            var activeCount = allActive.filter(function(e) {
              var a = activity.find(function(x) { return x.employeeId === e.employeeId; });
              var d = a && a.lastActiveAt ? _rmParseDate(a.lastActiveAt) : null;
              return d && d >= period.start && d < period.end;
            }).length;
            return { value: allActive.length > 0 ? (activeCount / allActive.length) * 100 : 0, note: activeCount + ' / ' + allActive.length + ' employees' };
          }
        },
        {
          cadence: 'Monthly', label: 'Deal-Chain Completion Rate', format: 'percent', formula: 'Leads reaching Won/closed ÷ Leads that reached Quoted or further this period × 100',
          compute: function(period, filters) {
            var quotedRank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf('Quoted');
            var pastQuoted = leads.filter(function(l) {
              var rank = window.RevOpsStore.LEAD_PIPELINE_STAGES.indexOf(l.stage || l.status);
              return rank >= quotedRank && _rmInPeriod(l.createdDate, period) && _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters);
            });
            if (pastQuoted.length === 0) return { value: null, note: 'No Leads reached Quoted this period' };
            var done = pastQuoted.filter(function(l) { return window.RevOpsStore.getDealChainNextStep('leads', l.id).step === 'done'; }).length;
            return { value: (done / pastQuoted.length) * 100, note: done + ' / ' + pastQuoted.length };
          }
        }
      ],
      qualitative: ['onboardingAudit']
    },

    // ---- Point 14: Training for Sales & HO support teams ----
    {
      title: 'Training for Sales & HO Support Teams',
      metrics: [
        {
          cadence: 'Monthly', label: 'Trainings vs 3/month benchmark', format: 'count', formula: 'Count of Training Log sessions dated in this month, vs a 3/month benchmark',
          compute: function(period) {
            var all = window.RevOpsStore.getCollection('trainingLog') || [];
            return { value: all.filter(function(t) { return _rmInPeriod(t.date, period); }).length, note: 'benchmark: 3' };
          }
        },
        {
          cadence: 'Monthly', label: 'Attendance/Completion Rate', format: 'percent', formula: 'Attendees logged across this period’s training sessions ÷ total eligible seats × 100',
          compute: function(period) {
            var all = (window.RevOpsStore.getCollection('trainingLog') || []).filter(function(t) { return _rmInPeriod(t.date, period); });
            if (all.length === 0) return { value: null, note: 'No sessions this period' };
            var attendeeSlots = 0, eligibleSlots = 0;
            all.forEach(function(t) { attendeeSlots += (t.attendeeEmployeeIds || []).length; eligibleSlots += Number(t.eligibleCount) || 0; });
            return { value: eligibleSlots > 0 ? (attendeeSlots / eligibleSlots) * 100 : 0, note: '' };
          }
        },
        {
          cadence: 'Quarterly', label: 'Topic Coverage (categories run)', format: 'count', formula: 'Count of distinct Training Log categories run in this period',
          compute: function(period) {
            var all = (window.RevOpsStore.getCollection('trainingLog') || []).filter(function(t) { return _rmInPeriod(t.date, period); });
            var cats = {};
            all.forEach(function(t) { cats[t.category || 'Uncategorized'] = true; });
            return { value: Object.keys(cats).length, note: Object.keys(cats).join(', ') };
          }
        }
      ],
      qualitative: ['trainingImpactReview']
    }
  ];
}

// ============ Key Scorecards strip (owner request 2026-12-11) ============
// Leads, follow-ups per won/lost lead, service tickets, days to resolve,
// and Parts / Service / AMC revenue - shown for whichever cadence is
// active (latest period + trend). Counted by the same RevOpsStore helpers
// the Executive Dashboard uses, so the two pages can never disagree.
function _rmKeyScorecardDefs() {
  var store = window.RevOpsStore;
  var company = store.getSelectedCompany();
  var leads = store.filterRecordsByCompany(store.getCollection('leads') || [], company);
  var quotations = store.getCollection('quotations') || [];
  var tickets = store.filterRecordsByCompany(store.getCollection('serviceTickets') || [], company);
  var revenueOrders = store.filterRecordsByCompany(store.getRevenueOrders(), company);
  function inP(period) { return function(d) { return _rmInPeriod(d, period); }; }
  function scopedLeads(filters) {
    return leads.filter(function(l) { return _rmMatchesEmployee(l, filters) && _rmMatchesVertical(l, filters); });
  }
  function scopedOrders(filters) {
    return revenueOrders.filter(function(o) { return _rmMatchesEmployee(o, filters) && _rmMatchesVertical(o, filters); });
  }
  function fmt1(v) { return v === null ? '—' : (Math.round(v * 10) / 10).toFixed(1); }
  function split(period, filters) { return store.getServiceRevenueSplit(scopedOrders(filters), inP(period)); }
  return [
    { label: 'Number of Leads', format: 'count', formula: 'Leads created in this period. Win rate = won ÷ (won + lost).',
      compute: function(period, filters) {
        var m = store.getLeadScorecardMetrics(scopedLeads(filters), quotations, inP(period));
        return { value: m.total, note: 'Open ' + m.open + ' · Won ' + m.won + ' · Lost ' + m.lost + ' · Win rate ' + (m.winRate === null ? '—' : Math.round(m.winRate) + '%') };
      } },
    { label: 'Avg Follow-ups – Won Leads', format: 'decimal', formula: 'For won leads created in this period: logged follow-ups on the lead + its quotations, averaged over leads with at least one logged follow-up.',
      compute: function(period, filters) {
        var m = store.getLeadScorecardMetrics(scopedLeads(filters), quotations, inP(period));
        return { value: m.avgFollowUpsWon, note: 'Based on ' + m.wonWithFollowUps + ' of ' + m.won + ' won leads · Lost leads: ' + fmt1(m.avgFollowUpsLost) };
      } },
    { label: 'Avg Follow-ups – Lost Leads', format: 'decimal', formula: 'Same as above, for lost leads.',
      compute: function(period, filters) {
        var m = store.getLeadScorecardMetrics(scopedLeads(filters), quotations, inP(period));
        return { value: m.avgFollowUpsLost, note: 'Based on ' + m.lostWithFollowUps + ' of ' + m.lost + ' lost leads' };
      } },
    { label: 'Service Tickets Raised', format: 'count', lowerIsBetter: true, formula: 'Service tickets created in this period.',
      compute: function(period) {
        var m = store.getServiceTicketScorecardMetrics(tickets, inP(period));
        return { value: m.raised, note: m.raisedStillOpen + ' of these still open' };
      } },
    { label: 'Avg Days to Resolve', format: 'days', formula: 'For tickets resolved/closed in this period: days from raised to resolved, averaged. Oldest open = age today of the oldest ticket still open.',
      compute: function(period) {
        var m = store.getServiceTicketScorecardMetrics(tickets, inP(period));
        return { value: m.avgDaysToResolve, note: m.resolvedCount + ' resolved' + (m.oldestOpenDays !== null ? ' · Oldest open today: ' + m.oldestOpenDays + ' days' : '') };
      } },
    { label: 'Parts Revenue', format: 'currency', formula: 'Booked Service and Parts orders marked "Parts", by PO date.',
      compute: function(period, filters) { var r = split(period, filters); return { value: r.Parts, note: r.unmarkedCount ? formatINR(r.Unmarked) + ' in ' + r.unmarkedCount + ' order(s) not yet marked Parts/Service' : '' }; } },
    { label: 'Service Revenue', format: 'currency', formula: 'Booked Service and Parts orders marked "Service", by PO date.',
      compute: function(period, filters) { return { value: split(period, filters).Service, note: '' }; } },
    { label: 'AMC Revenue', format: 'currency', formula: 'AMC Orders (amount before GST), by contract start date.',
      compute: function(period, filters) { return { value: split(period, filters).AMC, note: '' }; } }
  ];
}

function _rmRenderKeyScorecards(periods, filters) {
  var box = document.getElementById('roadmap-key-scorecards');
  if (!box) return;
  var tiles;
  try {
    tiles = _rmKeyScorecardDefs().map(function(def) {
      try {
        return '<div class="min-w-0">' + _rmStatTile(def, periods, filters) + '</div>';
      } catch (e) {
        console.warn('Key scorecard "' + def.label + '" failed:', e);
        return '<div class="text-base text-rose-500">' + escapeHtml(def.label) + ': could not compute</div>';
      }
    }).join('');
  } catch (e2) {
    tiles = '<div class="text-sm text-rose-600">Could not load key scorecards: ' + escapeHtml(String(e2.message || e2)) + '</div>';
  }
  var latest = periods[periods.length - 1];
  box.innerHTML = '<div class="text-base font-bold text-slate-400 uppercase tracking-wider">Key Scorecards</div>' +
    '<div class="text-2xl font-bold text-slate-900 mb-3">Leads, Service &amp; Revenue Split <span class="text-base font-semibold text-slate-400">— ' + escapeHtml(_rmActiveCadence) + ', ' + escapeHtml(latest ? latest.label : '') + '</span></div>' +
    '<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-3">' + tiles + '</div>';
}

// ============ Master render ============
function renderRoadmapDashboard() {
  var filters = _rmGetFilters();
  var container = document.getElementById('roadmap-cards-container');
  if (!container) return;

  var anchor = _rmAnchorDate(filters);
  var periodCount = ROADMAP_CADENCE_PERIOD_COUNT[_rmActiveCadence];
  var periods = _rmGeneratePeriods(_rmActiveCadence, anchor, periodCount);

  _rmRenderKeyScorecards(periods, filters);

  var pointDefs;
  try {
    pointDefs = _rmPointDefs();
  } catch (e) {
    container.innerHTML = '<div class="col-span-full text-sm text-rose-600">Could not load roadmap data: ' + escapeHtml(String(e.message || e)) + '</div>';
    return;
  }

  var cardsHtml = pointDefs.map(function(def, idx) {
    var pointNum = idx + 1;
    var cadenceMetrics = def.metrics.filter(function(m) { return m.cadence === _rmActiveCadence; });
    var cadenceQualitative = (def.qualitative || []).filter(function(key) { return ROADMAP_QUALITATIVE_ITEMS[key].cadence === _rmActiveCadence; });
    var showCompleteness = _rmActiveCadence === 'Monthly' && typeof def.completeness === 'function';

    if (cadenceMetrics.length === 0 && cadenceQualitative.length === 0 && !showCompleteness) return '';

    var metricsHtml = cadenceMetrics.map(function(m) {
      try {
        return _rmStatTile(m, periods, filters);
      } catch (e) {
        console.warn('Focus Point ' + pointNum + ' metric "' + m.label + '" failed:', e);
        return '<div class="text-base text-rose-500 py-1">' + escapeHtml(m.label) + ': could not compute</div>';
      }
    }).join('');

    var qualitativeHtml = cadenceQualitative.map(function(key) { return _rmQualitativeHtml(key); }).join('');
    var completenessHtml = showCompleteness ? def.completeness(filters) : '';

    // A thick, distinct accent per card (cycled, since the 14 points have
    // no inherent theme color of their own) instead of a barely-visible
    // 1px slate-200 hairline - each card reads clearly on its own.
    var borderPalette = ['border-indigo-600', 'border-blue-600', 'border-emerald-600', 'border-purple-600', 'border-amber-600', 'border-rose-600', 'border-teal-600'];
    var borderColor = borderPalette[idx % borderPalette.length];

    return '<div class="bg-white p-5 rounded-2xl shadow-xs border-4 ' + borderColor + '">' +
      '<div class="text-base font-bold text-slate-400 uppercase tracking-wider">Focus Point ' + pointNum + '</div>' +
      '<div class="text-2xl font-bold text-slate-900 mb-1">' + escapeHtml(def.title) + '</div>' +
      metricsHtml +
      (qualitativeHtml ? '<div class="mt-1">' + qualitativeHtml + '</div>' : '') +
      completenessHtml +
      '</div>';
  }).join('');

  container.innerHTML = cardsHtml || '<div class="col-span-full text-center text-slate-400 text-sm py-10">No ' + _rmActiveCadence.toLowerCase() + ' metrics to show for this selection.</div>';
}
