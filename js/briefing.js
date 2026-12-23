// Morning Briefing page (briefing.html) - owner request 2026-12-23.
// Free, built-in daily summary for the Director, Sales Head and Technical
// Head: headline + 12 sections (Attendance, Leads, Lead follow-ups, Sales,
// AMC, Spare parts, Service tickets, Collections, My approvals,
// Commitments, Expense claims). Each person's own sections come first and
// open; the rest are one click away. All numbers come from
// RevOpsStore.getMorningBriefing() in js/store.js - never re-calculate them
// here. This page only READS data; buttons only copy text or open
// WhatsApp / another app page.
(function () {
  var VIEW_KEY = 'briefingView';
  var LANG_KEY = 'briefingMsgLang';
  var state = { view: null, lang: 'en', data: null, messages: [], summaries: {} };

  var ORDER = {
    director: ['sales', 'collections', 'approvals', 'attendance', 'leads', 'followups', 'service', 'amc', 'spares', 'commitments', 'expenses'],
    sales: ['followups', 'leads', 'sales', 'spares', 'approvals', 'collections', 'commitments', 'attendance', 'amc', 'service', 'expenses'],
    service: ['service', 'amc', 'spares', 'attendance', 'approvals', 'commitments', 'expenses', 'collections', 'followups', 'leads', 'sales']
  };
  var OPEN_COUNT = 4;
  var TITLES = {
    attendance: ['👥', 'Attendance today'], leads: ['🎯', 'Leads'], followups: ['📞', 'Lead follow-ups'], sales: ['📈', 'Sales'],
    amc: ['📄', 'AMC'], spares: ['⚙️', 'Spare parts'], service: ['🛠️', 'Service tickets'], collections: ['💳', 'Collections (overdue payments)'],
    approvals: ['✅', 'My approvals waiting'], commitments: ['📌', 'Commitments due'], expenses: ['🧾', 'Expense claims waiting']
  };

  function esc(v) { return (typeof escapeHtml === 'function') ? escapeHtml(v) : String(v == null ? '' : v); }
  function money(v) {
    var n = Number(v) || 0, a = Math.abs(n);
    if (a >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
    if (a >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function store() { return window.RevOpsStore; }

  function stat(label, value, sub, tone) {
    var colour = tone === 'bad' ? 'text-rose-300' : tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : 'text-white';
    return '<div class="bg-slate-800/60 border border-slate-700 rounded-xl p-3">' +
      '<div class="text-[10px] uppercase tracking-wider font-bold text-slate-400">' + esc(label) + '</div>' +
      '<div class="text-lg font-black mt-1 ' + colour + '">' + value + '</div>' +
      (sub ? '<div class="text-[11px] text-slate-400 mt-0.5">' + sub + '</div>' : '') + '</div>';
  }
  function stats(list) { return '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">' + list.join('') + '</div>'; }
  function empty(text) { return '<p class="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-xl px-3 py-2">✓ ' + esc(text) + '</p>'; }
  function sub(title) { return '<h3 class="text-xs font-black text-slate-200 mt-4 mb-2">' + title + '</h3>'; }
  function table(headers, rows) {
    return '<div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-400 border-b border-slate-700">' +
      headers.map(function (h) { return '<th class="py-2 pr-3 font-bold whitespace-nowrap">' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function tr(cells) { return '<tr class="border-b border-slate-800 align-top">' + cells.map(function (c) { return '<td class="py-2 pr-3">' + c + '</td>'; }).join('') + '</tr>'; }
  function link(href, text) { return '<a href="' + esc(href) + '" class="text-sky-300 hover:text-sky-200 underline font-bold">' + esc(text) + '</a>'; }
  function chips(list, tone) {
    if (!list.length) return '';
    var cls = tone === 'bad' ? 'bg-rose-950/60 border-rose-800/60 text-rose-200' : tone === 'warn' ? 'bg-amber-950/60 border-amber-800/60 text-amber-200' : 'bg-slate-800 border-slate-700 text-slate-200';
    return '<div class="flex flex-wrap gap-1.5">' + list.map(function (t) { return '<span class="px-2 py-1 rounded-lg border text-[11px] font-semibold ' + cls + '">' + t + '</span>'; }).join('') + '</div>';
  }
  function countList(list) { return list.map(function (x) { return esc(x.name) + ' <b>' + x.count + '</b>'; }); }

  // ---------- whose sections come first ----------
  function guessView() {
    try { var saved = localStorage.getItem(VIEW_KEY); if (ORDER[saved]) return saved; } catch (e) {}
    if (typeof hasApprovalAuthority === 'function' && hasApprovalAuthority('isDirector')) return 'director';
    var empId = localStorage.getItem('employeeId') || '';
    var me = (store().getCollection('employees') || []).find(function (e) { return e.employeeId === empId; }) || {};
    var job = ((me.designation || '') + ' ' + (me.department || '')).toLowerCase();
    if (/service|technical|engineer/.test(job)) return 'service';
    if (/sales|business development|marketing/.test(job)) return 'sales';
    return 'director';
  }

  // ---------- ready-made follow-up messages (EN / TA / HI) ----------
  function followUpMessage(it, lang) {
    var lh = store().getCompanyLetterhead ? store().getCompanyLetterhead(it.companyId) : { name: 'Measure DI' };
    var company = lh.name || 'Measure DI';
    var product = it.product ? it.product : '';
    var isQuote = it.colName === 'quotations';
    var sender = it.owner && it.owner !== 'Not assigned' ? it.owner : '';
    if (lang === 'ta') {
      var cTa = it.contactPerson || 'ஐயா/அம்மா';
      return 'வணக்கம் ' + cTa + ', ' + company + ' நிறுவனத்திலிருந்து. ' +
        (isQuote ? 'எங்கள் விலைப்புள்ளி ' + it.ref + (product ? ' (' + product + ')' : '') + ' தொடர்பாக - ஏதேனும் விளக்கம் தேவைப்பட்டால் தெரிவிக்கவும். '
                 : (product ? product + ' தொடர்பாக ' : '') + 'உங்களுடன் பேச விரும்புகிறோம். ') +
        'அடுத்த நடவடிக்கை பற்றி பேச உங்களுக்கு வசதியான நேரத்தைத் தெரிவிக்கவும். நன்றி.' + (sender ? ' - ' + sender : '');
    }
    if (lang === 'hi') {
      var cHi = it.contactPerson || 'महोदय/महोदया';
      return 'नमस्ते ' + cHi + ', ' + company + ' की ओर से। ' +
        (isQuote ? 'हमारे कोटेशन ' + it.ref + (product ? ' (' + product + ')' : '') + ' के संबंध में - यदि कोई स्पष्टीकरण चाहिए तो कृपया बताएं। '
                 : (product ? product + ' के संबंध में ' : '') + 'हम आपसे बात करना चाहते हैं। ') +
        'अगले कदम पर बात करने के लिए कृपया अपना सुविधाजनक समय बताएं। धन्यवाद।' + (sender ? ' - ' + sender : '');
    }
    var cEn = it.contactPerson || 'Sir/Madam';
    return 'Dear ' + cEn + ', greetings from ' + company + '. ' +
      (isQuote ? 'This is regarding our quotation ' + it.ref + (product ? ' for ' + product : '') + '. Please let us know if you need any clarification. '
               : 'We would like to discuss your requirement' + (product ? ' for ' + product : '') + '. ') +
      'Could you please share a convenient time to discuss the next step? Thank you.' + (sender ? ' - ' + sender : '');
  }

  function waLink(phone, text) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) digits = '91' + digits;
    if (digits.length === 11 && digits.charAt(0) === '0') digits = '91' + digits.slice(1);
    if (digits.length < 11) return '';
    return 'https://wa.me/' + digits + '?text=' + encodeURIComponent(text);
  }


  // ================= sections =================
  var R = {};

  R.attendance = function (d) {
    var a = d.attendance, L = [];
    if (a.isSunday) { L.push('Sunday - no attendance expected'); return { html: empty('Sunday - no attendance expected today.'), lines: L }; }
    var html = stats([
      stat('Present', a.present.length + ' / ' + a.total, 'punched in today', a.present.length < a.total ? 'warn' : 'good'),
      stat('Late (after ' + a.officeStart + ')', String(a.late.length), '', a.late.length ? 'warn' : 'good'),
      stat('On leave', String(a.onLeave.length), ''),
      stat('Not punched in yet', String(a.notIn.length), '', a.notIn.length ? 'bad' : 'good')
    ]);
    if (a.late.length) html += sub('Late today') + chips(a.late.map(function (x) { return esc(x.name) + ' · ' + esc(x.time); }), 'warn');
    if (a.notIn.length) html += sub('Not punched in yet') + chips(a.notIn.map(function (x) { return esc(x.name); }), 'bad');
    if (a.onLeave.length) html += sub('On leave') + chips(a.onLeave.map(function (x) { return esc(x.name) + (x.kind === 'Half-Day' ? ' (half day)' : ''); }));
    html += sub('Forgot to punch out on ' + esc(a.lastWorkDayLabel)) + (a.missedPunchOut.length ? chips(a.missedPunchOut.map(function (x) { return esc(x.name); }), 'warn') : empty('Everyone punched out.'));
    html += sub('Daily Work (DWM) not updated for ' + esc(a.lastWorkDayLabel)) + (a.dwmMissing.length ? chips(a.dwmMissing.map(function (x) { return esc(x.name) + (x.planned ? '' : ' (no plan)'); }), 'warn') : empty('Everyone who worked updated their DWM.'));
    html += '<p class="text-[11px] text-slate-400 mt-3">' + link('attendance.html', 'Attendance') + ' · ' + link('dwm.html', 'Daily Work (DWM)') + '</p>';
    L.push('Attendance: ' + a.present.length + '/' + a.total + ' present, ' + a.late.length + ' late, ' + a.onLeave.length + ' on leave, ' + a.notIn.length + ' not in yet');
    if (a.missedPunchOut.length || a.dwmMissing.length) L.push('  Missed punch-out: ' + a.missedPunchOut.length + ', DWM not updated: ' + a.dwmMissing.length);
    return { html: html, lines: L };
  };

  R.leads = function (d) {
    var l = d.leads, L = [];
    var html = stats([
      stat('New leads - ' + d.sinceLabel, String(l.newCount), money(l.newValue) + ' estimated', l.newCount ? 'good' : ''),
      stat('Lost - ' + d.sinceLabel, String(l.lost.length), money(l.lost.reduce(function (s, x) { return s + x.value; }, 0)), l.lost.length ? 'bad' : ''),
      stat('Gone quiet (30+ days)', String(l.quietCount), 'open, no activity', l.quietCount ? 'warn' : 'good'),
      stat('Stuck > ' + l.stuck.days + ' days', String(l.stuck.count), money(l.stuck.value), l.stuck.count ? 'warn' : 'good')
    ]);
    if (l.newCount) html += sub('New leads by salesperson') + chips(countList(l.newBySalesperson)) + sub('New leads by source') + chips(countList(l.newBySource));
    html += sub('Lost - ' + esc(d.sinceLabel)) + (l.lost.length ? table(['Lead', 'Customer', 'Value', 'Reason', 'Owner'], l.lost.map(function (x) {
      return tr([esc(x.ref), esc(x.customerName), money(x.value), esc(x.reason) + (x.stage ? '<div class="text-[10px] text-slate-400">lost at ' + esc(x.stage) + '</div>' : ''), esc(x.owner)]);
    })) : empty('No lead was marked lost.'));
    html += sub('Gone quiet - biggest first') + (l.quiet.length ? table(['Lead', 'Customer', 'Stage', 'Value', 'Quiet for', 'Owner'], l.quiet.map(function (x) {
      return tr([link('leads.html', x.ref), esc(x.customerName), esc(x.stage), money(x.value), plural(x.quietDays, 'day'), esc(x.owner)]);
    })) : empty('Every open lead had activity in the last 30 days.'));
    html += sub('Stuck the longest - biggest first') + (l.stuck.top.length ? table(['Lead', 'Customer', 'Stage', 'Value', 'Owner'], l.stuck.top.map(function (x) {
      return tr([link('leads.html', x.ref), esc(x.customerName), esc(x.stage), money(x.value), esc(x.owner)]);
    })) : empty('No open deal stuck that long.'));
    L.push('Leads: ' + l.newCount + ' new (' + money(l.newValue) + '), ' + l.lost.length + ' lost, ' + l.quietCount + ' gone quiet, ' + l.stuck.count + ' stuck');
    return { html: html, lines: L };
  };

  R.followups = function (d) {
    var f = d.followUps, L = [];
    var html = stats([
      stat('Due today or late', String(f.total), '', f.total ? 'warn' : 'good'),
      stat('Already late', String(f.late), '', f.late ? 'bad' : 'good'),
      stat('Logged - ' + d.sinceLabel, String(f.loggedTotal), 'follow-ups actually done', f.loggedTotal ? 'good' : 'warn'),
      stat('Salespeople with due items', String(f.groups.length), '')
    ]);
    html += sub('Follow-ups logged ' + esc(d.sinceLabel.toLowerCase()) + ', per person') + (f.loggedBy.length ? chips(countList(f.loggedBy)) : '<p class="text-xs text-amber-300">No follow-up was logged.</p>');
    if (!f.groups.length) html += sub('Due now') + empty('No follow-ups are due today.');
    else {
      html += sub('Due now, by salesperson') + '<p class="text-[11px] text-slate-400 mb-2">"Copy message" copies a ready-made customer message (language chosen at the top). After the call, log the follow-up on the Lead or Quotation as usual.</p>';
      f.groups.forEach(function (g) {
        L.push('  - ' + g.owner + ': ' + g.items.length + ' due' + (g.late ? ' (' + g.late + ' late)' : ''));
        html += '<details class="mb-2 bg-slate-800/40 border border-slate-700 rounded-xl"' + (f.groups.length <= 3 ? ' open' : '') + '>' +
          '<summary class="cursor-pointer px-4 py-2.5 text-xs font-black text-white flex items-center justify-between gap-2"><span>👤 ' + esc(g.owner) + '</span><span class="text-slate-300">' +
          plural(g.items.length, 'follow-up') + (g.late ? ' · <span class="text-rose-300">' + g.late + ' late</span>' : '') + '</span></summary><div class="px-4 pb-3">' +
          table(['Ref', 'Customer', 'Stage', 'Due', 'Message'], g.items.map(function (it) {
            var idx = state.messages.length; state.messages.push(it);
            var wa = waLink(it.phone, followUpMessage(it, state.lang));
            return tr([link(it.colName === 'leads' ? 'leads.html' : 'quotations.html', it.ref),
              esc(it.customerName) + (it.product ? '<div class="text-[10px] text-slate-400">' + esc(it.product) + '</div>' : ''), esc(it.status),
              esc(it.followUpDate || '-') + (it.daysLate ? '<div class="text-[10px] text-rose-300 font-bold">' + plural(it.daysLate, 'day') + ' late</div>' : '<div class="text-[10px] text-amber-300 font-bold">today</div>'),
              '<div class="flex flex-wrap gap-1"><button type="button" onclick="Briefing.copyMessage(' + idx + ')" class="px-2 py-1 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-[10px] font-bold cursor-pointer">📋 Copy message</button>' +
              (wa ? '<a href="' + esc(wa) + '" target="_blank" rel="noopener" class="px-2 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-[10px] font-bold">WhatsApp</a>' : '') + '</div>']);
          })) + '</div></details>';
      });
    }
    L.unshift('Follow-ups: ' + f.total + ' due (' + f.late + ' late); ' + f.loggedTotal + ' logged ' + d.sinceLabel.toLowerCase());
    return { html: html, lines: L };
  };

  R.sales = function (d) {
    var s = d.sales, L = [];
    var targetTxt, targetTone, pace;
    if (!s.targetSet || !s.target) { targetTxt = 'Target not set'; targetTone = 'warn'; pace = 'Set it on the AOP page'; }
    else {
      var behind = s.achievedPct + 5 < s.yearElapsedPct;
      targetTxt = s.achievedPct.toFixed(1) + '%'; targetTone = behind ? 'bad' : 'good';
      pace = money(s.fyBooked) + ' of ' + money(s.target) + ' · ' + s.yearElapsedPct.toFixed(0) + '% of year gone · ' + (behind ? '<b class="text-rose-300">behind pace</b>' : 'on pace');
    }
    var html = stats([
      stat('Orders - ' + d.sinceLabel, money(s.recentOrders.value), plural(s.recentOrders.count, 'order'), s.recentOrders.count ? 'good' : ''),
      stat('Booked this month', money(s.monthBooked), 'Orders + AMC orders'),
      stat('FY ' + (d.financialYear || '') + ' vs target', targetTxt, pace, targetTone),
      stat('Open pipeline', money(s.openPipeline.value), s.openPipeline.count + ' deals · weighted ' + money(s.openPipeline.weightedForecast))
    ]);
    html += sub('Orders booked - ' + esc(d.sinceLabel)) + (s.recentOrders.orders.length ? table(['Order', 'Customer', 'Value', 'Salesperson'], s.recentOrders.orders.slice(0, 8).map(function (r) {
      return tr([esc(r.ref) + (r.isAmc ? ' <span class="text-[9px] font-black bg-teal-900 text-teal-200 px-1 rounded">AMC</span>' : ''), esc(r.customerName), '<b>' + money(r.value) + '</b>', esc(r.salesperson || '-')]);
    })) : '<p class="text-xs text-slate-400">No orders booked.</p>');
    html += sub('Booked this month by salesperson') + (s.monthBySalesperson.length ? chips(s.monthBySalesperson.map(function (x) { return esc(x.name) + ' <b>' + money(x.value) + '</b>'; })) : '<p class="text-xs text-slate-400">No orders this month yet.</p>');
    html += sub('Quotations sent - ' + esc(d.sinceLabel) + ' (' + s.quotesSent.length + ')') + (s.quotesSent.length ? table(['Quotation', 'Customer', 'Value', 'Owner'], s.quotesSent.map(function (q) {
      return tr([link('quotations.html', q.ref), esc(q.customerName), money(q.value), esc(q.owner)]);
    })) : '<p class="text-xs text-slate-400">No quotation was sent.</p>');
    html += sub('Sent more than 15 days ago, no reply yet (' + s.noReplyCount + ')') + (s.noReply.length ? table(['Quotation', 'Customer', 'Value', 'Sent', 'Owner'], s.noReply.map(function (q) {
      return tr([link('quotations.html', q.ref), esc(q.customerName), money(q.value), plural(q.daysSinceSent, 'day') + ' ago', esc(q.owner)]);
    })) : empty('No quotation is waiting that long.'));
    html += sub('Waiting for approval (' + s.pendingApproval.length + ')' + (s.pendingRatification ? ' · ' + s.pendingRatification + ' waiting for Director ratification' : '')) +
      (s.pendingApproval.length ? table(['Quotation', 'Customer', 'Value', 'Owner', 'Created'], s.pendingApproval.map(function (q) {
        return tr([link('quotations.html?approveId=' + encodeURIComponent(q.id), q.ref), esc(q.customerName), money(q.value), esc(q.owner), esc(q.createdDate || '-')]);
      })) : empty('No quotation is waiting for approval.'));
    L.push('Sales: ' + money(s.recentOrders.value) + ' booked ' + d.sinceLabel.toLowerCase() + ' (' + s.recentOrders.count + '), ' + money(s.monthBooked) + ' this month' +
      (s.target ? ', FY ' + s.achievedPct.toFixed(1) + '% of target (' + s.yearElapsedPct.toFixed(0) + '% of year gone)' : ''));
    L.push('  Quotations: ' + s.quotesSent.length + ' sent, ' + s.noReplyCount + ' no reply 15+ days, ' + s.pendingApproval.length + ' waiting approval');
    return { html: html, lines: L };
  };

  R.amc = function (d) {
    var a = d.amc, L = [];
    var late = a.pmVisits.filter(function (v) { return v.daysLate > 0; }).length;
    var html = stats([
      stat('Renewals due', String(a.renewals.length), 'ending in 60 days / ended in last 30', a.renewals.length ? 'warn' : 'good'),
      stat('PM visits missed', String(late), 'scheduled date passed', late ? 'bad' : 'good'),
      stat('PM visits this week', String(a.pmVisits.length - late), 'next 7 days'),
      stat('AMC booked this month', money(a.month.value), plural(a.month.count, 'AMC order'))
    ]);
    html += sub('Preventive maintenance visits - missed and this week') + (a.pmVisits.length ? table(['Contract', 'Customer', 'Visit', 'Date', 'Engineer'], a.pmVisits.map(function (v) {
      return tr([link('amc-contracts.html', v.ref), esc(v.customerName), esc(v.quarter), esc(v.date) + '<div class="text-[10px] ' + (v.daysLate ? 'text-rose-300 font-bold">' + plural(v.daysLate, 'day') + ' late' : 'text-amber-300">' + (v.dueInDays === 0 ? 'today' : 'in ' + plural(v.dueInDays, 'day'))) + '</div>', esc(v.engineer || '-')]);
    })) : empty('No visit is missed or due this week.'));
    html += sub('Contracts to renew') + (a.renewals.length ? table(['Contract', 'Customer', 'Machine', 'Ends', 'Annual value'], a.renewals.map(function (c) {
      var when = c.daysLeft < 0 ? '<b class="text-rose-300">ended ' + plural(-c.daysLeft, 'day') + ' ago</b>' : c.daysLeft === 0 ? '<b class="text-rose-300">today</b>' : 'in ' + plural(c.daysLeft, 'day');
      return tr([link('amc-contracts.html', c.ref), esc(c.customerName), esc(c.model || '-'), esc(c.endDate) + '<div class="text-[10px]">' + when + '</div>', money(c.value)]);
    })) : empty('No AMC contract ends in the next 60 days.'));
    L.push('AMC: ' + plural(a.renewals.length, 'renewal') + ' due, ' + plural(late, 'PM visit') + ' missed, ' + (a.pmVisits.length - late) + ' this week, ' + money(a.month.value) + ' booked this month');
    return { html: html, lines: L };
  };

  R.spares = function (d) {
    var s = d.spares, L = [];
    var diff = s.month.value - s.lastMonth.value;
    var html = stats([
      stat('Parts orders this month', money(s.month.value), plural(s.month.count, 'order')),
      stat('Same days last month', money(s.lastMonth.value), (diff >= 0 ? '▲ ' : '▼ ') + money(Math.abs(diff)), diff >= 0 ? 'good' : 'bad'),
      stat('Spares enquiries open', String(s.openLeads), s.leadsDue.length + ' need a follow-up', s.leadsDue.length ? 'warn' : ''),
      stat('Parts quotations open', String(s.quotesOpenCount), money(s.quotesOpenValue))
    ]);
    if (s.unmarkedThisMonth) html += '<p class="text-[11px] text-amber-300 mb-2">' + plural(s.unmarkedThisMonth, 'Service and Parts order') + ' this month not marked Parts or Service - open them on Orders so they count here.</p>';
    html += sub('Spares enquiries needing follow-up') + (s.leadsDue.length ? table(['Enquiry', 'Customer', 'Stage', 'Value', 'Due', 'Owner'], s.leadsDue.slice(0, 10).map(function (x) {
      return tr([link('service-leads.html', x.ref), esc(x.customerName), esc(x.stage), money(x.value), esc(x.dueDate) + (x.daysLate ? '<div class="text-[10px] text-rose-300 font-bold">' + plural(x.daysLate, 'day') + ' late</div>' : ''), esc(x.owner)]);
    })) : empty('No spares enquiry is waiting for follow-up.'));
    html += sub('Parts / service quotations still open - biggest first') + (s.quotesOpen.length ? table(['Quotation', 'Customer', 'Value', 'Owner'], s.quotesOpen.map(function (q) {
      return tr([link('quotations.html', q.ref), esc(q.customerName), money(q.value), esc(q.owner)]);
    })) : empty('No open parts quotation.'));
    L.push('Spare parts: ' + money(s.month.value) + ' this month (last month same days ' + money(s.lastMonth.value) + '), ' + plural(s.leadsDue.length, 'enquiry', 'enquiries') + ' to follow up, ' + plural(s.quotesOpenCount, 'quotation') + ' open');
    return { html: html, lines: L };
  };

  R.service = function (d) {
    var s = d.service, m = s.monthMetrics || {}, L = [];
    var oldest = s.openTickets.length ? (s.openTickets[0].ageDays || 0) : 0;
    var html = stats([
      stat('Open tickets', String(s.openTickets.length), s.openTickets.length ? 'oldest ' + plural(oldest, 'day') : '', s.openTickets.length ? 'warn' : 'good'),
      stat('Past promised date (SLA)', String(s.slaBreached.length), '', s.slaBreached.length ? 'bad' : 'good'),
      stat(d.sinceLabel + ': raised / resolved', s.raisedRecently + ' / ' + s.resolvedRecently, ''),
      stat('Avg days to resolve', m.avgDaysToResolve === null || m.avgDaysToResolve === undefined ? '-' : m.avgDaysToResolve.toFixed(1), 'this month')
    ]);
    html += sub('Past promised (SLA) date - Critical first') + (s.slaBreached.length ? table(['Ticket', 'Customer', 'Machine', 'Severity', 'Engineer', 'Over by'], s.slaBreached.slice(0, 10).map(function (t) {
      return tr([link('service-tickets.html', t.ref), esc(t.customerName), esc(t.model), '<b class="' + (t.severity === 'Critical' ? 'text-rose-300' : '') + '">' + esc(t.severity || '-') + '</b>', esc(t.engineer || 'Not assigned'), '<b class="text-rose-300">' + plural(t.slaDaysOver, 'day') + '</b>']);
    })) : empty('No ticket is past its promised date.'));
    html += sub('All open tickets - oldest first') + (s.openTickets.length ? table(['Ticket', 'Customer', 'Machine', 'Problem', 'Engineer', 'Age'], s.openTickets.slice(0, 15).map(function (t) {
      return tr([link('service-tickets.html', t.ref), esc(t.customerName), esc(t.model) + (t.serial ? '<div class="text-[10px] text-slate-400">' + esc(t.serial) + '</div>' : ''),
        esc(t.complaint || '-') + (t.severity ? '<div class="text-[10px] text-slate-400">' + esc(t.severity) + '</div>' : ''), esc(t.engineer || 'Not assigned'),
        '<b class="' + ((t.ageDays || 0) > 7 ? 'text-rose-300' : 'text-amber-300') + '">' + (t.ageDays === null ? '-' : plural(t.ageDays, 'day')) + '</b>']);
    })) + (s.openTickets.length > 15 ? '<p class="text-[11px] text-slate-400 mt-2">+ ' + (s.openTickets.length - 15) + ' more on ' + link('service-tickets.html', 'Service Tickets') + '</p>' : '') : empty('No open service tickets.'));
    html += '<div class="grid grid-cols-1 lg:grid-cols-2 gap-4"><div>' + sub('Workload per engineer') + (s.engineerWorkload.length ? table(['Engineer', 'Open', '> 7 days', 'Past SLA'], s.engineerWorkload.map(function (w) {
      return tr([esc(w.engineer), '<b>' + w.open + '</b>', String(w.over7Days), w.slaBreached ? '<b class="text-rose-300">' + w.slaBreached + '</b>' : '0']);
    })) : empty('No open tickets.')) + '</div><div>' + sub('Repeat defects (last 90 days)') + (s.repeatDefects.length ? table(['Customer', 'Machine', 'Tickets', 'Open'], s.repeatDefects.slice(0, 10).map(function (r) {
      return tr([esc(r.customerName), esc(r.model), '<b class="text-rose-300">' + r.count + '</b><div class="text-[10px] text-slate-400">' + esc(r.refs.slice(0, 4).join(', ')) + '</div>', String(r.open)]);
    })) : empty('No machine had 2+ tickets in 90 days.')) + '</div></div>';
    L.push('Service: ' + s.openTickets.length + ' open (oldest ' + oldest + ' days), ' + s.slaBreached.length + ' past SLA, ' + s.raisedRecently + ' raised / ' + s.resolvedRecently + ' resolved ' + d.sinceLabel.toLowerCase() + ', ' + s.repeatDefects.length + ' repeat defects');
    return { html: html, lines: L };
  };

  R.collections = function (d) {
    var c = d.collections, b = c.ageBuckets, L = [];
    var html = stats([
      stat('Overdue total', money(c.total), plural(c.invoiceCount, 'invoice') + ' · ' + plural(c.customerCount, 'customer'), c.total ? 'bad' : 'good'),
      stat('Overdue up to 30 days', money(b.d0_30), ''), stat('31 - 90 days', money(b.d31_60 + b.d61_90), '', (b.d31_60 + b.d61_90) ? 'warn' : ''),
      stat('More than 90 days', money(b.d90plus), '', b.d90plus ? 'bad' : '')
    ]);
    html += (c.topCustomers.length ? table(['Customer', 'Overdue', 'Invoices', 'Oldest'], c.topCustomers.map(function (x) {
      return tr([esc(x.customerName), '<b class="text-rose-300">' + money(x.balance) + '</b>', String(x.invoices), plural(x.oldestDays, 'day')]);
    })) : empty('No overdue invoices.')) + '<p class="text-[11px] text-slate-400 mt-2">Send reminders from ' + link('payments.html', 'Payments & Collections') + ' (Client AR) - it uses the right company letterhead.</p>';
    L.push('Overdue payments: ' + money(c.total) + ' from ' + plural(c.customerCount, 'customer') + ' (over 90 days: ' + money(b.d90plus) + ')');
    c.topCustomers.slice(0, 3).forEach(function (x) { L.push('  - ' + x.customerName + ': ' + money(x.balance)); });
    return { html: html, lines: L };
  };

  R.approvals = function (d) {
    var a = d.approvals, L = [];
    if (!a.total) { L.push('My approvals waiting: none'); return { html: empty('Nothing is waiting for your approval.'), lines: L }; }
    var html = '<p class="text-xs text-slate-300 mb-2">' + plural(a.total, 'item') + ' waiting for <b>you</b> - the same list as the ' + link('approvals.html', 'Approvals') + ' page.</p>';
    a.sections.forEach(function (s) {
      html += sub(esc(s.icon) + ' ' + esc(s.title) + ' (' + s.count + ')') + table(['Ref', 'Customer / for', 'Amount', 'By'], s.rows.map(function (r) {
        return tr([r.link ? link(r.link, r.ref || 'Open') : esc(r.ref || '-'), esc(r.customer || '-'), r.amount !== undefined && r.amount !== '' ? money(r.amount) : '-', esc(r.by || '-')]);
      }));
    });
    L.push('My approvals waiting: ' + a.total);
    return { html: html, lines: L };
  };

  R.commitments = function (d) {
    var c = d.commitments, L = [];
    var html = stats([stat('Due today or overdue', String(c.count), '', c.count ? 'warn' : 'good'), stat('Overdue', String(c.overdue), '', c.overdue ? 'bad' : 'good')]);
    if (c.byOwner.length) html += sub('By person') + chips(countList(c.byOwner), 'warn');
    html += sub('Most overdue first') + (c.items.length ? table(['Commitment', 'Owner', 'Given by', 'Due'], c.items.map(function (x) {
      return tr([esc(x.text) + (x.meeting ? '<div class="text-[10px] text-slate-400">' + esc(x.meeting) + '</div>' : ''), esc(x.owner), esc(x.givenBy || '-'),
        esc(x.due) + (x.daysLate ? '<div class="text-[10px] text-rose-300 font-bold">' + plural(x.daysLate, 'day') + ' late</div>' : '<div class="text-[10px] text-amber-300 font-bold">today</div>')]);
    })) : empty('No commitment is due.')) + '<p class="text-[11px] text-slate-400 mt-2">' + link('commitments.html', 'Commitment Register') + '</p>';
    L.push('Commitments: ' + c.count + ' due (' + c.overdue + ' overdue)');
    return { html: html, lines: L };
  };

  R.expenses = function (d) {
    var e = d.expenses, L = [];
    var html = stats([
      stat('Waiting for manager', String(e.manager.count), money(e.manager.amount), e.manager.count ? 'warn' : 'good'),
      stat('Waiting for Director', String(e.director.count), money(e.director.amount), e.director.count ? 'warn' : 'good'),
      stat('Tour Report not written', String(e.tourReport.count), money(e.tourReport.amount) + ' held back', e.tourReport.count ? 'warn' : 'good')
    ]);
    if (e.manager.people.length) html += sub('Waiting for manager - by person') + chips(countList(e.manager.people));
    if (e.tourReport.people.length) html += sub('Tour Report still to write - by person') + chips(countList(e.tourReport.people), 'warn');
    html += '<p class="text-[11px] text-slate-400 mt-2">' + link('expenses.html', 'Expenses') + ' · ' + link('approvals.html', 'Approvals') + '</p>';
    L.push('Expense claims: ' + e.manager.count + ' with manager, ' + e.director.count + ' with Director, ' + plural(e.tourReport.count, 'tour report') + ' pending');
    return { html: html, lines: L };
  };

  function headlineHtml(d) {
    var h = d.headline;
    var items = [
      ['📦', money(h.bookedRecently) + ' booked', d.sinceLabel.toLowerCase(), h.bookedRecently ? 'good' : ''],
      ['🎯', plural(h.newLeads, 'new lead'), d.sinceLabel.toLowerCase(), ''],
      ['📞', plural(h.lateFollowUps, 'late follow-up'), '', h.lateFollowUps ? 'bad' : 'good'],
      ['🛠️', plural(h.slaBreached, 'ticket') + ' past SLA', '', h.slaBreached ? 'bad' : 'good'],
      ['💳', money(h.overdueTotal) + ' overdue', '', h.overdueTotal ? 'bad' : 'good'],
      ['👥', h.present + '/' + h.staff + ' present', '', ''],
      ['✅', plural(h.myApprovals, 'approval') + ' for you', '', h.myApprovals ? 'warn' : 'good']
    ];
    state.headlineLine = items.map(function (i) { return i[1] + (i[2] ? ' ' + i[2] : ''); }).join(' · ');
    return '<section class="bg-gradient-to-r from-[#982B68]/30 to-slate-850 border border-[#982B68]/50 rounded-2xl p-4 shadow-xl"><div class="flex flex-wrap gap-2">' + items.map(function (i) {
      var c = i[3] === 'bad' ? 'text-rose-200 border-rose-700/60' : i[3] === 'warn' ? 'text-amber-200 border-amber-700/60' : i[3] === 'good' ? 'text-emerald-200 border-emerald-700/60' : 'text-white border-slate-600';
      return '<span class="px-3 py-1.5 rounded-xl bg-slate-900/60 border text-xs font-black ' + c + '">' + i[0] + ' ' + esc(i[1]) + (i[2] ? ' <span class="font-semibold text-slate-400">' + esc(i[2]) + '</span>' : '') + '</span>';
    }).join('') + '</div></section>';
  }

  function render() {
    var el = document.getElementById('brief-content');
    if (!el || !store() || typeof store().getMorningBriefing !== 'function') return;
    var companySel = document.getElementById('brief-company-filter');
    var companyId = store().readCompanyFilter ? store().readCompanyFilter('brief-company-filter') : 'All';
    if (companySel && store().setSelectedCompany && companySel.value) store().setSelectedCompany(companySel.value);
    var data;
    try { data = store().getMorningBriefing({ companyId: companyId }); }
    catch (err) {
      console.error('[briefing] could not build the briefing', err);
      el.innerHTML = '<p class="text-xs text-rose-300">Sorry - the briefing could not be worked out. Please refresh the page (F5).</p>';
      return;
    }
    state.data = data; state.messages = []; state.summaries = {};
    var viewSel = document.getElementById('brief-view');
    if (viewSel) viewSel.value = state.view;
    var sub = document.getElementById('brief-subtitle');
    if (sub) sub.textContent = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) +
      ' - worked out from the app\'s own data. This page only reads; nothing is saved or sent from here.';

    var order = ORDER[state.view] || ORDER.director;
    var html = headlineHtml(data);
    html += '<nav class="flex flex-wrap gap-1.5">' + order.map(function (k) {
      return '<button type="button" onclick="Briefing.jump(\'' + k + '\')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 cursor-pointer">' + TITLES[k][0] + ' ' + esc(TITLES[k][1]) + '</button>';
    }).join('') + '</nav>';
    order.forEach(function (k, i) {
      var out;
      try { out = R[k](data); } catch (err) { console.error('[briefing] section ' + k, err); out = { html: '<p class="text-xs text-rose-300">This section could not be shown.</p>', lines: [] }; }
      state.summaries[k] = out.lines;
      html += '<details id="brief-sec-' + k + '" class="bg-slate-850 border border-slate-800 rounded-2xl shadow-xl"' + (i < OPEN_COUNT ? ' open' : '') + '>' +
        '<summary class="cursor-pointer px-5 py-4 text-sm font-black text-white flex items-center gap-2"><span>' + TITLES[k][0] + '</span><span>' + esc(TITLES[k][1]) + '</span>' +
        '<span class="ml-auto text-[11px] font-semibold text-slate-400 truncate max-w-[55%]">' + esc((out.lines[0] || '').replace(/^[^:]*:\s*/, '')) + '</span></summary>' +
        '<div class="px-5 pb-5">' + out.html + '</div></details>';
    });
    el.innerHTML = html;
  }

  function toast(text) {
    var t = document.getElementById('brief-toast');
    if (!t) return;
    t.textContent = text; t.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.classList.add('hidden'); }, 2500);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }
  function copyText(text) {
    var done = function () { toast('Copied - paste it into WhatsApp or email'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    else { fallbackCopy(text); done(); }
  }

  window.Briefing = {
    init: function () {
      try { state.lang = localStorage.getItem(LANG_KEY) || 'en'; } catch (e) {}
      var langSel = document.getElementById('brief-lang');
      if (langSel) langSel.value = state.lang;
      state.view = guessView();
      render();
      // Re-draw when fresh data arrives from the database.
      if (store()) store().onAnySync = render;
    },
    render: render,
    setView: function (v) {
      if (!ORDER[v]) return;
      state.view = v;
      try { localStorage.setItem(VIEW_KEY, v); } catch (e) {}
      render();
    },
    setLang: function (lang) { state.lang = lang; try { localStorage.setItem(LANG_KEY, lang); } catch (e) {} render(); },
    onCompanyChange: function () { render(); },
    jump: function (k) {
      var s = document.getElementById('brief-sec-' + k);
      if (!s) return;
      s.open = true;
      s.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    copyMessage: function (idx) { var it = state.messages[idx]; if (it) copyText(followUpMessage(it, state.lang)); },
    // Plain-text summary of every section, in this person's order - for a
    // WhatsApp group or an email.
    copySummary: function () {
      var order = ORDER[state.view] || ORDER.director;
      var lines = ['K-30 Morning Briefing - ' + new Date().toLocaleDateString('en-IN'), state.headlineLine || '', ''];
      order.forEach(function (k) { (state.summaries[k] || []).forEach(function (l) { lines.push(l); }); });
      copyText(lines.join('\n'));
    },
    _followUpMessage: followUpMessage
  };
})();
