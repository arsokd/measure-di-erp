// js/tour-report.js - Tour Report for outstation travel (owner/Director
// request, 2026-12-16).
//
// Rules:
// - Every OUTSTATION travel claim (expenses record, category 'Travelling',
//   tripType 'Outstation') needs a Tour Report. Until it is written the
//   claim stays at status 'Tour Report Pending' and never reaches the
//   Reporting Manager (and is never auto-approved either).
// - Writing the report releases the claim to the status it would have had:
//   'Pending Manager Approval' if it needs sign-off (policyExceeded), else
//   'Approved' - the same rule as before this feature.
// - The report is stored ON the claim itself (exp.tourReport), so no new
//   Firestore collection / rules deploy is needed, and it syncs with the
//   claim.
// - Memory aid: getVisitsForCustomer(name) finds every past visit to a
//   customer, shown on the Lead form and in the "Tour Reports" search.
(function () {
  'use strict';

  var STATUS_PENDING = 'Tour Report Pending';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function store() { return window.RevOpsStore; }
  function expenses() { return (store() && store().getCollection('expenses')) || []; }
  function findExp(id) { return expenses().find(function (e) { return e.id === id; }); }
  function myEmpId() { return localStorage.getItem('employeeId') || ''; }
  function isAdminLike() {
    return !!(window.isLeadershipOrAdmin && window.isLeadershipOrAdmin());
  }

  function isOutstation(exp) { return !!(exp && exp.category === 'Travelling' && exp.tripType === 'Outstation'); }
  function hasReport(exp) { return !!(exp && exp.tourReport && exp.tourReport.submittedAt); }
  function needsReport(exp) { return isOutstation(exp) && !hasReport(exp); }

  // Status a travel claim should have, given whether it needs sign-off.
  function statusFor(exp, baseStatus) {
    if (needsReport(exp)) return STATUS_PENDING;
    return baseStatus;
  }
  function releasedStatus(exp) {
    return exp && exp.policyExceeded ? 'Pending Manager Approval' : 'Approved';
  }

  function canWrite(exp) {
    if (!exp) return false;
    // Once the claim is approved, only an admin can still change the report.
    if (exp.status === 'Approved' && hasReport(exp) && !isAdminLike()) return false;
    return (exp.employeeId && exp.employeeId === myEmpId()) || isAdminLike();
  }

  function parseTrip(exp) {
    var m = (exp.remarks || '').match(/^Travel Claim: ([\s\S]*) \((\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})\)/);
    return {
      places: exp.tripPlaces || (m ? m[1] : ''),
      startDate: exp.tripStartDate || (m ? m[2] : ''),
      endDate: exp.tripEndDate || (m ? m[3] : '')
    };
  }

  function customerNames() {
    var names = {};
    ((store() && store().getCollection('leads')) || []).forEach(function (l) { if (l && l.customerName) names[l.customerName.trim()] = 1; });
    ((store() && store().getCollection('clientsMaster')) || []).forEach(function (c) { var n = c && (c.clientName || c.name); if (n) names[String(n).trim()] = 1; });
    return Object.keys(names).sort();
  }

  function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  // Every past visit to this customer, newest first.
  function getVisitsForCustomer(name) {
    var target = normName(name);
    if (!target) return [];
    var out = [];
    expenses().forEach(function (exp) {
      if (!hasReport(exp)) return;
      (exp.tourReport.visits || []).forEach(function (v) {
        var n = normName(v.customerName);
        if (!n) return;
        if (n === target || n.indexOf(target) !== -1 || target.indexOf(n) !== -1) {
          out.push(Object.assign({ employeeName: exp.payee || exp.employeeId, voucherNo: exp.voucherNo, expenseId: exp.id }, v));
        }
      });
    });
    out.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    return out;
  }

  function visitCardHtml(v) {
    return '<div class="p-2.5 bg-white border border-slate-200 rounded-lg text-[11px] space-y-0.5">' +
      '<div class="flex justify-between gap-2"><span class="font-bold text-slate-800">' + esc(v.customerName) + (v.place ? ' &middot; ' + esc(v.place) : '') + '</span>' +
      '<span class="text-slate-500 shrink-0">' + esc(v.date || '') + ' &middot; ' + esc(v.employeeName || '') + '</span></div>' +
      (v.personMet ? '<div><span class="text-slate-500">Met:</span> ' + esc(v.personMet) + '</div>' : '') +
      (v.purpose ? '<div><span class="text-slate-500">Purpose:</span> ' + esc(v.purpose) + '</div>' : '') +
      (v.discussion ? '<div><span class="text-slate-500">Discussion / outcome:</span> ' + esc(v.discussion) + '</div>' : '') +
      (v.nextAction ? '<div class="text-indigo-700"><span class="text-slate-500">Next action:</span> ' + esc(v.nextAction) + (v.nextActionDate ? ' (by ' + esc(v.nextActionDate) + ')' : '') + '</div>' : '') +
      '</div>';
  }

  // Small "Past visits" box for a customer (Lead form etc). Empty string
  // when there are none.
  function renderVisitHistoryHtml(name) {
    var visits = getVisitsForCustomer(name);
    if (!visits.length) return '';
    return '<div class="p-3 bg-sky-50 border border-sky-200 rounded-xl space-y-2">' +
      '<div class="text-xs font-extrabold text-sky-900">📍 Past visits to this customer (' + visits.length + ') - from Tour Reports</div>' +
      visits.slice(0, 5).map(visitCardHtml).join('') +
      (visits.length > 5 ? '<div class="text-[11px] text-sky-800">Older visits: Expenses &rarr; Tour Reports &rarr; search this customer.</div>' : '') +
      '</div>';
  }

  // ---------- Editor modal ----------
  var editingId = null;
  var visitRows = [];

  function blankVisit(date) {
    return { date: date || '', customerName: '', place: '', personMet: '', purpose: '', discussion: '', nextAction: '', nextActionDate: '' };
  }

  function ensureModal() {
    var m = document.getElementById('tour-report-modal');
    if (m) return m;
    m = document.createElement('div');
    m.id = 'tour-report-modal';
    m.className = 'hidden fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-3';
    m.innerHTML =
      '<div class="bg-white w-full max-w-4xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col">' +
      '  <div class="px-5 py-3 bg-sky-900 text-white flex items-center justify-between">' +
      '    <div><h3 class="text-sm font-extrabold" id="tr-title">Tour Report</h3><p class="text-[11px] text-sky-200" id="tr-subtitle"></p></div>' +
      '    <button type="button" onclick="TourReport.close()" class="text-sky-200 hover:text-white text-xl font-bold">&times;</button>' +
      '  </div>' +
      '  <div class="p-5 space-y-4 overflow-y-auto flex-1" id="tr-body"></div>' +
      '  <div class="px-5 py-3 border-t border-slate-200 flex justify-end gap-2" id="tr-footer"></div>' +
      '</div>';
    document.body.appendChild(m);
    return m;
  }

  function inputHtml(idx, key, label, type, placeholder, readOnly, listId) {
    var val = visitRows[idx][key] || '';
    var common = ' class="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs" ' +
      (readOnly ? 'disabled ' : 'oninput="TourReport._set(' + idx + ',\'' + key + '\',this.value)" ');
    if (type === 'textarea') {
      return '<div><label class="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">' + label + '</label>' +
        '<textarea rows="2" placeholder="' + esc(placeholder || '') + '"' + common + '>' + esc(val) + '</textarea></div>';
    }
    return '<div><label class="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">' + label + '</label>' +
      '<input type="' + type + '" value="' + esc(val) + '" placeholder="' + esc(placeholder || '') + '"' + (listId ? ' list="' + listId + '"' : '') + common + '/></div>';
  }

  function renderBody(readOnly) {
    var exp = findExp(editingId);
    if (!exp) return;
    var trip = parseTrip(exp);
    var rep = exp.tourReport || {};
    var body = document.getElementById('tr-body');
    var names = customerNames();
    var html = '';
    html += '<datalist id="tr-customer-list">' + names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
    html += '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] p-3 bg-slate-50 border border-slate-200 rounded-xl">' +
      '<div><span class="text-slate-500 block">Employee</span><b>' + esc(exp.payee || exp.employeeId) + '</b></div>' +
      '<div><span class="text-slate-500 block">Travel claim</span><b>' + esc(exp.voucherNo || exp.id) + '</b></div>' +
      '<div><span class="text-slate-500 block">Dates</span><b>' + esc(trip.startDate) + ' &rarr; ' + esc(trip.endDate) + '</b></div>' +
      '<div><span class="text-slate-500 block">Route</span><b>' + esc(trip.places) + '</b></div>' +
      '</div>';
    if (!readOnly) {
      html += '<p class="text-[11px] text-slate-600">Add one entry for <b>each customer / site you visited</b>. This becomes the memory for the next visit to the same customer, so write what was discussed and what was promised.</p>';
    }
    visitRows.forEach(function (v, idx) {
      html += '<div class="p-3 border border-sky-200 rounded-xl space-y-2 bg-sky-50/40">' +
        '<div class="flex items-center justify-between"><span class="text-xs font-extrabold text-sky-900">Visit ' + (idx + 1) + '</span>' +
        (!readOnly && visitRows.length > 1 ? '<button type="button" onclick="TourReport._removeVisit(' + idx + ')" class="text-[11px] text-rose-600 font-bold">Remove</button>' : '') + '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-4 gap-2">' +
        inputHtml(idx, 'date', 'Date *', 'date', '', readOnly) +
        '<div class="sm:col-span-2">' + inputHtml(idx, 'customerName', 'Customer / Company *', 'text', 'e.g. Lloyds Metals and Energy Ltd', readOnly, 'tr-customer-list') + '</div>' +
        inputHtml(idx, 'place', 'Place / Plant', 'text', 'e.g. Ghugus works', readOnly) +
        '</div>' +
        '<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">' +
        inputHtml(idx, 'personMet', 'Person met (name & designation)', 'text', 'e.g. Mr. Rao, DGM Purchase', readOnly) +
        inputHtml(idx, 'purpose', 'Purpose of visit *', 'text', 'e.g. Technical presentation / service call', readOnly) +
        '</div>' +
        inputHtml(idx, 'discussion', 'Discussion & outcome *', 'textarea', 'What was discussed, decided, customer concerns, competitor info', readOnly) +
        '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2"><div class="sm:col-span-2">' +
        inputHtml(idx, 'nextAction', 'Next action', 'text', 'e.g. Send revised offer with 2 load cells', readOnly) + '</div>' +
        inputHtml(idx, 'nextActionDate', 'Next action by', 'date', '', readOnly) +
        '</div></div>';
    });
    if (!readOnly) {
      html += '<button type="button" onclick="TourReport._addVisit()" class="px-3 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 font-bold text-xs rounded-lg">+ Add another visit</button>';
    }
    html += '<div><label class="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">Overall trip summary / remarks</label>' +
      '<textarea id="tr-summary" rows="2" ' + (readOnly ? 'disabled ' : '') + 'class="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs" placeholder="Overall result of the trip, leads generated, issues for management">' + esc(rep.summary || '') + '</textarea></div>';
    if (rep.submittedAt) {
      html += '<p class="text-[10px] text-slate-500">Submitted by ' + esc(rep.submittedByName || '') + ' on ' + esc(String(rep.submittedAt).slice(0, 10)) + (rep.updatedAt ? ' &middot; last changed ' + esc(String(rep.updatedAt).slice(0, 10)) : '') + '</p>';
    }
    body.innerHTML = html;

    var footer = document.getElementById('tr-footer');
    footer.innerHTML = '<button type="button" onclick="TourReport.close()" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg">' + (readOnly ? 'Close' : 'Cancel') + '</button>' +
      (readOnly ? '' : '<button type="button" onclick="TourReport.save()" class="px-4 py-2 bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs rounded-lg">Submit Tour Report</button>');
  }

  function openEditor(expId) {
    var exp = findExp(expId);
    if (!exp) { alert('Travel claim not found.'); return; }
    editingId = expId;
    var readOnly = !canWrite(exp);
    var trip = parseTrip(exp);
    var rep = exp.tourReport || {};
    visitRows = (rep.visits && rep.visits.length) ? JSON.parse(JSON.stringify(rep.visits)) : [Object.assign(blankVisit(trip.startDate), { customerName: exp.clientName || '' })];
    var m = ensureModal();
    document.getElementById('tr-title').innerText = (hasReport(exp) ? 'Tour Report' : 'Write Tour Report') + ' - ' + (exp.voucherNo || exp.id);
    document.getElementById('tr-subtitle').innerText = readOnly
      ? 'View only'
      : (exp.status === STATUS_PENDING ? 'Required: this claim goes to your Reporting Manager only after this report is submitted.' : 'You can update this report until the claim is approved.');
    renderBody(readOnly);
    m.classList.remove('hidden');
  }

  function close() {
    var m = document.getElementById('tour-report-modal');
    if (m) m.classList.add('hidden');
    editingId = null;
  }

  function save() {
    var exp = findExp(editingId);
    if (!exp) return;
    if (!canWrite(exp)) { alert('Only the traveller (or an Admin) can write this Tour Report.'); return; }
    var visits = visitRows.map(function (v) {
      var o = {};
      Object.keys(blankVisit()).forEach(function (k) { o[k] = String(v[k] || '').trim(); });
      return o;
    }).filter(function (v) { return v.customerName || v.purpose || v.discussion; });
    if (!visits.length) { alert('Please add at least one visit.'); return; }
    for (var i = 0; i < visits.length; i++) {
      var v = visits[i];
      if (!v.date || !v.customerName || !v.purpose || !v.discussion) {
        alert('Visit ' + (i + 1) + ': please fill Date, Customer, Purpose and Discussion & outcome.');
        return;
      }
    }
    var now = new Date().toISOString();
    var prev = exp.tourReport || {};
    var report = {
      visits: visits,
      summary: (document.getElementById('tr-summary').value || '').trim(),
      submittedAt: prev.submittedAt || now,
      submittedBy: prev.submittedBy || myEmpId(),
      submittedByName: prev.submittedByName || localStorage.getItem('userName') || '',
      updatedAt: prev.submittedAt ? now : ''
    };
    var updates = { tourReport: report };
    var released = false;
    if (exp.status === STATUS_PENDING) {
      updates.status = releasedStatus(exp);
      released = true;
    }
    store().updateItem('expenses', exp.id, updates);
    close();
    if (typeof window.renderExpensesTable === 'function') window.renderExpensesTable();
    if (released) {
      alert('✅ Tour Report submitted.\n\nTravel claim ' + (exp.voucherNo || exp.id) + ' is now ' +
        (updates.status === 'Approved' ? 'approved (within the ₹15,000 policy limit).' : 'sent to your Reporting Manager for approval.'));
    } else {
      alert('✅ Tour Report saved.');
    }
  }

  // ---------- Search / list of all reports ----------
  function openList() {
    var m = ensureModal();
    editingId = null;
    document.getElementById('tr-title').innerText = 'Tour Reports - visit history';
    document.getElementById('tr-subtitle').innerText = 'Search a customer to read what happened on earlier visits.';
    document.getElementById('tr-body').innerHTML =
      '<input type="text" id="tr-search" oninput="TourReport._renderList()" placeholder="Search customer, place, employee..." class="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs" />' +
      '<div id="tr-pending-box"></div><div id="tr-list" class="space-y-2"></div>';
    document.getElementById('tr-footer').innerHTML = '<button type="button" onclick="TourReport.close()" class="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg">Close</button>';
    m.classList.remove('hidden');
    renderList();
  }

  function renderList() {
    var q = normName((document.getElementById('tr-search') || {}).value || '');
    var visits = [];
    expenses().forEach(function (exp) {
      if (!hasReport(exp)) return;
      (exp.tourReport.visits || []).forEach(function (v) {
        visits.push(Object.assign({ employeeName: exp.payee || exp.employeeId, voucherNo: exp.voucherNo }, v));
      });
    });
    if (q) {
      visits = visits.filter(function (v) {
        return normName([v.customerName, v.place, v.employeeName, v.personMet, v.purpose, v.discussion].join(' ')).indexOf(q) !== -1;
      });
    }
    visits.sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    var pending = expenses().filter(function (e) {
      return e.status === STATUS_PENDING && (e.employeeId === myEmpId() || isAdminLike());
    });
    var pBox = document.getElementById('tr-pending-box');
    if (pBox) {
      pBox.innerHTML = pending.length
        ? '<div class="p-3 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-900 space-y-1"><b>Tour Reports still to write (' + pending.length + '):</b> ' +
          pending.map(function (e) { return '<button type="button" onclick="TourReport.openEditor(\'' + esc(e.id) + '\')" class="underline font-bold mr-2">' + esc(e.voucherNo || e.id) + ' (' + esc(e.payee || '') + ')</button>'; }).join('') + '</div>'
        : '';
    }
    var list = document.getElementById('tr-list');
    if (list) list.innerHTML = visits.length ? visits.slice(0, 200).map(visitCardHtml).join('') : '<p class="text-xs text-slate-400 text-center py-6">No tour report visits found.</p>';
  }

  window.TourReport = {
    STATUS_PENDING: STATUS_PENDING,
    isOutstation: isOutstation,
    hasReport: hasReport,
    needsReport: needsReport,
    statusFor: statusFor,
    releasedStatus: releasedStatus,
    canWrite: canWrite,
    getVisitsForCustomer: getVisitsForCustomer,
    renderVisitHistoryHtml: renderVisitHistoryHtml,
    openEditor: openEditor,
    openList: openList,
    close: close,
    save: save,
    _renderList: renderList,
    _set: function (idx, key, val) { if (visitRows[idx]) visitRows[idx][key] = val; },
    _addVisit: function () {
      var last = visitRows[visitRows.length - 1];
      visitRows.push(blankVisit(last ? last.date : ''));
      renderBody(false);
    },
    _removeVisit: function (idx) { visitRows.splice(idx, 1); renderBody(false); }
  };
})();
