// Daily Morning Briefing EMAIL - the calculation + the email's HTML
// (owner request 2026-12-23: "Daily mail by 10.30 am").
//
// The numbers MUST match the app's ☀️ Briefing page, so this file does not
// re-calculate anything: it loads the app's own js/store.js (copied next to
// this file as _shared/store-browser.js by firebase.json's functions
// "predeploy" step) into a small fake browser, fills it with the Firestore
// records and calls RevOpsStore.getMorningBriefing() - exactly what the
// page calls. Only the LOOK (an email-safe HTML layout) lives here.
//
// No Firebase / Gmail code in this file, so it can be tested locally with
// plain node (see scripts/test-briefing-email.mjs).
import vm from 'node:vm';
import fs from 'node:fs';

const STORE_PATH = new URL('./_shared/store-browser.js', import.meta.url);
export const APP_URL = 'https://measure-di-k30-erp.web.app';

// Same orders as js/briefing.js (ORDER) - keep the two in step.
export const ORDER = {
  director: ['sales', 'collections', 'approvals', 'attendance', 'leads', 'followups', 'service', 'amc', 'spares', 'commitments', 'expenses'],
  sales: ['followups', 'leads', 'sales', 'spares', 'approvals', 'collections', 'commitments', 'attendance', 'amc', 'service', 'expenses'],
  service: ['service', 'amc', 'spares', 'attendance', 'approvals', 'commitments', 'expenses', 'collections', 'followups', 'leads', 'sales']
};
const TITLES = {
  attendance: ['👥', 'Attendance today'], leads: ['🎯', 'Leads'], followups: ['📞', 'Lead follow-ups'], sales: ['📈', 'Sales'],
  amc: ['📄', 'AMC'], spares: ['⚙️', 'Spare parts'], service: ['🛠️', 'Service tickets'], collections: ['💳', 'Collections (overdue payments)'],
  approvals: ['✅', 'Your approvals waiting'], commitments: ['📌', 'Commitments due'], expenses: ['🧾', 'Expense claims waiting']
};
const APPROVAL_FLAGS = ['isPrimaryApprover', 'isDirector', 'isFinalApprover', 'isFinanceHead', 'canViewAllLeads'];

// ---------- the fake browser that runs the app's own store.js ----------
export function createStore(storeSource) {
  const src = storeSource || fs.readFileSync(STORE_PATH, 'utf8');
  const ls = new Map();
  const sandbox = {
    console,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => { ls.set(k, String(v)); },
      removeItem: (k) => { ls.delete(k); },
      clear: () => ls.clear()
    },
    setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval: () => {},
    addEventListener: () => {}, removeEventListener: () => {},
    navigator: { onLine: false, userAgent: 'briefing-email' }
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  // Same rule as auth-guard.js hasApprovalAuthority().
  sandbox.hasApprovalAuthority = function (kind) {
    if (kind === 'isDirector') return sandbox.localStorage.getItem('isDirector') === 'true';
    if (sandbox.localStorage.getItem('isDirector') === 'true') return true;
    return sandbox.localStorage.getItem(kind) === 'true';
  };
  sandbox.escapeHtml = escapeHtml;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox, { filename: 'store-browser.js' });
  const S = sandbox.RevOpsStore;
  if (!S || typeof S.getMorningBriefing !== 'function') {
    throw new Error('store-browser.js has no RevOpsStore.getMorningBriefing - was js/store.js copied before deploying?');
  }
  S.isFirebaseAvailable = () => false;

  // Which collections does the briefing read? Found by running it once
  // with no data (every approval flag on, so the approval lists are read
  // too) - so a new section added later in store.js is picked up here
  // automatically, without editing this file.
  function collectionsNeeded() {
    const seen = new Set();
    const orig = S.getCollection;
    S.getCollection = function (name) { seen.add(name); return []; };
    APPROVAL_FLAGS.forEach((f) => ls.set(f, 'true'));
    ls.set('employeeId', '__probe__');
    try { S.getMorningBriefing({ companyId: 'All' }); } finally { S.getCollection = orig; ls.clear(); }
    return Array.from(seen).sort();
  }

  function loadData(data) {
    // Parse INSIDE the sandbox so the arrays belong to its own JavaScript
    // world (instanceof / Array checks in store.js then behave normally).
    sandbox.__json = JSON.stringify(data || {});
    vm.runInContext('RevOpsStore._memCache = JSON.parse(__json); __json = null;', sandbox);
  }

  // Each recipient sees their own approvals, exactly as if they had
  // opened the page while logged in.
  function briefingFor(employee, companyId) {
    ls.clear();
    ls.set('employeeId', employee.employeeId || '');
    ls.set('userEmail', employee.email || '');
    ls.set('userName', employee.fullName || '');
    ls.set('userRole', employee.role || 'admin');
    APPROVAL_FLAGS.forEach((f) => ls.set(f, String(employee[f] === true)));
    const json = vm.runInContext('JSON.stringify(RevOpsStore.getMorningBriefing({ companyId: ' + JSON.stringify(companyId || 'All') + ' }))', sandbox);
    return JSON.parse(json);
  }

  return { store: S, collectionsNeeded, loadData, briefingFor };
}

// Who gets the email: Employees page tick "Morning Briefing email".
export function pickRecipients(employees) {
  return (employees || []).filter((e) => e && e.briefingEmail === true && e.isActive !== false &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e.email || '').trim()));
}

// Section order for a person: their own choice on the Employees page,
// else the same guess the page makes (Director flag / designation).
export function viewFor(employee) {
  if (employee && ORDER[employee.briefingView]) return employee.briefingView;
  if (employee && employee.isDirector === true) return 'director';
  const job = ((employee && employee.designation) || '') + ' ' + ((employee && employee.department) || '');
  if (/service|technical|engineer/i.test(job)) return 'service';
  if (/sales|business development|marketing/i.test(job)) return 'sales';
  return 'director';
}

// ---------- email-safe HTML (inline styles; email apps ignore classes) ----------
export function escapeHtml(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const esc = escapeHtml;
function money(v) {
  const n = Number(v) || 0, a = Math.abs(n);
  if (a >= 10000000) return '₹' + (n / 10000000).toFixed(2) + ' Cr';
  if (a >= 100000) return '₹' + (n / 100000).toFixed(2) + ' L';
  return '₹' + Math.round(n).toLocaleString('en-IN');
}
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
const C = { red: '#b91c1c', amber: '#b45309', green: '#047857', grey: '#64748b', ink: '#0f172a', line: '#e2e8f0', brand: '#982B68' };

function para(html, colour) { return '<p style="margin:4px 0;font-size:13px;line-height:1.5;color:' + (colour || C.ink) + '">' + html + '</p>'; }
function sub(t) { return '<p style="margin:12px 0 4px;font-size:12px;font-weight:bold;color:' + C.ink + '">' + t + '</p>'; }
function ok(t) { return para('✓ ' + esc(t), C.green); }
function table(headers, rows) {
  if (!rows.length) return '';
  return '<table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:12px;margin:2px 0 6px">' +
    '<tr>' + headers.map((h) => '<th align="left" style="padding:4px 8px 4px 0;border-bottom:1px solid ' + C.line + ';color:' + C.grey + ';font-weight:bold">' + esc(h) + '</th>').join('') + '</tr>' +
    rows.map((cells) => '<tr>' + cells.map((c) => '<td valign="top" style="padding:4px 8px 4px 0;border-bottom:1px solid ' + C.line + ';color:' + C.ink + '">' + c + '</td>').join('') + '</tr>').join('') +
    '</table>';
}
function names(list, max) {
  const shown = list.slice(0, max || 15).map((x) => esc(x.name) + (x.time ? ' (' + esc(x.time) + ')' : '') + (x.count ? ' ' + x.count : ''));
  return shown.join(', ') + (list.length > (max || 15) ? ' + ' + (list.length - (max || 15)) + ' more' : '');
}
function red(t) { return '<b style="color:' + C.red + '">' + t + '</b>'; }
function amber(t) { return '<b style="color:' + C.amber + '">' + t + '</b>'; }
const TOP = 5;

const R = {
  attendance(d) {
    const a = d.attendance;
    if (a.isSunday) return { line: 'Sunday - no attendance expected', html: ok('Sunday - no attendance expected.') };
    let h = para(a.present.length + ' / ' + a.total + ' present · ' + (a.late.length ? amber(a.late.length + ' late (after ' + esc(a.officeStart) + ')') : '0 late') +
      ' · ' + a.onLeave.length + ' on leave · ' + (a.notIn.length ? red(a.notIn.length + ' not punched in') : '0 not punched in') + ' <span style="color:' + C.grey + '">(as at the time of this email)</span>');
    if (a.late.length) h += para('<b>Late:</b> ' + names(a.late));
    if (a.notIn.length) h += para('<b>Not punched in yet:</b> ' + names(a.notIn));
    if (a.onLeave.length) h += para('<b>On leave:</b> ' + names(a.onLeave));
    if (a.missedPunchOut.length) h += para('<b>Forgot to punch out on ' + esc(a.lastWorkDayLabel) + ':</b> ' + names(a.missedPunchOut));
    if (a.dwmMissing.length) h += para('<b>DWM not updated for ' + esc(a.lastWorkDayLabel) + ':</b> ' + names(a.dwmMissing));
    return { line: a.present.length + '/' + a.total + ' present, ' + a.late.length + ' late, ' + a.onLeave.length + ' on leave, ' + a.notIn.length + ' not in', html: h };
  },
  leads(d) {
    const l = d.leads;
    let h = para(plural(l.newCount, 'new lead') + ' ' + esc(d.sinceLabel.toLowerCase()) + ' (' + money(l.newValue) + ') · ' + (l.lost.length ? red(l.lost.length + ' lost') : '0 lost') +
      ' · ' + l.quietCount + ' gone quiet 30+ days · ' + l.stuck.count + ' stuck > ' + l.stuck.days + ' days (' + money(l.stuck.value) + ')');
    if (l.newCount) h += para('<b>By salesperson:</b> ' + names(l.newBySalesperson) + ' · <b>By source:</b> ' + names(l.newBySource));
    if (l.lost.length) h += sub('Lost ' + esc(d.sinceLabel.toLowerCase())) + table(['Lead', 'Customer', 'Value', 'Reason', 'Owner'], l.lost.slice(0, TOP).map((x) => [esc(x.ref), esc(x.customerName), money(x.value), esc(x.reason), esc(x.owner)]));
    if (l.quiet.length) h += sub('Gone quiet - biggest first') + table(['Lead', 'Customer', 'Value', 'Quiet', 'Owner'], l.quiet.slice(0, TOP).map((x) => [esc(x.ref), esc(x.customerName), money(x.value), plural(x.quietDays, 'day'), esc(x.owner)]));
    return { line: l.newCount + ' new, ' + l.lost.length + ' lost, ' + l.quietCount + ' quiet, ' + l.stuck.count + ' stuck', html: h };
  },
  followups(d) {
    const f = d.followUps;
    let h = para(f.total + ' due today or late (' + (f.late ? red(f.late + ' late') : '0 late') + ') · ' + f.loggedTotal + ' follow-ups logged ' + esc(d.sinceLabel.toLowerCase()));
    if (f.loggedBy.length) h += para('<b>Logged ' + esc(d.sinceLabel.toLowerCase()) + ':</b> ' + names(f.loggedBy));
    else h += para(amber('No follow-up was logged ' + esc(d.sinceLabel.toLowerCase()) + '.'));
    if (f.groups.length) h += table(['Salesperson', 'Due', 'Late', 'Most late'], f.groups.slice(0, 10).map((g) => {
      const worst = g.items[0] || {};
      return [esc(g.owner), String(g.items.length), g.late ? red(String(g.late)) : '0', worst.daysLate ? esc(worst.ref + ' · ' + worst.customerName) + ' (' + plural(worst.daysLate, 'day') + ')' : '-'];
    }));
    h += para('<span style="color:' + C.grey + '">Ready-made customer messages (English / Tamil / Hindi) and WhatsApp buttons are on the briefing page.</span>');
    return { line: f.total + ' due (' + f.late + ' late), ' + f.loggedTotal + ' logged', html: h };
  },
  sales(d) {
    const s = d.sales;
    let pace = 'Target not set';
    if (s.targetSet && s.target) {
      const behind = s.achievedPct + 5 < s.yearElapsedPct;
      pace = s.achievedPct.toFixed(1) + '% of ' + money(s.target) + ' with ' + s.yearElapsedPct.toFixed(0) + '% of the year gone - ' + (behind ? red('behind pace') : '<b style="color:' + C.green + '">on pace</b>');
    }
    let h = para('<b>' + money(s.recentOrders.value) + '</b> booked ' + esc(d.sinceLabel.toLowerCase()) + ' (' + plural(s.recentOrders.count, 'order') + ') · <b>' + money(s.monthBooked) + '</b> this month · FY ' + esc(d.financialYear || '') + ': ' + money(s.fyBooked) + ' = ' + pace);
    h += para('Open pipeline ' + money(s.openPipeline.value) + ' (' + s.openPipeline.count + ' deals, weighted ' + money(s.openPipeline.weightedForecast) + ')');
    if (s.recentOrders.orders.length) h += sub('Orders booked ' + esc(d.sinceLabel.toLowerCase())) + table(['Order', 'Customer', 'Value', 'Salesperson'], s.recentOrders.orders.slice(0, TOP).map((o) => [esc(o.ref) + (o.isAmc ? ' (AMC)' : ''), esc(o.customerName), money(o.value), esc(o.salesperson || '-')]));
    if (s.monthBySalesperson.length) h += para('<b>This month by salesperson:</b> ' + s.monthBySalesperson.slice(0, 10).map((x) => esc(x.name) + ' ' + money(x.value)).join(', '));
    h += para('Quotations: ' + s.quotesSent.length + ' sent ' + esc(d.sinceLabel.toLowerCase()) + ' · ' + (s.noReplyCount ? amber(s.noReplyCount + ' sent 15+ days ago with no reply') : '0 waiting 15+ days') + ' · ' + s.pendingApproval.length + ' waiting for approval' + (s.pendingRatification ? ' · ' + s.pendingRatification + ' waiting for Director ratification' : ''));
    if (s.noReply.length) h += table(['No reply 15+ days', 'Customer', 'Value', 'Sent', 'Owner'], s.noReply.slice(0, TOP).map((q) => [esc(q.ref), esc(q.customerName), money(q.value), plural(q.daysSinceSent, 'day') + ' ago', esc(q.owner)]));
    return { line: money(s.recentOrders.value) + ' ' + d.sinceLabel.toLowerCase() + ', ' + money(s.monthBooked) + ' this month', html: h };
  },
  amc(d) {
    const a = d.amc;
    const late = a.pmVisits.filter((v) => v.daysLate > 0);
    let h = para((late.length ? red(plural(late.length, 'PM visit') + ' missed') : '0 PM visits missed') + ' · ' + (a.pmVisits.length - late.length) + ' due this week · ' + (a.renewals.length ? amber(plural(a.renewals.length, 'contract') + ' to renew') : '0 to renew') + ' · ' + money(a.month.value) + ' AMC booked this month');
    if (a.pmVisits.length) h += table(['PM visit', 'Customer', 'Date', 'Engineer'], a.pmVisits.slice(0, TOP).map((v) => [esc(v.ref + ' ' + v.quarter), esc(v.customerName), esc(v.date) + (v.daysLate ? ' ' + red(plural(v.daysLate, 'day') + ' late') : ''), esc(v.engineer || '-')]));
    if (a.renewals.length) h += table(['Renewal', 'Customer', 'Ends', 'Value'], a.renewals.slice(0, TOP).map((c) => [esc(c.ref), esc(c.customerName), esc(c.endDate) + (c.daysLeft < 0 ? ' ' + red('ended') : ' (' + plural(c.daysLeft, 'day') + ')'), money(c.value)]));
    return { line: late.length + ' PM missed, ' + a.renewals.length + ' renewals', html: h };
  },
  spares(d) {
    const s = d.spares, diff = s.month.value - s.lastMonth.value;
    let h = para('Parts orders this month <b>' + money(s.month.value) + '</b> (' + s.month.count + ') vs ' + money(s.lastMonth.value) + ' same days last month ' + (diff >= 0 ? '<b style="color:' + C.green + '">▲ ' + money(diff) + '</b>' : red('▼ ' + money(-diff))) +
      ' · ' + s.openLeads + ' spares enquiries open (' + (s.leadsDue.length ? amber(s.leadsDue.length + ' need follow-up') : '0 need follow-up') + ') · ' + s.quotesOpenCount + ' parts quotations open (' + money(s.quotesOpenValue) + ')');
    if (s.unmarkedThisMonth) h += para(amber(plural(s.unmarkedThisMonth, 'Service and Parts order') + ' this month not marked Parts or Service.'));
    if (s.leadsDue.length) h += table(['Enquiry', 'Customer', 'Value', 'Late', 'Owner'], s.leadsDue.slice(0, TOP).map((x) => [esc(x.ref), esc(x.customerName), money(x.value), plural(x.daysLate, 'day'), esc(x.owner)]));
    return { line: money(s.month.value) + ' parts this month, ' + s.leadsDue.length + ' enquiries due', html: h };
  },
  service(d) {
    const s = d.service, m = s.monthMetrics || {};
    const oldest = s.openTickets.length ? (s.openTickets[0].ageDays || 0) : 0;
    let h = para(s.openTickets.length + ' open (oldest ' + plural(oldest, 'day') + ') · ' + (s.slaBreached.length ? red(s.slaBreached.length + ' past promised (SLA) date') : '0 past SLA') +
      ' · ' + s.raisedRecently + ' raised / ' + s.resolvedRecently + ' resolved ' + esc(d.sinceLabel.toLowerCase()) +
      (m.avgDaysToResolve != null ? ' · avg ' + Number(m.avgDaysToResolve).toFixed(1) + ' days to resolve this month' : ''));
    if (s.slaBreached.length) h += sub('Past SLA - Critical first') + table(['Ticket', 'Customer', 'Severity', 'Engineer', 'Over by'], s.slaBreached.slice(0, TOP).map((t) => [esc(t.ref), esc(t.customerName), esc(t.severity || '-'), esc(t.engineer || 'Not assigned'), red(plural(t.slaDaysOver, 'day'))]));
    if (s.engineerWorkload.length) h += para('<b>Open per engineer:</b> ' + s.engineerWorkload.slice(0, 10).map((w) => esc(w.engineer) + ' ' + w.open + (w.slaBreached ? ' (' + w.slaBreached + ' past SLA)' : '')).join(', '));
    if (s.repeatDefects.length) h += para('<b>Repeat defects (90 days):</b> ' + s.repeatDefects.slice(0, TOP).map((r) => esc(r.customerName + ' · ' + r.model) + ' ' + r.count + 'x').join('; '));
    return { line: s.openTickets.length + ' open, ' + s.slaBreached.length + ' past SLA', html: h };
  },
  collections(d) {
    const c = d.collections, b = c.ageBuckets;
    let h = para((c.total ? red(money(c.total) + ' overdue') : '<b style="color:' + C.green + '">Nothing overdue</b>') + ' from ' + plural(c.customerCount, 'customer') + ' (' + plural(c.invoiceCount, 'invoice') + ') · up to 30 days ' + money(b.d0_30) + ' · 31-90 days ' + money(b.d31_60 + b.d61_90) + ' · over 90 days ' + (b.d90plus ? red(money(b.d90plus)) : '₹0'));
    if (c.topCustomers.length) h += table(['Customer', 'Overdue', 'Invoices', 'Oldest'], c.topCustomers.slice(0, TOP).map((x) => [esc(x.customerName), red(money(x.balance)), String(x.invoices), plural(x.oldestDays, 'day')]));
    return { line: money(c.total) + ' overdue', html: h };
  },
  approvals(d) {
    const a = d.approvals;
    if (!a.total) return { line: 'none', html: ok('Nothing is waiting for your approval.') };
    const h = para(amber(plural(a.total, 'item') + ' waiting for you') + ': ' + a.sections.map((s) => esc(s.title) + ' ' + s.count).join(' · ')) +
      para('<a href="' + APP_URL + '/approvals.html" style="color:' + C.brand + '">Open Approvals</a>');
    return { line: String(a.total), html: h };
  },
  commitments(d) {
    const c = d.commitments;
    if (!c.count) return { line: 'none due', html: ok('No commitment is due.') };
    const h = para(c.count + ' due today or overdue (' + (c.overdue ? red(c.overdue + ' overdue') : '0 overdue') + ') · ' + names(c.byOwner)) +
      table(['Commitment', 'Owner', 'Due'], c.items.slice(0, TOP).map((x) => [esc(x.text), esc(x.owner), esc(x.due) + (x.daysLate ? ' ' + red(plural(x.daysLate, 'day') + ' late') : ' (today)')]));
    return { line: c.count + ' due', html: h };
  },
  expenses(d) {
    const e = d.expenses;
    const h = para(e.manager.count + ' with managers (' + money(e.manager.amount) + ') · ' + e.director.count + ' with the Director (' + money(e.director.amount) + ') · ' +
      (e.tourReport.count ? amber(plural(e.tourReport.count, 'Tour Report') + ' not written') : '0 Tour Reports pending') + (e.tourReport.people.length ? ' (' + names(e.tourReport.people) + ')' : ''));
    return { line: e.manager.count + e.director.count + ' claims waiting', html: h };
  }
};

function headline(d) {
  const h = d.headline;
  const bits = [
    money(h.bookedRecently) + ' booked ' + d.sinceLabel.toLowerCase(),
    plural(h.newLeads, 'new lead'),
    plural(h.lateFollowUps, 'late follow-up'),
    plural(h.slaBreached, 'ticket') + ' past SLA',
    money(h.overdueTotal) + ' overdue',
    h.present + '/' + h.staff + ' present',
    plural(h.myApprovals, 'approval') + ' for you'
  ];
  return bits;
}

const VIEW_LABEL = { director: 'Director', sales: 'Sales Head', service: 'Technical Head' };

// Returns { subject, html, text } for one person.
export function renderEmail(d, opts) {
  opts = opts || {};
  const view = ORDER[opts.view] ? opts.view : 'director';
  const day = new Date(d.generatedAt).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const head = headline(d);
  const prefix = opts.isDemo ? '[DEMO - test data] ' : '';
  const subject = prefix + '☀️ Morning Briefing - ' + day + ' - ' + head[0] + ', ' + head[2] + ', ' + head[4];
  const textLines = [prefix + 'K-30 Morning Briefing - ' + day, head.join(' · '), ''];
  let body = '';
  ORDER[view].forEach((k) => {
    let out;
    try { out = R[k](d); } catch (err) { out = { line: 'could not be shown', html: para('This section could not be shown - please open the app.', C.red) }; }
    textLines.push(TITLES[k][1] + ': ' + out.line);
    body += '<tr><td style="padding:14px 18px;border-top:1px solid ' + C.line + '">' +
      '<p style="margin:0 0 4px;font-size:15px;font-weight:bold;color:' + C.ink + '">' + TITLES[k][0] + ' ' + esc(TITLES[k][1]) + '</p>' + out.html + '</td></tr>';
  });
  textLines.push('', 'Open the full briefing: ' + APP_URL + '/briefing.html');
  const html = '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif">' +
    '<table cellpadding="0" cellspacing="0" width="100%" style="background:#f1f5f9"><tr><td align="center" style="padding:16px 8px">' +
    '<table cellpadding="0" cellspacing="0" width="100%" style="max-width:720px;background:#ffffff;border:1px solid ' + C.line + ';border-radius:10px">' +
    '<tr><td style="padding:18px;background:' + C.brand + ';border-radius:10px 10px 0 0">' +
    '<p style="margin:0;font-size:20px;font-weight:bold;color:#ffffff">☀️ Morning Briefing' + (opts.isDemo ? ' (DEMO - test data)' : '') + '</p>' +
    '<p style="margin:4px 0 0;font-size:12px;color:#fce7f3">' + esc(day) + ' · ' + esc(opts.companyLabel || 'All Companies') + ' · sections in ' + esc(VIEW_LABEL[view]) + ' order' + (opts.name ? ' · for ' + esc(opts.name) : '') + '</p></td></tr>' +
    '<tr><td style="padding:14px 18px">' + head.map((b) => '<span style="display:inline-block;margin:0 6px 6px 0;padding:4px 8px;border:1px solid ' + C.line + ';border-radius:6px;font-size:12px;font-weight:bold;color:' + C.ink + '">' + esc(b) + '</span>').join('') +
    '<p style="margin:8px 0 0"><a href="' + APP_URL + '/briefing.html" style="display:inline-block;padding:8px 14px;background:' + C.brand + ';color:#ffffff;text-decoration:none;border-radius:6px;font-size:13px;font-weight:bold">Open the full briefing in the app</a></p></td></tr>' +
    body +
    '<tr><td style="padding:12px 18px;border-top:1px solid ' + C.line + ';font-size:11px;color:' + C.grey + '">Sent automatically by the K-30 ERP at 10:30 am, Monday to Saturday. "Yesterday" = the last working day (on Monday: Saturday + Sunday). ' +
    'Same numbers as the ☀️ Briefing page. To stop or change this email, an Admin can untick "Morning Briefing email" on your Employees record.</td></tr>' +
    '</table></td></tr></table></body></html>';
  return { subject, html, text: textLines.join('\n') };
}
