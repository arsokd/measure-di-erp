// Morning Briefing page (briefing.html) - owner request 2026-12-23.
// Free, built-in "AI-agent-like" daily summary for the Director (Business
// Overview), the Sales Head (Sales Follow-ups) and the Technical Head
// (Service). All numbers come from RevOpsStore.getMorningBriefing() in
// js/store.js - never re-calculate them here. This page only READS data;
// the buttons only copy text or open WhatsApp / another app page.
(function () {
  var TAB_KEY = 'briefingTab';
  var LANG_KEY = 'briefingMsgLang';
  var state = { tab: null, lang: 'en', data: null, messages: [], summaries: {} };

  function esc(v) { return (typeof escapeHtml === 'function') ? escapeHtml(v) : String(v == null ? '' : v); }

  // ₹ in Crore / Lakh, the way the team talks about deal sizes.
  function money(v) {
    var n = Number(v) || 0;
    var a = Math.abs(n);
    if (a >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
    if (a >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
    return '₹' + Math.round(n).toLocaleString('en-IN');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function store() { return window.RevOpsStore; }

  function card(title, icon, body, extraClass) {
    return '<section class="bg-slate-850 border border-slate-800 rounded-2xl p-5 shadow-xl ' + (extraClass || '') + '">' +
      '<h2 class="text-sm font-black text-white flex items-center gap-2 mb-3"><span>' + icon + '</span><span>' + esc(title) + '</span></h2>' +
      body + '</section>';
  }
  function stat(label, value, sub, tone) {
    var colour = tone === 'bad' ? 'text-rose-300' : tone === 'good' ? 'text-emerald-300' : tone === 'warn' ? 'text-amber-300' : 'text-white';
    return '<div class="bg-slate-800/60 border border-slate-700 rounded-xl p-4">' +
      '<div class="text-[10px] uppercase tracking-wider font-bold text-slate-400">' + esc(label) + '</div>' +
      '<div class="text-xl font-black mt-1 ' + colour + '">' + value + '</div>' +
      (sub ? '<div class="text-[11px] text-slate-400 mt-1">' + sub + '</div>' : '') + '</div>';
  }
  function empty(text) { return '<p class="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-xl px-3 py-2">✓ ' + esc(text) + '</p>'; }
  function table(headers, rows) {
    return '<div class="overflow-x-auto"><table class="w-full text-xs"><thead><tr class="text-left text-slate-400 border-b border-slate-700">' +
      headers.map(function (h) { return '<th class="py-2 pr-3 font-bold whitespace-nowrap">' + esc(h) + '</th>'; }).join('') +
      '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  function tr(cells) {
    return '<tr class="border-b border-slate-800 align-top">' + cells.map(function (c) { return '<td class="py-2 pr-3">' + c + '</td>'; }).join('') + '</tr>';
  }
  function link(href, text) { return '<a href="' + esc(href) + '" class="text-sky-300 hover:text-sky-200 underline font-bold">' + esc(text) + '</a>'; }

  // ---------- default tab per person ----------
  function guessTab() {
    try {
      var saved = localStorage.getItem(TAB_KEY);
      if (saved === 'overview' || saved === 'sales' || saved === 'service') return saved;
    } catch (e) {}
    if (typeof hasApprovalAuthority === 'function' && hasApprovalAuthority('isDirector')) return 'overview';
    var empId = localStorage.getItem('employeeId') || '';
    var me = (store().getCollection('employees') || []).find(function (e) { return e.employeeId === empId; }) || {};
    var job = ((me.designation || '') + ' ' + (me.department || '')).toLowerCase();
    if (/service|technical|engineer/.test(job)) return 'service';
    if (/sales|business development|marketing/.test(job)) return 'sales';
    return 'overview';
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

  // ---------- Business Overview (Director) ----------
  function renderOverview(d) {
    var o = d.overview;
    var lines = [];
    var html = '';

    var targetTxt, targetTone, paceTxt = '';
    if (!o.targetSet || !o.target) {
      targetTxt = 'Target not set';
      targetTone = 'warn';
      paceTxt = 'Set it on the AOP page for FY ' + esc(o.financialYear || '');
    } else {
      targetTxt = o.achievedPct.toFixed(1) + '%';
      var behind = o.achievedPct + 5 < o.yearElapsedPct;
      targetTone = behind ? 'bad' : 'good';
      paceTxt = money(o.fyBooked) + ' of ' + money(o.target) + ' · ' + o.yearElapsedPct.toFixed(0) + '% of the year gone' +
        (behind ? ' · <b class="text-rose-300">behind pace</b>' : ' · on pace');
    }
    html += '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">' +
      stat('Orders - ' + o.since.label, money(o.recentOrders.value), plural(o.recentOrders.count, 'order')) +
      stat('Booked this month', money(o.monthBooked), 'Orders + AMC orders') +
      stat('FY ' + (o.financialYear || '') + ' vs target', targetTxt, paceTxt, targetTone) +
      stat('Overdue payments', money(o.overdue.total), plural(o.overdue.invoiceCount, 'invoice') + ' · ' + plural(o.overdue.customerCount, 'customer'), o.overdue.total > 0 ? 'bad' : 'good') +
      '</div>';
    lines.push('Orders ' + o.since.label.toLowerCase() + ': ' + o.recentOrders.count + ' (' + money(o.recentOrders.value) + ')');
    lines.push('Booked this month: ' + money(o.monthBooked));
    lines.push('FY ' + (o.financialYear || '') + ': ' + money(o.fyBooked) + (o.target ? ' of ' + money(o.target) + ' target (' + o.achievedPct.toFixed(1) + '%, ' + o.yearElapsedPct.toFixed(0) + '% of year gone)' : ' (target not set)'));
    lines.push('Overdue payments: ' + money(o.overdue.total) + ' from ' + plural(o.overdue.customerCount, 'customer'));

    var ordersBody = o.recentOrders.orders.length ? table(['Order', 'Customer', 'Value', 'Salesperson'], o.recentOrders.orders.slice(0, 8).map(function (r) {
      return tr([esc(r.ref) + (r.isAmc ? ' <span class="text-[9px] font-black bg-teal-900 text-teal-200 px-1 rounded">AMC</span>' : ''), esc(r.customerName), '<b>' + money(r.value) + '</b>', esc(r.salesperson || '-')]);
    })) : '<p class="text-xs text-slate-400">No orders booked ' + esc(o.since.label.toLowerCase()) + '.</p>';
    html += card('Orders booked - ' + o.since.label, '📦', ordersBody);

    html += '<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">';
    html += card('Open pipeline', '🎯', '<div class="grid grid-cols-2 gap-3 mb-3">' +
      stat('Open deals', String(o.openPipeline.count), money(o.openPipeline.value) + ' total') +
      stat('Weighted forecast', money(o.openPipeline.weightedForecast), 'by stage chance (10/30/50/80%)') + '</div>' +
      '<div class="text-xs font-bold text-slate-300 mb-2">Stuck more than ' + o.stuckDeals.days + ' days: ' + o.stuckDeals.count + ' (' + money(o.stuckDeals.value) + ')</div>' +
      (o.stuckDeals.top.length ? table(['Lead', 'Customer', 'Stage', 'Value', 'Owner'], o.stuckDeals.top.map(function (l) {
        return tr([esc(l.ref), esc(l.customerName), esc(l.stage), money(l.value), esc(l.owner)]);
      })) : empty('No deal has been stuck that long.')) +
      '<p class="text-[11px] text-slate-400 mt-2">' + link('dashboard.html', 'Open the Executive Dashboard') + ' for the full Sales Funnel.</p>');
    lines.push('Open pipeline: ' + o.openPipeline.count + ' deals, ' + money(o.openPipeline.value) + ' (weighted ' + money(o.openPipeline.weightedForecast) + '); stuck > ' + o.stuckDeals.days + ' days: ' + o.stuckDeals.count);

    html += card('Biggest overdue payments', '💳', (o.overdue.topCustomers.length ? table(['Customer', 'Overdue', 'Invoices', 'Oldest'], o.overdue.topCustomers.map(function (c) {
      return tr([esc(c.customerName), '<b class="text-rose-300">' + money(c.balance) + '</b>', String(c.invoices), c.oldestDays + ' days']);
    })) : empty('No overdue invoices.')) +
      '<p class="text-[11px] text-slate-400 mt-2">Send reminders from ' + link('payments.html', 'Payments & Collections') + ' (Client AR) - it uses the right company letterhead.</p>');
    o.overdue.topCustomers.slice(0, 3).forEach(function (c) { lines.push('  - ' + c.customerName + ': ' + money(c.balance) + ' (oldest ' + c.oldestDays + ' days)'); });
    html += '</div>';

    var ap = o.approvals;
    html += card('Waiting for approval', '✅', (ap.pendingApproval || ap.pendingRatification) ?
      '<p class="text-xs text-slate-200">' + plural(ap.pendingApproval, 'quotation') + ' waiting for approval' +
      (ap.pendingRatification ? ', ' + plural(ap.pendingRatification, 'approved quotation') + ' waiting for Director ratification' : '') +
      '. ' + link('quotations.html', 'Open Quotations') + '</p>' : empty('Nothing is waiting for approval.'));
    lines.push('Quotations waiting for approval: ' + ap.pendingApproval + (ap.pendingRatification ? ', for ratification: ' + ap.pendingRatification : ''));

    state.summaries.overview = lines;
    return html;
  }

  // ---------- Sales Follow-ups (Sales Head) ----------
  function renderSales(d) {
    var s = d.sales;
    var lines = [];
    var html = '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">' +
      stat('Follow-ups due', String(s.followUps.total), 'today or earlier', s.followUps.total ? 'warn' : 'good') +
      stat('Already late', String(s.followUps.late), 'date has passed', s.followUps.late ? 'bad' : 'good') +
      stat('Salespeople with follow-ups', String(s.followUps.groups.length), '') +
      stat('Quotations to approve', String(s.pendingApproval.length), '', s.pendingApproval.length ? 'warn' : 'good') +
      '</div>';
    lines.push('Follow-ups due: ' + s.followUps.total + ' (late: ' + s.followUps.late + ')');

    if (!s.followUps.groups.length) {
      html += card('Follow-ups by salesperson', '📞', empty('No follow-ups are due today.'));
    } else {
      var body = '<p class="text-[11px] text-slate-400 mb-3">"Copy message" copies a ready-made customer message (language chosen at the top). After the call, log the follow-up on the Lead or Quotation as usual.</p>';
      s.followUps.groups.forEach(function (g) {
        lines.push('  - ' + g.owner + ': ' + g.items.length + (g.late ? ' (' + g.late + ' late)' : ''));
        body += '<details class="mb-3 bg-slate-800/40 border border-slate-700 rounded-xl" ' + (s.followUps.groups.length <= 3 ? 'open' : '') + '>' +
          '<summary class="cursor-pointer px-4 py-3 text-xs font-black text-white flex items-center justify-between">' +
          '<span>👤 ' + esc(g.owner) + '</span><span class="text-slate-300">' + plural(g.items.length, 'follow-up') +
          (g.late ? ' · <span class="text-rose-300">' + g.late + ' late</span>' : '') + '</span></summary><div class="px-4 pb-3">' +
          table(['Ref', 'Customer', 'Stage', 'Due', 'Message'], g.items.map(function (it) {
            var idx = state.messages.length;
            state.messages.push(it);
            var msg = followUpMessage(it, state.lang);
            var wa = waLink(it.phone, msg);
            var page = it.colName === 'leads' ? 'leads.html' : 'quotations.html';
            return tr([
              link(page, it.ref),
              esc(it.customerName) + (it.product ? '<div class="text-[10px] text-slate-400">' + esc(it.product) + '</div>' : ''),
              esc(it.status),
              esc(it.followUpDate || '-') + (it.daysLate ? '<div class="text-[10px] text-rose-300 font-bold">' + plural(it.daysLate, 'day') + ' late</div>' : '<div class="text-[10px] text-amber-300 font-bold">today</div>'),
              '<div class="flex flex-wrap gap-1">' +
                '<button type="button" onclick="Briefing.copyMessage(' + idx + ')" class="px-2 py-1 bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-[10px] font-bold cursor-pointer">📋 Copy message</button>' +
                (wa ? '<a href="' + esc(wa) + '" target="_blank" rel="noopener" class="px-2 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-[10px] font-bold">WhatsApp</a>' : '') +
              '</div>'
            ]);
          })) + '</div></details>';
      });
      html += card('Follow-ups by salesperson', '📞', body);
    }

    html += card('Quotations waiting for approval', '📑', s.pendingApproval.length ? table(['Quotation', 'Customer', 'Value', 'Owner', 'Created'], s.pendingApproval.map(function (q) {
      return tr([link('quotations.html?approveId=' + encodeURIComponent(q.id), q.ref), esc(q.customerName), money(q.value), esc(q.owner), esc(q.createdDate || '-')]);
    })) : empty('No quotation is waiting for approval.'));

    html += card('Deals stuck the longest (open, by value)', '⏳', s.stuckDeals.length ? table(['Lead', 'Customer', 'Stage', 'Value', 'Owner'], s.stuckDeals.map(function (l) {
      return tr([link('leads.html', l.ref), esc(l.customerName), esc(l.stage), money(l.value), esc(l.owner)]);
    })) : empty('No open deal has been stuck more than 90 days.'));
    lines.push('Quotations waiting for approval: ' + s.pendingApproval.length + '; stuck deals listed: ' + s.stuckDeals.length);

    state.summaries.sales = lines;
    return html;
  }

  // ---------- Service (Technical Head) ----------
  function renderService(d) {
    var s = d.service;
    var m = s.monthMetrics || {};
    var lines = [];
    var oldest = s.openTickets.length ? (s.openTickets[0].ageDays || 0) : 0;
    var html = '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">' +
      stat('Open tickets', String(s.openTickets.length), s.openTickets.length ? 'oldest ' + plural(oldest, 'day') + ' old' : '', s.openTickets.length ? (oldest > 7 ? 'bad' : 'warn') : 'good') +
      stat('Raised this month', String(m.raised || 0), (m.raisedStillOpen || 0) + ' still open') +
      stat('Avg days to resolve', m.avgDaysToResolve === null || m.avgDaysToResolve === undefined ? '-' : m.avgDaysToResolve.toFixed(1), 'tickets resolved this month') +
      stat('AMC renewals due', String(s.amcRenewals.length), 'ending within 60 days / ended in last 30', s.amcRenewals.length ? 'warn' : 'good') +
      '</div>';
    lines.push('Open service tickets: ' + s.openTickets.length + (s.openTickets.length ? ' (oldest ' + oldest + ' days)' : ''));
    lines.push('Raised this month: ' + (m.raised || 0) + ', AMC renewals due: ' + s.amcRenewals.length + ', repeat defects: ' + s.repeatDefects.length);

    html += card('Open tickets - oldest first', '🛠️', s.openTickets.length ? table(['Ticket', 'Customer', 'Machine', 'Problem', 'Engineer', 'Age'], s.openTickets.slice(0, 15).map(function (t) {
      return tr([link('service-tickets.html', t.ref), esc(t.customerName), esc(t.model) + (t.serial ? '<div class="text-[10px] text-slate-400">' + esc(t.serial) + '</div>' : ''),
        esc(t.complaint || '-') + (t.severity ? '<div class="text-[10px] text-slate-400">' + esc(t.severity) + '</div>' : ''),
        esc(t.engineer || 'Not assigned'), '<b class="' + ((t.ageDays || 0) > 7 ? 'text-rose-300' : 'text-amber-300') + '">' + (t.ageDays === null ? '-' : plural(t.ageDays, 'day')) + '</b>']);
    })) + (s.openTickets.length > 15 ? '<p class="text-[11px] text-slate-400 mt-2">+ ' + (s.openTickets.length - 15) + ' more on ' + link('service-tickets.html', 'Service Tickets') + '</p>' : '')
      : empty('No open service tickets.'));
    s.openTickets.slice(0, 3).forEach(function (t) { lines.push('  - ' + t.ref + ' ' + t.customerName + ' (' + t.model + '), ' + t.ageDays + ' days, ' + (t.engineer || 'not assigned')); });

    html += '<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">';
    html += card('Workload per engineer', '👷', s.engineerWorkload.length ? table(['Engineer', 'Open tickets', 'Older than 7 days'], s.engineerWorkload.map(function (w) {
      return tr([esc(w.engineer), '<b>' + w.open + '</b>', w.over7Days ? '<b class="text-rose-300">' + w.over7Days + '</b>' : '0']);
    })) : empty('No open tickets, so no workload.'));
    html += card('Repeat defects (last 90 days)', '🔁', s.repeatDefects.length ? table(['Customer', 'Machine', 'Tickets', 'Still open'], s.repeatDefects.slice(0, 10).map(function (r) {
      return tr([esc(r.customerName), esc(r.model), '<b class="text-rose-300">' + r.count + '</b><div class="text-[10px] text-slate-400">' + esc(r.refs.slice(0, 4).join(', ')) + '</div>', String(r.open)]);
    })) : empty('No machine had 2 or more tickets in the last 90 days.'));
    html += '</div>';

    html += card('AMC contracts to renew', '📄', s.amcRenewals.length ? table(['Contract', 'Customer', 'Machine', 'Ends', 'Annual value'], s.amcRenewals.map(function (c) {
      var when = c.daysLeft < 0 ? '<b class="text-rose-300">ended ' + plural(-c.daysLeft, 'day') + ' ago</b>' : c.daysLeft === 0 ? '<b class="text-rose-300">today</b>' : 'in ' + plural(c.daysLeft, 'day');
      return tr([link('amc-contracts.html', c.ref), esc(c.customerName), esc(c.model || '-'), esc(c.endDate) + '<div class="text-[10px]">' + when + '</div>', money(c.value)]);
    })) : empty('No AMC contract ends in the next 60 days.'));

    state.summaries.service = lines;
    return html;
  }

  function render() {
    var el = document.getElementById('brief-content');
    if (!el || !store() || typeof store().getMorningBriefing !== 'function') return;
    var companySel = document.getElementById('brief-company-filter');
    var companyId = store().readCompanyFilter ? store().readCompanyFilter('brief-company-filter') : 'All';
    if (companySel && store().setSelectedCompany && companySel.value) store().setSelectedCompany(companySel.value);
    var data;
    try {
      data = store().getMorningBriefing({ companyId: companyId });
    } catch (err) {
      console.error('[briefing] could not build the briefing', err);
      el.innerHTML = '<p class="text-xs text-rose-300">Sorry - the briefing could not be worked out. Please refresh the page (F5).</p>';
      return;
    }
    state.data = data;
    state.messages = [];
    document.querySelectorAll('#brief-tabs button').forEach(function (b) {
      var on = b.getAttribute('data-tab') === state.tab;
      b.className = 'px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ' + (on ? 'bg-[#982B68] text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700');
    });
    var dateTxt = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    var sub = document.getElementById('brief-subtitle');
    if (sub) sub.textContent = dateTxt + ' - worked out from the app\'s own data. This page only reads; nothing is saved or sent from here.';
    var html = state.tab === 'sales' ? renderSales(data) : state.tab === 'service' ? renderService(data) : renderOverview(data);
    el.innerHTML = html;
  }

  function toast(text) {
    var t = document.getElementById('brief-toast');
    if (!t) return;
    t.textContent = text;
    t.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(function () { t.classList.add('hidden'); }, 2500);
  }

  function copyText(text) {
    var done = function () { toast('Copied - paste it into WhatsApp or email'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
  }

  window.Briefing = {
    init: function () {
      try { state.lang = localStorage.getItem(LANG_KEY) || 'en'; } catch (e) {}
      var langSel = document.getElementById('brief-lang');
      if (langSel) langSel.value = state.lang;
      state.tab = guessTab();
      render();
      // Re-draw when fresh data arrives from the database (page numbers
      // are worked out before the first download finishes).
      if (store()) store().onAnySync = render;
    },
    render: render,
    setTab: function (tab) {
      state.tab = tab;
      try { localStorage.setItem(TAB_KEY, tab); } catch (e) {}
      render();
    },
    setLang: function (lang) {
      state.lang = lang;
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
      render();
    },
    onCompanyChange: function () { render(); },
    copyMessage: function (idx) {
      var it = state.messages[idx];
      if (it) copyText(followUpMessage(it, state.lang));
    },
    // Plain-text summary of the open tab - for a WhatsApp group or email.
    copySummary: function () {
      var titles = { overview: 'Business Overview', sales: 'Sales Follow-ups', service: 'Service' };
      var lines = state.summaries[state.tab] || [];
      var head = 'K-30 Morning Briefing - ' + (titles[state.tab] || '') + ' - ' + new Date().toLocaleDateString('en-IN');
      copyText([head].concat(lines).join('\n'));
    },
    _followUpMessage: followUpMessage
  };
})();
