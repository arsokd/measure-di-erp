// js/training-log.js - Training Log (Focus Point 14 of the 100 Cr Roadmap)
// Every structured training session for Sales and HO support teams -
// benchmark is 3 sessions a month, minimum 1.5 hours each, spanning a real
// mix of topics across the quarter. Attendance here is recorded as a
// single "attended and completed" tick per person, rather than two
// separate states - whoever ticks a name off is vouching they sat through
// the whole session, which is what the Attendance/Completion Rate metric
// actually measures.

document.addEventListener('DOMContentLoaded', function() {
  if (checkAuth(['super_admin', 'admin', 'manager', 'staff'])) {
    initTrainingLogPage();
  }
});

function canManageTraining() {
  var role = localStorage.getItem('userRole');
  return role === 'super_admin' || role === 'admin' || role === 'manager';
}

function initTrainingLogPage() {
  var addBtnWrap = document.getElementById('training-add-btn-wrap');
  if (addBtnWrap && !canManageTraining()) {
    addBtnWrap.innerHTML = '<p class="text-[10px] text-slate-500">Only Admin/Super Admin/Manager can log a new session.</p>';
  }
  window.RevOpsStore.populateCompanySelect('training-company-filter');
  renderTrainingStats();
  renderTrainingTable();
}

function openTrainingModal(docId) {
  if (!canManageTraining()) {
    alert("Only Admin/Super Admin/Manager can log or edit a training session.");
    return;
  }

  populateTrainingFacilitatorDropdown();
  renderTrainingAttendeesChecklist(docId ? null : []);
  document.getElementById('training-form').reset();
  document.getElementById('training-doc-id').value = '';

  if (docId) {
    var items = window.RevOpsStore.getCollection('trainingLog') || [];
    var rec = items.find(function(it) { return it.id === docId; });
    if (!rec) return;
    document.getElementById('training-modal-title').innerText = 'Edit Training Session';
    document.getElementById('training-doc-id').value = rec.id;
    document.getElementById('inp-training-topic').value = rec.topic || '';
    document.getElementById('inp-training-date').value = rec.date || '';
    document.getElementById('inp-training-duration').value = rec.durationHours || '';
    document.getElementById('inp-training-category').value = rec.category || 'Product / Technical Knowledge';
    document.getElementById('inp-training-facilitator').value = rec.facilitatorEmployeeId || '';
    document.getElementById('inp-training-notes').value = rec.notes || '';
    renderTrainingAttendeesChecklist(rec.attendeeEmployeeIds || []);
  } else {
    document.getElementById('training-modal-title').innerText = 'Log Training Session';
    document.getElementById('inp-training-date').value = getLocalTodayISO();
    document.getElementById('inp-training-duration').value = 1.5;
  }

  document.getElementById('training-modal').classList.remove('hidden');
}
window.openTrainingModal = openTrainingModal;

function closeTrainingModal() {
  document.getElementById('training-modal').classList.add('hidden');
}
window.closeTrainingModal = closeTrainingModal;

function editTrainingSession(docId) {
  openTrainingModal(docId);
}
window.editTrainingSession = editTrainingSession;

function populateTrainingFacilitatorDropdown() {
  var employees = window.RevOpsStore.getCollection('employees') || [];
  var select = document.getElementById('inp-training-facilitator');
  select.innerHTML = employees.map(function(e) {
    return '<option value="' + escapeHtml(e.employeeId) + '">' + escapeHtml(e.fullName) + ' (' + escapeHtml(e.employeeId) + ')</option>';
  }).join('');
}

function renderTrainingAttendeesChecklist(checkedEmployeeIds) {
  var employees = window.RevOpsStore.getCollection('employees') || [];
  var checked = Array.isArray(checkedEmployeeIds) ? checkedEmployeeIds : [];
  var container = document.getElementById('training-attendees-list');
  container.innerHTML = employees.map(function(e) {
    var isChecked = checked.indexOf(e.employeeId) !== -1;
    return '<label class="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">' +
      '<input type="checkbox" class="training-attendee-checkbox rounded text-indigo-500" value="' + escapeHtml(e.employeeId) + '" ' + (isChecked ? 'checked' : '') + ' />' +
      '<span>' + escapeHtml(e.fullName) + ' (' + escapeHtml(e.employeeId) + ')</span>' +
      '</label>';
  }).join('') || '<p class="text-xs text-slate-500">No employees on file yet.</p>';
}

function getCheckedAttendeeIds() {
  return Array.from(document.querySelectorAll('.training-attendee-checkbox:checked')).map(function(cb) { return cb.value; });
}

function handleSaveTraining(e) {
  e.preventDefault();
  if (!canManageTraining()) {
    alert("Only Admin/Super Admin/Manager can save a training session.");
    return;
  }

  var docId = document.getElementById('training-doc-id').value;
  var items = window.RevOpsStore.getCollection('trainingLog') || [];
  var existing = docId ? items.find(function(it) { return it.id === docId; }) : null;

  var employees = window.RevOpsStore.getCollection('employees') || [];
  var facilitatorId = document.getElementById('inp-training-facilitator').value;
  var facilitatorEmp = employees.find(function(e) { return e.employeeId === facilitatorId; });

  var attendeeIds = getCheckedAttendeeIds();
  if (attendeeIds.length === 0) {
    alert("Please tick at least one attendee who completed this session.");
    return;
  }

  var record = {
    id: docId || ('train_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4)),
    topic: document.getElementById('inp-training-topic').value.trim(),
    date: document.getElementById('inp-training-date').value,
    durationHours: Number(document.getElementById('inp-training-duration').value) || 0,
    category: document.getElementById('inp-training-category').value,
    facilitatorEmployeeId: facilitatorId,
    facilitatorName: facilitatorEmp ? facilitatorEmp.fullName : facilitatorId,
    attendeeEmployeeIds: attendeeIds,
    // Total eligible team members at the moment this session was logged -
    // the Attendance/Completion Rate denominator (attendeeEmployeeIds.length
    // / eligibleCount), frozen at save time so a later hire/leaver never
    // silently rewrites the historical rate for a past session.
    eligibleCount: employees.length,
    notes: document.getElementById('inp-training-notes').value.trim(),
    createdAt: existing ? existing.createdAt : new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  window.RevOpsStore.saveRecord('trainingLog', record);

  if (window.RevOpsStore.logAudit) {
    window.RevOpsStore.logAudit('Training Log', record.id, docId ? 'UPDATE' : 'CREATE', (docId ? 'Updated' : 'Logged') + ' training session: "' + record.topic + '"', existing || null, record);
  }

  closeTrainingModal();
  renderTrainingStats();
  renderTrainingTable();
}
window.handleSaveTraining = handleSaveTraining;

function deleteTrainingSession(docId) {
  if (!canManageTraining()) {
    alert('Only Admin/Super Admin/Manager can delete a training session.');
    return;
  }
  if (!confirm('Delete this training session permanently? This cannot be undone.')) return;

  var items = window.RevOpsStore.getCollection('trainingLog') || [];
  var rec = items.find(function(it) { return it.id === docId; });
  var filtered = items.filter(function(it) { return it.id !== docId; });
  window.RevOpsStore.saveCollection('trainingLog', filtered);
  if (window.RevOpsStore.isFirebaseAvailable && window.RevOpsStore.isFirebaseAvailable() && window.db) {
    window.db.collection('trainingLog').doc(docId).delete().catch(function(err) {
      console.warn('Could not delete training session from Firestore:', err);
      window.RevOpsStore.showSyncWarningBanner && window.RevOpsStore.showSyncWarningBanner("Deleted locally, but this training session may still exist on the server - please check shortly.");
    });
  }
  if (window.RevOpsStore.logAudit && rec) {
    window.RevOpsStore.logAudit('Training Log', rec.id, 'DELETE', 'Deleted training session: "' + rec.topic + '"', rec, null);
  }
  renderTrainingStats();
  renderTrainingTable();
}
window.deleteTrainingSession = deleteTrainingSession;

function _trainingCurrentYearMonth() {
  var d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}

function _trainingCurrentQuarterStart() {
  var d = new Date();
  var qStartMonth = Math.floor(d.getMonth() / 3) * 3;
  return new Date(d.getFullYear(), qStartMonth, 1);
}

function renderTrainingStats() {
  var all = window.RevOpsStore.filterRecordsByAnyAttendeeCompany(window.RevOpsStore.getCollection('trainingLog') || [], window.RevOpsStore.getSelectedCompany(), 'attendeeEmployeeIds');
  var currentYm = _trainingCurrentYearMonth();

  var thisMonthSessions = all.filter(function(t) { return (t.date || '').indexOf(currentYm) === 0; });
  document.getElementById('stat-month-vs-benchmark').innerText = thisMonthSessions.length + ' / 3';

  var totalAttendeeSlots = 0, totalEligibleSlots = 0;
  all.forEach(function(t) {
    totalAttendeeSlots += (t.attendeeEmployeeIds || []).length;
    totalEligibleSlots += Number(t.eligibleCount) || 0;
  });
  var attendanceRate = totalEligibleSlots > 0 ? Math.round((totalAttendeeSlots / totalEligibleSlots) * 100) : 0;
  document.getElementById('stat-attendance-rate').innerText = attendanceRate + '%';

  var quarterStart = _trainingCurrentQuarterStart();
  var thisQuarterSessions = all.filter(function(t) {
    var d = new Date(t.date);
    return !isNaN(d.getTime()) && d >= quarterStart;
  });
  var byCategory = {};
  thisQuarterSessions.forEach(function(t) {
    var cat = t.category || 'Uncategorized';
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  });
  var mixHtml = Object.keys(byCategory).map(function(cat) {
    return escapeHtml(cat) + ': ' + byCategory[cat];
  }).join('<br>');
  document.getElementById('stat-topic-mix').innerHTML = mixHtml || 'No sessions logged yet';

  document.getElementById('stat-total-sessions').innerText = all.length;
}

function renderTrainingTable() {
  var all = window.RevOpsStore.filterRecordsByAnyAttendeeCompany(window.RevOpsStore.getCollection('trainingLog') || [], window.RevOpsStore.getSelectedCompany(), 'attendeeEmployeeIds');
  var searchQuery = (document.getElementById('inp-training-search').value || '').toLowerCase().trim();
  var categoryFilter = document.getElementById('training-category-filter').value;

  var filtered = all.filter(function(t) {
    if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
    if (searchQuery) {
      var text = ((t.topic || '') + ' ' + (t.facilitatorName || '')).toLowerCase();
      if (text.indexOf(searchQuery) === -1) return false;
    }
    return true;
  });

  filtered.sort(function(a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });

  var tbody = document.getElementById('training-tbody');
  var emptyState = document.getElementById('training-empty-state');
  tbody.innerHTML = '';

  if (filtered.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }
  emptyState.classList.add('hidden');

  var canManage = canManageTraining();

  filtered.forEach(function(t) {
    var attendeeCount = (t.attendeeEmployeeIds || []).length;
    var eligibleCount = Number(t.eligibleCount) || 0;
    var pct = eligibleCount > 0 ? Math.round((attendeeCount / eligibleCount) * 100) : 0;
    var belowBenchmark = Number(t.durationHours) < 1.5;

    var tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800/40 transition-colors';
    tr.innerHTML = `
      <td class="py-3 px-4 text-slate-300">${escapeHtml(_isoDateToDisplay(t.date))}</td>
      <td class="py-3 px-4">
        <div class="font-semibold text-white">${escapeHtml(t.topic || '')}</div>
        ${t.notes ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(t.notes)}</div>` : ''}
      </td>
      <td class="py-3 px-4 text-slate-300">${escapeHtml(t.category || '')}</td>
      <td class="py-3 px-4 text-center ${belowBenchmark ? 'text-amber-400 font-bold' : 'text-slate-200'}">${t.durationHours || 0}${belowBenchmark ? ' <span class="text-[9px] uppercase">(below 1.5h)</span>' : ''}</td>
      <td class="py-3 px-4 text-slate-300">${escapeHtml(t.facilitatorName || '')}</td>
      <td class="py-3 px-4 text-center text-slate-200">${attendeeCount} / ${eligibleCount} <span class="text-[10px] text-slate-500">(${pct}%)</span></td>
      <td class="py-3 px-4">
        ${canManage ? `
        <div class="flex items-center gap-1.5">
          <button onclick="editTrainingSession('${escapeHtml(t.id)}')" class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg transition-colors cursor-pointer" title="Edit"><i class="fa-solid fa-pen"></i></button>
          <button onclick="deleteTrainingSession('${escapeHtml(t.id)}')" class="p-1.5 bg-rose-950 hover:bg-rose-900 text-rose-300 hover:text-white rounded-lg transition-colors cursor-pointer" title="Delete"><i class="fa-solid fa-trash"></i></button>
        </div>` : '<span class="text-slate-600 text-[10px]">View only</span>'}
      </td>
    `;
    tbody.appendChild(tr);
  });
}
window.renderTrainingTable = renderTrainingTable;
