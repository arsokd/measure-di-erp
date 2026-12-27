// auth-guard.js - Measure DI RevOps Auth Guard & Global UI Header Renderer

// Approval-authority check used everywhere a quotation/order/invoice
// approval, payment verification, or write-off sign-off is gated.
// The Director (isDirector) is the organization's ultimate authority and
// can act in place of the Primary Approver or Finance Head on anything —
// nobody in the org can block them by simply not holding a specific flag.
// Pass 'isDirector' itself to just check that flag directly.
function hasApprovalAuthority(kind) {
  if (kind === 'isDirector') return localStorage.getItem('isDirector') === 'true';
  if (localStorage.getItem('isDirector') === 'true') return true;
  return localStorage.getItem(kind) === 'true';
}
window.hasApprovalAuthority = hasApprovalAuthority;

// Global Currency Formatter Helper
function formatINR(val) {
  var num = Number(val) || 0;
  if (Math.abs(num) >= 10000000) {
    return '₹' + (num / 10000000).toFixed(2) + ' Cr';
  } else if (Math.abs(num) >= 100000) {
    return '₹' + (num / 100000).toFixed(2) + ' L';
  }
  return '₹' + num.toLocaleString('en-IN');
}

// Global Financial Year Helper
function getFinancialYear(dateStr, invoiceNumber) {
  if (dateStr && typeof dateStr === 'string' && dateStr.trim()) {
    var trimmed = dateStr.trim();
    if (/^\d{4}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d{4}-\d{4}$/.test(trimmed)) {
      return trimmed.substring(0, 5) + trimmed.substring(7);
    }
    var d = null;
    if (trimmed.indexOf('/') !== -1) {
      var parts = trimmed.split('/');
      if (parts.length >= 3) {
        var day = parseInt(parts[0], 10);
        var month = parseInt(parts[1], 10) - 1;
        var year = parseInt(parts[2], 10);
        if (year < 100) year += 2000;
        d = new Date(year, month, day);
      }
    } else if (trimmed.indexOf('-') !== -1) {
      var parts = trimmed.split('T')[0].split('-');
      if (parts.length >= 3) {
        var year = parseInt(parts[0], 10);
        var month = parseInt(parts[1], 10) - 1;
        var day = parseInt(parts[2], 10);
        d = new Date(year, month, day);
      }
    }
    if (!d || isNaN(d.getTime())) d = new Date(trimmed);
    if (d && !isNaN(d.getTime())) {
      var year = d.getFullYear();
      var month = d.getMonth() + 1; // 1 to 12
      if (month >= 4) {
        var nextY = (year + 1) % 100;
        return year + '-' + (nextY < 10 ? '0' + nextY : nextY);
      } else {
        var prevY = year - 1;
        var curY = year % 100;
        return prevY + '-' + (curY < 10 ? '0' + curY : curY);
      }
    }
  }

  if (invoiceNumber && typeof invoiceNumber === 'string') {
    // Any "YYYY-YY" inside the number (INV/2027-28/005), not only the
    // three years that were typed in here before (2026-12-26).
    var fyInNo = /(20\d{2})-(\d{2})/.exec(invoiceNumber);
    if (fyInNo && (parseInt(fyInNo[1], 10) + 1) % 100 === parseInt(fyInNo[2], 10)) return fyInNo[1] + '-' + fyInNo[2];
  }

  // No readable date: the CURRENT financial year (was typed in as 2026-27).
  var nowFy = new Date();
  var nowStart = nowFy.getMonth() >= 3 ? nowFy.getFullYear() : nowFy.getFullYear() - 1;
  return nowStart + '-' + String(nowStart + 1).slice(-2);
}

function getCurrentFinancialYear() {
  var d = new Date();
  var year = d.getFullYear();
  var month = d.getMonth() + 1; // 1 to 12
  if (month >= 4) {
    var nextY = (year + 1) % 100;
    return year + '-' + (nextY < 10 ? '0' + nextY : nextY);
  } else {
    var prevY = year - 1;
    var curY = year % 100;
    return prevY + '-' + (curY < 10 ? '0' + curY : curY);
  }
}

// Shared client-side mirror of firestore.rules' isLeadershipOrAdmin() -
// deleting any record (leads, quotations, orders, invoices, payments,
// DWM activities, travel claims, AR adjustments, service tickets, etc.)
// is Super Admin / Admin only, by explicit decision, even for a record's
// own creator (a Manager/Sub-admin or Staff member can still create and
// edit their own entries - just never delete them). This only governs
// what buttons each page shows; Firestore itself is the real enforcement.
function isLeadershipOrAdmin() {
  var role = (typeof localStorage !== 'undefined') ? localStorage.getItem('userRole') : null;
  return role === 'super_admin' || role === 'admin';
}
window.isLeadershipOrAdmin = isLeadershipOrAdmin;

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
window.escapeHtml = escapeHtml;

// Renders the read-only "All Attachments for This Deal" list shared by
// leads.html/quotations.html/orders.html/invoices.html - each entry
// tagged with which stage (Lead/Quotation/Order/Invoice) it was actually
// uploaded at, from window.RevOpsStore.getDealChainAttachments(). This is
// deliberately view-only (download/preview, no remove) - removing an
// attachment only ever happens from whichever stage's own upload widget
// it was added on, not from this merged overview.
function renderDealAttachmentsListHtml(attachments) {
  if (!attachments || !attachments.length) {
    return '<p class="text-xs text-slate-400 italic px-1 py-2">No documents attached anywhere in this deal yet.</p>';
  }
  var stageColors = {
    Lead: 'bg-sky-100 text-sky-800 border-sky-200',
    Quotation: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    Order: 'bg-purple-100 text-purple-800 border-purple-200',
    Invoice: 'bg-emerald-100 text-emerald-800 border-emerald-200'
  };
  return attachments.map(function(a) {
    var badgeClass = stageColors[a._stage] || 'bg-slate-100 text-slate-700 border-slate-200';
    var sizeKb = a.size ? (Math.round(a.size / 1024)) + ' KB' : '';
    var href = a.url || a.dataUrl || a.data || '#';
    return '<a href="' + href + '" download="' + escapeHtml(a.name || 'file') + '" class="flex items-center justify-between bg-white p-2 rounded-lg border border-slate-200 hover:border-indigo-300 text-xs gap-2">' +
      '<span class="truncate font-semibold text-slate-700 flex-1 min-w-0" title="' + escapeHtml(a.name || '') + '">' + escapeHtml(a.name || 'Unnamed file') + '</span>' +
      (sizeKb ? '<span class="shrink-0 text-[10px] text-slate-400">' + sizeKb + '</span>' : '') +
      '<span class="shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold border ' + badgeClass + '">' + escapeHtml(a._stage || '') + (a._stageRef ? (' ' + escapeHtml(String(a._stageRef))) : '') + '</span>' +
      '</a>';
  }).join('');
}
window.renderDealAttachmentsListHtml = renderDealAttachmentsListHtml;

// ============ LEAD / QUOTATION FOLLOW-UP SYSTEM (shared UI) ============
// Client-reported problem: leads/quotations go cold from poor follow-up
// discipline. followUpDate is mandatory wherever a Lead/Quotation is still
// "in play" (enforced in leads.js/quotations.js); this file provides the
// shared list-column renderer, the one global "Log Follow-up" modal used
// from both pages' row actions and the persistent due-follow-ups popup
// below, and the popup itself - which re-checks and re-shows on every
// single page load for as long as anything is still due, by deliberate
// design (not a one-time notice like the approvals popup).

function _isoDateToDisplay(iso) {
  var s = String(iso || '');
  if (s.length < 10) return s || '—';
  var parts = s.slice(0, 10).split('-');
  return parts.length === 3 ? (parts[2] + '/' + parts[1] + '/' + parts[0]) : s;
}

// Shared by the Leads (dark theme) and Quotations (light theme) list
// tables - one compact cell showing the next follow-up date (color-coded
// overdue/due-today/upcoming) plus how many follow-ups have been logged
// so far. recordType is 'lead' or 'quotation'; theme is 'dark' (default,
// matches leads.html) or 'light' (matches quotations.html).
function renderFollowUpStatusCellHtml(record, todayISO, recordType, theme) {
  var needsFollowUp = recordType === 'lead'
    ? window.RevOpsStore.leadNeedsFollowUp(record)
    : window.RevOpsStore.quotationNeedsFollowUp(record.status);
  var countTextClass = theme === 'light' ? 'text-slate-400' : 'text-slate-500';
  if (!needsFollowUp) {
    return '<span class="' + (theme === 'light' ? 'text-slate-400' : 'text-slate-600') + ' text-[11px]">—</span>';
  }
  var dueDate = record.followUpDate || record.postponedUntil || '';
  var count = (record.followUpHistory || []).length;
  var countHtml = '<div class="text-[9px] ' + countTextClass + ' mt-0.5">' + count + ' follow-up' + (count === 1 ? '' : 's') + ' so far</div>';
  var notSetClass = theme === 'light' ? 'bg-rose-50 text-rose-700 border-rose-300' : 'bg-rose-950/80 text-rose-300 border-rose-700/60';
  if (!dueDate) {
    return '<span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase ' + notSetClass + '">Not Set</span>' + countHtml;
  }
  var dateOnly = String(dueDate).slice(0, 10);
  var badgeClass = theme === 'light' ? 'bg-slate-100 text-slate-700 border-slate-300' : 'bg-slate-800 text-slate-300 border-slate-700';
  var label = _isoDateToDisplay(dueDate);
  if (dateOnly < todayISO) {
    badgeClass = notSetClass;
    label = 'Overdue: ' + label;
  } else if (dateOnly === todayISO) {
    badgeClass = theme === 'light' ? 'bg-amber-50 text-amber-800 border-amber-300' : 'bg-amber-950/80 text-amber-300 border-amber-700/60';
    label = 'Due Today';
  }
  return '<span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase border ' + badgeClass + '">' + label + '</span>' + countHtml;
}
window.renderFollowUpStatusCellHtml = renderFollowUpStatusCellHtml;

// The one global "Log Follow-up" modal - available on every page since
// this file loads everywhere. Triggered from a Leads/Quotations list row
// button, or from an item in the persistent due-follow-ups popup below.
function openLogFollowUpModal(colName, id, ref, customerName) {
  closeLogFollowUpModal();
  var modal = document.createElement('div');
  modal.id = 'log-followup-modal';
  modal.className = 'fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4';
  modal.innerHTML = `
    <div class="bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-amber-700/60 overflow-hidden">
      <div class="px-5 py-3.5 bg-amber-950/40 border-b border-amber-900/60 flex items-center justify-between">
        <h3 class="text-sm font-bold text-amber-200 flex items-center gap-2"><i class="fa-solid fa-phone-volume"></i><span>Log Follow-up</span></h3>
        <button type="button" onclick="closeLogFollowUpModal()" class="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer">&times;</button>
      </div>
      <div class="p-5 space-y-3">
        <p class="text-xs text-slate-300">${escapeHtml(ref || '')} &bull; <span class="font-semibold text-white">${escapeHtml(customerName || '')}</span></p>
        <div>
          <label class="block text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">What happened? *</label>
          <textarea id="inp-followup-note" rows="3" placeholder="e.g. Spoke to purchase manager, awaiting their budget approval next week" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500"></textarea>
        </div>
        <div>
          <label class="block text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Next Follow-up Date *</label>
          <input type="date" id="inp-followup-next-date" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white focus:outline-none focus:border-amber-500" />
        </div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button type="button" onclick="closeLogFollowUpModal()" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold cursor-pointer">Cancel</button>
          <button type="button" onclick="submitLogFollowUp('${colName}', '${id}')" class="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold shadow-lg cursor-pointer">Save Follow-up</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}
window.openLogFollowUpModal = openLogFollowUpModal;

function closeLogFollowUpModal() {
  var el = document.getElementById('log-followup-modal');
  if (el) el.remove();
}
window.closeLogFollowUpModal = closeLogFollowUpModal;

function submitLogFollowUp(colName, id) {
  var note = document.getElementById('inp-followup-note').value;
  var nextDate = document.getElementById('inp-followup-next-date').value;
  if (!note || !note.trim()) {
    alert("Please note what happened on this follow-up before saving.");
    return;
  }
  if (!nextDate) {
    alert("Please set the next follow-up date.");
    return;
  }
  var result = window.RevOpsStore.logFollowUp(colName, id, note, nextDate);
  if (!result.success) {
    alert("Could not save this follow-up — please try again.");
    return;
  }
  closeLogFollowUpModal();
  // Refresh whichever page-level table/popup is present, defensively -
  // this modal is reachable from leads.html, quotations.html, or the
  // popup on any other page at all.
  if (typeof renderLeadsTable === 'function') renderLeadsTable();
  if (typeof renderQuotations === 'function') renderQuotations();
  checkFollowUpDuePopup();
}
window.submitLogFollowUp = submitLogFollowUp;

// The "Sale Lost" quick action from the Follow-ups Due popup - closes a
// Lead or Quotation out as a dead deal without opening the full Edit
// form. For a Lead still earlier than "Quoted", this mirrors the exact
// same rule the full Edit Lead form enforces: it becomes Trashed (early
// disqualification, no reason needed), not Lost - only a lead that was
// actually quoted, or a Quotation itself, needs a real Lost reason.
function openMarkLostModal(colName, id, ref, customerName, currentStatus) {
  closeMarkLostModal();
  var isLead = colName === 'leads';
  var willBeTrashed = false;
  if (isLead) {
    var stages = window.RevOpsStore.LEAD_PIPELINE_STAGES || [];
    var quotedRank = stages.indexOf('Quoted');
    var currentRank = stages.indexOf(currentStatus);
    willBeTrashed = currentRank < quotedRank;
  }
  var reasons = window.RevOpsStore.LEAD_LOST_REASONS || [];

  var modal = document.createElement('div');
  modal.id = 'mark-lost-modal';
  modal.className = 'fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4';
  modal.innerHTML = `
    <div class="bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-rose-700/60 overflow-hidden">
      <div class="px-5 py-3.5 bg-rose-950/40 border-b border-rose-900/60 flex items-center justify-between">
        <h3 class="text-sm font-bold text-rose-200 flex items-center gap-2"><i class="fa-solid fa-heart-crack"></i><span>${willBeTrashed ? 'Close This Out (No Sale)' : 'Mark as Lost'}</span></h3>
        <button type="button" onclick="closeMarkLostModal()" class="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer">&times;</button>
      </div>
      <div class="p-5 space-y-3">
        <p class="text-xs text-slate-300">${escapeHtml(ref || '')} &bull; <span class="font-semibold text-white">${escapeHtml(customerName || '')}</span></p>
        ${willBeTrashed ? `
          <p class="text-[11px] text-slate-400 bg-slate-800/70 border border-slate-700 rounded-xl p-2.5">This lead hasn't reached the Quoted stage yet, so it will be marked <span class="font-bold text-slate-200">Trashed</span> (an early disqualification) rather than Lost.</p>
        ` : `
          <div>
            <label class="block text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Reason *</label>
            <select id="inp-marklost-reason" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500">
              <option value="">-- Select a reason --</option>
              ${reasons.map(function(r) { return '<option value="' + escapeHtml(r) + '">' + escapeHtml(r) + '</option>'; }).join('')}
            </select>
          </div>
        `}
        <div>
          <label class="block text-[10px] font-bold uppercase text-slate-400 tracking-wider mb-1">Note (optional)</label>
          <textarea id="inp-marklost-note" rows="2" placeholder="Anything else worth recording" class="w-full px-3 py-2 bg-slate-950 border border-slate-750 rounded-xl text-xs text-white focus:outline-none focus:border-rose-500"></textarea>
        </div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button type="button" onclick="closeMarkLostModal()" class="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold cursor-pointer">Cancel</button>
          <button type="button" onclick="submitMarkLost('${colName}', '${id}')" class="px-4 py-2 bg-rose-700 hover:bg-rose-600 text-white rounded-xl text-xs font-bold shadow-lg cursor-pointer">${willBeTrashed ? 'Confirm' : 'Mark as Lost'}</button>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}
window.openMarkLostModal = openMarkLostModal;

function closeMarkLostModal() {
  var el = document.getElementById('mark-lost-modal');
  if (el) el.remove();
}
window.closeMarkLostModal = closeMarkLostModal;

function submitMarkLost(colName, id) {
  var reasonField = document.getElementById('inp-marklost-reason');
  var reason = reasonField ? reasonField.value : '';
  if (reasonField && !reason) {
    alert("Please select a reason.");
    return;
  }
  var note = document.getElementById('inp-marklost-note').value;

  var result = colName === 'leads'
    ? window.RevOpsStore.markLeadClosedNoSale(id, reason, note)
    : window.RevOpsStore.markQuotationLost(id, reason, note);

  if (!result.success) {
    if (result.reason === 'already-converted') {
      alert("This quotation has already been converted to an Order — it can't be marked Lost.");
    } else if (result.reason === 'reason-required') {
      alert("Please select a reason.");
    } else {
      alert("Could not update this record — please try again.");
    }
    return;
  }
  closeMarkLostModal();
  if (typeof renderLeadsTable === 'function') renderLeadsTable();
  if (typeof renderQuotations === 'function') renderQuotations();
  checkFollowUpDuePopup();
}
window.submitMarkLost = submitMarkLost;

// The "Sale Closed" quick action from the Follow-ups Due popup. Per the
// real SOP: a deal isn't genuinely closed until its Quotation, Order AND
// Invoice are all actually raised - this never just assumes that and
// jumps to "create the next document" (the old, misleading behavior).
// getDealChainNextStep works out what's really still missing and this
// either takes the user there, or - the rare case where everything is
// already genuinely raised but the record somehow never auto-advanced to
// Won/Converted (the everyday path already removes it from this popup
// the moment that happens on its own) - resolves it in place right now.
function handleSaleClosedClick(colName, id) {
  var step = window.RevOpsStore.getDealChainNextStep(colName, id);
  if (step.step !== 'done') {
    window.location.href = step.href;
    return;
  }

  if (colName === 'leads' && step.leadId) {
    window.RevOpsStore.advanceLeadStage(step.leadId, 'Won', {}, 'Lead marked Won from the Follow-ups popup - Quotation, Order and Invoice were all already raised.');
  }
  if (step.quoteId) {
    var quotes = window.RevOpsStore.getCollection('quotations') || [];
    var q = quotes.find(function(it) { return it.id === step.quoteId; });
    if (q && q.status !== 'Converted to Order') {
      var oldQuoteState = JSON.parse(JSON.stringify(q));
      q.status = 'Converted to Order';
      q.updatedAt = new Date().toISOString();
      window.RevOpsStore.saveRecord('quotations', q);
      if (window.RevOpsStore.logAudit) {
        window.RevOpsStore.logAudit('Quotations', q.quoteNumber || q.id, 'UPDATE', 'Quotation marked Converted to Order from the Follow-ups popup - Order and Invoice were already raised.', oldQuoteState, q);
      }
    }
  }

  alert('Quotation, Order and Invoice are all raised for this deal - marked as Sale Closed.');
  if (typeof renderLeadsTable === 'function') renderLeadsTable();
  if (typeof renderQuotations === 'function') renderQuotations();
  checkFollowUpDuePopup();
}
window.handleSaleClosedClick = handleSaleClosedClick;


// ---- Reminder schedule for the Follow-ups Due / Commitments Due boxes ----
// Owner's request (2026-12-14, from Subhashini): the boxes must not sit on
// the screen all day. They pop up at 10:00, 14:00 and 17:30 (device
// time); "Remind me later" hides a box until the next of those times. On
// a phone a box shows only as a slim bar at the bottom (tap to open), so
// it never covers the menus. The day is split into 4 periods (before
// 10:00, 10:00-14:00, 14:00-17:30, after 17:30); a snooze lasts for the
// period it was given in.
var REMINDER_SLOTS = [[10, 0], [14, 0], [17, 30]];
var _reminderExpanded = {};

function getReminderPeriodKey(now) {
  now = now || new Date();
  var mins = now.getHours() * 60 + now.getMinutes();
  var idx = 0;
  REMINDER_SLOTS.forEach(function(slot, i) { if (mins >= slot[0] * 60 + slot[1]) idx = i + 1; });
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0') + '#' + idx;
}
window.getReminderPeriodKey = getReminderPeriodKey;

function getNextReminderLabel(now) {
  now = now || new Date();
  var mins = now.getHours() * 60 + now.getMinutes();
  function fmt(slot) {
    var h = slot[0] % 12 || 12;
    return h + ':' + String(slot[1]).padStart(2, '0') + (slot[0] < 12 ? ' am' : ' pm');
  }
  for (var i = 0; i < REMINDER_SLOTS.length; i++) {
    if (mins < REMINDER_SLOTS[i][0] * 60 + REMINDER_SLOTS[i][1]) return fmt(REMINDER_SLOTS[i]);
  }
  return fmt(REMINDER_SLOTS[0]) + ' tomorrow';
}

function isReminderSnoozed(kind) {
  try {
    var v = JSON.parse(localStorage.getItem('reminderSnooze_' + kind) || 'null');
    return !!(v && v.period === getReminderPeriodKey() && v.emp === localStorage.getItem('employeeId'));
  } catch (e) { return false; }
}
window.isReminderSnoozed = isReminderSnoozed;

function snoozeReminder(kind) {
  try {
    localStorage.setItem('reminderSnooze_' + kind, JSON.stringify({ period: getReminderPeriodKey(), emp: localStorage.getItem('employeeId') }));
  } catch (e) {}
  _reminderExpanded[kind] = false;
  rerenderReminder(kind);
}
window.snoozeReminder = snoozeReminder;

function rerenderReminder(kind) {
  if (kind === 'commitments') checkCommitmentsDuePopup();
  else if (kind === 'tickets') checkAssignedServiceTicketsPopup();
  else checkFollowUpDuePopup();
}

function isMobileReminderView() {
  return (window.innerWidth || 1024) < 768;
}

function toggleReminderExpanded(kind) {
  _reminderExpanded[kind] = !_reminderExpanded[kind];
  rerenderReminder(kind);
}
window.toggleReminderExpanded = toggleReminderExpanded;

// Slim bottom bar used on phones while a box is not opened.
function buildReminderBar(popupId, kind, icon, text, colorClasses, bottomClass) {
  var bar = document.createElement('div');
  bar.id = popupId;
  bar.setAttribute('data-reminder-mode', 'bar');
  bar.className = 'fixed ' + bottomClass + ' left-3 right-3 z-50 flex items-center gap-2 rounded-xl shadow-2xl text-white px-3 py-2 ' + colorClasses;
  bar.innerHTML =
    '<button type="button" onclick="toggleReminderExpanded(\'' + kind + '\')" class="flex-1 min-w-0 flex items-center gap-2 text-left text-xs font-bold cursor-pointer">' +
      '<span class="shrink-0">' + icon + '</span><span class="truncate">' + escapeHtml(text) + '</span>' +
      '<span class="shrink-0 underline text-[11px] font-semibold opacity-90">Open</span>' +
    '</button>' +
    '<button type="button" onclick="snoozeReminder(\'' + kind + '\')" title="Remind me later (' + escapeHtml(getNextReminderLabel()) + ')" class="shrink-0 w-7 h-7 rounded-lg bg-black/25 hover:bg-black/40 text-sm font-bold cursor-pointer">&times;</button>';
  return bar;
}

// Footer row for the opened box: Remind me later (+ Minimise on phones).
function reminderFooterHtml(kind) {
  return '<div class="pt-2 border-t border-slate-800 flex items-center gap-1.5">' +
    '<button type="button" onclick="snoozeReminder(\'' + kind + '\')" class="flex-1 px-2 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-100 rounded-lg text-[10px] font-bold cursor-pointer" title="Hide until the next reminder time">⏰ Remind me later (' + escapeHtml(getNextReminderLabel()) + ')</button>' +
    (isMobileReminderView() ? '<button type="button" onclick="toggleReminderExpanded(\'' + kind + '\')" class="px-2 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[10px] font-bold cursor-pointer">Minimise</button>' : '') +
  '</div>';
}

// Re-checks once a minute so a snoozed box comes back at the next
// reminder time without needing a page reload (only rebuilds when the
// period actually changes, so an open box isn't redrawn every minute).
var _lastReminderPeriod = null;
function startReminderTicker() {
  if (window._reminderTickerStarted) return;
  window._reminderTickerStarted = true;
  _lastReminderPeriod = getReminderPeriodKey();
  setInterval(function() {
    var p = getReminderPeriodKey();
    if (p === _lastReminderPeriod) return;
    _lastReminderPeriod = p;
    checkFollowUpDuePopup();
    checkCommitmentsDuePopup();
    checkAssignedServiceTicketsPopup();
  }, 60000);
  // The morning huddle window is minute-based, not slot-based.
  setInterval(checkHuddleReminder, 60000);
}

// Follow-ups Due popup: re-checks and re-renders on every page load for
// as long as the signed-in user has anything due, except while snoozed
// with "Remind me later" (until the next reminder time - see
// REMINDER_SLOTS above; changed at the owner's request 2026-12-14). Unlike checkPendingApprovalsPopup above, there is
// no "already notified" tracking here at all - that's the whole point
// (client's explicit ask: keep popping up until a follow-up is actually
// logged or the record is closed out, never a one-time notice).
function checkFollowUpDuePopup() {
  try {
    var empId = localStorage.getItem('employeeId');
    var popupId = 'followup-due-global-popup';
    var existing = document.getElementById(popupId);
    if (!empId || !window.RevOpsStore || typeof window.RevOpsStore.getDueFollowUps !== 'function') {
      if (existing) existing.remove();
      return;
    }

    var due = window.RevOpsStore.getDueFollowUps(empId);
    if (due.length === 0 || isReminderSnoozed('followups')) {
      if (existing) existing.remove();
      return;
    }

    if (isMobileReminderView() && !_reminderExpanded.followups) {
      if (existing) existing.remove();
      document.body.appendChild(buildReminderBar(popupId, 'followups', '📞', due.length + ' follow-up(s) due', 'bg-rose-700 border border-rose-500', 'bottom-[7.5rem]'));
      return;
    }

    // Always rebuild from scratch rather than leaving a stale element in
    // place - the due list changes every time an item is resolved, and a
    // second call must never leave two same-ID elements in the DOM (which
    // would make getElementById/remove() silently act on the wrong one).
    if (existing) existing.remove();

    var popup = document.createElement('div');
    popup.id = popupId;
    var mobileFU = isMobileReminderView();
    popup.className = mobileFU
      ? 'fixed bottom-[7.5rem] left-3 right-3 z-50 bg-slate-900 border-2 border-rose-600/80 rounded-2xl shadow-2xl p-3 text-white'
      : 'fixed bottom-5 right-5 left-3 md:left-auto z-50 max-w-sm md:w-full bg-slate-900 border-2 border-rose-600/80 rounded-2xl shadow-2xl p-4 text-white';
    popup.innerHTML = `
      <div id="followup-due-popup-handle" class="flex items-center gap-2 pb-2 border-b border-slate-800 cursor-move select-none" title="Drag to move">
        <div class="w-7 h-7 rounded-lg bg-rose-600 flex items-center justify-center text-sm shrink-0">📞</div>
        <div class="min-w-0 flex-1">
          <h4 class="text-xs font-black uppercase tracking-wider text-rose-400">Follow-ups Due</h4>
          <p class="text-[11px] text-slate-300">${due.length} item(s) need a follow-up — log one to clear it from this list.</p>
        </div>
        <i class="fa-solid fa-up-down-left-right text-slate-600 text-xs shrink-0"></i>
      </div>
      <div class="py-2 space-y-1.5 ${mobileFU ? 'max-h-[38vh]' : 'max-h-48'} overflow-y-auto">
        ${due.map(function(item) {
          var typeLabel = item.colName === 'leads' ? 'Lead' : 'Quotation';
          // "Sale Closed" never just assumes the deal is done - it checks
          // what's actually been raised so far (Quotation -> Order ->
          // Invoice, the real SOP) and routes to whichever one is
          // genuinely still missing, rather than always jumping straight
          // to "create a Quotation." See getDealChainNextStep in store.js.
          var nextStep = window.RevOpsStore.getDealChainNextStep(item.colName, item.id);
          return `
            <div class="bg-slate-800/90 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs space-y-1.5">
              <div class="min-w-0">
                <div class="font-semibold text-slate-100 truncate">${escapeHtml(item.customerName)}</div>
                ${item.productSummary ? `<div class="text-[10px] text-amber-300/90 truncate" title="${escapeHtml(item.productSummary)}">${escapeHtml(item.productSummary)}</div>` : ''}
                <div class="text-[10px] text-slate-400">${typeLabel} ${escapeHtml(item.ref)} &bull; ${item.followUpCount} logged so far</div>
              </div>
              <div class="flex items-center gap-1.5">
                <button onclick="openLogFollowUpModal('${item.colName}', '${item.id}', ${jsArg(item.ref)}, ${jsArg(item.customerName)})" class="flex-1 px-2 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-[10px] font-bold cursor-pointer" title="Note what happened and set the next follow-up date">Follow-up</button>
                <button onclick="openMarkLostModal('${item.colName}', '${item.id}', ${jsArg(item.ref)}, ${jsArg(item.customerName)}, ${jsArg(item.status || '')})" class="flex-1 px-2 py-1.5 bg-rose-800 hover:bg-rose-700 text-rose-100 rounded-lg text-[10px] font-bold cursor-pointer" title="Close this out as no sale">Sale Lost</button>
                <button onclick="handleSaleClosedClick('${item.colName}', '${item.id}')" class="flex-1 px-2 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-emerald-50 rounded-lg text-[10px] font-bold text-center cursor-pointer" title="${escapeHtml(nextStep.title)}">${escapeHtml(nextStep.label)}</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${reminderFooterHtml('followups')}
    `;
    document.body.appendChild(popup);
    if (!mobileFU) makeFollowUpPopupDraggable(popup, document.getElementById('followup-due-popup-handle'));
  } catch(e) {
    console.warn("Follow-up due popup check failed:", e);
  }
}
window.checkFollowUpDuePopup = checkFollowUpDuePopup;

// Next-morning "you missed a punch" reminder (owner's request 2026-12-14):
// a slim amber bar at the top of every page listing past days still
// missing a Punch Out (or with no attendance at all on the last working
// day). "Fix now" opens the Attendance correction form for that date
// (times + that day's DWM, approved by the reporting manager); "Hide"
// stops reminding about that one date on this device (e.g. leave/holiday).
function checkMissedPunchBanner() {
  try {
    var empId = localStorage.getItem('employeeId');
    var barId = 'missed-punch-banner';
    var existing = document.getElementById(barId);
    if (existing) existing.remove();
    if (!empId || !window.RevOpsStore || typeof window.RevOpsStore.getMissedPunchDays !== 'function') return;
    var hiddenKey = 'missedPunchHidden_' + empId;
    var hidden = [];
    try { hidden = JSON.parse(localStorage.getItem(hiddenKey) || '[]') || []; } catch (e) {}
    var days = window.RevOpsStore.getMissedPunchDays(empId, 7).filter(function(d) { return hidden.indexOf(d.date) === -1; });
    if (!days.length) return;
    var first = days[0];
    var text = first.kind === 'no-punch-out'
      ? "You didn't punch out on " + first.date + '.'
      : 'No attendance recorded for ' + first.date + '.';
    if (days.length > 1) text += ' (+' + (days.length - 1) + ' more day' + (days.length > 2 ? 's' : '') + ')';
    var bar = document.createElement('div');
    bar.id = barId;
    bar.className = 'w-full bg-amber-100 border-b border-amber-300 text-amber-900 text-xs px-4 py-2 flex flex-wrap items-center gap-2 justify-center';
    bar.innerHTML = '<span class="font-semibold">⚠️ ' + escapeHtml(text) + '</span>' +
      '<a href="attendance.html?fixDate=' + encodeURIComponent(first.date.replace(/\//g, '-')) + '" class="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold">Fix now</a>' +
      '<button type="button" onclick="hideMissedPunchDay(\'' + escapeHtml(first.date) + '\')" class="px-2.5 py-1 bg-white/70 hover:bg-white text-amber-900 rounded-lg font-semibold border border-amber-300 cursor-pointer" title="Stop reminding me about this day (e.g. I was on leave)">Hide</button>';
    // Top of the page's own content (the app header/sidebar are fixed and
    // the body is already padded below them).
    bar.className += ' rounded-xl mb-4';
    var main = document.querySelector('main');
    if (main) main.insertBefore(bar, main.firstChild);
    else document.body.appendChild(bar);
  } catch (e) {
    console.warn('Missed punch banner check failed:', e);
  }
}
window.checkMissedPunchBanner = checkMissedPunchBanner;

function hideMissedPunchDay(date) {
  var empId = localStorage.getItem('employeeId');
  var key = 'missedPunchHidden_' + empId;
  try {
    var list = JSON.parse(localStorage.getItem(key) || '[]') || [];
    if (list.indexOf(date) === -1) list.push(date);
    localStorage.setItem(key, JSON.stringify(list.slice(-60)));
  } catch (e) {}
  checkMissedPunchBanner();
}
window.hideMissedPunchDay = hideMissedPunchDay;

// Persistent "Commitments Due" popup - same never-permanently-dismissible
// design as the Follow-ups Due popup above (re-checks on every page load
// for as long as anything is overdue/due today), per the Director's own
// ask: "every commitment is recorded and reviewed" with a daily reminder
// to its owner. Positioned at the opposite corner from Follow-ups Due so
// the two can both be on screen without overlapping.
// Morning Huddle reminder (Director's request, 2026-12-16).
// A REMINDER ONLY: a 10-minute call / Google Meet with the field team
// every morning (default 9:15 AM). Shown from 45 minutes before until 15
// minutes after the huddle time, once a day per person ("OK" hides it
// for the day). It never blocks punch-in, punch-out or DWM. Time, Meet
// link and on/off live in knowledgeCentre/kc_settings_huddle, edited by
// Admin / Super Admin on the Knowledge Centre page.
function getHuddleSettings() {
  var rec = null;
  try {
    var all = (window.RevOpsStore && window.RevOpsStore.getCollection('knowledgeCentre')) || [];
    for (var i = 0; i < all.length; i++) if (all[i] && all[i].id === 'kc_settings_huddle') { rec = all[i]; break; }
  } catch (e) {}
  rec = rec || {};
  return { enabled: rec.enabled !== false, time: rec.time || '09:15', meetLink: rec.meetLink || '' };
}
window.getHuddleSettings = getHuddleSettings;

function huddleTodayKey(now) {
  now = now || new Date();
  return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
}

function isHuddleWindow(settings, now) {
  now = now || new Date();
  var day = now.getDay();
  if (day === 0) return false; // Sunday
  var p = String(settings.time || '09:15').split(':');
  var start = Number(p[0]) * 60 + Number(p[1] || 0);
  var mins = now.getHours() * 60 + now.getMinutes();
  return mins >= start - 45 && mins <= start + 15;
}
window.isHuddleWindow = isHuddleWindow;

function dismissHuddleReminder() {
  try {
    localStorage.setItem('huddleReminderDone', JSON.stringify({ day: huddleTodayKey(), emp: localStorage.getItem('employeeId') }));
  } catch (e) {}
  var el = document.getElementById('huddle-reminder');
  if (el) el.remove();
}
window.dismissHuddleReminder = dismissHuddleReminder;

function checkHuddleReminder() {
  var existing = document.getElementById('huddle-reminder');
  // Test browsers skip it (it would cover other popups) unless forced.
  if (navigator.webdriver && localStorage.getItem('forceHuddleReminder') !== '1') return;
  if (!localStorage.getItem('employeeId')) return;
  var s = getHuddleSettings();
  var done = false;
  try {
    var v = JSON.parse(localStorage.getItem('huddleReminderDone') || 'null');
    done = !!(v && v.day === huddleTodayKey() && v.emp === localStorage.getItem('employeeId'));
  } catch (e) {}
  if (!s.enabled || done || !isHuddleWindow(s)) { if (existing) existing.remove(); return; }
  if (existing) return;
  var p = String(s.time).split(':');
  var hh = Number(p[0]);
  var label = ((hh % 12) || 12) + ':' + (p[1] || '00') + (hh < 12 ? ' AM' : ' PM');
  var box = document.createElement('div');
  box.id = 'huddle-reminder';
  box.className = 'fixed top-20 left-1/2 -translate-x-1/2 z-[55] w-[calc(100%-1.5rem)] max-w-md bg-sky-900 border border-sky-500 text-white rounded-2xl shadow-2xl p-4';
  box.innerHTML =
    '<div class="flex items-start gap-3">' +
      '<div class="text-2xl">☀️</div>' +
      '<div class="flex-1 min-w-0">' +
        '<div class="text-sm font-black">Morning Huddle at ' + escapeHtml(label) + '</div>' +
        '<div class="text-xs text-sky-100 mt-0.5">10 minutes with the field team - plan what is to be done today. Please join on time.</div>' +
        '<div class="flex flex-wrap gap-2 mt-3">' +
          (s.meetLink ? '<a href="' + escapeHtml(s.meetLink) + '" target="_blank" rel="noopener" onclick="dismissHuddleReminder()" class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 rounded-lg text-xs font-bold">🎥 Join Google Meet</a>' : '<span class="text-[11px] text-sky-200">Joining details will come by phone / WhatsApp.</span>') +
          '<button type="button" onclick="dismissHuddleReminder()" class="px-3 py-1.5 bg-black/30 hover:bg-black/50 rounded-lg text-xs font-bold cursor-pointer">OK, got it</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(box);
}
window.checkHuddleReminder = checkHuddleReminder;

function checkCommitmentsDuePopup() {
  try {
    var empId = localStorage.getItem('employeeId');
    var popupId = 'commitments-due-global-popup';
    var existing = document.getElementById(popupId);
    if (!empId || !window.RevOpsStore || typeof window.RevOpsStore.getDueCommitments !== 'function') {
      if (existing) existing.remove();
      return;
    }

    var due = window.RevOpsStore.getDueCommitments(empId);
    if (due.length === 0 || isReminderSnoozed('commitments')) {
      if (existing) existing.remove();
      return;
    }

    if (existing) existing.remove();

    // On a phone the two bars stack above the bottom menu bar and the Report Issue button:
    // Follow-ups lowest,
    // Commitments just above it (or lowest, if there is no follow-up bar).
    var fuShown = !!document.getElementById('followup-due-global-popup');
    if (isMobileReminderView() && !_reminderExpanded.commitments) {
      document.body.appendChild(buildReminderBar(popupId, 'commitments', '📌', due.length + ' commitment(s) due', 'bg-indigo-700 border border-indigo-500', fuShown ? 'bottom-[11rem]' : 'bottom-[7.5rem]'));
      return;
    }

    var popup = document.createElement('div');
    popup.id = popupId;
    var mobileCM = isMobileReminderView();
    popup.className = mobileCM
      ? 'fixed bottom-[7.5rem] left-3 right-3 z-[51] bg-slate-900 border-2 border-indigo-600/80 rounded-2xl shadow-2xl p-3 text-white'
      : 'fixed top-20 right-5 left-3 md:left-auto z-50 max-w-sm md:w-full bg-slate-900 border-2 border-indigo-600/80 rounded-2xl shadow-2xl p-4 text-white';
    popup.innerHTML = `
      <div id="commitments-due-popup-handle" class="flex items-center gap-2 pb-2 border-b border-slate-800 cursor-move select-none" title="Drag to move">
        <div class="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-sm shrink-0">📌</div>
        <div class="min-w-0 flex-1">
          <h4 class="text-xs font-black uppercase tracking-wider text-indigo-400">Commitments Due</h4>
          <p class="text-[11px] text-slate-300">${due.length} commitment(s) overdue or due today.</p>
        </div>
        <i class="fa-solid fa-up-down-left-right text-slate-600 text-xs shrink-0"></i>
      </div>
      <div class="py-2 space-y-1.5 ${mobileCM ? 'max-h-[38vh]' : 'max-h-48'} overflow-y-auto">
        ${due.map(function(item) {
          var isOverdue = window.RevOpsStore.isCommitmentOverdue(item);
          return `
            <div class="flex items-center justify-between bg-slate-800/90 px-2.5 py-1.5 rounded-lg border ${isOverdue ? 'border-rose-700/70' : 'border-slate-700'} text-xs gap-2">
              <div class="min-w-0">
                <div class="font-semibold text-slate-100 truncate" title="${escapeHtml(item.commitment || '')}">${escapeHtml(item.commitment || '')}</div>
                <div class="text-[10px] ${isOverdue ? 'text-rose-400 font-bold' : 'text-slate-400'}">${isOverdue ? 'Overdue' : 'Due today'} &bull; ${escapeHtml(_isoDateToDisplay(item.datePromised))}</div>
              </div>
              <div class="shrink-0 flex items-center gap-1">
                ${item.status !== 'In Progress' ? `<button onclick="quickSetCommitmentStatus('${item.id}', 'In Progress')" class="px-2 py-1.5 bg-slate-700 hover:bg-slate-600 text-slate-100 rounded-lg text-[10px] font-bold cursor-pointer" title="Mark as In Progress">In Progress</button>` : ''}
                <button onclick="quickSetCommitmentStatus('${item.id}', 'Completed')" class="px-2 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-emerald-50 rounded-lg text-[10px] font-bold cursor-pointer" title="Mark as Completed">Done</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      ${reminderFooterHtml('commitments')}
    `;
    document.body.appendChild(popup);
    if (!mobileCM) makeFollowUpPopupDraggable(popup, document.getElementById('commitments-due-popup-handle'), 'commitmentsPopupPos');
  } catch(e) {
    console.warn("Commitments due popup check failed:", e);
  }
}
window.checkCommitmentsDuePopup = checkCommitmentsDuePopup;

function quickSetCommitmentStatus(id, status) {
  var result = window.RevOpsStore.setCommitmentStatus(id, status);
  if (!result.success) {
    alert("Could not update this commitment - please try again.");
    return;
  }
  if (typeof renderCommitmentsTable === 'function') renderCommitmentsTable();
  checkCommitmentsDuePopup();
}
window.quickSetCommitmentStatus = quickSetCommitmentStatus;

// Lets the user drag the persistent follow-ups-due popup anywhere on
// screen, since its default corner can sit on top of other controls
// (reported: hiding the Lead Owner filter / search row on leads.html).
// Position is remembered across the popup's frequent rebuilds (it is
// torn down and recreated on every checkFollowUpDuePopup() call) by
// reading/writing a single localStorage key.
function makeFollowUpPopupDraggable(popup, handle, posKey) {
  if (!popup || !handle) return;
  var POS_KEY = posKey || 'followupPopupPos';

  function clamp(left, top) {
    var maxLeft = window.innerWidth - popup.offsetWidth - 4;
    var maxTop = window.innerHeight - popup.offsetHeight - 4;
    return {
      left: Math.max(4, Math.min(left, Math.max(4, maxLeft))),
      top: Math.max(4, Math.min(top, Math.max(4, maxTop)))
    };
  }

  function applyPos(left, top) {
    var pos = clamp(left, top);
    popup.style.left = pos.left + 'px';
    popup.style.top = pos.top + 'px';
    popup.style.right = 'auto';
    popup.style.bottom = 'auto';
  }

  try {
    var saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      applyPos(saved.left, saved.top);
    }
  } catch(e) {}

  var dragging = false, startX = 0, startY = 0, startLeft = 0, startTop = 0;

  function onMove(e) {
    if (!dragging) return;
    var point = e.touches ? e.touches[0] : e;
    applyPos(startLeft + (point.clientX - startX), startTop + (point.clientY - startY));
    if (e.cancelable) e.preventDefault();
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('touchmove', onMove);
    document.removeEventListener('mouseup', onUp);
    document.removeEventListener('touchend', onUp);
    try {
      var rect = popup.getBoundingClientRect();
      localStorage.setItem(POS_KEY, JSON.stringify({ left: rect.left, top: rect.top }));
    } catch(e) {}
  }

  function onDown(e) {
    dragging = true;
    var point = e.touches ? e.touches[0] : e;
    var rect = popup.getBoundingClientRect();
    startX = point.clientX;
    startY = point.clientY;
    startLeft = rect.left;
    startTop = rect.top;
    document.addEventListener('mousemove', onMove);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchend', onUp);
    e.preventDefault();
  }

  handle.addEventListener('mousedown', onDown);
  handle.addEventListener('touchstart', onDown, { passive: false });
}

// Clears every localStorage flag a real login sets, so a signed-out device
// is left with no stale "logged in" state of any kind to confuse the next
// checkAuth() run. Shared by the auth-desync self-heal above and the
// single-active-session enforcement below.
function clearLocalAuthSessionFlags() {
  localStorage.removeItem('userRole');
  localStorage.removeItem('userName');
  localStorage.removeItem('userEmail');
  localStorage.removeItem('employeeId');
  localStorage.removeItem('isPrimaryApprover');
  localStorage.removeItem('isDirector');
  localStorage.removeItem('isFinalApprover');
  localStorage.removeItem('isFinanceHead');
  localStorage.removeItem('canViewAllLeads');
  localStorage.removeItem('sessionToken');
}
window.clearLocalAuthSessionFlags = clearLocalAuthSessionFlags;

// Pure decision function behind the single-active-session watcher below -
// kept separate and directly testable without mocking a full Firestore
// onSnapshot listener (the regression suite has no real Firestore
// connection to drive one against). fromCache/docExists mirror a
// snapshot's own metadata.fromCache/exists.
function shouldForceLogoutForSessionMismatch(remoteToken, localToken, fromCache, docExists) {
  if (fromCache || !docExists) return false;
  if (!remoteToken || !localToken) return false;
  return remoteToken !== localToken;
}
window.shouldForceLogoutForSessionMismatch = shouldForceLogoutForSessionMismatch;

// Self-healing guard against a desynced session: the app's own "logged in"
// state lives in localStorage, but every server-side action (Firestore rules,
// the email-sending function) requires a real, live Firebase Authentication
// session. If localStorage still claims a user is logged in but Firebase
// Auth reports nobody is signed in (e.g. the session expired, was revoked,
// or predates a backend migration), clear the stale local flags and send the
// user back to a real login instead of leaving them in a broken half-logged-in
// state where pages render but every server call silently fails.
//
// The same callback also enforces single-active-session: login.html writes a
// fresh random token to activeSessions/{uid} and this device's own copy to
// localStorage.sessionToken on every real sign-in. Keyed on the Firebase Auth
// uid (not employeeId) so it's completely unaffected by the admin-only
// "Switch Session User" view feature, which only ever changes employeeId in
// localStorage for local testing/support and never re-authenticates - it
// must never be mistaken for a second device logging in. Once a *different*
// device signs in as the same person, Firestore overwrites that token, this
// listener sees the mismatch the moment a real (non-cached) snapshot
// confirms it, and this - the now-older - session is signed out immediately
// with a clear reason, rather than silently staying logged in forever
// alongside the new one.
(function watchForAuthDesync() {
  if (window.location.pathname.indexOf('login.html') !== -1) return;
  if (typeof firebase === 'undefined' || !firebase.auth) return;
  // CI/local smoke & regression suites (scripts/smoke-test.js,
  // scripts/regression-test.js) fake a login by writing the localStorage
  // flags above directly, with no real Firebase Auth session behind them
  // - intentionally, so the suite never needs a live test account. Against
  // an unreachable/sandboxed Firebase backend that's harmless (this
  // listener never even attaches below). But where Firebase *is* reachable
  // (e.g. a GitHub Actions runner with full internet), onAuthStateChanged
  // still fires for real with user=null, and this self-heal would treat
  // that exactly like a genuinely revoked session and sign the suite's
  // page out mid-test. navigator.webdriver is the standard flag every
  // WebDriver-based tool (Playwright/Puppeteer/Selenium) sets on pages it
  // controls and that no real end-user browser sets on its own, so this
  // skips the watcher only for automated test runs, never for a real user
  // - Firestore's own rules remain the actual enforcement either way, this
  // listener is just a client-side UX convenience on top of them.
  if (typeof navigator !== 'undefined' && navigator.webdriver) return;
  var sessionUnsub = null;
  try {
    firebase.auth().onAuthStateChanged(function(user) {
      if (sessionUnsub) { try { sessionUnsub(); } catch (eUnsub) {} sessionUnsub = null; }

      if (!user && localStorage.getItem('userRole')) {
        console.warn("Firebase Auth session missing while app session flags are set — signing out.");
        clearLocalAuthSessionFlags();
        if (window.location.pathname.indexOf('login.html') === -1) {
          window.location.href = 'login.html';
        }
        return;
      }

      if (user && window.db && localStorage.getItem('sessionToken')) {
        try {
          sessionUnsub = window.db.collection('activeSessions').doc(user.uid).onSnapshot(function(snap) {
            var remoteToken = (snap.data() || {}).token;
            var myToken = localStorage.getItem('sessionToken');
            if (shouldForceLogoutForSessionMismatch(remoteToken, myToken, snap.metadata.fromCache, snap.exists)) {
              console.warn("This account was signed in on another device — signing out here.");
              clearLocalAuthSessionFlags();
              firebase.auth().signOut().catch(function() {});
              alert("You've been signed out because this account was just signed in on another device or browser.");
              window.location.href = 'login.html';
            }
          }, function(errSession) {
            console.warn("Single-session watcher error:", errSession.message || errSession);
          });
        } catch (eSession) {
          console.warn("Failed to attach single-session watcher:", eSession);
        }
      }
    });
  } catch (eWatch) {
    console.warn("Auth desync watcher failed to attach:", eWatch);
  }
})();

function checkAuth(allowedRoles) {
  try {
    // Ensure seed data is initialized if store exists
    if (typeof window.RevOpsStore !== 'undefined' && window.RevOpsStore.initSeedData) {
      window.RevOpsStore.initSeedData();
    }
  } catch(errSeed) {
    console.warn("Seed init warning in checkAuth:", errSeed);
  }

  // Surfaces, on the first page load after login, a session-token write
  // that failed silently in login.html (console.warn only there, since
  // that page navigates away before any banner could be seen). Shown
  // once, then cleared, rather than on every single page load.
  try {
    if (sessionStorage.getItem('_sessionTokenWriteFailed') === '1') {
      sessionStorage.removeItem('_sessionTokenWriteFailed');
      if (window.RevOpsStore && typeof window.RevOpsStore.showSyncWarningBanner === 'function') {
        window.RevOpsStore.showSyncWarningBanner("Signed in, but this device's session token couldn't be saved - if you sign in elsewhere, this one may not detect it and sign out automatically.");
      }
    }
  } catch (eSessionFlag) {}

  var userRole = localStorage.getItem('userRole');
  var userEmail = localStorage.getItem('userEmail');
  var userName = localStorage.getItem('userName') || 'User';
  var employeeId = localStorage.getItem('employeeId');

  // Clean string 'null' or 'undefined'
  if (userRole === 'null' || userRole === 'undefined') userRole = null;
  if (employeeId === 'null' || employeeId === 'undefined') employeeId = null;
  if (userEmail === 'null' || userEmail === 'undefined') userEmail = null;

  // Normalize an invalid role (e.g. a designation like "Engineer" that
  // ended up in the role field) before it drives the authorization check
  // below. The currentEmp-based self-heal further down only fires once
  // the employees collection is cached locally, which isn't guaranteed
  // on this very load (a fresh device/session on a slow field
  // connection) - without this, that race leaves the raw bad value in
  // place and loops forever on "Unauthorized access. Redirecting to
  // your default workspace." as described below.
  var VALID_ROLES = ['super_admin', 'admin', 'manager', 'staff'];
  if (userRole && VALID_ROLES.indexOf(userRole) === -1) {
    console.warn('Invalid role ("' + userRole + '") found in session - normalized to "staff".');
    userRole = 'staff';
    try { localStorage.setItem('userRole', userRole); } catch (eRoleFix) {}
  }

  if (!userRole || !employeeId || !userEmail) {
    if (window.location.pathname.indexOf('login.html') === -1) {
      window.location.href = 'login.html';
    }
    return false;
  }

  var employees = [];
  try {
    employees = (window.RevOpsStore && typeof window.RevOpsStore.getCollection === 'function') 
      ? (window.RevOpsStore.getCollection('employees') || []) 
      : [];
  } catch(eEmps) {
    console.warn("Could not fetch employees collection:", eEmps);
  }

  var currentEmp = employees.find(function(e) {
    return e && (e.employeeId === employeeId || e.email === userEmail);
  });

  if (currentEmp) {
    var empUpdated = false;

    // Employee IDs with "/" were renamed to "-" (e.g. AT/017 -> AT-017,
    // 2026-12-22, fde/tools/fix-slash-employee-ids.mjs). A device still
    // holding the old ID switches to the new one by itself - otherwise the
    // database (which now says AT-017) would refuse every save from it.
    if (employeeId && employeeId.indexOf('/') !== -1 && currentEmp.employeeId &&
        currentEmp.employeeId === employeeId.replace(/\//g, '-')) {
      try { localStorage.setItem('employeeId', currentEmp.employeeId); } catch (eIdFix) {}
      employeeId = currentEmp.employeeId;
    }

    // Role must always be one of the 4 values the app actually
    // understands - anything else (e.g. a designation like "Engineer"
    // ending up in the role field, from a bulk import or a direct
    // Firebase Console edit) breaks every page's role gate at once: the
    // person can't pass any allowedRoles check, and since they're also
    // not 'staff', checkAuth's own "unauthorized -> redirect" fallback
    // sends them to dashboard.html - which immediately fails the exact
    // same check, alerting and redirecting forever. Normalizing here
    // (and saving the correction below) fixes it permanently on the very
    // next page load, no fresh login needed.
    if (currentEmp.role && VALID_ROLES.indexOf(currentEmp.role) === -1) {
      console.warn('Employee ' + currentEmp.employeeId + ' had an invalid role ("' + currentEmp.role + '") - normalized to "staff".');
      currentEmp.role = 'staff';
      empUpdated = true;
    }

    if (currentEmp.employeeId === 'E-001' && currentEmp.role !== 'super_admin') {
      currentEmp.role = 'super_admin';
      empUpdated = true;
    } else if (currentEmp.employeeId === 'E-002' && currentEmp.role !== 'super_admin') {
      currentEmp.role = 'super_admin';
      empUpdated = true;
    }
    // Murugan holds every approval capability Ravichandran (the Director)
    // does - isDirector is the one flag hasApprovalAuthority() treats as
    // "passes every approval check, no exceptions" (see comment at the
    // top of this file), so granting it here mirrors the Director's full
    // authority across Quotations/Orders/Invoices/Payments/Travel exactly,
    // with nothing left to individually keep in sync as new flags appear.
    if (currentEmp.employeeId === 'E-002' && currentEmp.isDirector !== true) {
      currentEmp.isDirector = true;
      empUpdated = true;
    }

    // "App usage" tracking for the monthly review pack / health checks -
    // real data (when someone was last actually active), not a guess.
    // Deliberately its OWN collection (see firestore.rules) rather than a
    // field on this employees record: employees/{docId} is leadership/
    // admin write-only, so a staff/manager user stamping their own usage
    // here would just fail to reach Firestore at all (saveCollection is
    // local-only anyway). touchUserActivity throttles its own write to
    // once an hour internally.
    try {
      if (window.RevOpsStore && typeof window.RevOpsStore.touchUserActivity === 'function') {
        window.RevOpsStore.touchUserActivity(employeeId);
      }
    } catch (eLastActive) {}

    // Keep active session role, name, email and ID synchronized.
    // Wrapped in try/catch per write: localStorage can be full (quota
    // exceeded) on a browser that has accumulated a lot of cached data -
    // an uncaught exception here would otherwise abort the rest of
    // checkAuth(), including the users/{uid} self-heal block right below,
    // which is what Firestore's security rules actually check before
    // allowing a write. A full local cache must never be able to silently
    // block real cloud saves like that again.
    if (currentEmp.role && localStorage.getItem('userRole') !== currentEmp.role) {
      try { localStorage.setItem('userRole', currentEmp.role); } catch (eQuota1) { console.warn('localStorage write skipped (quota full?) for userRole:', eQuota1); }
      userRole = currentEmp.role;
    }
    if (currentEmp.fullName && localStorage.getItem('userName') !== currentEmp.fullName) {
      try { localStorage.setItem('userName', currentEmp.fullName); } catch (eQuota2) { console.warn('localStorage write skipped (quota full?) for userName:', eQuota2); }
    }
    if (currentEmp.email && localStorage.getItem('userEmail') !== currentEmp.email) {
      try { localStorage.setItem('userEmail', currentEmp.email); } catch (eQuota3) { console.warn('localStorage write skipped (quota full?) for userEmail:', eQuota3); }
    }
    // Approval authority flags (Primary Approver / Director Ratifier / Finance
    // Head) — kept in sync the same way role is, so a flag change on the
    // Employees page takes effect on this device without a fresh login.
    // Only sync a flag down from the local employees cache when that
    // record actually has an opinion on it (true or false). If it's never
    // been touched there (undefined — e.g. an account whose flag was set
    // directly on its users/{uid} Firestore doc, not via the Employees
    // page), leave localStorage alone rather than stomping the correct
    // value login.html just loaded from users/{uid} back to "false".
    ['isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'canViewAllLeads'].forEach(function(flagKey) {
      if (currentEmp[flagKey] === undefined) return;
      var flagVal = String(currentEmp[flagKey] === true);
      if (localStorage.getItem(flagKey) !== flagVal) {
        try { localStorage.setItem(flagKey, flagVal); } catch (eQuota4) { console.warn('localStorage write skipped (quota full?) for ' + flagKey + ':', eQuota4); }
      }
    });

    if (empUpdated && window.RevOpsStore && window.RevOpsStore.saveCollection) {
      try {
        window.RevOpsStore.saveCollection('employees', employees);
      } catch(eSave) {}
    }
  }

  // users/{uid} check - READ ONLY since 2026-12-17 (FDE Round 2, S1).
  // This used to "self-heal" the doc by writing role / employeeId /
  // approval flags from localStorage into it - but localStorage is
  // editable by anyone with the browser's developer tools, and the rules
  // let a user write their own doc, so any staff member could make
  // themselves super_admin (and then reset the Director's password, since
  // the reset-password function trusts this doc). The rules now refuse any
  // self-change of those fields; only an Admin writes them (Employees page
  // save, My Team -> Create Login). Here we only WARN when the doc and
  // this browser disagree, so it shows up in the console / error log. It
  // never writes, so "Switch Session User" can't touch it either.
  try {
    if (typeof firebase !== 'undefined' && firebase.auth && firebase.auth().currentUser && window.db) {
      var realUid = firebase.auth().currentUser.uid;
      var desiredUserDoc = {
        role: userRole,
        employeeId: employeeId,
        isPrimaryApprover: localStorage.getItem('isPrimaryApprover') === 'true',
        isDirector: localStorage.getItem('isDirector') === 'true',
        isFinalApprover: localStorage.getItem('isFinalApprover') === 'true',
        isFinanceHead: localStorage.getItem('isFinanceHead') === 'true',
        canViewAllLeads: localStorage.getItem('canViewAllLeads') === 'true'
      };
      window.db.collection('users').doc(realUid).get().then(function(snap) {
        if (!snap.exists) {
          console.warn('This login has no users/' + realUid + ' record - an Admin must re-save this person on the Employees page (or Create Login) before the database lets them save anything.');
          return;
        }
        var existing = snap.data() || {};
        var differs = Object.keys(desiredUserDoc).filter(function(k) {
          // A flag missing on the server counts as "false".
          var have = (existing[k] === undefined && desiredUserDoc[k] === false) ? false : existing[k];
          return have !== desiredUserDoc[k];
        });
        if (differs.length) {
          console.warn('Role/approval settings on this device differ from the server record (' + differs.join(', ') + '). The server record is what counts; an Admin can correct it by re-saving this person on the Employees page.');
        }
      }).catch(function(errRead) {
        console.warn('users/{uid} check failed:', errRead);
      });
    }
  } catch (eSelfHeal) {
    console.warn('users/{uid} check skipped:', eSelfHeal);
  }

  if (currentEmp && currentEmp.isActive === false) {
    if (typeof auth !== 'undefined' && auth && auth.signOut) {
      auth.signOut();
    }
    localStorage.clear();
    alert("Your account has been disabled. Contact your manager or admin.");
    window.location.href = 'login.html';
    return false;
  }

  // Mandatory password change: (1) a first login on a password an Admin
  // just assigned (mustChangePassword, set whenever Employees > Set/Reset
  // Password or My Team > Create Login runs), or (2) the existing password
  // has gone 90+ days without being changed. Checked centrally here since
  // every page already calls checkAuth() - there's no page to navigate to
  // that skips it. The developer/maintenance account is exempt by explicit
  // request, so ongoing dev work is never interrupted by this.
  if (currentEmp && userEmail && userEmail.toLowerCase() !== 'ars.okd@gmail.com') {
    var needsPasswordChange = currentEmp.mustChangePassword === true;
    if (!needsPasswordChange && currentEmp.passwordLastUpdated) {
      var lastChanged = new Date(currentEmp.passwordLastUpdated);
      if (!isNaN(lastChanged.getTime())) {
        var daysSinceChange = (Date.now() - lastChanged.getTime()) / (1000 * 60 * 60 * 24);
        if (daysSinceChange >= 90) needsPasswordChange = true;
      }
    }
    if (needsPasswordChange && window.location.pathname.indexOf('change-password.html') === -1) {
      window.location.href = 'change-password.html';
      return false;
    }
  }

  // Check role authorization (super_admin has universal access)
  if (userRole === 'super_admin') {
    // Exempted from restrictions
  } else if (allowedRoles && allowedRoles.length > 0) {
    var hasAccess = allowedRoles.includes(userRole) || 
      (allowedRoles.includes('admin') && (userRole === 'super_admin' || userRole === 'admin'));
    if (!hasAccess) {
      alert("Unauthorized access. Redirecting to your default workspace.");
      if (userRole === 'staff') {
        window.location.href = 'my-scorecard.html';
      } else {
        window.location.href = 'dashboard.html';
      }
      return false;
    }
  }

  // Check if user has direct reports
  var hasDirectReports = employees.some(function(e) {
    return e && e.reportsTo === employeeId;
  });

  // Render standard Navbar
  renderRevOpsNavbar(userName, userRole, hasDirectReports);
  // Links to pages Staff may not open (Dashboard, Payments, Master Data -
  // owner 2026-12-28) carry data-hide-for-staff.
  if (userRole === 'staff') {
    try { document.querySelectorAll('[data-hide-for-staff]').forEach(function(el) { el.style.display = 'none'; }); } catch (eHide) {}
  }
  return true;
}



function renderRevOpsNavbar(userName, userRole, hasDirectReports) {
  var navContainer = document.getElementById('navbar-container');
  if (!navContainer) {
    if (document.body) {
      navContainer = document.createElement('div');
      navContainer.id = 'navbar-container';
      if (document.body.firstChild) {
        document.body.insertBefore(navContainer, document.body.firstChild);
      } else {
        document.body.appendChild(navContainer);
      }
    } else {
      document.addEventListener('DOMContentLoaded', function() {
        renderRevOpsNavbar(userName, userRole, hasDirectReports);
      });
      return;
    }
  }

  var userEmail = localStorage.getItem('userEmail') || '';
  var employeeId = localStorage.getItem('employeeId') || 'E-001';
  var showTeamAndReviews = (userRole === 'super_admin' || userRole === 'admin' || userRole === 'manager' || hasDirectReports);
  var isAdmin = (userRole === 'super_admin' || userRole === 'admin');

  var currentPath = window.location.pathname.split('/').pop() || 'index.html';

  // Categories definitions (Strict SOP Pipeline Order: Leads -> Quotes -> Orders -> Invoices -> Payments)
  var salesItems = [
    { title: "Equipment Sales Leads", path: "leads.html", desc: "Capital equipment pipeline (Projects, Onboard, Crane)", icon: "📈", show: true },
    { title: "Equipment Quotations", path: "quotations.html", desc: "Itemized capital equipment quotes & discount approvals", icon: "📑", show: true },
    { title: "Equipment Orders", path: "orders.html", desc: "Capital equipment customer purchase orders & contracts", icon: "📦", show: true },
    { title: "Equipment Invoices", path: "invoices.html", desc: "Equipment commercial invoices, senior approval & dispatch", icon: "🧾", show: true },
    { title: "Payments & Collections", path: "payments.html", desc: "AR collections, BG/PG tracking & milestone invoicing", icon: "💳", show: userRole !== 'staff' },
    { title: "Audit & Activity Trail", path: "audit-logs.html", desc: "Universal ledger of all entries, edits, timestamps & actor diffs", icon: "🛡️", show: isAdmin },
    { title: "Support Tickets", path: "support-tickets.html", desc: "Problems reported by the team, plus errors the app caught automatically", icon: "🆘", show: isAdmin }
  ];

  var financeItems = [
    { title: "Expenses & Profit Center", path: "expenses.html", desc: "Multi-project split & financial ledger", icon: "💰", show: true },
    { title: "Payroll & CTC", path: "payroll.html", desc: "Monthly salary & disbursement logs", icon: "💵", show: isAdmin }
  ];

  var hrItems = [
    { title: "Employee Directory", path: "employees.html", desc: "Roster, roles & departments", icon: "👥", show: isAdmin },
    { title: "Attendance & Leaves", path: "attendance.html", desc: "Punch logs & leave approvals", icon: "⏰", show: true },
    { title: "My Team", path: "my-team.html", desc: "Direct reportees & org chart", icon: "🏢", show: showTeamAndReviews },
    { title: "Knowledge Centre", path: "knowledge-centre.html", desc: "Product catalogue & videos, induction kit, FAQ - objections & negotiation", icon: "📚", show: true }
  ];

  var perfItems = [
    { title: "K-30 Rollup Report", path: "k30-rollup.html", desc: "One-page weekly/monthly roll-up: revenue, industry mix, commitments, plan vs actual, productivity, attendance & opportunity", icon: "📈", show: isAdmin },
    { title: "Commitment Register", path: "commitments.html", desc: "Every meeting commitment: owner, due date, status", icon: "📌", show: true },
    { title: "Training Log", path: "training-log.html", desc: "Structured training sessions: topic, duration, attendance - 3/month benchmark", icon: "🎓", show: true },
    { title: "My Scorecard", path: "my-scorecard.html", desc: "Personal scorecard & achievement rating", icon: "🎯", show: true },
    { title: "Daily Work (DWM)", path: "dwm.html", desc: "Daily task logs & plan vs actuals", icon: "📅", show: true },
    { title: "KRAs & Target Metrics", path: "kra-targets.html", desc: "Key result areas & quarterly goals", icon: "📊", show: true },
    { title: "Performance Reviews", path: "reviews.html", desc: "360 appraisal feedback & ratings", icon: "📝", show: showTeamAndReviews },
    { title: "Annual Operating Plan (AOP)", path: "aop-targets.html", desc: "Company revenue targets & strategy", icon: "🏆", show: isAdmin },
    { title: "Productivity Dashboard", path: "productivity-dashboard.html", desc: "Daily Productivity Score & DWM Compliance %, per person, per month", icon: "⚡", show: isAdmin },
    { title: "₹100 Cr Roadmap Dashboard", path: "roadmap-dashboard.html", desc: "All 14 Focus Points: real metrics + data-entry completeness, filterable by month/employee/vertical", icon: "🗺️", show: isAdmin },
    { title: "Standard Operating Procedures (SOP)", path: "sop.html", desc: "New joiner training & role-based operational procedures", icon: "📜", show: true },
    { title: "User Guide & PDF Manual", path: "user-guide.html", desc: "Comprehensive RevOps SOP & live PDF manual", icon: "📖", show: true }
  ];

  // Grouped by the 3 revenue-generating verticals under Service & Quality
  // (Service, Spare Parts, AMC) — Service & Spares Leads sits ungrouped
  // at the top since it's the shared intake funnel for all three, not
  // exclusively one of them.
  var serviceItems = [
    { title: "Service & Spares Leads", path: "service-leads.html", desc: "Dedicated pipeline for Spare Parts, Paid Services, AMC Renewals & Calls", icon: "🎯", show: true, group: null },
    { title: "Service & Spares Opportunity", path: "service-spares-opportunity.html", desc: "AMC conversion, renewal-due & repeat-claim opportunities, computed live from the installed base", icon: "💡", show: isAdmin, group: null },

    { title: "Service Tickets & QC", path: "service-tickets.html", desc: "Breakdown calls, on-site diagnostics, field SLAs & QC alerts", icon: "🛠️", show: true, group: "Service" },
    { title: "Warranty & Equipment Health", path: "warranty-management.html", desc: "Installed base warranty tracking, RMA claims & 1-click AMC conversion", icon: "🛡️", show: true, group: "Service" },

    { title: "Spare Parts Sales Hub", path: "parts-sales.html", desc: "Spare parts catalog, inventory, prices, COGS & margin analytics", icon: "⚙️", show: true, group: "Spare Parts" },

    { title: "AMC Contracts & PM Visits", path: "amc-contracts.html", desc: "Contract registry, quarterly PM visits, SLA & renewal countdown", icon: "📋", show: true, group: "AMC" },
    { title: "AMC & Service Quotations", path: "amc-quotes.html", desc: "Comprehensive & Non-Comprehensive AMC commercial proposals", icon: "📑", show: true, group: "AMC" },
    { title: "AMC & Service Orders", path: "amc-orders.html", desc: "Booked AMC contracts & service execution agreements", icon: "📦", show: true, group: "AMC" },
    { title: "AMC & Service Invoices", path: "amc-invoices.html", desc: "Quarterly & annual AMC billing milestones & GST tax invoices", icon: "🧾", show: true, group: "AMC" }
  ];

  var roleBadgeColor = "bg-[#982B68]/30 text-[#E283BD] border-[#982B68]/50";
  if (userRole === 'super_admin') roleBadgeColor = "bg-fuchsia-900/60 text-fuchsia-300 border-fuchsia-700/50";
  else if (userRole === 'admin') roleBadgeColor = "bg-purple-900/60 text-purple-300 border-purple-700/50";
  else if (userRole === 'manager') roleBadgeColor = "bg-blue-900/60 text-blue-300 border-blue-700/50";
  else if (userRole === 'staff') roleBadgeColor = "bg-emerald-900/60 text-emerald-300 border-emerald-700/50";

  var html = getRevOpsNavigationHtml(userName, userRole, employeeId, userEmail, roleBadgeColor, currentPath, salesItems, financeItems, hrItems, perfItems, serviceItems, showTeamAndReviews, isAdmin);

  navContainer.innerHTML = html;

  // Add body padding so fixed header and sidebar never overlap page content
  if (document.body) {
    document.body.classList.add('md:pl-64', 'pt-14', 'pb-16', 'md:pb-6');
  }

  // Populate User Switcher Dropdown (Super Admin only)
  setTimeout(function() {
    var currentRole = localStorage.getItem('userRole');
    if (currentRole !== 'super_admin' && currentRole !== 'admin') return;
    var switcherList = document.getElementById('user-switcher-list');
    var switcherListDesktop = document.getElementById('user-switcher-list-desktop');
    if (window.RevOpsStore) {
      var emps = window.RevOpsStore.getCollection('employees') || [];
      if (emps.length === 0) {
        emps = [
          { employeeId: 'E-001', name: 'Ravichandran', role: 'super_admin', designation: 'Managing Director', email: 'ars.okd@gmail.com' },
          { employeeId: 'E-002', name: 'Murugan', role: 'admin', designation: 'VP RevOps', email: 'murugan@measuredi.com' },
          { employeeId: 'E-003', name: 'Rajesh Kumar', role: 'manager', designation: 'Sales Head', email: 'rajesh@measuredi.com' },
          { employeeId: 'E-004', name: 'Priya Sharma', role: 'staff', designation: 'Sr. Service Eng', email: 'priya@measuredi.com' },
          { employeeId: 'E-005', name: 'Anil Mehta', role: 'manager', designation: 'Projects Lead', email: 'anil@measuredi.com' }
        ];
      }
      var currentEmpId = localStorage.getItem('employeeId') || 'E-001';
      var listHtml = emps.slice(0, 15).map(function(e) {
        var isCurrent = e.employeeId === currentEmpId;
        var rClass = e.role === 'super_admin' ? 'bg-fuchsia-950 text-fuchsia-300' :
                     e.role === 'admin' ? 'bg-purple-950 text-purple-300' :
                     e.role === 'manager' ? 'bg-blue-950 text-blue-300' : 'bg-emerald-950 text-emerald-300';
        return `
          <button onclick="switchActiveUserSession('${e.employeeId}')" class="w-full text-left p-1.5 rounded-lg text-xs flex items-center justify-between cursor-pointer ${isCurrent ? 'bg-indigo-900/60 border border-indigo-500/50 font-bold text-white' : 'hover:bg-slate-800 text-slate-300'}">
            <div class="truncate pr-2">
              <div class="font-bold text-slate-100 truncate">${e.name} (${e.employeeId})</div>
              <div class="text-[10px] text-slate-400 truncate">${e.designation || e.role}</div>
            </div>
            <span class="text-[9px] uppercase px-1.5 py-0.5 rounded font-extrabold shrink-0 ${rClass}">${e.role}</span>
          </button>
        `;
      }).join('');
      if (switcherList) switcherList.innerHTML = listHtml;
      if (switcherListDesktop) switcherListDesktop.innerHTML = listHtml;
    }
  }, 100);

  // Append Global Maintenance Footer
  var footerId = 'analytics-spire-footer';
  if (!document.getElementById(footerId)) {
    var footer = document.createElement('footer');
    footer.id = footerId;
    footer.className = "w-full py-4 bg-slate-900 border-t border-slate-800 text-center text-xs text-slate-400 mt-12";
    footer.innerHTML = `
      <div class="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
        <div class="flex items-center space-x-2">
          <span class="font-bold text-slate-200">Measure DI Technologies Private Limited</span>
          <span class="text-slate-600">•</span>
          <span class="text-slate-400">Made to Measure RevOps</span>
        </div>
        <div class="text-slate-400 font-medium">
          Developed and maintained by <span class="font-bold text-[#E283BD]">Analytics Spire</span>
        </div>
      </div>
    `;
    document.body.appendChild(footer);
  }

  // Trigger popups for assigned tickets / pending approvals, if any exist
  // for the current user
  setTimeout(function() {
    checkPendingApprovalsPopup();
    checkFollowUpDuePopup();
    checkCommitmentsDuePopup();
    checkAssignedServiceTicketsPopup(); // after the other two: its phone bar stacks above theirs
    checkMissedPunchBanner();
    checkHuddleReminder();
    startReminderTicker();
  }, 400);
}

// Assigned Service Ticket Pop-up Notification Engine
function checkAssignedServiceTicketsPopup() {
  try {
    var empId = localStorage.getItem('employeeId');
    var userName = localStorage.getItem('userName') || '';
    if (!empId || !window.RevOpsStore) return;

    var tickets = window.RevOpsStore.getCollection('serviceTickets') || [];
    var myAssignedTickets = tickets.filter(function(t) {
      if (!t) return false;
      var matchesEmp = (t.assignedTo === empId) || (t.assignedToName && userName && t.assignedToName.toLowerCase().includes(userName.toLowerCase()));
      var isOpen = (t.status === 'Open' || t.status === 'In Progress' || t.status === 'Pending Parts');
      return matchesEmp && isOpen;
    });

    // Same rhythm as Follow-ups / Commitments (owner 2026-12-14): shows
    // at each reminder time (10:00, 14:00, 17:30) until snoozed with
    // "Remind me later"; on phones a slim bar stacked above the others.
    var popupId = 'assigned-tickets-global-popup';
    var existing = document.getElementById(popupId);
    if (existing) existing.remove();
    if (myAssignedTickets.length === 0 || isReminderSnoozed('tickets')) return;
    var sessionKey = 'tickets';

    if (isMobileReminderView() && !_reminderExpanded.tickets) {
      var barsBelow = ['followup-due-global-popup', 'commitments-due-global-popup'].filter(function(id) { return document.getElementById(id); }).length;
      var bottomCls = ['bottom-[7.5rem]', 'bottom-[11rem]', 'bottom-[14.5rem]'][barsBelow];
      document.body.appendChild(buildReminderBar(popupId, 'tickets', '🔧', myAssignedTickets.length + ' service ticket(s) assigned', 'bg-amber-700 border border-amber-500', bottomCls));
      return;
    }

    var popup = document.createElement('div');
    popup.id = popupId;
    popup.className = isMobileReminderView()
      ? "fixed bottom-[7.5rem] left-3 right-3 z-[52] bg-slate-900 border-2 border-amber-500/80 rounded-2xl shadow-2xl p-3 text-white"
      : "fixed bottom-5 right-3 left-3 md:left-auto md:right-5 z-50 max-w-md md:w-full bg-slate-900 border-2 border-amber-500/80 rounded-2xl shadow-2xl p-5 text-white animate-bounce-short";
    popup.innerHTML = `
      <div class="flex items-start justify-between gap-3 pb-2 border-b border-slate-800">
        <div class="flex items-center space-x-2.5">
          <div class="w-8 h-8 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center font-black text-sm shrink-0">
            🔔
          </div>
          <div>
            <h4 class="text-xs font-black uppercase tracking-wider text-amber-400">Assigned Service Tickets Alert</h4>
            <p class="text-[11px] text-slate-300">You have <span class="font-bold text-white">${myAssignedTickets.length} active service ticket(s)</span> assigned to you.</p>
          </div>
        </div>
        <button onclick="dismissAssignedTicketsPopup('${sessionKey}')" class="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer">&times;</button>
      </div>

      <div class="py-2.5 space-y-2 max-h-48 overflow-y-auto">
        ${myAssignedTickets.slice(0, 3).map(function(t) {
          return `
            <div class="bg-slate-800/90 p-2 rounded-xl border border-slate-700 text-xs">
              <div class="flex items-center justify-between font-mono font-bold text-amber-300 text-[11px]">
                <span>${escapeHtml(t.ticketNumber || t.id)}</span>
                <span class="text-[9px] uppercase px-1.5 py-0.2 rounded font-bold ${t.severity === 'Critical' ? 'bg-rose-950 text-rose-300' : 'bg-amber-950 text-amber-300'}">${escapeHtml(t.severity || 'High')}</span>
              </div>
              <div class="font-bold text-white text-xs truncate mt-0.5">${escapeHtml(t.customerName)}</div>
              <div class="text-[10px] text-slate-400 truncate">${escapeHtml(t.equipmentModel || '')} &bull; SLA: <span class="text-slate-200 font-semibold">${escapeHtml(t.targetSlaDate || 'Pending')}</span></div>
            </div>
          `;
        }).join('')}
        ${myAssignedTickets.length > 3 ? `<p class="text-[10px] text-center text-slate-400 italic">+ ${myAssignedTickets.length - 3} more tickets in your queue</p>` : ''}
      </div>

      ${reminderFooterHtml('tickets')}
      <div class="pt-2 flex items-center justify-end gap-2">
        <a href="service-tickets.html" class="px-3.5 py-1.5 bg-[#982B68] hover:bg-[#802256] text-white rounded-lg text-xs font-bold shadow-xs transition-colors flex items-center space-x-1 cursor-pointer">
          <span>Review Tickets</span>
          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </a>
      </div>
    `;

    document.body.appendChild(popup);
  } catch(e) {
    console.warn("Assigned tickets popup check failed:", e);
  }
}

function dismissAssignedTicketsPopup() {
  try {
    snoozeReminder('tickets');
  } catch(e) {}
}

// Pending Approvals Pop-up Notification Engine. Shares the exact same
// routing logic as the Approvals hub page and the email notifications
// (window.RevOpsStore.getApprovalSections, store.js) so this can never
// show a different count than what's actually on approvals.html.
// Positioned at the TOP of the screen (unlike the bottom-anchored
// Assigned Tickets alert above) so the two can never overlap each other
// or the mobile bottom nav bar.
// Identifies every currently-pending approval item as "section:recordId",
// so the same underlying record re-entering approval later (e.g. rejected,
// edited, resubmitted) is correctly distinguished from the same pending
// request the approver has already been shown.
function _pendingApprovalItemKeys(sections) {
  var keys = [];
  (sections || []).forEach(function(s) {
    (s.items || []).forEach(function(it) {
      keys.push(s.key + ':' + (it.id || it.docId));
    });
  });
  return keys;
}

function checkPendingApprovalsPopup() {
  try {
    var empId = localStorage.getItem('employeeId');
    if (!empId || !window.RevOpsStore || typeof window.RevOpsStore.getApprovalSections !== 'function') return;

    var sections = window.RevOpsStore.getApprovalSections();
    var totalCount = sections.reduce(function(sum, s) { return sum + (s.items ? s.items.length : 0); }, 0);

    // Permanent (not per-day/per-session) record of exactly which pending
    // items this approver has already been shown a popup for, so a
    // reporting manager sees the popup exactly once per approval request -
    // not on every subsequent login while it's still sitting unapproved.
    var notifiedStorageKey = 'approvals_already_notified_' + empId;

    if (totalCount === 0) {
      // Nothing pending right now - clear the tracked set so a future
      // request (even one reusing the same record id, e.g. a quotation
      // that's rejected and later resubmitted) is correctly treated as
      // new rather than silently suppressed forever.
      try { localStorage.removeItem(notifiedStorageKey); } catch(e) {}
      return;
    }

    var currentKeys = _pendingApprovalItemKeys(sections);
    var alreadyNotified = [];
    try { alreadyNotified = JSON.parse(localStorage.getItem(notifiedStorageKey) || '[]'); } catch(e) { alreadyNotified = []; }
    var alreadyNotifiedSet = {};
    alreadyNotified.forEach(function(k) { alreadyNotifiedSet[k] = true; });
    var hasNewItem = currentKeys.some(function(k) { return !alreadyNotifiedSet[k]; });

    // Bring the tracked set in line with what's actually pending right
    // now, whether or not the popup fires below. This is what makes a
    // reject-then-resubmit cycle work correctly: once an item is approved
    // or rejected it naturally drops out of currentKeys (and so out of
    // this tracked set too), so if that same record id re-enters approval
    // later it's no longer "already notified" and correctly pops up again.
    try { localStorage.setItem(notifiedStorageKey, JSON.stringify(currentKeys)); } catch(e) {}

    if (!hasNewItem) return;

    var popupId = 'pending-approvals-global-popup';
    if (document.getElementById(popupId)) return;

    var popup = document.createElement('div');
    popup.id = popupId;
    popup.className = "fixed top-32 left-3 right-3 md:top-16 md:left-auto md:right-5 z-50 max-w-md md:w-full bg-slate-900 border-2 border-indigo-500/80 rounded-2xl shadow-2xl p-5 text-white animate-bounce-short";
    popup.innerHTML = `
      <div class="flex items-start justify-between gap-3 pb-2 border-b border-slate-800">
        <div class="flex items-center space-x-2.5">
          <div class="w-8 h-8 rounded-xl bg-indigo-500 text-slate-950 flex items-center justify-center font-black text-sm shrink-0">
            📋
          </div>
          <div>
            <h4 class="text-xs font-black uppercase tracking-wider text-indigo-400">Pending Approvals</h4>
            <p class="text-[11px] text-slate-300">You have <span class="font-bold text-white">${totalCount} item(s)</span> awaiting your approval.</p>
          </div>
        </div>
        <button onclick="dismissPendingApprovalsPopup()" class="text-slate-400 hover:text-white text-lg font-bold p-1 cursor-pointer">&times;</button>
      </div>

      <div class="py-2.5 space-y-1.5 max-h-40 overflow-y-auto">
        ${sections.filter(function(s) { return s.items.length > 0; }).map(function(s) {
          return `
            <div class="flex items-center justify-between bg-slate-800/90 px-2.5 py-1.5 rounded-lg border border-slate-700 text-xs">
              <span class="text-slate-200">${s.icon} ${escapeHtml(s.title)}</span>
              <span class="font-bold text-indigo-300">${s.items.length}</span>
            </div>
          `;
        }).join('')}
      </div>

      <div class="pt-2 border-t border-slate-800 flex items-center justify-between gap-2">
        <button onclick="dismissPendingApprovalsPopup()" class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold cursor-pointer">
          Dismiss
        </button>
        <a href="approvals.html" class="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold shadow-xs transition-colors flex items-center space-x-1 cursor-pointer">
          <span>Review Approvals</span>
          <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
        </a>
      </div>
    `;

    document.body.appendChild(popup);
  } catch(e) {
    console.warn("Pending approvals popup check failed:", e);
  }
}

// No longer needs to persist anything itself - checkPendingApprovalsPopup
// already records every currently-shown item as "notified" in localStorage
// the moment the popup is created, so it won't reappear for those same
// items on a later login regardless of whether this was ever clicked.
function dismissPendingApprovalsPopup() {
  try {
    var el = document.getElementById('pending-approvals-global-popup');
    if (el) el.remove();
  } catch(e) {}
}

function handleRevOpsLogout() {
  if (confirm("Are you sure you want to log out of Measure DI RevOps?")) {
    if (typeof auth !== 'undefined' && auth && auth.signOut) {
      auth.signOut();
    }
    clearLocalAuthSessionFlags();
    window.location.href = 'login.html';
  }
}

function toggleMobileNavDrawer() {
  var drawer = document.getElementById('mobile-nav-drawer');
  if (drawer) {
    drawer.classList.toggle('hidden');
    if (!drawer.classList.contains('hidden')) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
  }
}

// Feature 1: Session Switcher Handler
function switchActiveUserSession(targetEmpId) {
  var currentRole = localStorage.getItem('userRole');
  if (currentRole !== 'super_admin' && currentRole !== 'admin') return;
  if (!window.RevOpsStore) return;
  var emps = window.RevOpsStore.getCollection('employees') || [];
  var targetUser = emps.find(function(e) { return e.employeeId === targetEmpId; });
  if (targetUser) {
    try {
      localStorage.setItem('employeeId', targetUser.employeeId);
      localStorage.setItem('userName', targetUser.name);
      localStorage.setItem('userEmail', targetUser.email || (targetUser.name.toLowerCase().replace(/\s+/g, '') + '@measuredi.com'));
      localStorage.setItem('userRole', targetUser.role || 'staff');
    } catch (eQuota) {
      alert("Couldn't switch session: this browser's local storage is full. Clear site data for this app (or use Incognito) and try again.");
      return;
    }

    // Notify user & reload page with new RBAC context
    console.log("Switched active user session to:", targetUser.name, targetUser.role);
    window.location.reload();
  }
}

// Feature 2: Manual Cloud Sync Trigger
function triggerManualSync() {
  var icon = document.getElementById('sync-icon-spin');
  if (icon) icon.classList.add('animate-spin');
  
  if (window.RevOpsStore && typeof window.RevOpsStore.initRealtimeSyncAll === 'function') {
    window.RevOpsStore.initRealtimeSyncAll();
  }
  
  setTimeout(function() {
    if (icon) icon.classList.remove('animate-spin');
    var badge = document.getElementById('nav-cloud-sync-badge');
    if (badge) {
      var syncTimeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      badge.setAttribute('title', 'Last synchronized at ' + syncTimeStr);
    }
  }, 600);
}

// Feature 3: Bulk Data Import / Export Center Modal Launcher


function openDataImportExportModal() {
  var modalId = 'revops-data-center-modal';
  var existingModal = document.getElementById(modalId);
  if (existingModal) {
    existingModal.classList.remove('hidden');
    return;
  }

  var modal = document.createElement('div');
  modal.id = modalId;
  modal.className = "fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto";
  modal.innerHTML = `
    <div class="bg-slate-900 border border-slate-700/80 rounded-2xl w-full max-w-3xl shadow-2xl p-6 text-slate-200 space-y-5 my-8">
      <div class="flex items-center justify-between pb-3 border-b border-slate-800">
        <div class="flex items-center space-x-3">
          <div class="w-9 h-9 rounded-xl bg-emerald-600/30 text-emerald-400 font-bold flex items-center justify-center text-lg border border-emerald-500/40">
            📊
          </div>
          <div>
            <h3 class="text-base font-bold text-white flex items-center gap-2">
              <span>Bulk Data Import & Export Center</span>
              <span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Commercial SOP</span>
            </h3>
            <p class="text-xs text-slate-400">Import CSV/Excel files into Firestore for 200 staff or export system backups</p>
          </div>
        </div>
        <button onclick="document.getElementById('${modalId}').classList.add('hidden')" class="p-1 text-slate-400 hover:text-white text-2xl font-bold cursor-pointer">&times;</button>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
        
        <!-- Column 1: Bulk CSV Import -->
        <div class="bg-slate-800/60 p-4 rounded-xl border border-slate-700 space-y-3">
          <h4 class="font-bold text-emerald-300 text-sm flex items-center space-x-1.5">
            <span>📥 CSV Bulk Upload (Chunked Batch)</span>
          </h4>
          <p class="text-slate-400 text-[11px]">Select target database collection and upload formatted CSV data:</p>
          
          <div>
            <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Target Collection</label>
            <select id="data-import-collection" class="w-full bg-slate-900 text-white text-xs border border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-1 focus:ring-emerald-500">
              <optgroup label="Core Master Datasets">
                <option value="clientsMaster">Clients Master (GSTIN, Terms, Contacts)</option>
                <option value="projectsMaster">Projects Master (Automation & Turnkey)</option>
                <option value="employees">Employees Directory (Hierarchy & Roles)</option>
                <option value="sparePartsMaster">Spare Parts & Products Master (HSN, Prices)</option>
              </optgroup>
              <optgroup label="Commercial & Operations">
                <option value="invoices">Invoices & Proformas</option>
                <option value="quotations">Quotations & Price Bids</option>
                <option value="orders">Orders & Contracts</option>
                <option value="dwmActivities">DWM Daily Task Logs</option>
                <option value="leads">CRM Leads & Deals</option>
                <option value="payments">Payment Collections (AR)</option>
                <option value="attendance">Attendance Records</option>
                <option value="kraTargets">KRA Targets</option>
              </optgroup>
              <optgroup label="Performance Management (PMS)">
                <option value="commitments">Commitments (Review Meeting Register)</option>
                <option value="monthlyPlans">Monthly Plan vs Actual</option>
                <option value="aopTargets">AOP Targets (Top Sheet Line Items)</option>
                <option value="trainingLog">Training Log</option>
                <option value="clientEquipmentMaster">Installed Equipment / Warranty Base</option>
                <option value="amcContracts">AMC Contracts</option>
                <option value="amcQuotations">AMC Quotations</option>
                <option value="amcOrders">AMC Orders</option>
                <option value="amcInvoices">AMC Invoices</option>
                <option value="serviceTickets">Service Tickets (complaints & resolution)</option>
              </optgroup>
            </select>
          </div>

          <div>
            <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Select CSV File</label>
            <input type="file" id="data-import-file-input" accept=".csv, .json" class="w-full bg-slate-900 text-slate-300 text-xs border border-slate-700 rounded-lg p-1.5 file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-xs file:font-bold file:bg-emerald-600 file:text-white hover:file:bg-emerald-500 cursor-pointer" />
          </div>

          <div class="flex items-center space-x-2 pt-1">
            <button onclick="processDataCenterCSVUpload()" class="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2 rounded-lg transition-colors shadow-xs flex items-center justify-center space-x-1 cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"/></svg>
              <span>Upload to Firestore</span>
            </button>
            <button onclick="downloadCSVTemplate()" class="bg-slate-700 hover:bg-slate-600 text-slate-200 font-semibold px-3 py-2 rounded-lg transition-colors cursor-pointer" title="Download Prescribed Format CSV">
              Template CSV
            </button>
            <a href="master-data.html" class="bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 font-semibold px-3 py-2 rounded-lg transition-colors flex items-center gap-1" title="Open Full Master Data Hub">
              Master Hub ↗
            </a>
          </div>

          <div id="data-import-status-msg" class="text-[11px] hidden p-2 rounded-lg"></div>
        </div>

        <!-- Column 2: Data Export & System Backup -->
        <div class="bg-slate-800/60 p-4 rounded-xl border border-slate-700 space-y-3">
          <h4 class="font-bold text-sky-300 text-sm flex items-center space-x-1.5">
            <span>📤 Instant System Export & Backup</span>
          </h4>
          <p class="text-slate-400 text-[11px]">Download production database records as JSON or CSV files for analysis or backup:</p>

          <div>
            <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Export Collection</label>
            <select id="data-export-collection" class="w-full bg-slate-900 text-white text-xs border border-slate-700 rounded-lg p-2 focus:outline-none focus:ring-1 focus:ring-sky-500">
              <option value="all">Full System Backup (All Collections)</option>
              <option value="clientsMaster">Clients Master</option>
              <option value="projectsMaster">Projects Master</option>
              <option value="sparePartsMaster">Spare Parts Master</option>
              <option value="employees">Employees Directory</option>
              <option value="invoices">Invoices & Proformas</option>
              <option value="quotations">Quotations & Approvals</option>
              <option value="orders">Orders & Contracts</option>
              <option value="dwmActivities">DWM Task Entries</option>
              <option value="leads">CRM Pipeline</option>
              <option value="payments">Payment Collections</option>
              <option value="attendance">Attendance Logs</option>
              <option value="commitments">Commitments (PMS)</option>
              <option value="monthlyPlans">Monthly Plan vs Actual (PMS)</option>
              <option value="aopTargets">AOP Targets (PMS)</option>
              <option value="trainingLog">Training Log (PMS)</option>
              <option value="clientEquipmentMaster">Installed Equipment / Warranty Base (PMS)</option>
              <option value="amcContracts">AMC Contracts (PMS)</option>
              <option value="amcQuotations">AMC Quotations (PMS)</option>
              <option value="amcOrders">AMC Orders (PMS)</option>
              <option value="amcInvoices">AMC Invoices (PMS)</option>
            </select>
          </div>

          <div class="pt-2 space-y-2">
            <button onclick="executeDataExportJSON()" class="w-full bg-sky-600 hover:bg-sky-500 text-white font-bold py-2 rounded-lg transition-colors shadow-xs flex items-center justify-center space-x-1.5 cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
              <span>Download JSON Backup</span>
            </button>
            
            <button onclick="executeDataExportCSV()" class="w-full bg-slate-700 hover:bg-slate-600 text-slate-200 font-bold py-2 rounded-lg transition-colors flex items-center justify-center space-x-1.5 cursor-pointer">
              <span>Export CSV Table</span>
            </button>
          </div>
        </div>

      </div>

      ${isLeadershipOrAdmin() ? `
      <div class="bg-amber-950/30 p-4 rounded-xl border border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div>
          <h4 class="font-bold text-amber-300 text-sm">🏢 Change Company of Old Records</h4>
          <p class="text-slate-400 text-[11px]">Move old Leads (with their Quotations, Orders and unissued Invoices) between Measure DI and Aditya Technologies. Shows a preview first - nothing changes until you confirm.</p>
        </div>
        <button onclick="openCompanyReassignModal()" class="shrink-0 bg-amber-600 hover:bg-amber-500 text-white font-bold px-4 py-2 rounded-lg cursor-pointer">Open tool</button>
      </div>` : ''}

      <div class="border-t border-slate-800 pt-3 flex items-center justify-between text-[11px] text-slate-400">
        <span>🔒 Input Sanitization & Batch Chunk Guardrails Active</span>
        <button onclick="document.getElementById('${modalId}').classList.add('hidden')" class="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg font-bold transition-colors cursor-pointer">Close</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

// ============ Change Company of Old Records (Admin only) ============
// Step 1 tick records, Step 2 pick the company, Step 3 preview, then
// Confirm. Logic (what moves / what's skipped) lives in js/store.js
// (buildCompanyReassignPlan / applyCompanyReassignPlan).
var _companyReassignPlan = null;

function openCompanyReassignModal() {
  if (!isLeadershipOrAdmin()) { alert('Only Super Admin / Admin can change the company of records.'); return; }
  var S = window.RevOpsStore;
  var modalId = 'revops-company-reassign-modal';
  var old = document.getElementById(modalId);
  if (old) old.remove();
  _companyReassignPlan = null;
  var companies = S.getActiveCompanies();
  var coOptions = companies.map(function(c) { return '<option value="' + escapeHtml(c.id) + '">' + escapeHtml(c.name) + '</option>'; }).join('');

  var modal = document.createElement('div');
  modal.id = modalId;
  modal.className = 'fixed inset-0 z-[60] bg-slate-950/85 backdrop-blur-md flex items-start justify-center p-4 overflow-y-auto';
  modal.innerHTML = `
    <div class="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl shadow-2xl p-6 text-slate-200 space-y-4 my-6 text-xs">
      <div class="flex items-start justify-between border-b border-slate-800 pb-3">
        <div>
          <h3 class="text-base font-bold text-white">🏢 Change Company of Old Records</h3>
          <p class="text-slate-400 text-[11px] mt-0.5">Moving a Lead also moves its Quotations, Orders and not-yet-issued Invoices. Document numbers stay the same. Issued Tax Invoices are never moved.</p>
        </div>
        <button onclick="document.getElementById('${modalId}').remove()" class="text-slate-400 hover:text-white text-2xl font-bold cursor-pointer px-1">&times;</button>
      </div>

      <div class="space-y-2">
        <div class="font-bold text-amber-300 uppercase tracking-wider text-[11px]">Step 1 - Tick the records to move</div>
        <div class="flex flex-wrap gap-2">
          <input id="cr-search" oninput="renderCompanyReassignList()" placeholder="Search customer or number..." class="flex-1 min-w-[200px] bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-white" />
          <select id="cr-filter-company" onchange="renderCompanyReassignList()" class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-white">
            <option value="All">Currently: any company</option>${coOptions.replace(/<option value="([^"]+)">/g, '<option value="$1">Currently: ')}
          </select>
          <label class="flex items-center gap-1.5 px-2 text-slate-300 cursor-pointer"><input type="checkbox" id="cr-select-all" onchange="toggleCompanyReassignAll(this.checked)" /> Tick all shown</label>
        </div>
        <div id="cr-list" class="max-h-72 overflow-y-auto border border-slate-800 rounded-lg divide-y divide-slate-800"></div>
        <div id="cr-count" class="text-slate-400 text-[11px]"></div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <span class="font-bold text-amber-300 uppercase tracking-wider text-[11px]">Step 2 - Move them to</span>
        <select id="cr-target" class="bg-slate-950 border border-slate-700 rounded-lg px-2 py-2 text-white font-bold">${coOptions}</select>
        <button onclick="previewCompanyReassign()" class="bg-sky-600 hover:bg-sky-500 text-white font-bold px-4 py-2 rounded-lg cursor-pointer">Step 3 - Preview changes</button>
      </div>

      <div id="cr-preview" class="hidden space-y-2"></div>
      <div id="cr-result" class="hidden p-3 rounded-lg"></div>
    </div>`;
  document.body.appendChild(modal);
  var target = document.getElementById('cr-target');
  var aditya = companies.find(function(c) { return c.id === 'company_aditya'; });
  if (aditya) target.value = aditya.id;
  renderCompanyReassignList();
}

function _companyReassignVisibleRoots() {
  var S = window.RevOpsStore;
  var q = ((document.getElementById('cr-search') || {}).value || '').trim().toLowerCase();
  var fc = (document.getElementById('cr-filter-company') || {}).value || 'All';
  return S.getCompanyReassignRoots().filter(function(r) {
    if (fc !== 'All' && r.companyId !== fc) return false;
    if (!q) return true;
    return (r.number + ' ' + r.customer).toLowerCase().indexOf(q) !== -1;
  });
}

function renderCompanyReassignList() {
  var S = window.RevOpsStore;
  var list = document.getElementById('cr-list');
  if (!list) return;
  var ticked = {};
  list.querySelectorAll('input[data-cr-key]:checked').forEach(function(cb) { ticked[cb.getAttribute('data-cr-key')] = 1; });
  var roots = _companyReassignVisibleRoots();
  var labels = { lead: 'Lead', quotation: 'Quotation (no lead)', invoice: 'Invoice (no order)' };
  var shown = roots.slice(0, 500);
  list.innerHTML = shown.length === 0
    ? '<div class="p-3 text-slate-500">No records match.</div>'
    : shown.map(function(r) {
        var key = r.type + '|' + r.id;
        return '<label class="flex items-center gap-2 px-3 py-1.5 hover:bg-slate-800/60 cursor-pointer">' +
          '<input type="checkbox" data-cr-key="' + escapeHtml(key) + '" data-cr-type="' + r.type + '" data-cr-id="' + escapeHtml(r.id) + '" onchange="updateCompanyReassignCount()"' + (ticked[key] ? ' checked' : '') + ' />' +
          '<span class="w-28 shrink-0 text-[10px] text-slate-400 uppercase">' + labels[r.type] + '</span>' +
          '<span class="font-mono font-bold text-indigo-300 w-44 shrink-0 truncate">' + escapeHtml(r.number) + '</span>' +
          '<span class="flex-1 truncate">' + escapeHtml(r.customer) + '</span>' +
          '<span class="text-slate-500 w-20 shrink-0">' + escapeHtml(r.date) + '</span>' +
          S.companyBadgeHtml(r.companyId) + '</label>';
      }).join('') + (roots.length > 500 ? '<div class="p-2 text-amber-300">Showing first 500 of ' + roots.length + ' - use the search box to narrow down.</div>' : '');
  document.getElementById('cr-select-all').checked = false;
  updateCompanyReassignCount();
}

function toggleCompanyReassignAll(on) {
  document.querySelectorAll('#cr-list input[data-cr-key]').forEach(function(cb) { cb.checked = on; });
  updateCompanyReassignCount();
}

function updateCompanyReassignCount() {
  var n = document.querySelectorAll('#cr-list input[data-cr-key]:checked').length;
  var el = document.getElementById('cr-count');
  if (el) el.textContent = n + ' ticked';
  // Any change after a preview makes that preview out of date.
  _companyReassignPlan = null;
  var pv = document.getElementById('cr-preview');
  if (pv) pv.classList.add('hidden');
}

function previewCompanyReassign() {
  var S = window.RevOpsStore;
  var roots = Array.prototype.map.call(document.querySelectorAll('#cr-list input[data-cr-key]:checked'), function(cb) {
    return { type: cb.getAttribute('data-cr-type'), id: cb.getAttribute('data-cr-id') };
  });
  var target = document.getElementById('cr-target').value;
  var pv = document.getElementById('cr-preview');
  document.getElementById('cr-result').classList.add('hidden');
  if (roots.length === 0) {
    pv.innerHTML = '<div class="p-3 rounded-lg bg-rose-950 text-rose-300 border border-rose-800">Tick at least one record in Step 1 first.</div>';
    pv.classList.remove('hidden');
    return;
  }
  var plan = S.buildCompanyReassignPlan(roots, target);
  _companyReassignPlan = plan;
  var targetName = S.getCompanyById(target).name;
  var counts = {};
  plan.changes.forEach(function(c) { counts[c.kind] = (counts[c.kind] || 0) + 1; });
  var summary = Object.keys(counts).map(function(k) { return counts[k] + ' ' + k + (counts[k] > 1 ? 's' : ''); }).join(', ') || 'nothing';
  function row(c, extra) {
    return '<tr class="border-t border-slate-800"><td class="px-2 py-1">' + c.kind + '</td><td class="px-2 py-1 font-mono">' + escapeHtml(c.number) + '</td><td class="px-2 py-1">' + escapeHtml(c.customer) + '</td><td class="px-2 py-1">' + S.companyBadgeHtml(c.from) + ' &rarr; ' + S.companyBadgeHtml(c.to) + '</td>' + (extra || '') + '</tr>';
  }
  var html = '<div class="p-3 rounded-lg bg-sky-950/50 border border-sky-800 text-sky-100"><strong>Preview:</strong> ' + summary + ' will move to <strong>' + escapeHtml(targetName) + '</strong>.' +
    (plan.unchanged ? ' (' + plan.unchanged + ' already belong to ' + escapeHtml(targetName) + ' - left as is.)' : '') + '</div>';
  if (plan.changes.length) {
    html += '<div class="max-h-56 overflow-y-auto border border-slate-800 rounded-lg"><table class="w-full text-left"><thead class="text-slate-400 text-[10px] uppercase"><tr><th class="px-2 py-1">Type</th><th class="px-2 py-1">Number</th><th class="px-2 py-1">Customer</th><th class="px-2 py-1">Company</th></tr></thead><tbody>' + plan.changes.map(function(c) { return row(c); }).join('') + '</tbody></table></div>';
  }
  if (plan.skipped.length) {
    html += '<div class="p-3 rounded-lg bg-amber-950/50 border border-amber-800 text-amber-100"><strong>Not moved (' + plan.skipped.length + '):</strong> issued Tax Invoices stay with their original company because they are already in your accounts and GST returns. If one truly belongs to the other company, your accountant should raise a credit note and a fresh invoice.<ul class="list-disc list-inside mt-1">' +
      plan.skipped.map(function(c) { return '<li>' + escapeHtml(c.number) + ' - ' + escapeHtml(c.customer) + ' (' + escapeHtml(c.reason.split(' - ')[0]) + ')</li>'; }).join('') + '</ul></div>';
  }
  if (plan.changes.length) {
    html += '<div class="flex gap-2"><button id="cr-confirm-btn" onclick="confirmCompanyReassign()" class="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 rounded-lg cursor-pointer">Confirm &amp; save ' + plan.changes.length + ' change(s)</button>' +
      '<button onclick="document.getElementById(\'cr-preview\').classList.add(\'hidden\')" class="bg-slate-700 hover:bg-slate-600 text-white font-bold px-4 py-2 rounded-lg cursor-pointer">Cancel</button></div>';
  }
  pv.innerHTML = html;
  pv.classList.remove('hidden');
}

function confirmCompanyReassign() {
  var plan = _companyReassignPlan;
  if (!plan || !plan.changes.length) return;
  if (!confirm('Save ' + plan.changes.length + ' company change(s)? Each one is recorded in the Audit Trail.')) return;
  var btn = document.getElementById('cr-confirm-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
  window.RevOpsStore.applyCompanyReassignPlan(plan).then(function(n) {
    _companyReassignPlan = null;
    document.getElementById('cr-preview').classList.add('hidden');
    var res = document.getElementById('cr-result');
    res.className = 'p-3 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-800';
    res.textContent = 'Done - ' + n + ' record(s) moved. The list below now shows their new company.';
    renderCompanyReassignList();
  });
}

// Data Import Helpers

function downloadCSVTemplate() {
  var col = document.getElementById('data-import-collection')?.value || 'employees';
  var templateKey = window.RevOpsStore.CSV_TEMPLATE_KEY_BY_COLLECTION[col] || 'clients';
  var tmpl = window.RevOpsStore.getPrescribedCsvTemplate(templateKey);

  // Legend grid goes AFTER the real header + sample rows (its own rows
  // all start with "#" so the upload parser drops them automatically),
  // with each field's allowed values lined up under that field's own
  // column instead of one dense line at the top of the file.
  var lines = [tmpl.headers].concat(tmpl.sampleRows);
  if (tmpl.legendGrid && tmpl.legendGrid.length > 0) {
    tmpl.legendGrid.forEach(function(row) {
      lines.push(row.every(function(c) { return c === ''; }) ? '' : row.join(','));
    });
  }
  var csvContent = lines.join('\n') + '\n';

  var blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  var link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", tmpl.filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function processDataCenterCSVUpload() {
  var fileInput = document.getElementById('data-import-file-input');
  var colSelect = document.getElementById('data-import-collection');
  var statusMsg = document.getElementById('data-import-status-msg');
  
  if (!fileInput || !fileInput.files || fileInput.files.length === 0) {
    if (statusMsg) {
      statusMsg.className = "text-[11px] p-2 rounded-lg bg-rose-950 text-rose-300 border border-rose-800";
      statusMsg.textContent = "Please select a valid CSV file to upload.";
      statusMsg.classList.remove('hidden');
    }
    return;
  }

  var file = fileInput.files[0];
  var colName = colSelect.value;
  var reader = new FileReader();
  reader.onload = function(e) {
    var text = e.target.result;
    // RFC 4180-aware - a quoted field can safely contain a comma, an
    // escaped quote, or a line break, and any "# ..." legend line the
    // downloaded template prepends is dropped automatically. Same
    // tokenizer Master Data's own bulk upload uses (RevOpsStore.
    // parseCSVRows), not a second hand-rolled parser that silently
    // shifts columns the moment a real address or spec contains a comma.
    var rows = window.RevOpsStore.parseCSVRows(text);
    if (rows.length < 2) {
      if (statusMsg) {
        statusMsg.className = "text-[11px] p-2 rounded-lg bg-rose-950 text-rose-300 border border-rose-800";
        statusMsg.textContent = "CSV file must contain a header line and at least one data record.";
        statusMsg.classList.remove('hidden');
      }
      return;
    }

    var headers = rows[0].map(function(h){ return h.trim(); });
    var records = [];
    for (var i = 1; i < rows.length; i++) {
      var row = rows[i];
      var record = {};
      headers.forEach(function(h, idx) {
        if (h && row[idx] !== undefined) {
          record[h] = row[idx].trim();
        }
      });
      records.push(record);
    }

    if (window.RevOpsStore && typeof window.RevOpsStore.bulkUploadItems === 'function') {
      window.RevOpsStore.bulkUploadItems(colName, records, function(count, err, companyNotes) {
        if (statusMsg) {
          var notes = Array.isArray(companyNotes) ? companyNotes : [];
          statusMsg.className = notes.length > 0
            ? "text-[11px] p-2 rounded-lg bg-amber-950 text-amber-200 border border-amber-800 whitespace-pre-line"
            : "text-[11px] p-2 rounded-lg bg-emerald-950 text-emerald-300 border border-emerald-800";
          var msg = "Successfully imported " + count + " records into " + colName + "! Real-time sync updated across devices.";
          if (notes.length > 0) {
            // Company (Measure DI / Aditya) needs a second look on these
            // rows - they were still imported, never silently dropped.
            msg += "\n\nPlease check the company on " + notes.length + " row(s):\n- " + notes.slice(0, 10).join("\n- ");
            if (notes.length > 10) msg += "\n...and " + (notes.length - 10) + " more (see browser console).";
            console.warn('Bulk import company notes:', notes);
          }
          statusMsg.textContent = msg;
          statusMsg.classList.remove('hidden');
        }
      });
    }
  };
  reader.readAsText(file);
}

function executeDataExportJSON() {
  var col = document.getElementById('data-export-collection')?.value || 'all';
  var exportData = {};
  if (col === 'all') {
    var cols = ['employees', 'kraTargets', 'aopTargets', 'orders', 'dwmActivities', 'attendance', 'leads', 'payments', 'reviews', 'quotations', 'expenses', 'serviceTickets', 'commitments', 'monthlyPlans', 'clientEquipmentMaster', 'amcContracts'];
    cols.forEach(function(c) {
      exportData[c] = window.RevOpsStore.getCollection(c) || [];
    });
  } else {
    exportData[col] = window.RevOpsStore.getCollection(col) || [];
  }
  
  var dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(exportData, null, 2));
  var link = document.createElement('a');
  link.setAttribute("href", dataStr);
  link.setAttribute("download", "MeasureDI_RevOps_Backup_" + col + "_" + new Date().toISOString().slice(0, 10) + ".json");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}



function executeDataExportCSV() {
  var col = document.getElementById('data-export-collection')?.value || 'employees';
  if (col === 'all') col = 'employees';
  var items = window.RevOpsStore.getCollection(col) || [];
  if (items.length === 0) {
    alert("No records found in " + col + " to export.");
    return;
  }
  
  var keys = Object.keys(items[0]);
  var csvLines = [];
  csvLines.push(keys.join(','));
  items.forEach(function(item) {
    var row = keys.map(function(k) {
      var val = item[k] !== undefined ? String(item[k]).replace(/"/g, '""') : '';
      return '"' + val + '"';
    });
    csvLines.push(row.join(','));
  });
  
  var csvStr = "data:text/csv;charset=utf-8," + encodeURIComponent(csvLines.join('\n'));
  var link = document.createElement('a');
  link.setAttribute("href", csvStr);
  link.setAttribute("download", "K30_ERP_" + col + "_" + new Date().toISOString().slice(0, 10) + ".csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Auto-initialize Auth Guard & Global Navbar across all pages
function autoInitGlobalAuthGuard() {
  try {
    var currentPath = window.location.pathname.split('/').pop() || 'index.html';
    if (currentPath !== 'login.html') {
      checkAuth();
    }
  } catch(e) {
    console.error("Error initializing auth guard:", e);
    try {
      renderRevOpsNavbar('Ravichandran', 'super_admin', true);
    } catch(e2) {
      console.error("Fallback navbar render failed:", e2);
    }
  }
}

// Universal Global Modal Safety Fallbacks (Ensures all "+ Create" buttons work instantly on all pages and logins)
window.openLeadModal = window.openLeadModal || function() {
  var modal = document.getElementById('lead-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeLeadModal = window.closeLeadModal || function() {
  var modal = document.getElementById('lead-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

window.openOrderModal = window.openOrderModal || function() {
  var modal = document.getElementById('order-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeOrderModal = window.closeOrderModal || function() {
  var modal = document.getElementById('order-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

window.openQuoteModal = window.openQuoteModal || function() {
  var modal = document.getElementById('quote-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeQuoteModal = window.closeQuoteModal || function() {
  var modal = document.getElementById('quote-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

window.openCreateInvoiceModal = window.openCreateInvoiceModal || function() {
  var modal = document.getElementById('invoiceModal') || document.getElementById('invoice-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeInvoiceModal = window.closeInvoiceModal || function() {
  var modal = document.getElementById('invoiceModal') || document.getElementById('invoice-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

window.openRaiseTicketModal = window.openRaiseTicketModal || function() {
  var modal = document.getElementById('ticketModal') || document.getElementById('ticket-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeRaiseTicketModal = window.closeRaiseTicketModal || function() {
  var modal = document.getElementById('ticketModal') || document.getElementById('ticket-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

window.openDwmModal = window.openDwmModal || function() {
  var modal = document.getElementById('dwm-modal') || document.getElementById('task-modal');
  if (modal) {
    modal.classList.remove('hidden');
    modal.style.display = 'flex';
  }
};

window.closeDwmModal = window.closeDwmModal || function() {
  var modal = document.getElementById('dwm-modal') || document.getElementById('task-modal');
  if (modal) {
    modal.classList.add('hidden');
    modal.style.display = 'none';
  }
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', autoInitGlobalAuthGuard);
} else {
  autoInitGlobalAuthGuard();
}

// Top Navigation Dropdown Toggle Handlers
window.toggleTopNavMenu = function(event, menuId) {
  if (event) {
    event.stopPropagation();
    event.preventDefault();
  }
  var target = document.getElementById(menuId);
  if (!target) return;
  var container = target.closest('.top-nav-dropdown-container');
  var isOpen = container ? container.classList.contains('open') : false;
  
  // Close all other dropdown containers first
  document.querySelectorAll('.top-nav-dropdown-container').forEach(function(c) {
    if (c !== container) {
      c.classList.remove('open');
    }
  });

  if (isOpen) {
    if (container) container.classList.remove('open');
  } else {
    if (container) container.classList.add('open');
  }
};

window.closeAllTopNavMenus = function() {
  document.querySelectorAll('.top-nav-dropdown-container').forEach(function(c) {
    c.classList.remove('open');
  });
  var userMenu = document.getElementById('topbar-user-menu');
  if (userMenu) userMenu.classList.add('hidden');
  var userMenuDesktop = document.getElementById('sidebar-user-menu-desktop');
  if (userMenuDesktop) userMenuDesktop.classList.add('hidden');
};

document.addEventListener('click', function(e) {
  if (!e.target.closest('.top-nav-dropdown-container') && !e.target.closest('#topbar-user-menu') && !e.target.closest('#sidebar-user-menu-desktop')) {
    window.closeAllTopNavMenus();
  }
});

// Total items awaiting this viewer's approval action, across every module —
// backs the "Approvals" nav badge. Mirrors the section logic in
// js/approvals.js; kept here too since this file loads on every page.
function computeMyPendingApprovalCount() {
  if (typeof window.hasApprovalAuthority !== 'function' || !window.RevOpsStore || typeof window.RevOpsStore.getCollection !== 'function') return 0;
  var count = 0;
  try {
    var quotes = window.RevOpsStore.getCollection('quotations') || [];
    var orders = window.RevOpsStore.getCollection('orders') || [];
    var invoices = window.RevOpsStore.getCollection('invoices') || [];
    var payments = window.RevOpsStore.getCollection('payments') || [];
    var arAdjustments = window.RevOpsStore.getCollection('arAdjustments') || [];

    if (hasApprovalAuthority('isPrimaryApprover')) {
      count += quotes.filter(function(q) { return q.status === 'Pending Approval'; }).length;
      count += orders.filter(function(o) { return o.status === 'Pending Primary Approval'; }).length;
      count += invoices.filter(function(i) { return i.status === 'Pending Senior Approval'; }).length;
    }
    if (hasApprovalAuthority('isFinalApprover')) {
      count += quotes.filter(function(q) { return q.status === 'Approved' && q.directorRatificationStatus === 'Pending'; }).length;
      count += orders.filter(function(o) { return o.status === 'Booked' && o.directorRatificationStatus === 'Pending'; }).length;
      count += invoices.filter(function(i) { return (i.status === 'Approved' || i.status === 'Issued') && i.directorRatificationStatus === 'Pending'; }).length;
    }
    if (hasApprovalAuthority('isFinanceHead')) {
      count += payments.filter(function(p) { return p.status === 'Pending Finance Verification'; }).length;
    }
    if (hasApprovalAuthority('isPrimaryApprover') || hasApprovalAuthority('isFinanceHead') || hasApprovalAuthority('isDirector')) {
      count += arAdjustments.filter(function(adj) {
        if (adj.status !== 'Pending Director Approval') return false;
        return (hasApprovalAuthority('isPrimaryApprover') && !adj.primaryApproverSignoff) ||
               (hasApprovalAuthority('isFinanceHead') && !adj.financeHeadSignoff) ||
               (hasApprovalAuthority('isDirector') && !adj.directorSignoff);
      }).length;
    }
  } catch (e) {
    console.warn('computeMyPendingApprovalCount failed:', e);
  }
  return count;
}

function getRevOpsNavigationHtml(userName, userRole, employeeId, userEmail, roleBadgeColor, currentPath, salesItems, financeItems, hrItems, perfItems, serviceItems, showTeamAndReviews, isAdmin) {
  function renderSidebarItem(title, path, icon, show) {
    if (!show) return '';
    var isActive = currentPath === path;
    var activeClass = isActive 
      ? 'bg-[#982B68] text-white font-extrabold shadow-sm border-l-4 border-amber-400' 
      : 'text-slate-300 hover:bg-slate-800 hover:text-white font-medium';
    return `<a href="${path}" class="flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs transition-all ${activeClass}">
      <span class="text-sm shrink-0">${icon}</span>
      <span class="truncate">${title}</span>
    </a>`;
  }

  function renderTopDropdown(title, iconEmoji, items, categoryPaths) {
    var isCatActive = categoryPaths.includes(currentPath);
    var catClass = isCatActive
      ? "px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs flex items-center space-x-1"
      : "px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all flex items-center space-x-1";

    var safeId = 'top-menu-' + title.toLowerCase().replace(/[^a-z0-9]/g, '-');
    var visibleItems = items.filter(function(i) { return i.show; });

    // Items may optionally carry a .group (e.g. Service & Quality's
    // Service / Spare Parts / AMC clusters) — a small sub-header is
    // inserted whenever the group changes. Items with no group (or
    // dropdowns that don't use this at all) render exactly as before.
    var lastGroup = undefined;
    var itemsHtml = visibleItems.map(function(item) {
      var isActive = currentPath === item.path;
      var groupHeaderHtml = '';
      if (item.group && item.group !== lastGroup) {
        groupHeaderHtml = `<div class="text-[9px] font-black uppercase text-slate-500 tracking-wider px-2 pt-2 pb-0.5 ${lastGroup === undefined ? '' : 'border-t border-slate-800/80 mt-1'}">${item.group}</div>`;
      }
      lastGroup = item.group || lastGroup;

      return `
        ${groupHeaderHtml}
        <a href="${item.path}" class="block p-2 rounded-lg text-xs hover:bg-slate-800 transition-colors ${isActive ? 'bg-indigo-900/80 text-white font-bold border-l-2 border-[#982B68]' : 'text-slate-300'}">
          <div class="flex items-center space-x-1.5 font-bold">
            <span>${item.icon}</span>
            <span>${item.title}</span>
          </div>
          <div class="text-[10px] text-slate-400 mt-0.5 leading-tight">${item.desc}</div>
        </a>
      `;
    }).join('');

    return `
      <div class="relative group top-nav-dropdown-container">
        <button type="button" onclick="toggleTopNavMenu(event, '${safeId}')" class="${catClass} cursor-pointer select-none" title="Open ${title} Menu">
          <span class="text-xs pointer-events-none">${iconEmoji}</span>
          <span class="pointer-events-none">${title}</span>
          <svg class="w-3 h-3 text-slate-400 group-hover:rotate-180 transition-transform pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div id="${safeId}" class="top-nav-dropdown-menu absolute left-0 top-full pt-1.5 w-72 md:w-80 z-50">
          <div class="bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl p-2 space-y-1 backdrop-blur-md">
            <div class="text-[10px] font-black uppercase text-amber-400 tracking-wider px-2 py-1 border-b border-slate-800 flex items-center justify-between">
              <span>${title} Hubs</span>
              <span class="text-[9px] text-slate-400 font-bold">${visibleItems.length} Modules</span>
            </div>
            ${itemsHtml}
          </div>
        </div>
      </div>
    `;
  }

  return `
    <style id="revops-dropdown-core-styles">
      svg {
        max-width: 100%;
        box-sizing: border-box;
      }
      .top-nav-dropdown-menu {
        display: none;
      }
      .top-nav-dropdown-container:hover .top-nav-dropdown-menu,
      .top-nav-dropdown-container.open .top-nav-dropdown-menu {
        display: block !important;
      }
    </style>
    <!-- TOP HORIZONTAL NAVIGATION HEADER BAR (FIXED AT VERY TOP ACROSS ALL PAGES) -->
    <header class="fixed top-0 left-0 right-0 z-50 h-14 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 text-slate-200 shadow-xl px-4 flex items-center justify-between">
      
      <!-- Left: Logo & Brand -->
      <div class="flex items-center space-x-3">
        <a href="${userRole === 'staff' ? 'my-scorecard.html' : 'dashboard.html'}" class="flex items-center space-x-2.5 group">
          <div class="w-8 h-8 flex items-center justify-center rounded-xl bg-slate-800 border border-slate-700 p-1 group-hover:border-[#982B68] transition-colors shadow-xs">
            <svg class="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M45 22C30 22 18 34 18 49C18 64 30 76 45 76C60 76 72 64 72 49V40H56V49C56 55 51 60 45 60C39 60 34 55 34 49C34 43 39 38 45 38H56V22H45Z" fill="#982B68"/>
              <rect x="58" y="12" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="12" width="7" height="7" fill="#982B68"/>
              <rect x="58" y="21" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="21" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="30" width="7" height="7" fill="#982B68"/>
              <rect x="58" y="30" width="7" height="7" fill="#ffffff"/>
            </svg>
          </div>
          <div>
            <span class="text-xs font-black text-white tracking-wider block leading-none">K-30_ERP</span>
            <span class="text-[8px] font-bold text-[#E283BD] tracking-widest uppercase block leading-tight mt-0.5">ENTERPRISE REVOPS & ERP</span>
          </div>
        </a>
        <span class="hidden sm:inline-block text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${roleBadgeColor}">${userRole}</span>
      </div>

      <!-- Middle: Horizontal Category Dropdown Menus (Desktop / Tablet) -->
      <nav class="hidden md:flex items-center space-x-1.5">
        ${isAdmin ? `<a href="dashboard.html" class="${currentPath === 'dashboard.html' ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs' : 'px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all'}">📊 Dashboard</a>` : ''}
        ${isAdmin ? `<a href="briefing.html" class="${currentPath === 'briefing.html' ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs' : 'px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all'}">☀️ Briefing</a>` : ''}
        ${(typeof hasApprovalAuthority === 'function' && (hasApprovalAuthority('isPrimaryApprover') || hasApprovalAuthority('isFinanceHead') || hasApprovalAuthority('isDirector') || hasApprovalAuthority('isFinalApprover'))) ? `
          <a href="approvals.html" class="${currentPath === 'approvals.html' ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs flex items-center gap-1.5' : 'px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all flex items-center gap-1.5'}">
            <span>✅ Approvals</span>
            ${computeMyPendingApprovalCount() > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500 text-slate-900">${computeMyPendingApprovalCount()}</span>` : ''}
          </a>
        ` : ''}
        ${isAdmin ? `
          <a href="master-data.html" class="${currentPath === 'master-data.html' ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs' : 'px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all'}">🗄️ Master Data</a>
        ` : ''}
        ${renderTopDropdown("Sales", "📈", salesItems, ['leads.html', 'quotations.html', 'orders.html', 'invoices.html', 'payments.html', 'audit-logs.html', 'support-tickets.html'])}
        ${renderTopDropdown("Service & Quality", "🛠️", serviceItems, ['service-tickets.html', 'amc-contracts.html', 'service-leads.html', 'amc-quotes.html', 'amc-orders.html', 'amc-invoices.html', 'parts-sales.html', 'warranty-management.html', 'service-spares-opportunity.html'])}
        ${renderTopDropdown("Finance", "💰", financeItems, ['expenses.html', 'payroll.html'])}
        ${renderTopDropdown("People & HR", "👥", hrItems, ['employees.html', 'attendance.html', 'my-team.html', 'knowledge-centre.html'])}
        ${renderTopDropdown("Performance", "🎯", perfItems, ['k30-rollup.html', 'commitments.html', 'training-log.html', 'my-scorecard.html', 'dwm.html', 'kra-targets.html', 'reviews.html', 'aop-targets.html', 'productivity-dashboard.html', 'roadmap-dashboard.html', 'user-guide.html'])}
        ${isAdmin ? `<a href="reports.html" class="${currentPath === 'reports.html' ? 'px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[#982B68] text-white shadow-xs' : 'px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white transition-all'}">📈 Reports</a>` : ''}
      </nav>

      <!-- Right: User Switcher, Data Sync, Logout -->
      <div class="flex items-center space-x-2">
        ${(userRole === 'super_admin' || userRole === 'admin') ? `
          <!-- Switch Session User Button -->
          <div class="relative">
            <button type="button" onclick="var m=document.getElementById('topbar-user-menu'); if(m) m.classList.toggle('hidden');" class="py-1 px-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-bold flex items-center space-x-1.5 cursor-pointer border border-slate-700 transition-colors">
              <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span class="truncate max-w-[120px]">${userName}</span>
              <svg class="w-3 h-3 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
            </button>
            <!-- Popup List -->
            <div id="topbar-user-menu" class="hidden absolute right-0 top-full mt-1 w-64 bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl p-2 z-50">
              <div class="text-[10px] font-black uppercase text-slate-400 tracking-wider px-2 py-1 border-b border-slate-800 mb-1 flex items-center justify-between">
                <span>Switch Session User (200 Roster)</span>
                <span class="text-[9px] text-emerald-400 font-bold">RBAC</span>
              </div>
              <div class="space-y-1 max-h-52 overflow-y-auto" id="user-switcher-list">
                <!-- Populated dynamically via JS -->
              </div>
            </div>
          </div>
        ` : `
          <div class="py-1 px-2.5 bg-slate-800 text-slate-200 rounded-lg text-xs font-bold flex items-center space-x-1.5 border border-slate-700">
            <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
            <span class="truncate max-w-[120px]">${userName}</span>
          </div>
        `}

        <a href="user-guide.html" class="hidden sm:flex py-1 px-2.5 text-xs font-bold text-sky-300 hover:text-white bg-sky-950/60 hover:bg-sky-900 border border-sky-800/80 rounded-lg transition-colors items-center space-x-1 cursor-pointer" title="User Guide &amp; live PDF export">
          <svg class="w-3.5 h-3.5 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
          <span>PDF Guide</span>
        </a>

        <button onclick="openDataImportExportModal()" class="hidden sm:flex py-1 px-2 text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-800/80 rounded-lg transition-colors items-center space-x-1 cursor-pointer" title="Data Center">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
          <span>Data Center</span>
        </button>

        <a href="change-password.html" class="hidden sm:flex py-1 px-2.5 text-xs font-bold text-indigo-300 hover:text-white bg-indigo-950/60 hover:bg-indigo-900 border border-indigo-800/80 rounded-lg transition-colors items-center space-x-1 cursor-pointer" title="Change your password">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
          <span>Change Password</span>
        </a>

        <button onclick="handleRevOpsLogout()" class="py-1 px-2 text-xs font-bold text-rose-400 hover:text-white bg-rose-950/60 hover:bg-rose-900 border border-rose-800/80 rounded-lg transition-colors flex items-center space-x-1 cursor-pointer" title="Logout">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
          <span class="hidden sm:inline">Logout</span>
        </button>

        <!-- Mobile Drawer Menu Button -->
        <button onclick="toggleMobileNavDrawer()" class="md:hidden p-1.5 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 cursor-pointer flex items-center space-x-1">
          <svg class="w-5 h-5 text-[#E283BD]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
        </button>
      </div>
    </header>
    <!-- DESKTOP / LAPTOP / TABLET PERSISTENT LEFT SIDEBAR MENU -->
    <aside id="revops-sidebar" class="hidden md:flex md:w-64 md:flex-col md:fixed md:top-14 md:bottom-0 md:left-0 z-40 bg-slate-900 border-r border-slate-800 text-slate-300 shadow-2xl shrink-0">
      
      <!-- Brand & Logo Header -->
      <div class="p-4 border-b border-slate-800 bg-slate-950/60 flex items-center justify-between">
        <a href="${userRole === 'staff' ? 'my-scorecard.html' : 'dashboard.html'}" class="flex items-center space-x-2.5 group">
          <div class="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-800 border border-slate-700 p-1 group-hover:border-[#982B68] transition-colors shadow-xs">
            <svg class="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M45 22C30 22 18 34 18 49C18 64 30 76 45 76C60 76 72 64 72 49V40H56V49C56 55 51 60 45 60C39 60 34 55 34 49C34 43 39 38 45 38H56V22H45Z" fill="#982B68"/>
              <rect x="58" y="12" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="12" width="7" height="7" fill="#982B68"/>
              <rect x="58" y="21" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="21" width="7" height="7" fill="#982B68"/>
              <rect x="67" y="30" width="7" height="7" fill="#982B68"/>
              <rect x="58" y="30" width="7" height="7" fill="#ffffff"/>
            </svg>
          </div>
          <div>
            <span class="text-sm font-extrabold text-white tracking-wider block leading-none">K-30_ERP</span>
            <span class="text-[9px] font-bold text-[#E283BD] tracking-widest uppercase block leading-tight mt-0.5">ENTERPRISE ERP</span>
          </div>
        </a>
        <span class="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800/60">REVOPS</span>
      </div>

      <!-- Active User Info & Quick Switcher Card -->
      <div class="p-3 border-b border-slate-800 bg-slate-850/50">
        <div class="bg-slate-800/80 p-2.5 rounded-xl border border-slate-700/80 relative">
          <div class="flex items-center space-x-2.5">
            <div class="w-8 h-8 rounded-lg bg-[#982B68]/30 text-[#E283BD] font-black flex items-center justify-center text-xs border border-[#982B68]/40 shrink-0">
              ${userName.charAt(0)}
            </div>
            <div class="flex-1 min-w-0">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-white truncate block">${userName}</span>
                <span class="text-[9px] uppercase font-bold px-1.5 py-0.2 rounded border ${roleBadgeColor}">${userRole}</span>
              </div>
              <span class="text-[10px] text-slate-400 truncate block">${employeeId} &bull; ${userEmail || 'Active'}</span>
            </div>
          </div>

          ${(userRole === 'super_admin' || userRole === 'admin') ? `
            <!-- Switch Session User Button -->
            <button type="button" onclick="var m=document.getElementById('sidebar-user-menu-desktop'); if(m) m.classList.toggle('hidden');" class="mt-2 w-full py-1 px-2 bg-slate-700/60 hover:bg-slate-700 text-slate-300 hover:text-white rounded-lg text-[10px] font-bold flex items-center justify-between cursor-pointer border border-slate-600/50 transition-colors">
              <span>Switch Session User</span>
              <svg class="w-3 h-3 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
            </button>

            <!-- Desktop User Switcher Popup Menu -->
            <div id="sidebar-user-menu-desktop" class="hidden absolute left-0 right-0 top-full mt-1 bg-slate-900 border border-slate-700/90 rounded-xl shadow-2xl p-2 z-50">
              <div class="text-[10px] font-black uppercase text-slate-400 tracking-wider px-2 py-1 border-b border-slate-800 mb-1 flex items-center justify-between">
                <span>Roster Select (200 Members)</span>
                <span class="text-[9px] text-emerald-400 font-bold">RBAC</span>
              </div>
              <div class="space-y-1 max-h-52 overflow-y-auto" id="user-switcher-list-desktop">
                <!-- Populated dynamically via JS -->
              </div>
            </div>
          ` : ''}
        </div>
      </div>

      <!-- Scrollable Left Sidebar Navigation Menu -->
      <div class="flex-1 overflow-y-auto px-3 py-3 space-y-4 scrollbar-thin scrollbar-thumb-slate-700">
        
        <!-- Section 1: Overview -->
        ${isAdmin ? `
          <div>
            <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Overview</div>
            <div class="space-y-1">
              ${renderSidebarItem("Executive Dashboard", "dashboard.html", "📊", true)}
              ${renderSidebarItem("Morning Briefing", "briefing.html", "☀️", true)}
            </div>
          </div>
        ` : ''}

        <!-- Section 2: Sales & Revenue -->
        <div>
          <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-emerald-400 flex items-center space-x-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"/></svg>
            <span>Sales & Revenue</span>
          </div>
          <div class="space-y-1">
            ${salesItems.map(function(item) { return renderSidebarItem(item.title, item.path, item.icon, item.show); }).join('')}
          </div>
        </div>

        <!-- Section 2.5: Service & Quality -->
        <div>
          <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-400 flex items-center space-x-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            <span>Service & Quality</span>
          </div>
          <div class="space-y-1">
            ${serviceItems.map(function(item) { return renderSidebarItem(item.title, item.path, item.icon, item.show); }).join('')}
          </div>
        </div>

        <!-- Section 3: Finance & Accounting -->
        <div>
          <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-400 flex items-center space-x-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <span>Finance & Ledger</span>
          </div>
          <div class="space-y-1">
            ${financeItems.map(function(item) { return renderSidebarItem(item.title, item.path, item.icon, item.show); }).join('')}
          </div>
        </div>

        <!-- Section 4: People & HR -->
        <div>
          <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-sky-400 flex items-center space-x-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/></svg>
            <span>People & HR</span>
          </div>
          <div class="space-y-1">
            ${hrItems.map(function(item) { return renderSidebarItem(item.title, item.path, item.icon, item.show); }).join('')}
          </div>
        </div>

        <!-- Section 5: Performance & Strategy -->
        <div>
          <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-purple-400 flex items-center space-x-1">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"/></svg>
            <span>Performance</span>
          </div>
          <div class="space-y-1">
            ${perfItems.map(function(item) { return renderSidebarItem(item.title, item.path, item.icon, item.show); }).join('')}
          </div>
        </div>

        <!-- Section 6: Reports -->
        ${isAdmin ? `
          <div>
            <div class="px-3 mb-1 text-[10px] font-extrabold uppercase tracking-wider text-amber-400">Analytics</div>
            <div class="space-y-1">
              ${renderSidebarItem("Executive Reports", "reports.html", "📊", true)}
            </div>
          </div>
        ` : ''}

      </div>

      <!-- Sidebar Bottom Sticky Actions & Live Sync Status -->
      <div class="p-3 border-t border-slate-800 bg-slate-950/80 space-y-2">
        
        <!-- Live Cloud Sync Indicator -->
        <div class="flex items-center justify-between bg-slate-800/90 px-2.5 py-1.5 rounded-xl border border-emerald-500/30 text-[11px] font-semibold text-emerald-300" title="Firestore Real-time Sync Active">
          <div class="flex items-center space-x-2">
            <span class="relative flex h-2 w-2">
              <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span class="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span class="font-bold text-white">200 Live Roster</span>
          </div>
          <button onclick="triggerManualSync()" class="text-slate-400 hover:text-white transition-colors cursor-pointer" title="Trigger Instant Cloud Sync">
            <svg id="sync-icon-spin" class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
          </button>
        </div>

        <!-- Change Password -->
        <a href="change-password.html" class="w-full py-1.5 px-2 text-xs font-bold text-indigo-300 hover:text-white bg-indigo-950/60 hover:bg-indigo-900 border border-indigo-800/80 rounded-xl transition-colors flex items-center justify-center space-x-1.5 cursor-pointer">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
          <span>Change Password</span>
        </a>

        <!-- Data Center & Logout Buttons -->
        <div class="grid grid-cols-2 gap-1.5">
          <button onclick="openDataImportExportModal()" class="py-1.5 px-2 text-xs font-bold text-emerald-300 hover:text-white bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-800/80 rounded-xl transition-colors flex items-center justify-center space-x-1 cursor-pointer">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
            <span>Data Center</span>
          </button>

          <button onclick="handleRevOpsLogout()" class="py-1.5 px-2 text-xs font-bold text-rose-400 hover:text-white bg-rose-950/60 hover:bg-rose-900 border border-rose-800/80 rounded-xl transition-colors flex items-center justify-center space-x-1 cursor-pointer">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
            <span>Logout</span>
          </button>
        </div>
      </div>
    </aside>

    <!-- MOBILE TOP HEADER (VISIBLE ON MOBILE SCREEN ONLY < MD) -->
    <div class="md:hidden sticky top-0 z-40 bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between text-slate-300 shadow-md">
      <a href="${userRole === 'staff' ? 'my-scorecard.html' : 'dashboard.html'}" class="flex items-center space-x-2">
        <div class="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 p-0.5 flex items-center justify-center">
          <svg class="w-full h-full" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M45 22C30 22 18 34 18 49C18 64 30 76 45 76C60 76 72 64 72 49V40H56V49C56 55 51 60 45 60C39 60 34 55 34 49C34 43 39 38 45 38H56V22H45Z" fill="#982B68"/>
            <rect x="58" y="12" width="7" height="7" fill="#982B68"/>
            <rect x="67" y="12" width="7" height="7" fill="#982B68"/>
            <rect x="58" y="21" width="7" height="7" fill="#982B68"/>
            <rect x="67" y="21" width="7" height="7" fill="#982B68"/>
            <rect x="67" y="30" width="7" height="7" fill="#982B68"/>
            <rect x="58" y="30" width="7" height="7" fill="#ffffff"/>
          </svg>
        </div>
        <div>
          <span class="text-xs font-black text-white tracking-wider block leading-none">MEASURE DI</span>
          <span class="text-[8px] font-bold text-[#E283BD]">REVOPS</span>
        </div>
      </a>

      <div class="flex items-center space-x-2">
        <span class="text-[9px] uppercase font-bold px-1.5 py-0.5 rounded border ${roleBadgeColor}">${userRole}</span>
        <button onclick="toggleMobileNavDrawer()" class="p-2 text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-xl border border-slate-700 cursor-pointer flex items-center space-x-1">
          <svg class="w-5 h-5 text-[#E283BD]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
          <span class="text-xs font-bold text-white">Menu</span>
        </button>
      </div>
    </div>

    <!-- MOBILE CATEGORIZED DRAWER OVERLAY -->
    <div id="mobile-nav-drawer" class="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md hidden transition-opacity flex justify-end">
      <div class="w-full max-w-xs bg-slate-900 h-full overflow-y-auto p-5 shadow-2xl border-l border-slate-800 flex flex-col justify-between">
        <div>
          <!-- Mobile Drawer Header -->
          <div class="flex items-center justify-between pb-4 border-b border-slate-800 mb-4">
            <div class="flex items-center space-x-2.5">
              <div class="w-8 h-8 rounded-lg bg-[#982B68] text-white font-black flex items-center justify-center text-sm shadow-xs">
                K
              </div>
              <div>
                <span class="text-xs font-black text-white uppercase tracking-wider block">K-30_ERP</span>
                <span class="text-[9px] font-bold text-[#E283BD]">Enterprise RevOps</span>
              </div>
            </div>
            <button onclick="toggleMobileNavDrawer()" class="p-1.5 text-slate-400 hover:text-white bg-slate-800 rounded-lg text-lg font-bold">&times;</button>
          </div>

          <!-- User Info Banner in Drawer -->
          <div class="bg-slate-800/80 p-3 rounded-xl border border-slate-700/80 mb-5 flex items-center justify-between">
            <div>
              <span class="text-xs font-bold text-white block">Hi, ${userName}</span>
              <span class="text-[10px] text-slate-400">${userEmail}</span>
            </div>
            <span class="text-[9px] uppercase font-bold tracking-wider px-2 py-0.5 rounded border ${roleBadgeColor}">${userRole}</span>
          </div>

          <!-- Categorized Mobile Navigation Accordion List -->
          <div class="space-y-4">
            ${userRole !== 'staff' ? `
              <div>
                <a href="dashboard.html" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2.5 p-2.5 rounded-xl ${currentPath === 'dashboard.html' ? 'bg-[#982B68] text-white font-bold' : 'bg-slate-800/60 text-slate-200'}">
                  <svg class="w-4 h-4 text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"/></svg>
                  <span class="text-xs font-bold">Executive Dashboard</span>
                </a>
              </div>
            ` : ''}
            ${isAdmin ? `
              <div>
                <a href="briefing.html" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2.5 p-2.5 rounded-xl ${currentPath === 'briefing.html' ? 'bg-[#982B68] text-white font-bold' : 'bg-slate-800/60 text-slate-200'}">
                  <span>☀️</span><span class="text-xs font-bold">Morning Briefing</span>
                </a>
              </div>
            ` : ''}
            ${(typeof hasApprovalAuthority === 'function' && (hasApprovalAuthority('isPrimaryApprover') || hasApprovalAuthority('isFinanceHead') || hasApprovalAuthority('isDirector') || hasApprovalAuthority('isFinalApprover'))) ? `
              <div>
                <a href="approvals.html" onclick="toggleMobileNavDrawer()" class="flex items-center justify-between p-2.5 rounded-xl ${currentPath === 'approvals.html' ? 'bg-[#982B68] text-white font-bold' : 'bg-slate-800/60 text-slate-200'}">
                  <span class="flex items-center space-x-2.5"><span>✅</span><span class="text-xs font-bold">Approvals</span></span>
                  ${computeMyPendingApprovalCount() > 0 ? `<span class="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-amber-500 text-slate-900">${computeMyPendingApprovalCount()}</span>` : ''}
                </a>
              </div>
            ` : ''}
            ${isAdmin ? `
              <div>
                <a href="master-data.html" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2.5 p-2.5 rounded-xl ${currentPath === 'master-data.html' ? 'bg-[#982B68] text-white font-bold' : 'bg-slate-800/60 text-slate-200'}">
                  <span>🗄️</span><span class="text-xs font-bold">Master Data</span>
                </a>
              </div>
            ` : ''}

            <!-- Sales Group -->
            <div class="bg-slate-800/40 rounded-xl p-2.5 border border-slate-800">
              <div class="text-[10px] font-black uppercase text-emerald-400 tracking-wider mb-2 flex items-center space-x-1.5">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6"/></svg>
                <span>Sales & Revenue</span>
              </div>
              <div class="space-y-1">
                ${salesItems.filter(function(i){ return i.show; }).map(function(i){
                  return `<a href="${i.path}" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2 p-2 rounded-lg text-xs font-semibold ${currentPath === i.path ? 'bg-indigo-900 text-white font-extrabold border-l-2 border-[#982B68]' : 'text-slate-300 hover:bg-slate-800'}"><span>${i.icon}</span><span>${i.title}</span></a>`;
                }).join('')}
              </div>
            </div>

            <!-- Service Group -->
            <div class="bg-slate-800/40 rounded-xl p-2.5 border border-slate-800">
              <div class="text-[10px] font-black uppercase text-amber-400 tracking-wider mb-2 flex items-center space-x-1.5">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                <span>Service & Quality</span>
              </div>
              <div class="space-y-1">
                ${(function() {
                  var lastMobileGroup = undefined;
                  return serviceItems.filter(function(i){ return i.show; }).map(function(i){
                    var groupHeaderHtml = '';
                    if (i.group && i.group !== lastMobileGroup) {
                      groupHeaderHtml = `<div class="text-[9px] font-black uppercase text-slate-500 tracking-wider px-2 pt-2 pb-0.5 ${lastMobileGroup === undefined ? '' : 'border-t border-slate-800/80 mt-1'}">${i.group}</div>`;
                    }
                    lastMobileGroup = i.group || lastMobileGroup;
                    return groupHeaderHtml + `<a href="${i.path}" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2 p-2 rounded-lg text-xs font-semibold ${currentPath === i.path ? 'bg-indigo-900 text-white font-extrabold border-l-2 border-[#982B68]' : 'text-slate-300 hover:bg-slate-800'}"><span>${i.icon}</span><span>${i.title}</span></a>`;
                  }).join('');
                })()}
              </div>
            </div>

            <!-- Finance Group -->
            <div class="bg-slate-800/40 rounded-xl p-2.5 border border-slate-800">
              <div class="text-[10px] font-black uppercase text-indigo-400 tracking-wider mb-2 flex items-center space-x-1.5">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                <span>Finance & Ledger</span>
              </div>
              <div class="space-y-1">
                ${financeItems.filter(function(i){ return i.show; }).map(function(i){
                  return `<a href="${i.path}" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2 p-2 rounded-lg text-xs font-semibold ${currentPath === i.path ? 'bg-indigo-900 text-white font-extrabold border-l-2 border-[#982B68]' : 'text-slate-300 hover:bg-slate-800'}"><span>${i.icon}</span><span>${i.title}</span></a>`;
                }).join('')}
              </div>
            </div>

            <!-- HR Group -->
            <div class="bg-slate-800/40 rounded-xl p-2.5 border border-slate-800">
              <div class="text-[10px] font-black uppercase text-sky-400 tracking-wider mb-2 flex items-center space-x-1.5">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/></svg>
                <span>People & HR</span>
              </div>
              <div class="space-y-1">
                ${hrItems.filter(function(i){ return i.show; }).map(function(i){
                  return `<a href="${i.path}" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2 p-2 rounded-lg text-xs font-semibold ${currentPath === i.path ? 'bg-indigo-900 text-white font-extrabold border-l-2 border-[#982B68]' : 'text-slate-300 hover:bg-slate-800'}"><span>${i.icon}</span><span>${i.title}</span></a>`;
                }).join('')}
              </div>
            </div>

            <!-- Performance Group -->
            <div class="bg-slate-800/40 rounded-xl p-2.5 border border-slate-800">
              <div class="text-[10px] font-black uppercase text-purple-400 tracking-wider mb-2 flex items-center space-x-1.5">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"/></svg>
                <span>Performance & Strategy</span>
              </div>
              <div class="space-y-1">
                ${perfItems.filter(function(i){ return i.show; }).map(function(i){
                  return `<a href="${i.path}" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2 p-2 rounded-lg text-xs font-semibold ${currentPath === i.path ? 'bg-indigo-900 text-white font-extrabold border-l-2 border-[#982B68]' : 'text-slate-300 hover:bg-slate-800'}"><span>${i.icon}</span><span>${i.title}</span></a>`;
                }).join('')}
              </div>
            </div>

            ${userRole !== 'staff' ? `
              <div>
                <a href="reports.html" onclick="toggleMobileNavDrawer()" class="flex items-center space-x-2.5 p-2.5 rounded-xl ${currentPath === 'reports.html' ? 'bg-[#982B68] text-white font-bold' : 'bg-slate-800/60 text-slate-200'}">
                  <svg class="w-4 h-4 text-amber-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                  <span class="text-xs font-bold">Analytics & Reports</span>
                </a>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Mobile Drawer Footer Actions -->
        <div class="pt-6 border-t border-slate-800 space-y-2 mt-6">
          <button onclick="if(confirm('Reload full 2-year dummy dataset?')) { window.RevOpsStore.reseedAllData(); }" class="w-full py-2.5 px-3 bg-amber-950/60 hover:bg-amber-900/80 text-amber-300 border border-amber-800/80 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 cursor-pointer">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
            <span>Reload 2-Yr Data</span>
          </button>

          <a href="change-password.html" class="w-full py-2.5 px-3 bg-indigo-950/60 hover:bg-indigo-900/80 text-indigo-300 border border-indigo-800/80 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 cursor-pointer">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
            <span>Change Password</span>
          </a>

          <button onclick="handleRevOpsLogout()" class="w-full py-2.5 px-3 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 border border-rose-800/80 rounded-xl text-xs font-bold flex items-center justify-center space-x-2 cursor-pointer">
            <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
            <span>Log Out</span>
          </button>
        </div>
      </div>
    </div>

    <!-- FIXED MOBILE BOTTOM DOCK FOR QUICK SINGLE-THUMB ACCESS -->
    <div class="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-slate-900/95 backdrop-blur-md border-t border-slate-800 text-slate-400 py-1.5 px-2 flex items-center justify-around text-[10px]">
      <a href="${userRole === 'staff' ? 'my-scorecard.html' : 'dashboard.html'}" class="flex flex-col items-center py-1 px-2 rounded-lg ${currentPath === 'dashboard.html' || currentPath === 'my-scorecard.html' ? 'text-[#E283BD] font-black' : 'hover:text-white'}">
        <svg class="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 00-1-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>
        <span>Home</span>
      </a>

      <a href="dwm.html" class="flex flex-col items-center py-1 px-2 rounded-lg ${currentPath === 'dwm.html' ? 'text-[#E283BD] font-black' : 'hover:text-white'}">
        <svg class="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>
        <span>DWM Tasks</span>
      </a>

      <a href="expenses.html" class="flex flex-col items-center py-1 px-2 rounded-lg ${currentPath === 'expenses.html' ? 'text-[#E283BD] font-black' : 'hover:text-white'}">
        <svg class="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
        <span>Expenses</span>
      </a>

      <a href="attendance.html" class="flex flex-col items-center py-1 px-2 rounded-lg ${currentPath === 'attendance.html' ? 'text-[#E283BD] font-black' : 'hover:text-white'}">
        <svg class="w-5 h-5 mb-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
        <span>Attendance</span>
      </a>

      <button onclick="toggleMobileNavDrawer()" class="flex flex-col items-center py-1 px-2 rounded-lg text-slate-300 hover:text-white cursor-pointer">
        <svg class="w-5 h-5 mb-0.5 text-[#E283BD]" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
        <span class="font-bold">All Menu</span>
      </button>
    </div>
  `;
}
